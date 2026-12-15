import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse, delay } from 'msw';
import { vi } from 'vitest';
import { api } from '../api/cliente';
import type { EdicaoDoItem, Projeto, ResumoDoProjeto } from '../api/projetos';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenDoDev } from '../testes/servidor';

const p: Projeto = { id: 5, slug: 'fixes', nome: 'fixes', nivel: 'usuario', time: '', repositorios: ['org/app'],
  branch: 'feature/projeto-fixes', semanaConvertida: false, definicao: 'Definição', anexos: [], autonomia: true,
  paralelismo: 3, destinoDaPr: 'develop', situacao: 'aprovado', versao: 7, autor: 'Dev', atualizadoEm: '2026-11-25T12:00:00Z',
  podeApagar: true, papel: 'editor', featureId: 0, epicId: 0, iteracao: '', board: 'nao',
  fluxoPadrao: '14', agente: 'codex', modelo: 'gpt-6.1-sol', modelos: [{ agente: 'codex', modelo: 'gpt-6.1-sol' }],
  itens: [{ numero: 1, titulo: 'Cliente', descricao: 'Original', fluxo: '14', repositorios: [], componentes: ['web'],
    dependencias: [], onda: 1, workItemId: 0, situacao: 'planejado', tipo: '', prioridade: 1, horas: 0, branch: '' }] };
const resumo = (projeto: Projeto): ResumoDoProjeto => ({ ...projeto, totalDeItens: 1, itensConcluidos: 0,
  itensEmExecucao: 0, itensComPergunta: 0, itensFalhos: 0, progresso: 0, temPendencias: false, papel: projeto.papel! });
beforeEach(() => {
  servidor.use(
    http.get(`${API}/api/projetos/resumos`, () => HttpResponse.json([resumo(p), resumo({ ...p, id: 6, slug: 'outro', nome: 'Outro' })])),
    http.get(`${API}/api/projetos/:id`, ({ params }) => HttpResponse.json({ ...p, id: Number(params.id), nome: Number(params.id) === 5 ? 'fixes' : 'Outro' })),
    http.get(`${API}/api/projetos/:id/prontidao-disparo`, () => HttpResponse.json({ pendencia: 'Projeto sem matriz definida.' })),
    http.get(`${API}/api/projetos/:id/acessos`, () => HttpResponse.json({ recurso: 'projeto', projeto: 5, nome: 'fixes', papel: 'editor', dono: { id: 1, login: 'ana', nome: 'Ana' }, acessos: [], candidatos: [] })),
  );
});
afterEach(() => vi.restoreAllMocks());

it.each([1, 2])('entrada sem slug ou id oferece abertura do selecionado com %i projeto(s)', async quantidade => {
  servidor.use(http.get(`${API}/api/projetos/resumos`, () => HttpResponse.json(
    [resumo(p), resumo({ ...p, id: 6, slug: 'outro', nome: 'Outro' })].slice(0, quantidade))));
  renderizar('/projetos?nivel=usuario&extra=1', tokenDoDev());
  const abrir = await screen.findByRole('link', { name: 'Abrir projeto selecionado fixes' });
  expect(abrir).toHaveAttribute('href', '/projetos?nivel=usuario&extra=1&projeto=5');
  await userEvent.click(abrir);
  await waitFor(() => expect(within(screen.getByRole('article', { name: 'Detalhe do projeto' }))
    .getByRole('heading', { name: 'fixes' })).toHaveFocus());
});

it('destaque acompanha a primeira onda não integrada e conserva a onda real quando filtrada', async () => {
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...p, itens: [
    { ...p.itens[0], situacao: 'integrado' },
    { ...p.itens[0], numero: 2, titulo: 'Serviço', onda: 2 },
    { ...p.itens[0], numero: 3, titulo: 'Entrega', onda: 3 },
  ] })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  expect(await screen.findByRole('region', { name: 'Onda 2' })).toHaveAttribute('aria-current', 'step');
  expect(screen.getByRole('region', { name: 'Onda 1' })).not.toHaveAttribute('aria-current');
  await userEvent.type(screen.getByLabelText('Buscar item'), 'Entrega');
  expect(screen.getByRole('region', { name: 'Onda 3' })).not.toHaveAttribute('aria-current');
});

