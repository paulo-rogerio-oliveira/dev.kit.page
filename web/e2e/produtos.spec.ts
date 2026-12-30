import { expect, test, type Page } from '@playwright/test';
import { comoAdmin, entrar, gravarProjeto, maquina, novaConta, semRolagemLateral } from './produtos-cenario';

/** (new-sync, item 11) A aba Produtos contra a API de verdade; a máquina fala o mesmo contrato do dev.kit. */
const TEXTO = '# Padrão das telas\n\n```ts\nconst ação = (x: string) => `${x} <b>&amp;</b>`; // "aspas" e \'apóstrofo\'\n\tif (a && b) return "ç ã é 漢字 🚀";\n```\n'
  + 'Um parágrafo comprido, que não pode perder nada no caminho. '.repeat(400) + 'fim';

const cadastro = (page: Page, nome: string) => page.getByRole('region', { name: nome, exact: true });

test('o produto do site chega à máquina, o da máquina aparece no site, e o conflito deixa escolher', async ({ page, request }) => {
  const login = `ana.produtos.${Date.now()}`;
  const quem = await novaConta(request, await comoAdmin(request), login, 'Ana Souza', 'pro');
  const daMaquina = maquina(request, quem);
  await entrar(page, login);

  // Site → máquina, só pelo teclado: criar o produto e a Rule.
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Produtos' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Nenhum produto ainda' })).toBeVisible();
  await page.getByRole('button', { name: '+ Novo produto' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Novo produto' })).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await expect(page.getByLabel('Nome', { exact: true })).toBeFocused();
  await page.keyboard.type('Portal');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Site de pedidos, em Angular.');
  await page.getByLabel('Nome', { exact: true }).press('Enter');
  await expect(cadastro(page, 'Portal').getByText(/^Salvo às/)).toBeVisible();
  await page.getByRole('button', { name: '+ Nova Rule' }).press('Enter');
  await expect(page.getByLabel('Nome da Rule')).toBeFocused();
  await page.keyboard.type('Padrão das telas');
  await page.keyboard.press('Tab');
  await page.keyboard.type('angular');
  await page.getByRole('textbox', { name: 'Texto', exact: true }).fill(TEXTO);
  await page.getByRole('button', { name: 'Salvar Rule' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Editar a Rule Padrão das telas' })).toBeFocused();
  await expect(page.getByText('Vale nas tasks com angular')).toBeVisible();

  const [portal] = await daMaquina.listar();
  expect(portal.nome).toBe('Portal');
  const lida = (await daMaquina.obter(portal.id)).rules[0];
  expect(lida).toMatchObject({ descricao: 'Padrão das telas', conteudo: TEXTO, excluidaEm: null });

  // Máquina → site, com a mesma fidelidade.
  const cobranca = await daMaquina.criarProduto('API de cobrança', 'Boletos e Pix');
  await daMaquina.criarRule(cobranca.id, 'Contrato da API', TEXTO, { stack: 'dotnet' });
  await page.reload();
  await page.getByRole('button', { name: /API de cobrança/ }).click();
  await page.getByRole('button', { name: 'Editar a Rule Contrato da API' }).click();
  await expect(page.getByRole('textbox', { name: 'Texto', exact: true })).toHaveValue(TEXTO);

  // Desativar no site tira da máquina; ativar devolve.
  await page.getByRole('checkbox', { name: 'Ativa', exact: true }).uncheck();
  await page.getByRole('button', { name: 'Salvar Rule' }).click();
  await expect(page.getByText('Inativa', { exact: true })).toBeVisible();
  expect((await daMaquina.obter(cobranca.id)).rules[0].excluidaEm).not.toBeNull();
  await page.getByRole('button', { name: 'Editar a Rule Contrato da API' }).click();
  await page.getByRole('checkbox', { name: 'Ativa', exact: true }).check();
  await page.getByRole('button', { name: 'Salvar Rule' }).click();
  // O selo da lista, e não a caixa do editor, que tem o mesmo texto antes de gravar.
  await expect(page.getByRole('listitem').filter({ hasText: 'Contrato da API' }).getByText('Ativa', { exact: true })).toBeVisible();
  const ativa = (await daMaquina.obter(cobranca.id)).rules[0];
  expect(ativa).toMatchObject({ excluidaEm: null, conteudo: TEXTO });

  // A máquina envia enquanto a pessoa edita: as duas versões, e a escolha vale.
  await page.getByRole('button', { name: 'Editar a Rule Contrato da API' }).click();
  await page.getByRole('textbox', { name: 'Texto', exact: true }).fill('Versão do site');
  await daMaquina.alterarRule(cobranca.id, ativa, 'Versão da máquina');
  await page.getByRole('button', { name: 'Salvar Rule' }).click();
  await expect(page.getByRole('heading', { name: 'Esta Rule mudou em outra máquina' })).toBeFocused();
  await expect(page.getByLabel('Texto, a sua')).toHaveText('Versão do site');
  await expect(page.getByLabel('Texto, a gravada')).toHaveText('Versão da máquina');
  expect((await daMaquina.obter(cobranca.id)).rules[0].conteudo).toBe('Versão da máquina');
  await page.getByRole('button', { name: 'Ficar com a minha' }).click();
  await expect(cadastro(page, 'API de cobrança').getByText(/^Salvo às/)).toBeVisible();
  expect((await daMaquina.obter(cobranca.id)).rules[0].conteudo).toBe('Versão do site');

  // Excluir diz quem usa, e a máquina recebe a marca de excluído.
  await gravarProjeto(request, quem, 'pedidos', 'Pedidos do portal', ['Portal']);
  await page.reload();
  await page.getByRole('button', { name: /Portal/ }).click();
  await expect(page.getByRole('button', { name: /Portal/ })).toContainText('1 Rule · 1 projeto');
  await cadastro(page, 'Portal').getByRole('button', { name: 'Excluir', exact: true }).click();
  const dialogo = page.getByRole('dialog', { name: 'Excluir Portal?' });
  await expect(dialogo.getByText('Pedidos do portal')).toBeVisible();
  await dialogo.getByRole('button', { name: 'Excluir produto' }).click();
  await expect(page.getByText('Produto Portal excluído.')).toBeFocused();
  expect((await daMaquina.listar()).find((p) => p.nome === 'Portal')!.excluidoEm).not.toBeNull();
});

test('o voltar do navegador e o recarregar avisam antes de perder a alteração', async ({ page, request }) => {
  const login = `bia.produtos.${Date.now()}`;
  const quem = await novaConta(request, await comoAdmin(request), login, 'Bia Lima', 'pro');
  await maquina(request, quem).criarProduto('Portal', 'Site de pedidos');
  await entrar(page, login);
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Produtos' }).click();
  const descricao = page.getByLabel('Descrição');
  await descricao.fill('Alterada');
  await page.goBack();
  const aviso = page.getByRole('dialog', { name: 'Sair sem salvar?' });
  await expect(aviso).toBeVisible();
  await expect(page).toHaveURL(/\/produtos$/);
  await aviso.getByRole('button', { name: 'Continuar editando' }).click();
  await expect(descricao).toHaveValue('Alterada');

  let doNavegador = '';
  page.once('dialog', (d) => { doNavegador = d.type(); void d.dismiss(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => doNavegador).toBe('beforeunload');

  await page.goBack();
  await aviso.getByRole('button', { name: 'Descartar e sair' }).click();
  await expect(page).toHaveURL(/\/conta$/);
  await page.goForward();
  await expect(descricao).toHaveValue('Site de pedidos');
});

test('nome, descrição e Rule longos cabem no celular sem rolagem lateral', async ({ page, request }) => {
  const login = `rui.produtos.${Date.now()}`;
  const quem = await novaConta(request, await comoAdmin(request), login, 'Rui Prado', 'pro');
  const daMaquina = maquina(request, quem);
  const longo = await daMaquina.criarProduto('Produto-com-nome-comprido-sem-espaço-'.padEnd(80, 'x'), 'palavra'.repeat(70));
  await daMaquina.criarRule(longo.id, 'RuleComNomeCompridoSemEspaço'.repeat(6), 'x'.repeat(5000), { repositorio: `https://github.com/acme/${'repositorio'.repeat(20)}` });
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, login);
  await page.goto('/produtos');
  await expect(page.getByRole('button', { name: /^Editar a Rule/ })).toBeVisible();
  await semRolagemLateral(page);
  await page.getByRole('button', { name: /^Editar a Rule/ }).click();
  await expect(page.getByRole('textbox', { name: 'Texto', exact: true })).toBeVisible();
  await semRolagemLateral(page);
});
