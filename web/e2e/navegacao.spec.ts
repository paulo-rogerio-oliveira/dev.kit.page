import { createHash } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { garantirSenhaDefinitiva } from './admin';
import { prepararMatrix } from './matrix-cenario';
import { API, NOVA_SENHA } from './ambiente';

async function semTransbordo(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const contraste = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const rgba = (cor: string) => {
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = cor; ctx.fillRect(0, 0, 1, 1);
      const n = ctx.getImageData(0, 0, 1, 1).data; return [n[0], n[1], n[2], n[3] / 255];
    };
    const sobre = (a: number[], b: number[]) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3]));
    const luz = (c: number[]) => c.slice(0, 3).map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
      .reduce((s, n, i) => s + n * [.2126, .7152, .0722][i], 0);
    return [...document.querySelectorAll<HTMLElement>('.navegacao-link, .navegacao-localizacao a, .navegacao-menu-botao, .navegacao-grupo-titulo, .perfil-selo, .navegacao-inicio-marca, .navegacao-frase, .usuario-nome')]
      .filter(e => e.checkVisibility({ checkVisibilityCSS: true })).map(e => {
        const pais: HTMLElement[] = []; for (let p: HTMLElement | null = e; p; p = p.parentElement) pais.unshift(p);
        let fundo = [255, 255, 255]; for (const p of pais) fundo = sobre(rgba(getComputedStyle(p).backgroundColor), fundo);
        const texto = sobre(rgba(getComputedStyle(e).color), fundo);
        const [a, b] = [luz(texto), luz(fundo)].sort((x, y) => y - x);
        return { texto: e.textContent, contraste: (a + .05) / (b + .05) };
      }).filter(e => e.contraste < 4.5);
  });
  expect(contraste, 'Texto da navegação com contraste AA').toEqual([]);
}
async function menu(page: Page, largura: number) {
  if (largura === 390) await page.getByRole('button', { name: '☰ Menu' }).click();
  return page.getByRole('navigation', { name: 'Navegação principal' });
}

