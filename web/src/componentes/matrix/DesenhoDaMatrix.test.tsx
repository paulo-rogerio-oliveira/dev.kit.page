import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { api, ErroDaApi } from '../../api/cliente';
import type { DocumentoMatrix, EdicaoDoDesenhoMatrix, RevisaoDoDesenhoMatrix, RevisaoMatrix } from '../../api/matrix';
import type { Projeto } from '../../api/projetos';
import type { ProjetoDeDesign, VersaoDeDesign } from '../../api/tipos';
import { CHAVE_DA_SESSAO, SessaoProvider } from '../../sessao';
import { servidor } from '../../testes/servidor';
import { EditorMatrix } from './EditorMatrix';
import { cenarioDoDesenho } from './fixtures';

const EM = '2026-12-09T10:00:00Z';
const revisao = (documento: DocumentoMatrix, versao = 1): RevisaoMatrix => ({ documento, versao, autor: '1', em: EM });
const projeto: Projeto = { id: 7, slug: 'chat-recursos', nome: 'Chat com work item como recurso', nivel: 'usuario', time: '', repositorios: ['https://example.test/demo/dev.kit.page'],
  branch: 'feature/dev/projeto-chat-recursos', semanaConvertida: false, definicao: '', anexos: [], autonomia: true, paralelismo: 2, destinoDaPr: 'develop', situacao: 'aprovado',
  versao: 1, autor: 'demonstracao', atualizadoEm: EM, podeApagar: true, featureId: 0, epicId: 0, iteracao: '', board: 'nao',
  itens: [1, 2, 3].map(numero => ({ numero, titulo: `Item ${numero} da demonstração`, descricao: '', fluxo: 'Tela', repositorios: [], componentes: [], dependencias: [],
    onda: numero, workItemId: 0, situacao: 'planejado', tipo: 'item', prioridade: 0, horas: 0, branch: '' })) };

function montar({ editar = true, registros = [], historicoDoDesenho, login = 'demonstracao', autor = 'demonstracao', repositorios, design = [], mapas }: {
  editar?: boolean; registros?: RevisaoMatrix[]; historicoDoDesenho?: () => Promise<RevisaoDoDesenhoMatrix[]>;
  /** As revisões do mapa da aplicação (padrão: só a r1 do cenário). */
  mapas?: (c: ReturnType<typeof cenarioDoDesenho>) => RevisaoMatrix[];
  /** O usuário logado e o autor do componente "Mensagens" no cenário: diferentes, é o que vê outra pessoa (o leitor). */
  login?: string; autor?: string;
  /** Os repositórios do projeto (a referência visual lista as telas do Design deles) e os projetos de design que a API devolve. */
  repositorios?: string[]; design?: ProjetoDeDesign[];
} = {}) {
  sessionStorage.setItem(CHAVE_DA_SESSAO, JSON.stringify({ token: 'token-ficticio', login, papel: 'dev', expiraEm: new Date(Date.now() + 3_600_000).toISOString() }));
  const c = cenarioDoDesenho(autor, EM), matriz = c.matriz(1);
  vi.spyOn(api, 'historicoDoDesenho').mockImplementation(historicoDoDesenho ?? (async () => [{ versao: 1, autor: '1', em: EM, desenho: c.desenho }]));
  vi.spyOn(api, 'projetosDeDesign').mockResolvedValue(design);
  render(<MemoryRouter><SessaoProvider><EditorMatrix alvo={{ documento: matriz, historico: [revisao(matriz)], mapa: mapas ? mapas(c) : [revisao(c.mapa)], registros }}
    projeto={repositorios ? { ...projeto, repositorios } : projeto} token="token-ficticio" conta="demonstracao" editar={editar} visao="desenho" /></SessaoProvider></MemoryRouter>);
  return c;
}
const quadro = () => document.querySelector<HTMLElement>('.mx-desenho-area')!;
const cartao = async (nome: string) => within(quadro()).findByRole('article', { name: `Impacto ${nome}` });
const textos = (el: HTMLElement, seletor: string) => [...el.querySelectorAll(seletor)].map(x => x.textContent);
const simulacao = () => vi.spyOn(api, 'editarMatrix').mockImplementation(async (_t, edicao, aplicar) => ({ aplicado: !!aplicar, revisao: revisao(edicao.documento, 2),
  mudancas: { celulas: [], responsaveis: [] } }));
const gravacaoDoDesenho = () => vi.spyOn(api, 'editarDesenho').mockImplementation(async (_t, edicao: EdicaoDoDesenhoMatrix) => ({ aplicado: true,
  revisao: { versao: edicao.versaoEsperada + 1, autor: '1', em: EM, desenho: edicao.desenho } }));
