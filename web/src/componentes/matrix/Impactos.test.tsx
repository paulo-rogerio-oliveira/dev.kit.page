import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { api, ErroDaApi } from '../../api/cliente';
import { renderizar } from '../../testes/renderizar';
import { tokenDoDev } from '../../testes/servidor';
import type { Projeto } from '../../api/projetos';
import { documentoDeTesteV2, revisaoDeTeste } from './fixtures';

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

it('documento do contrato 2 abre pela aba Impactos com as obrigações em linhas e pendentes por obrigação', async () => {
  vi.spyOn(api, 'matrizes').mockResolvedValue([{ aplicacao: 'demo', tipo: 'matriz', id: 'matrix', projeto: 'matrix', versao: 1 }]);
  vi.spyOn(api, 'historicoMatrix').mockImplementation(async (_t, alvo) => alvo.tipo === 'matriz' ? [revisaoDeTeste(documentoDeTesteV2())] : []);
  const gravar = vi.spyOn(api, 'editarMatrix');
  renderizar('/projetos?slug=matrix&visao=impactos', tokenDoDev());
  expect(await screen.findByRole('heading', { name: 'Matriz deste projeto' })).toBeInTheDocument();
  const celula = screen.getAllByRole('button', { name: 'Editor × Page · imp-page' })[0];
  expect(celula).toHaveTextContent('Falta 3 de 3');
  expect(celula).toHaveTextContent('Mostrar resultado por célula');
  expect(screen.getByLabelText('Pendentes 4')).toBeInTheDocument();
  expect(screen.getByText(/Conferido/)).toBeInTheDocument();
  expect(gravar).not.toHaveBeenCalled();
});
