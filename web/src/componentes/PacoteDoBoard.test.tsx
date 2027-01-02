import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, ErroDaApi } from '../api/cliente';
import type { Projeto, ResumoDoProjeto, PedidoDoPacote, OrigensDoPacote } from '../api/projetos';
import type { EstadoDoArtefato } from '../api/remoto';
import { useState, type ComponentProps } from 'react';
import { PacoteDoBoard } from './PacoteDoBoard';
import { useCriacaoRemota, type CriacaoDoBoard } from './CriacaoRemota';
import type { ConversaDaMaquina } from './useConversaRemota';

/**
 * (repo-e-matriz · item 9) Quem abre o painel é o "Ver pacote do projeto" do menu ··· do card (CardDoProjetoNoBoard, coberto no
 * Board.test): aqui o botão do invólucro faz esse papel, e o painel aberto traz o próprio Recolher pacote.
 */
function PacoteAbrivel(props: Omit<ComponentProps<typeof PacoteDoBoard>, 'aberto' | 'recolher'>) {
  const [aberto, setAberto] = useState(false);
  return <>{!aberto && <button onClick={() => setAberto(true)}>Ver pacote do projeto</button>}
    <PacoteDoBoard {...props} aberto={aberto} recolher={() => setAberto(false)} /></>;
}

vi.mock('../sessao', () => ({ useSessao: () => ({ sessao: { token: 'token-demo' } }) }));
const projeto: Projeto = { id: 1, slug: 'demo', nome: 'Demo', nivel: 'usuario', time: '', repositorios: ['repo'], branch: 'feature/demo',
  semanaConvertida: false, definicao: '', anexos: [], autonomia: true, paralelismo: 1, destinoDaPr: '', situacao: 'aprovado',
  versao: 7, autor: '', atualizadoEm: new Date().toISOString(), itens: [], podeApagar: false, featureId: 0, epicId: 0, iteracao: '', board: '',
  papel: 'editor', skillDoPacote: '', skillsDoPacote: [{ nome: 'pacote-demo', tipo: 'somente-comando' }] };
function montar(p = projeto) {
  const resumos = vi.spyOn(api, 'resumosDosProjetos').mockResolvedValue([{ id: 1, slug: 'demo' } as ResumoDoProjeto]);
  const detalhe = vi.spyOn(api, 'projeto').mockResolvedValue(p);
  const links = vi.spyOn(api, 'artefatosDoProjeto').mockResolvedValue([]);
  const pedido = vi.spyOn(api, 'pedidosDoPacote').mockResolvedValue([]);
  const gerar = vi.fn().mockResolvedValue(true);
  const conferir = vi.fn().mockResolvedValue('conferencia-atual');
  const criacao = { gerarArtefato: gerar, conferirPacote: conferir, desabilitado: false, motivo: '', falha: '', origensDoPacote: [], pedidosDoPacote: [] } as unknown as CriacaoDoBoard;
  const tela = render(<PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
    capacidade desabilitado={false} criacao={criacao} agora={Date.now()} />);
  return { ...tela, resumos, detalhe, links, pedido, gerar, conferir, criacao };
}
afterEach(() => vi.restoreAllMocks());

it('configuração padrão é Debug e a edição envia só o valor com a versão atual', async () => {
  const tela = montar();
  const salvar = vi.spyOn(api, 'editarConfiguracaoDoPacote').mockResolvedValue({ ...projeto, versao: 8, configuracaoDoPacote: 'Release' });
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(tela.detalhe).toHaveBeenCalled());
  expect(screen.getByLabelText('Configuração do pacote')).toHaveValue('Debug');
  await userEvent.selectOptions(screen.getByLabelText('Configuração do pacote'), 'Release');
  expect(salvar).toHaveBeenCalledExactlyOnceWith('token-demo', 1, 7, 'Release');
  await waitFor(() => expect(screen.getByLabelText('Configuração do pacote')).toHaveValue('Release'));
  expect(tela.gerar).not.toHaveBeenCalled();
  salvar.mockResolvedValue({ ...projeto, versao: 9, configuracaoDoPacote: 'Debug' });
  await userEvent.selectOptions(screen.getByLabelText('Configuração do pacote'), 'Debug');
  expect(salvar).toHaveBeenLastCalledWith('token-demo', 1, 8, 'Debug');
});