for (const largura of [1440, 390]) test(`URL direta, histórico, Design e teclado em ${largura}px`, async ({ page, request }) => {
  const c = await prepararMatrix(request);
  await page.setViewportSize({ width: largura, height: largura === 390 ? 844 : 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  // A imagem é apenas um dado fictício enviado à API temporária; as recapturas abaixo são do produto.
  await page.setContent('<html lang="pt-BR" style="color-scheme:light;background:white;color:black"><body><h1>Proposta fictícia para testar navegação</h1></body></html>');
  const png = await page.screenshot();
  const envio = await request.post(`${API}/api/design/versoes`, { headers: c.headers, multipart: {
    repositorio: 'https://example.test/demo/aplicacao', tela: 'navegacao', nome: 'Navegação de demonstração', numero: '1', tipo: 'proposta',
    origem: 'proposta', alvo: 'http://localhost/demo', tema: 'light', branch: 'feature/demo/navegacao', commit: 'a'.repeat(40),
    autorTipo: 'agente', runner: 'codex', imagem: { name: 'demo.png', mimeType: 'image/png', buffer: png },
  } });
  expect(envio.ok(), await envio.text()).toBeTruthy();
  const designs = await (await request.get(`${API}/api/design/projetos`, { headers: c.headers })).json();
  const design = designs[0], versao = design.telas[0].versoes[0];
  const chave = design.chave.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+|-+$/g, '') || 'projeto';
  const identidade = `${chave.slice(0, 48)}-${createHash('sha256').update(design.chave).digest('hex').slice(0, 16)}`;
  const proposta = { projeto: identidade, tela: 'navegacao', versao: 1, hash: versao.sha256 };
  const gravado = await request.put(`${API}/api/projetos/${c.projeto.id}`, { headers: c.headers, data: {
    ...c.projeto, situacao: 'aguardando', itens: c.projeto.itens.map((i: { numero: number }) => ({ ...i, design: { alteraTela: i.numero === 4, revisao: 1, propostas: i.numero === 4 ? [proposta] : [] } })),
  } });
  expect(gravado.ok(), await gravado.text()).toBeTruthy();
  // Login pelo formulário, sem reinjetar sessão durante refresh ou histórico.
  await page.goto('/login');
  await page.getByLabel('Login', { exact: true }).fill(c.sessao.login);
  await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  // O início do usuário é o Board (navegação por perfil): sem o voltar na própria página de início.
  await expect(page).toHaveURL(/\/board$/);
  await expect(page.getByRole('navigation', { name: 'Localização' }).getByText('início do usuário')).toBeVisible();
  await expect(page.getByText(/Carregando/)).toHaveCount(0);
  await semTransbordo(page);
  await page.screenshot({ path: `test-results/navegacao-capturas/inicio-usuario-${largura}.png`, fullPage: true });
  const principal = await menu(page, largura);
  await semTransbordo(page);
  await page.screenshot({ path: `test-results/navegacao-capturas/menu-aberto-${largura}.png`, fullPage: true });
  await expect(principal.getByRole('link', { name: 'Usuários', exact: true })).toHaveCount(0);
  await principal.getByRole('link', { name: 'Projetos', exact: true }).click();
  await page.getByRole('combobox', { name: 'Nível de compartilhamento' }).selectOption('usuario');
  await page.getByRole('combobox', { name: 'Situação do projeto' }).focus();
  await expect(page.getByRole('combobox', { name: 'Situação do projeto' })).toBeFocused();
  await page.getByRole('combobox', { name: 'Situação do projeto' }).selectOption('aguardando');
  await expect(page.getByRole('combobox', { name: 'Situação do projeto' })).toBeFocused();
  // Em 390 px a lista mora no Plano do projeto aberto: a entrada é o projeto ativo, pelo "Abrir projeto selecionado".
  const abrirProjeto = page.getByRole('link', { name: `Abrir projeto ${largura === 390 ? 'selecionado ' : ''}${c.projeto.nome}`, exact: true });
  await expect(abrirProjeto).toBeVisible();
  await semTransbordo(page);
  await page.screenshot({ path: `test-results/navegacao-capturas/projetos-lista-${largura}.png`, fullPage: true });
  await abrirProjeto.focus();
  await page.keyboard.press('Enter');
  const tituloDoProjeto = page.getByRole('article', { name: 'Detalhe do projeto' }).getByRole('heading', { name: c.projeto.nome, exact: true });
  await expect(tituloDoProjeto).toBeFocused();
  await semTransbordo(page);
  await page.screenshot({ path: `test-results/navegacao-capturas/projeto-detalhe-teclado-${largura}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Propostas visuais', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Propostas visuais', exact: true })).toBeFocused();
  const contexto = page.url();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Propostas visuais', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // (projeto visual · item 11) A aba em painel e imagem: a tela e a versão da legenda do container levam à versão no Design.
  await page.getByRole('link', { name: 'navegacao · v1', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Navegação de demonstração · v001' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Navegação de demonstração · v001' })).toBeVisible();
  await expect(page.getByRole('img', { name: /v001 proposta/ })).toBeVisible();
  await semTransbordo(page);
  await page.screenshot({ path: `test-results/navegacao-capturas/design-versao-${largura}.png`, fullPage: true });
  await page.getByRole('link', { name: '← Projetos', exact: true }).click();
  await expect(page).toHaveURL(contexto);
  await expect(tituloDoProjeto).toBeFocused();
  await expect(page.getByRole('combobox', { name: 'Nível de compartilhamento' })).toHaveValue('usuario');
  await expect(page.getByRole('combobox', { name: 'Situação do projeto' })).toHaveValue('aguardando');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Navegação de demonstração · v001' })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(contexto);
  await expect(tituloDoProjeto).toBeFocused();
  await page.getByRole('link', { name: '← Projetos', exact: true }).click();
  await expect(page).toHaveURL(/\/projetos\?nivel=usuario&situacao=aguardando$/);
  // O título da página é o do projeto ativo (proposta fixes-board-resumo v2): o foco volta a ele.
  await expect(page.getByRole('heading', { level: 1, name: c.projeto.nome, exact: true })).toBeFocused();
  const nav = await menu(page, largura);
  await nav.getByRole('link', { name: 'Design', exact: true }).click();
  await page.getByRole('button', { name: 'Uma', exact: true }).click();
  const urlDesign = page.url();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Uma', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Sobrepor', exact: true }).click();
  await page.goBack();
  await expect(page).toHaveURL(urlDesign);
  await expect(page.getByRole('button', { name: 'Uma', exact: true })).toHaveAttribute('aria-pressed', 'true');
  if (largura === 390) {
    const botao = page.getByRole('button', { name: '☰ Menu' });
    await botao.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Board', exact: true })).toBeFocused();
    await page.keyboard.press('Escape'); await expect(botao).toBeFocused();
    const foco = await botao.evaluate(e => ({ largura: parseFloat(getComputedStyle(e).outlineWidth), estilo: getComputedStyle(e).outlineStyle }));
    expect(foco.estilo).toBe('solid'); expect(foco.largura).toBeGreaterThanOrEqual(2);
    await expect(botao).toHaveAttribute('aria-expanded', 'false');
    await semTransbordo(page);
    await page.screenshot({ path: 'test-results/navegacao-capturas/menu-foco-390.png', fullPage: true });
  }
  await page.goto('/usuarios');
  await expect(page.getByText(/Acesso negado à seção solicitada/)).toBeVisible();
  await expect(page).toHaveURL(/\/board$/);
  // A API real recusa o token fictício; o destino continua no histórico ao recarregar o login.
  await page.evaluate(() => {
    const sessao = JSON.parse(sessionStorage.getItem('devkitpage.sessao')!);
    sessionStorage.setItem('devkitpage.sessao', JSON.stringify({ ...sessao, token: 'token-invalido-demonstracao' }));
  });
  await page.goto(new URL(contexto).pathname + new URL(contexto).search);
  await expect(page.getByRole('heading', { name: 'Entrar', exact: true })).toBeVisible();
  await page.reload();
  await page.getByLabel('Login', { exact: true }).fill(c.sessao.login);
  await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).toHaveURL(contexto);
});

/**
 * Gestor e usuário fictícios na base descartável; o admin é o semeado. Login pelo formulário em todos. Os logins
 * padrão são os das propostas (gestora.demo e bia.demo): criados uma vez por base e reaproveitados nas larguras.
 */
async function prepararPerfis(request: APIRequestContext, empresaNome = 'Empresa de demonstração', loginDoGestor = 'gestora.demo',
  loginDoUsuario = 'bia.demo') {
  await garantirSenhaDefinitiva(request);
  const jaExistem = (await Promise.all([loginDoGestor, loginDoUsuario].map(login =>
    request.post(`${API}/api/auth/login`, { data: { login, senha: NOVA_SENHA } })))).every(r => r.ok());
  if (jaExistem) return { admin: 'admin', gestor: loginDoGestor, usuario: loginDoUsuario };
  const { token } = await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json();
  const admin = { Authorization: `Bearer ${token}` };
  const criada = await request.post(`${API}/api/empresas`, { headers: admin, data: { nome: empresaNome, plano: 'Empresarial', assentos: 5 } });
  expect(criada.ok(), await criada.text()).toBeTruthy();
  const empresa = await criada.json();
  const convite = await request.post(`${API}/api/empresas/${empresa.id}/gestores`, { headers: admin, data: { login: loginDoGestor } });
  expect(convite.ok(), await convite.text()).toBeTruthy();
  const { senhaInicial } = await convite.json();
  await definitiva(request, loginDoGestor, senhaInicial);
  const conta = await request.post(`${API}/api/usuarios`, { headers: admin,
    data: { login: loginDoUsuario, nome: 'Bia Demonstração', papel: 'dev', empresaId: empresa.id } });
  expect(conta.ok(), await conta.text()).toBeTruthy();
  const { usuario, senhaTemporaria } = await conta.json();
  await definitiva(request, usuario.login, senhaTemporaria);
  return { admin: 'admin', gestor: loginDoGestor, usuario: usuario.login as string };
}
async function definitiva(request: APIRequestContext, login: string, senha: string) {
  const inicial = await (await request.post(`${API}/api/auth/login`, { data: { login, senha } })).json();
  const troca = await request.post(`${API}/api/auth/trocar-senha`, { headers: { Authorization: `Bearer ${inicial.token}` }, data: { senhaAtual: senha, novaSenha: NOVA_SENHA } });
  expect(troca.ok(), await troca.text()).toBeTruthy();
}
async function entrar(page: Page, login: string) {
  await page.goto('/login');
  await page.getByLabel('Login', { exact: true }).fill(login);
  await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
}

const PERFIS = [
  { chave: 'usuario', papel: 'Usuário', inicio: '/board', nomeDoInicio: 'Board', marca: 'início do usuário',
    grupos: [['Trabalho', ['Board', 'Projetos', 'Design', 'Catálogo']], ['Empresa', ['Repositórios e convenções']], ['Conta', ['Minha conta']]],
    negados: ['Uso da empresa', 'Uso do dev.kit', 'Empresas', 'Usuários', 'Usuários da empresa', 'Catálogo da empresa', 'Relatos'], proibida: '/usuarios' },
  { chave: 'gestor', papel: 'Gestor', inicio: '/dashboard', nomeDoInicio: 'Uso da empresa', marca: 'início do gestor',
    grupos: [['Empresa', ['Uso da empresa', 'Usuários da empresa', 'Catálogo da empresa', 'Repositórios e convenções', 'Relatos']],
      ['Trabalho', ['Board', 'Projetos', 'Design', 'Catálogo']], ['Conta', ['Minha conta']]],
    negados: ['Uso do dev.kit', 'Empresas', 'Usuários'], proibida: '/empresas' },
  { chave: 'admin', papel: 'Admin', inicio: '/dashboard', nomeDoInicio: 'Uso do dev.kit', marca: 'início do admin',
    grupos: [['Administração', ['Uso do dev.kit', 'Empresas', 'Usuários', 'Relatos']], ['Trabalho', ['Board', 'Projetos', 'Design', 'Catálogo']], ['Conta', ['Minha conta']]],
    negados: ['Uso da empresa', 'Usuários da empresa', 'Catálogo da empresa', 'Repositórios e convenções'], proibida: '/empresa/conhecimento' },
] as const;

for (const largura of [1440, 390]) test(`perfis usuário, gestor e admin: início, menu, trilha, voltar, acesso negado e sessão expirada em ${largura}px`, async ({ browser, request }) => {
  const logins = await prepararPerfis(request);
  for (const perfil of PERFIS) {
    const contexto = await browser.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 900 } });
    const page = await contexto.newPage();
    // Login pelo formulário, sem retorno: cai no início do perfil.
    await entrar(page, logins[perfil.chave]);
    await expect(page).toHaveURL(new RegExp(`${perfil.inicio}$`));
    const local = page.getByRole('navigation', { name: 'Localização' });
    await expect(local.getByText(perfil.nomeDoInicio, { exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(local.getByText(perfil.marca)).toBeVisible();
    await expect(page.getByRole('link', { name: /^← / })).toHaveCount(0);
    if (largura === 1440) await expect(page.getByRole('navigation', { name: 'Sessão' }).getByText(perfil.papel, { exact: true })).toBeVisible();
    await expect(page.getByText(/Carregando/)).toHaveCount(0);
    await semTransbordo(page);
    if (largura === 1440) await page.screenshot({ path: `test-results/navegacao-capturas/perfil-${perfil.chave}-1440.png` });
    // O menu agrupado na ordem do perfil, sem os destinos de outro perfil.
    const principal = await menu(page, largura);
    if (largura === 390) {
      await expect(principal.getByRole('link').first()).toBeFocused();
      await expect(page.locator('.navegacao-perfil').getByText(perfil.papel, { exact: true })).toBeVisible();
      await expect(principal.getByRole('button', { name: 'Sair' })).toBeVisible();
      // O Fechar em repouso, como na proposta: o ponteiro sai de cima do botão que abriu a gaveta.
      await page.mouse.move(195, 830);
      await semTransbordo(page);
      await page.screenshot({ path: `test-results/navegacao-capturas/menu-aberto-${perfil.chave}-390.png` });
    }
    const grupos = await principal.getByRole('group').evaluateAll(gs => gs.map(g => [
      g.querySelector('.navegacao-grupo-titulo')!.textContent,
      [...g.querySelectorAll('a')].map(a => a.childNodes[0].textContent),
    ]));
    expect(grupos).toEqual(perfil.grupos);
    for (const nome of perfil.negados) await expect(principal.getByRole('link', { name: nome, exact: true })).toHaveCount(0);
    // Fora do início: início › página e ← início; voltar e histórico.
    await principal.getByRole('link', { name: 'Minha conta', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sua conta' })).toBeFocused();
    await expect(local.getByRole('link', { name: perfil.nomeDoInicio, exact: true })).toHaveAttribute('href', perfil.inicio);
    await page.getByRole('link', { name: `← ${perfil.nomeDoInicio}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${perfil.inicio}$`));
    await page.goBack();
    await expect(page).toHaveURL(/\/conta$/);
    await expect(page.getByRole('heading', { name: 'Sua conta' })).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(new RegExp(`${perfil.inicio}$`));
    // Acesso negado: rota de outro perfil pela URL leva ao início do perfil, com o aviso.
    await page.goto(perfil.proibida);
    await expect(page.getByText(/Acesso negado à seção solicitada/)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${perfil.inicio}$`));
    // Sessão expirada no relógio: o login explica e devolve à página pedida.
    await page.goto('/conta');
    await expect(page.getByRole('heading', { name: 'Sua conta' })).toBeVisible();
    await page.evaluate(() => {
      const sessao = JSON.parse(sessionStorage.getItem('devkitpage.sessao')!);
      sessionStorage.setItem('devkitpage.sessao', JSON.stringify({ ...sessao, expiraEm: new Date(Date.now() - 60_000).toISOString() }));
    });
    await page.reload();
    await expect(page.getByText('Sua sessão expirou. Entre de novo.')).toBeVisible();
    await page.getByLabel('Login', { exact: true }).fill(logins[perfil.chave]);
    await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(/\/conta$/);
    await contexto.close();
  }
});

