import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../../api/cliente';
import type { PedidoDoPacote, Projeto, ResumoDoProjeto } from '../../api/projetos';
import type { EstadoDoArtefato } from '../../api/remoto';
import type { CriacaoDoBoard } from '../CriacaoRemota';
import { CardDoProjetoNoBoard, type ProjetoDoRetrato } from './CardDoProjetoNoBoard';

/**
 * (artefato-test, item 2) O card do projeto no Board confia no podeGerarArtefato do retrato — a regra única de pedido em curso do
 * host (AndamentoDoArtefato) — e não decide "em curso" pelo estado publicado. O pedido do projeto: "Depois que eu gero um artefato
 * não consigo gerar mais. A ideia era exibir só o último mas poderia gerar mais de um."
 */
vi.mock('../../sessao', () => ({ useSessao: () => ({ sessao: { token: 'token-demo' } }) }));

const sha = 'c'.repeat(40);
const anterior = 'a'.repeat(32), novo = 'b'.repeat(32);
const motivoDoParado = 'Sem execução ativa: o comando do executor não está na fila. Pacote na fila do executor.';
const noRetrato = (id: number, estado: string, pedidoId = anterior, detalhe = ''): EstadoDoArtefato => ({ id, tipo: 'pacote',
  repositorio: 'github.com/acme/app', sha, estado, etapa: 'fila', detalhe, idRemoto: 0, criadoEm: new Date().toISOString(), pedidoId });
const projeto = (artefatos: EstadoDoArtefato[], podeGerarArtefato?: boolean): ProjetoDoRetrato => ({ slug: 'demo', nome: 'Demo',
  situacao: 'aprovado', ondaAtual: 1, itens: [{ numero: 1, titulo: 'Item', situacao: 'rodando', onda: 1 }],
  repositorios: ['github.com/acme/app'], branch: 'feature/demo', artefatos, podeGerarArtefato });
// A lista de pedidos da API com o pedido que o host deixou parado: a projeção de falhou é só do retrato, e a API segue com "gerando".
const paradoNaApi: PedidoDoPacote = { id: anterior, projetoId: 1, criadoEm: new Date().toISOString(), estado: 'em-andamento',
  resultados: [{ id: 2, projetoId: 1, tipo: 'pacote', repositorio: 'https://github.com/acme/app', sha, situacao: 'gerando', link: '',
    validoAte: null, hash: '', tamanho: 0, ambiente: '', detalhe: 'Pacote na fila do executor.', criadoEm: new Date().toISOString(),
    idRemoto: 0, estado: 'gerando', ciclo: { estado: 'gerando', etapa: 'fila', branch: 'feature/demo', pedidoId: anterior } }] };

function montar(p: ProjetoDoRetrato, { aceitos = [], pedidos = [] }: { aceitos?: CriacaoDoBoard['pedidosDoPacote']; pedidos?: PedidoDoPacote[] } = {}) {
  vi.spyOn(api, 'resumosDosProjetos').mockResolvedValue([{ id: 1, slug: 'demo' } as ResumoDoProjeto]);
  vi.spyOn(api, 'projeto').mockResolvedValue({ id: 1, slug: 'demo', nome: 'Demo', papel: 'editor', versao: 3, branch: 'feature/demo',
    repositorios: ['https://github.com/acme/app'], skillsDoPacote: [] } as unknown as Projeto);
  vi.spyOn(api, 'artefatosDoProjeto').mockResolvedValue([]);
  vi.spyOn(api, 'pedidosDoPacote').mockResolvedValue(pedidos);
  const gerar = vi.fn().mockResolvedValue(true);
  const criacao = { gerarArtefato: gerar, conferirPacote: vi.fn().mockResolvedValue('conferencia'), operarPreview: vi.fn(),
    desabilitado: false, motivo: '', falha: '', origensDoPacote: [], pedidosDoPacote: aceitos, desfecho: null } as unknown as CriacaoDoBoard;
  const card = (q: ProjetoDoRetrato) => <MemoryRouter><CardDoProjetoNoBoard projeto={q} situacao="em execução" origem="/board" foto={null}
    agora={Date.now()} criacao={criacao} desabilitado={false} consultarArtefatos={() => undefined} acompanhar={() => undefined} /></MemoryRouter>;
  return { ...render(card(p)), gerar, card };
}

/** O Gerar pacote no menu ··· do card, aberto. */
async function gerarNoMenu() {
  await userEvent.click(screen.getByRole('button', { name: 'Mais ações de Demo' }));
  return within(screen.getByRole('menu', { name: 'Mais ações de Demo' })).getByRole('menuitem', { name: 'Gerar pacote' });
}

afterEach(() => vi.restoreAllMocks());