function transferencia(tipo: string, valor: string) {
  const dados = new Map([[`application/x-devkit-${tipo}`, valor]]);
  return { types: [...dados.keys()], getData: (t: string) => dados.get(t) ?? '', setData: (t: string, v: string) => dados.set(t, v), effectAllowed: 'copy', dropEffect: 'copy' };
}

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('desenho da matriz no Board', () => {
  it('lê o desenho: as visões, os cartões nas posições salvas, os chips, a layer sem decisão e as setas só entre impactos', async () => {
    montar();
    const chat = await cartao('Chat da task');
    await waitFor(() => expect(chat).toHaveStyle({ left: '16px', top: '150px' }));
    const visoes = screen.getByRole('navigation', { name: 'Visões de Impactos' });
    expect(within(visoes).getAllByRole('button').map(b => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Desenho', 'true'], ['Grade', 'false'],
      ['Mapa da aplicação ↗', 'false'], ['Histórico', 'false']]);
    expect(screen.getByText('dev.kit · mapa r1 · 4 impactos · 1 layer sem decisão')).toBeInTheDocument();
    expect(textos(chat, '.mx-cartao-topo .mx-chip-layer')).toEqual(['Serviço', 'Desktop', 'Board', 'devcli']);
    expect(textos(chat, '.mx-chip-avaliacao')).toEqual(['Avaliação de código · Serviço, devcli', 'Avaliação visual · Desktop, Board']);
    expect(textos(chat, '.mx-chip-evidencia')).toEqual(['ChatDaTaskTests', 'Recaptura claro e escuro']);
    expect(textos(chat, '.mx-cartao-rotulo')).toEqual(['“recebe work item como recurso”']);
    expect(textos(chat, '.mx-cartao-linha')).toEqual(['Conversa da task no desktop e no Board · item 1']);
    expect(textos(chat, '.mx-cartao-autor')).toEqual(['agente']);
    expect(textos(await cartao('Mensagens do Orquestrador às tasks'), '.mx-cartao-autor')).toEqual(['você']);
    expect(textos(await cartao('Campos e transição do work item'), '.mx-cartao-autor')).toEqual(['mapa']);
    expect(textos(await cartao('Contratos e sincronização de projetos'), '.mx-chip-sem-decisao')).toEqual(['devcli · sem decisão']);
    // A layer "não se aplica" não vira chip no cartão.
    expect(textos(chat, '.mx-cartao-topo .mx-chip')).not.toContain('Catálogo');
    expect(within(screen.getByRole('list', { name: 'Setas do desenho' })).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      'Chat da task impacta Contratos e sincronização de projetos', 'Chat da task impacta Campos e transição do work item',
      'Contratos e sincronização de projetos impacta Mensagens do Orquestrador às tasks']);
    expect(quadro().querySelectorAll('.mx-desenho-setas path[data-relacao]')).toHaveLength(3);
    expect(quadro().querySelectorAll('.mx-seta-rotulo')).toHaveLength(3);
    expect(screen.getByRole('button', { name: '✎ Editar' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('complementary', { name: 'Paleta' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revisar e salvar' })).toBeDisabled();
  });

  it('o componente de outro autor mostra a marca curta, com o nome inteiro na dica, no cartão e na paleta', async () => {
    montar({ login: 'leitor-desenho', autor: 'demonstracao-matrix-1796873942943' });
    const mensagens = await cartao('Mensagens do Orquestrador às tasks');
    const marca = mensagens.querySelector('.mx-cartao-autor')!;
    expect(marca).toHaveTextContent('demonstrac…');
    expect(marca).toHaveAttribute('title', 'Usuário · demonstracao-matrix-1796873942943');
    expect(within(mensagens).getByText('Mensagens do Orquestrador às tasks').tagName).toBe('STRONG');
    const paleta = screen.getByRole('complementary', { name: 'Paleta' });
    const item = within(paleta).getByRole('button', { name: 'Mensagens do Orquestrador às tasks · no desenho' });
    expect(item.querySelector('small')).toHaveTextContent('demonstrac…');
    expect(item.querySelector('small')).toHaveAttribute('title', 'Usuário · demonstracao-matrix-1796873942943');
  });

  it('a lista do celular segue a ordem do Organizar, com os mesmos chips e a seta como linha', async () => {
    montar();
    const lista = await screen.findByRole('list', { name: 'Impactos na ordem do Organizar' });
    expect(within(lista).getAllByRole('article').map(a => a.getAttribute('aria-label'))).toEqual(['Impacto Chat da task', 'Impacto Contratos e sincronização de projetos',
      'Impacto Campos e transição do work item', 'Impacto Mensagens do Orquestrador às tasks']);
    expect(textos(within(lista).getAllByRole('article')[0], '.mx-chip-avaliacao')).toEqual(['Avaliação de código · Serviço, devcli', 'Avaliação visual · Desktop, Board']);
    expect(textos(lista, '.mx-desenho-lista-seta')).toEqual(['impacta → Contratos e sincronização de projetos', 'impacta → Campos e transição do work item',
      'impacta → Mensagens do Orquestrador às tasks']);
  });

  it('no modo Editar o teclado move o cartão; Revisar e salvar grava só as posições, com a versão esperada do desenho', async () => {
    const editarDesenho = gravacaoDoDesenho(), editarMatrix = vi.spyOn(api, 'editarMatrix');
    montar();
    const chat = await cartao('Chat da task');
    await waitFor(() => expect(chat).toHaveStyle({ left: '16px' }));
    fireEvent.keyDown(chat, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(chat, { key: 'ArrowDown' });
    expect(chat).toHaveStyle({ left: '56px', top: '158px' });
    await userEvent.click(screen.getByRole('button', { name: 'Revisar e salvar' }));
    expect(await screen.findByText('Posições salvas no desenho r2. Nenhuma avaliação foi alterada.')).toBeInTheDocument();
    expect(editarDesenho).toHaveBeenCalledTimes(1);
    const [, edicao, aplicar] = editarDesenho.mock.calls[0];
    expect(aplicar).toBe(true);
    expect(edicao).toEqual({ versaoEsperada: 1, desenho: { aplicacao: 'devkit', matriz: 'chat-recursos', cartoes: [
      { componente: 'chat-da-task', x: 56, y: 158 }, { componente: 'contratos', x: 301, y: 30 }, { componente: 'campos', x: 301, y: 430 }, { componente: 'mensagens', x: 590, y: 300 }] } });
    expect(editarMatrix).not.toHaveBeenCalled();
  });

  it('409 ao gravar as posições: relê o desenho, conserva o rascunho e o próximo salvar vai sobre a revisão nova', async () => {
    const c = cenarioDoDesenho('demonstracao', EM);
    const deOutroCliente = { ...c.desenho, cartoes: c.desenho.cartoes.map(x => x.componente === 'mensagens' ? { ...x, x: 640 } : x) };
    const leituras = vi.fn()
      .mockResolvedValueOnce([{ versao: 1, autor: '1', em: EM, desenho: c.desenho }])
      .mockResolvedValue([{ versao: 1, autor: '1', em: EM, desenho: c.desenho }, { versao: 2, autor: '2', em: EM, desenho: deOutroCliente }]);
    const editarDesenho = vi.spyOn(api, 'editarDesenho').mockRejectedValueOnce(new ErroDaApi(409, 'Conflict'))
      .mockImplementation(async (_t, edicao: EdicaoDoDesenhoMatrix) => ({ aplicado: true, revisao: { versao: edicao.versaoEsperada + 1, autor: '1', em: EM, desenho: edicao.desenho } }));
    montar({ historicoDoDesenho: leituras });
    const chat = await cartao('Chat da task');
    await waitFor(() => expect(chat).toHaveStyle({ left: '16px' }));
    fireEvent.keyDown(chat, { key: 'ArrowRight', shiftKey: true });
    await userEvent.click(screen.getByRole('button', { name: 'Revisar e salvar' }));
    expect(await screen.findByText('O desenho mudou em outro cliente. Suas posições ficaram nesta aba: salve de novo para gravá-las sobre a revisão atual.')).toBeInTheDocument();
    expect(leituras).toHaveBeenCalledTimes(2);
    // O rascunho fica (o Chat da task movido nesta aba) e a posição gravada pelo outro cliente aparece (Mensagens).
    expect(chat).toHaveStyle({ left: '56px' });
    await waitFor(async () => expect(await cartao('Mensagens do Orquestrador às tasks')).toHaveStyle({ left: '640px' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revisar e salvar' }));
    await waitFor(() => expect(editarDesenho).toHaveBeenCalledTimes(2));
    const [, segunda] = editarDesenho.mock.calls[1];
    expect(segunda.versaoEsperada).toBe(2);
    expect(segunda.desenho.cartoes.filter(x => x.componente === 'chat-da-task' || x.componente === 'mensagens')).toEqual([
      { componente: 'chat-da-task', x: 56, y: 150 }, { componente: 'mensagens', x: 640, y: 300 }]);
    expect(await screen.findByText('Posições salvas no desenho r3. Nenhuma avaliação foi alterada.')).toBeInTheDocument();
  });

  it('403 ao gravar as posições: diz que mover exige editor ou dono, e as posições ficam na aba', async () => {
    const editarDesenho = vi.spyOn(api, 'editarDesenho').mockRejectedValue(new ErroDaApi(403, 'Forbidden'));
    montar();
    const chat = await cartao('Chat da task');
    await waitFor(() => expect(chat).toHaveStyle({ top: '150px' }));
    fireEvent.keyDown(chat, { key: 'ArrowDown' });
    await userEvent.click(screen.getByRole('button', { name: 'Revisar e salvar' }));
    expect(await screen.findByText('Mover os cartões exige editor ou dono; as posições ficaram só nesta aba.')).toBeInTheDocument();
    expect(editarDesenho).toHaveBeenCalledTimes(1);
    expect(chat).toHaveStyle({ top: '158px' });
    expect(screen.getByRole('button', { name: 'Revisar e salvar' })).toBeEnabled();
  });

  it('Organizar e o zoom: os cartões vão às colunas pela direção das setas e o zoom fica entre 50% e 150%', async () => {
    montar();
    const mensagens = await cartao('Mensagens do Orquestrador às tasks');
    await waitFor(() => expect(mensagens).toHaveStyle({ left: '590px' }));
    await userEvent.click(screen.getByRole('button', { name: '☰ Organizar' }));
    expect(mensagens).toHaveStyle({ left: `${16 + 2 * 290}px` });
    expect(await cartao('Chat da task')).toHaveStyle({ left: '16px' });
    expect(screen.getByRole('button', { name: 'Revisar e salvar' })).toBeEnabled();
    const zoom = screen.getByRole('status', { name: 'Zoom' });
    for (let i = 0; i < 8; i++) await userEvent.click(screen.getByRole('button', { name: 'Aumentar o zoom' }));
    expect(zoom).toHaveTextContent('150%');
    expect(screen.getByRole('button', { name: 'Aumentar o zoom' })).toBeDisabled();
  });

  it('arrastar e soltar: a layer na porta de cima e o componente no quadro', async () => {
    montar();
    const contratos = await cartao('Contratos e sincronização de projetos');
    const layer = transferencia('layer', 'devcli');
    fireEvent.dragOver(contratos, { dataTransfer: layer });
    expect(within(contratos).getByRole('button', { name: 'Porta de cima de Contratos e sincronização de projetos: ligar layer' })).toHaveClass('mx-alvo');
    fireEvent.drop(contratos, { dataTransfer: layer });
    expect(textos(contratos, '.mx-cartao-topo .mx-chip-layer')).toEqual(['Serviço', 'Board', 'devcli']);
    expect(textos(contratos, '.mx-chip-sem-decisao')).toEqual([]);
    expect(textos(contratos, '.mx-chip-a-definir')).toEqual(['Avaliação a definir · devcli']);
    fireEvent.drop(contratos, { dataTransfer: transferencia('avaliacao', 'Avaliação de código') });
    expect(textos(contratos, '.mx-chip-avaliacao')).toEqual(['Avaliação de código · Serviço, Board', 'Avaliação de código · devcli']);
    const componente = transferencia('componente', 'prontidao');
    fireEvent.dragOver(quadro(), { dataTransfer: componente });
    fireEvent.drop(quadro(), { dataTransfer: componente, clientX: 400, clientY: 300 });
    const prontidao = await cartao('Prontidão da matriz e disparo');
    // O jsdom não leva as coordenadas do arraste: o cartão vai para a posição livre, à direita do último.
    expect(prontidao).toHaveStyle({ left: `${590 + 290}px`, top: '30px' });
    expect(textos(prontidao, '.mx-chip-sem-decisao')).toEqual(['Serviço · sem decisão', 'Desktop · sem decisão', 'Board · sem decisão', 'devcli · sem decisão', 'Catálogo · sem decisão']);
    expect(screen.getByText('dev.kit · mapa r1 · 5 impactos · 5 layers sem decisão')).toBeInTheDocument();
  });

  it('pela paleta com o teclado: o componente vira cartão, a layer e a avaliação ligam ao selecionado e a revisão exige o responsável', async () => {
    const editarMatrix = simulacao(), editarDesenho = gravacaoDoDesenho();
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar Prontidão da matriz e disparo ao desenho' }));
    const prontidao = await cartao('Prontidão da matriz e disparo');
    await userEvent.click(screen.getByRole('button', { name: 'Ligar a layer Serviço ao impacto Prontidão da matriz e disparo' }));
    expect(textos(prontidao, '.mx-chip-a-definir')).toEqual(['Avaliação a definir · Serviço']);
    await userEvent.click(screen.getByRole('button', { name: 'Ligar a avaliação Regressão ao impacto Prontidão da matriz e disparo' }));
    expect(textos(prontidao, '.mx-chip-avaliacao')).toEqual(['Regressão · Serviço']);
    await userEvent.click(screen.getByRole('button', { name: 'Revisar e salvar' }));
    expect(await screen.findByText(/^Prontidão da matriz e disparo × Serviço: falta o responsável da layer ligada/)).toBeInTheDocument();
    expect(editarMatrix).not.toHaveBeenCalled();
    await userEvent.click(within(prontidao).getByRole('button', { name: 'Editar impacto Prontidão da matriz e disparo' }));
    const d = within(screen.getByRole('dialog', { name: 'Prontidão da matriz e disparo' }));
    await userEvent.selectOptions(d.getByLabelText('Responsável pelas layers sem dono'), '2');
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    await waitFor(() => expect(editarMatrix).toHaveBeenCalledTimes(1));
    const [, edicao, aplicar] = editarMatrix.mock.calls[0];
    expect(aplicar).toBe(false);
    expect(edicao.documento.matriz!.componentes.at(-1)).toMatchObject({ id: 'prontidao', papel: 'componente', descricao: 'Prontidão antes do disparo' });
    expect(edicao.documento.matriz!.componentes.at(-1)).not.toHaveProperty('rotulo');
    expect(edicao.documento.matriz!.celulas.find(x => x.id === 'prontidao-servico')).toMatchObject({ aplicavel: true, obrigacao: 'alterar', responsaveis: [{ id: 'item-2', item: 2 }],
      obrigacoes: [{ id: 'prontidao-servico.1', texto: 'Regressão', criterio: 'Regressão completa verde no SHA final do projeto.', evidenciaEsperada: 'Log da regressão' }] });
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar r2 e distribuir' }));
    await waitFor(() => expect(editarDesenho).toHaveBeenCalledTimes(1));
    expect(editarDesenho.mock.calls[0][1].desenho.cartoes.map(x => x.componente)).toEqual(['chat-da-task', 'contratos', 'campos', 'mensagens', 'prontidao']);
    expect(await screen.findByText(/Revisão r2 salva e disponível às tasks afetadas; posições no desenho r2\./)).toBeInTheDocument();
  });

  it('o diálogo do impacto: duplo clique abre; rótulo e descrição vão à revisão sem célula alterada; Cancelar devolve o rascunho', async () => {
    const editarMatrix = simulacao();
    const c = montar();
    fireEvent.doubleClick(await cartao('Chat da task'));
    const d = within(screen.getByRole('dialog', { name: 'Chat da task' }));
    expect(d.getByText('EDITAR IMPACTO · CHAT-DA-TASK')).toBeInTheDocument();
    expect(d.getByText(/componente criado pelo agente no planejamento · você pode editar/)).toBeInTheDocument();
    expect(d.getByText('Aplicação dev.kit · mapa r1 · matriz r1')).toBeInTheDocument();
    expect(d.getByLabelText('Autor')).toHaveTextContent('Agente · Claude Code (planejamento)');
    expect(d.getByLabelText('Referência visual (opcional)')).toHaveDisplayValue('agente-chat-seletor · v3');
    // Como na proposta: o "+ Ligar" dentro da caixa de "Impactado por", à direita.
    const origens = screen.getByRole('dialog').querySelector('.mx-impacto-origens')!;
    expect(origens).toHaveTextContent('Nenhum: este impacto é a origem da alteração');
    expect(within(origens as HTMLElement).getByRole('button', { name: '+ Ligar' })).toBeInTheDocument();
    expect(textos(screen.getByRole('dialog'), '.mx-chip-impacto')).toEqual(['→ Contratos e sincronização de projetos', '→ Campos e transição do work item']);
    expect(d.getByText('transporta o work item anexado')).toBeInTheDocument();
    expect(d.getByRole('checkbox', { name: 'Ligar Serviço' })).toBeChecked();
    expect(d.getByRole('checkbox', { name: 'Ligar Catálogo' })).not.toBeChecked();
    expect(d.getByText('Não se aplica · sem skill nova neste impacto')).toBeInTheDocument();
    // A layer "não se aplica" segue laranja (a decisão está ao lado), como na proposta.
    const catalogo = screen.getByRole('dialog').querySelector('.mx-impacto-layer-nao-se-aplica .mx-chip')!;
    expect(catalogo).toHaveTextContent('Catálogo');
    expect(catalogo).toHaveClass('mx-chip-layer');
    expect(textos(screen.getByRole('dialog'), '.mx-impacto-secao .mx-chip-evidencia')).toEqual(['ChatDaTaskTests · log de testes', 'Recaptura claro e escuro · PNG']);
    expect(d.getAllByText(/^prova a /).map(x => x.textContent)).toEqual(['prova a Avaliação de código', 'prova a Avaliação visual']);
    await userEvent.clear(d.getByLabelText('Rótulo do impacto'));
    await userEvent.type(d.getByLabelText('Rótulo do impacto'), 'recebe o anexo do work item');
    await userEvent.type(d.getByLabelText('Descrição'), ': mensagens e anexos');
    expect(d.getByText('1 impacto alterado')).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    await waitFor(() => expect(editarMatrix).toHaveBeenCalledTimes(1));
    const enviado = editarMatrix.mock.calls[0][1].documento.matriz!;
    expect(enviado.componentes[0]).toMatchObject({ rotulo: 'recebe o anexo do work item', descricao: 'Conversa da task no desktop e no Board: mensagens e anexos', autor: { tipo: 'agente' } });
    expect(enviado.celulas).toEqual(c.matriz(1).matriz!.celulas);
    expect(await screen.findByText('Cadastro e rótulo do impacto alterados em Chat da task: não derrubam as avaliações já feitas.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Voltar à edição' }));
    fireEvent.doubleClick(await cartao('Campos e transição do work item'));
    const campos = within(screen.getByRole('dialog', { name: 'Campos e transição do work item' }));
    await userEvent.type(campos.getByLabelText('Rótulo do impacto'), ' (descartado)');
    await userEvent.click(campos.getByRole('button', { name: 'Cancelar' }));
    expect(textos(await cartao('Campos e transição do work item'), '.mx-cartao-rotulo')).toEqual(['“lê o anexo sem mudar o estado”']);
    expect(textos(await cartao('Chat da task'), '.mx-cartao-rotulo')).toEqual(['“recebe o anexo do work item”']);
  });

  it('a busca da paleta filtra componentes, layers, avaliações e evidências, sem acento', async () => {
    montar();
    const paleta = await screen.findByRole('complementary', { name: 'Paleta' });
    await userEvent.type(within(paleta).getByLabelText('Buscar na paleta'), 'avaliacao visual');
    expect(textos(paleta, '.mx-chip-avaliacao')).toEqual(['Avaliação visual']);
    expect(within(paleta).queryAllByRole('listitem')).toHaveLength(0);
    await userEvent.clear(within(paleta).getByLabelText('Buscar na paleta'));
    await userEvent.type(within(paleta).getByLabelText('Buscar na paleta'), 'campos');
    expect(within(paleta).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Campos e transição do work itemmapa']);
    expect(textos(paleta, '.mx-chip-evidencia')).toEqual([]);
  });

  it('o "+ Novo" da paleta cadastra o componente no mapa, com você como autor, e ele fica pronto para virar cartão', async () => {
    const gravar = simulacao();
    montar();
    const paleta = await screen.findByRole('complementary', { name: 'Paleta' });
    await userEvent.click(within(paleta).getByRole('button', { name: '+ Novo' }));
    const form = within(screen.getByRole('form', { name: 'Novo componente no mapa' }));
    expect(form.getByRole('button', { name: 'Criar componente' })).toBeDisabled();
    await userEvent.type(form.getByLabelText('Identificador estável'), 'anexos');
    await userEvent.type(form.getByLabelText('Nome'), 'Anexos do item');
    await userEvent.type(form.getByLabelText('Descrição'), 'Upload e leitura do anexo');
    await userEvent.click(form.getByRole('button', { name: 'Criar componente' }));
    await waitFor(() => expect(gravar).toHaveBeenCalledTimes(2));
    expect(gravar.mock.calls.map(x => [x[1].versaoEsperada, x[1].documento.tipo, x[2]])).toEqual([[1, 'mapa', false], [1, 'mapa', true]]);
    expect(gravar.mock.calls[1][1].documento.mapa!.componentes.at(-1)).toMatchObject({ id: 'anexos', nome: 'Anexos do item', descricao: 'Upload e leitura do anexo',
      papel: 'componente', autor: { tipo: 'usuario', nome: 'demonstracao' } });
    expect(await screen.findByText('Componente Anexos do item criado no mapa r2. Arraste-o para o desenho.')).toBeInTheDocument();
    await userEvent.click(within(paleta).getByRole('button', { name: 'Adicionar Anexos do item ao desenho' }));
    expect(textos(await cartao('Anexos do item'), '.mx-cartao-autor')).toEqual(['você']);
  });

  it('"+ Impacto" no diálogo grava a relação no mapa e leva a matriz à revisão nova: a seta aparece entre os impactos', async () => {
    const gravar = simulacao();
    montar();
    fireEvent.doubleClick(await cartao('Campos e transição do work item'));
    const dialogo = screen.getByRole('dialog', { name: 'Campos e transição do work item' }), d = within(dialogo);
    expect(d.getByLabelText('Referência visual (opcional)')).toHaveDisplayValue('Nenhuma');
    await userEvent.click(d.getByRole('button', { name: '+ Impacto' }));
    const f = within(screen.getByRole('form', { name: 'Novo impacto seguinte' }));
    await userEvent.selectOptions(f.getByLabelText('Impacta'), 'mensagens');
    await userEvent.type(f.getByLabelText('Por que existe este impacto?'), 'a fila leva o anexo lido');
    await userEvent.type(f.getByLabelText('Como verificar'), 'Log da entrega');
    await userEvent.click(f.getByRole('button', { name: 'Ligar impacto' }));
    await waitFor(() => expect(gravar).toHaveBeenCalledTimes(2));
    expect(gravar.mock.calls[1][1].documento.mapa!.relacoes.at(-1)).toEqual({ id: 'campos-mensagens', origem: 'campos', destino: 'mensagens', layers: ['servico', 'desktop'],
      gatilho: 'lê o anexo sem mudar o estado', motivo: 'a fila leva o anexo lido', propagacao: 'entrega o work item ao agente', verificacao: 'Log da entrega' });
    await waitFor(() => expect(textos(dialogo, '.mx-chip-impacto')).toEqual(['← Chat da task', '→ Mensagens do Orquestrador às tasks']));
    expect(d.getByText('Aplicação dev.kit · mapa r2 · matriz r1')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Setas do desenho' })).getAllByRole('listitem')).toHaveLength(4);
  });

  it('"+ Evidência" grava o artefato com o tipo; o diálogo mostra "nome · tipo" e o cartão, só o nome', async () => {
    montar();
    fireEvent.doubleClick(await cartao('Campos e transição do work item'));
    const d = within(screen.getByRole('dialog', { name: 'Campos e transição do work item' }));
    await userEvent.click(d.getByRole('button', { name: '+ Evidência' }));
    const f = within(screen.getByRole('form', { name: 'Nova evidência' }));
    await userEvent.clear(f.getByLabelText('Evidência ou artefato'));
    await userEvent.type(f.getByLabelText('Evidência ou artefato'), 'CamposDoWorkItemTests');
    await userEvent.type(f.getByLabelText('Tipo (opcional)'), 'log de testes');
    await userEvent.click(f.getByRole('button', { name: 'Definir evidência' }));
    expect(textos(screen.getByRole('dialog'), '.mx-impacto-secao .mx-chip-evidencia')).toEqual(['CamposDoWorkItemTests · log de testes']);
    expect(d.getByText('1 impacto alterado')).toBeInTheDocument();
    const chip = (await cartao('Campos e transição do work item')).querySelector('.mx-chip-evidencia')!;
    expect(chip).toHaveTextContent('CamposDoWorkItemTests');
    expect(chip).not.toHaveTextContent('log de testes');
    expect(chip).toHaveAttribute('title', 'CamposDoWorkItemTests · log de testes');
  });

  it('no diálogo, a layer ligada e não salva volta a sem decisão; a salva só sai como não se aplica, com motivo', async () => {
    montar();
    fireEvent.doubleClick(await cartao('Contratos e sincronização de projetos'));
    const d = within(screen.getByRole('dialog', { name: 'Contratos e sincronização de projetos' }));
    await userEvent.click(d.getByRole('checkbox', { name: 'Ligar devcli' }));
    expect(d.getByRole('checkbox', { name: 'Ligar devcli' })).toBeChecked();
    await userEvent.click(d.getByRole('checkbox', { name: 'Ligar devcli' }));
    expect(d.getByRole('checkbox', { name: 'Ligar devcli' })).not.toBeChecked();
    expect(d.getAllByText('Sem decisão')).toHaveLength(1);
    await userEvent.click(d.getByRole('checkbox', { name: 'Ligar Board' }));
    expect(d.getByRole('button', { name: 'Marcar não se aplica' })).toBeDisabled();
    await userEvent.type(d.getByLabelText('Motivo de não se aplicar Board'), 'o Board só lê o projeto');
    await userEvent.click(d.getByRole('button', { name: 'Marcar não se aplica' }));
    expect(d.getByText('Não se aplica · o Board só lê o projeto')).toBeInTheDocument();
    expect(d.getByText(/1 célula alterada/)).toBeInTheDocument();
  });

  it('"Não se aplica" num cartão novo pede o dono, como a prontidão do disparo: o responsável escolhido vale também para a não aplicação', async () => {
    const editarMatrix = simulacao();
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar Prontidão da matriz e disparo ao desenho' }));
    const prontidao = await cartao('Prontidão da matriz e disparo');
    await userEvent.click(within(prontidao).getByRole('button', { name: 'Editar impacto Prontidão da matriz e disparo' }));
    const d = within(screen.getByRole('dialog', { name: 'Prontidão da matriz e disparo' }));
    // As cinco layers estão sem decisão; a última é o Catálogo.
    await userEvent.click(d.getAllByRole('button', { name: 'Não se aplica…' }).at(-1)!);
    await userEvent.type(d.getByLabelText('Motivo de não se aplicar Catálogo'), 'sem skill nova neste impacto');
    await userEvent.click(d.getByRole('button', { name: 'Marcar não se aplica' }));
    expect(d.getByText('Não se aplica · sem skill nova neste impacto')).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    expect(d.getByText('Prontidão da matriz e disparo × Catálogo: falta o responsável da decisão “não se aplica” — defina no impacto.')).toBeInTheDocument();
    expect(editarMatrix).not.toHaveBeenCalled();
    await userEvent.selectOptions(d.getByLabelText('Responsável pelas layers sem dono'), '2');
    await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
    await waitFor(() => expect(editarMatrix).toHaveBeenCalledTimes(1));
    expect(editarMatrix.mock.calls[0][1].documento.matriz!.celulas.find(x => x.id === 'prontidao-catalogo')).toMatchObject({ aplicavel: false,
      justificativa: 'sem skill nova neste impacto', responsaveis: [{ id: 'item-2', item: 2 }] });
  });

  it('"+ Layer" no impacto, com a layer de um mapa mais novo, leva a matriz a essa revisão do mapa, como o arraste da paleta', async () => {
    const gravar = simulacao();
    montar();
    const paleta = await screen.findByRole('complementary', { name: 'Paleta' });
    await userEvent.click(within(paleta).getByRole('button', { name: '+ Nova' }));
    const form = within(screen.getByRole('form', { name: 'Nova layer no mapa' }));
    await userEvent.type(form.getByLabelText('Identificador estável'), 'api');
    await userEvent.type(form.getByLabelText('Nome'), 'API');
    await userEvent.click(form.getByRole('button', { name: 'Criar layer' }));
    // A layer nova está no mapa r2 (a paleta já a oferece); a matriz continua fixada no mapa r1.
    await waitFor(() => expect(gravar).toHaveBeenCalledTimes(2));
    await within(paleta).findByRole('button', { name: /^Ligar a layer API/ });
    fireEvent.doubleClick(await cartao('Campos e transição do work item'));
    const d = within(screen.getByRole('dialog', { name: 'Campos e transição do work item' }));
    expect(d.getByText('Aplicação dev.kit · mapa r1 · matriz r1')).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: '+ Layer' }));
    await userEvent.selectOptions(d.getByLabelText('Layer do mapa'), 'api');
    await userEvent.click(d.getByRole('button', { name: 'Ligar layer' }));
    expect(d.getByRole('checkbox', { name: 'Ligar API' })).toBeChecked();
    // Sem isso, a matriz apontaria para o mapa r1, sem a layer, e a prontidão recusaria "Eixo da matriz ausente na revisão do mapa".
    expect(d.getByText('Aplicação dev.kit · mapa r2 · matriz r1')).toBeInTheDocument();
    expect(screen.getByText(/^dev\.kit · mapa r2 · /)).toBeInTheDocument();
    expect(screen.getByText('Layer API criada no mapa r2. Solte-a na porta de cima de um cartão.')).toBeInTheDocument();
  });

  it('a referência visual lista as telas do Design do repositório do projeto, também quando ele está em SSH', async () => {
    const tela = { id: 'projetos-impactos-desenho', nome: 'Desenho', estado: 'light', versoes: [{ numero: 3 } as VersaoDeDesign] };
    montar({ repositorios: ['git@example.test:demo/dev.kit.page.git'], design: [{ id: 1, repositorio: 'https://example.test/demo/dev.kit.page',
      chave: 'example.test/demo/dev.kit.page', time: '', dono: 'demonstracao', atualizadoEm: EM, telas: [tela] } as unknown as ProjetoDeDesign] });
    fireEvent.doubleClick(await cartao('Campos e transição do work item'));
    const d = within(screen.getByRole('dialog', { name: 'Campos e transição do work item' }));
    expect(await d.findByRole('option', { name: 'projetos-impactos-desenho · v3' })).toBeInTheDocument();
  });

  it('o leitor só vê: Execução, sem paleta e sem portas, o cartão não se move e o diálogo só consulta', async () => {
    const editarMatrix = vi.spyOn(api, 'editarMatrix'), editarDesenho = vi.spyOn(api, 'editarDesenho');
    montar({ editar: false });
    const chat = await cartao('Chat da task');
    await waitFor(() => expect(chat).toHaveStyle({ left: '16px' }));
    expect(screen.getByText('Somente leitura · edição exige editor ou dono.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '✎ Editar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '▶ Execução' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('complementary', { name: 'Paleta' })).not.toBeInTheDocument();
    expect(within(chat).getByRole('button', { name: 'Porta de cima de Chat da task: ligar layer' })).toBeDisabled();
    fireEvent.keyDown(chat, { key: 'ArrowRight', shiftKey: true });
    expect(chat).toHaveStyle({ left: '16px' });
    // O botão do cartão diz o que faz: o leitor abre o impacto para consultar (o texto visível acompanha o nome acessível).
    fireEvent.click(chat);
    expect(within(chat).getByRole('button', { name: 'Abrir impacto Chat da task' })).toHaveTextContent('› Abrir');
    expect(within(chat).queryByRole('button', { name: /^Editar impacto/ })).not.toBeInTheDocument();
    fireEvent.doubleClick(chat);
    const d = within(screen.getByRole('dialog', { name: 'Chat da task' }));
    expect(d.getByText('IMPACTO · CHAT-DA-TASK')).toBeInTheDocument();
    expect(d.getByLabelText('Rótulo do impacto')).toBeDisabled();
    expect(d.getByRole('checkbox', { name: 'Ligar Serviço' })).toBeDisabled();
    expect(d.queryByRole('button', { name: 'Revisar e salvar →' })).not.toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Fechar' }));
    expect(editarMatrix).not.toHaveBeenCalled();
    expect(editarDesenho).not.toHaveBeenCalled();
  });

  it('API anterior (sem a rota do desenho): só leitura, o aviso diz por quê, nada é gravado e a grade continua editável', async () => {
    const editarDesenho = vi.spyOn(api, 'editarDesenho');
    montar({ historicoDoDesenho: async () => { throw new ErroDaApi(404, 'Not Found'); } });
    expect(await screen.findByText(/^Desenho só leitura: a API deste servidor não serve o recurso matrix-desenho-v1\. As posições, a descrição, o autor, a referência visual e o rótulo/))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: '✎ Editar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '+ Componente' })).toBeDisabled();
    expect(screen.queryByRole('complementary', { name: 'Paleta' })).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Visões de Impactos' })).getByRole('button', { name: 'Grade' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Chat da task × Serviço · chat-da-task-servico' })[0]);
    expect(within(screen.getByRole('dialog')).getByLabelText('Como validar')).toBeEnabled();
    expect(editarDesenho).not.toHaveBeenCalled();
  });

  it('falha ao ler o desenho mostra o motivo e tenta de novo', async () => {
    const leituras = vi.fn().mockRejectedValueOnce(new ErroDaApi(500, 'Falha interna')).mockResolvedValue([]);
    montar({ historicoDoDesenho: leituras });
    expect(await screen.findByText(/Não foi possível ler as posições do desenho\. Falha interna/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '✎ Editar' })).toBeEnabled());
    expect(leituras).toHaveBeenCalledTimes(2);
  });

  it('em Execução, a avaliação toma a cor da ação e o resumo conta as conferidas', async () => {
    const r = (celula: string): RevisaoMatrix => revisao({ contrato: 2, aplicacao: 'devkit', tipo: 'registro', id: 'chat-recursos', projeto: 'chat-recursos', registro: {
      celula, obrigacao: `${celula}.1`, revisaoDaDefinicao: 1, responsavel: 'item-1', tipo: 'avaliacao', resultado: 'atendido', justificativa: 'Conferido',
      evidencias: [`${celula}.log`], shas: { 'demo/git.kit': 'a'.repeat(40) }, evento: 'gatilho:1' } });
    montar({ registros: [r('chat-da-task-servico'), r('chat-da-task-devcli')] });
    const chat = await cartao('Chat da task');
    await userEvent.click(screen.getByRole('button', { name: '▶ Execução' }));
    expect(screen.queryByRole('complementary', { name: 'Paleta' })).not.toBeInTheDocument();
    const codigo = within(chat).getByLabelText('Avaliação de código · Serviço, devcli · Conferido');
    expect(codigo).toHaveClass('mx-chip-estado', 'mx-tom-ok');
    expect(within(chat).getByLabelText('Avaliação visual · Desktop, Board · Falta implementar')).toHaveClass('mx-tom-warn');
    expect(textos(chat, '.mx-chip-evidencia')).toEqual(['ChatDaTaskTests', 'chat-da-task-servico.log', 'chat-da-task-devcli.log', 'Recaptura claro e escuro']);
    expect(screen.getByText(/1 de 5 avaliações conferidas/)).toBeInTheDocument();
  });
});

/** A área com rolagem e tamanho (o jsdom não rola nem mede): devolve a rolagem atual. */
function rolavel(el: HTMLElement, largura = 800, altura = 600) {
  const r = { x: 0, y: 0 };
  Object.defineProperty(el, 'scrollLeft', { configurable: true, get: () => r.x, set: (v: number) => { r.x = v; } });
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => r.y, set: (v: number) => { r.y = v; } });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => largura });
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => altura });
  return r;
}
/** O elemento sob o ponteiro ao soltar a seta (o jsdom não tem elementFromPoint). */
function sobOPonteiro(el: () => Element | null) {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => el()) });
}
const portaDeImpacto = (c: HTMLElement, nome: string) => within(c).getByRole('button', { name: `Porta de impacto de ${nome}: arraste até outro cartão para ligar` });
/** Arrasta da porta de impacto da origem até o alvo (ou o fundo) e solta: o gesto do mouse. */
function arrastarLigacao(origem: HTMLElement, nome: string, alvo: Element | null, soltar = true) {
  sobOPonteiro(() => alvo ?? quadro());
  fireEvent.pointerDown(portaDeImpacto(origem, nome), { button: 0, clientX: 560, clientY: 530, pointerId: 1 });
  fireEvent.pointerMove(window, { clientX: 600, clientY: 400, pointerId: 1 });
  if (soltar) fireEvent.pointerUp(window, { clientX: 600, clientY: 400, pointerId: 1 });
}
const setas = () => within(screen.getByRole('list', { name: 'Setas do desenho' })).queryAllByRole('listitem');

