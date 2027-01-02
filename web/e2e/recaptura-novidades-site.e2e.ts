import { expect, test, type Page } from '@playwright/test';
import { garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/**
 * (termos, item 5) A recaptura real da página /novidades com os dados das propostas fixadas novidades v001 (1440x1050) e novidades-mobile
 * v001 (390 px): a lista, os filtros, os estados vazio, sem resultado e de erro, com login, e o menu da landing. As imagens vão para
 * test-results/recaptura-novidades-site/ e entram na entrega pelo `devcli entrega --captura`.
 */
const PASTA = 'test-results/recaptura-novidades-site';
const NOVIDADES = [
  { versao: '7', titulo: 'Finalização única', previsao: '', noSite: true, itens: [{ tipo: 'melhoria', texto: 'O projeto fecha com uma Pull Request por repositório.' }] },
  { versao: '8', titulo: 'Projetos em mais de uma máquina', previsao: '', noSite: true, itens: [
    { tipo: 'novo', texto: 'Sincronizar leva os projetos para outra máquina com o mesmo login.' }, { tipo: 'melhoria', texto: 'A janela Design abre maximizada, no padrão da tela de Projetos.' }] },
  { versao: '9', titulo: 'Mais perto de quem usa', previsao: 'janeiro de 2027', noSite: false, itens: [
    { tipo: 'novo', texto: 'Relatos na sua conta: envie um defeito, uma sugestão ou uma dúvida e veja a resposta no site.' },
    { tipo: 'melhoria', texto: 'Design: cada usuário do Pro tem as suas próprias 500 versões.' }, { tipo: 'correcao', texto: 'A digitação não trava mais durante as varreduras.' }] },
];

async function capturar(page: Page, nome: string, fullPage = false) {
  await page.mouse.move(0, 0);
  await expect(page.getByText('Carregando as novidades…')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), nome).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${PASTA}/${nome}.png`, fullPage });
}
const titulos = (page: Page) => page.getByRole('heading', { level: 2 });

test('recaptura das novidades no site (termos, item 5)', async ({ browser, request }) => {
  await garantirSenhaDefinitiva(request);
  const entrar = async (login: string, senha: string) => (await request.post(`${API}/api/auth/login`, { data: { login, senha } })).json();
  const admin = await entrar('admin', NOVA_SENHA);
  const headers = { Authorization: `Bearer ${admin.token}` };
  const abrir = async (largura: number, sessao?: object) => {
    const contexto = await browser.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 1050 }, colorScheme: 'light', reducedMotion: 'reduce' });
    if (sessao) await contexto.addInitScript((s) => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(s)), sessao);
    return contexto.newPage();
  };
  const desktop = await abrir(1440);
  const celular = await abrir(390);

  await desktop.goto('/novidades');
  await expect(desktop.getByText(/^Nenhuma novidade publicada ainda\./)).toBeVisible();
  await capturar(desktop, '05-sem-novidade-1440');
  await celular.goto('/novidades');
  await expect(celular.getByText(/^Nenhuma novidade publicada ainda\./)).toBeVisible();
  await capturar(celular, '11-sem-novidade-390', true);

  for (const data of NOVIDADES) expect((await request.post(`${API}/api/admin/novidades`, { headers, data })).status()).toBe(201);
  // A 9 ainda é um rascunho: não aparece, e o Vai sair fica sem resultado.
  await desktop.goto('/novidades?situacao=vai-sair');
  await expect(desktop.getByText('Nenhuma versão anunciada para sair no momento.')).toBeVisible();
  await capturar(desktop, '04-filtro-sem-resultado-1440');
  await celular.goto('/novidades?situacao=vai-sair');
  await expect(celular.getByText('Nenhuma versão anunciada para sair no momento.')).toBeVisible();
  await capturar(celular, '12-filtro-sem-resultado-390', true);

  const nove = ((await (await request.get(`${API}/api/admin/novidades`, { headers })).json()) as { id: number; versao: string; revisao: number }[]).find((n) => n.versao === '9')!;
  expect((await request.put(`${API}/api/admin/novidades/${nove.id}`, { headers, data: { ...NOVIDADES[2], noSite: true, revisao: nove.revisao } })).ok()).toBeTruthy();
  await desktop.goto('/novidades');
  await expect(titulos(desktop)).toHaveText(['Versão 9 Vai sair', 'Versão 8 Em produção', 'Versão 7 Já saiu']);
  await capturar(desktop, '01-todas-1440');
  await desktop.getByRole('button', { name: 'Já saiu' }).click();
  await expect(titulos(desktop)).toHaveText(['Versão 8 Em produção', 'Versão 7 Já saiu']);
  await capturar(desktop, '03-filtro-ja-saiu-1440');

  await celular.goto('/novidades');
  await expect(titulos(celular)).toHaveCount(3);
  await capturar(celular, '02-todas-390', true);
  // Do último cartão ao rodapé, os 54 px da proposta novidades-mobile v001.
  const baseDoCartao = await celular.locator('.versao-do-site').last().evaluate((e) => e.getBoundingClientRect().bottom);
  const topoDoRodape = await celular.getByRole('contentinfo').evaluate((e) => e.getBoundingClientRect().top);
  expect(Math.round(topoDoRodape - baseDoCartao)).toBe(54);

  // O erro: só a resposta da API é trocada; o Tentar de novo busca a de verdade.
  for (const [pagina, nome] of [[desktop, '06-erro-1440'], [celular, '13-erro-390']] as const) {
    await pagina.route(`${API}/api/novidades`, (rota) => rota.fulfill({ status: 503, contentType: 'application/problem+json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ detail: 'Este recurso ainda não está disponível. Tente mais tarde.' }) }), { times: 1 });
    await pagina.goto('/novidades');
    await expect(pagina.getByRole('alert')).toBeVisible();
    await capturar(pagina, nome, pagina === celular);
    await pagina.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(titulos(pagina)).toHaveCount(3);
  }

  // Com login: o gestor e o usuário, com as Novidades no menu.
  const empresa = await (await request.post(`${API}/api/empresas`, { headers, data: { nome: 'Empresa de demonstração', plano: 'Empresarial', assentos: 5 } })).json();
  const gestor = await (await request.post(`${API}/api/empresas/${empresa.id}/gestores`, { headers, data: { login: 'gestora.demo' } })).json();
  const usuario = await (await request.post(`${API}/api/usuarios`, { headers, data: { login: 'bia.demo', nome: 'Bia Demonstração', papel: 'dev', empresaId: empresa.id } })).json();
  const sessaoDe = async (login: string, inicial: string) => {
    const { token } = await entrar(login, inicial);
    expect((await request.post(`${API}/api/auth/trocar-senha`, { headers: { Authorization: `Bearer ${token}` }, data: { senhaAtual: inicial, novaSenha: NOVA_SENHA } })).ok()).toBeTruthy();
    return entrar(login, NOVA_SENHA);
  };
  const perfis = [['gestor', await sessaoDe('gestora.demo', gestor.senhaInicial)], ['usuario', await sessaoDe('bia.demo', usuario.senhaTemporaria)]] as const;
  for (const [i, [nome, sessao]] of perfis.entries()) {
    const logado = await abrir(1440, sessao);
    await logado.goto('/novidades');
    await expect(titulos(logado)).toHaveCount(3);
    await expect(logado.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Novidades' })).toHaveAttribute('aria-current', 'page');
    await capturar(logado, `0${7 + i}-${nome}-logado-1440`);
  }
  const gaveta = await abrir(390, perfis[1][1]);
  await gaveta.goto('/novidades');
  await expect(titulos(gaveta)).toHaveCount(3);
  await gaveta.getByRole('button', { name: /Menu/ }).click();
  await capturar(gaveta, '09-usuario-menu-390', true);

  await desktop.goto('/');
  await expect(desktop.getByRole('navigation', { name: 'Seções' }).getByRole('link', { name: 'Novidades' })).toBeVisible();
  await capturar(desktop, '10-menu-da-landing-1440');
});
