import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { api, ErroDaApi } from '../../api/cliente';
import type { RegistroMatrix, RevisaoMatrix } from '../../api/matrix';
import { ObrigacoesDaCelula, RegistrosDaCelula } from './AvaliacaoDaMatrix';
import { documentoDeTeste, documentoDeTesteV2, registroDeTeste, revisaoDeTeste } from './fixtures';
import { estadoDaCelula, motivoDaObsolescencia, registroVigente } from './modelo';

const resultado = (parcial: Partial<RegistroMatrix> = {}): RegistroMatrix => ({
  celula: 'imp-page', revisaoDaDefinicao: 1, responsavel: 'item-4', tipo: 'avaliacao', resultado: 'atendido',
  justificativa: 'Pedido e cenário conferidos', evidencias: ['log do cenário'], shas: { repo: 'a'.repeat(40) },
  evento: 'gatilho:123', sessaoAvaliada: 'task-demo', avaliador: 7, revisaoEfetiva: 1, revisaoDoContexto: 1,
  revisaoDaEntrega: 'manifesto imutável', ...parcial,
});
const registro = (r = resultado(), versao = 1): RevisaoMatrix => revisaoDeTeste(registroDeTeste(r), versao);
const aceite = (obrigacao: string): Partial<RegistroMatrix> => ({ tipo: 'aceite', resultado: 'aceito', obrigacao, justificativa: 'Conferido', motivo: 'Conferido', autor: 'demonstracao', em: '2026-12-07T14:22:03Z', evento: undefined });

it('mostra evento, avaliador, recorte e SHAs nas áreas existentes e mantém registros antigos como histórico', () => {
  const d = documentoDeTeste();
  render(<RegistrosDaCelula tipo="avaliacao" celula={d.matriz!.celulas[0]} registros={[registro(), registro(resultado({ evento: undefined }), 2)]}
    historico={[revisaoDeTeste(d)]} />);
  expect(screen.getByText('Atendido · Vigente')).toBeInTheDocument();
  expect(screen.getByText(/Evento gatilho:123 · avaliador 7 · task task-demo · revisão efetiva 1/)).toBeInTheDocument();
  expect(screen.getByText(/Histórico · Avaliação anterior sem vínculo verificável/)).toBeInTheDocument();
  expect(screen.getAllByText('a'.repeat(40))).toHaveLength(2);
});

it('verificação final mantém a obrigação comprovada e aparece sem inventar avaliador', () => {
  const documento = documentoDeTeste(), c = documento.matriz!.celulas[0];
  const final = registro(resultado({ tipo: 'verificacao-final', evento: 'finalizacao:1:composicao', avaliador: 0 }));
  expect(estadoDaCelula(c, [final], [revisaoDeTeste(documento)])).toBe('Comprovado');
  render(<RegistrosDaCelula tipo="avaliacao" celula={c} registros={[final]} historico={[revisaoDeTeste(documento)]} />);
  expect(screen.getByText('Resultados por obrigação')).toBeInTheDocument();
  expect(screen.getByText(/verificação da finalização/)).toBeInTheDocument();
  expect(screen.queryByText(/avaliador 0/)).not.toBeInTheDocument();
});

it('com várias obrigações, os registros do implementador e do avaliador se agrupam por obrigação', () => {
  const d = documentoDeTesteV2(), c = d.matriz!.celulas[0];
  const registros = [registro(resultado({ obrigacao: 'imp-page.2' })), registro(resultado({ tipo: 'implementacao', resultado: 'parcial', evento: undefined, obrigacao: 'imp-page.3' }), 2),
    registro({ ...resultado({ obrigacao: 'imp-page.2' }), resultado: 'parcial', justificativa: 'Cobre o caminho principal' }, 3), registro({ ...resultado(aceite('imp-page.2')), justificativa: 'Conferido' }, 4)];
  const r = render(<RegistrosDaCelula tipo="avaliacao" celula={c} registros={registros} historico={[revisaoDeTeste(d)]} login="demonstracao" />);
  expect(r.container.querySelectorAll('h4')).toHaveLength(1);
  expect(screen.getByRole('heading', { name: '2. Mostrar resultado por célula' })).toBeInTheDocument();
  expect(screen.getByText('Aceito · Vigente')).toBeInTheDocument();
  expect(screen.getByText(new RegExp(`Aceite de você · ${new Date('2026-12-07T14:22:03Z').toLocaleString('pt-BR')}`))).toBeInTheDocument();
  const implementador = render(<RegistrosDaCelula tipo="implementacao" celula={c} registros={registros} historico={[revisaoDeTeste(d)]} />);
  expect(within(implementador.container).getByRole('heading', { name: 'Evidências do implementador' })).toBeInTheDocument();
  expect(within(implementador.container).getByRole('heading', { name: '3. Conferir o resultado com usuário real' })).toBeInTheDocument();
});