describe('navegação e vínculo visual no desenho (repo-e-matriz · item 5, proposta matriz-desenho v3)', () => {
  // O jsdom não tem PointerEvent: o do teste leva as coordenadas e o botão do MouseEvent, como o navegador.
  const original = (window as unknown as { PointerEvent?: unknown }).PointerEvent;
  beforeAll(() => {
    if (original) return;
    class EventoDePonteiro extends MouseEvent {
      pointerId: number;
      constructor(tipo: string, init: PointerEventInit = {}) { super(tipo, init); this.pointerId = init.pointerId ?? 1; }
    }
    (window as unknown as { PointerEvent: unknown }).PointerEvent = EventoDePonteiro;
  });
  afterAll(() => { (window as unknown as { PointerEvent?: unknown }).PointerEvent = original; });
  afterEach(() => { delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint; });

  it('a roda amplia no ponteiro sem rolar a página, para nos limites e não grava nada; os controles mostram a dica', async () => {
    const editarDesenho = vi.spyOn(api, 'editarDesenho'), editarMatrix = vi.spyOn(api, 'editarMatrix');
    montar();
    await cartao('Chat da task');
    const area = quadro(), r = rolavel(area), zoom = screen.getByRole('status', { name: 'Zoom' });
    expect(within(screen.getByRole('group', { name: 'Zoom do desenho' })).getByText('Arraste o fundo para mover · roda: zoom no ponteiro')).toBeInTheDocument();
    // fireEvent devolve false quando o evento foi impedido: a roda não rola a página.
    expect(fireEvent.wheel(area, { deltaY: -100, clientX: 200, clientY: 100 })).toBe(false);
    expect(zoom).toHaveTextContent('110%');
    // O ponto (200, 100) do desenho continua sob o ponteiro.
    expect(r).toEqual({ x: 20, y: 10 });
    fireEvent.wheel(area, { deltaY: 100, clientX: 200, clientY: 100 });
    expect(zoom).toHaveTextContent('100%');
    expect(r).toEqual({ x: 0, y: 0 });
    for (let i = 0; i < 7; i++) fireEvent.wheel(area, { deltaY: -100, clientX: 200, clientY: 100 });
    expect(zoom).toHaveTextContent('150%');
    expect(screen.getByRole('button', { name: 'Aumentar o zoom' })).toBeDisabled();
    for (let i = 0; i < 12; i++) fireEvent.wheel(area, { deltaY: 100, clientX: 200, clientY: 100 });
    expect(zoom).toHaveTextContent('50%');
    // A rolagem lateral (sem movimento vertical) continua do navegador e não mexe no zoom.
    expect(fireEvent.wheel(area, { deltaX: 80, deltaY: 0 })).toBe(true);
    expect(zoom).toHaveTextContent('50%');
    expect(screen.getByRole('button', { name: 'Revisar e salvar' })).toBeDisabled();
    expect(editarDesenho).not.toHaveBeenCalled();
    expect(editarMatrix).not.toHaveBeenCalled();
  });

  it('os botões − e + ampliam ancorados no centro da área visível', async () => {
    montar();
    await cartao('Chat da task');
    const r = rolavel(quadro(), 800, 600);
    await userEvent.click(screen.getByRole('button', { name: 'Aumentar o zoom' }));
    expect(screen.getByRole('status', { name: 'Zoom' })).toHaveTextContent('110%');
    expect(r).toEqual({ x: 40, y: 30 });
  });

  it('arrastar o fundo move a área, também no leitor; sobre o cartão não navega nem move o cartão', async () => {
    montar({ editar: false });
    const chat = await cartao('Chat da task');
    await waitFor(() => expect(chat).toHaveStyle({ left: '16px' }));
    const area = quadro(), r = rolavel(area), palco = area.querySelector<HTMLElement>('.mx-desenho-palco')!;
    r.x = 30; r.y = 20;
    fireEvent.pointerDown(palco, { button: 0, clientX: 400, clientY: 300, pointerId: 1 });
    expect(area).toHaveClass('mx-navegando');
    fireEvent.pointerMove(palco, { clientX: 340, clientY: 260, pointerId: 1 });
    expect(r).toEqual({ x: 90, y: 60 });
    fireEvent.pointerUp(palco, { clientX: 340, clientY: 260, pointerId: 1 });
    expect(area).not.toHaveClass('mx-navegando');
    fireEvent.pointerMove(palco, { clientX: 0, clientY: 0, pointerId: 1 });
    expect(r).toEqual({ x: 90, y: 60 });
    // Começar sobre um cartão não arrasta o fundo.
    fireEvent.pointerDown(chat, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(chat, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(r).toEqual({ x: 90, y: 60 });
    expect(chat).toHaveStyle({ left: '16px' });
  });

  it('a porta de impacto liga Campos a Mensagens: a seta tracejada, o alvo destacado e o Ligar gravam a relação pelo mesmo criarRelacao', async () => {
    const gravar = simulacao();
    montar();
    const campos = await cartao('Campos e transição do work item'), mensagens = await cartao('Mensagens do Orquestrador às tasks');
    // A origem estava selecionada: o arraste da porta tira a seleção (a proposta não a mostra durante o vínculo).
    fireEvent.click(campos);
    expect(campos).toHaveClass('mx-selecionado');
    arrastarLigacao(campos, 'Campos e transição do work item', mensagens, false);
    // Durante o arraste: a seta tracejada com a pílula "impacta", a porta acesa e o alvo destacado; nada gravado.
    expect(quadro().querySelector('.mx-desenho-setas path.mx-ligacao')).not.toBeNull();
    expect(quadro().querySelector('.mx-ligacao-rotulo')).toHaveTextContent('impacta');
    expect(portaDeImpacto(campos, 'Campos e transição do work item')).toHaveClass('mx-ligando');
    expect(mensagens).toHaveClass('mx-alvo-da-ligacao');
    expect(campos).not.toHaveClass('mx-alvo-da-ligacao');
    expect(campos).not.toHaveClass('mx-selecionado');
    expect(mensagens).not.toHaveClass('mx-selecionado');
    fireEvent.pointerUp(window, { clientX: 600, clientY: 400, pointerId: 1 });
    expect(campos).not.toHaveClass('mx-selecionado');
    const dialogo = screen.getByRole('dialog', { name: 'Ligar impacto' }), d = within(dialogo);
    expect(dialogo).toHaveTextContent('Campos e transição do work item impacta Mensagens do Orquestrador às tasks. A seta grava a relação no mapa.');
    expect(d.getByLabelText('Motivo (opcional)')).toHaveAttribute('placeholder', 'Motivo (opcional): Mensagens do Orquestrador às tasks depende de Campos e transição do work item');
    expect(d.getByLabelText('Motivo (opcional)')).toHaveFocus();
    // A seta tracejada fica no alvo enquanto a confirmação está aberta.
    expect(quadro().querySelector('.mx-desenho-setas path.mx-ligacao')).not.toBeNull();
    expect(gravar).not.toHaveBeenCalled();
    await userEvent.type(d.getByLabelText('Motivo (opcional)'), 'a fila leva o anexo lido');
    await userEvent.click(d.getByRole('button', { name: 'Ligar' }));
    await waitFor(() => expect(gravar).toHaveBeenCalledTimes(2));
    expect(gravar.mock.calls.map(x => [x[1].versaoEsperada, x[1].documento.tipo, x[2]])).toEqual([[1, 'mapa', false], [1, 'mapa', true]]);
    expect(gravar.mock.calls[1][1].documento.mapa!.relacoes.at(-1)).toEqual({ id: 'campos-mensagens', origem: 'campos', destino: 'mensagens', layers: ['servico', 'devcli'],
      gatilho: 'lê o anexo sem mudar o estado', motivo: 'a fila leva o anexo lido', propagacao: 'entrega o work item ao agente',
      verificacao: 'Conferir Mensagens do Orquestrador às tasks quando Campos e transição do work item muda.' });
    await waitFor(() => expect(setas()).toHaveLength(4));
    expect(setas().at(-1)).toHaveTextContent('Campos e transição do work item impacta Mensagens do Orquestrador às tasks');
    expect(screen.queryByRole('dialog', { name: 'Ligar impacto' })).not.toBeInTheDocument();
    expect(quadro().querySelector('.mx-desenho-setas path.mx-ligacao')).toBeNull();
    expect(mensagens).not.toHaveClass('mx-alvo-da-ligacao');
    expect(screen.getByText(/^Relação Campos e transição do work item → Mensagens do Orquestrador às tasks gravada no mapa r2\./)).toBeInTheDocument();
    expect(screen.getByText(/^dev\.kit · mapa r2 · /)).toBeInTheDocument();
  });

  it('sem motivo, o Ligar grava a frase da seta como motivo', async () => {
    const gravar = simulacao();
    montar();
    arrastarLigacao(await cartao('Campos e transição do work item'), 'Campos e transição do work item', await cartao('Mensagens do Orquestrador às tasks'));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Ligar impacto' })).getByRole('button', { name: 'Ligar' }));
    await waitFor(() => expect(gravar).toHaveBeenCalledTimes(2));
    expect(gravar.mock.calls[1][1].documento.mapa!.relacoes.at(-1)).toMatchObject({ motivo: 'Campos e transição do work item impacta Mensagens do Orquestrador às tasks.' });
  });

  it('409 ao ligar (o mapa mudou em outro cliente): o alerta diz para reler, a confirmação fecha e nenhuma seta nem revisão do mapa entra', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix').mockRejectedValue(new ErroDaApi(409, 'Conflict'));
    montar();
    arrastarLigacao(await cartao('Campos e transição do work item'), 'Campos e transição do work item', await cartao('Mensagens do Orquestrador às tasks'));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Ligar impacto' })).getByRole('button', { name: 'Ligar' }));
    expect(await screen.findByText('O mapa mudou em outro cliente: releia a aplicação antes de ligar.')).toBeInTheDocument();
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(gravar.mock.calls[0][1]).toMatchObject({ versaoEsperada: 1 });
    expect(screen.queryByRole('dialog', { name: 'Ligar impacto' })).not.toBeInTheDocument();
    expect(quadro().querySelector('.mx-desenho-setas path.mx-ligacao')).toBeNull();
    expect(setas()).toHaveLength(3);
    expect(screen.getByText(/^dev\.kit · mapa r1 · /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revisar e salvar' })).toBeDisabled();
  });

  it('Cancelar, Esc na confirmação ou no arraste, soltar no fundo, no próprio cartão ou num impacto que o desenho já tem: nada é gravado', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix');
    montar();
    const campos = await cartao('Campos e transição do work item'), mensagens = await cartao('Mensagens do Orquestrador às tasks');
    const nada = () => {
      expect(screen.queryByRole('dialog', { name: 'Ligar impacto' })).not.toBeInTheDocument();
      expect(quadro().querySelector('.mx-desenho-setas path.mx-ligacao')).toBeNull();
      expect(mensagens).not.toHaveClass('mx-alvo-da-ligacao');
      expect(setas()).toHaveLength(3);
    };
    arrastarLigacao(campos, 'Campos e transição do work item', mensagens);
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Ligar impacto' })).getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByText('Ligação cancelada: o desenho não mudou.')).toBeInTheDocument();
    nada();
    arrastarLigacao(campos, 'Campos e transição do work item', mensagens);
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Ligar impacto' }), { key: 'Escape' });
    nada();
    // Esc ainda no arraste.
    arrastarLigacao(campos, 'Campos e transição do work item', mensagens, false);
    fireEvent.keyDown(window, { key: 'Escape' });
    nada();
    fireEvent.pointerUp(window, { clientX: 600, clientY: 400, pointerId: 1 });
    expect(screen.queryByRole('dialog', { name: 'Ligar impacto' })).not.toBeInTheDocument();
    // Soltar no fundo e no próprio cartão.
    arrastarLigacao(campos, 'Campos e transição do work item', null);
    expect(screen.getByText('Ligação cancelada: solte a seta sobre outro cartão para ligar o impacto.')).toBeInTheDocument();
    nada();
    arrastarLigacao(campos, 'Campos e transição do work item', campos);
    expect(campos).not.toHaveClass('mx-alvo-da-ligacao');
    nada();
    // O impacto que o desenho já tem não se repete.
    const chat = await cartao('Chat da task');
    arrastarLigacao(chat, 'Chat da task', await cartao('Contratos e sincronização de projetos'));
    expect(screen.getByText('Chat da task já impacta Contratos e sincronização de projetos: a relação já está no desenho, nada mudou.')).toBeInTheDocument();
    nada();
    expect(gravar).not.toHaveBeenCalled();
  });

  it('a origem sem layer ligada é recusada com o motivo ao ligar: a confirmação fecha e nada é gravado', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix');
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar Prontidão da matriz e disparo ao desenho' }));
    arrastarLigacao(await cartao('Prontidão da matriz e disparo'), 'Prontidão da matriz e disparo', await cartao('Mensagens do Orquestrador às tasks'));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Ligar impacto' })).getByRole('button', { name: 'Ligar' }));
    expect(screen.getByText('Ligue uma layer em Prontidão da matriz e disparo antes de relacioná-lo: a relação vale nas layers ligadas da origem.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Ligar impacto' })).not.toBeInTheDocument();
    expect(gravar).not.toHaveBeenCalled();
  });

  it('a relação que só o mapa mais novo tem: o Ligar leva a matriz a essa revisão, sem gravar outra relação', async () => {
    const gravar = vi.spyOn(api, 'editarMatrix');
    montar({ mapas: c => [revisao(c.mapa), revisao({ ...c.mapa, mapa: { ...c.mapa.mapa!, relacoes: [...c.mapa.mapa!.relacoes, { id: 'campos-mensagens', origem: 'campos',
      destino: 'mensagens', layers: ['servico'], gatilho: 'lê o anexo', motivo: 'a fila leva o anexo', propagacao: 'entrega ao agente', verificacao: 'Log da entrega' }] } }, 2)] });
    arrastarLigacao(await cartao('Campos e transição do work item'), 'Campos e transição do work item', await cartao('Mensagens do Orquestrador às tasks'));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Ligar impacto' })).getByRole('button', { name: 'Ligar' }));
    expect(screen.getByText(/^Campos e transição do work item já impacta Mensagens do Orquestrador às tasks no mapa r2: a matriz passa a essa revisão/)).toBeInTheDocument();
    expect(screen.getByText(/^dev\.kit · mapa r2 · /)).toBeInTheDocument();
    await waitFor(() => expect(setas()).toHaveLength(4));
    expect(gravar).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Revisar e salvar' })).toBeEnabled();
  });

  it('o leitor não liga: a porta de impacto fica desligada e o arraste não começa', async () => {
    montar({ editar: false });
    const chat = await cartao('Chat da task');
    expect(portaDeImpacto(chat, 'Chat da task')).toBeDisabled();
    sobOPonteiro(() => null);
    fireEvent.pointerDown(portaDeImpacto(chat, 'Chat da task'), { button: 0, clientX: 300, clientY: 300, pointerId: 1 });
    expect(quadro().querySelector('.mx-desenho-setas path.mx-ligacao')).toBeNull();
  });

  it('em Execução a porta de impacto fica desligada; no Editar, ativá-la pelo teclado abre o impacto com o caminho do "+ Impacto"', async () => {
    montar();
    const chat = await cartao('Chat da task');
    await userEvent.click(screen.getByRole('button', { name: '▶ Execução' }));
    expect(portaDeImpacto(chat, 'Chat da task')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: '✎ Editar' }));
    expect(portaDeImpacto(chat, 'Chat da task')).toBeEnabled();
    // O clique do teclado (Enter/Espaço) chega sem detalhe de ponteiro.
    fireEvent.click(portaDeImpacto(chat, 'Chat da task'), { detail: 0 });
    await act(async () => {});
    expect(screen.getByRole('dialog', { name: 'Chat da task' })).toBeInTheDocument();
    expect(screen.getByText(/^Pelo teclado, ligue Chat da task a outro impacto em “\+ Impacto” no impacto/)).toBeInTheDocument();
  });
});

