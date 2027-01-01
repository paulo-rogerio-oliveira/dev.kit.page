import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { aguardandoORetrato, ArtefatosDoCard, pedidoEmCursoNoRetrato, tamanhoDoArtefato, useArtefatosDoBoard, type PropsDoPacote } from './ArtefatosDoProjeto';
import { origensDoPacote } from './CriacaoRemota';
import { api, ErroDaApi } from '../api/cliente';
import type { Artefato, PedidoDoPacote } from '../api/projetos';

const repo = 'https://github.com/acme/desktop';
const web = 'https://github.com/acme/web';
const sha = 'abcdef0123456789abcdef0123456789abcdef01';
const agora = Date.now();
const pacote: Artefato = { id: 41, projetoId: 1, tipo: 'pacote', repositorio: repo, sha, link: 'https://exemplo.test/pacote',
  expiraEm: new Date(agora + 3600_000).toISOString(), hash: 'a'.repeat(64), tamanho: 445, ambiente: '', autor: 'Demo', criadoEm: new Date(agora).toISOString() };
const base: PropsDoPacote = { nome: 'Projeto', slug: 'projeto', artefatos: [], gerar: vi.fn().mockResolvedValue(true),
  desabilitado: false, motivo: '', agora, repositorios: [repo, web], branch: 'feature/projeto', capacidade: true };
const resultado = { id: 2, projetoId: 1, tipo: 'pacote', repositorio: repo, sha, estado: 'publicado', situacao: 'pronto',
  link: pacote.link, validoAte: pacote.expiraEm, hash: pacote.hash, tamanho: 445, ambiente: '', detalhe: 'Pacote verificado pelo executor.',
  criadoEm: pacote.criadoEm, idRemoto: pacote.id, ciclo: { estado: 'publicado', etapa: 'concluido', branch: 'feature/projeto', pedidoId: 'pedido-a' } };
const pedido: PedidoDoPacote = { id: 'pedido-a', projetoId: 1, criadoEm: pacote.criadoEm, estado: 'parcial', resultados: [resultado,
  { ...resultado, id: 3, idRemoto: 0, repositorio: web, tipo: 'preview', link: '', estado: 'nao-aplicavel', detalhe: 'Destino da prévia não configurado. Informe o Static Web App da prévia do projeto.' }] };

