import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/**
 * (termos, item 4) O cadastro das novidades do começo ao fim, com a API de verdade: o admin escreve o rascunho, que não sai na rota
 * pública; mostra no site, e ela o devolve; exclui com confirmação, e ele some. O usuário e o gestor não gravam nem abrem a tela.
 * (termos, item 5) O visitante acompanha na página /novidades, sem login; o usuário e o gestor chegam a ela pelo menu.
 */
const VERSAO = '901.10';

async function publicas(request: APIRequestContext) {
  const resposta = await request.get(`${API}/api/novidades`);
  expect(resposta.ok()).toBeTruthy();
  return (await resposta.json()) as { versao: string; titulo: string; situacao: string; itens: { tipo: string; texto: string }[] }[];
}

/** A página do site, relida, e o cartão da versão do cenário nela. */
async function noSite(visitante: Page, consulta = '') {
  const lida = visitante.waitForResponse((r) => r.url() === `${API}/api/novidades`);
  await visitante.goto(`/novidades${consulta}`);
  expect((await lida).ok()).toBeTruthy();
  await expect(visitante.getByRole('heading', { level: 1, name: 'Novidades' })).toBeVisible();
  await expect(visitante.getByText('Carregando as novidades…')).toHaveCount(0);
  return visitante.getByRole('heading', { level: 2, name: `Versão ${VERSAO} Vai sair`, exact: true });
}

