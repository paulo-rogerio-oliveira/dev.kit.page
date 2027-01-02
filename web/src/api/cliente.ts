import type {
  ArquivoBaixado, CatalogoDisponivel, CatalogoNomeado, CatalogoNovo, CheckoutCriado, ColaboradorResumo, Conta, ConvencaoDaEmpresa, DemonstracaoResumo, EmpresaDoGestor,
  EmpresaNova, EmpresaResumo, EstadoDoGrupo, EventoDoLog, Filtro, GestorCriado, GrupoDeErroDetalhe, GrupoDeErroResumo, Harness, ImportacaoDoBasico,
  ItemDaEmpresa, ItemEditado, ItemEditavel, LoginResponse, MaquinaResumo, Previa, Mensagem, Pagina, PedidoDeDemonstracao, PedidoDeDemonstracaoCriado,
  NivelDeConvencao, PublicacaoDoCatalogo, QualidadeResposta, QuantidadeResposta, RecorteDoLog, RelatorioDePublicacao, ReleaseDoCatalogo, RepositorioDaEmpresa,
  EstadoDoRelato, FiltroDeRelatos, MeuRelato, RelatoDetalhe, RelatoNovo, RelatoRecebido, RelatoResumo,
  AcessosDoDesign, AcessosDoProjeto, PapelDeAcessoAoDesign, ProjetoDeDesign, RoiResposta, UsoDoDesign, UsuarioComSenha,
  UsuarioDaEmpresa, UsuarioEditado, UsuarioNovo, UsuarioResumo, VersaoDoDevKit, Vitrine,
  AnexoDoItem, DefinicaoDeLicenca, DetalheDaLicenca, DiferencasDoItem, EmpresaEditada, EscopoDoItem, HistoricoDoItem, PreviaDeLicenca, TipoDeItem,
  UtilidadeResposta, AssinanteDoItem,
  DetalheDoRecurso, PermissaoDeProvisao, RecursoLiberavel, RecursoProvisionado,
  PeriodicidadeDoPlano, PlanoDoUsuario, PrecoDoPlano, UsuarioDoPlano, VendaDoSite,
  AmbienteDoGateway, ChavePix, Compra, CompraDoAdmin, ConfiguracaoDoCheckout, DadosDeCobranca, SimulacaoDePagamento,
  AssinaturaDoAdmin, CompradorSemPeriodo, EnvioDeEmail, EstadoDoEmail, FiltroDeLeads, Lead, LeadResumo, SituacaoDoEnvio, SituacaoDoLead, TotaisDosLeads,
  AssinaturaDaConta, EnvioDoLink, FormaDeCompra, LinkDeDownload, RenovacaoDoPlano, TrocaDaForma,
  EnvioDaNovidade, Novidade, NovidadePublica,
} from './tipos';
import type { ArtefatosDoProjeto, Projeto, ReferenciaDeProposta } from './projetos';
import { rotaDoTopico, type ConteudoDaDocumentacao, type IndiceDaDocumentacao } from './documentacao';
import type { CiDoRepositorio } from './ciDosRepositorios';
import { recursoDoCicloDosItens } from './cicloDosItens';
import type { ImpactoDaDecisaoDoItem, PedidoDeDecisaoDoItem, RecursosDosProjetos } from './cicloDosItens';
import { origemDaVisita } from '../origem';
import { CABECALHO_DE_DESENHO, CABECALHO_DE_OBRIGACOES, rotaDasObrigacoes, rotaDoDesenho, rotaMatrix } from './matrix';
import type { EnvioDaRule, EnvioDoProduto, ProdutoDoUsuario, ProjetoComProduto, RuleDoProduto, UsoDoProduto } from './produtos';
import type { DecisaoPendente, DispensaDaPendencia, ResponderDecisao, RespostaDaDecisao } from './remoto';
import type { MaquinaRemota, RetratoDaMaquina, ComandoNovo, ComandoRemoto, ConversaRemota, CatalogoDaMaquina } from './remoto';

/** A raiz da API, por variável de ambiente (VITE_API_URL); vazia é a mesma origem. */
export const baseDaApi = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/** (bugs-v9, item 3) Os planos do site, na ordem da API (PlanosV1.Todos): a oferta pública é um recorte deles. */
const PLANOS_DO_SITE: readonly PlanoDoUsuario[] = ['basico', 'pro'];

/** Uma resposta de erro da API, com o status, a mensagem do ProblemDetails e os erros por campo (400 de validação). */
export class ErroDaApi extends Error {
  readonly status: number;
  readonly erros: Record<string, string[]>;
  /** O corpo da resposta como veio — o 409 da publicação (US #461) traz o relatório, e não um ProblemDetails. */
  readonly corpo: unknown;

  constructor(status: number, mensagem: string, erros: Record<string, string[]> = {}, corpo: unknown = null) {
    super(mensagem);
    this.status = status;
    this.erros = erros;
    this.corpo = corpo;
  }
}

/** O texto de uma falha para a tela: os erros por campo do 400, senão o `detail` do ProblemDetails. */
export function mensagemDaFalha(falha: unknown): string {
  const campos = falha instanceof ErroDaApi ? Object.values(falha.erros).flat() : [];
  if (campos.length > 0) return campos.join(' ');
  return falha instanceof Error ? falha.message : 'Falha ao consultar a API.';
}

/** O `codigo` do ProblemDetails, com que a API distingue as recusas de mesmo status (o link vencido do esgotado, por exemplo). */
export function codigoDaFalha(falha: unknown): string | null {
  const corpo = falha instanceof ErroDaApi ? (falha.corpo as { codigo?: unknown } | null) : null;
  return typeof corpo?.codigo === 'string' ? corpo.codigo : null;
}

/**
 * O 5xx SEM `detail` (uma API anterior ao tratamento de erro útil, ou um proxy): no lugar do título genérico do ASP.NET
 * ("An error occurred while processing your request"), a rota que falhou e o código que acha o erro no log.
 */
export function falhaDoServidor(caminho: string, status: number, codigo?: string): string {
  const rota = caminho.split('?')[0];
  return `A API falhou ao processar ${rota} (${status}).${codigo ? ` Código para o log da API: ${codigo}.` : ''}`;
}

interface Opcoes {
  signal?: AbortSignal;
  metodo?: string;
  corpo?: unknown;
  token?: string;
  aceita?: string;
  ultimoEvento?: number;
  cicloDosItens?: boolean;
}

/** A requisição: o 2xx volta como está; o resto vira {@link ErroDaApi} com a mensagem do ProblemDetails. */
async function requisitar(caminho: string, opcoes: Opcoes): Promise<Response> {
  const cabecalhos: Record<string, string> = { Accept: opcoes.aceita ?? 'application/json' };
  if (opcoes.corpo !== undefined) cabecalhos['Content-Type'] = 'application/json';
  if (opcoes.token) cabecalhos.Authorization = `Bearer ${opcoes.token}`;
  if (opcoes.ultimoEvento !== undefined) cabecalhos['Last-Event-ID'] = String(opcoes.ultimoEvento);
  if (opcoes.cicloDosItens) cabecalhos['X-DevKit-Ciclo-Item'] = '1';
  // Matrix: pede o recibo da avaliação, o contrato matrix-v2 e o cadastro com o desenho (matrix-desenho-v1); uma API anterior
  // ignora os cabeçalhos e segue no v1. O Board conhece o cadastro: preserva o que recebe e só o grava com o recurso servido.
  if (caminho.startsWith('/api/matrix')) {
    cabecalhos['X-DevKit-Matrix-Avaliacao'] = '1';
    cabecalhos[CABECALHO_DE_OBRIGACOES] = '1';
    cabecalhos[CABECALHO_DE_DESENHO] = '1';
  }

  const resposta = await fetch(`${baseDaApi}${caminho}`, {
    signal: opcoes.signal,
    method: opcoes.metodo ?? 'GET',
    headers: cabecalhos,
    body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
  });

  if (!resposta.ok) {
    let mensagem = `A API respondeu ${resposta.status}.`;
    let erros: Record<string, string[]> = {};
    let corpo: unknown = null;
    try {
      corpo = await resposta.json();
      const problema = (corpo ?? {}) as { detail?: string; title?: string; errors?: Record<string, string[]>; traceId?: string };
      mensagem = problema.detail ?? (resposta.status >= 500 ? falhaDoServidor(caminho, resposta.status, problema.traceId) : problema.title ?? mensagem);
      erros = problema.errors ?? {};
    } catch {
      // Sem corpo (o 401 do JWT): fica a mensagem padrão.
    }
    throw new ErroDaApi(resposta.status, mensagem, erros, corpo);
  }

  return resposta;
}