it('consulta resumos e somente o detalhe ativo; monta painéis ao abrir e reutiliza cache por versão', async () => {
  const lista = vi.spyOn(api, 'projetos');
  const detalhe = vi.spyOn(api, 'projeto');
  const matrizes = vi.spyOn(api, 'matrizes');
  renderizar('/projetos?slug=fixes&nivel=usuario&extra=1', tokenDoDev());
  await screen.findByText('Definição');
  expect(lista).not.toHaveBeenCalled();
  expect(detalhe).toHaveBeenCalledTimes(1);
  expect(detalhe.mock.calls[0][1]).toBe(5);
  expect(matrizes).not.toHaveBeenCalled();
  expect(screen.queryByRole('heading', { name: '1 · Cliente' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Ondas' }));
  expect(await screen.findByRole('heading', { name: '1 · Cliente' })).toBeInTheDocument();
  expect(detalhe).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: 'Plano' }));
  await userEvent.click(screen.getByRole('button', { name: /Outro/ }));
  await waitFor(() => expect(detalhe).toHaveBeenCalledTimes(2));
  await userEvent.click(screen.getByRole('button', { name: /fixes/ }));
  await screen.findByText('Definição');
  expect(detalhe).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('link', { name: 'Abrir projeto fixes' })).toHaveAttribute('href', '/projetos?nivel=usuario&extra=1&visao=plano&projeto=5');
});

it('aborta resposta antiga ao trocar de projeto e a tardia não substitui o atual', async () => {
  let cancelada = false;
  servidor.use(http.get(`${API}/api/projetos/5`, async ({ request }) => {
    request.signal.addEventListener('abort', () => { cancelada = true; });
    await delay(120); return HttpResponse.json(p);
  }));
  renderizar('/projetos?slug=fixes', tokenDoDev());
  // Enquanto o primeiro detalhe está pendente, um novo filtro troca o projeto ativo.
  await screen.findByText('Carregando detalhe do projeto…');
  await userEvent.selectOptions(screen.getByLabelText('Situação do projeto'), 'aguardando');
  await waitFor(() => expect(screen.queryByRole('article', { name: 'Detalhe do projeto' })).not.toBeInTheDocument());
  // A ausência de seleção também cancela a consulta em andamento.
  await waitFor(() => expect(cancelada).toBe(true));
});

it('cancelar e Escape não enviam gravação; retorna foco ao card', async () => {
  const gravar = vi.spyOn(api, 'editarItemDoProjeto');
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const botao = await screen.findByRole('button', { name: 'Editar item 1' });
  await userEvent.click(botao);
  const dialogo = screen.getByRole('dialog', { name: 'Editar item 1' });
  await userEvent.type(within(dialogo).getByLabelText('Título'), ' rascunho');
  fireEvent(dialogo, new Event('cancel', { bubbles: false, cancelable: true }));
  expect(gravar).not.toHaveBeenCalled();
  expect(botao).toHaveFocus();
  await userEvent.click(botao);
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(gravar).not.toHaveBeenCalled();
});