it('revisão global alheia e evidência de implementação não substituem nem invalidam avaliação da célula', () => {
  const antes = documentoDeTeste(), depois = structuredClone(antes);
  depois.matriz!.celulas[1].criterio = 'Outra task revisada';
  const historico = [revisaoDeTeste(antes), revisaoDeTeste(depois, 2)];
  const implementacao = registro(resultado({ tipo: 'implementacao', evento: undefined, resultado: 'parcial' }), 2);
  expect(registroVigente(resultado(), historico)).toBe(true);
  expect(estadoDaCelula(antes.matriz!.celulas[0], [registro(), implementacao], historico)).toBe('Comprovado');
  expect(estadoDaCelula(antes.matriz!.celulas[0], [implementacao], historico)).toBe('A avaliar');
});

it('reintroduzir atribuição anterior conserva o motivo da invalidação e não ressuscita o resultado', () => {
  const antes = documentoDeTeste(), depois = structuredClone(antes);
  depois.matriz!.celulas[0].responsaveis = [{ id: 'item-3', item: 3 }];
  const historico = [revisaoDeTeste(antes), revisaoDeTeste(depois, 2), revisaoDeTeste(antes, 3)];
  expect(registroVigente(resultado(), historico)).toBe(false);
  expect(motivoDaObsolescencia(resultado(), historico)).toContain('revisão 2');
  expect(estadoDaCelula(antes.matriz!.celulas[0], [registro()], historico)).toBe('A avaliar · revisão alterada');
});

it('obrigação compartilhada exige resultado de todos os donos e considera a última avaliação', () => {
  const documento = documentoDeTeste(), c = documento.matriz!.celulas[0];
  c.responsaveis.push({ id: 'item-3', item: 3 });
  const historico = [revisaoDeTeste(documento)];
  expect(estadoDaCelula(c, [registro()], historico)).toBe('A avaliar');
  const segundo = registro(resultado({ responsavel: 'item-3' }), 2);
  expect(estadoDaCelula(c, [registro(), segundo], historico)).toBe('Comprovado');
  expect(estadoDaCelula(c, [registro(), segundo, registro(resultado({ resultado: 'parcial' }), 3)], historico)).toBe('Parcial');
});

it.each(['atendido', 'parcial', 'nao-atendido'] as const)('transferência conserva o resultado %s do antigo dono sem bloquear a comprovação dos donos atuais', resultadoAntigo => {
  const antes = documentoDeTeste(), depois = structuredClone(antes), c = depois.matriz!.celulas[0];
  c.responsaveis = [{ id: 'item-3', item: 3 }];
  const historico = [revisaoDeTeste(antes), revisaoDeTeste(depois, 2)];
  const antigo = registro(resultado({ resultado: resultadoAntigo }));
  const novo = registro(resultado({ responsavel: 'item-3', revisaoDaDefinicao: 2, revisaoEfetiva: 2, evento: 'gatilho:124' }), 2);
  const registros = [antigo, novo];
  expect(estadoDaCelula(c, [antigo], historico)).toBe('A avaliar');
  expect(registroVigente(antigo.documento.registro!, historico)).toBe(false);
  expect(registroVigente(novo.documento.registro!, historico)).toBe(true);
  expect(estadoDaCelula(c, registros, historico)).toBe('Comprovado');
  render(<RegistrosDaCelula tipo="avaliacao" celula={c} registros={registros} historico={historico} />);
  expect(screen.getByText(/Histórico · Obrigação imp-page\.1 ou atribuição da célula alterada na revisão 2\./)).toBeInTheDocument();
  expect(screen.getByText('Atendido · Vigente')).toBeInTheDocument();
  c.responsaveis.push({ id: 'item-5', item: 5 });
  expect(estadoDaCelula(c, registros, historico)).toBe('A avaliar');
  expect(estadoDaCelula(c, [...registros, registro({ ...novo.documento.registro!, responsavel: 'item-5' }, 3)], historico)).toBe('Comprovado');
  expect(registros).toHaveLength(2);
});

