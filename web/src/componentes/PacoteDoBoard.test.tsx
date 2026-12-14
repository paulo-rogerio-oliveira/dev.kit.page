import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/cliente';
import type { Projeto, ResumoDoProjeto, PedidoDoPacote, OrigensDoPacote, ResultadoDoPacote } from '../api/projetos';
import { PacoteDoBoard } from './PacoteDoBoard';
import { useCriacaoRemota, type CriacaoDoBoard } from './CriacaoRemota';
import type { ConversaDaMaquina } from './useConversaRemota';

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
  const tela = render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
    capacidade desabilitado={false} criacao={criacao} agora={Date.now()} />);
  return { ...tela, resumos, detalhe, links, pedido, gerar, conferir, criacao };
}
afterEach(() => vi.restoreAllMocks());

it('a conferência usa o mesmo ID do transporte e descarta respostas sem comando associado', async () => {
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

// (projeto visual, item 7) O "Abrir no app do dev": a ação abrir-previa vai pela MESMA fila, com o projeto e o artefato.
it('o abrir prévia pede ao app do dev pela fila, só com o projeto e o artefato', async () => {
  const criar = vi.fn().mockResolvedValue({ ok: true });
  const conversa = { conversa: { comandos: [], respostas: [] }, criar } as unknown as ConversaDaMaquina;
  const hook = renderHook(() => useCriacaoRemota({ maquina: undefined, conversa, agora: Date.now() }));
  let aceito: boolean | undefined;
  await act(async () => { aceito = await hook.result.current.abrirPrevia('demo', 21); });
  expect(aceito).toBe(true);
  expect(criar).toHaveBeenCalledExactlyOnceWith('projeto', { acao: 'abrir-previa', projeto: 'demo', artefato: 21 }, expect.any(String));
});

// (projeto visual, item 7, proposta artefato-geracao-board v79) O retrato diz a prévia local do front ao lado do pacote, e o
// último pacote a mostra no bloco do pacote, com o "Abrir no app do dev".
it('o retrato com a API e o front mostra a prévia local junto do pacote e o abrir vai ao app do dev', async () => {
  const tela = montar({ ...projeto, repositorios: ['https://github.com/acme/dev.kit.page'] }); tela.unmount();
  const abrirPrevia = vi.fn().mockResolvedValue(true);
  const resultado = (id: number, tipo: string, estado: string) => ({ id, projetoId: 1, tipo, repositorio: 'https://github.com/acme/dev.kit.page',
    sha: 'c'.repeat(40), situacao: 'pronto', link: '', validoAte: null, hash: '', tamanho: 0, ambiente: '', detalhe: 'Resultado da demonstração.',
    criadoEm: new Date().toISOString(), idRemoto: 0, estado, ciclo: { estado, etapa: 'demonstracao', branch: 'feature/demo', pedidoId: 'pedido-previa' },
    produtor: tipo === 'preview' ? { nome: 'Vite', tipo: 'previa' as const } : { nome: 'empacotar-padrao', tipo: 'skill' as const, origem: 'global' as const } });
  tela.pedido.mockResolvedValue([{ id: 'pedido-previa', projetoId: 1, criadoEm: new Date().toISOString(), estado: 'local-pronto',
    resultados: [resultado(31, 'pacote', 'local-pronto'), resultado(32, 'preview', 'local-pronto')] }]);
  render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['github.com/acme/dev.kit.page']} estados={[]}
    capacidade desabilitado={false} agora={Date.now()} skillNoRetrato="" criacao={{ ...tela.criacao, abrirPrevia }}
    previsaoRemota={[
      { repositorio: 'github.com/acme/dev.kit.page', produtor: { nome: 'empacotar-padrao', tipo: 'skill', origem: 'global' },
        motivo: 'skill empacotar-padrao (global): comando direto', aplicavel: true, formato: 'pacote' },
      { repositorio: 'github.com/acme/dev.kit.page', produtor: { nome: 'Vite', tipo: 'previa', origem: 'nativo' }, motivo: 'web',
        aplicavel: true, formato: 'preview', local: true },
    ]} />);

  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  expect(await screen.findByText('+ prévia local · Front Vite')).toBeInTheDocument();
  const previa = within(await screen.findByLabelText('Prévia do front de dev.kit.page'));
  expect(previa.getByText('Front Vite · sem Static Web Apps')).toBeInTheDocument();
  await userEvent.click(previa.getByRole('button', { name: 'Abrir no app do dev' }));

  expect(abrirPrevia).toHaveBeenCalledExactlyOnceWith('demo', 32);
  expect(tela.gerar).not.toHaveBeenCalled(); expect(tela.conferir).not.toHaveBeenCalled();
});