it.each([401, 403, 409])('configuração recusada com %i conserva a escolha até releitura', async status => {
  const tela = montar({ ...projeto, configuracaoDoPacote: 'Release' });
  const salvar = vi.spyOn(api, 'editarConfiguracaoDoPacote').mockRejectedValue(new ErroDaApi(status, 'Releia a configuração.'));
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(tela.detalhe).toHaveBeenCalled());
  await userEvent.selectOptions(screen.getByLabelText('Configuração do pacote'), 'Debug');
  expect(salvar).toHaveBeenCalledOnce();
  expect(screen.getByRole('status')).toHaveTextContent('Releia a configuração');
  expect(screen.getByLabelText('Configuração do pacote')).toHaveValue('Release');
  expect(screen.getByLabelText('Configuração do pacote')).toBeDisabled();
});

it('a conferência usa o mesmo ID do transporte e descarta respostas sem comando associado', async () => {
  // As respostas da fila sem ID não provam a origem do pacote.
  const texto = JSON.stringify({ tipo: 'origens-artefato', projeto: 'demo', resultados: [] });
  const criar = vi.fn().mockResolvedValue({ ok: true });
  const conversa = { conversa: { comandos: [], respostas: [
    { comandoId: null, texto }, { comandoId: '', texto }, { comandoId: 'conferencia-conhecida', texto },
  ] }, criar } as unknown as ConversaDaMaquina;
  const hook = renderHook(() => useCriacaoRemota({ maquina: undefined, conversa, agora: Date.now() }));
  expect(hook.result.current.origensDoPacote).toEqual([
    { tipo: 'origens-artefato', projeto: 'demo', resultados: [], comandoId: 'conferencia-conhecida' },
  ]);
  let id: string | null = null;
  await act(async () => { id = await hook.result.current.conferirPacote('demo'); });
  expect(id).toBeTruthy();
  expect(criar).toHaveBeenCalledExactlyOnceWith('projeto', { acao: 'artefato', projeto: 'demo', conferir: true }, id);
  criar.mockResolvedValue({ ok: false });
  await act(async () => { id = await hook.result.current.conferirPacote('demo'); });
  expect(id).toBeNull();
});

it('painel fechado não carrega detalhe, pedidos ou links; abrir consulta só o projeto e recolher mantém o Board', async () => {
  const tela = montar();
  expect(tela.resumos).not.toHaveBeenCalled(); expect(tela.detalhe).not.toHaveBeenCalled();
  expect(tela.links).not.toHaveBeenCalled(); expect(tela.pedido).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(tela.links).toHaveBeenCalledWith('token-demo', 1, expect.any(AbortSignal)));
  expect(tela.detalhe).toHaveBeenCalledExactlyOnceWith('token-demo', 1, expect.any(AbortSignal));
  expect(tela.conferir).toHaveBeenCalledExactlyOnceWith('demo');
  expect(tela.gerar).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Recolher pacote' }));
  expect(screen.queryByLabelText('Skill do pacote por repositório')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Ver pacote do projeto' })).toBeInTheDocument();
});

// (projeto visual, item 1) A skill do pacote é de cada repositório: o Board não escolhe nem grava a skill do projeto.
it('o Board não escolhe a skill do pacote: sem seletor nem gravação, com o caminho para o Catálogo', async () => {
  const tela = montar();
  const salvar = vi.spyOn(api, 'editarSkillDoPacote');
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(tela.links).toHaveBeenCalledWith('token-demo', 1, expect.any(AbortSignal)));
  expect(screen.getByLabelText('Skill do pacote por repositório')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Configuração do pacote' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Skill do pacote (opcional)')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Editar as skills no Catálogo' })).toHaveAttribute('href', '/catalogo');
  expect(salvar).not.toHaveBeenCalled(); expect(tela.gerar).not.toHaveBeenCalled();
});