it('409 conserva rascunho; reler não substitui campos nem troca versão silenciosamente', async () => {
  const pedidos: EdicaoDoItem[] = [];
  servidor.use(http.put(`${API}/api/projetos/5/itens/1`, async ({ request }) => {
    pedidos.push(await request.json() as EdicaoDoItem);
    return HttpResponse.json({ detail: 'O projeto mudou' }, { status: 409 });
  }));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  await userEvent.click(await screen.findByRole('button', { name: 'Editar item 1' }));
  await userEvent.clear(screen.getByLabelText('Título'));
  await userEvent.type(screen.getByLabelText('Título'), 'Meu rascunho');
  await userEvent.click(screen.getByRole('button', { name: 'Salvar item' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('O projeto mudou');
  expect(screen.getByLabelText('Título')).toHaveValue('Meu rascunho');
  expect(screen.getByRole('button', { name: 'Salvar item' })).toBeDisabled();
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...p, versao: 8, itens: [{ ...p.itens[0], titulo: 'Outra pessoa' }] })));
  await userEvent.click(screen.getByRole('button', { name: 'Reler versão atual' }));
  await screen.findByText('Versão 8: Outra pessoa');
  expect(screen.getByLabelText('Título')).toHaveValue('Meu rascunho');
  expect(screen.getByRole('button', { name: 'Salvar item' })).toBeDisabled();
  expect(pedidos).toHaveLength(1);
  expect(pedidos[0].versaoEsperada).toBe(7);
});

it('salvar atualiza detalhe e versão com contrato mínimo sem aprovar nem disparar', async () => {
  const comando = vi.spyOn(api, 'enviarComandoRemoto');
  let pedido: EdicaoDoItem | null = null;
  servidor.use(http.put(`${API}/api/projetos/5/itens/1`, async ({ request }) => {
    pedido = await request.json() as EdicaoDoItem;
    return HttpResponse.json({ ...p, versao: 8, situacao: 'aguardando', itens: [{ ...p.itens[0], titulo: pedido.titulo }] });
  }));
  renderizar('/projetos?slug=fixes&situacao=aprovado&visao=ondas', tokenDoDev());
  await userEvent.click(await screen.findByRole('button', { name: 'Editar item 1' }));
  await userEvent.clear(screen.getByLabelText('Título')); await userEvent.type(screen.getByLabelText('Título'), 'Atualizado');
  await userEvent.click(screen.getByRole('button', { name: 'Salvar item' }));
  expect(await screen.findByRole('heading', { name: '1 · Atualizado' })).toBeInTheDocument();
  expect(screen.getByLabelText('Situação do projeto')).toHaveValue('aprovado');
  expect(screen.getByLabelText('Projeto ativo')).toHaveValue('5');
  expect(pedido).toEqual({ versaoEsperada: 7, titulo: 'Atualizado', descricao: 'Original', fluxo: '14', agente: '', modelo: '', dependencias: [], componentes: ['web'], prioridade: 1 });
  expect(comando).not.toHaveBeenCalled();
});

it.each([401, 403, 503])('trata falha %s da consulta sem usar snapshot de outro projeto', async status => {
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ detail: 'Acesso indisponível' }, { status })));
  renderizar('/projetos?slug=fixes', tokenDoDev());
  if (status === 401) expect(await screen.findByRole('heading', { name: /Entrar/i })).toBeInTheDocument();
  else expect(await screen.findByRole('alert')).toHaveTextContent('Acesso indisponível');
  expect(screen.queryByRole('button', { name: 'Editar item 1' })).not.toBeInTheDocument();
});

it('pedido enfileirado não afirma disparo e acompanha a recusa posterior do host', async () => {
  servidor.use(
    http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...p, itens: [{ ...p.itens[0], agente: 'codex', modelo: 'gpt-6.1-sol' }] })),
    http.get(`${API}/api/projetos/5/prontidao-disparo`, () => HttpResponse.json({ pendencia: null })),
    http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([{ maquinaId: 'host-demo', nome: 'Host isolado' }])),
    http.post(`${API}/api/remoto/comandos`, async ({ request }) => { const pedido = await request.json() as { id: string };
      return HttpResponse.json({ id: pedido.id, estado: 'na-fila', erro: '' }); }),
    http.get(`${API}/api/remoto/comandos/:id`, ({ params }) => HttpResponse.json({ id: params.id, estado: 'recusado', erro: 'A matriz mudou no host.' })),
  );
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const disparar = await screen.findByRole('button', { name: 'Disparar projeto' });
  await waitFor(() => expect(disparar).toBeEnabled());
  await userEvent.click(disparar);
  const enviar = await screen.findByRole('button', { name: 'Enviar pedido' });
  await waitFor(() => expect(enviar).toBeEnabled()); await userEvent.click(enviar);
  expect(await screen.findByText(/Pedido .*na-fila/)).toHaveTextContent('A execução é confirmada pelo host');
  expect(await screen.findByText(/A matriz mudou no host/)).toHaveTextContent('recusado');
  expect(screen.queryByText(/Projeto disparado/)).not.toBeInTheDocument();
});

