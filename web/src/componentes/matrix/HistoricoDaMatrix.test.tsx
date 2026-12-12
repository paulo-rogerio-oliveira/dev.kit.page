import { render, screen, within } from '@testing-library/react';
import { HistoricoDaMatrix } from './MapaDaMatrix';
import { documentoDeTeste, documentoDeTesteV2, revisaoDeTeste, revisaoDoRegistro } from './fixtures';

it('preserva a task afetada pela remoção de uma célula e pela desativação de sua layer', () => {
  const antes = documentoDeTeste(), depois = structuredClone(antes);
  depois.matriz!.layers = depois.matriz!.layers.filter(l => l.id !== 'page');
  depois.matriz!.celulas = depois.matriz!.celulas.filter(c => c.id !== 'imp-page');
  render(<HistoricoDaMatrix historico={[revisaoDeTeste(antes), revisaoDeTeste(depois, 2)]} />);
  const atual = within(screen.getAllByRole('article')[0]);
  expect(atual.getByText('1 célula alterada · Item 4')).toBeInTheDocument();
  expect(atual.queryByText(/nenhuma task afetada/)).not.toBeInTheDocument();
  expect(atual.getByText('mapa r1')).toBeInTheDocument();
});

it('mostra responsáveis anteriores e novos, sem duplicar a task em reatribuições', () => {
  const antes = documentoDeTeste(), depois = structuredClone(antes);
  depois.matriz!.celulas[0].responsaveis = [{ id: 'item-3', item: 3 }, { id: 'revisor', item: null }];
  depois.matriz!.celulas[1].responsaveis = [{ id: 'item-3', item: 3 }];
  render(<HistoricoDaMatrix historico={[revisaoDeTeste(antes), revisaoDeTeste(depois, 2)]} />);
  const atual = within(screen.getAllByRole('article')[0]);
  expect(atual.getByText('2 células alteradas · Item 4, Item 2, Item 3, revisor')).toBeInTheDocument();
  expect(atual.queryByText(/nenhuma task afetada/)).not.toBeInTheDocument();
});

it('não atribui impacto a revisões sem alteração e conserva a criação inicial', () => {
  const d = documentoDeTeste();
  render(<HistoricoDaMatrix historico={[revisaoDeTeste(d), revisaoDeTeste(structuredClone(d), 2)]} />);
  const artigos = screen.getAllByRole('article');
  expect(within(artigos[0]).getByText('0 células alteradas · nenhuma task afetada')).toBeInTheDocument();
  expect(within(artigos[1]).getByText('2 células alteradas · Item 4, Item 2')).toBeInTheDocument();
});

it('o aceite aparece no histórico da revisão como decisão do desenvolvedor, com a obrigação a que se liga', () => {
  render(<HistoricoDaMatrix historico={[revisaoDeTeste(documentoDeTesteV2())]} registros={[revisaoDoRegistro({ tipo: 'aceite', resultado: 'aceito', obrigacao: 'imp-page.2',
    justificativa: 'Conferido', motivo: 'Conferido', autor: 'demonstracao', em: '2026-12-07T12:00:00Z', evento: undefined })]} />);
  const atual = within(screen.getAllByRole('article')[0]);
  expect(atual.getByText(/Aceite do desenvolvedor: Conferido · demonstracao · recorte r1 · imp-page \(imp-page\.2\)/)).toBeInTheDocument();
  expect(atual.queryByText(/Evidência registrada/)).not.toBeInTheDocument();
});
