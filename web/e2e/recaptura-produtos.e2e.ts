import { expect, test, type Page } from '@playwright/test';
import { API } from './ambiente';
import { comoAdmin, entrar, gravarProjeto, maquina, novaConta, semRolagemLateral } from './produtos-cenario';
import { definirPlano } from './admin';

/**
 * (new-sync, item 11) A recaptura da aba Produtos ao lado das propostas fixadas (produtos v001 e produtos-mobile v002), a 1440 e a
 * 390 px, com o navegador em claro e em escuro (o site só tem o tema claro). As imagens vão para test-results/recaptura-produtos/.
 */
const PASTA = 'test-results/recaptura-produtos';
const LARGURAS = [{ nome: '1440', width: 1440, height: 900 }, { nome: '390', width: 390, height: 844 }] as const;

/** Captura o estado nas duas larguras e nos dois temas do navegador: a página inteira, ou só a janela quando há um diálogo por cima. */
async function capturar(page: Page, estado: string, fullPage = true) {
  for (const { nome, ...tamanho } of LARGURAS) {
    await page.setViewportSize(tamanho);
    for (const tema of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' });
      await page.mouse.move(0, 0);
      await semRolagemLateral(page);
      await page.screenshot({ path: `${PASTA}/${estado}-${nome}-${tema === 'light' ? 'claro' : 'escuro'}.png`, fullPage });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('recaptura da aba Produtos', async ({ browser, request }) => {
  const admin = await comoAdmin(request);
  expect((await request.put(`${API}/api/planos/precos`, { headers: admin, data: { precos: [
    { plano: 'basico', periodicidade: 'mensal', valor: 39 }, { plano: 'basico', periodicidade: 'anual', valor: 390 },
    { plano: 'pro', periodicidade: 'mensal', valor: 79 }, { plano: 'pro', periodicidade: 'anual', valor: 790 },
  ] } })).ok()).toBeTruthy();
  const ana = await novaConta(request, admin, 'ana.souza', 'Ana Souza', 'pro');
  const daMaquina = maquina(request, ana);
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const lista = page.getByRole('region', { name: 'Seus produtos' });
  const portalNaTela = page.getByRole('region', { name: 'Portal', exact: true });
  await entrar(page, 'ana.souza');

  await page.goto('/produtos');
  await expect(page.getByRole('heading', { name: 'Nenhum produto ainda' })).toBeVisible();
  await capturar(page, 'vazio');
  await page.getByRole('button', { name: '+ Novo produto' }).click();
  await capturar(page, 'novo-produto');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('heading', { name: 'Nenhum produto ainda' })).toBeVisible();

  // Os dados da proposta.
  const portal = await daMaquina.criarProduto('Portal', 'Site de pedidos dos clientes, em Angular, com a API em .NET.');
  const movel = await daMaquina.criarProduto('Aplicativo mobile', 'Aplicativo dos clientes.');
  await daMaquina.criarProduto('API de cobrança', 'Boletos e Pix.');
  await daMaquina.criarRule(portal.id, 'Padrão das telas', '# Padrão das telas\n\n- Use os componentes do portal.\n- Botão de ação: `<app-botao tipo="primario">`.\n- Todo texto vem do arquivo de tradução.', { stack: 'angular' });
  const contrato = await daMaquina.criarRule(portal.id, 'Contrato da API', 'Toda rota nova entra no OpenAPI, com exemplo de sucesso e de erro.', { stack: 'dotnet' });
  const mensagens = await daMaquina.criarRule(portal.id, 'Mensagens ao cliente', 'Frases curtas, sem jargão.');
  await daMaquina.criarRule(portal.id, 'Migração antiga', 'Só para o banco legado.', { repositorio: 'https://github.com/acme/portal-legado', ativa: false });
  await daMaquina.criarRule(movel.id, 'Padrão das telas', 'Material 3.');
  await daMaquina.criarRule(movel.id, 'Versões aceitas', 'Android 10 em diante.');
  await gravarProjeto(request, ana, 'pedidos-2027', 'Pedidos 2027', ['Portal'], `Critérios do item:\n${'Cada linha descreve um caso do pedido, com o resultado esperado. '.repeat(60)}`);
  await gravarProjeto(request, ana, 'area-do-cliente', 'Área do cliente', ['Portal', 'Aplicativo mobile']);

  await page.goto(`/produtos?produto=${portal.id}`);
  await expect(lista.getByRole('button', { name: /Portal/ })).toContainText('4 Rules · 2 projetos');
  await expect(portalNaTela.getByText(/^Salvo às/)).toBeVisible();
  await capturar(page, 'com-dados');

  await page.getByRole('button', { name: 'Editar a Rule Padrão das telas' }).click();
  await capturar(page, 'editar-rule');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Editar a Rule Contrato da API' }).click();
  await page.getByRole('textbox', { name: 'Texto', exact: true }).fill('Toda rota nova entra no OpenAPI, com exemplo de sucesso, de erro e de limite.');
  await daMaquina.alterarRule(portal.id, contrato, 'Toda rota nova entra no OpenAPI e no cliente gerado do portal.');
  await page.getByRole('button', { name: 'Salvar Rule' }).click();
  await expect(page.getByRole('heading', { name: 'Esta Rule mudou em outra máquina' })).toBeVisible();
  await capturar(page, 'conflito');
  await lista.getByRole('button', { name: /Aplicativo mobile/ }).click();
  await expect(page.getByRole('dialog', { name: 'Sair sem salvar?' })).toBeVisible();
  await capturar(page, 'aviso-de-saida', false);
  await page.getByRole('button', { name: 'Descartar e sair' }).click();

  await lista.getByRole('button', { name: /Portal/ }).click();
  await portalNaTela.getByRole('button', { name: 'Excluir', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Pedidos 2027')).toBeVisible();
  await capturar(page, 'excluir', false);
  await page.getByRole('button', { name: 'Cancelar' }).click();

  // Salvar com a API fora: o escrito fica, e nada diz "Salvo".
  await page.route(`**/api/produtos/${portal.id}`, (rota) => rota.request().method() === 'PUT'
    ? rota.fulfill({ status: 503, contentType: 'application/problem+json', headers: { 'Access-Control-Allow-Origin': '*' }, json: { detail: 'O banco da API não respondeu. Tente de novo em instantes.' } }) : rota.fallback());
  await page.getByLabel('Descrição').fill('Site de pedidos dos clientes e dos vendedores.');
  await portalNaTela.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(portalNaTela.getByRole('alert')).toContainText('Não foi salvo.');
  await expect(portalNaTela.getByText(/^Salvo/)).toHaveCount(0);
  await capturar(page, 'erro-ao-salvar');
  await page.unroute(`**/api/produtos/${portal.id}`);

  // O Salvar do topo grava o produto e a Rule é recusada: a tela diz o que entrou e o que não.
  await page.getByRole('button', { name: 'Editar a Rule Mensagens ao cliente' }).click();
  await page.getByRole('textbox', { name: 'Texto', exact: true }).fill('Frases curtas, sem jargão e sem sigla.');
  await page.route(`**/api/produtos/${portal.id}/rules/*`, (rota) => rota.request().method() === 'PUT'
    ? rota.fulfill({ status: 503, contentType: 'application/problem+json', headers: { 'Access-Control-Allow-Origin': '*' }, json: { detail: 'O banco da API não respondeu. Tente de novo em instantes.' } }) : rota.fallback());
  await portalNaTela.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(portalNaTela.getByRole('alert')).toContainText('O produto foi salvo, mas a Rule não.');
  await capturar(page, 'erro-com-produto-salvo');
  await page.unroute(`**/api/produtos/${portal.id}/rules/*`);
  await daMaquina.alterarRule(portal.id, mensagens, 'Frases curtas, com o nome do cliente.');
  await page.getByLabel('Descrição').fill('Site de pedidos dos clientes, dos vendedores e dos parceiros.');
  await portalNaTela.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(portalNaTela.getByText(/O produto foi salvo; a sua Rule, ainda não/)).toBeVisible();
  await capturar(page, 'conflito-com-produto-salvo');
  page.once('dialog', (d) => void d.accept());

  let liberar = () => {};
  await page.route('**/api/produtos?inativas=true', async (rota) => { await new Promise<void>((ok) => { liberar = ok; }); await rota.abort().catch(() => {}); });
  await page.goto('/produtos');
  await expect(page.getByText('Carregando os seus produtos…')).toBeVisible();
  await expect(page.getByText('Nenhum produto ainda')).toHaveCount(0);
  await capturar(page, 'carregando');
  liberar();
  await page.unroute('**/api/produtos?inativas=true');
  await page.route('**/api/produtos?inativas=true', (rota) => rota.fulfill({ status: 503, contentType: 'application/problem+json', headers: { 'Access-Control-Allow-Origin': '*' },
    json: { detail: 'O banco da API não respondeu. Tente de novo em instantes.' } }));
  await page.goto('/produtos');
  await expect(page.getByRole('heading', { name: 'Não foi possível ler os seus produtos' })).toBeVisible();
  await expect(page.getByText('Nenhum produto ainda')).toHaveCount(0);
  await capturar(page, 'erro-da-api');
  await page.unroute('**/api/produtos?inativas=true');

  // As telas de projeto que mudaram: a descrição longa no editor do item e os produtos do site no Novo projeto.
  await page.goto('/projetos?slug=pedidos-2027&visao=ondas');
  await page.getByRole('button', { name: 'Editar item 1' }).click();
  await expect(page.getByLabel('Descrição')).toHaveValue(/resultado esperado\. $/);
  await capturar(page, 'item-descricao-longa', false);
  await page.getByRole('button', { name: 'Cancelar' }).click();
  const daEstacao = { contrato: 1, maquinaId: 'estacao-demo' };
  expect((await request.post(`${API}/api/remoto/heartbeat`, { headers: ana, data: { ...daEstacao, nome: 'Estação', versaoDevKit: '733', origem: 'servico', appAberto: true, estadoDoAgente: 'ativo', turnoEmAndamento: false } })).ok()).toBeTruthy();
  expect((await request.put(`${API}/api/remoto/retrato`, { headers: ana, data: { ...daEstacao, geradoEm: new Date().toISOString(), projetos: [], fluxos: [], pendencias: [] } })).ok()).toBeTruthy();
  expect((await request.put(`${API}/api/remoto/catalogo`, { headers: ana, data: { ...daEstacao, geradoEm: new Date().toISOString(), comandoId: null, workItems: [],
    repositorios: [{ nome: 'github.com/acme/portal', branchPadrao: 'main' }], fluxos: [], projetos: [], designs: [], produtos: [{ nome: 'Portal', rules: 3 }] } })).ok()).toBeTruthy();
  await page.goto('/remote-control');
  await page.getByRole('button', { name: '+ Novo projeto' }).click();
  await expect(page.getByLabel('Aplicativo mobile · 2 Rules · do site')).toBeVisible();
  await capturar(page, 'novo-projeto', false);

  // O plano mudou com a sessão aberta: a API recusa. Depois, no Básico desde o login: o cartão do Pro.
  await definirPlano(request, 'ana.souza', 'basico');
  await page.evaluate(() => { history.pushState({ idx: 9 }, '', '/produtos'); dispatchEvent(new PopStateEvent('popstate', { state: { idx: 9 } })); });
  await expect(page.getByRole('heading', { name: 'Você não tem acesso aos Produtos' })).toBeVisible();
  await capturar(page, 'sem-permissao');
  await novaConta(request, admin, 'bia.demo', 'Bia Demonstração', 'basico');
  const basico = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await entrar(basico, 'bia.demo');
  await basico.goto('/produtos');
  await expect(basico.getByRole('heading', { name: 'Pro Os Produtos são do plano Pro' })).toBeVisible();
  await expect(basico.getByText(/Pro a partir de R\$ 79\/mês/)).toBeVisible();
  await capturar(basico, 'basico');
});