it('falha de envio preserva ID do pedido para tentar de novo sem duplicar', async () => {
  const ids: string[] = [];
  servidor.use(
    http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([{ maquinaId: 'host-demo', nome: 'Host isolado' }])),
    http.post(`${API}/api/remoto/comandos`, async ({ request }) => { ids.push((await request.json() as { id: string }).id);
      return HttpResponse.json({ detail: 'Fila indisponível' }, { status: 503 }); }),
  );
  renderizar('/projetos?slug=fixes', tokenDoDev());
  const enviar = await screen.findByRole('button', { name: 'Gerar pacote' });
  await userEvent.click(enviar);
  expect(await screen.findByRole('alert')).toHaveTextContent('Fila indisponível');
  await userEvent.click(enviar);
  await waitFor(() => expect(ids).toHaveLength(2));
  expect(ids[0]).toBe(ids[1]);
  expect(screen.queryByRole('button', { name: 'Enviar pedido' })).not.toBeInTheDocument();
});

// ─── (visual · item 8, proposta fixes-board-ondas v37) O Disparar onda N no título da onda ───────────────────

/** O caso do pedido: a onda 1 com o 1 e o 2 integrados e o 5 rodando; a 2 com o 3 (depende do 2) pronto; a 3 com o 4 (do 2 e do 3). */
const comOndas: Projeto = { ...p, paralelismo: 2, itens: [
  { ...p.itens[0], numero: 1, titulo: 'Pacote', situacao: 'integrado', componentes: ['pacote'], agente: 'codex', modelo: 'gpt-6.1-sol' },
  { ...p.itens[0], numero: 2, titulo: 'Com você', situacao: 'integrado', componentes: ['com-voce'], agente: 'codex', modelo: 'gpt-6.1-sol' },
  { ...p.itens[0], numero: 5, titulo: 'Propostas', situacao: 'rodando', componentes: ['design'], agente: 'codex', modelo: 'gpt-6.1-sol' },
  { ...p.itens[0], numero: 3, titulo: 'Cancelar', onda: 2, dependencias: [2], componentes: ['ciclo'], agente: 'codex', modelo: 'gpt-6.1-sol' },
  { ...p.itens[0], numero: 4, titulo: 'Acompanhar', onda: 3, dependencias: [2, 3], componentes: ['acompanhar'], agente: 'codex', modelo: 'gpt-6.1-sol' },
] };