function montarCartoes({ registros, podeAceitar = true, login = 'demonstracao', aoAceitar = vi.fn() }: { registros?: RevisaoMatrix[]; podeAceitar?: boolean; login?: string; aoAceitar?: ReturnType<typeof vi.fn> } = {}) {
  const d = documentoDeTesteV2(), c = d.matriz!.celulas[0];
  const lista = registros ?? [registro(), registro(resultado({ obrigacao: 'imp-page.2', resultado: 'parcial' }), 2), registro(resultado(aceite('imp-page.2')), 3),
    registro(resultado({ obrigacao: 'imp-page.3', resultado: 'parcial', justificativa: 'O perfil demo cobre o caminho principal' }), 4)];
  render(<MemoryRouter><ObrigacoesDaCelula celula={c} registros={lista} historico={[revisaoDeTeste(d)]} autores={{ demonstracao: 'Desenvolvedor demo' }} login={login}
    podeAceitar={podeAceitar} token="token-ficticio" alvo={{ aplicacao: 'demo', id: 'matrix' }} aoAceitar={aoAceitar} /></MemoryRouter>);
  return { c, lista, aoAceitar };
}
const quando = new Date('2026-11-10T10:00:00Z').toLocaleString('pt-BR');
const dataDoAceite = new Date('2026-12-07T14:22:03Z').toLocaleString('pt-BR');
afterEach(() => vi.restoreAllMocks());

it('as obrigações em cartões: conferido, aceito por você e a aceitar, com quem, quando e o que abrir', async () => {
  montarCartoes();
  expect(screen.getByRole('heading', { name: 'Obrigações desta célula · falta 1 de 3' })).toBeInTheDocument();
  const [conferido, aceito, aAceitar] = screen.getAllByRole('article', { name: /Obrigação imp-page\.\d/ });
  expect(conferido.querySelector('strong')).toHaveTextContent('✓ Conferido · Editar no celular');
  expect(within(conferido).getByText(`Desenvolvedor demo · ${quando} · revisão 1`)).toBeInTheDocument();
  expect(within(conferido).getByRole('button', { name: 'Ver evidências' })).toHaveAttribute('aria-expanded', 'false');
  expect(aceito.querySelector('strong')).toHaveTextContent('✓ Aceito por você · Mostrar resultado por célula');
  expect(within(aceito).getByText(`Você · ${dataDoAceite} · “Conferido”`)).toBeInTheDocument();
  expect(aAceitar.querySelector('strong')).toHaveTextContent('● Aceitar ou avaliar de novo');
  expect(within(aAceitar).getByText('Conferir o resultado com usuário real')).toBeInTheDocument();
  expect(within(aAceitar).getByText(`Parcial · Desenvolvedor demo · ${quando}`)).toBeInTheDocument();
  expect(within(aAceitar).queryByRole('button', { name: /Ver resultado/ })).toBeInTheDocument();
  // A divulgação abre o registro da obrigação, com o vínculo ao evento e os SHAs.
  await userEvent.click(within(conferido).getByRole('button', { name: 'Ver evidências' }));
  expect(await within(conferido).findByText('Atendido · Vigente')).toBeInTheDocument();
  expect(within(conferido).getByText(/Evento gatilho:123 · avaliador 7/)).toBeInTheDocument();
  await userEvent.click(within(aceito).getByRole('button', { name: 'Ver aceite' }));
  expect(within(aceito).getByText('Aceito · Vigente')).toBeInTheDocument();
  await userEvent.click(within(aAceitar).getByRole('button', { name: 'Ver resultado' }));
  expect(within(aAceitar).getByText('Parcial · Vigente')).toBeInTheDocument();
});

