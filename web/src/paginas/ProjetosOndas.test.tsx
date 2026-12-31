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

/** (repo-e-matriz · item 9) As ações do projeto que não ficam à vista moram no menu ··· do topo. */
async function acaoDoMenu(rotulo: string, projeto = 'fixes') {
  await userEvent.click(await screen.findByRole('button', { name: `Mais ações do projeto ${projeto}` }));
  return within(screen.getByRole('menu', { name: `Mais ações do projeto ${projeto}` })).getByRole('menuitem', { name: rotulo });
}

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

it('destaque acompanha a primeira onda não integrada; a aba é só as ondas e os cards, sem busca, filtros nem resumo da onda', async () => {
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...p, itens: [
    { ...p.itens[0], situacao: 'integrado' },
    { ...p.itens[0], numero: 2, titulo: 'Serviço', onda: 2 },
    { ...p.itens[0], numero: 3, titulo: 'Entrega', onda: 3 },
  ] })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  expect(await screen.findByRole('region', { name: 'Onda 2' })).toHaveAttribute('aria-current', 'step');
  expect(screen.getByRole('region', { name: 'Onda 1' })).not.toHaveAttribute('aria-current');
  expect(screen.getByRole('region', { name: 'Onda 3' })).not.toHaveAttribute('aria-current');
  // (repo-e-matriz · item 9, proposta projeto-ondas v4) Sem a busca, os filtros, o + Item da barra e o "N de M" da onda.
  expect(screen.queryByLabelText('Buscar item')).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Filtrar itens' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '+ Item' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Onda 1' })).toHaveTextContent(/^Onda 1$/);
  expect(screen.queryByText('itens integrados')).not.toBeInTheDocument();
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
  await userEvent.click(screen.getByRole('button', { name: /^Outro/ }));
  await waitFor(() => expect(detalhe).toHaveBeenCalledTimes(2));
  await userEvent.click(screen.getByRole('button', { name: /^fixes/ }));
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

it('a descrição longa do item, até os 20.000 da API, abre inteira e salva sem corte (new-sync, item 11)', async () => {
  const longa = `Critérios:\n${'á'.repeat(19_980)}`;
  const pedidos: EdicaoDoItem[] = [];
  servidor.use(
    http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...p, itens: [{ ...p.itens[0], descricao: longa }] })),
    http.put(`${API}/api/projetos/5/itens/1`, async ({ request }) => {
      pedidos.push(await request.json() as EdicaoDoItem);
      return HttpResponse.json({ ...p, versao: 8 });
    }),
  );
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  await userEvent.click(await screen.findByRole('button', { name: 'Editar item 1' }));
  const campo = screen.getByLabelText<HTMLTextAreaElement>('Descrição');
  expect(campo).toHaveValue(longa);
  expect(campo.maxLength).toBe(20_000);
  // Digitar no fim passa dos 2.000 de antes: o campo aceita, e o que vai é o texto inteiro.
  await userEvent.type(campo, ' fim');
  await userEvent.click(screen.getByRole('button', { name: 'Salvar item' }));
  await waitFor(() => expect(pedidos).toHaveLength(1));
  expect(pedidos[0].descricao).toBe(`${longa} fim`);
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
  await userEvent.click(await acaoDoMenu('Gerar pacote'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Fila indisponível');
  await userEvent.click(await acaoDoMenu('Gerar pacote'));
  await waitFor(() => expect(ids).toHaveLength(2));
  expect(ids[0]).toBe(ids[1]);
  expect(screen.queryByRole('button', { name: 'Enviar pedido' })).not.toBeInTheDocument();
});

it('leitor não recebe editor nem a ação de disparo (boards-estados: o leitor não vê ação)', async () => {
  servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...p, papel: 'leitor' })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  expect(await acaoDoMenu('Gerar pacote')).toBeDisabled();
  expect(screen.getByRole('menuitem', { name: '+ Novo item' })).toBeDisabled();
  expect(screen.getByRole('menuitem', { name: 'Editar projeto' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Disparar projeto' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Editar item 1' })).not.toBeInTheDocument();
  expect(screen.queryByText(/Há itens sem agente\/modelo selecionado/)).not.toBeInTheDocument();
});

