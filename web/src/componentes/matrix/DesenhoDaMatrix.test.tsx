import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { api, ErroDaApi } from '../../api/cliente';
import type { DocumentoMatrix, EdicaoCompostaMatrix, EdicaoDoDesenhoMatrix, RevisaoDoDesenhoMatrix, RevisaoMatrix } from '../../api/matrix';
import type { Projeto } from '../../api/projetos';
import type { ProjetoDeDesign, VersaoDeDesign } from '../../api/tipos';
import { CHAVE_DA_SESSAO, SessaoProvider } from '../../sessao';
import { servidor } from '../../testes/servidor';
import { EditorMatrix } from './EditorMatrix';
import { cenarioDoDesenho } from './fixtures';
import { gestosFalsos } from './gestosFalsos';
import { obrigacoesDa } from './modelo';

const EM = '2026-12-09T10:00:00Z';
const revisao = (documento: DocumentoMatrix, versao = 1): RevisaoMatrix => ({ documento, versao, autor: '1', em: EM });
const projeto: Projeto = { id: 7, slug: 'chat-recursos', nome: 'Chat com work item como recurso', nivel: 'usuario', time: '', repositorios: ['https://example.test/demo/dev.kit.page'],
  branch: 'feature/dev/projeto-chat-recursos', semanaConvertida: false, definicao: '', anexos: [], autonomia: true, paralelismo: 2, destinoDaPr: 'develop', situacao: 'aprovado',
  versao: 1, autor: 'demonstracao', atualizadoEm: EM, podeApagar: true, featureId: 0, epicId: 0, iteracao: '', board: 'nao',
  itens: [1, 2, 3].map(numero => ({ numero, titulo: `Item ${numero} da demonstração`, descricao: '', fluxo: 'Tela', repositorios: [], componentes: [], dependencias: [],
    onda: numero, workItemId: 0, situacao: 'planejado', tipo: 'item', prioridade: 0, horas: 0, branch: '' })) };