async function chamar<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  const resposta = await requisitar(caminho, opcoes);
  // 204 (a exclusão, a reação ao erro): sem corpo.
  if (resposta.status === 204) return undefined as T;
  return (await resposta.json()) as T;
}

/**
 * O nome do arquivo do Content-Disposition (o `filename*` UTF-8 primeiro). A API o expõe ao CORS;
 * sem ele (um proxy que o tira), vale o nome padrão de quem pediu.
 */
export function nomeDoArquivo(disposicao: string | null, padrao: string): string {
  if (!disposicao) return padrao;
  const estendido = /filename\*=UTF-8''([^;]+)/i.exec(disposicao);
  if (estendido) return decodeURIComponent(estendido[1].trim());
  const simples = /filename="?([^";]+)"?/i.exec(disposicao);
  return simples ? simples[1].trim() : padrao;
}

/** Baixa um arquivo da API (a exportação, o dev.kit): o conteúdo e o nome que ela sugeriu. Sem token, o pedido é anônimo. */
async function baixar(caminho: string, token: string | undefined, padrao: string, opcoes: Pick<Opcoes, 'metodo' | 'corpo'> = {}): Promise<ArquivoBaixado> {
  const resposta = await requisitar(caminho, { ...opcoes, token, aceita: '*/*' });
  return { conteudo: await resposta.blob(), nome: nomeDoArquivo(resposta.headers.get('Content-Disposition'), padrao) };
}

function consulta(filtro: Filtro, extra: Record<string, string> = {}): string {
  const parametros = new URLSearchParams({ de: filtro.de, ate: filtro.ate, ...extra });
  if (filtro.maquina !== null) parametros.set('maquina', String(filtro.maquina));
  return parametros.toString();
}

/** Os parâmetros de um recorte, sem os vazios: o que não foi escolhido não vai na URL. */
function preenchidos(valores: Record<string, string | null | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(valores).filter((par): par is [string, string] => !!par[1]?.trim()));
}

const rotaDosAcessos = (recurso: 'design' | 'projeto', projeto: number) =>
  `${recurso === 'design' ? '/api/design/projetos' : '/api/projetos'}/${projeto}/acessos`;

