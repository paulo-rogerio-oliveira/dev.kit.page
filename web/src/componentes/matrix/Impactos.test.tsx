import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { api, ErroDaApi } from '../../api/cliente';
import type { RevisaoMatrix } from '../../api/matrix';
import type { Projeto } from '../../api/projetos';
import { renderizar } from '../../testes/renderizar';
import { tokenDoDev } from '../../testes/servidor';
import { CHAVE_DA_SESSAO, SessaoProvider } from '../../sessao';
import { cenarioDoDesenho, documentoDeTeste, documentoDeTesteV2, revisaoDeTeste } from './fixtures';
import { ImpactosDaTask } from './Impactos';

const projeto: Projeto = { id: 9, slug: 'matrix', nome: 'Matrix', nivel: 'usuario', time: '', repositorios: ['demo/aplicacao'], branch: 'feature/demo',
  semanaConvertida: false, definicao: '', anexos: [], autonomia: true, paralelismo: 1, destinoDaPr: 'main', situacao: 'aprovado', versao: 1,
  autor: 'demo', atualizadoEm: '2026-11-10T10:00:00Z', itens: [], podeApagar: true, featureId: 0, epicId: 0, iteracao: '', board: 'nao' };

beforeEach(() => {
  vi.spyOn(api, 'projetos').mockResolvedValue([projeto]);
  vi.spyOn(api, 'resumosDosProjetos').mockResolvedValue([{ ...projeto, papel: 'dono', totalDeItens: 0,
    itensConcluidos: 0, itensEmExecucao: 0, itensComPergunta: 0, itensFalhos: 0, progresso: 0, temPendencias: false }]);
  vi.spyOn(api, 'projeto').mockResolvedValue(projeto);
  vi.spyOn(api, 'prontidaoDoProjeto').mockResolvedValue({ pendencia: 'Matriz indisponível' });
  vi.spyOn(api, 'maquinasRemotas').mockResolvedValue([]);
  vi.spyOn(api, 'acessosDoRecurso').mockResolvedValue({ projeto: 9, recurso: 'projeto', nome: 'Matrix', papel: 'dono', dono: { id: 1, login: 'demo', nome: 'Demo' }, acessos: [], candidatos: [] });
});
afterEach(() => vi.restoreAllMocks());

