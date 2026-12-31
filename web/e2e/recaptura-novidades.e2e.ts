import { expect, test, type Page } from '@playwright/test';
import { garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/**
 * (termos, item 4) A recaptura real do cadastro das novidades a 1440x1080, com os dados da proposta fixada admin-novidades v001, e a
 * situação mudando sozinha: a 9 sai no GitHub falso e passa a Em produção sem ninguém editar o cadastro; com o GitHub fora do ar,
 * nada volta para trás. As imagens vão para test-results/recaptura-novidades/ e entram na entrega pelo `devcli entrega --captura`.
 */
const PASTA = 'test-results/recaptura-novidades';
const RELEASES = `http://127.0.0.1:${process.env.DEVKIT_E2E_RELEASES_PORT ?? 4198}`;
const NOVIDADES = [
  { versao: '7', titulo: 'Finalização única', previsao: '', noSite: true, itens: [{ tipo: 'melhoria', texto: 'A entrega fecha num passo só, com as notas à vista.' }] },
  { versao: '8', titulo: 'Projetos em mais de uma máquina', previsao: '', noSite: true, itens: [
    { tipo: 'novo', texto: 'O projeto continua em outra máquina, do ponto em que parou.' }, { tipo: 'melhoria', texto: 'O plano mostra as ondas e quem está em cada item.' }] },
  { versao: '9', titulo: 'Mais perto de quem usa', previsao: 'janeiro de 2027', noSite: false, itens: [
    { tipo: 'novo', texto: 'Relatos na sua conta: envie e acompanhe a resposta.' }, { tipo: 'melhoria', texto: 'Design: cada usuário do Pro tem o próprio limite.' },
    { tipo: 'correcao', texto: 'A digitação não trava mais em conversas longas.' }] },
];

async function capturar(page: Page, nome: string) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${PASTA}/${nome}.png` });
}

test('recaptura das novidades e a situação que vem da publicação (termos, item 4)', async ({ browser, request }) => {
  await garantirSenhaDefinitiva(request);
  const { token } = await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json();
  const headers = { Authorization: `Bearer ${token}` };
  for (const data of NOVIDADES) expect((await request.post(`${API}/api/admin/novidades`, { headers, data })).status()).toBe(201);
  const gravada = async () => ((await (await request.get(`${API}/api/admin/novidades`, { headers })).json()) as { id: number; versao: string; titulo: string; revisao: number; situacao: string }[]);
  const situacoes = async () => (await gravada()).map((n) => `${n.versao} ${n.situacao}`);
  expect(await situacoes()).toEqual(['9 vai-sair', '8 em-producao', '7 ja-saiu']);

  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1080 }, colorScheme: 'light' })).newPage();
  await page.goto('/login');
  await page.getByLabel('Login', { exact: true }).fill('admin');
  await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/novidades/gerenciar');
  const nove = page.getByRole('form', { name: 'Versão 9' });
  await expect(nove).toBeVisible();
  await capturar(page, '01-lista-e-cadastro-1440');

  await nove.getByRole('button', { name: 'Excluir versão' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await capturar(page, '02-excluir-pede-confirmacao-1440');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

  // A outra sessão grava no meio da edição: a segunda gravação recebe o conflito.
  await nove.getByLabel('Título').fill('Mais perto de você');
  const antes = (await gravada()).find((n) => n.versao === '9')!;
  expect((await request.put(`${API}/api/admin/novidades/${antes.id}`, { headers, data: { ...NOVIDADES[2], titulo: 'Mais perto de quem constrói', revisao: antes.revisao } })).ok()).toBeTruthy();
  await nove.getByRole('button', { name: 'Gravar' }).click();
  await expect(page.getByRole('button', { name: 'Ficar com a gravada' })).toBeVisible();
  expect((await gravada()).find((n) => n.versao === '9')!.titulo).toBe('Mais perto de quem constrói');
  await capturar(page, '03-conflito-de-edicao-1440');
  await page.getByRole('button', { name: 'Ficar com a gravada' }).click();
  await nove.getByLabel('Título').fill(NOVIDADES[2].titulo);
  await nove.getByLabel('Mostrar no site').check();
  await nove.getByRole('button', { name: 'Gravar' }).click();
  await expect(page.getByText('Versão 9 gravada: aparece no site.')).toBeVisible();
  const doAdmin = (await gravada()).find((n) => n.versao === '9')!;

  await page.getByRole('button', { name: '+ Nova versão' }).click();
  await expect(page.getByRole('form', { name: 'Nova versão' })).toBeVisible();
  await capturar(page, '04-nova-versao-1440');

  // A 9 sai: a situação muda sozinha, e a revisão do cadastro é a mesma.
  await request.post(`${RELEASES}/__publicar?tag=v9`);
  await expect.poll(situacoes, { timeout: 90_000, intervals: [5_000] }).toEqual(['9 em-producao', '8 ja-saiu', '7 ja-saiu']);
  expect((await gravada()).find((n) => n.versao === '9')!.revisao).toBe(doAdmin.revisao);
  await page.reload();
  await expect(page.getByRole('row', { name: /Mais perto de quem usa/ })).toContainText('Em produção');
  await capturar(page, '05-versao-9-publicada-1440');

  // O GitHub fora do ar, passado o minuto do cache: nada regride.
  await request.post(`${RELEASES}/__fora-do-ar`);
  await page.waitForTimeout(65_000);
  expect((await request.get(`${API}/api/versoes/ultima`)).status()).toBe(503);
  expect(await situacoes()).toEqual(['9 em-producao', '8 ja-saiu', '7 ja-saiu']);
  await page.reload();
  await expect(page.getByRole('row', { name: /Mais perto de quem usa/ })).toContainText('Em produção');
  await capturar(page, '06-github-fora-do-ar-1440');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${PASTA}/07-celular-390.png`, fullPage: true });
});
