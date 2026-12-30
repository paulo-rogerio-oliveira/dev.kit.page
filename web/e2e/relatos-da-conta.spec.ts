import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA, PORTA_DA_WEB } from './ambiente';

/**
 * (projeto termos, item 2) A aba Relatos da Minha conta, no site compilado: o caminho completo com a API de verdade e os dois
 * perfis, e os estados da tela em 1440 e 390 px com os dados da proposta conta-relatos v003 (a API respondida pelo roteiro).
 * As capturas da entrega vão para test-results/relatos-da-conta/.
 */
const WEB = `http://localhost:${PORTA_DA_WEB}`;
const PASTA = 'test-results/relatos-da-conta';

const CAPTURA = {
  name: 'tela.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
};

const formulario = (page: Page) => page.getByRole('form', { name: 'Fale com o dev.kit' });
const meusRelatos = (page: Page) => page.getByRole('region', { name: 'Meus relatos' });

/** Anexa pelo botão da tela, e não direto no campo: o seletor de arquivos é o do navegador. */
async function anexar(page: Page, arquivo: { name: string; mimeType: string; buffer: Buffer }) {
  const seletor = page.waitForEvent('filechooser');
  await formulario(page).getByRole('button', { name: /captura$/ }).click();
  await (await seletor).setFiles(arquivo);
}

async function capturar(page: Page, nome: string) {
  await page.mouse.move(0, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sem rolagem horizontal').toBe(0);
  await page.screenshot({ path: `${PASTA}/${nome}.png`, fullPage: true });
}

test.describe('com a API de verdade', () => {
  async function tokenDe(request: APIRequestContext, login: string, senha: string) {
    const resposta = await request.post(`${API}/api/auth/login`, { data: { login, senha } });
    expect(resposta.ok(), await resposta.text()).toBeTruthy();
    return { Authorization: `Bearer ${((await resposta.json()) as { token: string }).token}` };
  }

  async function definitiva(request: APIRequestContext, login: string, senha: string) {
    const troca = await request.post(`${API}/api/auth/trocar-senha`, { headers: await tokenDe(request, login, senha), data: { senhaAtual: senha, novaSenha: NOVA_SENHA } });
    expect(troca.ok(), await troca.text()).toBeTruthy();
  }

  /** Cada pessoa no seu navegador: a sessão de uma não passa para a outra. */
  async function entrar(browser: Browser, login: string): Promise<Page> {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 960 } })).newPage();
    await page.goto(`${WEB}/login`);
    await page.getByLabel('Login').fill(login);
    await page.getByLabel('Senha').fill(NOVA_SENHA);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.waitForURL(/\/(dashboard|conta)$/);
    return page;
  }

  test('a pessoa relata → vê na lista → o admin responde → ela lê a resposta; a colega da mesma empresa não vê nada', async ({ browser, request }) => {
    // 1. Uma empresa com gestor e duas usuárias no Básico.
    await garantirSenhaDefinitiva(request);
    const admin = await tokenDe(request, 'admin', NOVA_SENHA);
    const sufixo = Date.now();
    const gestor = `gestor.relatos.${sufixo}`;
    const [ana, bia] = [`ana.relatos.${sufixo}`, `bia.relatos.${sufixo}`];
    const empresa = (await (await request.post(`${API}/api/empresas`, { headers: admin, data: { nome: `Relatos ${sufixo}`, plano: 'Empresarial', assentos: 5 } })).json()) as { id: number };
    const convite = await request.post(`${API}/api/empresas/${empresa.id}/gestores`, { headers: admin, data: { login: gestor } });
    await definitiva(request, gestor, ((await convite.json()) as { senhaInicial: string }).senhaInicial);
    for (const login of [ana, bia]) {
      const criada = await request.post(`${API}/api/usuarios`, { headers: admin, data: { login, nome: login, papel: 'dev', empresaId: empresa.id } });
      expect(criada.ok(), await criada.text()).toBeTruthy();
      await definitiva(request, login, ((await criada.json()) as { senhaTemporaria: string }).senhaTemporaria);
    }

    // 2. A Ana chega aos Relatos pelo teclado e envia com captura; o relato entra na lista sem navegar.
    const daAna = await entrar(browser, ana);
    await daAna.getByRole('tab', { name: 'Conta' }).focus();
    await daAna.keyboard.press('ArrowRight');
    await expect(daAna.getByRole('tab', { name: 'Relatos' })).toBeFocused();
    await expect(daAna).toHaveURL(/\/conta\?aba=relatos$/);
    await expect(meusRelatos(daAna)).toContainText('Você ainda não enviou nenhum relato.');
    await expect(formulario(daAna)).toContainText('O gestor da sua empresa também vê o que você envia.');
    let navegacoes = 0;
    daAna.on('framenavigated', () => { navegacoes++; });

    const texto = `A busca da documentação não encontra tópicos com acento (${sufixo}).`;
    await formulario(daAna).getByLabel('Assunto').selectOption('defeito');
    await formulario(daAna).getByLabel('Mensagem').fill(texto);
    await anexar(daAna, CAPTURA);
    await expect(formulario(daAna)).toContainText('tela.png');
    await formulario(daAna).getByRole('button', { name: 'Enviar relato' }).click();
    const relato = meusRelatos(daAna).getByRole('article').filter({ hasText: texto });
    await expect(relato).toContainText('Novo');
    await expect(formulario(daAna).getByRole('status')).toContainText('Relato enviado.');
    expect(navegacoes).toBe(0);
    await capturar(daAna, 'real-1-enviado');

    // 3. O admin responde na gestão, com a captura recebida.
    const doAdmin = await entrar(browser, 'admin');
    await doAdmin.getByRole('link', { name: 'Relatos' }).click();
    await doAdmin.getByRole('button', { name: new RegExp(`Abrir o relato .*${sufixo}`) }).click();
    const detalhe = doAdmin.getByRole('article', { name: 'Detalhe do relato' });
    await expect(detalhe.getByRole('img', { name: /Captura de tela enviada/ })).toBeVisible();
    await detalhe.getByLabel('Resposta').fill('Corrigido: a busca agora ignora os acentos.');
    await detalhe.getByRole('button', { name: 'Responder' }).click();
    await expect(detalhe.getByTestId('resposta-atual')).toContainText('Corrigido');
    await capturar(doAdmin, 'real-2-admin-responde');

    // 4. A Ana volta à página e lê a resposta, ainda sem recarregar.
    await daAna.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(relato).toContainText('Em análise');
    await expect(relato).toContainText('Corrigido: a busca agora ignora os acentos.');
    expect(navegacoes).toBe(0);
    await capturar(daAna, 'real-3-resposta-lida');

    // 5. NEGATIVO: a Bia, da mesma empresa, não vê o relato da Ana; o gestor vê, como o aviso diz; o admin não tem a aba.
    const daBia = await entrar(browser, bia);
    await daBia.goto(`${WEB}/conta?aba=relatos`);
    await expect(meusRelatos(daBia)).toContainText('Você ainda não enviou nenhum relato.');
    await expect(daBia.getByText(texto)).toHaveCount(0);
    const daEmpresa = (await (await request.get(`${API}/api/relatos`, { headers: await tokenDe(request, gestor, NOVA_SENHA) })).json()) as { itens: { resumo: string }[] };
    expect(daEmpresa.itens.map((r) => r.resumo)).toContain(texto);
    await doAdmin.goto(`${WEB}/conta?aba=relatos`);
    await expect(doAdmin.getByRole('heading', { name: 'Sua conta' })).toBeVisible();
    await expect(doAdmin.getByRole('tab')).toHaveCount(0);
  });
});