it('cliente anterior sem Matrix mantém o projeto e explica que o recurso está indisponível', async () => {
  vi.spyOn(api, 'matrizes').mockRejectedValue(new ErroDaApi(404, 'Rota inexistente'));
  const gravar = vi.spyOn(api, 'editarMatrix');
  renderizar('/projetos?slug=matrix&visao=impactos', tokenDoDev());
  expect(await screen.findByText(/Impactos indisponíveis neste servidor ou cliente anterior/)).toBeInTheDocument();
  expect(screen.getByText('feature/demo')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Ver recursos disponíveis' }));
  expect(screen.getByRole('navigation', { name: 'Recursos disponíveis' })).toHaveTextContent('Board');
  expect(gravar).not.toHaveBeenCalled();
});

it('documento de contrato desconhecido é recusado em consulta, sem tentativa de regravar', async () => {
  vi.spyOn(api, 'matrizes').mockResolvedValue([{ aplicacao: 'demo', tipo: 'mapa', id: 'demo', projeto: 'matrix', versao: 1 }]);
  const r = revisaoDeTeste(); r.documento.contrato = 3;
  vi.spyOn(api, 'historicoMatrix').mockResolvedValue([r]);
  const gravar = vi.spyOn(api, 'editarMatrix');
  renderizar('/projetos?slug=matrix&visao=impactos', tokenDoDev());
  expect(await screen.findByText('Contrato Matrix desconhecido. Atualize o cliente.')).toBeInTheDocument();
  expect(gravar).not.toHaveBeenCalled();
});

it('documento do contrato 2 abre pela grade com as obrigações em linhas e pendentes por obrigação', async () => {
  vi.spyOn(api, 'matrizes').mockResolvedValue([{ aplicacao: 'demo', tipo: 'matriz', id: 'matrix', projeto: 'matrix', versao: 1 }]);
  vi.spyOn(api, 'historicoMatrix').mockImplementation(async (_t, alvo) => alvo.tipo === 'matriz' ? [revisaoDeTeste(documentoDeTesteV2())] : []);
  const gravar = vi.spyOn(api, 'editarMatrix');
  renderizar('/projetos?slug=matrix&visao=impactos&vista=grade', tokenDoDev());
  expect(await screen.findByRole('heading', { name: 'Matriz deste projeto' })).toBeInTheDocument();
  const celula = screen.getAllByRole('button', { name: 'Editor × Page · imp-page' })[0];
  expect(celula).toHaveTextContent('Falta 3 de 3');
  expect(celula).toHaveTextContent('Mostrar resultado por célula');
  expect(screen.getByLabelText('Pendentes 4')).toBeInTheDocument();
  expect(screen.getByText(/Conferido/)).toBeInTheDocument();
  expect(gravar).not.toHaveBeenCalled();
});

it('demanda nova nasce no contrato 2: do mapa à primeira revisão, cada célula já com a ".1" explícita', async () => {
  const mapa = { ...documentoDeTeste(), tipo: 'mapa' as const, matriz: undefined, mapa: { nome: 'Aplicação demo', repositorios: ['demo/aplicacao'],
    componentes: [{ id: 'editor', nome: 'Editor', orientacao: '' }, { id: 'pagina', nome: 'Página', orientacao: '' }], layers: [{ id: 'page', nome: 'Page', orientacao: '' }],
    relacoes: [{ id: 'rel-1', origem: 'editor', destino: 'pagina', layers: ['page'], gatilho: 'Salvar', motivo: 'A página reflete o editor', propagacao: 'Recarregar a página', verificacao: 'Captura da página' }] } };
  vi.spyOn(api, 'matrizes').mockResolvedValue([{ aplicacao: 'demo', tipo: 'mapa', id: 'demo', projeto: 'matrix', versao: 1 }]);
  vi.spyOn(api, 'historicoMatrix').mockImplementation(async (_t, alvo) => alvo.tipo === 'mapa' ? [revisaoDeTeste(mapa)] : []);
  const gravar = vi.spyOn(api, 'editarMatrix').mockImplementation(async (_t, edicao, aplicar) => ({ aplicado: aplicar ?? false, revisao: revisaoDeTeste(edicao.documento, 1),
    mudancas: { celulas: edicao.documento.matriz?.celulas.map(c => c.id) ?? [], responsaveis: ['item-1'] } }));
  renderizar('/projetos?slug=matrix&visao=impactos', tokenDoDev());
  expect(await screen.findByText('Nenhuma matriz preparada. Abra o mapa da aplicação para selecionar os impactos da demanda.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Mapa da aplicação ↗' }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Incluir na demanda' }));
  await userEvent.click(screen.getByRole('button', { name: 'Preparar matriz do projeto →' }));
  const celula = (await screen.findAllByRole('button', { name: /^Página × Page · imp-/ }))[0];
  expect(celula).toHaveTextContent('Falta implementar'); expect(celula).toHaveTextContent('A página reflete o editor');
  await userEvent.click(celula);
  const d = within(screen.getByRole('dialog'));
  expect(d.getByLabelText('Obrigação neste projeto')).toHaveValue('A página reflete o editor');
  expect(d.getByLabelText('Justificativa / motivo')).toHaveValue('A página reflete o editor');
  expect(d.getByLabelText('Como validar')).toHaveValue('Captura da página');
  await userEvent.click(d.getByText('Origem e responsáveis compartilhados'));
  await userEvent.type(d.getByLabelText('Outros responsáveis (IDs separados por vírgula)'), 'item-1');
  await userEvent.click(d.getByRole('button', { name: 'Revisar e salvar →' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Salvar r1 e distribuir' }));
  expect(await screen.findByText('Revisão r1 salva e disponível às tasks afetadas. Histórico anterior preservado.')).toBeInTheDocument();
  const ultima = gravar.mock.calls.at(-1)!;
  expect(ultima[2]).toBe(true);
  expect(ultima[1].versaoEsperada).toBe(0);
  expect(ultima[1].documento.contrato).toBe(2);
  const [enviada] = ultima[1].documento.matriz!.celulas;
  expect(enviada).not.toHaveProperty('criterio');
  expect(enviada.obrigacoes).toEqual([{ id: `${enviada.id}.1`, texto: 'A página reflete o editor', origem: 'mapa r1 · rel-1', criterio: 'Captura da página', evidenciaEsperada: 'Recarregar a página' }]);
  expect(enviada.responsaveis).toEqual([{ id: 'item-1', item: null }]);
});

// (projeto visual · item 9) A aba Impactos da task do Board: abre no desenho do recorte quando a task tem células atribuídas.
async function abrirImpactosDaTask(vinculo: { responsavel: string; item: number | null }) {
  const c = cenarioDoDesenho('demo', '2026-11-10T10:00:00Z'), matriz = c.matriz(1);
  const cabecalho = { aplicacao: 'devkit', id: 'chat-recursos', projeto: 'matrix', versao: 1 };
  const doVinculo: RevisaoMatrix = { versao: 1, autor: 'demo', em: '2026-11-10T10:00:00Z',
    documento: { contrato: 2, ...cabecalho, tipo: 'vinculo', vinculo: { maquina: 'notebook', sessao: 'task-77', ...vinculo } } };
  vi.spyOn(api, 'matrizes').mockResolvedValue([{ ...cabecalho, tipo: 'mapa', id: 'devkit' }, { ...cabecalho, tipo: 'matriz' }, { ...cabecalho, tipo: 'vinculo' }]);
  vi.spyOn(api, 'historicoMatrix').mockImplementation(async (_t, alvo) => alvo.tipo === 'vinculo' ? [doVinculo] : alvo.tipo === 'mapa' ? [revisaoDeTeste(c.mapa)] : [revisaoDeTeste(matriz)]);
  vi.spyOn(api, 'historicoDoDesenho').mockResolvedValue([{ versao: 1, autor: '1', em: '2026-11-10T10:00:00Z', desenho: c.desenho }]);
  sessionStorage.setItem(CHAVE_DA_SESSAO, JSON.stringify(tokenDoDev()));
  render(<MemoryRouter><SessaoProvider><ImpactosDaTask maquina="notebook" sessao="task-77" projeto="matrix" item={1} solicitar={() => {}} /></SessaoProvider></MemoryRouter>);
  await userEvent.click(screen.getByRole('button', { name: 'Impactos' }));
  return within(await screen.findByRole('dialog', { name: 'Impactos da task · Item 1' }));
}

it('a aba Impactos da task abre no desenho do recorte quando a task tem células atribuídas', async () => {
  const d = await abrirImpactosDaTask({ responsavel: 'item-1', item: 1 });
  const desenho = within(await d.findByRole('region', { name: 'Desenho do recorte' }));
  expect(desenho.getByText('Recorte do item 1 · 9 células suas · desenho só leitura')).toBeInTheDocument();
  expect(within(d.getByRole('navigation', { name: 'Visões de Impactos' })).getByRole('button', { name: 'Desenho' })).toHaveAttribute('aria-pressed', 'true');
  expect(desenho.getByText('Só leitura — sem paleta nem edição · o desenho se edita em Impactos do projeto')).toBeInTheDocument();
  expect(d.queryByRole('table')).not.toBeInTheDocument();
  expect(d.queryByRole('button', { name: 'Salvar mapa e matriz' })).not.toBeInTheDocument();
});

it('com o recorte vinculado sem células atribuídas, a aba abre na grade, que explica o recorte vazio', async () => {
  const d = await abrirImpactosDaTask({ responsavel: 'item-9', item: 1 });
  expect(await d.findByRole('heading', { name: 'Nenhuma obrigação atribuída a esta task' })).toBeInTheDocument();
  expect(d.queryByRole('region', { name: 'Desenho do recorte' })).not.toBeInTheDocument();
  expect(within(d.getByRole('navigation', { name: 'Visões de Impactos' })).getByRole('button', { name: 'Grade' })).toHaveAttribute('aria-pressed', 'true');
});