test('login e empresa longos truncam sem empurrar o selo nem o Sair', async ({ browser, request }) => {
  const login = `colaboradora.com.um.login.bem.longo.${Date.now()}`;
  const logins = await prepararPerfis(request, 'Empresa de Demonstração com Razão Social Extremamente Longa Ltda', login, `usuario.longo.${Date.now()}`);
  for (const largura of [1440, 1000]) {
    const contexto = await browser.newContext({ viewport: { width: largura, height: 900 } });
    const page = await contexto.newPage();
    await entrar(page, logins.gestor);
    await expect(page).toHaveURL(/\/dashboard$/);
    const sessao = page.getByRole('navigation', { name: 'Sessão' });
    const medidas = await sessao.evaluate(nav => {
      const caixa = (s: string) => nav.querySelector(s)!.getBoundingClientRect();
      const nome = nav.querySelector<HTMLElement>('.usuario-nome')!;
      return { truncado: nome.scrollWidth > nome.clientWidth, selo: caixa('.perfil-selo'), sair: caixa('.sair-da-sessao'), largura: innerWidth };
    });
    expect(medidas.truncado).toBe(true);
    expect(medidas.sair.right).toBeLessThanOrEqual(medidas.largura);
    expect(medidas.selo.right).toBeLessThanOrEqual(medidas.sair.left);
    await expect(sessao.getByRole('button', { name: 'Sair' })).toBeVisible();
    await semTransbordo(page);
    await page.screenshot({ path: `test-results/navegacao-capturas/nome-longo-${largura}.png` });
    await contexto.close();
  }
});
