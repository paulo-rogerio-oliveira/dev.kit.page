import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A prévia local contra a API em modo demonstração (projeto previa-completa, item 1): o aviso do login com as contas do
 * manifesto, cada conta entrando direto até a rota do seu início, e as rotas principais de cada perfil com o conteúdo da
 * semente — a navegação do admin e do gestor, Projetos e Design do Pro, a conta do gratuito e o checkout simulado.
 * As capturas vão para test-results/previa-capturas (a entrega da task as recolhe).
 */
const raiz = fileURLToPath(new URL('../..', import.meta.url));
const contas = (JSON.parse(readFileSync(join(raiz, '.devkit', 'previa.json'), 'utf8')) as {
  contas: { login: string; senha: string; perfil: string; papel: string; rotaInicial: string }[];
}).contas;
const capturas = join(fileURLToPath(new URL('..', import.meta.url)), 'test-results', 'previa-capturas');

async function capturar(pagina: Page, nome: string) {
  await pagina.screenshot({ path: join(capturas, `${nome}.png`), fullPage: true });
}

async function entrarPelaPrevia(pagina: Page, login: string) {
  const conta = contas.find((c) => c.login === login)!;
  await pagina.goto('/login');
  const aviso = pagina.getByRole('region', { name: 'Prévia de demonstração' });
  await aviso.getByRole('button', { name: `Entrar como ${conta.perfil} (${conta.login})` }).click();
  await expect(pagina).toHaveURL(new RegExp(`${conta.rotaInicial}$`));
  return conta;
}

test('o login mostra a prévia de demonstração com as contas do manifesto', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/login');
  const aviso = page.getByRole('region', { name: 'Prévia de demonstração' });
  await expect(aviso).toBeVisible();
  for (const conta of contas) {
    await expect(aviso.getByText(conta.perfil, { exact: true })).toBeVisible();
    await expect(aviso.getByText(conta.senha, { exact: true })).toBeVisible();
  }
  await capturar(page, '01-login-previa');
});

for (const conta of contas) {
  test(`${conta.perfil} (${conta.login}) entra direto e chega a ${conta.rotaInicial}`, async ({ page }) => {
    await entrarPelaPrevia(page, conta.login);
    await expect(page.getByRole('heading', { name: 'Defina a sua senha' })).toHaveCount(0);
    await capturar(page, `02-inicio-${conta.login}`);
  });
}

test('admin: Empresas, Usuários e Relatos com o conteúdo da semente', async ({ page }) => {
  await entrarPelaPrevia(page, 'admin');
  await page.getByRole('link', { name: 'Empresas' }).first().click();
  await expect(page.getByText('Empresa de demonstração').first()).toBeVisible();
  await capturar(page, '03-admin-empresas');
  await page.getByRole('link', { name: 'Usuários', exact: true }).first().click();
  for (const conta of contas)
    await expect(page.getByText(conta.login, { exact: true }).first()).toBeVisible();
  await capturar(page, '04-admin-usuarios');
  await page.getByRole('link', { name: 'Relatos' }).first().click();
  await expect(page.getByText(/tempo de cada etapa da task/).first()).toBeVisible();
  await capturar(page, '05-admin-relatos');
});

test('gestor: Usuários da empresa com o dev da demonstração', async ({ page }) => {
  await entrarPelaPrevia(page, 'gestora.demo');
  await page.getByRole('link', { name: 'Usuários da empresa' }).first().click();
  await expect(page.getByText('dev.demo').first()).toBeVisible();
  await capturar(page, '06-gestor-usuarios-da-empresa');
});

test('Pro: Projetos com o projeto de exemplo, Design com a tela e a conta com a assinatura', async ({ page }) => {
  await entrarPelaPrevia(page, 'pro.demo');
  await page.getByRole('link', { name: 'Projetos' }).first().click();
  await expect(page.getByText('Portal de demonstração').first()).toBeVisible();
  await capturar(page, '07-pro-projetos');
  await page.getByRole('link', { name: 'Design' }).first().click();
  await expect(page.getByText('Painel inicial').first()).toBeVisible();
  await capturar(page, '08-pro-design');
  await page.getByRole('link', { name: 'Minha conta' }).first().click();
  await expect(page.getByText('pro.demo').first()).toBeVisible();
  await capturar(page, '09-pro-conta');
});

test('gratuito: a conta sem assinatura e sem projetos', async ({ page }) => {
  await entrarPelaPrevia(page, 'gratis.demo');
  await page.getByRole('link', { name: 'Minha conta' }).first().click();
  await expect(page.getByText('gratis.demo').first()).toBeVisible();
  await capturar(page, '10-gratis-conta');
});

test('checkout simulado: a compra vai direto à compra concluída, sem gateway', async ({ page }) => {
  await page.goto('/comprar');
  await page.getByLabel('E-mail').fill('comprador@demo.invalid');
  await page.getByRole('button', { name: 'Ir para o pagamento' }).click();
  await expect(page).toHaveURL(/\/compra-concluida\?simulado=1/);
  await expect(page.getByRole('status')).toHaveText('Checkout simulado: nenhum pagamento foi cobrado.');
  await capturar(page, '11-checkout-simulado');
});
