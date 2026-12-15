import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { api, ErroDaApi } from '../../api/cliente';
import type { DocumentoMatrix, RevisaoDoDesenhoMatrix, RevisaoMatrix } from '../../api/matrix';
import { CHAVE_DA_SESSAO, SessaoProvider } from '../../sessao';
import { EditorMatrix } from './EditorMatrix';
import { cenarioDoDesenho } from './fixtures';

const EM = '2026-12-09T10:00:00Z';
const revisao = (documento: DocumentoMatrix, versao = 1): RevisaoMatrix => ({ documento, versao, autor: '1', em: EM });
const texto = (el: HTMLElement, seletor: string) => [...el.querySelectorAll(seletor)].map(x => x.textContent);

/** (projeto visual · item 9) A aba Impactos da task (o EditorMatrix com recorte) aberta no desenho do recorte, como a ImpactosDaTask a abre. */
function montar(recorte: string[], { leituras, editar = true }: { leituras?: () => Promise<RevisaoDoDesenhoMatrix[]>; editar?: boolean } = {}) {
  sessionStorage.setItem(CHAVE_DA_SESSAO, JSON.stringify({ token: 'token-ficticio', login: 'demonstracao', papel: 'dev', expiraEm: new Date(Date.now() + 3_600_000).toISOString() }));
  const c = cenarioDoDesenho('demonstracao', EM), matriz = c.matriz(1);
  vi.spyOn(api, 'historicoDoDesenho').mockImplementation(leituras ?? (async () => [{ versao: 1, autor: '1', em: EM, desenho: c.desenho }]));
  const gestos = vi.spyOn(api, 'gestoDoDesenho'), juntas = vi.spyOn(api, 'editarJuntas'), gravar = vi.spyOn(api, 'editarMatrix');
  render(<MemoryRouter><SessaoProvider><EditorMatrix alvo={{ documento: matriz, historico: [revisao(matriz)], mapa: [revisao(c.mapa)], registros: [], recorte, responsavel: 'item-1' }}
    token="token-ficticio" conta="demonstracao:task:notebook:task-77" editar={editar} visao="desenho" /></SessaoProvider></MemoryRouter>);
  return { gestos, juntas, gravar };
}
const quadro = () => document.querySelector<HTMLElement>('.mx-recorte .mx-desenho-area')!;
const sua = (nome: string) => within(quadro()).findByRole('article', { name: `Impacto ${nome} · célula desta task` });
const vizinho = (nome: string) => within(quadro()).findByRole('article', { name: `Impacto ${nome} · vizinho do recorte` });
const visoes = () => within(screen.getByRole('navigation', { name: 'Visões de Impactos' }));
/** As células do item 1 no Chat da task: o recorte de uma task do item 1. */
const DO_ITEM_1 = ['chat-da-task-servico', 'chat-da-task-desktop', 'chat-da-task-board', 'chat-da-task-devcli', 'chat-da-task-catalogo'];

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('desenho do recorte na aba Impactos da task', () => {
  it('abre no desenho, só leitura: as células da task com a barra azul e o fio azul, os vizinhos esmaecidos e as setas entre eles, nas posições salvas', async () => {
    const { gestos, gravar } = montar(DO_ITEM_1);
    expect(await screen.findByRole('heading', { name: 'Impactos da task · recorte' })).toBeInTheDocument();
    expect(screen.getByText('Os cartões das células desta task e os vizinhos a que uma seta os liga, só leitura; o desenho se edita em Impactos do projeto.')).toBeInTheDocument();
    expect(visoes().getAllByRole('button').map(b => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Desenho', 'true'], ['Grade', 'false'], ['Histórico', 'false']]);
    const secao = within(screen.getByRole('region', { name: 'Desenho do recorte' }));
    expect(secao.getByText('Recorte do item 1 · 5 células suas · desenho só leitura')).toBeInTheDocument();
    expect(secao.getByText('Só leitura — sem paleta nem edição · o desenho se edita em Impactos do projeto')).toBeInTheDocument();
    // O Chat da task é da task (as cinco células, na posição salva); Contratos e Campos entram como vizinhos, pelas setas que saem dele.
    const chat = await sua('Chat da task');
    await waitFor(() => expect(chat).toHaveStyle({ left: '16px', top: '150px' }));
    expect(chat).toHaveClass('mx-cartao-sua');
    expect(texto(chat, '.mx-cartao-topo .mx-chip-layer-sua')).toEqual(['Serviço', 'Desktop', 'Board', 'devcli']);
    expect(chat.querySelector('.mx-recorte-nota')).toHaveTextContent('suas células · item 1');
    expect(texto(chat, '.mx-chip-avaliacao')).toEqual(['Avaliação de código · Serviço, devcli', 'Avaliação visual · Desktop, Board']);
    const contratos = await vizinho('Contratos e sincronização de projetos');
    expect(contratos).toHaveClass('mx-cartao-vizinho');
    expect(contratos.querySelector('.mx-recorte-nota')).toHaveTextContent('vizinho do recorte · item 1');
    // O vizinho não é da task: os chips das layers dele não levam o fio azul, e as avaliações (a consulta da task) ficam só nos cartões suas.
    expect(texto(contratos, '.mx-chip-layer-sua')).toEqual([]);
    expect(texto(contratos, '.mx-chip-sem-decisao')).toEqual(['devcli · sem decisão']);
    expect(contratos.querySelector('.mx-cartao-baixo')).toBeNull();
    const campos = await vizinho('Campos e transição do work item');
    expect(campos.querySelector('.mx-recorte-nota')).toHaveTextContent('vizinho do recorte · item 2');
    await waitFor(() => expect(campos).toHaveStyle({ left: '301px', top: '430px' }));
    // Mensagens não é ligado a nenhuma célula da task: fica fora do recorte.
    expect(quadro().querySelector('[data-componente="mensagens"]')).toBeNull();
    expect(quadro().querySelectorAll('article')).toHaveLength(3);
    expect(within(secao.getByRole('list', { name: 'Setas do recorte' })).getAllByRole('listitem').map(li => li.textContent))
      .toEqual(['Chat da task impacta Contratos e sincronização de projetos', 'Chat da task impacta Campos e transição do work item']);
    // No celular (o quadro fica oculto pelo CSS, como no editor), a lista dos cartões na ordem do Organizar, com as setas: a origem primeiro.
    const lista = within(secao.getByRole('list', { name: 'Cartões do recorte na ordem do Organizar' })).getAllByRole('listitem');
    expect(lista.map(li => li.querySelector('article')?.getAttribute('aria-label'))).toEqual(expect.arrayContaining([
      'Impacto Chat da task · célula desta task', 'Impacto Contratos e sincronização de projetos · vizinho do recorte', 'Impacto Campos e transição do work item · vizinho do recorte']));
    expect(lista[0].querySelector('article')?.getAttribute('aria-label')).toBe('Impacto Chat da task · célula desta task');
    expect(quadro().querySelectorAll('.mx-desenho-setas path[data-relacao]')).toHaveLength(2);
    expect(secao.getByLabelText('Legenda do recorte')).toHaveTextContent('Sua célulaImpactoVizinho do recorte');
    expect(secao.getByText(/^Suas células: 5, com a barra azul\. As esmaecidas são vizinhos do recorte, de outras tasks, e servem só de consulta\./)).toBeInTheDocument();
    // Só leitura: sem paleta, sem portas, sem modo de edição, sem Salvar e sem os botões de eixo; o cartão não se move.
    expect(screen.queryByRole('complementary', { name: 'Paleta' })).not.toBeInTheDocument();
    expect(quadro().querySelector('.mx-porta')).toBeNull();
    expect(screen.queryByRole('button', { name: /Editar|Execução|Salvar mapa e matriz|\+ Componente|Layers/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revisar alterações e salvar →' })).not.toBeInTheDocument();
    fireEvent.keyDown(chat, { key: 'ArrowRight', shiftKey: true });
    expect(chat).toHaveStyle({ left: '16px' });
    expect(gestos).not.toHaveBeenCalled();
    expect(gravar).not.toHaveBeenCalled();
  });

  it('Ocultar esmaecidas esconde os vizinhos e as setas, e a Grade da task segue à mão com as mesmas células em destaque', async () => {
    montar(DO_ITEM_1);
    const secao = within(await screen.findByRole('region', { name: 'Desenho do recorte' }));
    await vizinho('Campos e transição do work item');
    await userEvent.click(secao.getByRole('button', { name: 'Ocultar esmaecidas' }));
    expect(quadro().querySelector('[data-componente="contratos"]')).toBeNull();
    expect(quadro().querySelector('[data-componente="campos"]')).toBeNull();
    expect(quadro().querySelectorAll('.mx-desenho-setas path[data-relacao]')).toHaveLength(0);
    expect(quadro().querySelectorAll('article')).toHaveLength(1);
    expect(await sua('Chat da task')).toHaveClass('mx-cartao-sua');
    await userEvent.click(secao.getByRole('button', { name: 'Mostrar esmaecidas' }));
    expect(await vizinho('Contratos e sincronização de projetos')).toBeInTheDocument();
    await userEvent.click(visoes().getByRole('button', { name: 'Grade' }));
    expect(screen.queryByRole('region', { name: 'Desenho do recorte' })).not.toBeInTheDocument();
    // A grade traz cada célula na tabela e na lista do celular (oculta no desktop, mas no DOM do jsdom): a primeira é a da tabela.
    expect((await screen.findAllByRole('button', { name: 'Chat da task × Serviço · chat-da-task-servico' }))[0]).toHaveClass('mx-sua');
    expect(screen.getAllByRole('button', { name: 'Contratos e sincronização de projetos × Serviço · contratos-servico' })[0]).toHaveClass('mx-esmaecida');
    expect(screen.getByText(/^Suas células: 5, com a barra azul\./)).toBeInTheDocument();
    expect(screen.getByText('Edite as células atribuídas; as demais tasks aparecem sempre como dependências.')).toBeInTheDocument();
  });

  it('com o recorte vazio, o desenho diz que não há cartões e a faixa das células não aparece', async () => {
    montar([]);
    const secao = within(await screen.findByRole('region', { name: 'Desenho do recorte' }));
    expect(secao.getByText('Recorte da task · 0 células suas · desenho só leitura')).toBeInTheDocument();
    expect(await within(quadro()).findByText('Nenhuma célula atribuída a esta task: sem cartões no desenho do recorte.')).toBeInTheDocument();
    expect(secao.queryByText(/^Suas células:/)).not.toBeInTheDocument();
  });

  it('sem a rota do desenho na API, o desenho do recorte diz por quê e a Grade segue com as células da task', async () => {
    montar(DO_ITEM_1, { leituras: async () => { throw new ErroDaApi(404, 'Not Found'); } });
    expect(await screen.findByText('Desenho do recorte indisponível: a API deste servidor não serve o recurso matrix-desenho-v1. A Grade continua com as células da task.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Desenho do recorte' })).not.toBeInTheDocument();
    await userEvent.click(visoes().getByRole('button', { name: 'Grade' }));
    expect((await screen.findAllByRole('button', { name: 'Chat da task × Serviço · chat-da-task-servico' })).length).toBeGreaterThan(0);
  });

  it('falha ao ler as posições mostra o motivo e tenta de novo', async () => {
    const leituras = vi.fn().mockRejectedValueOnce(new ErroDaApi(500, 'Falha interna')).mockResolvedValue([]);
    montar(DO_ITEM_1, { leituras });
    expect(await screen.findByText(/Não foi possível ler as posições do desenho\. Falha interna/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('region', { name: 'Desenho do recorte' })).toBeInTheDocument();
    expect(leituras).toHaveBeenCalledTimes(2);
  });
});