it('o Disparar onda N fica na onda com item pronto e manda a onda ao host; a onda que espera só diz o que aguarda', async () => {
  const enviados: { texto: string }[] = [];
  servidor.use(
    http.get(`${API}/api/projetos/5`, () => HttpResponse.json(comOndas)),
    http.get(`${API}/api/projetos/5/prontidao-disparo`, () => HttpResponse.json({ pendencia: null })),
    http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([{ maquinaId: 'desktop-paulo', nome: 'DESKTOP-PAULO' }])),
    http.post(`${API}/api/remoto/comandos`, async ({ request }) => { const pedido = await request.json() as { id: string; texto: string };
      enviados.push(pedido); return HttpResponse.json({ id: pedido.id, estado: 'na-fila', erro: '' }); }),
    http.get(`${API}/api/remoto/comandos/:id`, ({ params }) => HttpResponse.json({ id: params.id, estado: 'na-fila', erro: '' })),
  );
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const onda2 = await screen.findByRole('region', { name: 'Onda 2' });
  const disparar = within(onda2).getByRole('button', { name: 'Disparar onda 2' });
  await waitFor(() => expect(disparar).toBeEnabled());
  const onda3 = screen.getByRole('region', { name: 'Onda 3' });
  expect(within(onda3).getByText('aguarda o item 3')).toBeInTheDocument();
  expect(within(onda3).queryByRole('button', { name: /Disparar onda/ })).not.toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Onda 1' })).queryByRole('button', { name: /Disparar onda/ })).not.toBeInTheDocument();

  await userEvent.click(disparar);
  expect(within(onda2).getByText('Disparar onda 2 · fixes')).toBeInTheDocument();
  expect(within(onda2).getByText(/abre só o/)).toHaveTextContent('O pedido vai ao app do dev, que dispara a onda 2 com as mesmas regras: abre só o item 3 '
    + '(dependências integradas), no paralelismo 2, com componentes, memória e disco conferidos, e deixa o recibo no histórico. '
    + 'A onda 1 segue com o item 5 rodando. Enfileirar não confirma execução.');
  expect(disparar).toHaveAttribute('aria-expanded', 'true');   // o botão abre e fecha o pedido da onda, vermelho como na proposta
  expect(disparar).toHaveAttribute('aria-controls', 'pedido-da-onda-2');
  const enviar = within(onda2).getByRole('button', { name: 'Enviar pedido' });
  await waitFor(() => expect(enviar).toBeEnabled());
  await userEvent.click(enviar);

  expect(await screen.findByText(/Pedido .*na-fila/)).toHaveTextContent('A execução é confirmada pelo host');
  expect(JSON.parse(enviados[0].texto)).toEqual({ acao: 'disparar', projeto: 'fixes', onda: 2 });
  expect(within(onda2).queryByRole('button', { name: 'Enviar pedido' })).not.toBeInTheDocument();
  expect(screen.queryByText(/Onda 2 disparada/)).not.toBeInTheDocument();   // enfileirar não afirma o disparo
});

it('com o pedido de uma onda aberto, o Disparar das outras espera; o da própria onda fecha o pedido', async () => {
  const duasProntas = { ...comOndas, itens: comOndas.itens.map(i => i.numero === 4 ? { ...i, dependencias: [2] } : i) };
  servidor.use(
    http.get(`${API}/api/projetos/5`, () => HttpResponse.json(duasProntas)),
    http.get(`${API}/api/projetos/5/prontidao-disparo`, () => HttpResponse.json({ pendencia: null })),
    http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([{ maquinaId: 'desktop-paulo', nome: 'DESKTOP-PAULO' }])),
  );
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const onda2 = await screen.findByRole('region', { name: 'Onda 2' });
  const disparar2 = within(onda2).getByRole('button', { name: 'Disparar onda 2' });
  const disparar3 = within(screen.getByRole('region', { name: 'Onda 3' })).getByRole('button', { name: 'Disparar onda 3' });
  await waitFor(() => expect(disparar2).toBeEnabled());

  await userEvent.click(disparar2);
  expect(disparar2).toHaveAttribute('aria-expanded', 'true');
  expect(disparar3).toBeDisabled();   // um pedido de onda por vez

  await userEvent.click(disparar2);
  expect(disparar2).toHaveAttribute('aria-expanded', 'false');
  expect(within(onda2).queryByText('Disparar onda 2 · fixes')).not.toBeInTheDocument();
  expect(disparar3).toBeEnabled();
});

it('o bloqueio da prontidão desabilita o Disparar onda com o motivo, e nada é enviado', async () => {
  const comando = vi.spyOn(api, 'enviarComandoRemoto');
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json(comOndas)),
    http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([{ maquinaId: 'desktop-paulo', nome: 'DESKTOP-PAULO' }])));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const disparar = within(await screen.findByRole('region', { name: 'Onda 2' })).getByRole('button', { name: 'Disparar onda 2' });
  await waitFor(() => expect(disparar).toHaveAttribute('title', 'Projeto sem matriz definida.'));
  expect(disparar).toBeDisabled();
  expect(comando).not.toHaveBeenCalled();
});