it('a escolha antiga do projeto é mostrada como legado, sem ação de gravar no site', async () => {
  const tela = montar({ ...projeto, skillDoPacote: 'pacote-demo' }); tela.unmount();
  const salvar = vi.spyOn(api, 'editarSkillDoPacote');
  render(<PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
    capacidade desabilitado={false} agora={Date.now()} criacao={tela.criacao} skillNoRetrato="pacote-demo"
    previsaoRemota={[{ repositorio: 'repo', produtor: { nome: 'pacote-demo', tipo: 'skill', origem: 'legado' }, motivo: 'skill pacote-demo (legado): comando direto', aplicavel: true, formato: 'pacote' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(screen.getByRole('note')).toHaveTextContent('Escolha antiga do projeto: pacote-demo (legado), válida em repo até ser retirada no dev.kit.'));
  expect(screen.getByText('pacote-demo · comando direto')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Retirar/ })).not.toBeInTheDocument();
  expect(salvar).not.toHaveBeenCalled(); expect(tela.conferir).not.toHaveBeenCalled();
});

it('o retrato leva o escopo do legado: válida onde o filtro aceita, mesmo com a específica valendo ali', async () => {
  const tela = montar({ ...projeto, skillDoPacote: 'pacote-demo' }); tela.unmount();
  render(<PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
    capacidade desabilitado={false} agora={Date.now()} criacao={tela.criacao} skillNoRetrato="pacote-demo"
    previsaoRemota={[{ repositorio: 'repo', produtor: { nome: 'empacotar-repo', tipo: 'skill', origem: 'especifica' },
      motivo: 'skill empacotar-repo (específica): comando direto', aplicavel: true, formato: 'pacote', legadoAceito: true }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(screen.getByRole('note')).toHaveTextContent('Escolha antiga do projeto: pacote-demo (legado), válida em repo até ser retirada no dev.kit.'));
  expect(screen.getByText('empacotar-repo · comando direto')).toBeInTheDocument();
  expect(screen.getByText('específica')).toHaveClass('pacote-origem-especifica');
});

it('leitor consulta o pacote mas não gera', async () => {
  const tela = montar({ ...projeto, papel: 'leitor' });
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(tela.links).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Configuração do pacote' })).toBeDisabled();
  expect(tela.gerar).not.toHaveBeenCalled(); expect(tela.conferir).not.toHaveBeenCalled();
});

it('resposta de links em andamento não libera a configuração após 409; só reler o projeto libera com a nova versão', async () => {
  const tela = montar({ ...projeto, configuracaoDoPacote: 'Debug' });
  let concluir!: (p: PedidoDoPacote[]) => void;
  tela.pedido.mockReturnValueOnce(new Promise(pronto => { concluir = pronto; }));
  const salvar = vi.spyOn(api, 'editarConfiguracaoDoPacote').mockRejectedValue(new ErroDaApi(409, 'O projeto mudou.'));
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(tela.detalhe).toHaveBeenCalled());
  await userEvent.selectOptions(screen.getByLabelText('Configuração do pacote'), 'Release');
  expect(screen.getByLabelText('Configuração do pacote')).toBeDisabled();
  concluir([]);
  await screen.findByRole('button', { name: 'Atualizar lista e links' });
  expect(screen.getByLabelText('Configuração do pacote')).toBeDisabled();
  expect(salvar).toHaveBeenCalledTimes(1);
  tela.detalhe.mockResolvedValue({ ...projeto, versao: 8, configuracaoDoPacote: 'Debug' });
  await userEvent.click(screen.getByRole('button', { name: 'Atualizar lista e links' }));
  await waitFor(() => expect(screen.getByLabelText('Configuração do pacote')).toBeEnabled());
  salvar.mockResolvedValue({ ...projeto, versao: 9, configuracaoDoPacote: 'Release' });
  await userEvent.selectOptions(screen.getByLabelText('Configuração do pacote'), 'Release');
  expect(salvar).toHaveBeenLastCalledWith('token-demo', 1, 8, 'Release');
});

it('reabrir após refresh descobre pedidos do desktop sem IDs na conversa e conserva todas as origens', async () => {
  const grupos: PedidoDoPacote[] = Array.from({ length: 7 }, (_, i) => ({ id: `desktop-${i}`, projetoId: 1,
    criadoEm: new Date(Date.now() - i * 60_000).toISOString(), estado: 'falhou', resultados: [1, 2, 3].map(n => ({
      id: i * 3 + n, projetoId: 1, tipo: 'pacote', repositorio: `repo-${n}`, sha: 'a'.repeat(40), situacao: 'falhou',
      link: '', validoAte: null, hash: '', tamanho: 0, ambiente: '', detalhe: `Motivo completo ${n}`, criadoEm: new Date().toISOString(),
      idRemoto: 0, estado: 'falhou', ciclo: { estado: 'falhou', etapa: 'compilacao', branch: 'feature/desktop', pedidoId: `desktop-${i}` },
      produtor: { nome: 'pacote-demo', tipo: 'skill' },
    })) }));
  const abrirEConferir = async () => {
    const tela = montar();
    tela.pedido.mockResolvedValue(grupos);
    await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
    await waitFor(() => expect(screen.queryByText('Nenhum pedido identificado nesta consulta.')).not.toBeInTheDocument());
    const ultimo = within(screen.getByText('Último pacote').parentElement!);
    for (const n of [1, 2, 3]) expect(ultimo.getByText(`repo-${n}`)).toBeInTheDocument();
    expect(ultimo.getAllByText(/feature\/desktop/)).toHaveLength(3);
    expect(tela.container.querySelectorAll('details')).toHaveLength(6);
    expect(tela.pedido).toHaveBeenCalledWith('token-demo', 1, expect.any(AbortSignal));
    return tela;
  };
  const primeira = await abrirEConferir(); primeira.unmount();
  const segunda = await abrirEConferir(); segunda.unmount();
});

it('usa previsão nome/tipo projetada pelo host, inclusive para leitor', async () => {
  const tela = montar({ ...projeto, papel: 'leitor' }); tela.unmount();
  render(<PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
    capacidade desabilitado={false} agora={Date.now()} criacao={{ gerarArtefato: tela.gerar, conferirPacote: tela.conferir, desabilitado: false, motivo: '',
      origensDoPacote: [], pedidosDoPacote: [] } as unknown as CriacaoDoBoard}
    previsaoRemota={[{ repositorio: 'repo', produtor: { nome: 'pacote-demo', tipo: 'skill' }, motivo: 'Comando direto', aplicavel: true, formato: 'pacote' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  // Previsão de host anterior (sem a origem): a skill é a escolha antiga do projeto.
  expect(await screen.findByText('pacote-demo · Comando direto')).toBeInTheDocument();
  expect(screen.getByText('legado')).toHaveClass('pacote-origem-legado');
  expect(tela.gerar).not.toHaveBeenCalled();
});

it.each(['leitor', 'editor'] as const)('previsão de %s compara a URL da API com o nome sanitizado do retrato sem pedir conferência', async papel => {
  const tela = montar({ ...projeto, papel, repositorios: ['https://github.com/acme/app', 'https://github.com/acme/web.git/'] });
  tela.unmount();
  render(<PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['github.com/acme/web', 'github.com/acme/app']}
    estados={[]} capacidade={papel === 'editor'} desabilitado={false} agora={Date.now()} criacao={tela.criacao}
    previsaoRemota={[{ repositorio: 'github.com/acme/app', produtor: { nome: '', tipo: 'principal' }, motivo: 'Motivo do host', aplicavel: true, formato: 'pacote' },
      { repositorio: 'github.com/acme/web', produtor: { nome: '', tipo: 'previa' }, motivo: 'Front do host', aplicavel: true, formato: 'preview' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  expect(await screen.findByText(/executável principal · Motivo do host/)).toBeInTheDocument();
  expect(screen.getByText(/prévia · Front do host/)).toBeInTheDocument();
  expect(tela.conferir).not.toHaveBeenCalled(); expect(tela.gerar).not.toHaveBeenCalled();
  if (papel === 'leitor') {
    expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Configuração do pacote' })).toBeDisabled();
  }
});

it.each(['git@github.com:acme/app.git', 'ssh://git@github.com/acme/app.git', 'HTTPS://GitHub.com/acme/App.git/'])
('leitor reconhece a identidade sanitizada da origem %s', async url => {
  const tela = montar({ ...projeto, papel: 'leitor', repositorios: [url] }); tela.unmount();
  render(<PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['github.com/acme/app']} estados={[]}
    capacidade={false} desabilitado={false} agora={Date.now()} criacao={tela.criacao}
    previsaoRemota={[{ repositorio: 'github.com/acme/app', produtor: { nome: '', tipo: 'principal' }, motivo: 'Motivo do host', aplicavel: true, formato: 'pacote' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  expect(await screen.findByText(/executável principal · Motivo do host/)).toBeInTheDocument();
  expect(tela.conferir).not.toHaveBeenCalled(); expect(tela.gerar).not.toHaveBeenCalled();
});

it.each([
  { repo: 'github.com/outro/app', branch: 'feature/demo', skill: '', configuracao: 'Debug' as const },
  { repo: 'outro.example/acme/app', branch: 'feature/demo', skill: '', configuracao: 'Debug' as const },
  { repo: 'github.com/acme/app', branch: 'feature/outra', skill: '', configuracao: 'Debug' as const },
  { repo: 'github.com/acme/app', branch: 'feature/demo', skill: 'outra-skill', configuracao: 'Debug' as const },
  { repo: 'github.com/acme/app', branch: 'feature/demo', skill: '', configuracao: 'Release' as const },
])('normalização não aceita outra origem, branch, skill ou configuração: %j', async retrato => {
  const tela = montar({ ...projeto, papel: 'leitor', repositorios: ['https://github.com/acme/app'] }); tela.unmount();
  render(<PacoteAbrivel nome="Demo" slug="demo" branch={retrato.branch} skillNoRetrato={retrato.skill} configuracaoNoRetrato={retrato.configuracao} repositorios={[retrato.repo]}
    estados={[]} capacidade={false} desabilitado={false} agora={Date.now()} criacao={tela.criacao}
    previsaoRemota={[{ repositorio: retrato.repo, produtor: { nome: '', tipo: 'principal' }, motivo: 'PREVISAO_DIVERGENTE', aplicavel: true, formato: 'pacote' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(tela.links).toHaveBeenCalledWith('token-demo', 1, expect.any(AbortSignal)));
  expect(screen.queryByText(/PREVISAO_DIVERGENTE/)).not.toBeInTheDocument();
  expect(screen.getByText('Aguardando a previsão do produtor no host.')).toBeInTheDocument();
  expect(tela.conferir).not.toHaveBeenCalled(); expect(tela.gerar).not.toHaveBeenCalled();
});

it('editor usa a previsão atual do retrato, com a skill e a origem de cada repositório, sem conferir de novo', async () => {
  const tela = montar(); tela.unmount();
  render(<PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
    capacidade desabilitado={false} agora={Date.now()} criacao={{ gerarArtefato: tela.gerar, conferirPacote: tela.conferir, desabilitado: false, motivo: '',
      origensDoPacote: [], pedidosDoPacote: [] } as unknown as CriacaoDoBoard}
    skillNoRetrato="" previsaoRemota={[{ repositorio: 'repo', produtor: { nome: 'empacotar-repo', tipo: 'skill', origem: 'especifica' },
      motivo: 'skill empacotar-repo (específica): comando direto', aplicavel: true, formato: 'pacote' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  expect(await screen.findByText('empacotar-repo · comando direto')).toBeInTheDocument();
  expect(screen.getByText('específica')).toHaveClass('pacote-origem-especifica');
  expect(screen.queryByRole('note')).not.toBeInTheDocument();
  expect(tela.conferir).not.toHaveBeenCalled(); expect(tela.gerar).not.toHaveBeenCalled();
});

it('retrato desatualizado pede a conferência e ignora respostas antigas, tardias e de outras conferências', async () => {
  // O legado mudou no desktop e o retrato ainda não: a previsão do retrato não vale, e o painel confere no host.
  const atual = { ...projeto, skillDoPacote: 'pacote-parametros' };
  const tela = montar(atual); tela.unmount();
  tela.conferir.mockResolvedValueOnce('nova-1').mockResolvedValueOnce('nova-2');
  const origem = (comandoId: string, motivo: string): OrigensDoPacote => ({ tipo: 'origens-artefato', projeto: 'demo', comandoId,
    resultados: [{ repositorio: 'repo', formato: 'pacote', aplicavel: true, produtor: motivo, motivo }] });
  let respostas = [origem('antiga', 'Produtor antigo')];
  const painel = () => <PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
    capacidade desabilitado={false} agora={Date.now()} skillNoRetrato="pacote-demo"
    previsaoRemota={[{ repositorio: 'repo', produtor: { nome: 'pacote-demo', tipo: 'skill' }, motivo: 'Previsão original', aplicavel: true, formato: 'pacote' }]}
    criacao={{ ...tela.criacao, origensDoPacote: respostas }} />;
  const vista = render(painel());
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  await waitFor(() => expect(tela.conferir).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/Previsão original|Produtor antigo/)).not.toBeInTheDocument();
  respostas = [...respostas, origem('outra-antiga', 'Resposta tardia antiga')]; vista.rerender(painel());
  expect(screen.queryByText(/Resposta tardia antiga/)).not.toBeInTheDocument();
  respostas = [...respostas, origem('nova-1', 'Produtor com parâmetros')]; vista.rerender(painel());
  expect(await screen.findByText(/Produtor com parâmetros/)).toBeInTheDocument();
  await userEvent.click(await screen.findByRole('button', { name: 'Atualizar lista e links' }));
  await waitFor(() => expect(tela.conferir).toHaveBeenCalledTimes(2));
  respostas = [...respostas, origem('nova-1', 'Parâmetros atrasados')]; vista.rerender(painel());
  expect(screen.queryByText(/Parâmetros atrasados|Produtor com parâmetros/)).not.toBeInTheDocument();
  respostas = [...respostas, origem('nova-2', 'Executável principal')]; vista.rerender(painel());
  expect(await screen.findByText(/Executável principal · Executável principal/)).toBeInTheDocument();
  expect(tela.gerar).not.toHaveBeenCalled();
});

/**
 * (artefato-test, item 2) O painel do Board confia no podeGerarArtefato do retrato (a `capacidade`; o card passa `desabilitado` com
 * ele falso): a regra de pedido em curso é a única do host (AndamentoDoArtefato), e a lista de pedidos da API, que guarda o pedido
 * parado como gerando, não segura o Gerar pacote.
 */
describe('(artefato-test, item 2) o painel do Board confia no podeGerarArtefato do retrato', () => {
  const sha = 'c'.repeat(40);
  const anterior = 'a'.repeat(32), novo = 'b'.repeat(32);
  const motivoDoParado = 'Sem execução ativa: o prazo para o executor assumir venceu (31/12 14:05). Pacote na fila do executor.';
  const noRetrato = (id: number, estado: string, pedidoId = anterior, detalhe = ''): EstadoDoArtefato => ({ id, tipo: 'pacote',
    repositorio: 'repo', sha, estado, etapa: 'fila', detalhe, idRemoto: 0, criadoEm: new Date().toISOString(), pedidoId });
  const naApi = (id: number, estado: string): PedidoDoPacote => ({ id: anterior, projetoId: 1, criadoEm: new Date().toISOString(),
    estado: estado === 'publicado' ? 'publicado' : 'em-andamento', resultados: [{ id, projetoId: 1, tipo: 'pacote', repositorio: 'repo', sha,
      situacao: estado === 'publicado' ? 'pronto' : 'gerando', link: '', validoAte: null, hash: '', tamanho: 0, ambiente: '',
      detalhe: 'Pacote na fila do executor.', criadoEm: new Date().toISOString(), idRemoto: 0, estado,
      ciclo: { estado, etapa: 'fila', branch: 'feature/demo', pedidoId: anterior } }] });
  function painel({ estados, capacidade, pedidos = [], aceitos = [] }: { estados: EstadoDoArtefato[]; capacidade: boolean;
    pedidos?: PedidoDoPacote[]; aceitos?: CriacaoDoBoard['pedidosDoPacote'] }) {
    const tela = montar(); tela.unmount();
    tela.pedido.mockResolvedValue(pedidos);
    const criacao = { ...tela.criacao, pedidosDoPacote: aceitos } as CriacaoDoBoard;
    const vista = (e: EstadoDoArtefato[], c: boolean) => <PacoteAbrivel nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']}
      estados={e} capacidade={c} desabilitado={!c} criacao={criacao} agora={Date.now()} />;
    return { ...tela, ...render(vista(estados, capacidade)), vista };
  }
  const abrir = async (tela: ReturnType<typeof painel>) => {
    await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
    await waitFor(() => expect(tela.pedido).toHaveBeenCalledWith('token-demo', 1, expect.any(AbortSignal)));
    return screen.getByRole('button', { name: 'Gerar pacote' });
  };

  it('com o podeGerarArtefato verdadeiro e o último artefato terminado, o Gerar pacote do painel pede o pedido novo', async () => {
    const tela = painel({ estados: [noRetrato(2, 'publicado')], capacidade: true, pedidos: [naApi(2, 'publicado')] });
    const gerar = await abrir(tela);
    expect(gerar).toBeEnabled();
    await userEvent.click(gerar);
    expect(tela.gerar).toHaveBeenCalledExactlyOnceWith('demo', {});
  });

  it('com o podeGerarArtefato falso e o pedido em curso, o painel fica indisponível, com o motivo do andamento, e não pede', async () => {
    const tela = painel({ estados: [noRetrato(2, 'gerando')], capacidade: false, pedidos: [naApi(2, 'gerando')] });
    const gerar = await abrir(tela);
    expect(gerar).toBeDisabled();
    expect(screen.getByText('Um pedido deste projeto está em andamento. Aguarde o resultado.')).toBeInTheDocument();
    await userEvent.click(gerar);
    expect(tela.gerar).not.toHaveBeenCalled();
  });

  it('o pedido parado: a API guarda gerando e o retrato publica falhou — o painel mostra o motivo e pede de novo', async () => {
    const tela = painel({ estados: [noRetrato(2, 'falhou', anterior, motivoDoParado)], capacidade: true, pedidos: [naApi(2, 'gerando')] });
    const gerar = await abrir(tela);
    const linha = (await screen.findByText(motivoDoParado)).closest('.pacote-resultado') as HTMLElement;
    expect(within(linha).getByText('Falhou')).toHaveClass('pacote-selo-erro');
    expect(screen.queryByText(/está em andamento/)).not.toBeInTheDocument();
    expect(gerar).toBeEnabled();
    await userEvent.click(gerar);
    expect(tela.gerar).toHaveBeenCalledExactlyOnceWith('demo', {});
  });

  it('o pedido que o host acabou de aceitar espera o retrato descrevê-lo; descrito, vale o podeGerarArtefato', async () => {
    const aceitos = [{ id: novo, projeto: 'demo', em: new Date().toISOString() }];
    const tela = painel({ estados: [noRetrato(2, 'publicado')], capacidade: true, aceitos });
    expect(await abrir(tela)).toBeDisabled();
    expect(screen.getByText('Um pedido deste projeto está em andamento. Aguarde o resultado.')).toBeInTheDocument();
    // O retrato descreve o pedido novo em curso: o host diz podeGerarArtefato falso.
    tela.rerender(tela.vista([noRetrato(9, 'enfileirado', novo), noRetrato(2, 'publicado')], false));
    expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
    // Terminado, o host libera: o pedido seguinte entra.
    tela.rerender(tela.vista([noRetrato(9, 'publicado', novo), noRetrato(2, 'publicado')], true));
    expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Gerar pacote' }));
    expect(tela.gerar).toHaveBeenCalledExactlyOnceWith('demo', {});
  });

  it('a espera pelo retrato tem prazo: o pedido aceito há mais de 3 minutos não segura o Gerar pacote', async () => {
    const aceitos = [{ id: novo, projeto: 'demo', em: new Date(Date.now() - 181_000).toISOString() }];
    const tela = painel({ estados: [noRetrato(2, 'publicado')], capacidade: true, aceitos });
    expect(await abrir(tela)).toBeEnabled();
  });
});