export const api = {
  matrizes: (token: string, signal?: AbortSignal) => chamar<import('./matrix').CabecalhoMatrix[]>('/api/matrix', { token, signal }),
  historicoMatrix: (token: string, alvo: Pick<import('./matrix').CabecalhoMatrix, 'aplicacao' | 'tipo' | 'id'>, signal?: AbortSignal) =>
    chamar<import('./matrix').RevisaoMatrix[]>(rotaMatrix(alvo), { token, signal }),
  editarMatrix: (token: string, edicao: import('./matrix').EdicaoMatrix, aplicar = false) =>
    chamar<import('./matrix').ResultadoMatrix>(`${rotaMatrix(edicao.documento)}?aplicar=${aplicar}`, { token, metodo: 'PUT', corpo: edicao }),
  /** O aceite da obrigação em nome do login do token (matrix-v2); o servidor o compõe a partir do último resultado parcial ou não atendido vigente. */
  aceitarObrigacao: (token: string, alvo: Pick<import('./matrix').CabecalhoMatrix, 'aplicacao' | 'id'>, obrigacao: string, motivo: string, aplicar = false) =>
    chamar<import('./matrix').ResultadoMatrix>(`${rotaDasObrigacoes(alvo, 'obrigacoes', obrigacao, 'aceite')}?aplicar=${aplicar}`,
      { token, metodo: 'POST', corpo: { motivo } }),
  /**
   * O histórico do desenho da matriz (matrix-desenho-v1), vazio quando ainda não há posições. A API anterior não tem a rota (404):
   * é assim que o Board sabe que o recurso não é servido e deixa o desenho só leitura.
   */
  historicoDoDesenho: (token: string, alvo: Pick<import('./matrix').CabecalhoMatrix, 'aplicacao' | 'id'>, signal?: AbortSignal) =>
    chamar<import('./matrix').RevisaoDoDesenhoMatrix[]>(rotaDoDesenho(alvo), { token, signal }),
  /** Grava (ou simula) as posições dos cartões com a versão esperada própria do desenho; 409 na versão vencida. */
  editarDesenho: (token: string, edicao: import('./matrix').EdicaoDoDesenhoMatrix, aplicar = false) =>
    chamar<import('./matrix').ResultadoDoDesenhoMatrix>(`${rotaDoDesenho({ aplicacao: edicao.desenho.aplicacao, id: edicao.desenho.matriz })}?aplicar=${aplicar}`,
      { token, metodo: 'PUT', corpo: edicao }),
  configuracaoDoPush: (token: string, signal?: AbortSignal) =>
    chamar<{ disponivel: boolean; chavePublica: string | null }>('/api/remoto/push', { token, signal }),
  assinarPush: (token: string, corpo: PushSubscriptionJSON) =>
    chamar<{ id: string }>('/api/remoto/push/assinaturas', { token, metodo: 'POST', corpo }),
  assinaturaDoPush: (token: string, id: string, signal?: AbortSignal) =>
    chamar<{ id: string }>(`/api/remoto/push/assinaturas/${encodeURIComponent(id)}`, { token, signal }),
  cancelarPush: (token: string, id: string) =>
    requisitar(`/api/remoto/push/assinaturas/${encodeURIComponent(id)}`, { token, metodo: 'DELETE' }),
  destinoDoPush: (token: string, id: string, signal?: AbortSignal) =>
    chamar<{ maquinaId: string; pendenciaId: string; snapshotId: string }>(`/api/remoto/push/entregas/${encodeURIComponent(id)}`, { token, signal }),
  /** As decisões com as dispensadas no site marcadas (o filtro "Dispensadas" do painel as traz de volta). */
  decisoesRemotas: (token: string, maquina: string, signal?: AbortSignal) =>
    chamar<DecisaoPendente[]>(`/api/remoto/maquinas/${encodeURIComponent(maquina)}/decisoes?dispensadas=true`, { token, signal }),
  /** Fecha o card no site (ou o traz de volta): não vai à máquina e não decide nada. */
  dispensarDecisao: (token: string, maquina: string, pendencia: string, dispensar: boolean) =>
    chamar<DispensaDaPendencia>(`/api/remoto/maquinas/${encodeURIComponent(maquina)}/decisoes/${encodeURIComponent(pendencia)}`,
      { token, metodo: 'POST', corpo: { acao: dispensar ? 'dispensar' : 'restaurar' } }),
  responderDecisao: (token: string, maquina: string, pendencia: string, corpo: ResponderDecisao) =>
    chamar<RespostaDaDecisao>(`/api/remoto/maquinas/${encodeURIComponent(maquina)}/decisoes/${encodeURIComponent(pendencia)}`, { token, metodo: 'POST', corpo }),
  estadoDoSegundoFator: (token: string, signal?: AbortSignal) => chamar<{ ativo: boolean }>('/api/remoto/segundo-fator', { token, signal }),
  prepararSegundoFator: (token: string, senha: string) => chamar<{ chave: string; uri: string; expiraEm: string }>('/api/remoto/segundo-fator/preparar', { token, metodo: 'POST', corpo: { senha } }),
  confirmarSegundoFator: (token: string, codigo: string) => chamar<{ ativo: boolean }>('/api/remoto/segundo-fator/confirmar', { token, metodo: 'POST', corpo: { codigo } }),
  capturaDaDecisao: async (token: string, caminho: string, signal: AbortSignal) =>
    (await requisitar(caminho, { token, signal, aceita: 'image/png' })).blob(),
  conversaRemota: (token: string, maquina: string, signal?: AbortSignal) =>
    chamar<ConversaRemota>(`/api/remoto/maquinas/${encodeURIComponent(maquina)}/conversa`, { token, signal }),
  /** (semana 7) A conversa com o agente de UMA task da máquina: a sessão é o id da execução no retrato. */
  conversaDaTask: (token: string, maquina: string, sessao: string, signal?: AbortSignal) =>
    chamar<ConversaRemota>(`/api/remoto/maquinas/${encodeURIComponent(maquina)}/sessoes/${encodeURIComponent(sessao)}/conversa`, { token, signal }),
  /** A mensagem ao Orquestrador ou o Ligar/Reiniciar do serviço: o MESMO envio idempotente pelo id. */
  enviarComandoRemoto: (token: string, corpo: ComandoNovo, signal?: AbortSignal) =>
    chamar<ComandoRemoto>('/api/remoto/comandos', { token, corpo, metodo: 'POST', signal }),
  comandoRemoto: (token: string, id: string, signal?: AbortSignal) =>
    chamar<ComandoRemoto>(`/api/remoto/comandos/${encodeURIComponent(id)}`, { token, signal }),
  eventosDaConversa: (token: string, maquina: string, ultimoEvento: number, signal: AbortSignal) =>
    requisitar(`/api/remoto/conversa/eventos?maquinaId=${encodeURIComponent(maquina)}`, { token, signal, ultimoEvento, aceita: 'text/event-stream' }),
  maquinasRemotas: (token: string, signal?: AbortSignal) =>
    chamar<MaquinaRemota[]>('/api/remoto/maquinas', { token, signal }),
  /** O "Desvincular": revoga o client credentials do serviço da máquina (204); o token dela deixa de valer na hora. */
  desvincularMaquina: (token: string, maquina: string) =>
    chamar<void>(`/api/remoto/maquinas/${encodeURIComponent(maquina)}/vinculo`, { metodo: 'DELETE', token }),
  retratoRemoto: (token: string, maquina: string, signal?: AbortSignal) =>
    chamar<RetratoDaMaquina>(`/api/remoto/maquinas/${encodeURIComponent(maquina)}/retrato`, { token, signal }),
  /** O último catálogo dos atalhos do chat (o handshake); 404 enquanto a máquina não mandou nenhum. */
  catalogoRemoto: (token: string, maquina: string, signal?: AbortSignal) =>
    chamar<CatalogoDaMaquina>(`/api/remoto/maquinas/${encodeURIComponent(maquina)}/catalogo`, { token, signal }),
  /** (new-sync, item 11) Os produtos do usuário, com as Rules sem o conteúdo; a inativa vem marcada, e não como excluída. */
  produtos: (token: string, signal?: AbortSignal) => chamar<ProdutoDoUsuario[]>('/api/produtos?inativas=true', { token, signal }),
  /** Os projetos de todos os produtos, numa leitura só. */
  usosDosProdutos: (token: string, signal?: AbortSignal) => chamar<UsoDoProduto[]>('/api/produtos/projetos', { token, signal }),
  /** Um produto com o conteúdo das Rules. As excluídas também vêm, com a marca. */
  produto: (token: string, id: number, signal?: AbortSignal) => chamar<ProdutoDoUsuario>(`/api/produtos/${id}?inativas=true`, { token, signal }),
  projetosDoProduto: (token: string, id: number, signal?: AbortSignal) => chamar<ProjetoComProduto[]>(`/api/produtos/${id}/projetos`, { token, signal }),
  /** Grava o produto: cria sem o `id` e altera com ele, na `versao` lida. */
  gravarProduto: (token: string, id: number | null, envio: EnvioDoProduto) =>
    chamar<ProdutoDoUsuario>(id === null ? '/api/produtos' : `/api/produtos/${id}`, { token, metodo: id === null ? 'POST' : 'PUT', corpo: envio }),
  excluirProduto: (token: string, id: number, versao: number, confirmar: boolean) =>
    chamar<unknown>(`/api/produtos/${id}?versao=${versao}&confirmar=${confirmar}`, { token, metodo: 'DELETE' }),
  gravarRule: (token: string, produto: number, rule: number | null, envio: EnvioDaRule) =>
    chamar<RuleDoProduto>(`/api/produtos/${produto}/rules${rule === null ? '' : `/${rule}`}`, { token, metodo: rule === null ? 'POST' : 'PUT', corpo: envio }),
  excluirRule: (token: string, produto: number, rule: number, versao: number) =>
    chamar<unknown>(`/api/produtos/${produto}/rules/${rule}?versao=${versao}`, { token, metodo: 'DELETE' }),
  projetos: (token: string) => chamar<Projeto[]>('/api/projetos', { token, cicloDosItens: true }),
  projeto: (token: string, id: number, signal?: AbortSignal) => chamar<Projeto>(`/api/projetos/${id}`, { token, signal, cicloDosItens: true }),
  resumosDosProjetos: (token: string, signal?: AbortSignal) =>
    chamar<import('./projetos').ResumoDoProjeto[]>('/api/projetos/resumos', { token, signal }),
  editarItemDoProjeto: (token: string, id: number, numero: number, edicao: import('./projetos').EdicaoDoItem, signal?: AbortSignal) =>
    chamar<Projeto>(`/api/projetos/${id}/itens/${numero}`, { token, signal, metodo: 'PUT', corpo: edicao }),
  prontidaoDoProjeto: (token: string, id: number, acao: 'aprovar' | 'disparar', signal?: AbortSignal) =>
    chamar<{ pendencia: string | null }>(`/api/projetos/${id}/prontidao-disparo?acao=${acao}`, { token, signal }),
  recursosDosProjetos: (token: string, signal?: AbortSignal) =>
    chamar<RecursosDosProjetos>('/api/projetos/recursos', { token, signal }),
  /** Leitura compatível para o consumidor humano; não muda a versão nem presume estado aplicado. */
  projetoComCicloDosItens: (token: string, id: number, signal?: AbortSignal) =>
    chamar<Projeto>(`/api/projetos/${id}`, { token, signal, cicloDosItens: true }),
  /** Transporte do contrato do item4. Nenhum comando de confirmar parada ou cálculo de ondas no navegador. */
  decidirItemDoProjeto: async (token: string, projeto: number, numero: number, pedido: PedidoDeDecisaoDoItem, signal?: AbortSignal) => {
    const capacidade = await chamar<RecursosDosProjetos>('/api/projetos/recursos', { token, signal });
    if (!Array.isArray(capacidade?.recursos) || !capacidade.recursos.includes(recursoDoCicloDosItens))
      throw new ErroDaApi(426, `A API não anunciou ${recursoDoCicloDosItens}. Atualize e releia o projeto antes de decidir.`);
    const resposta = await chamar<ImpactoDaDecisaoDoItem>(`/api/projetos/${projeto}/itens/${numero}/decisao`,
      { token, signal, metodo: 'POST', corpo: pedido, cicloDosItens: true });
    if (!resposta || resposta.item !== numero || resposta.projeto?.id !== projeto || resposta.simulacao !== !pedido.aplicar)
      throw new ErroDaApi(409, 'A resposta não corresponde à decisão solicitada. Releia o projeto e o recibo.');
    if (pedido.aplicar) {
      const recibo = resposta.projeto.itens?.find(i => i.numero === numero)?.decisaoHumana;
      if (!recibo || recibo.pedido !== pedido.pedido || recibo.acao !== pedido.acao
        || recibo.motivo !== pedido.motivo.trim() || recibo.confirmacao !== pedido.confirmacao)
        throw new ErroDaApi(409, 'Sem recibo correspondente: aceite da fila não comprova aplicação. Releia antes de repetir.');
    }
    return resposta;
  },
  /** (controle-v4, item 2) Os últimos artefatos de cada projeto visível: o card do Board mostra os links. */
  artefatosRecentes: (token: string, signal?: AbortSignal) => chamar<ArtefatosDoProjeto[]>('/api/projetos/artefatos', { token, signal }),
  artefatosDoProjeto: (token: string, id: number, signal?: AbortSignal) =>
    chamar<import('./projetos').Artefato[]>(`/api/projetos/${id}/artefatos`, { token, signal }),
  pedidoDoPacote: (token: string, id: number, pedido: string, signal?: AbortSignal) =>
    chamar<import('./projetos').PedidoDoPacote>(`/api/projetos/${id}/artefatos/pedidos/${encodeURIComponent(pedido)}`, { token, signal }),
  pedidosDoPacote: (token: string, id: number, signal?: AbortSignal) =>
    chamar<import('./projetos').PedidoDoPacote[]>(`/api/projetos/${id}/artefatos/pedidos?limite=10`, { token, signal }),
  editarSkillDoPacote: (token: string, id: number, versaoEsperada: number, skillDoPacote: string, signal?: AbortSignal) =>
    chamar<Projeto>(`/api/projetos/${id}/skill-do-pacote`, { token, signal, metodo: 'PUT', corpo: { versaoEsperada, skillDoPacote } }),
  editarConfiguracaoDoPacote: (token: string, id: number, versaoEsperada: number, configuracaoDoPacote: 'Debug' | 'Release', signal?: AbortSignal) =>
    chamar<Projeto>(`/api/projetos/${id}/configuracao-do-pacote`, { token, signal, metodo: 'PUT', corpo: { versaoEsperada, configuracaoDoPacote } }),
  login: (login: string, senha: string) =>
    chamar<LoginResponse>('/api/auth/login', { metodo: 'POST', corpo: { login, senha } }),

  /** O estado da prévia (projeto previa-completa): a API em modo demonstração devolve as contas da semente. */
  previa: (signal?: AbortSignal) => chamar<Previa>('/api/previa', { signal }),

  trocarSenha: (token: string, senhaAtual: string, novaSenha: string) =>
    chamar<LoginResponse>('/api/auth/trocar-senha', { metodo: 'POST', corpo: { senhaAtual, novaSenha }, token }),

  maquinas: (token: string) => chamar<MaquinaResumo[]>('/api/dashboard/maquinas', { token }),

  quantidade: (token: string, filtro: Filtro) =>
    chamar<QuantidadeResposta>(`/api/dashboard/quantidade?${consulta(filtro)}`, { token }),

  qualidade: (token: string, filtro: Filtro) =>
    chamar<QualidadeResposta>(`/api/dashboard/qualidade?${consulta(filtro)}`, { token }),

  // O recorte (tipo, detalhe e harness da sessão) lista uma a uma as falhas que a qualidade só conta.
  eventos: (token: string, filtro: Filtro, pagina: number, tamanho = 20, recorte: RecorteDoLog = {}) =>
    chamar<Pagina<EventoDoLog>>(
      `/api/dashboard/eventos?${consulta(filtro, { pagina: String(pagina), tamanho: String(tamanho), ...preenchidos({ ...recorte }) })}`,
      { token },
    ),

  // O ROI por work item (US #387): a foto mais recente de cada (máquina, item) no período.
  roi: (token: string, filtro: Filtro) =>
    chamar<RoiResposta>(`/api/dashboard/roi?${consulta(filtro)}`, { token }),

  pedirDemonstracao: (pedido: PedidoDeDemonstracao) =>
    chamar<PedidoDeDemonstracaoCriado>('/api/demonstracoes', { metodo: 'POST', corpo: { ...pedido, origem: origemDaVisita() } }),

  demonstracoes: (token: string, pagina: number, tamanho = 10) =>
    chamar<Pagina<DemonstracaoResumo>>(`/api/dashboard/demonstracoes?${new URLSearchParams({ pagina: String(pagina), tamanho: String(tamanho) })}`, { token }),

  excluirDemonstracao: (token: string, id: number) =>
    chamar<void>(`/api/dashboard/demonstracoes/${id}`, { metodo: 'DELETE', token }),

  // As exceções não classificadas (US #381).
  // O harness deixa só as falhas de turno daquele CLI (as exceções do app não têm harness).
  erros: (token: string, filtro: Filtro, pagina: number, tamanho = 10, harness: Harness | null = null) =>
    chamar<Pagina<GrupoDeErroResumo>>(
      `/api/dashboard/erros?${consulta(filtro, { pagina: String(pagina), tamanho: String(tamanho), ...preenchidos({ harness }) })}`,
      { token },
    ),

  erro: (token: string, id: number, filtro: Filtro) =>
    chamar<GrupoDeErroDetalhe>(`/api/dashboard/erros/${id}?${new URLSearchParams({ de: filtro.de, ate: filtro.ate })}`, { token }),

  alterarEstado: (token: string, id: number, estado: Exclude<EstadoDoGrupo, 'Regrediu'>, versao: string | null = null) =>
    chamar<void>(`/api/dashboard/erros/${id}/estado`, { metodo: 'PUT', corpo: { estado, versao }, token }),

  exportarErro: (token: string, id: number, filtro: Filtro) =>
    baixar(`/api/dashboard/erros/${id}/exportar?${new URLSearchParams({ de: filtro.de, ate: filtro.ate })}`, token, `excecao-${id}.json`),

  // O plano empresarial (US #381).
  colaboradores: (token: string) => chamar<ColaboradorResumo[]>('/api/dashboard/colaboradores', { token }),

  exportar: (token: string, filtro: Filtro, formato: 'csv' | 'json' = 'csv') =>
    baixar(`/api/dashboard/exportar?${consulta(filtro, { formato })}`, token, `uso-dos-colaboradores.${formato}`),

  empresas: (token: string) => chamar<EmpresaResumo[]>('/api/empresas', { token }),

  criarEmpresa: (token: string, empresa: EmpresaNova) =>
    chamar<EmpresaResumo>('/api/empresas', { metodo: 'POST', corpo: empresa, token }),

  convidarGestor: (token: string, empresa: number, login: string) =>
    chamar<GestorCriado>(`/api/empresas/${empresa}/gestores`, { metodo: 'POST', corpo: { login }, token }),

  // A versão do dev.kit (US #405): a última é anônima (os clientes antigos leem o campo). O zip EXIGE o login desde o
  // new-direction (item 8), que reverte o download anônimo da US #425.
  ultimaVersao: () => chamar<VersaoDoDevKit>('/api/versoes/ultima'),

  // O zip da última versão pelo alias permanente (US #467), baixado COM o token da sessão (new-direction, item 8): um link
  // direto para a rota não levaria o Bearer, então o conteúdo vem pelo fetch e o salvarArquivo o entrega ao navegador.
  baixarDevKit: (token: string) => baixar('/api/versoes/ultima/download', token, 'devkit.zip'),

  // O download do teste pelo link do e-mail (assinaturas-e-leads, item 4). O token vai no corpo, nunca no endereço: abrir só
  // confere o link, e o que gasta um download é o /download.
  pedirLinkDeDownload: (token: string) => chamar<EnvioDoLink>('/api/versoes/link', { metodo: 'POST', token }),
  abrirLinkDeDownload: (link: string, signal?: AbortSignal) =>
    chamar<LinkDeDownload>('/api/versoes/link/abrir', { metodo: 'POST', corpo: { token: link }, signal }),
  baixarPeloLink: (link: string) => baixar('/api/versoes/link/download', undefined, 'devkit.zip', { metodo: 'POST', corpo: { token: link } }),
  reenviarLinkDeDownload: (link: string) => chamar<Mensagem>('/api/versoes/link/reenviar', { metodo: 'POST', corpo: { token: link } }),

  // O cadastro curto de quem quer testar (new-direction, item 8): nome e e-mail; o link de download vai por e-mail, e a
  // resposta é a mesma exista ou não o e-mail.
  cadastrar: (nome: string, email: string, aceite: boolean) =>
    chamar<Mensagem>('/api/conta/cadastro', { metodo: 'POST', corpo: { nome, email, aceite, origem: origemDaVisita() } }),

  // O catálogo (US #425): a vitrine pública do básico e o catálogo da empresa.
  vitrine: () => chamar<Vitrine>('/api/catalogo/base/vitrine'),

  // Os catálogos nomeados (US #461) — só o admin, menos o /meus. O slug vai codificado: é texto do admin.
  catalogos: (token: string) => chamar<CatalogoNomeado[]>('/api/catalogos', { token }),

  importarCatalogo: (token: string, pedido: { catalogo: CatalogoNovo; arquivos?: { caminho: string; conteudo: string }[]; repositorio?: string; referencia?: string; pasta?: string }) =>
    chamar<{ catalogo: CatalogoNomeado; skills: number; rules: number; fluxos: number }>('/api/catalogos/importar', { metodo: 'POST', corpo: pedido, token }),

  criarCatalogo: (token: string, catalogo: CatalogoNovo) =>
    chamar<CatalogoNomeado>('/api/catalogos', { metodo: 'POST', corpo: catalogo, token }),

  editarCatalogo: (token: string, slug: string, nome: string, descricao: string) =>
    chamar<CatalogoNomeado>(`/api/catalogos/${encodeURIComponent(slug)}`, { metodo: 'PUT', corpo: { nome, descricao }, token }),

  excluirCatalogo: (token: string, slug: string) =>
    chamar<void>(`/api/catalogos/${encodeURIComponent(slug)}`, { metodo: 'DELETE', token }),

  relacionarEmpresa: (token: string, slug: string, empresaId: number) =>
    chamar<CatalogoNomeado>(`/api/catalogos/${encodeURIComponent(slug)}/empresas`, { metodo: 'POST', corpo: { empresaId }, token }),

  desrelacionarEmpresa: (token: string, slug: string, empresaId: number) =>
    chamar<CatalogoNomeado>(`/api/catalogos/${encodeURIComponent(slug)}/empresas/${empresaId}`, { metodo: 'DELETE', token }),

  itensDoCatalogo: (token: string, slug: string) =>
    chamar<ItemEditavel[]>(`/api/catalogos/${encodeURIComponent(slug)}/itens`, { token }),

  itemDoCatalogo: (token: string, slug: string, id: number) =>
    chamar<ItemEditavel>(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}`, { token }),

  criarItem: (token: string, slug: string, item: ItemEditado) =>
    chamar<ItemEditavel>(`/api/catalogos/${encodeURIComponent(slug)}/itens`, { metodo: 'POST', corpo: item, token }),

  editarItem: (token: string, slug: string, id: number, item: ItemEditado) =>
    chamar<ItemEditavel>(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}`, { metodo: 'PUT', corpo: item, token }),

  // O item nunca publicado some (204, sem corpo); o publicado vira 'retirada-pendente'.
  retirarDoCatalogo: (token: string, slug: string, id: number) =>
    chamar<ItemEditavel | undefined>(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}`, { metodo: 'DELETE', token }),

  conferirPublicacao: (token: string, slug: string, minDevKit: number | null = null) =>
    chamar<RelatorioDePublicacao>(
      `/api/catalogos/${encodeURIComponent(slug)}/publicacao${minDevKit === null ? '' : `?${new URLSearchParams({ minDevKit: String(minDevKit) })}`}`,
      { token },
    ),

  // O 409 traz o RelatorioDePublicacao no corpo (ErroDaApi.corpo), e não um ProblemDetails.
  publicarCatalogo: (token: string, slug: string, minDevKit: number | null = null) =>
    chamar<PublicacaoDoCatalogo>(`/api/catalogos/${encodeURIComponent(slug)}/publicar`, {
      metodo: 'POST', corpo: minDevKit === null ? {} : { minDevKit }, token,
    }),

  importarBasico: (token: string) => chamar<ImportacaoDoBasico>('/api/catalogos/basico/importar', { metodo: 'POST', token }),

  catalogosMeus: (token?: string) => chamar<CatalogoDisponivel[]>('/api/catalogos/meus', { token }),

  // As releases de um catálogo (a aba Releases): a lista, o manifesto de uma e o zip — este por fetch e blob,
  // porque a rota é autenticada e um link direto não levaria o token.
  releasesDoCatalogo: (token: string, slug: string) =>
    chamar<ReleaseDoCatalogo[]>(`/api/catalogos/${encodeURIComponent(slug)}/releases`, { token }),

  manifestoDaRelease: (token: string, slug: string, versao: number) =>
    chamar<unknown>(`/api/catalogos/${encodeURIComponent(slug)}/releases/${versao}/manifesto`, { token }),

  baixarRelease: (token: string, slug: string, release: ReleaseDoCatalogo) =>
    baixar(`/api/catalogos/${encodeURIComponent(slug)}/releases/${release.versao}/download`, token, `${release.tag}.zip`),

  catalogoDaEmpresa: (token: string) => chamar<ItemDaEmpresa[]>('/api/catalogo/empresa', { token }),

  assinantesDoItem: (token: string, id: number, pagina = 1) =>
    chamar<Pagina<AssinanteDoItem>>(`/api/catalogo/empresa/${id}/assinantes?pagina=${pagina}&tamanho=20`, { token }),

  retirarItem: (token: string, id: number) => chamar<ItemDaEmpresa>(`/api/catalogo/empresa/${id}`, { metodo: 'DELETE', token }),

  // A conta do dev (US #425): adesão, link e senha são anônimos; a conta e a empresa do gestor, não.
  aderir: (codigo: string, email: string, nome: string) =>
    chamar<Mensagem>('/api/conta/adesao', { metodo: 'POST', corpo: { codigo, email, nome } }),

  pedirLink: (email: string) => chamar<Mensagem>('/api/conta/link', { metodo: 'POST', corpo: { email } }),

  definirSenha: (token: string, novaSenha: string) =>
    chamar<void>('/api/conta/definir-senha', { metodo: 'POST', corpo: { token, novaSenha } }),

  conta: (token: string) => chamar<Conta>('/api/conta', { token }),

  empresaDoGestor: (token: string) => chamar<EmpresaDoGestor>('/api/empresa', { token }),

  usuariosDaEmpresa: (token: string) => chamar<UsuarioDaEmpresa[]>('/api/empresa/usuarios', { token }),

  bloquearNaEmpresa: (token: string, id: number, bloqueado: boolean) =>
    chamar<UsuarioDaEmpresa>(`/api/empresa/usuarios/${id}/bloqueio`, { metodo: 'PUT', corpo: { bloqueado }, token }),

  novoCodigo: (token: string) => chamar<{ codigoDeAdesao: string }>('/api/empresa/codigo', { metodo: 'POST', token }),

  politicaDaEmpresa: (token: string, loginObrigatorio: boolean | null) =>
    chamar<EmpresaDoGestor>('/api/empresa/politica', { metodo: 'PUT', corpo: { loginObrigatorio }, token }),

  // O que a empresa compartilha com o dev.kit (US #491): o catálogo de repositórios e as convenções — do gestor e do dev.
  repositoriosDaEmpresa: (token: string) => chamar<RepositorioDaEmpresa[]>('/api/empresa/repositorios', { token }),
  /** O CI que vale em cada repositório (só leitura). Nulo na API que não o tem: a rota ausente (404) ou a base sem a tabela (503). */
  ciDosRepositorios: (token: string) => chamar<CiDoRepositorio[]>('/api/repositorios/ci', { token }).catch(falha => {
    if (falha instanceof ErroDaApi && (falha.status === 404 || falha.status === 503)) return null;
    throw falha;
  }),

  gravarRepositorio: (token: string, origem: string, descricao: string) =>
    chamar<RepositorioDaEmpresa>('/api/empresa/repositorios', { metodo: 'POST', corpo: { origem, descricao }, token }),

  removerRepositorio: (token: string, origem: string) =>
    chamar<RepositorioDaEmpresa>(`/api/empresa/repositorios?origem=${encodeURIComponent(origem)}`, { metodo: 'DELETE', token }),

  convencoesDaEmpresa: (token: string) => chamar<ConvencaoDaEmpresa[]>('/api/empresa/convencoes/todas', { token }),

  /** Grava a convenção no nível; valor vazio apaga. */
  gravarConvencao: (token: string, nivel: NivelDeConvencao, chave: string, valor: string, time: string) =>
    chamar<ConvencaoDaEmpresa>('/api/empresa/convencoes', { metodo: 'PUT', corpo: { nivel, chave, valor, time }, token }),

  // O contexto por nível (US #550): as chaves contexto.<tema> das mesmas convenções. As de quem consulta (a da empresa
  // e a dele — o que o dev.kit lê sem time) e as equipes conhecidas.
  // Com ?origem=todas (US #663): as regras e as sugestões dos agentes, cada uma com o id, a origem e a versão.
  minhasConvencoes: (token: string) => chamar<ConvencaoDaEmpresa[]>('/api/empresa/convencoes?origem=todas', { token }),

  // A sugestão do agente (US #663): promover a regra (com a versão lida; outra é 409) e descartar.
  promoverContexto: (token: string, id: number, versaoEsperada: number | null | undefined) =>
    chamar<ConvencaoDaEmpresa>(`/api/empresa/contexto/${id}/promover`, { metodo: 'POST', corpo: { versaoEsperada: versaoEsperada ?? null }, token }),

  descartarContexto: (token: string, id: number) =>
    chamar<ConvencaoDaEmpresa>(`/api/empresa/contexto/${id}`, { metodo: 'DELETE', token }),

  equipesDaEmpresa: (token: string) => chamar<string[]>('/api/empresa/equipes', { token }),

  // O admin geral numa empresa (sem empresa no token, ele fica fora de /api/empresa/*): todos os níveis, inclusive o de
  // um usuário, pelo login.
  convencoesDaEmpresaDoAdmin: (token: string, empresa: number) =>
    chamar<ConvencaoDaEmpresa[]>(`/api/empresas/${empresa}/convencoes/todas`, { token }),

  equipesDaEmpresaDoAdmin: (token: string, empresa: number) => chamar<string[]>(`/api/empresas/${empresa}/equipes`, { token }),

  gravarConvencaoDoAdmin: (token: string, empresa: number, nivel: NivelDeConvencao, chave: string, valor: string, time: string, usuario: string) =>
    chamar<ConvencaoDaEmpresa>(`/api/empresas/${empresa}/convencoes`, { metodo: 'PUT', corpo: { nivel, chave, valor, time, usuario }, token }),

  promoverContextoDoAdmin: (token: string, empresa: number, id: number, versaoEsperada: number | null | undefined) =>
    chamar<ConvencaoDaEmpresa>(`/api/empresas/${empresa}/contexto/${id}/promover`, { metodo: 'POST', corpo: { versaoEsperada: versaoEsperada ?? null }, token }),

  descartarContextoDoAdmin: (token: string, empresa: number, id: number) =>
    chamar<ConvencaoDaEmpresa>(`/api/empresas/${empresa}/contexto/${id}`, { metodo: 'DELETE', token }),

  // A compra individual (US #425): o checkout leva ao gateway (ou ao simulado, sem gateway configurado).
  // (projeto sync) O plano (basico | pro) e a periodicidade: o valor cobrado é o gravado pelo admin, nunca um do site.
  // (pagamento-asaas) Os dados de cobrança: o CPF/CNPJ, o telefone e a forma vão só quando preenchidos — o checkout simulado
  // de antes recebe o mesmo corpo de sempre.
  checkout: (email: string, nome: string, plano: string, periodicidade?: PeriodicidadeDoPlano, cobranca: DadosDeCobranca = {}) =>
    chamar<CheckoutCriado>('/api/pagamentos/checkout', { metodo: 'POST', corpo: {
      email, nome, plano, ...(periodicidade ? { periodicidade } : {}), ...preenchidos({ ...cobranca }), origem: origemDaVisita(),
    } }),

  // (pagamento-asaas) O que a página /comprar mostra e a situação da compra (o polling): anônimas.
  configuracaoDoCheckout: (signal?: AbortSignal) => chamar<ConfiguracaoDoCheckout>('/api/pagamentos/configuracao', { signal }),
  compra: (codigo: string, signal?: AbortSignal) => chamar<Compra>(`/api/pagamentos/compras/${encodeURIComponent(codigo)}`, { signal }),
  /** O e-mail da compra paga, de novo: a resposta é a mesma para qualquer código. */
  reenviarEmailDaCompra: (codigo: string) => chamar<Mensagem>(`/api/pagamentos/compras/${encodeURIComponent(codigo)}/reenviar-email`, { metodo: 'POST' }),

  // (assinaturas-e-leads) A renovação pelo Pix, pelo link do e-mail: o token vai no corpo. Abrir de novo depois do vencimento gera outra cobrança.
  abrirRenovacao: (link: string, signal?: AbortSignal) =>
    chamar<RenovacaoDoPlano>('/api/pagamentos/renovacao/abrir', { metodo: 'POST', corpo: { token: link }, signal }),

  // (assinaturas-e-leads, item 7) A assinatura de quem está logado: a API a acha pelo token, e nenhuma rota recebe o número dela.
  cancelarAssinatura: (token: string, motivo: string) =>
    chamar<AssinaturaDaConta>('/api/conta/assinatura/cancelar', { metodo: 'POST', corpo: motivo ? { motivo } : {}, token }),
  /** O Pix do período, sem o link do e-mail: a mesma cobrança enquanto ela valer. */
  renovarAssinatura: (token: string, signal?: AbortSignal) =>
    chamar<RenovacaoDoPlano>('/api/conta/assinatura/renovar', { metodo: 'POST', token, signal }),
  /** Para o Pix, a resposta já vem trocada; para o cartão, com a `troca` aberta e a página do Asaas. */
  trocarFormaDePagamento: (token: string, forma: FormaDeCompra) =>
    chamar<AssinaturaDaConta>('/api/conta/assinatura/troca', { metodo: 'POST', corpo: { forma }, token }),
  /** A última troca, em qualquer situação. */
  trocaDaForma: (token: string, signal?: AbortSignal) => chamar<TrocaDaForma>('/api/conta/assinatura/troca', { token, signal }),
  desistirDaTroca: (token: string) => chamar<AssinaturaDaConta>('/api/conta/assinatura/troca/desistir', { metodo: 'POST', token }),

  // (pagamento-asaas) O admin Pagamentos (PoliticaAdmin): o ambiente sem a chave, as chaves Pix, as compras e a simulação no sandbox.
  ambienteDoGateway: (token: string) => chamar<AmbienteDoGateway>('/api/admin/pagamentos', { token }),
  chavesPix: (token: string) => chamar<{ chaves: ChavePix[] }>('/api/admin/pagamentos/chaves-pix', { token }).then((r) => r.chaves ?? []),
  criarChavePix: (token: string) => chamar<ChavePix>('/api/admin/pagamentos/chaves-pix', { metodo: 'POST', token }),
  comprasDoAdmin: (token: string) => chamar<CompraDoAdmin[]>('/api/admin/pagamentos/compras', { token }),
  assinaturasDoAdmin: (token: string) => chamar<AssinaturaDoAdmin[]>('/api/admin/pagamentos/assinaturas', { token }),
  compradoresSemPeriodo: (token: string) => chamar<CompradorSemPeriodo[]>('/api/planos/sem-periodo', { token }),
  simularPagamento: (token: string, codigo: string) =>
    chamar<SimulacaoDePagamento>(`/api/admin/pagamentos/compras/${encodeURIComponent(codigo)}/simular`, { metodo: 'POST', token }),

  // (assinaturas-e-leads, item 8) Os leads e o envio de e-mail — só do admin.
  leads: (token: string, filtro: FiltroDeLeads, pagina: number, tamanho = 20) =>
    chamar<Pagina<LeadResumo>>(`/api/admin/leads?${new URLSearchParams({ ...preenchidos({ ...filtro }), pagina: String(pagina), tamanho: String(tamanho) })}`, { token }),
  /** Os totais ignoram o filtro de etapa: contam quem CHEGOU a cada uma. */
  totaisDosLeads: (token: string, { situacao, origem, de, ate }: FiltroDeLeads) =>
    chamar<TotaisDosLeads>(`/api/admin/leads/totais?${new URLSearchParams(preenchidos({ situacao, origem, de, ate }))}`, { token }),
  lead: (token: string, id: number) => chamar<Lead>(`/api/admin/leads/${id}`, { token }),
  alterarLead: (token: string, id: number, mudanca: { situacao: SituacaoDoLead; anotacao: string }) =>
    chamar<Lead>(`/api/admin/leads/${id}`, { metodo: 'PUT', corpo: mudanca, token }),
  excluirLead: (token: string, id: number) => chamar<void>(`/api/admin/leads/${id}`, { metodo: 'DELETE', token }),
  exportarLeads: (token: string, filtro: FiltroDeLeads) =>
    baixar(`/api/admin/leads/exportar?${new URLSearchParams(preenchidos({ ...filtro }))}`, token, 'leads.csv'),
  estadoDoEmail: (token: string, situacao: SituacaoDoEnvio | '', pagina: number, tamanho = 20) =>
    chamar<EstadoDoEmail>(`/api/admin/email?${new URLSearchParams({ ...preenchidos({ situacao }), pagina: String(pagina), tamanho: String(tamanho) })}`, { token }),
  /** `para` só para o admin sem e-mail cadastrado; o teste dos outros vai para o e-mail deles. */
  testarEmail: (token: string, para?: string) => chamar<EnvioDeEmail>('/api/admin/email/teste', { metodo: 'POST', corpo: para ? { para } : {}, token }),
  reenviarEmail: (token: string, id: number) => chamar<EnvioDeEmail>(`/api/admin/email/envios/${id}/reenviar`, { metodo: 'POST', token }),

  // (termos, itens 4 e 5) As novidades por versão: o site lê as visíveis, sem login; o cadastro é só do admin.
  novidades: (signal?: AbortSignal) => chamar<NovidadePublica[]>('/api/novidades', { signal }),
  novidadesDoAdmin: (token: string, signal?: AbortSignal) => chamar<Novidade[]>('/api/admin/novidades', { token, signal }),
  criarNovidade: (token: string, envio: EnvioDaNovidade) => chamar<Novidade>('/api/admin/novidades', { metodo: 'POST', corpo: envio, token }),
  alterarNovidade: (token: string, id: number, envio: EnvioDaNovidade) =>
    chamar<Novidade>(`/api/admin/novidades/${id}`, { metodo: 'PUT', corpo: envio, token }),
  excluirNovidade: (token: string, id: number, revisao: number) =>
    chamar<Novidade>(`/api/admin/novidades/${id}?revisao=${revisao}`, { metodo: 'DELETE', token }),

  // Os planos Básico e Pro (projeto sync): os preços são públicos (a landing, a compra, a conta e o cartão do recurso Pro);
  // a lista dos usuários, a troca de plano e a gravação dos preços são do admin (403 para o gestor e o usuário).
  precosDosPlanos: (token?: string, signal?: AbortSignal) =>
    chamar<{ precos: PrecoDoPlano[] }>('/api/planos/precos', { token, signal }).then((r) => r.precos ?? []),
  /**
   * (bugs-v9, item 3) Os preços e os planos à venda, na mesma leitura pública: sem o campo (a API anterior) ou com ele vazio,
   * todos — a API confere de novo na compra.
   */
  ofertaDosPlanos: (signal?: AbortSignal) =>
    chamar<{ precos: PrecoDoPlano[]; aVenda?: string[] | null }>('/api/planos/precos', { signal }).then((r) => {
      const aVenda = PLANOS_DO_SITE.filter((p) => r.aVenda?.includes(p));
      return { precos: r.precos ?? [], aVenda: aVenda.length > 0 ? aVenda : [...PLANOS_DO_SITE] };
    }),
  // (bugs-v9, item 3) A Venda no site (PoliticaAdmin): os planos e as formas ligados; ao menos um de cada.
  vendaDoSite: (token: string) => chamar<VendaDoSite>('/api/planos/venda', { token }),
  gravarVendaDoSite: (token: string, venda: { planos: PlanoDoUsuario[]; formas: FormaDeCompra[] }) =>
    chamar<VendaDoSite>('/api/planos/venda', { metodo: 'PUT', corpo: venda, token }),
  usuariosDosPlanos: (token: string) => chamar<UsuarioDoPlano[]>('/api/planos', { token }),
  alterarPlano: (token: string, usuario: number, plano: PlanoDoUsuario) =>
    chamar<UsuarioDoPlano>(`/api/usuarios/${usuario}/plano`, { metodo: 'PUT', corpo: { plano }, token }),
  alterarPrecos: (token: string, precos: { plano: PlanoDoUsuario; periodicidade: PeriodicidadeDoPlano; valor: number }[]) =>
    chamar<{ precos: PrecoDoPlano[] }>('/api/planos/precos', { metodo: 'PUT', corpo: { precos }, token }).then((r) => r.precos ?? []),

  // A documentação por tópico (new-direction, item 6): só com login; o tópico fora do índice é 404.
  indiceDaDocumentacao: (token: string, signal?: AbortSignal) =>
    chamar<IndiceDaDocumentacao>('/api/docs/indice', { token, signal }),
  topicoDaDocumentacao: (token: string, id: string, signal?: AbortSignal) =>
    chamar<ConteudoDaDocumentacao>(rotaDoTopico(id), { token, signal }),

  // Os relatos (US #602): quem está logado relata e acompanha os seus; a gestão é do admin geral (todos) e do gestor (os
  // da empresa dele) — o dev recebe 403, e o relato de outra empresa é 404. O filtro de empresa só vale para o admin.
  relatar: (token: string, relato: RelatoNovo) =>
    chamar<RelatoRecebido>('/api/relatos', { metodo: 'POST', corpo: relato, token }),

  meusRelatos: (token: string) => chamar<MeuRelato[]>('/api/relatos/meus', { token }),

  relatos: (token: string, filtro: FiltroDeRelatos, pagina: number, tamanho = 20) =>
    chamar<Pagina<RelatoResumo>>(`/api/relatos?${new URLSearchParams({
      ...preenchidos({
        estado: filtro.estado, categoria: filtro.categoria, empresa: filtro.empresa === null ? null : String(filtro.empresa), de: filtro.de, ate: filtro.ate,
      }),
      pagina: String(pagina), tamanho: String(tamanho),
    })}`, { token }),

  relato: (token: string, id: number) => chamar<RelatoDetalhe>(`/api/relatos/${id}`, { token }),

  alterarEstadoDoRelato: (token: string, id: number, estado: EstadoDoRelato) =>
    chamar<RelatoDetalhe>(`/api/relatos/${id}/estado`, { metodo: 'PATCH', corpo: { estado }, token }),

  responderRelato: (token: string, id: number, texto: string) =>
    chamar<RelatoDetalhe>(`/api/relatos/${id}/resposta`, { metodo: 'POST', corpo: { texto }, token }),

  // O design compartilhado (US #669): os projetos visíveis (com ou sem empresa), o uso do teto, e a imagem de cada versão
  // pelo link estável — por fetch e blob, porque a rota é autenticada e um <img src> não levaria o token.
  projetosDeDesign: (token: string) => chamar<ProjetoDeDesign[]>('/api/design/projetos', { token }),

  /** (projeto visual · item 5) Só os projetos, as telas e as versões que as propostas fixadas num plano pedem. */
  propostasDeDesign: (token: string, referencias: ReferenciaDeProposta[]) =>
    chamar<ProjetoDeDesign[]>('/api/design/propostas', { token, metodo: 'POST', corpo: { referencias } }),

  projetoDeDesign: (token: string, id: number) => chamar<ProjetoDeDesign>(`/api/design/projetos/${id}`, { token }),

  usoDoDesign: (token: string) => chamar<UsoDoDesign>('/api/design/uso', { token }),

  imagemDeDesign: async (token: string, link: string) => (await requisitar(link, { token, aceita: 'image/png' })).blob(),

  apagarVersaoDeDesign: (token: string, link: string) => chamar<unknown>(link, { metodo: 'DELETE', token }),

  acessosDoRecurso: (token: string, recurso: 'design' | 'projeto', projeto: number) =>
    chamar<AcessosDoDesign | AcessosDoProjeto>(rotaDosAcessos(recurso, projeto), { token }),
  concederAcessoAoRecurso: (token: string, recurso: 'design' | 'projeto', projeto: number, usuario: string, papel: PapelDeAcessoAoDesign) =>
    chamar<AcessosDoDesign | AcessosDoProjeto>(rotaDosAcessos(recurso, projeto), { metodo: 'POST', corpo: { usuario, papel }, token }),
  alterarPapelNoRecurso: (token: string, recurso: 'design' | 'projeto', projeto: number, usuario: number, papel: PapelDeAcessoAoDesign) =>
    chamar<AcessosDoDesign | AcessosDoProjeto>(`${rotaDosAcessos(recurso, projeto)}/${usuario}`, { metodo: 'PUT', corpo: { papel }, token }),
  removerAcessoAoRecurso: (token: string, recurso: 'design' | 'projeto', projeto: number, usuario: number) =>
    chamar<AcessosDoDesign | AcessosDoProjeto>(`${rotaDosAcessos(recurso, projeto)}/${usuario}`, { metodo: 'DELETE', token }),

  // O acesso ao projeto de design: quem tem acesso lê; só o dono concede (leitor ou editor), muda o papel e remove.
  acessosDoDesign: (token: string, projeto: number) => chamar<AcessosDoDesign>(`/api/design/projetos/${projeto}/acessos`, { token }),

  concederAcessoAoDesign: (token: string, projeto: number, usuario: string, papel: PapelDeAcessoAoDesign) =>
    chamar<AcessosDoDesign>(`/api/design/projetos/${projeto}/acessos`, { metodo: 'POST', corpo: { usuario, papel }, token }),

  alterarPapelNoDesign: (token: string, projeto: number, usuario: number, papel: PapelDeAcessoAoDesign) =>
    chamar<AcessosDoDesign>(`/api/design/projetos/${projeto}/acessos/${usuario}`, { metodo: 'PUT', corpo: { papel }, token }),

  removerAcessoAoDesign: (token: string, projeto: number, usuario: number) =>
    chamar<AcessosDoDesign>(`/api/design/projetos/${projeto}/acessos/${usuario}`, { metodo: 'DELETE', token }),

  // A gestão de usuários (US #405) — só o admin.
  usuarios: (token: string) => chamar<UsuarioResumo[]>('/api/usuarios', { token }),

  criarUsuario: (token: string, usuario: UsuarioNovo) =>
    chamar<UsuarioComSenha>('/api/usuarios', { metodo: 'POST', corpo: usuario, token }),

  editarUsuario: (token: string, id: number, edicao: UsuarioEditado) =>
    chamar<UsuarioResumo>(`/api/usuarios/${id}`, { metodo: 'PUT', corpo: edicao, token }),

  bloquearUsuario: (token: string, id: number, bloqueado: boolean) =>
    chamar<UsuarioResumo>(`/api/usuarios/${id}/bloqueio`, { metodo: 'PUT', corpo: { bloqueado }, token }),

  redefinirSenha: (token: string, id: number) =>
    chamar<UsuarioComSenha>(`/api/usuarios/${id}/senha`, { metodo: 'POST', token }),

  // Liberar a provisão pede a fila do usuário na hora; retirar só a remove com `removerFila` (remote-control-v3, item 5).
  liberarRecurso: (token: string, id: number, recurso: RecursoLiberavel, liberado: boolean, removerFila = false) =>
    chamar<UsuarioResumo>(`/api/usuarios/${id}/recursos/${recurso}`, { metodo: 'PUT', corpo: liberado ? { liberado } : { liberado, removerFila }, token }),

  // A provisão no Azure (controle remoto v2, item 4): a permissão decide se a seção aparece; o resto, sem ela, é 403. O
  // pedido da fila (POST /filas) e os aplicativos (item 12) ficam na API, sem acesso pela tela (remote-control-v3, item 5).
  permissaoDeProvisao: (token: string) => chamar<PermissaoDeProvisao>('/api/provisao/permissao', { token }),

  recursosProvisionados: (token: string) => chamar<RecursoProvisionado[]>('/api/provisao/recursos', { token }),

  detalheDoRecurso: (token: string, id: number) => chamar<DetalheDoRecurso>(`/api/provisao/recursos/${id}`, { token }),

  repetirProvisao: (token: string, id: number) =>
    chamar<RecursoProvisionado>(`/api/provisao/recursos/${id}/repetir`, { metodo: 'POST', token }),

  // ----- US #687 -----

  // A licença de cada usuário (só o admin): a de agora com o histórico, a prévia, aplicar (com o motivo) e revogar.
  licencaDoUsuario: (token: string, id: number) => chamar<DetalheDaLicenca>(`/api/usuarios/${id}/licenca`, { token }),

  previaDaLicenca: (token: string, id: number, definicao: DefinicaoDeLicenca) =>
    chamar<PreviaDeLicenca>(`/api/usuarios/${id}/licenca/previa`, { metodo: 'POST', corpo: definicao, token }),

  definirLicenca: (token: string, id: number, definicao: DefinicaoDeLicenca) =>
    chamar<DetalheDaLicenca>(`/api/usuarios/${id}/licenca`, { metodo: 'PUT', corpo: definicao, token }),

  revogarLicenca: (token: string, id: number, motivo: string) =>
    chamar<DetalheDaLicenca>(`/api/usuarios/${id}/licenca/revogar`, { metodo: 'POST', corpo: { motivo }, token }),

  // A edição da empresa: os dados básicos, o plano, o contrato e os assentos (nunca abaixo dos em uso).
  editarEmpresa: (token: string, id: number, edicao: EmpresaEditada) =>
    chamar<EmpresaResumo>(`/api/empresas/${id}`, { metodo: 'PUT', corpo: edicao, token }),

  // O painel de utilidade: a saúde de agora, o resultado do período, os turnos por desfecho e onde as tasks travam.
  // O harness recorta só a adoção (os usuários e as máquinas que rodaram turno naquele CLI).
  utilidade: (token: string, filtro: Filtro, harness: Harness | null = null) =>
    chamar<UtilidadeResposta>(`/api/dashboard/utilidade?${consulta(filtro, preenchidos({ harness }))}`, { token }),

  // A edição de artefato do catálogo: a lista de todos (com a busca no conteúdo), as diferenças, o histórico, o descarte
  // do rascunho e os anexos — o anexo por fetch e blob, porque a rota é autenticada.
  todosOsItens: (token: string, filtro: { busca?: string; tipo?: TipoDeItem | ''; escopo?: EscopoDoItem | '' } = {}) =>
    chamar<ItemEditavel[]>(`/api/catalogos/itens?${new URLSearchParams(preenchidos({ ...filtro }))}`, { token }),

  diferencasDoItem: (token: string, slug: string, id: number) =>
    chamar<DiferencasDoItem>(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}/diferencas`, { token }),

  historicoDoItem: (token: string, slug: string, id: number) =>
    chamar<HistoricoDoItem[]>(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}/historico`, { token }),

  // O item nunca publicado some (204, sem corpo); o publicado volta à versão da última release.
  descartarRascunho: (token: string, slug: string, id: number) =>
    chamar<ItemEditavel | undefined>(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}/descartar`, { metodo: 'POST', token }),

  anexosDoItem: (token: string, slug: string, id: number) =>
    chamar<AnexoDoItem[]>(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}/anexos`, { token }),

  anexarAoItem: async (token: string, slug: string, id: number, arquivo: File) => {
    const formulario = new FormData();
    formulario.append('arquivo', arquivo, arquivo.name);
    const resposta = await fetch(`${baseDaApi}/api/catalogos/${encodeURIComponent(slug)}/itens/${id}/anexos`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: formulario,
    });
    if (!resposta.ok) {
      let mensagem = `A API respondeu ${resposta.status}.`;
      try {
        const problema = (await resposta.json()) as { detail?: string; title?: string };
        mensagem = problema.detail ?? problema.title ?? mensagem;
      } catch {
        // sem corpo: fica a mensagem padrão
      }
      throw new ErroDaApi(resposta.status, mensagem);
    }
    return (await resposta.json()) as AnexoDoItem;
  },

  baixarAnexo: (token: string, slug: string, id: number, anexo: AnexoDoItem) =>
    baixar(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}/anexos/${anexo.id}`, token, anexo.nome),

  removerAnexo: (token: string, slug: string, id: number, anexoId: number) =>
    chamar<AnexoDoItem>(`/api/catalogos/${encodeURIComponent(slug)}/itens/${id}/anexos/${anexoId}`, { metodo: 'DELETE', token }),
};