function montar({ editar = true, registros = [], historicoDoDesenho, login = 'demonstracao', autor = 'demonstracao', repositorios, design = [] }: {
  editar?: boolean; registros?: RevisaoMatrix[]; historicoDoDesenho?: () => Promise<RevisaoDoDesenhoMatrix[]>;
  /** O usuário logado e o autor do componente "Mensagens" no cenário: diferentes, é o que vê outra pessoa (o leitor). */
  login?: string; autor?: string;
  /** Os repositórios do projeto (a referência visual lista as telas do Design deles) e os projetos de design que a API devolve. */
  repositorios?: string[]; design?: ProjetoDeDesign[];
} = {}) {
  sessionStorage.setItem(CHAVE_DA_SESSAO, JSON.stringify({ token: 'token-ficticio', login, papel: 'dev', expiraEm: new Date(Date.now() + 3_600_000).toISOString() }));
  const c = cenarioDoDesenho(autor, EM), matriz = c.matriz(1);
  vi.spyOn(api, 'historicoDoDesenho').mockImplementation(historicoDoDesenho ?? (async () => [{ versao: 1, autor: '1', em: EM, desenho: c.desenho }]));
  vi.spyOn(api, 'projetosDeDesign').mockResolvedValue(design);
  render(<MemoryRouter><SessaoProvider><EditorMatrix alvo={{ documento: matriz, historico: [revisao(matriz)], mapa: [revisao(c.mapa)], registros }}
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
/** O gesto composto gravado: cada documento na revisão seguinte; a matriz passa a apontar para a revisão nova do mapa, como a API a ajusta ao gravar. */
const gravacaoComposta = () => vi.spyOn(api, 'editarJuntas').mockImplementation(async (_t, g: EdicaoCompostaMatrix, aplicar) => ({ aplicado: !!aplicar,
  mapa: g.mapa ? revisao(g.mapa, g.versaoEsperadaDoMapa + 1) : null,
  matriz: revisao({ ...g.matriz, matriz: { ...g.matriz.matriz!, revisaoDoMapa: g.mapa ? g.versaoEsperadaDoMapa + 1 : g.matriz.matriz!.revisaoDoMapa } }, g.versaoEsperadaDaMatriz + 1),
  mudancas: { celulas: [], responsaveis: [] } }));
const gestosDaApi = () => vi.spyOn(api, 'gestoDoDesenho').mockImplementation(gestosFalsos());
const SALVAR = { name: 'Salvar mapa e matriz' };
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
    expect(screen.getByRole('button', SALVAR)).toBeDisabled();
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

  it('no modo Editar o teclado move o cartão; Salvar mapa e matriz grava só as posições, com a versão esperada do desenho', async () => {
    const editarDesenho = gravacaoDoDesenho(), editarMatrix = vi.spyOn(api, 'editarMatrix');
    montar();
    const chat = await cartao('Chat da task');
    await waitFor(() => expect(chat).toHaveStyle({ left: '16px' }));
    fireEvent.keyDown(chat, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(chat, { key: 'ArrowDown' });
    expect(chat).toHaveStyle({ left: '56px', top: '158px' });
    await userEvent.click(screen.getByRole('button', SALVAR));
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
    await userEvent.click(screen.getByRole('button', SALVAR));
    expect(await screen.findByText('O desenho mudou em outro cliente. Suas posições ficaram nesta aba: salve de novo para gravá-las sobre a revisão atual.')).toBeInTheDocument();
    expect(leituras).toHaveBeenCalledTimes(2);
    // O rascunho fica (o Chat da task movido nesta aba) e a posição gravada pelo outro cliente aparece (Mensagens).
    expect(chat).toHaveStyle({ left: '56px' });
    await waitFor(async () => expect(await cartao('Mensagens do Orquestrador às tasks')).toHaveStyle({ left: '640px' }));
    await userEvent.click(screen.getByRole('button', SALVAR));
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
    await userEvent.click(screen.getByRole('button', SALVAR));
    expect(await screen.findByText('Mover os cartões exige editor ou dono; as posições ficaram só nesta aba.')).toBeInTheDocument();
    expect(editarDesenho).toHaveBeenCalledTimes(1);
    expect(chat).toHaveStyle({ top: '158px' });
    expect(screen.getByRole('button', SALVAR)).toBeEnabled();
  });

  it('Organizar e o zoom: os cartões vão às colunas pela direção das setas e o zoom fica entre 50% e 150%', async () => {
    montar();
    const mensagens = await cartao('Mensagens do Orquestrador às tasks');
    await waitFor(() => expect(mensagens).toHaveStyle({ left: '590px' }));
    await userEvent.click(screen.getByRole('button', { name: '☰ Organizar' }));
    expect(mensagens).toHaveStyle({ left: `${16 + 2 * 290}px` });
    expect(await cartao('Chat da task')).toHaveStyle({ left: '16px' });
    expect(screen.getByRole('button', SALVAR)).toBeEnabled();
    const zoom = screen.getByRole('status', { name: 'Zoom' });
    for (let i = 0; i < 8; i++) await userEvent.click(screen.getByRole('button', { name: 'Aumentar o zoom' }));
    expect(zoom).toHaveTextContent('150%');
    expect(screen.getByRole('button', { name: 'Aumentar o zoom' })).toBeDisabled();
  });

  it('arrastar e soltar: a layer na porta de cima é gesto da API (a célula vale para as avaliações do cartão) e o componente no quadro vira cartão pelo mesmo caminho', async () => {
    const gestos = gestosDaApi();
    const gravar = vi.spyOn(api, 'editarMatrix');
    montar();
    const contratos = await cartao('Contratos e sincronização de projetos');
    const layer = transferencia('layer', 'devcli');
    fireEvent.dragOver(contratos, { dataTransfer: layer });
    expect(within(contratos).getByRole('button', { name: 'Porta de cima de Contratos e sincronização de projetos: ligar layer' })).toHaveClass('mx-alvo');
    fireEvent.drop(contratos, { dataTransfer: layer });
    await waitFor(() => expect(textos(contratos, '.mx-cartao-topo .mx-chip-layer')).toEqual(['Serviço', 'Board', 'devcli']));
    expect(textos(contratos, '.mx-chip-sem-decisao')).toEqual([]);
    expect(textos(contratos, '.mx-chip-avaliacao')).toEqual(['Avaliação de código · Serviço, Board, devcli']);
    // O gesto levou à API os dois documentos em edição e nada gravou: o rascunho é o que ela devolveu.
    expect(gestos).toHaveBeenCalledTimes(1);
    expect(gestos.mock.calls[0][1]).toEqual({ aplicacao: 'devkit', id: 'chat-recursos' });
    expect(gestos.mock.calls[0][2]).toMatchObject({ tipo: 'ligar-layer', componente: 'contratos', layer: 'devcli' });
    expect(gestos.mock.calls[0][2].matriz.matriz!.celulas).toHaveLength(19);
    expect(gestos.mock.calls[0][2].mapa.mapa!.componentes).toHaveLength(5);
    expect(screen.getByText('Salvar mapa e matriz grava a revisão da matriz: matriz r1 → r2 · +1 célula com dono.')).toBeInTheDocument();
    expect(gravar).not.toHaveBeenCalled();
    const componente = transferencia('componente', 'prontidao');
    fireEvent.dragOver(quadro(), { dataTransfer: componente });
    fireEvent.drop(quadro(), { dataTransfer: componente, clientX: 400, clientY: 300 });
    const prontidao = await cartao('Prontidão da matriz e disparo');
    // O jsdom não leva as coordenadas do arraste: o cartão vai para a posição livre, à direita do último.
    expect(prontidao).toHaveStyle({ left: `${590 + 290}px`, top: '30px' });
    expect(textos(prontidao, '.mx-chip-sem-decisao')).toEqual(['Serviço · sem decisão', 'Desktop · sem decisão', 'Board · sem decisão', 'devcli · sem decisão', 'Catálogo · sem decisão']);
    expect(screen.getByText('dev.kit · mapa r1 · 5 impactos · 5 layers sem decisão')).toBeInTheDocument();
    expect(gestos.mock.calls[1][2]).toMatchObject({ tipo: 'criar-cartao', componente: 'prontidao' });
    // O componente que só existe no mapa não muda o mapa: o gesto composto grava só a matriz.
    expect(gestos.mock.calls[1][2].mapa.mapa!.componentes).toHaveLength(5);
    // O cartão novo oferece a decisão única das layers sem decisão.
    expect(within(prontidao).getByRole('button', { name: 'As demais não se aplicam' })).toBeInTheDocument();
  });

  it('pela paleta com o teclado: o componente vira cartão, ligar a layer no cartão novo pede a célula mínima (o dono e a frase) e Salvar mapa e matriz grava a matriz, com as posições em seguida', async () => {
    const gestos = gestosDaApi();
    const editarMatrix = simulacao(), editarDesenho = gravacaoDoDesenho();
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar Prontidão da matriz e disparo ao desenho' }));
    const prontidao = await cartao('Prontidão da matriz e disparo');
    await userEvent.click(screen.getByRole('button', { name: 'Ligar a layer Serviço ao impacto Prontidão da matriz e disparo' }));
    // O cartão novo não tem de onde derivar a célula: em vez de tomar o dono e a frase de outro cartão, o popover pede a célula mínima.
    const celula = within(await screen.findByRole('form', { name: 'Nova célula do desenho' }));
    expect(celula.getByText('Nova célula · Prontidão da matriz e disparo × Serviço')).toBeInTheDocument();
    expect(celula.getByText('ⓘ Critério e evidência: os do pedido do item 1.')).toBeInTheDocument();
    expect(celula.getByRole('button', { name: 'Ligar' })).toBeDisabled();
    expect(gestos).toHaveBeenCalledTimes(1);
    await userEvent.type(celula.getByLabelText('Frase'), 'o disparo só sai com a matriz pronta');
    await userEvent.click(celula.getByRole('button', { name: 'Ligar' }));
    await waitFor(() => expect(gestos).toHaveBeenCalledTimes(2));
    expect(gestos.mock.calls[1][2]).toMatchObject({ tipo: 'ligar-layer', componente: 'prontidao', layer: 'servico', frase: 'o disparo só sai com a matriz pronta', dono: { id: 'item-1', item: 1 } });
    await waitFor(() => expect(textos(prontidao, '.mx-cartao-topo .mx-chip-layer')).toEqual(['Serviço']));
    expect(textos(prontidao, '.mx-chip-avaliacao')).toEqual(['o disparo só sai com a matriz pronta · Serviço']);
    expect(screen.queryByRole('form', { name: 'Nova célula do desenho' })).not.toBeInTheDocument();
    // Sem layer à espera de avaliação, a avaliação da paleta passa pelo diálogo, que pergunta em quais layers ela vale.
    await userEvent.click(screen.getByRole('button', { name: 'Ligar a avaliação Regressão ao impacto Prontidão da matriz e disparo' }));
    const d = within(await screen.findByRole('dialog', { name: 'Prontidão da matriz e disparo' }));
    const f = within(d.getByRole('form', { name: 'Nova avaliação' }));
    expect(f.getByRole('checkbox', { name: 'Serviço' })).toBeChecked();
    await userEvent.click(f.getByRole('button', { name: 'Ligar avaliação' }));
    expect(d.queryByRole('form', { name: 'Nova avaliação' })).not.toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Salvar mapa e matriz →' }));
    await waitFor(() => expect(editarMatrix).toHaveBeenCalledTimes(2));
    expect(editarMatrix.mock.calls.map(x => [x[1].versaoEsperada, x[2]])).toEqual([[1, false], [1, true]]);
    const enviado = editarMatrix.mock.calls[1][1].documento.matriz!;
    expect(enviado.componentes.at(-1)).toMatchObject({ id: 'prontidao', papel: 'componente', descricao: 'Prontidão antes do disparo' });
    expect(enviado.componentes.at(-1)).not.toHaveProperty('rotulo');
    const celulaEnviada = enviado.celulas.find(x => x.id === 'prontidao-servico')!;
    expect(celulaEnviada).toMatchObject({ aplicavel: true, obrigacao: 'alterar', justificativa: 'o disparo só sai com a matriz pronta', origem: 'célula mínima do planejamento pelo desenho',
      responsaveis: [{ id: 'item-1', item: 1 }] });
    expect(obrigacoesDa(celulaEnviada).map(o => [o.id, o.texto, o.criterio])).toEqual([['prontidao-servico.1', 'o disparo só sai com a matriz pronta', 'Os critérios de verificação do pedido do item 1.'],
      ['prontidao-servico.2', 'Regressão', 'Regressão completa verde no SHA final do projeto.']]);
    // Gravado, o diálogo fecha; as posições do desenho vão logo depois, na versão esperada do desenho.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(editarDesenho).toHaveBeenCalledTimes(1));
    expect(editarDesenho.mock.calls[0][1].desenho.cartoes.map(x => x.componente)).toEqual(['chat-da-task', 'contratos', 'campos', 'mensagens', 'prontidao']);
    expect(await screen.findByText(/Revisão r2 salva e disponível às tasks afetadas; posições no desenho r2\./)).toBeInTheDocument();
  });

  it('no cartão novo, "As demais não se aplicam" decide as layers sem decisão de uma vez pela API: pede o dono quando o cartão não tem de onde tomá-lo', async () => {
    const gestos = gestosDaApi();
    const editarMatrix = simulacao();
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar Prontidão da matriz e disparo ao desenho' }));
    const prontidao = await cartao('Prontidão da matriz e disparo');
    expect(within(prontidao).getByText('5 layers sem decisão: Serviço, Desktop, Board, devcli e Catálogo')).toBeInTheDocument();
    await userEvent.click(within(prontidao).getByRole('button', { name: 'As demais não se aplicam' }));
    // A lista do celular (oculta no desktop, mas no DOM do jsdom) traz o mesmo cartão: o formulário é o do cartão do quadro.
    const forma = within(await within(prontidao).findByRole('form', { name: 'As demais não se aplicam' }));
    expect(forma.getByLabelText('Dono')).toBeInTheDocument();
    expect(forma.getByText('Até decidir, as layers sem decisão seguem contadas pela prontidão do disparo.')).toBeInTheDocument();
    expect(forma.getByRole('button', { name: 'Decidir' })).toBeDisabled();
    await userEvent.selectOptions(forma.getByLabelText('Dono'), '1');
    await userEvent.type(forma.getByLabelText('Motivo das demais não se aplicam'), 'só o Serviço confere a prontidão nesta demanda');
    await userEvent.click(forma.getByRole('button', { name: 'Decidir' }));
    await waitFor(() => expect(gestos).toHaveBeenCalledTimes(2));
    expect(gestos.mock.calls[1][2]).toMatchObject({ tipo: 'decidir-as-demais', componente: 'prontidao', motivo: 'só o Serviço confere a prontidão nesta demanda', dono: { id: 'item-2', item: 2 } });
    expect(await screen.findByText(/As demais layers de Prontidão da matriz e disparo não se aplicam \(5 layers decididas\)\. Salvar mapa e matriz grava a decisão\./)).toBeInTheDocument();
    await waitFor(() => expect(textos(prontidao, '.mx-chip-sem-decisao')).toEqual([]));
    // A barra conta a matriz inteira: sobra só a de Contratos × devcli.
    expect(screen.getByText('dev.kit · mapa r1 · 5 impactos · 1 layer sem decisão')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', SALVAR));
    await waitFor(() => expect(editarMatrix).toHaveBeenCalledTimes(2));
    const decididas = editarMatrix.mock.calls[1][1].documento.matriz!.celulas.filter(x => x.componente === 'prontidao');
    expect(decididas.map(x => [x.id, x.aplicavel, x.justificativa, x.responsaveis])).toEqual(['servico', 'desktop', 'board', 'devcli', 'catalogo'].map(l =>
      [`prontidao-${l}`, false, 'só o Serviço confere a prontidão nesta demanda', [{ id: 'item-2', item: 2 }]]));
  });

  it('"As demais não se aplicam" usa o dono do cartão quando ele já tem célula com dono: não pergunta de novo', async () => {
    const gestos = gestosDaApi();
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar Prontidão da matriz e disparo ao desenho' }));
    const prontidao = await cartao('Prontidão da matriz e disparo');
    await userEvent.click(screen.getByRole('button', { name: 'Ligar a layer Serviço ao impacto Prontidão da matriz e disparo' }));
    const celula = within(await screen.findByRole('form', { name: 'Nova célula do desenho' }));
    await userEvent.type(celula.getByLabelText('Frase'), 'o disparo só sai com a matriz pronta');
    await userEvent.click(celula.getByRole('button', { name: 'Ligar' }));
    await waitFor(() => expect(textos(prontidao, '.mx-cartao-topo .mx-chip-layer')).toEqual(['Serviço']));
    expect(within(prontidao).getByText('4 layers sem decisão: Desktop, Board, devcli e Catálogo')).toBeInTheDocument();
    await userEvent.click(within(prontidao).getByRole('button', { name: 'As demais não se aplicam' }));
    const forma = within(await within(prontidao).findByRole('form', { name: 'As demais não se aplicam' }));
    expect(forma.queryByLabelText('Dono')).not.toBeInTheDocument();
    await userEvent.type(forma.getByLabelText('Motivo das demais não se aplicam'), 'o restante não muda nesta demanda');
    await userEvent.click(forma.getByRole('button', { name: 'Decidir' }));
    await waitFor(() => expect(gestos).toHaveBeenCalledTimes(3));
    expect(gestos.mock.calls[2][2]).toMatchObject({ tipo: 'decidir-as-demais', componente: 'prontidao', motivo: 'o restante não muda nesta demanda', dono: null });
    await waitFor(() => expect(textos(prontidao, '.mx-chip-sem-decisao')).toEqual([]));
    // No impacto, as quatro decididas com o dono do cartão (o da célula mínima): nenhuma célula ficou sem dono.
    await userEvent.click(within(prontidao).getByRole('button', { name: 'Editar impacto Prontidão da matriz e disparo' }));
    const d = within(await screen.findByRole('dialog', { name: 'Prontidão da matriz e disparo' }));
    expect(d.queryByLabelText('Responsável pelas layers sem dono')).not.toBeInTheDocument();
    expect(d.getAllByText('Não se aplica · o restante não muda nesta demanda')).toHaveLength(4);
  });

  it('o diálogo do impacto: duplo clique abre; rótulo e descrição vão à revisão sem célula alterada e, gravado, o diálogo fecha; Cancelar devolve o rascunho', async () => {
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
    await userEvent.click(d.getByRole('button', { name: 'Salvar mapa e matriz →' }));
    await waitFor(() => expect(editarMatrix).toHaveBeenCalledTimes(2));
    expect(editarMatrix.mock.calls.map(x => x[2])).toEqual([false, true]);
    const enviado = editarMatrix.mock.calls[1][1].documento.matriz!;
    expect(enviado.componentes[0]).toMatchObject({ rotulo: 'recebe o anexo do work item', descricao: 'Conversa da task no desktop e no Board: mensagens e anexos', autor: { tipo: 'agente' } });
    expect(enviado.celulas).toEqual(c.matriz(1).matriz!.celulas);
    expect(await screen.findByText(/Revisão r2 salva e disponível às tasks afetadas/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(textos(await cartao('Chat da task'), '.mx-cartao-rotulo')).toEqual(['“recebe o anexo do work item”']);
    fireEvent.doubleClick(await cartao('Campos e transição do work item'));
    const campos = within(screen.getByRole('dialog', { name: 'Campos e transição do work item' }));
    await userEvent.type(campos.getByLabelText('Rótulo do impacto'), ' (descartado)');
    await userEvent.click(campos.getByRole('button', { name: 'Cancelar' }));
    expect(textos(await cartao('Campos e transição do work item'), '.mx-cartao-rotulo')).toEqual(['“lê o anexo sem mudar o estado”']);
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

  it('o "+ Novo" da paleta cadastra o componente no mapa pelo gesto da API, com você como autor, e Salvar mapa e matriz grava o mapa e a matriz numa operação só', async () => {
    const gestos = gestosDaApi();
    const juntas = gravacaoComposta();
    const editarMatrix = vi.spyOn(api, 'editarMatrix'), editarDesenho = gravacaoDoDesenho();
    montar();
    const paleta = await screen.findByRole('complementary', { name: 'Paleta' });
    await userEvent.click(within(paleta).getByRole('button', { name: '+ Novo' }));
    const form = within(screen.getByRole('form', { name: 'Novo componente no mapa' }));
    expect(form.getByRole('button', { name: 'Criar componente' })).toBeDisabled();
    await userEvent.type(form.getByLabelText('Identificador estável'), 'anexos');
    await userEvent.type(form.getByLabelText('Nome'), 'Anexos do item');
    await userEvent.type(form.getByLabelText('Descrição'), 'Upload e leitura do anexo');
    await userEvent.click(form.getByRole('button', { name: 'Criar componente' }));
    await waitFor(() => expect(gestos).toHaveBeenCalledTimes(1));
    expect(gestos.mock.calls[0][2]).toMatchObject({ tipo: 'cadastrar-eixo', componente: 'anexos', papel: 'componente', nome: 'Anexos do item', descricao: 'Upload e leitura do anexo' });
    expect(await screen.findByText('Componente Anexos do item criado no mapa r2, ainda no rascunho. Arraste-o para o desenho; Salvar mapa e matriz grava o mapa.')).toBeInTheDocument();
    expect(editarMatrix).not.toHaveBeenCalled();
    expect(juntas).not.toHaveBeenCalled();
    await userEvent.click(within(paleta).getByRole('button', { name: 'Adicionar Anexos do item ao desenho' }));
    const anexos = await cartao('Anexos do item');
    expect(textos(anexos, '.mx-cartao-autor')).toEqual(['você']);
    // A prévia do gesto composto, sobre o desenho: o mapa (o componente novo) e a matriz (o cartão novo) entram juntos.
    expect(screen.getByText('Salvar mapa e matriz grava as duas revisões juntas: mapa r1 → r2 · +1 componente; matriz r1 → r2 · +1 eixo.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', SALVAR));
    await waitFor(() => expect(juntas).toHaveBeenCalledTimes(2));
    expect(juntas.mock.calls.map(x => x[2])).toEqual([false, true]);
    const [, gesto] = juntas.mock.calls[1];
    expect(gesto.versaoEsperadaDoMapa).toBe(1);
    expect(gesto.versaoEsperadaDaMatriz).toBe(1);
    expect(gesto.mapa!.mapa!.componentes.at(-1)).toMatchObject({ id: 'anexos', nome: 'Anexos do item', descricao: 'Upload e leitura do anexo', papel: 'componente', autor: { tipo: 'usuario', nome: 'demonstracao' } });
    expect(gesto.matriz.matriz!.componentes.at(-1)).toMatchObject({ id: 'anexos', papel: 'componente', autor: { tipo: 'usuario', nome: 'demonstracao' } });
    expect(gesto.matriz.matriz!.componentes.at(-1)).not.toHaveProperty('rotulo');
    expect(editarMatrix).not.toHaveBeenCalled();
    await waitFor(() => expect(editarDesenho).toHaveBeenCalledTimes(1));
    expect(editarDesenho.mock.calls[0][1].desenho.cartoes.map(x => x.componente)).toEqual(['chat-da-task', 'contratos', 'campos', 'mensagens', 'anexos']);
    expect(await screen.findByText(/Revisão r2 salva e disponível às tasks afetadas; posições no desenho r2\./)).toBeInTheDocument();
    // A matriz gravada aponta para a revisão nova do mapa; o cartão novo traz as cinco layers sem decisão e a prévia do gesto saiu.
    expect(screen.getByText('dev.kit · mapa r2 · 5 impactos · 6 layers sem decisão')).toBeInTheDocument();
    expect(document.querySelector('.mx-desenho-previa')).toBeNull();
  });

  it('"+ Impacto" no diálogo traça a seta pela API: a relação no mapa e a cobertura na matriz entram no rascunho num gesto, e Cancelar não a desfaz', async () => {
    const gestos = gestosDaApi();
    const juntas = gravacaoComposta();
    const gravar = vi.spyOn(api, 'editarMatrix');
    montar();
    fireEvent.doubleClick(await cartao('Campos e transição do work item'));
    const dialogo = screen.getByRole('dialog', { name: 'Campos e transição do work item' }), d = within(dialogo);
    expect(d.getByLabelText('Referência visual (opcional)')).toHaveDisplayValue('Nenhuma');
    await userEvent.click(d.getByRole('button', { name: '+ Impacto' }));
    const f = within(screen.getByRole('form', { name: 'Novo impacto seguinte' }));
    // Só o componente e o motivo: o gatilho, a propagação e a verificação a API deriva dos rótulos dos dois impactos.
    expect(f.queryByLabelText('Como verificar')).not.toBeInTheDocument();
    await userEvent.selectOptions(f.getByLabelText('Impacta'), 'mensagens');
    await userEvent.type(f.getByLabelText('Por que existe este impacto?'), 'a fila leva o anexo lido');
    await userEvent.click(f.getByRole('button', { name: 'Ligar impacto' }));
    await waitFor(() => expect(gestos).toHaveBeenCalledTimes(1));
    expect(gestos.mock.calls[0][2]).toMatchObject({ tipo: 'tracar-seta', componente: 'campos', destino: 'mensagens', motivo: 'a fila leva o anexo lido' });
    await waitFor(() => expect(textos(dialogo, '.mx-chip-impacto')).toEqual(['← Chat da task', '→ Mensagens do Orquestrador às tasks']));
    expect(within(screen.getByRole('list', { name: 'Setas do desenho' })).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('Salvar mapa e matriz grava as duas revisões juntas: mapa r1 → r2 · +1 relação.')).toBeInTheDocument();
    expect(gravar).not.toHaveBeenCalled();
    await userEvent.click(d.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Setas do desenho' })).getAllByRole('listitem')).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', SALVAR));
    await waitFor(() => expect(juntas).toHaveBeenCalledTimes(2));
    const [, gesto] = juntas.mock.calls[1];
    expect(gesto.mapa!.mapa!.relacoes.at(-1)).toEqual({ id: 'campos-mensagens', origem: 'campos', destino: 'mensagens', layers: ['servico', 'devcli'],
      gatilho: 'lê o anexo sem mudar o estado', motivo: 'a fila leva o anexo lido', propagacao: 'entrega o work item ao agente', verificacao: 'Conferir Mensagens do Orquestrador às tasks quando Campos e transição do work item muda.' });
    expect(gesto.matriz.matriz!.coberturas).toEqual([{ relacao: 'campos-mensagens', celula: 'mensagens-servico' }]);
    expect(gesto.matriz.matriz!.celulas).toHaveLength(19);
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

  it('no diálogo, ligar a layer é gesto da API; a ligada e não salva volta a sem decisão, e a salva só sai como não se aplica, com motivo (também gesto)', async () => {
    const gestos = gestosDaApi();
    montar();
    fireEvent.doubleClick(await cartao('Contratos e sincronização de projetos'));
    const d = within(screen.getByRole('dialog', { name: 'Contratos e sincronização de projetos' }));
    await userEvent.click(d.getByRole('checkbox', { name: 'Ligar devcli' }));
    await waitFor(() => expect(d.getByRole('checkbox', { name: 'Ligar devcli' })).toBeChecked());
    expect(gestos.mock.calls[0][2]).toMatchObject({ tipo: 'ligar-layer', componente: 'contratos', layer: 'devcli' });
    expect(d.getAllByText('Ligada')).toHaveLength(3);
    await userEvent.click(d.getByRole('checkbox', { name: 'Ligar devcli' }));
    expect(d.getByRole('checkbox', { name: 'Ligar devcli' })).not.toBeChecked();
    expect(d.getAllByText('Sem decisão')).toHaveLength(1);
    await userEvent.click(d.getByRole('checkbox', { name: 'Ligar Board' }));
    expect(d.getByRole('button', { name: 'Marcar não se aplica' })).toBeDisabled();
    await userEvent.type(d.getByLabelText('Motivo de não se aplicar Board'), 'o Board só lê o projeto');
    await userEvent.click(d.getByRole('button', { name: 'Marcar não se aplica' }));
    await waitFor(() => expect(d.getByText('Não se aplica · o Board só lê o projeto')).toBeInTheDocument());
    expect(gestos.mock.calls[1][2]).toMatchObject({ tipo: 'nao-se-aplica', componente: 'contratos', layer: 'board', motivo: 'o Board só lê o projeto' });
    expect(d.getByText(/1 célula alterada/)).toBeInTheDocument();
  });

  it('"+ Layer" no impacto com a layer de um mapa mais novo: a layer nasce no mapa em edição pelo gesto da API e entra na matriz ao ser ligada, no mesmo gesto', async () => {
    const gestos = gestosDaApi();
    const gravar = vi.spyOn(api, 'editarMatrix');
    montar();
    const paleta = await screen.findByRole('complementary', { name: 'Paleta' });
    await userEvent.click(within(paleta).getByRole('button', { name: '+ Nova' }));
    const form = within(screen.getByRole('form', { name: 'Nova layer no mapa' }));
    await userEvent.type(form.getByLabelText('Identificador estável'), 'api');
    await userEvent.type(form.getByLabelText('Nome'), 'API');
    await userEvent.click(form.getByRole('button', { name: 'Criar layer' }));
    // A layer nova está no mapa em edição (a paleta já a oferece); nada foi gravado e a matriz segue fixada no mapa r1 até salvar.
    await within(paleta).findByRole('button', { name: /^Ligar a layer API/ });
    expect(await screen.findByText('Layer API criada no mapa r2, ainda no rascunho. Solte-a na porta de cima de um cartão; Salvar mapa e matriz grava o mapa.')).toBeInTheDocument();
    expect(gravar).not.toHaveBeenCalled();
    expect(screen.getByText('dev.kit · mapa r1 · 4 impactos · 1 layer sem decisão')).toBeInTheDocument();
    fireEvent.doubleClick(await cartao('Campos e transição do work item'));
    const d = within(screen.getByRole('dialog', { name: 'Campos e transição do work item' }));
    expect(d.getByText('Aplicação dev.kit · mapa r1 · matriz r1')).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: '+ Layer' }));
    await userEvent.selectOptions(d.getByLabelText('Layer do mapa'), 'api');
    await userEvent.click(d.getByRole('button', { name: 'Ligar layer' }));
    await waitFor(() => expect(d.getByRole('checkbox', { name: 'Ligar API' })).toBeChecked());
    expect(gestos.mock.calls.map(x => [x[2].tipo, x[2].papel ?? x[2].layer])).toEqual([['cadastrar-eixo', 'layer'], ['ligar-layer', 'api']]);
    // A matriz recebe a layer com o cadastro do mapa; como a nova relação do mapa ainda não está gravada, a prontidão exige as duas revisões juntas.
    expect(screen.getByText('Salvar mapa e matriz grava as duas revisões juntas: mapa r1 → r2 · +1 layer; matriz r1 → r2 · +1 célula com dono · +1 eixo.')).toBeInTheDocument();
  });

  it('a recusa da API ao gesto aparece no desenho e o rascunho não muda', async () => {
    vi.spyOn(api, 'gestoDoDesenho').mockRejectedValue(new ErroDaApi(400, 'A layer devcli já está ligada a contratos.'));
    montar();
    const contratos = await cartao('Contratos e sincronização de projetos');
    fireEvent.drop(contratos, { dataTransfer: transferencia('layer', 'devcli') });
    expect(await screen.findByText('A layer devcli já está ligada a contratos.')).toBeInTheDocument();
    expect(textos(contratos, '.mx-chip-sem-decisao')).toEqual(['devcli · sem decisão']);
    expect(screen.getByRole('button', SALVAR)).toBeDisabled();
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
    const editarMatrix = vi.spyOn(api, 'editarMatrix'), editarDesenho = vi.spyOn(api, 'editarDesenho'), gestos = vi.spyOn(api, 'gestoDoDesenho');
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
    expect(d.queryByRole('button', { name: 'Salvar mapa e matriz →' })).not.toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Fechar' }));
    expect(editarMatrix).not.toHaveBeenCalled();
    expect(editarDesenho).not.toHaveBeenCalled();
    expect(gestos).not.toHaveBeenCalled();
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

describe('cliente do desenho e dos gestos', () => {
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

  it('o gesto composto grava pela rota mapa-e-matriz com as duas versões esperadas e o gesto do desenho vai pela rota dos gestos, com o cabeçalho do recurso', async () => {
    const c = cenarioDoDesenho('demonstracao', EM);
    const gesto: EdicaoCompostaMatrix = { versaoEsperadaDoMapa: 1, mapa: c.mapa, versaoEsperadaDaMatriz: 1, matriz: c.matriz(1) };
    const vistos: (string | null)[] = [];
    const corpos: unknown[] = [];
    servidor.use(
      http.put('http://api.test/api/matrix/devkit/matriz/chat-recursos/mapa-e-matriz', async ({ request }) => {
        vistos.push(request.headers.get('X-DevKit-Matrix-Desenho'));
        corpos.push({ aplicar: new URL(request.url).searchParams.get('aplicar'), ...(await request.json() as object) });
        return HttpResponse.json({ aplicado: true, mapa: revisao(c.mapa, 2), matriz: revisao(c.matriz(2), 2), mudancas: { celulas: [], responsaveis: [] } });
      }),
      http.post('http://api.test/api/matrix/devkit/matriz/chat-recursos/gestos', async ({ request }) => {
        vistos.push(request.headers.get('X-DevKit-Matrix-Desenho'));
        corpos.push(await request.json());
        return HttpResponse.json({ mapa: c.mapa, matriz: c.matriz(1), decididas: [], relacao: null });
      }),
    );
    const r = await api.editarJuntas('token', gesto, true);
    expect([r.aplicado, r.mapa?.versao, r.matriz.versao]).toEqual([true, 2, 2]);
    await api.gestoDoDesenho('token', { aplicacao: 'devkit', id: 'chat-recursos' }, { tipo: 'criar-cartao', mapa: c.mapa, matriz: c.matriz(1), componente: 'prontidao' });
    expect(vistos).toEqual(['1', '1']);
    expect(corpos[0]).toEqual({ aplicar: 'true', ...gesto });
    expect(corpos[1]).toEqual({ tipo: 'criar-cartao', mapa: c.mapa, matriz: c.matriz(1), componente: 'prontidao' });
  });
});
