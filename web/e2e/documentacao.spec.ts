import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/**
 * (new-direction, item 6) A aba Documentação ponta a ponta, contra a API de verdade (a cópia do dev.kit.docs embutida): a API
 * só responde com login, o anônimo volta ao login, e o usuário (no Básico) navega pelo índice, abre um fluxo e segue um link
 * para outro tópico. Com DEVKIT_E2E_CAPTURAS, grava a recaptura da aba nos temas claro e escuro, em 1440 e 390.
 */
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function token(request: APIRequestContext, login: string, senha: string) {
  const resposta = await request.post(`${API}/api/auth/login`, { data: { login, senha } });
  expect(resposta.ok(), await resposta.text()).toBeTruthy();
  return ((await resposta.json()) as { token: string }).token;
}

/** Um usuário (papel dev) no plano Básico, de dados fictícios, com a senha definitiva. */
async function usuarioDeDemonstracao(request: APIRequestContext) {
  await garantirSenhaDefinitiva(request);
  const admin = bearer(await token(request, 'admin', NOVA_SENHA));
  const login = `dev.demonstracao.${Date.now()}`;
  const criado = await request.post(`${API}/api/usuarios`, { headers: admin, data: { login, nome: 'Dev de demonstração', papel: 'dev', empresaId: null } });
  expect(criado.ok(), await criado.text()).toBeTruthy();
  const { senhaTemporaria } = (await criado.json()) as { senhaTemporaria: string };
  const troca = await request.post(`${API}/api/auth/trocar-senha`, {
    headers: bearer(await token(request, login, senhaTemporaria)), data: { senhaAtual: senhaTemporaria, novaSenha: NOVA_SENHA },
  });
  expect(troca.ok(), await troca.text()).toBeTruthy();
  return login;
}

async function entrar(page: Page, login: string) {
  await page.goto('/login');
  await page.getByLabel('Login', { exact: true }).fill(login);
  await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/conta/);
}

test('NEGATIVO: a API da documentação recusa o anônimo (401) e a aba sem login volta ao login', async ({ page, request }) => {
  for (const rota of ['/api/docs/indice', '/api/docs/fluxo-tarefa-avaliada', '/api/docs/nao-existe'])
    expect((await request.get(`${API}${rota}`)).status(), rota).toBe(401);

  await page.goto('/documentacao');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
});

test('o usuário logado abre a aba pelo menu, navega pelo índice e lê um fluxo', async ({ page, request }) => {
  const login = await usuarioDeDemonstracao(request);
  // A API: o usuário logado recebe 200, e o tópico fora do índice, 404.
  const deUsuario = bearer(await token(request, login, NOVA_SENHA));
  expect((await request.get(`${API}/api/docs/indice`, { headers: deUsuario })).status()).toBe(200);
  expect((await request.get(`${API}/api/docs/nao-existe`, { headers: deUsuario })).status()).toBe(404);

  await page.setViewportSize({ width: 1440, height: 900 });
  await entrar(page, login);
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Documentação' }).click();
  await expect(page).toHaveURL(/\/documentacao$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Documentação' })).toBeVisible();

  const indice = page.getByRole('navigation', { name: 'Índice da documentação' });
  for (const grupo of ['Recursos do dev.kit', 'Fluxos', 'Fluxos de projeto']) await expect(indice.getByText(grupo, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Projetos e ondas' })).toBeVisible();
  // (ajuste-fluxos, item 3) O grupo Fluxos mostra os nomes de hoje, na ordem do índice; os ids das URLs não mudaram.
  const fluxosDoChat = indice.locator('[aria-labelledby="documentacao-grupo-fluxos"]').getByRole('link');
  await expect(fluxosDoChat).toHaveText(['Tarefa simples', 'Tarefa conduzida', 'Tarefa avaliada', 'Tela com aprovação', 'Tela avaliada']);
  await indice.getByRole('link', { name: 'Tarefa conduzida' }).click();
  await expect(page).toHaveURL(/\/documentacao\?topico=fluxo-dev$/);
  await expect(page.getByRole('article').getByRole('heading', { level: 2, name: 'Tarefa conduzida' })).toBeVisible();

  await indice.getByRole('link', { name: 'Tarefa avaliada' }).click();
  await expect(page).toHaveURL(/\/documentacao\?topico=fluxo-tarefa-avaliada$/);
  const topico = page.getByRole('article');
  await expect(topico.getByRole('heading', { level: 2, name: 'Tarefa avaliada' })).toBeVisible();
  await expect(topico.getByRole('heading', { level: 3, name: 'Como funciona' })).toBeVisible();
  await expect(topico.getByText(/^Fluxos · atualizado em \d{2}\/\d{2}\/\d{4} · dev\.kit\.docs [0-9a-f]{7}$/)).toBeVisible();
  await expect(indice.getByRole('link', { name: 'Tarefa avaliada' })).toHaveAttribute('aria-current', 'page');

  // A busca filtra o índice.
  await indice.getByRole('searchbox', { name: 'Procurar na documentação' }).fill('cherry');
  await expect(indice.getByRole('link')).toHaveText(['Cherry-pick']);
  await indice.getByRole('searchbox', { name: 'Procurar na documentação' }).fill('');

  // A URL direta de um tópico abre ele; a de um tópico fora do índice mostra o 404.
  await page.goto('/documentacao?topico=fluxo-implementar-item-de-projeto');
  await expect(page.getByRole('heading', { level: 2, name: 'implementar item de projeto' })).toBeVisible();
  await page.getByRole('article').getByRole('link', { name: 'Fechamento do projeto' }).first().click();
  await expect(page).toHaveURL(/topico=fluxo-fechamento-do-projeto$/);
  await page.goto('/documentacao?topico=nao-existe');
  await expect(page.getByRole('alert')).toHaveText('Este tópico não está na documentação.');

  const pasta = process.env.DEVKIT_E2E_CAPTURAS;
  if (!pasta) return;
  for (const largura of [1440, 390]) for (const colorScheme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: largura, height: largura === 390 ? 844 : 900 });
    await page.emulateMedia({ colorScheme });
    await page.goto('/documentacao?topico=fluxo-tarefa-avaliada');
    await expect(page.getByRole('article').getByRole('heading', { level: 3, name: 'Como funciona' })).toBeVisible();
    await page.screenshot({ path: `${pasta}/documentacao-tarefa-avaliada-${largura}-${colorScheme}.png`, fullPage: largura === 390 });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/documentacao?topico=fluxo-dev');
  await expect(page.getByRole('article').getByRole('heading', { level: 3, name: 'Como funciona' })).toBeVisible();
  // A página inteira: o grupo Fluxos completo (os cinco do chat) passa da dobra em 900.
  await page.screenshot({ path: `${pasta}/documentacao-grupo-fluxos-1440-light.png`, fullPage: true });
  await page.goto('/documentacao');
  await indice.getByRole('searchbox', { name: 'Procurar na documentação' }).fill('fluxo');
  await page.screenshot({ path: `${pasta}/documentacao-busca-1440-light.png` });
  await page.goto('/documentacao?topico=nao-existe');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.screenshot({ path: `${pasta}/documentacao-topico-inexistente-1440-light.png` });
});