it('o que vem em antesDaNota fica depois dos cartões e antes da nota, como a navegação na proposta', () => {
  render(<ObrigacoesDaCelula celula={documentoDeTesteV2().matriz!.celulas[0]} registros={[]} historico={[]} podeAceitar={false} token="" alvo={{ aplicacao: 'demo', id: 'matrix' }}
    aoAceitar={() => {}} antesDaNota={<nav aria-label="Células da task">1 de 2 células</nav>} />);
  const nota = screen.getByText('Editar a definição não reescreve a comprovação nem o resultado do avaliador.');
  const navegacao = screen.getByRole('navigation', { name: 'Células da task' });
  expect(nota.compareDocumentPosition(navegacao) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  expect(nota.compareDocumentPosition(screen.getAllByRole('article', { name: /Obrigação imp-page\.\d/ })[2]) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
});

it('o aceite pede motivo, vai em nome do login do token e recarrega os registros; motivo vazio nem chama a API', async () => {
  const aceitar = vi.spyOn(api, 'aceitarObrigacao'), historicoMatrix = vi.spyOn(api, 'historicoMatrix');
  const { lista, aoAceitar } = montarCartoes();
  const aAceitar = within(screen.getByRole('article', { name: 'Obrigação imp-page.3' }));
  expect(aAceitar.getByRole('form', { name: 'Aceite da obrigação imp-page.3' })).toBeInTheDocument();
  await userEvent.click(aAceitar.getByRole('button', { name: 'Confirmar aceite' }));
  expect(await aAceitar.findByRole('alert')).toHaveTextContent('Informe o motivo do aceite');
  expect(aceitar).not.toHaveBeenCalled();
  await userEvent.type(aAceitar.getByLabelText('Motivo do aceite *'), 'O perfil demo cobre o caminho principal');
  aceitar.mockResolvedValue({ aplicado: true, revisao: registro({ ...resultado(aceite('imp-page.3')), justificativa: 'O perfil demo cobre o caminho principal' }, 5), mudancas: { celulas: [], responsaveis: [] } });
  historicoMatrix.mockResolvedValue([...lista, registro({ ...resultado(aceite('imp-page.3')), justificativa: 'O perfil demo cobre o caminho principal' }, 5)]);
  await userEvent.click(aAceitar.getByRole('button', { name: 'Confirmar aceite' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Aceite da obrigação imp-page.3 registrado em seu nome');
  expect(aceitar).toHaveBeenCalledWith('token-ficticio', { aplicacao: 'demo', id: 'matrix' }, 'imp-page.3', 'O perfil demo cobre o caminho principal', true);
  expect(historicoMatrix).toHaveBeenCalledWith('token-ficticio', { aplicacao: 'demo', tipo: 'registro', id: 'matrix' });
  expect(aoAceitar).toHaveBeenCalledWith([...lista, registro({ ...resultado(aceite('imp-page.3')), justificativa: 'O perfil demo cobre o caminho principal' }, 5)]);
});

it('a recusa do servidor aparece no cartão e nada muda nos registros', async () => {
  vi.spyOn(api, 'aceitarObrigacao').mockRejectedValue(new ErroDaApi(400, 'A obrigação imp-page.3 não tem resultado parcial ou não atendido para aceitar; avalie antes.'));
  const { lista, aoAceitar } = montarCartoes();
  const aAceitar = within(screen.getByRole('article', { name: 'Obrigação imp-page.3' }));
  await userEvent.type(aAceitar.getByLabelText('Motivo do aceite *'), 'm');
  await userEvent.click(aAceitar.getByRole('button', { name: 'Confirmar aceite' }));
  expect(await aAceitar.findByRole('alert')).toHaveTextContent('não tem resultado parcial ou não atendido para aceitar');
  expect(aoAceitar).not.toHaveBeenCalled();
  expect(lista).toHaveLength(4);
});

it('quem só consulta não vê o aceite, e o aceite de outro usuário não é "por você"', () => {
  montarCartoes({ podeAceitar: false });
  expect(screen.queryByLabelText('Motivo do aceite *')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Aceitar esta obrigação' })).not.toBeInTheDocument();
  cleanup();
  montarCartoes({ login: 'outra-pessoa' });
  expect(screen.getByRole('article', { name: 'Obrigação imp-page.2' }).querySelector('strong')).toHaveTextContent('✓ Aceito · Mostrar resultado por célula');
  expect(screen.getByText(`Desenvolvedor demo · ${dataDoAceite} · “Conferido”`)).toBeInTheDocument();
});

it('com duas obrigações a aceitar, só a primeira abre o formulário e a segunda abre pelo link', async () => {
  const d = documentoDeTesteV2(), c = d.matriz!.celulas[0];
  const lista = [registro(resultado({ obrigacao: 'imp-page.2', resultado: 'parcial' })), registro(resultado({ obrigacao: 'imp-page.3', resultado: 'nao-atendido' }), 2)];
  render(<MemoryRouter><ObrigacoesDaCelula celula={c} registros={lista} historico={[revisaoDeTeste(d)]} podeAceitar token="t" alvo={{ aplicacao: 'demo', id: 'matrix' }} aoAceitar={vi.fn()} /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Obrigações desta célula · falta 3 de 3' })).toBeInTheDocument();
  expect(within(screen.getByRole('article', { name: 'Obrigação imp-page.2' })).getByRole('form', { name: 'Aceite da obrigação imp-page.2' })).toBeInTheDocument();
  const terceira = within(screen.getByRole('article', { name: 'Obrigação imp-page.3' }));
  expect(terceira.getByText(new RegExp(`Não atendido · demonstracao · ${quando}`))).toBeInTheDocument();
  expect(terceira.queryByRole('button', { name: 'Aceitar esta obrigação' })).not.toBeInTheDocument();
  await userEvent.click(terceira.getByRole('button', { name: 'Ver resultado' }));
  await userEvent.click(terceira.getByRole('button', { name: 'Aceitar esta obrigação' }));
  expect(terceira.getByRole('form', { name: 'Aceite da obrigação imp-page.3' })).toBeInTheDocument();
  await userEvent.click(terceira.getByRole('button', { name: 'Cancelar' }));
  expect(terceira.queryByRole('form')).not.toBeInTheDocument();
  expect(terceira.getByRole('button', { name: 'Aceitar esta obrigação' })).toBeInTheDocument();
});