it.each([['leitor', 'aprovado'], ['editor', 'pausado']])('%s com o projeto %s não recebe o Disparar onda nem a dica', async (papel, situacao) => {
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...comOndas, papel, situacao })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  await screen.findByRole('region', { name: 'Onda 2' });
  expect(screen.queryByRole('button', { name: /Disparar onda/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/aguarda o item/)).not.toBeInTheDocument();
});

it('a onda adiantada diz isso no título e não oferece de novo o que já abriu', async () => {
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...comOndas,
    itens: comOndas.itens.map(i => i.numero === 3 ? { ...i, situacao: 'rodando' } : i) })),
    http.get(`${API}/api/projetos/5/prontidao-disparo`, () => HttpResponse.json({ pendencia: null })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const onda2 = await screen.findByRole('region', { name: 'Onda 2' });
  expect(within(onda2).getByText('adiantada')).toBeInTheDocument();
  expect(within(onda2).queryByRole('button', { name: 'Disparar onda 2' })).not.toBeInTheDocument();
});

// ─── (visual · item 8, avaliação do código) D1, D2 e D3 no Board ───────────────────────────────────────────

const comMaquina = () => servidor.use(
  http.get(`${API}/api/projetos/5/prontidao-disparo`, () => HttpResponse.json({ pendencia: null })),
  http.get(`${API}/api/remoto/maquinas`, () => HttpResponse.json([{ maquinaId: 'desktop-paulo', nome: 'DESKTOP-PAULO' }])));

it('com mais prontos que vagas, o botão e a nota dizem o que abre e o que espera vaga', async () => {
  const doisProntos = { ...comOndas, itens: [...comOndas.itens,
    { ...p.itens[0], numero: 6, titulo: 'Painel', onda: 2, dependencias: [2], componentes: ['painel'], agente: 'codex', modelo: 'gpt-6.1-sol' }] };
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json(doisProntos)));
  comMaquina();
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const onda2 = await screen.findByRole('region', { name: 'Onda 2' });
  const disparar = within(onda2).getByRole('button', { name: 'Disparar onda 2' });
  await waitFor(() => expect(disparar).toBeEnabled());
  expect(disparar).toHaveAttribute('title', 'Abre o item 3 da onda 2 sem esperar a onda anterior; o item 6 espera vaga no paralelismo 2; '
    + 'o host confere e dispara com as mesmas regras.');

  await userEvent.click(disparar);
  expect(within(onda2).getByText(/abre só o/)).toHaveTextContent('O pedido vai ao app do dev, que dispara a onda 2 com as mesmas regras: abre só o item 3 '
    + '(dependências integradas), no paralelismo 2, com componentes, memória e disco conferidos, e deixa o recibo no histórico. '
    + 'O item 6 espera vaga no paralelismo 2. A onda 1 segue com o item 5 rodando. Enfileirar não confirma execução.');
});

it('sem vaga no paralelismo, o Disparar onda fica desabilitado com o porquê, e nada é enviado', async () => {
  const comando = vi.spyOn(api, 'enviarComandoRemoto');
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...comOndas,
    itens: comOndas.itens.map(i => i.numero === 1 ? { ...i, situacao: 'rodando' } : i) })));
  comMaquina();
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const disparar = within(await screen.findByRole('region', { name: 'Onda 2' })).getByRole('button', { name: 'Disparar onda 2' });
  await waitFor(() => expect(disparar).toHaveAttribute('title',
    'O paralelismo do projeto (2) está ocupado: o item 3 espera vaga — dispare quando um item em execução terminar.'));
  expect(disparar).toBeDisabled();
  expect(comando).not.toHaveBeenCalled();
});