const EXEMPLOS = [
  { id: 3, categoria: 'duvida', estado: 'resolvido', texto: 'Posso usar o mesmo login em duas máquinas?', criadoEm: '2026-12-28T13:12:00Z',
    resposta: 'Pode. Entre com o mesmo login na outra máquina e use o Sincronizar para trazer os seus projetos.', respondidoEm: '2026-12-28T17:30:00Z' },
  { id: 2, categoria: 'sugestao', estado: 'em-analise', texto: 'Mostrar na lista de projetos quando foi a última sincronização de cada um.', criadoEm: '2026-12-27T19:05:00Z', resposta: '', respondidoEm: null },
  { id: 1, categoria: 'defeito', estado: 'novo', texto: 'A busca da documentação não encontra tópicos com acento.', criadoEm: '2026-12-26T12:41:00Z', resposta: '', respondidoEm: null },
].map((r) => ({ ...r, atualizadoEm: r.criadoEm, chaveDoCliente: null }));

for (const [largura, altura] of [[1440, 960], [390, 844]] as const) {
  test.describe(`os estados em ${largura} px`, () => {
    test.use({ viewport: { width: largura, height: altura }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', colorScheme: 'light' });

    /** A sessão e a API de demonstração; `lista` e `envio` trocam a resposta das rotas dos relatos. */
    async function abrir(page: Page, { lista = EXEMPLOS as unknown, envio = 201, endereco = '/conta?aba=relatos' } = {}) {
      const agora = '2026-12-30T12:00:00Z';
      const recursos = ['controle-remoto', 'projetos', 'design'];
      await page.clock.setFixedTime(new Date(agora));
      await page.addInitScript((sessao) => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(sessao)), {
        token: 'token-da-ana', expiraEm: '2026-12-30T16:00:00Z', deveTrocarSenha: false, login: 'ana.souza', ehAdmin: false, papel: 'dev', empresa: 'Acme', plano: 'pro', recursos,
      });
      await page.route('**/api/**', async (rota) => {
        const caminho = new URL(rota.request().url()).pathname;
        const json = (corpo: unknown, status = 200) => rota.fulfill({ status, json: corpo, headers: { 'access-control-allow-origin': '*' } });
        if (caminho === '/api/conta') return json({ login: 'ana.souza', nome: 'Ana Souza', email: 'ana.souza@example.com', papel: 'dev', empresa: 'Acme', individual: false,
          assinaturaAtiva: true, urlGerenciarAssinatura: null, loginObrigatorio: false, plano: 'pro', recursos });
        if (caminho === '/api/relatos/meus') {
          if (lista === 'nunca') return;
          return lista === 'falha' ? json({ detail: 'O banco não respondeu.' }, 503) : json(lista);
        }
        if (caminho === '/api/relatos') return envio === 201 ? json({ id: 4, estado: 'novo', recebidoEm: agora }, 201) : json({ detail: 'O banco não respondeu.' }, envio);
        if (caminho === '/api/provisao/permissao') return json({ liberada: false, origem: '', regioes: [], regiaoPadrao: '', maximoDeFilas: 0 });
        return json([]);
      });
      await page.goto(endereco);
    }

    test('os relatos da proposta, e a aba Conta como antes', async ({ page }) => {
      await abrir(page);
      await expect(meusRelatos(page).getByRole('article')).toHaveCount(3);
      await expect(meusRelatos(page).getByRole('article').first()).toContainText('28/12/2026 10:12');
      await capturar(page, `relatos-${largura}`);

      await page.getByRole('tab', { name: 'Relatos' }).focus();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByRole('tab', { name: 'Conta' })).toBeFocused();
      await expect(page.getByRole('region', { name: 'Meu contexto' })).toBeVisible();
      await capturar(page, `conta-${largura}`);
    });

    test('lista vazia, carregando e erro', async ({ page }) => {
      await abrir(page, { lista: [] });
      await expect(meusRelatos(page)).toContainText('Você ainda não enviou nenhum relato.');
      await capturar(page, `vazio-${largura}`);
      await page.unrouteAll();
      await abrir(page, { lista: 'nunca' });
      await expect(meusRelatos(page).getByRole('status')).toHaveText('Carregando os seus relatos…');
      await capturar(page, `carregando-${largura}`);
      await page.unrouteAll();
      await abrir(page, { lista: 'falha' });
      await expect(meusRelatos(page).getByRole('alert')).toContainText('Não foi possível carregar os seus relatos.');
      await capturar(page, `erro-${largura}`);
    });

    test('a captura recusada e a falha no envio, sem perder o texto', async ({ page }) => {
      await abrir(page, { envio: 503 });
      const mensagem = formulario(page).getByLabel('Mensagem');
      await mensagem.fill('Um tema escuro para o site.');
      let envios = 0;
      page.on('request', (r) => { if (r.method() === 'POST') envios++; });
      await anexar(page, { name: 'contrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
      await expect(formulario(page).getByRole('alert')).toHaveText('contrato.pdf não é uma imagem PNG ou JPEG.');
      await anexar(page, { name: 'grande.png', mimeType: 'image/png', buffer: Buffer.concat([CAPTURA.buffer, Buffer.alloc(2 * 1024 * 1024)]) });
      await expect(formulario(page).getByRole('alert')).toHaveText('grande.png passa de 2 MB. Escolha uma imagem menor.');
      expect(envios).toBe(0);
      await capturar(page, `captura-recusada-${largura}`);

      await anexar(page, CAPTURA);
      await expect(formulario(page)).toContainText('tela.png');
      await formulario(page).getByRole('button', { name: 'Enviar relato' }).click();
      await expect(formulario(page).getByRole('alert')).toContainText('O relato não foi enviado.');
      await expect(mensagem).toHaveValue('Um tema escuro para o site.');
      await expect(formulario(page)).toContainText('tela.png');
      await capturar(page, `falha-no-envio-${largura}`);
    });
  });
}