it('editor com item sem modelo mantém disparo bloqueado com o motivo', async () => {
  servidor.use(http.get(`${API}/api/projetos/5/prontidao-disparo`, () => HttpResponse.json({ pendencia: null })));
  renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
  expect(await screen.findByText(/Há itens sem agente\/modelo selecionado/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Disparar projeto' })).toBeDisabled();
});

describe('telas enxutas da aba Ondas (repo-e-matriz · item 9, proposta projeto-ondas v4)', () => {
  const comItens: Projeto = { ...p, itens: [
    { ...p.itens[0], design: { alteraTela: true, revisao: 6, propostas: [{ projeto: 'git-kit', tela: 'projeto-ondas', versao: 4, hash: 'ab'.repeat(32) }] } },
    { ...p.itens[0], numero: 2, titulo: 'Serviço', onda: 2, situacao: 'rodando', dependencias: [1], branch: 'feature/item-2',
      repositorios: ['https://github.com/org/api.git'], componentes: ['api', 'devcli'] },
  ] };
  const valor = (regiao: ReturnType<typeof within>, rotulo: string) => regiao.getByText(rotulo, { selector: 'dt' }).nextElementSibling;
  beforeEach(() => { servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json(comItens))); });

  it('o card tem estado, ···, título, ✎ Editar e ↗ Acompanhar, sem descrição, componentes nem painel de detalhe', async () => {
    renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
    const onda = within(await screen.findByRole('region', { name: 'Onda 1' }));
    expect(onda.getByText('Planejado')).toHaveClass('projeto-situacao');
    expect(onda.getByRole('button', { name: 'Mais ações do item 1' })).toHaveAttribute('aria-haspopup', 'menu');
    expect(onda.getByRole('heading', { name: '1 · Cliente' })).toBeInTheDocument();
    expect(onda.getByRole('button', { name: 'Editar item 1' })).toBeEnabled();
    expect(onda.getByRole('link', { name: 'Acompanhar item 1' })).toHaveAttribute('href', '/remote-control?aba=board&acompanhar=fixes');
    // Os textos acessórios saíram do card: a descrição, os componentes, o fluxo e o modelo ficam no modal.
    expect(onda.queryByText('Original')).not.toBeInTheDocument();
    expect(onda.queryByText(/web/)).not.toBeInTheDocument();
    expect(onda.queryByText(/Depende de/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Detalhe do item/ })).not.toBeInTheDocument();
    // O item que já saiu do planejado não se edita: o Editar fica desligado, e o card abre o detalhamento.
    expect(screen.getByRole('button', { name: 'Editar item 2' })).toBeDisabled();
  });

  it('o clique no card abre o MESMO modal do Editar, com os campos e o detalhamento; fechar devolve o foco', async () => {
    renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
    const titulo = await screen.findByRole('button', { name: '1 · Cliente' });
    await userEvent.click(titulo.closest('.projeto-item')!.querySelector('.projeto-item-topo')!);
    const modal = within(screen.getByRole('dialog', { name: 'Editar item 1' }));
    expect(modal.getByLabelText('Título')).toHaveValue('Cliente');
    const detalhe = within(modal.getByRole('region', { name: 'Detalhe do item 1' }));
    expect(valor(detalhe, 'Situação')).toHaveTextContent('planejado · onda 1');
    expect(valor(detalhe, 'Sessão e execução')).toHaveTextContent('Sem branch registrado. Sem sessão em execução.');
    expect(valor(detalhe, 'Componentes')).toHaveTextContent('web');
    expect(valor(detalhe, 'Repositórios')).toHaveTextContent('org/app');
    expect(valor(detalhe, 'Dependentes')).toHaveTextContent('2');
    expect(valor(detalhe, 'Proposta fixada')).toHaveTextContent('git-kit/projeto-ondas/v4');
    expect(valor(detalhe, 'Histórico')).toHaveTextContent('Nenhuma decisão registrada para este item; situação atual: planejado.');
    await userEvent.click(modal.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Pelo teclado: o título do card é o botão que abre o modal; o Esc (cancel) fecha e devolve o foco a ele.
    titulo.focus();
    await userEvent.keyboard('{Enter}');
    const dialogo = screen.getByRole('dialog', { name: 'Editar item 1' });
    fireEvent(dialogo, new Event('cancel', { bubbles: false, cancelable: true }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(titulo).toHaveFocus();
  });

  it('o item que saiu do planejado abre o modal só leitura, sem Salvar, com a sessão e o branch da execução', async () => {
    const gravar = vi.spyOn(api, 'editarItemDoProjeto');
    renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
    await userEvent.click(await screen.findByRole('button', { name: '2 · Serviço' }));
    const modal = within(screen.getByRole('dialog', { name: 'Item 2' }));
    expect(modal.queryByLabelText('Título')).not.toBeInTheDocument();
    expect(modal.queryByRole('button', { name: 'Salvar item' })).not.toBeInTheDocument();
    expect(modal.getByRole('button', { name: 'Fechar' })).toHaveFocus();
    expect(valor(modal, 'Título')).toHaveTextContent('Serviço');
    expect(valor(modal, 'Depende de')).toHaveTextContent('1');
    const detalhe = within(modal.getByRole('region', { name: 'Detalhe do item 2' }));
    expect(valor(detalhe, 'Sessão e execução')).toHaveTextContent('Branch: feature/item-2.');
    expect(valor(detalhe, 'Repositórios')).toHaveTextContent('org/api');
    expect(valor(detalhe, 'Componentes')).toHaveTextContent('api, devcli');
    await userEvent.click(modal.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(gravar).not.toHaveBeenCalled();
  });

  it('o leitor abre o card só para leitura e não vê o Editar', async () => {
    servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json({ ...comItens, papel: 'leitor' })));
    renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
    await userEvent.click(await screen.findByRole('button', { name: '1 · Cliente' }));
    const modal = within(screen.getByRole('dialog', { name: 'Item 1' }));
    expect(modal.queryByRole('button', { name: 'Salvar item' })).not.toBeInTheDocument();
    expect(valor(within(modal.getByRole('region', { name: 'Detalhe do item 1' })), 'Seu papel')).toHaveTextContent('Leitor');
    expect(screen.queryByRole('button', { name: 'Editar item 1' })).not.toBeInTheDocument();
  });

  it('+ Novo item do ··· do projeto abre o modal do novo item na aba Ondas, sem gravar sozinho', async () => {
    const gravar = vi.spyOn(api, 'editarItemDoProjeto');
    renderizar('/projetos?slug=fixes', tokenDoDev());
    await userEvent.click(await acaoDoMenu('+ Novo item'));
    expect(await screen.findByRole('dialog', { name: 'Novo item' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ondas' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('region', { name: /Detalhe do item/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(gravar).not.toHaveBeenCalled();
  });

  it('as ações do projeto: só o Disparar à vista e o resto no ···, que o teclado abre, percorre e fecha', async () => {
    // O plano só com o item planejado: aprovado e ainda não disparado, o Disparar projeto fica à vista.
    servidor.use(http.get(`${API}/api/projetos/5`, () => HttpResponse.json(p)));
    renderizar('/projetos?slug=fixes&visao=ondas', tokenDoDev());
    const mais = await screen.findByRole('button', { name: 'Mais ações do projeto fixes' });
    expect(screen.getByRole('button', { name: 'Disparar projeto' })).toBeInTheDocument();
    for (const fora of ['Gerar pacote', 'Editar projeto', 'Acompanhar', '+ Novo item'])
      expect(screen.queryByRole('button', { name: fora })).not.toBeInTheDocument();
    mais.focus();
    await userEvent.keyboard('{ArrowDown}');
    const menu = within(screen.getByRole('menu', { name: 'Mais ações do projeto fixes' }));
    expect(menu.getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Acompanhar', 'Gerar pacote', 'Editar projeto', '+ Novo item']);
    expect(menu.getByRole('menuitem', { name: 'Acompanhar' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(menu.getByRole('menuitem', { name: '+ Novo item' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(menu.getByRole('menuitem', { name: 'Acompanhar' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(menu.getByRole('menuitem', { name: '+ Novo item' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(menu.getByRole('menuitem', { name: 'Acompanhar' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(mais).toHaveFocus();
    // Editar projeto pelo teclado: Enter no ··· abre, as setas chegam, e o Enter escolhe — a aba Ondas, sem gravar.
    await userEvent.click(screen.getByRole('button', { name: 'Plano' }));
    mais.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ondas' })).toHaveAttribute('aria-pressed', 'true');
    expect(mais).toHaveFocus();
  });
});