describe('pacote do projeto sem confirmação', () => {
  it.each([[445, '445 bytes'], [1023, '1023 bytes'], [1024, '1 KB'], [12_800, '12,5 KB'], [1048575, '1,0 MB'], [43_200_000, '41,2 MB']])('%i bytes → %s', (bytes, esperado) => {
    expect(tamanhoDoArtefato(bytes as number)).toBe(esperado);
  });

  it('um clique pede todos os repositórios sem diálogo, repositório, SHA, formato ou confirmação', async () => {
    const gerar = vi.fn().mockResolvedValue(true);
    render(<ArtefatosDoCard {...base} gerar={gerar} />);
    await userEvent.click(screen.getByRole('button', { name: 'Gerar pacote' }));
    expect(gerar).toHaveBeenCalledExactlyOnceWith('projeto', {});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Repositório')).not.toBeInTheDocument();
    expect(screen.queryByText('Confirmar geração')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
  });

  // (artefato-test, item 2) Quem diz que há pedido em curso é o host, pelo podeGerarArtefato falso do retrato (a capacidade): o
  // estado publicado só explica o botão desligado.
  it.each(['enfileirando', 'enfileirado', 'gerando', 'agente-pendente'])('desabilita durante %s com o podeGerarArtefato falso, inclusive enquanto o agente resolve parâmetros', async estado => {
    const gerar = vi.fn();
    render(<ArtefatosDoCard {...base} gerar={gerar} capacidade={false} estados={[{ ...resultado, estado, etapa: 'fila' }]} />);
    expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
    expect(screen.getByText(/Um pedido deste projeto está em andamento/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Gerar pacote' }));
    expect(gerar).not.toHaveBeenCalled();
    if (estado === 'agente-pendente') expect(screen.getByText(/agente resolvendo os parâmetros da skill/)).toBeInTheDocument();
  });

  it('mostra todas as origens, motivos completos, branch, SHA, tamanho e validade, com anteriores compactos', () => {
    const motivo = `SDK ausente. ${'Detalhe do serviço. '.repeat(100)}`;
    const anterior = { ...pedido, id: 'anterior', criadoEm: new Date(agora - 60000).toISOString(), estado: 'em-andamento',
      resultados: [{ ...resultado, id: 1, estado: 'agente-pendente' }] };
    render(<ArtefatosDoCard {...base} artefatos={[pacote]} pedidos={[anterior, { ...pedido, resultados: [...pedido.resultados,
      { ...resultado, id: 4, repositorio: 'https://github.com/acme/servico', estado: 'falhou', detalhe: motivo, link: '' }] }]} />);
    expect([...document.querySelectorAll('.pacote-resultado p')].find(p => p.textContent === motivo)).toBeDefined();
    expect(screen.getByText(pedido.resultados[1].detalhe)).toBeInTheDocument();
    expect(screen.getByText('Não gerado')).toBeInTheDocument();
    expect(screen.getByText('Falhou')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Baixar o pacote de desktop · abcdef0' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Baixar o pacote de servico · abcdef0' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/445 bytes/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/feature\/projeto/).length).toBeGreaterThan(0);
    const anteriores = screen.getByText('Anteriores').parentElement!;
    const resumo = anteriores.querySelector('summary')!;
    expect(resumo).toHaveTextContent('Gerando · agente resolvendo os parâmetros da skill');
    expect(resumo.closest('details')).not.toHaveAttribute('open');
  });

  it('não esconde repositórios sem resultado', () => {
    render(<ArtefatosDoCard {...base} pedidos={[{ ...pedido, resultados: [resultado] }]} />);
    expect(screen.getByText(/Sem resultado neste pedido/)).toHaveTextContent('web');
  });

  it('coleção e retrato simultâneos não duplicam pedidos anteriores e conservam resultado legado avulso', async () => {
    const anterior = { ...pedido, id: 'anterior', criadoEm: new Date(agora - 60000).toISOString(),
      resultados: pedido.resultados.map((r, i) => ({ ...r, id: 10 + i })) };
    const estados = [...pedido.resultados, ...anterior.resultados].map(r => ({ ...r, etapa: 'concluido' }));
    const legado = { ...estados[0], id: 99, repositorio: 'repo-legado', detalhe: 'Legado preservado' };
    render(<ArtefatosDoCard {...base} pedidos={[pedido, anterior]} estados={[...estados, legado]} />);
    const anteriores = within(screen.getByText('Anteriores').parentElement!);
    expect(anteriores.getAllByRole('group')).toHaveLength(2);
    expect(anteriores.getAllByText(/repo-legado/)).toHaveLength(2);
    const resumo = anteriores.getAllByRole('group')[0].querySelector('summary')!;
    await userEvent.click(resumo);
    expect(resumo.closest('details')).toHaveAttribute('open');
    expect(anteriores.getAllByText('desktop')).toHaveLength(1);
    expect(anteriores.getAllByText('web')).toHaveLength(1);
    expect(anteriores.getByText('Legado preservado')).toBeInTheDocument();
  });

  it('Configurar mostra o comando do host sem formulário, geração ou escrita remota', async () => {
    const gerar = vi.fn();
    const escrever = vi.spyOn(globalThis, 'fetch');
    render(<ArtefatosDoCard {...base} gerar={gerar} pedidos={[{ ...pedido, resultados: [
      { ...resultado, tipo: 'preview', estado: 'nao-aplicavel', detalhe: 'Destino da prévia não configurado.', link: '' },
    ] }]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Configurar' }));
    expect(screen.getByRole('note')).toHaveTextContent('devcli projeto --projeto');
    expect(screen.getByRole('note')).toHaveTextContent('--swa-app <app> --swa-grupo <grupo> --swa-assinatura <id> --aplicar');
    expect(screen.getByRole('note')).toHaveTextContent('todos os projetos da máquina');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(gerar).not.toHaveBeenCalled(); expect(escrever).not.toHaveBeenCalled();
    escrever.mockRestore();
  });

  it.each(['local-pronto', 'envio-pendente', 'registro-pendente'])('retoma %s do pacote no mesmo ID', async estado => {
    const gerar = vi.fn().mockResolvedValue(true);
    render(<ArtefatosDoCard {...base} gerar={gerar} estados={[{ ...resultado, estado, etapa: 'upload', idRemoto: 0 }]} />);
    await userEvent.click(screen.getByRole('button', { name: estado === 'registro-pendente' ? 'Tentar registro novamente' : 'Tentar envio novamente' }));
    expect(gerar).toHaveBeenCalledExactlyOnceWith('projeto', { retomar: 2 });
  });

  it('prévia local não recebe ação de upload', () => {
    render(<ArtefatosDoCard {...base} estados={[{ ...resultado, tipo: 'preview', estado: 'local-pronto', etapa: 'preflight', idRemoto: 0 }]} />);
    expect(screen.queryByRole('button', { name: 'Tentar envio novamente' })).not.toBeInTheDocument();
    expect(screen.getByText(/Prévia disponível somente no host/)).toBeInTheDocument();
  });

  it('renova links vencidos pela consulta sem gerar novamente nem abrir URL antiga', async () => {
    const gerar = vi.fn(); const atualizar = vi.fn();
    render(<ArtefatosDoCard {...base} artefatos={[{ ...pacote, expiraEm: new Date(agora - 1).toISOString() }]} gerar={gerar} atualizar={atualizar} />);
    // (projeto visual, item 1) O único link que fica é o do Catálogo, que não abre artefato.
    expect(screen.queryByRole('link', { name: /Baixar|Abrir a prévia/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link').map(l => l.getAttribute('href'))).toEqual(['/catalogo']);
    await userEvent.click(screen.getByRole('button', { name: 'Atualizar lista e links' }));
    expect(atualizar).toHaveBeenCalledOnce(); expect(gerar).not.toHaveBeenCalled();
  });

  it('ACL bloqueia geração e retomada; host incompatível não envia', async () => {
    const gerar = vi.fn();
    const tela = render(<ArtefatosDoCard {...base} gerar={gerar} desabilitado capacidade={false} motivo="Exige editor" estados={[{ ...resultado, estado: 'local-pronto', etapa: 'upload' }]} />);
    expect(screen.getByRole('button', { name: 'Gerar pacote' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tentar envio novamente' })).toBeDisabled();
    expect(screen.getByText('Exige editor')).toBeInTheDocument();
    expect(screen.queryByText(/Atualize o host/)).not.toBeInTheDocument();
    tela.rerender(<ArtefatosDoCard {...base} gerar={gerar} capacidade={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Gerar pacote' }));
    expect(gerar).not.toHaveBeenCalled();
  });

  // (projeto visual, item 1, proposta artefato-geracao-board v70) A skill do pacote é de cada repositório: o painel mostra a
  // skill e a origem dela, sem o seletor da skill do projeto, e leva ao Catálogo para editar as skills.
  it('mostra a skill de cada repositório com a origem, sem seletor da skill do projeto', () => {
    const servico = 'https://github.com/acme/servico';
    render(<ArtefatosDoCard {...base} repositorios={[repo, web, servico]} produtores={[
      { repositorio: repo, formato: 'pacote', aplicavel: true, motivo: 'skill empacotar-desktop (específica): comando direto', produtor: 'skill empacotar-desktop (específica)', skill: 'empacotar-desktop', origem: 'especifica' },
      { repositorio: web, formato: 'preview', aplicavel: true, motivo: 'Front detectado', produtor: 'prévia', skill: '', origem: 'nativo' },
      { repositorio: servico, formato: 'pacote', aplicavel: true, motivo: 'skill empacotar-padrao (global): comando direto', produtor: 'skill empacotar-padrao (global)', skill: 'empacotar-padrao', origem: 'global' },
    ]} />);
    const lista = within(screen.getByLabelText('Skill do pacote por repositório'));
    expect(lista.getByText('empacotar-desktop · comando direto')).toBeInTheDocument();
    expect(lista.getByText('específica')).toHaveClass('pacote-origem-especifica');
    expect(lista.getByText('empacotar-padrao · comando direto')).toBeInTheDocument();
    expect(lista.getByText('global')).toHaveClass('pacote-origem-global');
    expect(lista.getByText(/prévia · Front detectado/)).toBeInTheDocument();
    expect(lista.getByText('nativo')).toHaveClass('pacote-origem-nativo');
    expect(screen.getByRole('combobox', { name: 'Configuração do pacote' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Skill do pacote (opcional)')).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar as skills no Catálogo' })).toHaveAttribute('href', '/catalogo');
  });

  it('a escolha antiga do projeto aparece como legado onde ainda vale, até ser retirada no dev.kit', () => {
    render(<ArtefatosDoCard {...base} skillDoPacote="pacote-dev" produtores={[
      { repositorio: repo, formato: 'pacote', aplicavel: true, motivo: 'skill empacotar-desktop (específica): comando direto', skill: 'empacotar-desktop', origem: 'especifica' },
      { repositorio: web, formato: 'pacote', aplicavel: true, motivo: 'skill pacote-dev (legado): comando direto', skill: 'pacote-dev', origem: 'legado' },
    ]} />);
    expect(screen.getByRole('note')).toHaveTextContent('Escolha antiga do projeto: pacote-dev (legado), válida em web até ser retirada no dev.kit.');
    expect(within(screen.getByLabelText('Skill do pacote por repositório')).getByText('legado')).toHaveClass('pacote-origem-legado');
  });

  it('o legado sem repositório onde valha diz que a marcação por repositório prevalece', () => {
    render(<ArtefatosDoCard {...base} skillDoPacote="pacote-dev" produtores={[repo, web].map(r => (
      { repositorio: r, formato: 'pacote', aplicavel: true, motivo: 'skill empacotar (específica): comando direto', skill: 'empacotar', origem: 'especifica' as const }))} />);
    expect(screen.getByRole('note')).toHaveTextContent('Escolha antiga do projeto: pacote-dev (legado), não vale em nenhum repositório agora: a marcação por repositório prevalece. Retire-a no dev.kit.');
  });

  // (proposta artefato-geracao-board v70) "válida em git.kit até ser retirada": com o escopo dito pelo host (legadoAceito), o
  // legado é válido onde o filtro dele aceita — inclusive onde a específica prevalece, que a lista mostra.
  it('com o escopo do host, o legado é válido onde o filtro dele aceita, mesmo onde a específica prevalece', () => {
    render(<ArtefatosDoCard {...base} skillDoPacote="pacote-demo" produtores={[
      { repositorio: repo, formato: 'pacote', aplicavel: true, motivo: 'skill empacotar-desktop (específica): comando direto', skill: 'empacotar-desktop', origem: 'especifica', legadoAceito: true },
      { repositorio: web, formato: 'preview', aplicavel: true, motivo: 'Front Vite', skill: '', origem: 'nativo', legadoAceito: false },
    ]} />);
    expect(screen.getByRole('note')).toHaveTextContent('Escolha antiga do projeto: pacote-demo (legado), válida em desktop até ser retirada no dev.kit.');
    expect(within(screen.getByLabelText('Skill do pacote por repositório')).getByText('específica')).toHaveClass('pacote-origem-especifica');
  });

  it('com o escopo do host vazio, o legado não vale em nenhum repositório do projeto', () => {
    render(<ArtefatosDoCard {...base} skillDoPacote="pacote-demo" produtores={[repo, web].map(r => (
      { repositorio: r, formato: 'pacote', aplicavel: true, motivo: 'm', skill: '', origem: 'nativo' as const, legadoAceito: false }))} />);
    expect(screen.getByRole('note')).toHaveTextContent('Escolha antiga do projeto: pacote-demo (legado), não vale em nenhum repositório do projeto: '
      + 'o filtro dela não aceita nenhum. Retire-a no dev.kit.');
  });

  it('a conferência do host leva o escopo do legado (LegadoAceito) e o host anterior, sem ele, não', () => {
    const previsao = origensDoPacote(JSON.stringify({ tipo: 'origens-artefato', projeto: 'projeto', resultados: [
      { Repositorio: repo, Formato: 'pacote', Aplicavel: true, Motivo: 'm', Produtor: 'empacotar-desktop', Origem: 'especifica', LegadoAceito: true },
      { Repositorio: web, Formato: 'preview', Aplicavel: true, Motivo: 'm', Produtor: 'preview', Origem: 'nativo', LegadoAceito: null },
    ] }))!;
    expect(previsao.resultados.map(r => r.legadoAceito)).toEqual([true, undefined]);
  });

  it('sem a previsão do host, o aviso do legado enuncia a regra sem afirmar onde ele vale', () => {
    render(<ArtefatosDoCard {...base} skillDoPacote="pacote-dev" />);
    expect(screen.getByRole('note')).toHaveTextContent('Escolha antiga do projeto: pacote-dev (legado), vale onde nenhuma skill marcada vale, até ser retirada no dev.kit.');
    expect(screen.getAllByText('Aguardando a previsão do produtor no host.')).toHaveLength(2);
  });

  it('host anterior, sem a origem: a skill da previsão é a escolha antiga do projeto', () => {
    // No host anterior o Produtor é o nome da skill do projeto ou, sem skill, o próprio formato.
    const previsao = origensDoPacote(JSON.stringify({ tipo: 'origens-artefato', projeto: 'projeto', resultados: [
      { Repositorio: repo, Formato: 'pacote', Aplicavel: true, Motivo: 'Comando direto', Produtor: 'pacote-dev' },
      { Repositorio: web, Formato: 'preview', Aplicavel: true, Motivo: 'Front detectado', Produtor: 'preview' },
      { Repositorio: 'https://github.com/acme/servico', Formato: 'pacote', Aplicavel: false, Motivo: 'Nada a gerar', Produtor: 'pacote' },
    ] }))!;
    expect(previsao.resultados.map(r => [r.skill, r.origem])).toEqual([['pacote-dev', 'legado'], ['', ''], ['', '']]);
    render(<ArtefatosDoCard {...base} skillDoPacote="pacote-dev" produtores={previsao.resultados} />);
    expect(screen.getByRole('note')).toHaveTextContent('válida em desktop até ser retirada no dev.kit.');
    expect(within(screen.getByLabelText('Skill do pacote por repositório')).getByText('nativo')).toHaveClass('pacote-origem-nativo');
  });

  it('a lista de produtores e a edição não transportam conteúdo, comando nem argumentos da skill', async () => {
    const previsao = origensDoPacote(JSON.stringify({ tipo: 'origens-artefato', projeto: 'projeto', resultados: [{
      Repositorio: repo, Formato: 'pacote', Aplicavel: true, Motivo: 'Comando direto', Produtor: 'pacote-dev', Origem: 'especifica',
      SkillDoPacote: { Conteudo: 'SEGREDO', Argumento: 'SEGREDO' },
    }] }));
    expect(previsao?.resultados[0]).toMatchObject({ skill: 'pacote-dev', origem: 'especifica' });
    expect(JSON.stringify(previsao)).not.toMatch(/SEGREDO|Conteudo|Argumento|comando|conteudo|argumentos/);
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ skillDoPacote: 'pacote-dev' }));
    try {
      await api.editarSkillDoPacote('token', 1, 7, 'pacote-dev');
      expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ versaoEsperada: 7, skillDoPacote: 'pacote-dev' });
      await api.editarConfiguracaoDoPacote('token', 1, 8, 'Release');
      expect(String(fetch.mock.calls[1][0])).toContain('/api/projetos/1/configuracao-do-pacote');
      expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ versaoEsperada: 8, configuracaoDoPacote: 'Release' });
    } finally { fetch.mockRestore(); }
  });

  it('resultado mostra a configuração congelada mesmo quando o próximo pacote escolhe Release', () => {
    render(<ArtefatosDoCard {...base} configuracaoDoPacote="Release" pedidos={[{ ...pedido,
      resultados: [{ ...resultado, ciclo: { ...resultado.ciclo, configuracaoDoPacote: 'Debug' } }] }]} />);
    expect(screen.getByLabelText('Configuração do pacote')).toHaveValue('Release');
    const metadados = document.querySelector('.pacote-resultado small');
    expect(metadados).toHaveTextContent('Debug');
    expect(metadados).not.toHaveTextContent('Release');
  });

  it('recusa de autenticação preserva metadados e bloqueia downloads', () => {
    render(<ArtefatosDoCard {...base} artefatos={[pacote]} linksAutorizados={false} />);
    expect(screen.getByText(/sessão autorizada/)).toBeInTheDocument();
    expect(screen.getByText('abcdef0')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Baixar|Abrir a prévia/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link').map(l => l.getAttribute('href'))).toEqual(['/catalogo']);
  });

  it.each([401, 403, 404, 503])('consulta %i preserva os artefatos anteriores e permite retentar', async status => {
    const consulta = vi.spyOn(api, 'artefatosRecentes').mockResolvedValue([{ projetoId: 1, slug: 'projeto', nome: 'Projeto', artefatos: [pacote] }]);
    try {
      const hook = renderHook(() => useArtefatosDoBoard('token-demo', ''));
      await waitFor(() => expect(hook.result.current.porSlug.get('projeto')).toEqual([pacote]));
      consulta.mockRejectedValue(new ErroDaApi(status, 'Serviço indisponível'));
      act(() => hook.result.current.atualizar());
      await waitFor(() => expect(hook.result.current.erro).not.toBe(''));
      expect(hook.result.current.bloqueado).toBe([401, 403].includes(status));
      expect(hook.result.current.porSlug.get('projeto')).toEqual([pacote]);
      consulta.mockResolvedValue([{ projetoId: 1, slug: 'projeto', nome: 'Projeto', artefatos: [pacote] }]);
      act(() => hook.result.current.atualizar());
      await waitFor(() => expect(hook.result.current.erro).toBe(''));
      hook.unmount();
    } finally { consulta.mockRestore(); }
  });
});

// (artefato-test, item 2) O pedido do projeto: "Depois que eu gero um artefato não consigo gerar mais. A ideia era exibir só o último
// mas poderia gerar mais de um." O painel confia no podeGerarArtefato do retrato (a regra única do host, AndamentoDoArtefato) e não
// decide "em curso" pelo estado — nem o do retrato, nem o da lista de pedidos da API, que guarda o pedido parado como gerando.
describe('(artefato-test, item 2) o painel confia no podeGerarArtefato do retrato', () => {
  const motivoDoParado = 'Sem execução ativa: o comando do executor não está na fila. Pacote na fila do executor.';
  const naFila = { ...resultado, estado: 'gerando', situacao: 'gerando', link: '', validoAte: null, idRemoto: 0,
    detalhe: 'Pacote na fila do executor.', ciclo: { ...resultado.ciclo, estado: 'gerando', etapa: 'fila' } };
  // A lista da API com o pedido que o host deixou parado: ele não grava a projeção, e a API segue com "gerando".
  const paradoNaApi: PedidoDoPacote = { ...pedido, estado: 'em-andamento', resultados: [naFila] };
  const paradoNoRetrato = (pedidoId: string) => ({ ...naFila, estado: 'falhou', etapa: 'fila', detalhe: motivoDoParado, pedidoId });
  const publicadoNoRetrato = (id: number, pedidoId: string) => ({ ...resultado, id, estado: 'publicado', etapa: 'concluido', pedidoId });
  const botao = () => screen.getByRole('button', { name: 'Gerar pacote' });

  it.each(['publicado', 'local-pronto', 'falhou', 'nao-aplicavel'])('com o podeGerarArtefato verdadeiro e o último artefato %s, o Gerar pacote pede o pedido novo, um por vez, e gera mais de um', async estado => {
    const gerar = vi.fn().mockResolvedValue(true);
    const terminado = [{ ...resultado, estado, etapa: 'concluido', pedidoId: 'pedido-a' }];
    const tela = render(<ArtefatosDoCard {...base} gerar={gerar} estados={terminado} pedidos={[{ ...pedido, resultados: [{ ...resultado, estado }] }]} />);
    expect(botao()).toBeEnabled();
    expect(screen.queryByText(/está em andamento/)).not.toBeInTheDocument();
    await userEvent.click(botao());
    expect(gerar).toHaveBeenCalledExactlyOnceWith('projeto', {});
    expect(screen.getByRole('status')).toHaveTextContent('Pedido aceito na fila.');
    // Um por vez: aceito, o segundo clique não sai até o retrato descrever o pedido; em curso, o host publica podeGerarArtefato falso.
    await userEvent.click(botao());
    expect(gerar).toHaveBeenCalledTimes(1);
    tela.rerender(<ArtefatosDoCard {...base} gerar={gerar} capacidade={false}
      estados={[...terminado, { ...publicadoNoRetrato(9, 'pedido-b'), estado: 'enfileirado', etapa: 'fila' }]} />);
    expect(botao()).toBeDisabled();
    expect(screen.getByText('Um pedido deste projeto está em andamento. Aguarde o resultado.')).toBeInTheDocument();
    // Terminado o segundo, o host libera de novo: o terceiro pedido entra.
    tela.rerender(<ArtefatosDoCard {...base} gerar={gerar} estados={[publicadoNoRetrato(9, 'pedido-b'), ...terminado]} />);
    expect(botao()).toBeEnabled();
    await userEvent.click(botao());
    expect(gerar).toHaveBeenCalledTimes(2);
  });

  it('o pedido que a lista da API guarda como gerando não segura o Gerar pacote com o podeGerarArtefato verdadeiro', async () => {
    const gerar = vi.fn().mockResolvedValue(true);
    // O pedido parado antigo, que o retrato já não publica (ele leva os cinco últimos): pela regra própria por estado, o botão
    // ficava desligado para sempre.
    render(<ArtefatosDoCard {...base} gerar={gerar} pedidos={[paradoNaApi]} />);
    expect(botao()).toBeEnabled();
    expect(screen.queryByText(/está em andamento/)).not.toBeInTheDocument();
    await userEvent.click(botao());
    expect(gerar).toHaveBeenCalledExactlyOnceWith('projeto', {});
  });

  it('o pedido parado: a API guarda gerando, o retrato publica falhou com o motivo, e o painel mostra Falhou, o motivo e o Gerar pacote livre', async () => {
    const gerar = vi.fn().mockResolvedValue(true);
    render(<ArtefatosDoCard {...base} gerar={gerar} pedidos={[paradoNaApi]} estados={[paradoNoRetrato('pedido-a')]} />);
    const ultimo = within(screen.getByText('Último pacote').parentElement!);
    const linha = ultimo.getByText(motivoDoParado).closest('.pacote-resultado') as HTMLElement;
    expect(within(linha).getByText('Falhou')).toHaveClass('pacote-selo-erro');
    expect(ultimo.getByText(motivoDoParado)).toHaveClass('pacote-motivo-erro');
    expect(within(linha).getByText('Corrija o motivo informado no host e use Gerar pacote para tentar novamente.')).toBeInTheDocument();
    expect(ultimo.getByText(/· Falhou$/)).toBeInTheDocument();
    expect(ultimo.queryByText('Gerando')).not.toBeInTheDocument();
    expect(botao()).toBeEnabled();
    await userEvent.click(botao());
    expect(gerar).toHaveBeenCalledExactlyOnceWith('projeto', {});
  });

  it('com um resultado parado e outro publicado no mesmo pedido, o pedido aparece como Parcial', () => {
    render(<ArtefatosDoCard {...base} artefatos={[pacote]} estados={[paradoNoRetrato('pedido-a')]}
      pedidos={[{ ...paradoNaApi, resultados: [naFila, { ...resultado, id: 4, repositorio: web }] }]} />);
    const ultimo = within(screen.getByText('Último pacote').parentElement!);
    expect(ultimo.getByText(/· Parcial$/)).toBeInTheDocument();
    expect(ultimo.getByText(motivoDoParado)).toBeInTheDocument();
  });

  it('o falhou que o retrato publica de outro pedido, com o mesmo id, não muda o resultado da API', () => {
    render(<ArtefatosDoCard {...base} pedidos={[paradoNaApi]} estados={[paradoNoRetrato('outro-pedido')]} />);
    const ultimo = within(screen.getByText('Último pacote').parentElement!);
    expect(ultimo.getByText('Gerando')).toBeInTheDocument();
    expect(screen.queryByText(motivoDoParado)).not.toBeInTheDocument();
  });

  it('o pedido que o host aceitou e o retrato ainda não descreve segura o Gerar pacote com o motivo do andamento', async () => {
    const gerar = vi.fn();
    const tela = render(<ArtefatosDoCard {...base} gerar={gerar} esperandoRetrato />);
    expect(botao()).toBeDisabled();
    expect(screen.getByText('Um pedido deste projeto está em andamento. Aguarde o resultado.')).toBeInTheDocument();
    await userEvent.click(botao());
    expect(gerar).not.toHaveBeenCalled();
    tela.rerender(<ArtefatosDoCard {...base} gerar={gerar} esperandoRetrato={false} />);
    expect(botao()).toBeEnabled();
  });

  it('a espera pelo retrato é pela identidade do pedido aceito e tem prazo; o em curso só explica com o podeGerarArtefato não verdadeiro', () => {
    const agora = Date.now();
    const aceito = { id: 'c'.repeat(32), projeto: 'projeto', em: new Date(agora - 5_000).toISOString() };
    const gerando = { ...resultado, estado: 'gerando', etapa: 'fila', pedidoId: aceito.id };
    expect(aguardandoORetrato('projeto', [aceito], [], agora)).toBe(true);
    expect(aguardandoORetrato('projeto', [aceito], [gerando], agora)).toBe(false);
    expect(aguardandoORetrato('projeto', [{ ...aceito, em: new Date(agora - 181_000).toISOString() }], [], agora)).toBe(false);
    expect(aguardandoORetrato('outro', [aceito], [], agora)).toBe(false);
    expect(pedidoEmCursoNoRetrato(false, [gerando])).toBe(true);
    expect(pedidoEmCursoNoRetrato(undefined, [gerando])).toBe(true);
    expect(pedidoEmCursoNoRetrato(true, [gerando])).toBe(false);
    expect(pedidoEmCursoNoRetrato(false, [{ ...gerando, estado: 'falhou' }])).toBe(false);
  });
});
