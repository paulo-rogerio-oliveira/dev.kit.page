import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { definirPlano, garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/**
 * (projeto sync, item 2) A recaptura real das telas do item a 1440x900, tema claro (o único do site), com os dados de
 * demonstração das propostas: a Empresa de demonstração, a gestora.demo, a bia.demo (Bia Demonstração) e os preços
 * gravados pelo admin. As imagens vão para test-results/recaptura-sync/ e entram na entrega pelo `devcli entrega --captura`.
 */
const PASTA = 'test-results/recaptura-sync';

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

async function capturar(page: Page, nome: string) {
  await expect(page.getByText('Carregando…', { exact: true })).toHaveCount(0);
  await page.mouse.move(0, 899);
  await page.screenshot({ path: `${PASTA}/${nome}.png` });
}

test('recaptura das telas do item 2 do projeto sync', async ({ browser, request }) => {
  await garantirSenhaDefinitiva(request);
  const { token } = await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json();
  const admin = { Authorization: `Bearer ${token}` };
  // Os preços como o admin os grava (o Pro, depois, pela própria tela).
  expect((await request.put(`${API}/api/planos/precos`, { headers: admin, data: { precos: [
    { plano: 'basico', periodicidade: 'mensal', valor: 39 }, { plano: 'basico', periodicidade: 'anual', valor: 390 },
    { plano: 'pro', periodicidade: 'mensal', valor: 75 }, { plano: 'pro', periodicidade: 'anual', valor: 750 },
  ] } })).ok()).toBeTruthy();
  const empresa = await (await request.post(`${API}/api/empresas`, { headers: admin, data: { nome: 'Empresa de demonstração', plano: 'Empresarial', assentos: 5 } })).json();
  const convite = await (await request.post(`${API}/api/empresas/${empresa.id}/gestores`, { headers: admin, data: { login: 'gestora.demo' } })).json();
  await definitiva(request, 'gestora.demo', convite.senhaInicial);
  const conta = await (await request.post(`${API}/api/usuarios`, { headers: admin, data: { login: 'bia.demo', nome: 'Bia Demonstração', papel: 'dev', empresaId: empresa.id } })).json();
  await definitiva(request, 'bia.demo', conta.senhaTemporaria);

  // 1. O usuário no Básico: a Minha conta (o início) e os três recursos do Pro com o cartão.
  const contexto = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  const page = await contexto.newPage();
  await entrar(page, 'bia.demo');
  await expect(page).toHaveURL(/\/conta$/);
  await expect(page.getByText(/Pro a partir de R\$ 75\/mês/)).toBeVisible();
  await capturar(page, 'navegacao-usuario-minha-conta-basico-1440');
  for (const [rota, nome] of [['/remote-control', 'board-usuario-remote-control-basico-1440'], ['/projetos', 'board-usuario-projetos-basico-1440'],
    ['/design', 'board-usuario-design-basico-1440']] as const) {
    await page.goto(rota);
    await expect(page.getByRole('link', { name: 'Ver meu plano' })).toBeVisible();
    await expect(page.getByText(/Pro a partir de R\$ 75\/mês/)).toBeVisible();
    await capturar(page, nome);
  }

  // 2. O admin na aba Planos: grava o preço do Pro e passa a bia.demo ao Pro pela tela (o aviso depois de gravar).
  const doAdmin = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })).newPage();
  await entrar(doAdmin, 'admin');
  await expect(doAdmin).toHaveURL(/\/dashboard$/);
  await doAdmin.goto('/planos');
  const pro = doAdmin.getByRole('region', { name: 'Pro', exact: true });
  await expect(pro.getByLabel('Preço mensal do Pro')).toHaveValue('R$ 75,00');
  await capturar(doAdmin, 'admin-planos-antes-1440');
  await pro.getByLabel('Preço mensal do Pro').fill('R$ 79,00');
  await pro.getByLabel('Preço anual do Pro').fill('R$ 790,00');
  await pro.getByRole('button', { name: 'Gravar os preços do Pro' }).click();
  await expect(doAdmin.getByRole('status')).toContainText('Preços do Pro gravados');
  await doAdmin.getByRole('group', { name: 'Plano de bia.demo' }).getByRole('button', { name: 'Pro' }).click();
  await expect(doAdmin.getByRole('status')).toContainText('Plano de bia.demo alterado para Pro.');
  await capturar(doAdmin, 'admin-planos-gravado-1440');

  // 3. O recurso funcionando: a bia.demo no Pro (a conta atualiza a sessão) abre o Remote control, os Projetos e o Design.
  await page.goto('/conta');
  await expect(page.getByRole('region', { name: /^Pro/ })).toBeVisible();
  await capturar(page, 'navegacao-usuario-minha-conta-pro-1440');
  await page.goto('/remote-control');
  await expect(page.getByText(/Nenhuma máquina cadastrada/)).toBeVisible();
  await capturar(page, 'board-usuario-remote-control-pro-1440');
  await page.goto('/projetos');
  await expect(page.getByRole('link', { name: 'Ver meu plano' })).toHaveCount(0);
  await capturar(page, 'board-usuario-projetos-pro-1440');
  // A gestora.demo (o perfil do gestor, sem mudança além do Remote control no menu).
  await definirPlano(request, 'gestora.demo', 'basico');
  const gestora = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })).newPage();
  await entrar(gestora, 'gestora.demo');
  await expect(gestora).toHaveURL(/\/dashboard$/);
  await capturar(gestora, 'navegacao-gestor-1440');
});