// (projeto visual, item 7) Alinhamento do Board pedido pelo dev a partir da nota 95 do avaliador de código: a prévia AGRUPADA
// no bloco do pacote tem as ações da prévia sozinha — o Configurar do destino com a orientação, a retentativa pela fila (um
// pedido remoto por vez) e o link vencido, que o Atualizar lista e links renova.
function montarApiEFront(previa: Partial<ResultadoDoPacote> & { estado: string }) {
  const tela = montar({ ...projeto, repositorios: ['https://github.com/acme/dev.kit.page'] }); tela.unmount();
  const resultado = (id: number, tipo: string, extra: Partial<ResultadoDoPacote> & { estado: string }): ResultadoDoPacote => ({ id, projetoId: 1, tipo,
    repositorio: 'https://github.com/acme/dev.kit.page', sha: 'c'.repeat(40), situacao: 'pronto', link: '', validoAte: null, hash: '', tamanho: 0,
    ambiente: '', detalhe: 'Resultado da demonstração.', criadoEm: new Date().toISOString(), idRemoto: 0,
    ciclo: { estado: extra.estado, etapa: 'demonstracao', branch: 'feature/demo', pedidoId: 'pedido-previa' },
    produtor: tipo === 'preview' ? { nome: 'Vite', tipo: 'previa' } : { nome: 'empacotar-padrao', tipo: 'skill', origem: 'global' }, ...extra });
  tela.pedido.mockResolvedValue([{ id: 'pedido-previa', projetoId: 1, criadoEm: new Date().toISOString(), estado: 'parcial',
    resultados: [resultado(31, 'pacote', { estado: 'publicado' }), resultado(32, 'preview', previa)] }]);
  render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['github.com/acme/dev.kit.page']} estados={[]}
    capacidade desabilitado={false} agora={Date.now()} skillNoRetrato="" criacao={{ ...tela.criacao, abrirPrevia: vi.fn() }} />);
  return tela;
}

it('a prévia agrupada com o destino incompleto oferece o Configurar e a orientação do destino, como a prévia sozinha', async () => {
  montarApiEFront({ estado: 'local-pronto', detalhe: 'Destino do Static Web Apps incompleto (app, grupo e assinatura): a prévia ficou local. '
    + 'O app serve web/dist numa porta local e abre no navegador · sem URL da API de teste, abre com o aviso “API não configurada”' });
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));

  const previa = within(await screen.findByLabelText('Prévia do front de dev.kit.page'));
  expect(previa.getByText(/Destino do Static Web Apps incompleto/)).toBeInTheDocument();
  expect(previa.getByRole('button', { name: 'Abrir no app do dev' })).toBeInTheDocument();
  await userEvent.click(previa.getByRole('button', { name: 'Configurar' }));

  expect(previa.getByRole('note')).toHaveTextContent('devcli projeto --projeto demo --artefato --swa-app <app> --swa-grupo <grupo> --swa-assinatura <id> --aplicar');
});

it('a prévia agrupada com o registro pendente tenta de novo pela fila, no mesmo ID e um pedido remoto por vez', async () => {
  const tela = montarApiEFront({ estado: 'registro-pendente', detalhe: 'Publicada no Static Web Apps; o registro no dev.kit.page ficou pendente.' });
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));

  const previa = within(await screen.findByLabelText('Prévia do front de dev.kit.page'));
  await userEvent.click(previa.getByRole('button', { name: 'Tentar registro novamente' }));

  expect(tela.gerar).toHaveBeenCalledExactlyOnceWith('demo', { retomar: 32 });
  // Aceito na fila, o painel aguarda o resultado: a retentativa não manda um segundo pedido.
  expect(previa.getByRole('button', { name: 'Tentar registro novamente' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Pedido aceito na fila.');
});

it('a prévia agrupada com o link do Static Web Apps vencido pede o Atualizar lista e links, sem o Abrir prévia', async () => {
  montarApiEFront({ estado: 'publicado', link: 'https://previa-demo.azurestaticapps.net/', idRemoto: 52, detalhe: 'Prévia publicada.',
    validoAte: new Date(Date.now() - 60_000).toISOString() });
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));

  const previa = within(await screen.findByLabelText('Prévia do front de dev.kit.page'));
  expect(previa.getByText('Link vencido')).toBeInTheDocument();
  expect(previa.getByText('O link venceu. Atualize os links sem gerar novamente.')).toBeInTheDocument();
  expect(previa.queryByRole('link')).not.toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Atualizar lista e links' })).toBeInTheDocument();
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
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Skill do pacote (opcional)')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Editar as skills no Catálogo' })).toHaveAttribute('href', '/catalogo');
  expect(salvar).not.toHaveBeenCalled(); expect(tela.gerar).not.toHaveBeenCalled();
});