describe('cliente do desenho', () => {
  it('manda o cabeçalho do recurso em toda chamada da matriz e grava o desenho pela rota própria, com a versão esperada', async () => {
    const vistos: (string | null)[] = [];
    let corpo: unknown = null;
    servidor.use(
      http.get('http://api.test/api/matrix', ({ request }) => { vistos.push(request.headers.get('X-DevKit-Matrix-Desenho')); return HttpResponse.json([]); }),
      http.get('http://api.test/api/matrix/devkit/matriz/chat-recursos/desenho', ({ request }) => {
        vistos.push(request.headers.get('X-DevKit-Matrix-Desenho')); return HttpResponse.json([]);
      }),
      http.put('http://api.test/api/matrix/devkit/matriz/chat-recursos/desenho', async ({ request }) => {
        vistos.push(request.headers.get('X-DevKit-Matrix-Desenho'));
        corpo = { aplicar: new URL(request.url).searchParams.get('aplicar'), ...(await request.json() as object) };
        return HttpResponse.json({ aplicado: true, revisao: { versao: 4, autor: '1', em: EM, desenho: { aplicacao: 'devkit', matriz: 'chat-recursos', cartoes: [] } } });
      }),
    );
    await api.matrizes('token');
    expect(await api.historicoDoDesenho('token', { aplicacao: 'devkit', id: 'chat-recursos' })).toEqual([]);
    const r = await api.editarDesenho('token', { versaoEsperada: 3, desenho: { aplicacao: 'devkit', matriz: 'chat-recursos', cartoes: [{ componente: 'chat-da-task', x: 1, y: 2 }] } }, true);
    expect(r.revisao.versao).toBe(4);
    expect(vistos).toEqual(['1', '1', '1']);
    expect(corpo).toEqual({ aplicar: 'true', versaoEsperada: 3, desenho: { aplicacao: 'devkit', matriz: 'chat-recursos', cartoes: [{ componente: 'chat-da-task', x: 1, y: 2 }] } });
  });
});
