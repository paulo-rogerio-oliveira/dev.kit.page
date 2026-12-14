import { expect, test, type Page } from '@playwright/test';
import type { RevisaoDoDesenhoMatrix, RevisaoMatrix } from '../src/api/matrix';
import { API } from './ambiente';
import { prepararDesenho } from './matrix-desenho-cenario';

const DESENHO = '/projetos?slug=chat-recursos&visao=impactos';
const entrar = (page: Page, sessao: unknown) => page.addInitScript(s => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(s)), sessao);
const cartao = (page: Page, nome: string) => page.locator('.mx-desenho-area').getByRole('article', { name: `Impacto ${nome}`, exact: true });
const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('Desenho na API real: cartões, chips, setas, paleta, posição e o diálogo do impacto, sem derrubar avaliação', async ({ page, request }, info) => {
  const c = await prepararDesenho(request);
  await entrar(page, c.sessao);
  const cabecalhos: string[] = [];
  page.on('request', r => { if (r.url().includes('/api/matrix')) cabecalhos.push(r.headers()['x-devkit-matrix-desenho'] ?? 'ausente'); });
  await page.setViewportSize({ width: 1440, height: 1180 });
  await page.goto(DESENHO);

  // (a) As quatro visões, com o desenho por padrão; o cliente manda o cabeçalho do recurso em toda chamada da matriz.
  const visoes = page.getByRole('navigation', { name: 'Visões de Impactos' });
  await expect(visoes.getByRole('button', { name: 'Desenho', exact: true })).toHaveAttribute('aria-pressed', 'true');
  for (const nome of ['Grade', 'Mapa da aplicação ↗', 'Histórico']) await expect(visoes.getByRole('button', { name: nome, exact: true })).toBeVisible();
  await expect(page.getByText('dev.kit · mapa r1 · 4 impactos · 1 layer sem decisão')).toBeVisible();

  // (b) Cartão, chips (layer, avaliação, evidência), sem decisão e as setas só entre impactos, nas posições do documento de desenho.
  const chat = cartao(page, 'Chat da task'), contratos = cartao(page, 'Contratos e sincronização de projetos');
  await expect(chat.locator('.mx-cartao-chips .mx-chip-layer')).toHaveText(['Serviço', 'Desktop', 'Board', 'devcli']);
  await expect(chat.locator('.mx-chip-avaliacao')).toHaveText(['Avaliação de código · Serviço, devcli', 'Avaliação visual · Desktop, Board']);
  await expect(chat.locator('.mx-chip-evidencia')).toHaveText(['ChatDaTaskTests', 'Recaptura claro e escuro']);
  await expect(chat.locator('.mx-cartao-rotulo')).toHaveText('“recebe work item como recurso”');
  await expect(chat.locator('.mx-cartao-autor')).toHaveText('agente');
  await expect(cartao(page, 'Mensagens do Orquestrador às tasks').locator('.mx-cartao-autor')).toHaveText('você');
  await expect(contratos.locator('.mx-chip-sem-decisao')).toHaveText('devcli · sem decisão');
  await expect(page.locator('.mx-desenho-setas path[data-relacao]')).toHaveCount(3);
  await expect(page.getByRole('list', { name: 'Setas do desenho' }).getByRole('listitem')).toHaveText([
    'Chat da task impacta Contratos e sincronização de projetos', 'Chat da task impacta Campos e transição do work item',
    'Contratos e sincronização de projetos impacta Mensagens do Orquestrador às tasks']);
  await expect(chat).toHaveCSS('left', '16px'); await expect(chat).toHaveCSS('top', '150px');
  expect(await semRolagemLateral(page)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('desenho-1440-inicial.png') });

  // (c) A layer na porta de cima é gesto da API: a célula nasce valendo para a avaliação do cartão (nada fica "a definir"); o teclado move o cartão.
  const paleta = page.getByRole('complementary', { name: 'Paleta' });
  await paleta.getByRole('button', { name: /^Ligar a layer devcli/ }).dragTo(contratos);
  await expect(contratos.locator('.mx-cartao-chips .mx-chip-layer')).toHaveText(['Serviço', 'Board', 'devcli']);
  await expect(contratos.locator('.mx-chip-avaliacao')).toHaveText(['Avaliação de código · Serviço, Board, devcli']);
  await expect(contratos.locator('.mx-chip-sem-decisao')).toHaveCount(0);
  await expect(page.getByText('Salvar mapa e matriz grava a revisão da matriz: matriz r1 → r2 · +1 célula com dono.')).toBeVisible();
  await contratos.focus();
  await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight');
  await expect(contratos).toHaveCSS('left', '381px');
  await page.getByRole('button', { name: 'Aumentar o zoom' }).click();
  await expect(page.getByRole('status', { name: 'Zoom' })).toHaveText('110%');
  await page.getByRole('button', { name: 'Diminuir o zoom' }).click();
  await expect(page.getByRole('status', { name: 'Zoom' })).toHaveText('100%');
  await page.screenshot({ path: info.outputPath('desenho-1440-editado.png') });

  // Salvar mapa e matriz: simula e grava num clique a revisão da matriz (só a célula nova) e, depois dela, as posições no documento de desenho.
  await page.getByRole('button', { name: 'Salvar mapa e matriz', exact: true }).click();
  await expect(page.getByText(/Revisão r2 salva e disponível às tasks afetadas; posições no desenho r2\./)).toBeVisible();
  const matriz = await (await request.get(`${API}/api/matrix/devkit/matriz/chat-recursos`, { headers: c.headers })).json() as RevisaoMatrix[];
  expect(matriz.at(-1)!.documento.matriz!.celulas.find(x => x.id === 'contratos-devcli')).toMatchObject({ aplicavel: true, responsaveis: [{ id: 'item-1', item: 1 }],
    obrigacoes: [{ id: 'contratos-devcli.1', texto: 'Avaliação de código', evidenciaEsperada: 'Ida e volta preserva o anexo' }] });
  const desenho = await (await request.get(`${API}/api/matrix/devkit/matriz/chat-recursos/desenho`, { headers: c.headers })).json() as RevisaoDoDesenhoMatrix[];
  expect(desenho.map(r => r.versao)).toEqual([1, 2]);
  expect(desenho.at(-1)!.desenho.cartoes.find(x => x.componente === 'contratos')).toEqual({ componente: 'contratos', x: 381, y: 30 });

  // (d) Duplo clique abre o diálogo do impacto; descrição e rótulo vão à revisão sem célula alterada (não derrubam avaliação).
  await chat.dblclick();
  const dialogo = page.getByRole('dialog', { name: 'Chat da task' });
  await expect(dialogo.getByText('EDITAR IMPACTO · CHAT-DA-TASK')).toBeVisible();
  await expect(dialogo.getByLabel('Autor')).toHaveText('Agente · Claude Code (planejamento)');
  await expect(dialogo.getByLabel('Referência visual (opcional)')).toHaveValue('github.com-paulo-rogerio-oliveira-git.kit/agente-chat-seletor/3');
  await expect(dialogo.getByText('Nenhum: este impacto é a origem da alteração')).toBeVisible();
  await expect(dialogo.locator('.mx-chip-impacto')).toHaveText(['→ Contratos e sincronização de projetos', '→ Campos e transição do work item']);
  await expect(dialogo.getByText('Não se aplica · sem skill nova neste impacto')).toBeVisible();
  await expect(dialogo.locator('.mx-impacto-layer-nao-se-aplica .mx-chip')).toHaveClass(/mx-chip-layer/);
  await expect(dialogo.locator('.mx-impacto-origens').getByRole('button', { name: '+ Ligar' })).toBeVisible();
  await expect(dialogo.locator('.mx-impacto-secao .mx-chip-evidencia')).toHaveText(['ChatDaTaskTests · log de testes', 'Recaptura claro e escuro · PNG']);
  await dialogo.getByRole('textbox', { name: 'Rótulo do impacto' }).fill('recebe o work item anexado como recurso');
  await dialogo.getByRole('textbox', { name: 'Descrição' }).fill('Conversa da task no desktop e no Board: mensagens, anexos e recursos que o agente recebe.');
  await expect(dialogo.getByText('1 impacto alterado')).toBeVisible();
  await page.screenshot({ path: info.outputPath('dialogo-1440.png') });
  // O Salvar mapa e matriz do diálogo grava as duas revisões (aqui só a da matriz) e fecha o diálogo.
  await dialogo.getByRole('button', { name: 'Salvar mapa e matriz →' }).click();
  await expect(page.getByText('Revisão r3 salva e disponível às tasks afetadas. Histórico anterior preservado.')).toBeVisible();
  await expect(dialogo).toHaveCount(0);
  const depois = await (await request.get(`${API}/api/matrix/devkit/matriz/chat-recursos`, { headers: c.headers })).json() as RevisaoMatrix[];
  expect(depois.at(-1)!.documento.matriz!.componentes.find(x => x.id === 'chat-da-task')).toMatchObject({ rotulo: 'recebe o work item anexado como recurso',
    descricao: 'Conversa da task no desktop e no Board: mensagens, anexos e recursos que o agente recebe.', autor: { tipo: 'agente' } });
  expect(depois.at(-1)!.documento.matriz!.celulas).toEqual(depois.at(-2)!.documento.matriz!.celulas);
  await expect(chat.locator('.mx-cartao-rotulo')).toHaveText('“recebe o work item anexado como recurso”');

  // Cancelar devolve o rascunho ao da abertura do diálogo.
  await cartao(page, 'Campos e transição do work item').getByRole('button', { name: 'Editar impacto Campos e transição do work item' }).click();
  const campos = page.getByRole('dialog', { name: 'Campos e transição do work item' });
  await campos.getByRole('textbox', { name: 'Rótulo do impacto' }).fill('rótulo descartado');
  await campos.getByRole('button', { name: 'Cancelar' }).click();
  await expect(cartao(page, 'Campos e transição do work item').locator('.mx-cartao-rotulo')).toHaveText('“lê o anexo sem mudar o estado”');
  await expect(page.getByRole('button', { name: 'Salvar mapa e matriz', exact: true })).toBeDisabled();

  // A grade e o diálogo da célula continuam como antes.
  await visoes.getByRole('button', { name: 'Grade', exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('button', { name: 'Chat da task × Serviço · chat-da-task-servico' }).filter({ visible: true }).click();
  await expect(page.getByRole('dialog').last().getByRole('textbox', { name: 'Como validar', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  expect(cabecalhos.length).toBeGreaterThan(4);
  expect(cabecalhos.every(h => h === '1'), JSON.stringify(cabecalhos)).toBeTruthy();
});

// (projeto visual · item 9) O planejamento pelo desenho: um gesto grava mapa e matriz numa operação; a célula mínima e a decisão única.
test('Planejar pelo desenho: o cartão novo pede a célula mínima, "As demais não se aplicam" decide de uma vez e Salvar mapa e matriz grava as duas revisões junto', async ({ page, request }, info) => {
  const c = await prepararDesenho(request);
  await entrar(page, c.sessao);
  await page.setViewportSize({ width: 1440, height: 1180 });
  const gestos: string[] = [], compostos: string[] = [];
  page.on('request', r => {
    if (r.url().endsWith('/gestos')) gestos.push((r.postDataJSON() as { tipo: string }).tipo);
    if (r.url().includes('/mapa-e-matriz')) compostos.push(`${r.method()} ${new URL(r.url()).search}`);
  });
  await page.goto(DESENHO);
  const paleta = page.getByRole('complementary', { name: 'Paleta' });

  // O cartão novo entra num gesto só (criar-cartao), com a caixa da decisão única das layers sem decisão.
  await paleta.getByRole('button', { name: 'Adicionar Prontidão da matriz e disparo ao desenho' }).click();
  const prontidao = cartao(page, 'Prontidão da matriz e disparo');
  await expect(prontidao.locator('.mx-chip-sem-decisao')).toHaveText(['Serviço · sem decisão', 'Desktop · sem decisão', 'Board · sem decisão', 'devcli · sem decisão', 'Catálogo · sem decisão']);
  await expect(prontidao.getByText('5 layers sem decisão: Serviço, Desktop, Board, devcli e Catálogo')).toBeVisible();
  await expect(page.getByText('dev.kit · mapa r1 · 5 impactos · 6 layers sem decisão')).toBeVisible();

  // Ligar a layer no cartão novo pede a célula mínima: o dono e a frase; critério e evidência são os do pedido do item.
  await paleta.getByRole('button', { name: /^Ligar a layer Serviço/ }).click();
  const celula = page.getByRole('form', { name: 'Nova célula do desenho' });
  await expect(celula.getByText('ⓘ Critério e evidência: os do pedido do item 1.')).toBeVisible();
  await expect(celula.getByRole('button', { name: 'Ligar' })).toBeDisabled();
  await celula.getByLabel('Frase').fill('o disparo só sai com a matriz pronta');
  await page.screenshot({ path: info.outputPath('desenho-1440-celula-minima.png') });
  await celula.getByRole('button', { name: 'Ligar' }).click();
  await expect(prontidao.locator('.mx-cartao-chips .mx-chip-layer')).toHaveText(['Serviço']);
  await expect(prontidao.locator('.mx-chip-avaliacao')).toHaveText(['o disparo só sai com a matriz pronta · Serviço']);
  await expect(celula).toHaveCount(0);

  // "As demais não se aplicam": o cartão já tem dono (o da célula mínima); as quatro restantes são decididas de uma vez, com o motivo.
  await expect(prontidao.getByText('4 layers sem decisão: Desktop, Board, devcli e Catálogo')).toBeVisible();
  await prontidao.getByRole('button', { name: 'As demais não se aplicam' }).click();
  const decisao = page.getByRole('form', { name: 'As demais não se aplicam' });
  await expect(decisao.getByLabel('Dono')).toHaveCount(0);
  await decisao.getByLabel('Motivo das demais não se aplicam').fill('o restante não muda nesta demanda');
  await page.screenshot({ path: info.outputPath('desenho-1440-decisao-unica.png') });
  await decisao.getByRole('button', { name: 'Decidir' }).click();
  await expect(prontidao.locator('.mx-chip-sem-decisao')).toHaveCount(0);
  await expect(page.getByText(/As demais layers de Prontidão da matriz e disparo não se aplicam \(4 layers decididas\)/)).toBeVisible();

  // Um componente que só existe no gesto nasce no mapa no mesmo gesto: o "+ Novo" o cadastra no mapa em edição e ele vira cartão.
  await paleta.getByRole('button', { name: '+ Novo' }).click();
  const novo = page.getByRole('form', { name: 'Novo componente no mapa' });
  await novo.getByLabel('Identificador estável').fill('anexos');
  await novo.getByLabel('Nome').fill('Anexos do item');
  await novo.getByLabel('Descrição').fill('Upload e leitura do anexo');
  await novo.getByRole('button', { name: 'Criar componente' }).click();
  await paleta.getByRole('button', { name: 'Adicionar Anexos do item ao desenho' }).click();
  await expect(cartao(page, 'Anexos do item').locator('.mx-cartao-autor')).toHaveText('você');
  await expect(page.getByText('Salvar mapa e matriz grava as duas revisões juntas: mapa r1 → r2 · +1 componente; matriz r1 → r2 · +1 célula com dono · +4 layers não se aplicam · +2 eixos.')).toBeVisible();
  expect(compostos).toEqual([]);

  // Salvar mapa e matriz: simula e grava numa operação só, cada documento com a sua versão esperada.
  await page.getByRole('button', { name: 'Salvar mapa e matriz', exact: true }).click();
  await expect(page.getByText(/Revisão r2 salva e disponível às tasks afetadas/)).toBeVisible();
  expect(compostos).toEqual(['PUT ?aplicar=false', 'PUT ?aplicar=true']);
  expect(gestos).toEqual(['criar-cartao', 'ligar-layer', 'decidir-as-demais', 'cadastrar-eixo', 'criar-cartao']);
  // As duas revisões entraram juntas: o mapa com o componente novo e a matriz apontando para ela, com as células da decisão.
  const mapa = await (await request.get(`${API}/api/matrix/devkit/mapa/devkit`, { headers: c.headers })).json() as RevisaoMatrix[];
  expect(mapa.at(-1)!.versao).toBe(2);
  expect(mapa.at(-1)!.documento.mapa!.componentes.at(-1)).toMatchObject({ id: 'anexos', nome: 'Anexos do item', papel: 'componente', autor: { tipo: 'usuario' } });
  const matriz = await (await request.get(`${API}/api/matrix/devkit/matriz/chat-recursos`, { headers: c.headers })).json() as RevisaoMatrix[];
  expect([matriz.at(-1)!.versao, matriz.at(-1)!.documento.matriz!.revisaoDoMapa]).toEqual([2, 2]);
  const m = matriz.at(-1)!.documento.matriz!;
  expect(m.componentes.map(x => x.id).slice(-2)).toEqual(['prontidao', 'anexos']);
  expect(m.celulas.find(x => x.id === 'prontidao-servico')).toMatchObject({ aplicavel: true, justificativa: 'o disparo só sai com a matriz pronta', responsaveis: [{ id: 'item-1', item: 1 }] });
  expect(m.celulas.filter(x => x.componente === 'prontidao' && !x.aplicavel).map(x => [x.layer, x.justificativa, x.responsaveis[0].id])).toEqual(
    ['desktop', 'board', 'devcli', 'catalogo'].map(l => [l, 'o restante não muda nesta demanda', 'item-1']));
  await expect(page.getByText('dev.kit · mapa r2 · 6 impactos · 6 layers sem decisão')).toBeVisible();
  await page.screenshot({ path: info.outputPath('desenho-1440-salvo.png') });
});

test('Desenho em 390 px: a lista dos cartões na ordem do Organizar, com os mesmos chips, e o diálogo em tela cheia', async ({ page, request }, info) => {
  const c = await prepararDesenho(request);
  await entrar(page, c.sessao);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(DESENHO);
  const lista = page.getByRole('list', { name: 'Impactos na ordem do Organizar' });
  await expect(lista.getByRole('article')).toHaveCount(4);
  expect(await lista.getByRole('article').evaluateAll(cartoes => cartoes.map(x => x.getAttribute('aria-label')))).toEqual(['Impacto Chat da task',
    'Impacto Contratos e sincronização de projetos', 'Impacto Campos e transição do work item', 'Impacto Mensagens do Orquestrador às tasks']);
  await expect(page.locator('.mx-desenho-quadro')).toBeHidden();
  const primeiro = lista.getByRole('article').first();
  await expect(primeiro.locator('.mx-chip-avaliacao')).toHaveText(['Avaliação de código · Serviço, devcli', 'Avaliação visual · Desktop, Board']);
  await expect(lista.locator('.mx-desenho-lista-seta').first()).toHaveText('impacta → Contratos e sincronização de projetos');
  expect(await semRolagemLateral(page)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('desenho-390.png'), fullPage: true });
  await primeiro.getByRole('button', { name: 'Editar impacto Chat da task' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Chat da task' });
  await expect(dialogo).toBeVisible();
  const caixa = (await dialogo.boundingBox())!;
  expect(caixa.width).toBeGreaterThanOrEqual(370);
  expect(await semRolagemLateral(page)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('dialogo-390.png') });
});

test('Desenho: o leitor só vê, Execução não move cartões e a API anterior deixa o desenho só leitura com o motivo', async ({ page, request, browser }, info) => {
  const c = await prepararDesenho(request);
  // O leitor: Execução, sem paleta nem portas; a API recusa a gravação do desenho (403).
  const leitor = await browser.newPage();
  await entrar(leitor, c.leitor);
  await leitor.setViewportSize({ width: 1440, height: 1000 });
  await leitor.goto(DESENHO);
  await expect(leitor.getByText('Somente leitura · edição exige editor ou dono.')).toBeVisible();
  await expect(leitor.getByRole('button', { name: '✎ Editar' })).toBeDisabled();
  await expect(leitor.getByRole('button', { name: '▶ Execução' })).toHaveAttribute('aria-pressed', 'true');
  await expect(leitor.getByRole('complementary', { name: 'Paleta' })).toHaveCount(0);
  await expect(leitor.getByRole('button', { name: 'Porta de cima de Chat da task: ligar layer' })).toBeDisabled();
  // O leitor vê o login (longo) do dono como autor de "Mensagens": a marca se corta e o título continua legível, em linhas de palavras.
  const mensagens = cartao(leitor, 'Mensagens do Orquestrador às tasks');
  await expect(mensagens.locator('.mx-cartao-autor')).toHaveText('demonstrac…');
  await expect(mensagens.locator('.mx-cartao-autor')).toHaveAttribute('title', `Usuário · ${c.sessao.login}`);
  // Antes da correção o título ficava com uma letra por linha (cerca de 10 px de largura): uma palavra por linha é o mínimo.
  const titulo = (await mensagens.locator('.mx-cartao-titulo strong').boundingBox())!;
  expect(titulo.width, JSON.stringify(titulo)).toBeGreaterThan(85);
  expect(titulo.height, JSON.stringify(titulo)).toBeLessThan(72);
  await cartao(leitor, 'Chat da task').dblclick();
  const consulta = leitor.getByRole('dialog', { name: 'Chat da task' });
  await expect(consulta.getByRole('textbox', { name: 'Rótulo do impacto' })).toBeDisabled();
  await expect(consulta.getByRole('button', { name: 'Salvar mapa e matriz →' })).toHaveCount(0);
  await leitor.keyboard.press('Escape');
  const recusa = await request.put(`${API}/api/matrix/devkit/matriz/chat-recursos/desenho?aplicar=true`, {
    headers: { Authorization: `Bearer ${c.leitor.token}`, 'X-DevKit-Matrix-Desenho': '1' }, data: { versaoEsperada: 1, desenho: c.cenario.desenho } });
  expect(recusa.status()).toBe(403);
  await leitor.screenshot({ path: info.outputPath('desenho-leitor-1440.png') });
  await leitor.setViewportSize({ width: 390, height: 844 });
  const naLista = leitor.getByRole('list', { name: 'Impactos na ordem do Organizar' }).getByRole('article', { name: 'Impacto Mensagens do Orquestrador às tasks' });
  await expect(naLista.locator('.mx-cartao-autor')).toHaveText('demonstrac…');
  expect((await naLista.locator('.mx-cartao-titulo strong').boundingBox())!.width).toBeGreaterThan(180);
  await leitor.screenshot({ path: info.outputPath('desenho-leitor-390.png'), fullPage: true });
  await leitor.close();

  // O editor em Execução: o cartão não se move; voltar a Editar devolve a paleta.
  await entrar(page, c.sessao);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(DESENHO);
  await page.getByRole('button', { name: '▶ Execução' }).click();
  await expect(page.getByRole('complementary', { name: 'Paleta' })).toHaveCount(0);
  const chat = cartao(page, 'Chat da task');
  await chat.focus(); await page.keyboard.press('Shift+ArrowRight');
  await expect(chat).toHaveCSS('left', '16px');
  await page.getByRole('button', { name: '✎ Editar' }).click();
  await expect(page.getByRole('complementary', { name: 'Paleta' })).toBeVisible();

  // A API anterior não tem a rota do desenho (404): o desenho fica só leitura e diz por quê; nada é gravado; a grade segue editável.
  const gravacoes: string[] = [];
  page.on('request', r => { if (r.method() === 'PUT' && r.url().includes('/api/matrix')) gravacoes.push(r.url()); });
  await page.route('**/api/matrix/devkit/matriz/chat-recursos/desenho', rota => rota.fulfill({ status: 404, body: '' }));
  await page.reload();
  await expect(page.getByText(/^Desenho só leitura: a API deste servidor não serve o recurso matrix-desenho-v1\./)).toBeVisible();
  await expect(page.getByRole('button', { name: '✎ Editar' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '+ Componente' })).toBeDisabled();
  await page.screenshot({ path: info.outputPath('desenho-api-anterior-1440.png') });
  await page.getByRole('navigation', { name: 'Visões de Impactos' }).getByRole('button', { name: 'Grade', exact: true }).click();
  await page.getByRole('button', { name: 'Chat da task × Serviço · chat-da-task-servico' }).filter({ visible: true }).click();
  await expect(page.getByRole('dialog').last().getByRole('textbox', { name: 'Como validar', exact: true })).toBeEnabled();
  expect(gravacoes).toEqual([]);
});
