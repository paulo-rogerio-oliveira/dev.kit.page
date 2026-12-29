import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { definirPlano, garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/**
 * (bugs-v9, item 3) A recaptura real da Venda no site a 1440x900, tema claro (o único do site), ao lado da proposta fixada
 * admin-planos v005: a aba Planos do admin antes e depois de tirar o Pro (e, depois, o cartão) da venda, e a landing e o /comprar
 * sem o desligado. Os dados são os de demonstração da proposta (a Empresa de demonstração, a gestora.demo, a bia.demo no Pro e os
 * preços gravados pelo admin). O roteiro também confere, pela API, que a compra nova do desligado é recusada. As imagens vão para
 * test-results/recaptura-venda/ e entram na entrega pelo `devcli entrega --captura`. As recusas conferidas vêm antes de qualquer chamada ao
 * gateway: com o Asaas configurado na máquina, o CPF (de teste) vai no pedido, e nada é cobrado.
 */
const PASTA = 'test-results/recaptura-venda';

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

async function capturar(page: Page, nome: string, alvo?: Locator) {
  await expect(page.getByText('Carregando…', { exact: true })).toHaveCount(0);
  await page.mouse.move(0, 899);
  if (alvo) await alvo.screenshot({ path: `${PASTA}/${nome}.png` });
  else await page.screenshot({ path: `${PASTA}/${nome}.png` });
}

test('recaptura da Venda no site (bugs-v9, item 3)', async ({ browser, request }) => {
  await garantirSenhaDefinitiva(request);
  const { token } = await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json();
  const admin = { Authorization: `Bearer ${token}` };
  expect((await request.put(`${API}/api/planos/precos`, { headers: admin, data: { precos: [
    { plano: 'basico', periodicidade: 'mensal', valor: 39 }, { plano: 'basico', periodicidade: 'anual', valor: 390 },
    { plano: 'pro', periodicidade: 'mensal', valor: 79 }, { plano: 'pro', periodicidade: 'anual', valor: 790 },
  ] } })).ok()).toBeTruthy();
  const empresa = await (await request.post(`${API}/api/empresas`, { headers: admin, data: { nome: 'Empresa de demonstração', plano: 'Empresarial', assentos: 5 } })).json();
  const convite = await (await request.post(`${API}/api/empresas/${empresa.id}/gestores`, { headers: admin, data: { login: 'gestora.demo' } })).json();
  await definitiva(request, 'gestora.demo', convite.senhaInicial);
  const conta = await (await request.post(`${API}/api/usuarios`, { headers: admin, data: { login: 'bia.demo', nome: 'Bia Demonstração', papel: 'dev', empresaId: empresa.id } })).json();
  await definitiva(request, 'bia.demo', conta.senhaTemporaria);
  await definirPlano(request, 'bia.demo', 'pro');
  await definirPlano(request, 'gestora.demo', 'basico');

  // 1. A aba Planos com tudo à venda; o admin tira o Pro da venda pela tela e grava.
  const doAdmin = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })).newPage();
  await entrar(doAdmin, 'admin');
  await expect(doAdmin).toHaveURL(/\/dashboard$/);
  await doAdmin.goto('/planos');
  const venda = doAdmin.getByRole('region', { name: 'Venda no site' });
  await expect(venda.getByRole('switch', { name: 'Pro' })).toHaveAttribute('aria-checked', 'true');
  await capturar(doAdmin, 'admin-planos-venda-tudo-a-venda-1440');
  await venda.getByRole('switch', { name: 'Pro' }).click();
  await venda.getByRole('button', { name: 'Gravar a venda no site' }).click();
  await expect(doAdmin.getByRole('status')).toContainText('Venda no site gravada: Básico, Pix e Cartão de crédito à venda; Pro fora da venda.');
  await expect(venda.getByText('fora da venda')).toBeVisible();
  await capturar(doAdmin, 'admin-planos-venda-pro-fora-da-venda-1440');

  // 2. A landing e o /comprar sem o Pro; a compra nova do Pro é recusada pela API (mesmo pedida direto).
  const visitante = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })).newPage();
  await visitante.goto('/');
  const planos = visitante.locator('#planos');
  await planos.scrollIntoViewIfNeeded();
  const precos = visitante.getByLabel('Planos da assinatura individual');
  await expect(precos.getByText('R$ 39/mês ou R$ 390/ano')).toBeVisible();
  await expect(precos.getByText('Pro', { exact: true })).toHaveCount(0);
  await capturar(visitante, 'landing-planos-sem-o-pro-1440', planos);
  await visitante.goto('/comprar?plano=pro-anual');
  await expect(visitante.getByLabel('Plano')).toHaveValue('basico-mensal');
  await expect(visitante.getByRole('option')).toHaveCount(2);
  await capturar(visitante, 'comprar-sem-o-pro-1440');
  const recusa = await request.post(`${API}/api/pagamentos/checkout`, { data: { email: 'rui@solo.com', nome: 'Rui', plano: 'pro', periodicidade: 'anual', documento: '529.982.247-25', forma: 'pix' } });
  expect(recusa.status(), await recusa.text()).toBe(409);
  expect((await recusa.json()).codigo).toBe('plano-fora-da-venda');

  // 3. O cartão também fora da venda: o /comprar fica só com o Pix, e a API recusa o cartão.
  await doAdmin.reload();
  await venda.getByRole('switch', { name: 'Cartão de crédito' }).click();
  await venda.getByRole('button', { name: 'Gravar a venda no site' }).click();
  await expect(doAdmin.getByRole('status')).toContainText('Venda no site gravada: Básico e Pix à venda; Pro e Cartão de crédito fora da venda.');
  await capturar(doAdmin, 'admin-planos-venda-pro-e-cartao-fora-da-venda-1440');
  await visitante.goto('/comprar');
  await expect(visitante.getByRole('radio')).toHaveCount(1);
  await expect(visitante.getByText('Pagamento por Pix')).toBeVisible();
  await capturar(visitante, 'comprar-sem-o-pro-e-sem-o-cartao-1440');
  const semCartao = await request.post(`${API}/api/pagamentos/checkout`, { data: { email: 'rui@solo.com', nome: 'Rui', plano: 'basico', documento: '529.982.247-25', telefone: '(11) 98765-4321', forma: 'cartao', cep: '01310-100', numeroDoEndereco: '1000' } });
  expect(semCartao.status(), await semCartao.text()).toBe(400);
  expect((await semCartao.json()).codigo).toBe('forma-desabilitada');
});