it.each(['publicado', 'local-pronto', 'falhou', 'nao-aplicavel'])('com o podeGerarArtefato verdadeiro e o último artefato %s, o Gerar pacote do ··· pede o pedido novo e abre o painel', async estado => {
  const tela = montar(projeto([noRetrato(2, estado)], true));
  const gerar = await gerarNoMenu();
  expect(gerar).toBeEnabled();
  expect(gerar).toHaveAttribute('title', 'Gera o projeto inteiro no host, sem confirmação.');
  await userEvent.click(gerar);
  expect(tela.gerar).toHaveBeenCalledExactlyOnceWith('demo');
  expect(await screen.findByRole('region', { name: 'Artefatos de Demo' })).toBeInTheDocument();
});

it('com o podeGerarArtefato falso e o pedido em curso, o Gerar pacote fica indisponível, com o motivo do andamento, e nenhum pedido sai', async () => {
  const tela = montar(projeto([noRetrato(2, 'gerando')], false));
  const gerar = await gerarNoMenu();
  expect(gerar).toBeDisabled();
  expect(gerar).toHaveAttribute('title', 'Um pedido de pacote deste projeto está em andamento.');
  await userEvent.click(gerar);
  expect(tela.gerar).not.toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Artefatos de Demo' })).not.toBeInTheDocument();
});

it('o estado ativo publicado não desliga o Gerar pacote quando o host diz podeGerarArtefato verdadeiro', async () => {
  // O site não tem regra própria por estado: pela regra antiga (pacoteEmCurso), este card ficava desligado.
  const tela = montar(projeto([noRetrato(2, 'gerando')], true));
  const gerar = await gerarNoMenu();
  expect(gerar).toBeEnabled();
  await userEvent.click(gerar);
  expect(tela.gerar).toHaveBeenCalledExactlyOnceWith('demo');
  expect(await screen.findByRole('region', { name: 'Artefatos de Demo' })).toBeInTheDocument();
});

it('o pedido parado publicado como falhou: o Gerar pacote fica disponível e o painel mostra Falhou com o motivo', async () => {
  const tela = montar(projeto([noRetrato(2, 'falhou', anterior, motivoDoParado)], true), { pedidos: [paradoNaApi] });
  expect(await gerarNoMenu()).toBeEnabled();
  await userEvent.click(screen.getByRole('menuitem', { name: 'Ver pacote do projeto' }));
  const linha = (await screen.findByText(motivoDoParado)).closest('.pacote-resultado') as HTMLElement;
  expect(within(linha).getByText('Falhou')).toHaveClass('pacote-selo-erro');
  expect(screen.getByText(motivoDoParado)).toHaveClass('pacote-motivo-erro');
  expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeEnabled();
  await userEvent.click(await gerarNoMenu());
  expect(tela.gerar).toHaveBeenCalledExactlyOnceWith('demo');
});

it('sem pedido em curso e sem o podeGerarArtefato, o motivo é o da máquina, e não o do andamento', async () => {
  const tela = montar(projeto([noRetrato(2, 'publicado')], false));
  const gerar = await gerarNoMenu();
  expect(gerar).toBeDisabled();
  expect(gerar).toHaveAttribute('title', 'Esta máquina não anunciou a geração de pacote para este projeto.');
  await userEvent.click(gerar);
  expect(tela.gerar).not.toHaveBeenCalled();
});

it('o pedido que o host acabou de aceitar espera o retrato descrevê-lo; descrito, vale o podeGerarArtefato, e o pedido seguinte entra', async () => {
  const tela = montar(projeto([noRetrato(2, 'publicado')], true), { aceitos: [{ id: novo, projeto: 'demo', em: new Date().toISOString() }] });
  let gerar = await gerarNoMenu();
  expect(gerar).toBeDisabled();
  expect(gerar).toHaveAttribute('title', 'Um pedido de pacote deste projeto está em andamento.');
  await userEvent.keyboard('{Escape}');
  // O retrato descreve o pedido novo em curso: o host diz podeGerarArtefato falso.
  tela.rerender(tela.card(projeto([noRetrato(9, 'enfileirado', novo), noRetrato(2, 'publicado')], false)));
  gerar = await gerarNoMenu();
  expect(gerar).toBeDisabled();
  expect(gerar).toHaveAttribute('title', 'Um pedido de pacote deste projeto está em andamento.');
  await userEvent.keyboard('{Escape}');
  // Terminado, o host libera: mais um pedido entra.
  tela.rerender(tela.card(projeto([noRetrato(9, 'publicado', novo), noRetrato(2, 'publicado')], true)));
  gerar = await gerarNoMenu();
  expect(gerar).toBeEnabled();
  await userEvent.click(gerar);
  expect(tela.gerar).toHaveBeenCalledExactlyOnceWith('demo');
  expect(await screen.findByRole('region', { name: 'Artefatos de Demo' })).toBeInTheDocument();
});