it('a escolha antiga do projeto é mostrada como legado, sem ação de gravar no site', async () => {
  const tela = montar({ ...projeto, skillDoPacote: 'pacote-demo' }); tela.unmount();
  const salvar = vi.spyOn(api, 'editarSkillDoPacote');
  render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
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
  render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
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
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(tela.gerar).not.toHaveBeenCalled(); expect(tela.conferir).not.toHaveBeenCalled();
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
  render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
    capacidade desabilitado={false} agora={Date.now()} criacao={{ gerarArtefato: tela.gerar, conferirPacote: tela.conferir, desabilitado: false, motivo: '',
      origensDoPacote: [], pedidosDoPacote: [] } as unknown as CriacaoDoBoard}
    previsaoRemota={[{ repositorio: 'repo', produtor: { nome: 'pacote-demo', tipo: 'skill' }, motivo: 'Comando direto', aplicavel: true, formato: 'pacote' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  // Previsão de host anterior (sem a origem): a skill é a escolha antiga do projeto.
  expect(await screen.findByText('pacote-demo · Comando direto')).toBeInTheDocument();
  expect(screen.getByText('legado')).toHaveClass('pacote-origem-legado');
  expect(tela.gerar).not.toHaveBeenCalled();
});

it.each(['leitor', 'editor'])('previsão de %s compara a URL da API com o nome sanitizado do retrato sem pedir conferência', async papel => {
  const tela = montar({ ...projeto, papel, repositorios: ['https://github.com/acme/app', 'https://github.com/acme/web.git/'] });
  tela.unmount();
  render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['github.com/acme/web', 'github.com/acme/app']}
    estados={[]} capacidade={papel === 'editor'} desabilitado={false} agora={Date.now()} criacao={tela.criacao}
    previsaoRemota={[{ repositorio: 'github.com/acme/app', produtor: { nome: '', tipo: 'principal' }, motivo: 'Motivo do host', aplicavel: true, formato: 'pacote' },
      { repositorio: 'github.com/acme/web', produtor: { nome: '', tipo: 'previa' }, motivo: 'Front do host', aplicavel: true, formato: 'preview' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  expect(await screen.findByText(/executável principal · Motivo do host/)).toBeInTheDocument();
  expect(screen.getByText(/prévia · Front do host/)).toBeInTheDocument();
  expect(tela.conferir).not.toHaveBeenCalled(); expect(tela.gerar).not.toHaveBeenCalled();
  if (papel === 'leitor') {
    expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  }
});

it.each(['git@github.com:acme/app.git', 'ssh://git@github.com/acme/app.git', 'HTTPS://GitHub.com/acme/App.git/'])
('leitor reconhece a identidade sanitizada da origem %s', async url => {
  const tela = montar({ ...projeto, papel: 'leitor', repositorios: [url] }); tela.unmount();
  render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['github.com/acme/app']} estados={[]}
    capacidade={false} desabilitado={false} agora={Date.now()} criacao={tela.criacao}
    previsaoRemota={[{ repositorio: 'github.com/acme/app', produtor: { nome: '', tipo: 'principal' }, motivo: 'Motivo do host', aplicavel: true, formato: 'pacote' }]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ver pacote do projeto' }));
  expect(await screen.findByText(/executável principal · Motivo do host/)).toBeInTheDocument();
  expect(tela.conferir).not.toHaveBeenCalled(); expect(tela.gerar).not.toHaveBeenCalled();
});

it.each([
  { repo: 'github.com/outro/app', branch: 'feature/demo', skill: '' },
  { repo: 'outro.example/acme/app', branch: 'feature/demo', skill: '' },
  { repo: 'github.com/acme/app', branch: 'feature/outra', skill: '' },
  { repo: 'github.com/acme/app', branch: 'feature/demo', skill: 'outra-skill' },
])('normalização não aceita outra origem, branch ou skill: %j', async retrato => {
  const tela = montar({ ...projeto, papel: 'leitor', repositorios: ['https://github.com/acme/app'] }); tela.unmount();
  render(<PacoteDoBoard nome="Demo" slug="demo" branch={retrato.branch} skillNoRetrato={retrato.skill} repositorios={[retrato.repo]}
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
  render(<PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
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
  const painel = () => <PacoteDoBoard nome="Demo" slug="demo" branch="feature/demo" repositorios={['repo']} estados={[]}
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