it('enviado o pedido, o Disparar onda espera a resposta do host, e a recusa dele volta o botão com o motivo à vista', async () => {
  let estado = 'na-fila';
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json(comOndas)),
    http.post(`${API}/api/remoto/comandos`, async ({ request }) => { const pedido = await request.json() as { id: string };
      return HttpResponse.json({ id: pedido.id, estado: 'na-fila', erro: '' }); }),
    http.get(`${API}/api/remoto/comandos/:id`, ({ params }) => HttpResponse.json({ id: params.id, estado,
      erro: estado === 'recusado' ? 'Disparo não aconteceu · a onda 2 espera o Disparar do projeto.' : '' })));
  comMaquina();
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  const onda2 = await screen.findByRole('region', { name: 'Onda 2' });
  const disparar = within(onda2).getByRole('button', { name: 'Disparar onda 2' });
  await waitFor(() => expect(disparar).toBeEnabled());
  await userEvent.click(disparar);
  const enviar = within(onda2).getByRole('button', { name: 'Enviar pedido' });
  await waitFor(() => expect(enviar).toBeEnabled());
  await userEvent.click(enviar);

  await screen.findByText(/Pedido .*na-fila/);
  expect(disparar).toBeDisabled();
  expect(disparar.getAttribute('title')).toMatch(/^O pedido .+ ainda está na-fila: espere a resposta do host antes de outro disparo\.$/);

  estado = 'recusado';
  expect(await screen.findByText(/a onda 2 espera o Disparar do projeto/, undefined, { timeout: 4000 })).toHaveTextContent(/Pedido .*recusado/);
  await waitFor(() => expect(disparar).toBeEnabled());
});

it('antes do Disparar do projeto (nenhum item aberto ainda), a onda não oferece o Disparar onda nem a dica', async () => {
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...comOndas,
    itens: comOndas.itens.map(i => ({ ...i, situacao: 'planejado' })) })));
  comMaquina();
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  await screen.findByRole('region', { name: 'Onda 2' });
  expect(screen.queryByRole('button', { name: /Disparar onda/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/aguarda o item/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Disparar projeto' })).toBeInTheDocument();   // a ação é o Disparar do projeto
});

it('a onda que a varredura abriu depois de um falho não é adiantada; com um independente pendente antes dela, é', async () => {
  const depoisDoFalho = [
    { ...p.itens[0], numero: 1, titulo: 'Base', situacao: 'falhou', componentes: ['base'] },
    { ...p.itens[0], numero: 2, titulo: 'Rota', situacao: 'planejado', dependencias: [1], componentes: ['rota'] },
    { ...p.itens[0], numero: 3, titulo: 'Tela', onda: 2, situacao: 'rodando', componentes: ['tela'] },
  ];
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...comOndas, itens: depoisDoFalho })));
  comMaquina();
  const { unmount } = renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  expect(within(await screen.findByRole('region', { name: 'Onda 2' })).queryByText('adiantada')).not.toBeInTheDocument();
  unmount();

  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...comOndas,
    itens: [...depoisDoFalho, { ...p.itens[0], numero: 8, titulo: 'Independente', situacao: 'planejado', componentes: ['outro'] }] })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  expect(within(await screen.findByRole('region', { name: 'Onda 2' })).getByText('adiantada')).toBeInTheDocument();
});

it('leitor não recebe editor nem a ação de disparo (boards-estados: o leitor não vê ação)', async () => {
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...p, papel: 'leitor' })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  expect(await screen.findByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Disparar projeto' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Editar item 1' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '+ Item' })).not.toBeInTheDocument();
  expect(screen.queryByText(/Há itens sem agente\/modelo selecionado/)).not.toBeInTheDocument();
});

it('editor com item sem modelo mantém disparo bloqueado com o motivo', async () => {
  servidor.use(http.get(`${API}/api/projetos/5/prontidao-disparo`, () => HttpResponse.json({ pendencia: null })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  expect(await screen.findByText(/Há itens sem agente\/modelo selecionado/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Disparar projeto' })).toBeDisabled();
});