test('o admin cria o rascunho, mostra no site, e o visitante o vê na página; excluir pede confirmação', async ({ page, request, browser }) => {
  await garantirSenhaDefinitiva(request);
  await page.goto('/login');
  await page.getByLabel('Login', { exact: true }).fill('admin');
  await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByRole('link', { name: 'Novidades', exact: true }).click();
  await expect(page).toHaveURL(/\/novidades\/gerenciar$/);

  await page.getByRole('button', { name: '+ Nova versão' }).click();
  const nova = page.getByRole('form', { name: 'Nova versão' });
  await nova.getByLabel('Versão', { exact: true }).fill(VERSAO);
  await nova.getByLabel('Título').fill('Do rascunho ao site');
  await nova.getByLabel('Previsão (opcional)').fill('em breve');
  await nova.getByLabel('Texto do item 1').fill('O primeiro item da versão.');
  await nova.getByRole('button', { name: '+ Item' }).click();
  await nova.getByLabel('Tipo do item 2').selectOption({ label: 'Correção' });
  await nova.getByLabel('Texto do item 2').fill('O segundo item da versão.');
  await nova.getByRole('button', { name: 'Gravar' }).click();

  const linha = page.getByRole('row', { name: /Do rascunho ao site/ });
  await expect(linha).toContainText('Rascunho');
  await expect(linha).toContainText('Vai sair');
  expect((await publicas(request)).map((n) => n.versao)).not.toContain(VERSAO);
  const visitante = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await expect(await noSite(visitante)).toHaveCount(0);

  const aberta = page.getByRole('form', { name: `Versão ${VERSAO}` });
  await aberta.getByLabel('Mostrar no site').check();
  await aberta.getByRole('button', { name: 'Gravar' }).click();
  await expect(linha).toContainText('Visível');
  expect((await publicas(request)).find((n) => n.versao === VERSAO)).toMatchObject({
    titulo: 'Do rascunho ao site', situacao: 'vai-sair',
    itens: [{ tipo: 'novo', texto: 'O primeiro item da versão.' }, { tipo: 'correcao', texto: 'O segundo item da versão.' }],
  });

  // O visitante, no celular: o cartão com a situação, a previsão e os itens, sem corte; o filtro da URL o esconde.
  await expect(await noSite(visitante, '?situacao=vai-sair')).toBeVisible();
  const cartao = visitante.getByRole('listitem').filter({ has: visitante.getByRole('heading', { name: 'Do rascunho ao site' }) });
  await expect(cartao).toContainText('Previsão: em breve');
  await expect(cartao.getByRole('listitem')).toHaveText(['Novo O primeiro item da versão.', 'Correção O segundo item da versão.']);
  expect(await visitante.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await visitante.getByRole('button', { name: 'Já saiu' }).click();
  await expect(visitante).toHaveURL(/\/novidades\?situacao=ja-saiu$/);
  await expect(cartao).toHaveCount(0);
  // O admin chega à mesma página pelo Ver no site.
  await page.getByRole('link', { name: 'Ver no site' }).click();
  await expect(page).toHaveURL(/\/novidades$/);
  await expect(page.getByRole('heading', { level: 2, name: `Versão ${VERSAO} Vai sair`, exact: true })).toBeVisible();
  await page.goBack();
  // De volta ao cadastro, a lista abre na primeira versão: a mais nova, que é a do cenário.
  await expect(aberta).toBeVisible();

  await aberta.getByRole('button', { name: 'Excluir versão' }).click();
  const confirmacao = page.getByRole('dialog', { name: `Excluir a versão ${VERSAO}?` });
  await confirmacao.getByRole('button', { name: 'Cancelar' }).click();
  await expect(linha).toBeVisible();
  await aberta.getByRole('button', { name: 'Excluir versão' }).click();
  await confirmacao.getByRole('button', { name: 'Excluir versão' }).click();
  await expect(linha).toHaveCount(0);
  expect((await publicas(request)).map((n) => n.versao)).not.toContain(VERSAO);
  await expect(await noSite(visitante)).toHaveCount(0);
});

for (const papel of ['dev', 'gestor'] as const) {
  test(`o perfil ${papel} recebe 403 na API e não abre a tela`, async ({ page, request }) => {
    await garantirSenhaDefinitiva(request);
    const { token } = await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json();
    const headers = { Authorization: `Bearer ${token}` };
    const sufixo = Date.now();
    const empresa = await (await request.post(`${API}/api/empresas`, { headers, data: { nome: `Empresa das novidades ${sufixo}`, plano: 'Empresarial', assentos: 5 } })).json();
    const login = `${papel}.novidades.${sufixo}`;
    const conta = papel === 'gestor'
      ? await (await request.post(`${API}/api/empresas/${empresa.id}/gestores`, { headers, data: { login } })).json()
      : await (await request.post(`${API}/api/usuarios`, { headers, data: { login, nome: 'Sem acesso', papel, empresaId: empresa.id } })).json();
    const inicial = conta.senhaInicial ?? conta.senhaTemporaria;
    const primeiro = await (await request.post(`${API}/api/auth/login`, { data: { login, senha: inicial } })).json();
    const troca = await request.post(`${API}/api/auth/trocar-senha`, { headers: { Authorization: `Bearer ${primeiro.token}` }, data: { senhaAtual: inicial, novaSenha: NOVA_SENHA } });
    expect(troca.ok(), await troca.text()).toBeTruthy();
    const dele = { Authorization: `Bearer ${(await (await request.post(`${API}/api/auth/login`, { data: { login, senha: NOVA_SENHA } })).json()).token}` };

    const envio = { versao: '902', titulo: 'Não entra', itens: [], noSite: false };
    expect((await request.get(`${API}/api/admin/novidades`, { headers: dele })).status()).toBe(403);
    expect((await request.post(`${API}/api/admin/novidades`, { headers: dele, data: envio })).status()).toBe(403);
    expect((await request.put(`${API}/api/admin/novidades/1`, { headers: dele, data: { ...envio, revisao: 1 } })).status()).toBe(403);
    expect((await request.delete(`${API}/api/admin/novidades/1?revisao=1`, { headers: dele })).status()).toBe(403);

    await page.goto('/login');
    await page.getByLabel('Login', { exact: true }).fill(login);
    await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Novidades', exact: true }).click();
    await expect(page).toHaveURL(/\/novidades$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Novidades' })).toBeFocused();
    await page.goto('/novidades/gerenciar');
    await expect(page).not.toHaveURL(/\/novidades/);
  });
}
