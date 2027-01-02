// Os tipos do contrato da API — espelho de api/src/DevKitPage.Contracts/V1 (JSON camelCase).
// O documento OpenAPI da API (/openapi/v1.json) é a fonte: `npm run gerar:tipos` gera o
// openapi.d.ts a partir dele para conferir este arquivo quando o contrato mudar.

/**
 * O papel do usuário (US #381, US #405): o gestor vê só a empresa dele; o dev é o usuário do dev.kit —
 * entra no app e baixa a versão, mas não no painel.
 */
export type Papel = 'admin' | 'gestor' | 'dev';

export interface LoginResponse {
  token: string;
  expiraEm: string;
  deveTrocarSenha: boolean;
  login: string;
  ehAdmin: boolean;
  /** Ausente numa sessão gravada antes da US #381: vale como admin. */
  papel?: Papel;
  empresa?: string | null;
  /** (projeto sync) O plano do usuário; ausente numa sessão gravada antes dos planos — vale o Básico, o padrão da API. */
  plano?: PlanoDoUsuario;
  /** (projeto sync) O que o plano libera no site; o admin recebe todos. Ausente, sai do plano. */
  recursos?: RecursoDoPlano[];
}

/** (projeto sync) Os planos do usuário: o Básico é o dev.kit na máquina; o Pro libera os recursos do site. */
export type PlanoDoUsuario = 'basico' | 'pro';

/** (projeto sync) Os recursos do Pro: o Remote control (o controle remoto), os Projetos e o Design sincronizados. */
export type RecursoDoPlano = 'controle-remoto' | 'projetos' | 'design';

/** (projeto sync) A periodicidade da compra. */
export type PeriodicidadeDoPlano = 'mensal' | 'anual';

/** (projeto sync) O preço de um plano numa periodicidade, em reais, gravado pelo admin (GET /api/planos/precos). */
export interface PrecoDoPlano {
  plano: PlanoDoUsuario;
  periodicidade: PeriodicidadeDoPlano;
  valor: number;
  moeda: string;
  alteradoEm: string;
  /** Só na resposta ao admin. */
  alteradoPor?: string | null;
}

/** (bugs-v9, item 3) Um plano ou uma forma na Venda no site do admin (GET /api/planos/venda). */
export interface ItemDaVenda<T extends string = string> {
  id: T;
  /** A escolha do admin: à venda (o padrão) ou fora da venda. */
  ligado: boolean;
  /** A configuração deixa vender: os planos sempre; a forma, quando está em Pagamentos:Asaas:Formas. */
  permitido: boolean;
  alteradoEm: string | null;
  alteradoPor: string | null;
}

/** (bugs-v9, item 3) A Venda no site: os planos e as formas da compra nova, na ordem da tela. */
export interface VendaDoSite {
  planos: ItemDaVenda<PlanoDoUsuario>[];
  formas: ItemDaVenda<FormaDeCompra>[];
}

/** (projeto sync) Um usuário na aba Planos do admin (GET /api/planos). */
export interface UsuarioDoPlano {
  id: number;
  login: string;
  nome: string;
  papel: Papel;
  empresaId: number | null;
  empresa: string | null;
  plano: PlanoDoUsuario;
  recursos: RecursoDoPlano[];
  /** A última troca; nula em quem nunca trocou (o Básico do cadastro ou da migração). */
  alteradoEm: string | null;
  alteradoPor: string | null;
  /** O fim do período pago; nulo (ou ausente) sem compra ou com a compra de antes de ele ser gravado. */
  pagoAte?: string | null;
  /** O fim do Pro comprado; nulo (ou ausente) no Pro dado pelo admin, que não vence, e em quem não comprou o Pro. */
  proPagoAte?: string | null;
}

/** Uma conta da semente de demonstração (PreviaV1, projeto previa-completa): a senha é fixa e documentada, não é segredo. */
export interface ContaDeDemonstracao {
  login: string;
  senha: string;
  perfil: string;
  papel: Papel;
  rotaInicial: string;
  descricao: string;
}

/** O estado da prévia (GET /api/previa): com o modo demonstração da API, as contas que o login oferece. */
export interface Previa {
  demonstracao: boolean;
  contas: ContaDeDemonstracao[];
}

export interface MaquinaResumo {
  id: number;
  maquinaId: string;
  apelido: string;
  versaoDevKit: string;
  registradaEm: string;
  ultimoEnvioEm: string | null;
  eventos: number;
}

export interface DiaDeUso {
  dia: string;
  sessoes: number;
  turnos: number;
  fluxos: number;
  ferramentas: number;
  comandosDelegados: number;
  arquivosAlterados: number;
}

export interface QuantidadeResposta {
  de: string;
  ate: string;
  sessoes: number;
  turnos: number;
  fluxos: number;
  ferramentas: number;
  comandosDelegados: number;
  arquivosAlterados: number;
  serieDiaria: DiaDeUso[];
  /** Máquinas distintas com evento no período (US #381). */
  maquinasAtivas: number;
  /** Máquinas registradas até o fim do período, no escopo de quem consulta (US #381). */
  maquinasRegistradas: number;
}

export interface CausaDeFalha {
  causa: string;
  quantidade: number;
}

/** As taxas vêm nulas quando não há denominador — a tela mostra um traço. */
export interface QualidadeResposta {
  de: string;
  ate: string;
  turnos: number;
  turnosComFalha: number;
  taxaDeFalha: number | null;
  duracaoMediaDoTurnoMs: number | null;
  falhasPorCausa: CausaDeFalha[];
  avaliacoes: number;
  notaMedia: number | null;
  objetivosCumpridos: number;
  objetivosRecusados: number;
  razaoCumpridosRecusados: number | null;
  turnosPorObjetivoCumprido: number | null;
  /** O cartão Impasses (US #405); ausente numa API anterior a ele. */
  impasses?: ImpassesResumo | null;
  /** O cartão Árbitro (US #405); ausente numa API anterior a ele. */
  arbitro?: ArbitroResumo | null;
}

/** Quantas vezes um recorte (origem, desfecho, ação, regra) aparece no período. */
export interface ContagemPorRecorte {
  recorte: string;
  quantidade: number;
}

/** Os impasses do fluxo no período (US #405): as médias são nulas sem evento. */
export interface ImpassesResumo {
  detectados: number;
  porOrigem: ContagemPorRecorte[];
  minutosParadoNaDeteccao: number | null;
  destravados: number;
  minutosAteDestravar: number | null;
  comoDestravaram: ContagemPorRecorte[];
}

/** O árbitro no período (US #405): a taxa de correção é nula sem cobrança. */
export interface ArbitroResumo {
  acoes: number;
  cobrancas: number;
  /** A regra é o título da seção do CLAUDE.md; vazia é a cobrança sem seção. */
  cobrancasPorRegra: ContagemPorRecorte[];
  corrigidas: number;
  taxaDeCorrecao: number | null;
  escaladasAoDev: number;
  porAcao: ContagemPorRecorte[];
}

/** A última versão estável do dev.kit (US #405, GET /api/versoes/ultima — anônima). */
export interface VersaoDoDevKit {
  versao: number;
  tag: string;
  nome: string;
  publicadaEm: string;
  destaques: string[];
  tamanhoBytes: number;
  sha256: string | null;
  /**
   * A rota da API que entrega o zip DESTA versão — com login desde o new-direction (item 8; a US #425 a tinha deixado
   * anônima) e limite por IP. A landing baixa, com o token da sessão, o alias permanente `/api/versoes/ultima/download`.
   */
  urlDownload: string;
  loginObrigatorio: boolean;
}

/** Um usuário na lista do admin (US #405). A senha nunca vem aqui. */
export interface UsuarioResumo {
  id: number;
  login: string;
  nome: string;
  papel: Papel;
  empresaId: number | null;
  empresa: string | null;
  bloqueado: boolean;
  /** O bloqueio temporário por falhas de login, quando vale. */
  bloqueadoAte: string | null;
  deveTrocarSenha: boolean;
  criadoEm: string;
  /** A licença do dev.kit (US #687); ausente numa API anterior a ela. */
  licenca?: LicencaDoUsuario | null;
  /** O último login com a senha certa, pelo site ou pelo dev.kit; nulo em quem nunca entrou. */
  ultimoLogin?: string | null;
  /** Os recursos que o admin liberou a este usuário (a provisão no Azure); ausente numa API anterior a eles. */
  recursosLiberados?: RecursoLiberavel[] | null;
  /** A fila do controle remoto ativa do usuário (remote-control-v3, item 5); nula sem fila, ausente numa API anterior a ela. */
  fila?: FilaDoUsuario | null;
}

/** A fila do controle remoto de um usuário como o admin a vê na lista: a ativa, não removida. */
export interface FilaDoUsuario {
  id: number;
  /** A conta de armazenamento no Azure. */
  nome: string;
  fila: string;
  regiao: string;
  operacao: OperacaoDaProvisao;
  estado: EstadoDaProvisao;
}

// ----- A provisão no Azure (controle remoto v2, item 4) -----

/** O que o admin libera por usuário: a provisão, hoje. */
export type RecursoLiberavel = 'provisao';

/** De onde vem a liberação: a permissão do admin, o plano da assinatura (o tier) ou nenhuma. */
export type OrigemDaLiberacao = 'permissao' | 'plano' | 'nenhuma';

/** Se a ação aparece na conta, e o que o pedido aceita. */
export interface PermissaoDeProvisao {
  liberada: boolean;
  origem: OrigemDaLiberacao;
  regioes: string[];
  regiaoPadrao: string;
  maximoDeFilas: number;
  /** Os sites e APIs que o usuário pode pedir (item 12); ausente numa API anterior a eles. */
  aplicativos?: TipoDeAplicativo[] | null;
  /** O teto do custo estimado do mês, em reais. */
  limiteDeCusto?: number;
  /** A partir de quantos por cento do teto o site avisa. */
  alertaDeCustoPercentual?: number;
}

export type TipoDoAplicativo = 'app-service' | 'static-web-app';

/** Um plano (o SKU do Azure) com o custo estimado do mês, em reais. */
export interface PlanoDeAplicativo {
  id: string;
  rotulo: string;
  custoMensal: number;
}

/** Um tipo de aplicativo: a cota por usuário, as regiões e os planos. */
export interface TipoDeAplicativo {
  tipo: TipoDoAplicativo;
  maximo: number;
  regioes: string[];
  regiaoPadrao: string;
  planos: PlanoDeAplicativo[];
}

/** O uso da cota de cada tipo e o custo estimado do mês, com o alerta e o bloqueio. */
export interface CotaDaProvisao {
  tipos: { tipo: TipoDoAplicativo; ativos: number; maximo: number }[];
  custoDoMes: number;
  limiteDeCusto: number;
  alertaDeCustoPercentual: number;
  alerta: boolean;
  bloqueado: boolean;
}

export type EstadoDaProvisao = 'pedido' | 'em-provisao' | 'pronto' | 'falhou' | 'removido';
export type OperacaoDaProvisao = 'criar' | 'remover';

/** Um recurso do usuário no Azure — o pedido assíncrono e repetível que o worker executa. */
export interface RecursoProvisionado {
  id: number;
  tipo: 'fila' | TipoDoAplicativo;
  nome: string;
  fila: string;
  regiao: string;
  grupoDeRecursos: string;
  operacao: OperacaoDaProvisao;
  estado: EstadoDaProvisao;
  tentativas: number;
  erro: string;
  endpoint: string;
  criadoEm: string;
  atualizadoEm: string;
  prontoEm: string | null;
  proximaTentativaEm: string | null;
  /** O nome que o usuário deu ao aplicativo; vazio na fila. */
  rotulo?: string;
  /** O plano do aplicativo (o SKU); vazio na fila. */
  plano?: string;
  /** O plano do App Service no Azure, criado antes do site. */
  nomeDoPlano?: string;
  /** O custo estimado do mês, em reais. */
  custoMensal?: number;
  /** Os passos da criação já feitos no Azure (o plano). */
  passos?: string[] | null;
  /** A criação falhou depois de um passo feito: algo ficou no Azure. */
  parcial?: boolean;
}

/** Uma linha da auditoria do recurso. */
export interface EventoDaProvisao {
  em: string;
  evento: string;
  autor: string;
  detalhe: string;
}

export interface DetalheDoRecurso {
  recurso: RecursoProvisionado;
  eventos: EventoDaProvisao[];
}

// ----- US #687: a licença por usuário que o admin define -----

/** O tipo da licença: o teste, a do usuário, a do contrato da empresa, ou a conta de administração. */
export type TipoDaLicenca = 'trial' | 'individual' | 'empresa' | 'admin';

/** A situação da licença — a cor da coluna e o filtro. */
export type SituacaoDaLicenca = 'valida' | 'vencendo' | 'vencida' | 'revogada' | 'sem-prazo' | 'automatica';

export interface LicencaDoUsuario {
  tipo: TipoDaLicenca;
  situacao: SituacaoDaLicenca;
  /** A validade que a renovação respeita; nula sem prazo, revogada ou automática. */
  validaAte: string | null;
  /** Os dias até a validade, por data; negativo depois de vencer. */
  diasRestantes: number | null;
  inicio: string;
  /** A validade é a que o admin definiu para este usuário (e não a do contrato da empresa). */
  definidaPeloAdmin: boolean;
  /** A última renovação do dev.kit deste usuário. */
  ultimoUso: string | null;
}

export type ModoDaValidade = 'somar' | 'ate-data' | 'sem-prazo';

/** O Aplicar validade (e a prévia dele): o motivo é obrigatório ao aplicar. */
export interface DefinicaoDeLicenca {
  modo: ModoDaValidade;
  dias?: number | null;
  ate?: string | null;
  tipo?: TipoDaLicenca | null;
  motivo?: string | null;
}

export interface PreviaDeLicenca {
  validaAte: string | null;
  semPrazo: boolean;
  diasAPartirDeHoje: number | null;
  tipo: TipoDaLicenca;
  mensagem: string;
}

export interface HistoricoDeLicenca {
  em: string;
  acao: 'definida' | 'sem-prazo' | 'revogada' | 'renovada' | 'criada';
  descricao: string;
  motivo: string;
  autor: string;
}

export interface DetalheDaLicenca {
  usuarioId: number;
  login: string;
  nome: string;
  papel: Papel;
  empresa: string | null;
  licenca: LicencaDoUsuario;
  historico: HistoricoDeLicenca[];
}

export interface UsuarioNovo {
  login: string;
  nome: string;
  papel: Papel;
  empresaId: number | null;
}

export interface UsuarioEditado {
  nome: string;
  papel: Papel;
  empresaId: number | null;
}

/** A resposta da criação e da redefinição: a senha temporária vem UMA vez. */
export interface UsuarioComSenha {
  usuario: UsuarioResumo;
  senhaTemporaria: string;
}

export interface EventoDoLog {
  eventId: string;
  maquinaId: number;
  apelido: string;
  tipo: string;
  sessaoId: string;
  quantidade: number;
  valor: number | null;
  detalhe: string;
  em: string;
}

export interface Pagina<T> {
  itens: T[];
  total: number;
  numeroDaPagina: number;
  tamanho: number;
}

/** O pedido de demonstração do formulário da landing (POST público). */
/** (assinaturas-e-leads) De onde veio a visita: a campanha e o site de referência. Vazio é a visita direta. */
export interface OrigemDaVisita {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  site?: string;
}

export interface PedidoDeDemonstracao {
  nome: string;
  email: string;
  empresa: string;
  mensagem: string;
  consentimento: boolean;
}

export interface PedidoDeDemonstracaoCriado {
  id: number;
  recebidoEm: string;
}

/** Um pedido na lista do dashboard (rota autenticada). */
export interface DemonstracaoResumo {
  id: number;
  nome: string;
  email: string;
  empresa: string;
  mensagem: string;
  recebidoEm: string;
  consentimentoEm: string;
  /** O lead da mesma pessoa (assinaturas-e-leads, item 8); nulo sem lead, ausente numa API anterior. */
  leadId?: number | null;
}

/** Os estados de um grupo de exceção (US #381); "Regrediu" só o servidor põe. */
export type EstadoDoGrupo = 'Novo' | 'Visto' | 'Resolvido' | 'Ignorado' | 'Regrediu';

/** Um grupo de exceção não classificada: as ocorrências da mesma assinatura no período. */
export interface GrupoDeErroResumo {
  id: number;
  assinatura: string;
  tipo: string;
  estado: EstadoDoGrupo;
  resolvidoNaVersao: string | null;
  ocorrencias: number;
  maquinas: number;
  primeiraVersao: string;
  ultimaVersao: string;
  primeiroVistoEm: string;
  ultimoVistoEm: string;
}

export interface OcorrenciaDeErroResumo {
  eventId: string;
  apelido: string;
  versaoDevKit: string;
  trace: string;
  em: string;
}

export interface OcorrenciasNoDia {
  dia: string;
  quantidade: number;
}

/** O detalhe de um grupo — também o corpo da exportação em JSON. */
export interface GrupoDeErroDetalhe {
  grupo: GrupoDeErroResumo;
  trace: string;
  ocorrencias: OcorrenciaDeErroResumo[];
  porDia: OcorrenciasNoDia[];
  versoes: string[];
  maquinas: string[];
}

/** Uma empresa do plano empresarial (US #381) — a lista do admin. */
export interface EmpresaResumo {
  id: number;
  nome: string;
  plano: string;
  assentos: number;
  codigoDeAdesao: string;
  colaboradores: number;
  criadaEm: string;
  /** O login (ou o nome) do gestor da empresa; nulo enquanto ninguém foi convidado (US #461). */
  gestor: string | null;
  /** Os devs ativos que ocupam assento — a mesma conta do login (US #461). */
  assentosEmUso: number;
  /** Os dados básicos e o contrato (US #687); ausentes numa API anterior a ela. */
  dados?: DadosDaEmpresa | null;
}

/** Os dados básicos e o contrato de uma empresa (US #687): o CNPJ vai só com os dígitos. */
export interface DadosDaEmpresa {
  cnpj: string;
  segmento: string;
  cidade: string;
  uf: string;
  contato: string;
  telefone: string;
  site: string;
  /** Até quando vai o contrato (yyyy-mm-dd): a validade da licença dos usuários dela. */
  contratoAte: string | null;
  alteradaEm: string | null;
  alteradaPor: string;
}

/** A edição da empresa (US #687): os assentos nunca abaixo dos em uso. */
export interface EmpresaEditada {
  nome: string;
  plano: string;
  assentos: number;
  cnpj: string;
  segmento: string;
  cidade: string;
  uf: string;
  contato: string;
  telefone: string;
  site: string;
  contratoAte: string | null;
}

export interface EmpresaNova {
  nome: string;
  plano: string;
  assentos: number;
}

/** O gestor convidado: a senha inicial vem UMA vez. */
export interface GestorCriado {
  id: number;
  login: string;
  senhaInicial: string;
}

/** Um colaborador que consentiu (uma máquina vinculada à empresa). */
export interface ColaboradorResumo {
  maquinaId: number;
  colaborador: string;
  apelido: string;
  empresa: string;
  versaoDevKit: string;
  consentiuEm: string;
  ultimoEnvioEm: string | null;
}

/**
 * O ROI de um work item numa máquina (US #387): a foto MAIS RECENTE que o dev.kit dela calculou
 * (`devcli roi`). O mesmo item em duas máquinas são duas linhas.
 */
export interface RoiDoWorkItem {
  maquinaId: number;
  apelido: string;
  /** O nome que o colaborador informou no dev.kit; vazio na máquina anônima. */
  colaborador: string;
  workItem: number;
  tipo: string;
  estado: string;
  de: string;
  ate: string;
  turnosDoAgente: number;
  sessoes: number;
  horas: number;
  horasNoBoard: number;
  horasNoTimesheet: number | null;
  /** Horas sobre turnos; nulo sem turno (a tela mostra um traço). */
  horasPorTurno: number | null;
  /** Da criação ao encerramento; nulo enquanto o item está aberto. */
  leadTimeDias: number | null;
  aberto: boolean;
  pullRequests: number;
  pullRequestsMergeadas: number;
  /** Quando o dev.kit calculou a foto. */
  atualizadoEm: string;
}

/** Os totais do ROI no período (de todas as fotos, não só das da lista). */
export interface RoiTotais {
  itens: number;
  turnos: number;
  horas: number;
  /** A média dos ENCERRADOS; nula sem nenhum. */
  leadTimeMedioDias: number | null;
  pullRequests: number;
  pullRequestsMergeadas: number;
}

export interface RoiResposta {
  de: string;
  ate: string;
  itens: RoiDoWorkItem[];
  totais: RoiTotais;
}

// ----- US #425: o catálogo, a conta, a licença e a compra -----

/** O tipo de um item de catálogo: a skill, a Rule (`plan`, o nome do contrato desde o antigo Tech Plan) ou o fluxo. */
export type TipoDeItem = 'skill' | 'plan' | 'fluxo';

/** Um item da vitrine pública do catálogo básico. */
export interface ItemDaVitrine {
  tipo: TipoDeItem;
  nome: string;
  descricao: string;
  tecnologia: string;
  versao: number;
}

/** A vitrine (GET /api/catalogo/base/vitrine): os itens agrupados por tecnologia. */
export interface Vitrine {
  versao: number;
  publicadaEm: string;
  grupos: { tecnologia: string; itens: ItemDaVitrine[] }[];
}

/** Uma release de um catálogo (catalogo-vN no básico, {slug}-vN nos demais), na aba Releases do admin. */
export interface ReleaseDoCatalogo {
  versao: number;
  tag: string;
  nome: string;
  publicadaEm: string;
  itens: number;
  retirados: number;
  tamanhoBytes: number;
  sha256: string | null;
}

/** Adesão registrada no catálogo da empresa, consultável somente pelo gestor. */
export interface AssinanteDoItem {
  usuarioId: number;
  nome: string;
  assinadaEm: string;
}

/** Um item do catálogo da empresa, na lista de quem é dela. */
export interface ItemDaEmpresa {
  id: number;
  tipo: TipoDeItem;
  nome: string;
  descricao: string;
  versao: number;
  hash: string;
  autor: string;
  assinantes: number;
  assinado: boolean;
  publicadoEm: string;
  /** Quando foi retirado; nulo enquanto está publicado. */
  retirado: string | null;
  dependencias: string[];
}

/** A conta de quem está logado (GET /api/conta). */
export interface Conta {
  login: string;
  nome: string;
  email: string;
  papel: Papel;
  empresa: string | null;
  /** A empresa de um assento só, da compra individual. */
  individual: boolean;
  assinaturaAtiva: boolean;
  /** O portal do gateway — só na conta individual. */
  urlGerenciarAssinatura: string | null;
  loginObrigatorio: boolean;
  /** (projeto sync) O plano do usuário; ausente numa API anterior aos planos. */
  plano?: PlanoDoUsuario;
  /** (projeto sync) O que o plano libera; o admin tem todos. */
  recursos?: RecursoDoPlano[] | null;
  /** (assinaturas-e-leads) O fim de tudo o que foi pago, sem a tolerância do atraso; nulo sem compra. */
  pagoAte?: string | null;
  /** O fim do Pro comprado; nulo no Pro dado pelo admin e no Básico. */
  proPagoAte?: string | null;
  /** A assinatura do próprio usuário; nula em quem não tem uma. */
  assinatura?: AssinaturaDaConta | null;
  /** O fim do teste grátis, também depois de ele passar; nulo fora da conta de teste. */
  testeAte?: string | null;
}

/** A empresa vista pelo gestor (GET /api/empresa). */
export interface EmpresaDoGestor {
  id: number;
  nome: string;
  plano: string;
  assentos: number;
  assentosOcupados: number;
  codigoDeAdesao: string;
  /** A escolha do gestor; nulo segue o padrão global. */
  loginObrigatorio: boolean | null;
  loginObrigatorioEfetivo: boolean;
}

/** Um usuário da empresa, na lista do gestor. */
export interface UsuarioDaEmpresa {
  id: number;
  login: string;
  nome: string;
  email: string;
  papel: Papel;
  bloqueado: boolean;
  criadoEm: string;
  /** O último login com a senha certa, pelo site ou pelo dev.kit; nulo em quem nunca entrou. */
  ultimoLogin?: string | null;
}

/** Um repositório do catálogo da empresa (US #491): o caminho e a descrição que o agente do dev.kit grava. */
export interface RepositorioDaEmpresa {
  /** O caminho como o dev.kit o clona (URL do GitHub ou pasta). */
  origem: string;
  descricao: string;
  /** Quem gravou a última descrição. */
  autor: string;
  atualizadoEm: string;
}

/** O nível de uma convenção (US #491): a precedência no dev.kit é usuário > time > empresa. */
export type NivelDeConvencao = 'empresa' | 'time' | 'usuario';

/** Uma convenção na auditoria do site (US #491), hoje o modelo do nome do branch da task. */
export interface ConvencaoDaEmpresa {
  nivel: NivelDeConvencao;
  /**
   * A convenção, uma por tipo de branch (branch.feature, branch.bug, branch.hotfix, branch.<tipo do item>), ou um tema
   * do contexto do dev.kit (contexto.<tema>, US #550).
   */
  chave: string;
  valor: string;
  /** O time da convenção de nível time; vazio nos outros. */
  time: string;
  /** De quem é a convenção de nível usuário; vazio nos outros. */
  usuario: string;
  /** Quem a gravou por último. */
  autor: string;
  atualizadoEm: string | null;
  /** O id da linha (US #663): é por ele que se promove ou descarta a sugestão. */
  id?: number | null;
  /** De quem é o texto (US #663): a REGRA do usuário ou a SUGESTÃO do agente. Ausente na API antiga: regra. */
  origem?: OrigemDoContexto | null;
  /** A versão da linha (US #663); a promoção a confere (outra → 409). */
  versao?: number | null;
}

/** A origem de um tema do contexto (US #663): o usuário escreve REGRA; o agente registra SUGESTÃO. */
export type OrigemDoContexto = 'usuario' | 'agente';

/** A resposta da adesão e do pedido de link: a mensagem (o link vai por e-mail). */
export interface Mensagem {
  mensagem: string;
}

/** Para onde o checkout leva o comprador. */
export interface CheckoutCriado {
  /** O simulado (/compra-concluida?simulado=1...) ou, no Asaas, a fatura hospedada (invoiceUrl): o cartão e o recurso das outras formas. */
  url: string;
  /** Sem gateway configurado: o checkout simulado, que vai direto à compra concluída. */
  simulado: boolean;
  plano?: PlanoDoUsuario | null;
  periodicidade?: PeriodicidadeDoPlano | null;
  valor?: number | null;
  /** (pagamento-asaas) O código da compra, para acompanhar em GET /api/pagamentos/compras/{codigo}; ausente no simulado. */
  compra?: string | null;
  forma?: FormaDePagamento | null;
  /** Na forma Pix: o QR e o copia-e-cola; nulo quando o Asaas não os devolveu (vale a `url`). */
  pix?: PixDaCompra | null;
  /** Na forma boleto: a linha digitável, o PDF e o vencimento. */
  boleto?: BoletoDaCompra | null;
}

// ----- pagamento-asaas: o checkout com Pix, boleto e cartão e o admin Pagamentos (contrato em docs/pagamentos-asaas.md) -----

/** As formas de pagamento (FormasDePagamentoV1). O boleto não é mais vendido: fica para as compras antigas na lista do admin. */
export type FormaDePagamento = 'pix' | 'boleto' | 'cartao';

/** A situação da compra, atualizada pelo webhook do Asaas (SituacoesDaCompraV1). */
export type SituacaoDaCompra = 'pendente' | 'paga' | 'vencida' | 'estornada' | 'cancelada';

/** Os dados de cobrança que o checkout do Asaas exige (o documento e a forma) ou aceita (o telefone). */
export interface DadosDeCobranca {
  /** O CPF ou o CNPJ, com ou sem pontuação. */
  documento?: string;
  /** O celular com DDD (10 ou 11 dígitos): opcional no Pix; obrigatório no cartão com o Asaas (bugs-v9). */
  telefone?: string;
  forma?: FormaDePagamento;
  /** (bugs-v9) O CEP do endereço de cobrança, só no cartão: o Asaas Checkout recusa o cliente sem ele. */
  cep?: string;
  /** (bugs-v9) O número do endereço de cobrança, com o CEP (o `numeroDoEndereco` do CheckoutV1; nunca o do cartão). */
  numeroDoEndereco?: string;
}

/** O Pix da compra: o QR Code (PNG em base64), o copia-e-cola e a expiração. */
export interface PixDaCompra {
  qrCodeBase64: string;
  copiaECola: string;
  expiraEm: string | null;
}

/** O boleto da compra: a linha digitável, o PDF (bankSlipUrl) e o vencimento (yyyy-MM-dd). */
export interface BoletoDaCompra {
  linhaDigitavel: string;
  url: string | null;
  vencimento: string | null;
}

/** GET /api/pagamentos/configuracao (anônima): o que a página /comprar mostra. */
export interface ConfiguracaoDoCheckout {
  simulado: boolean;
  formas: FormaDePagamento[];
  exigeDocumento: boolean;
}

/** GET /api/pagamentos/compras/{codigo} (anônima pelo código): a situação para a tela acompanhar — sem e-mail, nome ou documento. */
export interface Compra {
  codigo: string;
  situacao: SituacaoDaCompra;
  forma: FormaDePagamento;
  plano: PlanoDoUsuario;
  periodicidade: PeriodicidadeDoPlano;
  valor: number;
  criadaEm: string;
  pagaEm: string | null;
  vencimento: string | null;
  urlDaFatura: string | null;
  pixCopiaECola: string | null;
  boleto: BoletoDaCompra | null;
  /** (assinaturas-e-leads) Só na paga: o fim (yyyy-MM-dd) do período que esta compra pagou; nulo se ela não ativou o plano. */
  acessoAte?: string | null;
  /** Só na paga. `sem-ativacao`: o suporte trata. Nula na paga antes de o campo existir. */
  ativacao?: 'ativada' | 'sem-ativacao' | null;
  /** Só na paga: o último e-mail do resultado; nulo quando a API não tem o registro dele. */
  email?: 'enviado' | 'tentando' | 'falhou' | null;
}

/** As formas que o site vende. */
export type FormaDeCompra = Exclude<FormaDePagamento, 'boleto'>;

/**
 * POST /api/pagamentos/renovacao/abrir (anônima pelo link do e-mail): a renovação pelo Pix, sem nome, e-mail nem documento. As
 * datas são yyyy-MM-dd; na `paga` só vêm o plano, o valor e o acesso.
 */
export interface RenovacaoDoPlano {
  situacao: 'aberta' | 'paga';
  plano: PlanoDoUsuario;
  periodicidade: PeriodicidadeDoPlano;
  valor: number;
  acessoAte: string;
  novoAcessoAte?: string | null;
  compra?: string | null;
  vencimento?: string | null;
  /** O `qrCodeBase64` vem vazio quando o Asaas não devolveu a imagem agora: o copia e cola ainda paga. */
  pix?: PixDaCompra | null;
}

/** A situação da assinatura (SituacoesDaAssinaturaV1). A `ativa` inclui os dias de tolerância depois do vencimento. */
export type SituacaoDaAssinatura = 'ativa' | 'vencida' | 'cancelada';

/** A situação da troca da forma de pagamento (SituacoesDaTrocaV1). Na `aberta`, a forma antiga continua valendo. */
export type SituacaoDaTroca = 'aberta' | 'concluida' | 'desistida' | 'expirada' | 'recusada' | 'substituida' | 'falhou';

/** GET /api/conta/assinatura/troca e o campo `troca` da assinatura. Os dias são yyyy-MM-dd. */
export interface TrocaDaForma {
  situacao: SituacaoDaTroca;
  de: FormaDeCompra;
  para: FormaDeCompra;
  valor: number;
  iniciadaEm: string;
  primeiraCobranca?: string | null;
  /** A página do Asaas em que o cartão é digitado; nula depois de ele ser informado e enquanto a página é refeita. */
  url?: string | null;
  expiraEm?: string | null;
  encerradaEm?: string | null;
}

/** O campo `assinatura` de GET /api/conta e a resposta das rotas de /api/conta/assinatura. Os dias são yyyy-MM-dd. */
export interface AssinaturaDaConta {
  situacao: SituacaoDaAssinatura;
  plano: PlanoDoUsuario;
  periodicidade: PeriodicidadeDoPlano;
  /** O valor contratado, em reais. */
  valor: number;
  forma: FormaDeCompra;
  /** O fim do período pago, sem a tolerância do atraso. */
  acessoAte: string | null;
  /** Nula na cancelada e na vencida. */
  proximaCobranca: string | null;
  finalDoCartao?: string | null;
  canceladaEm?: string | null;
  /** O último e-mail de renovação do Pix neste período; nulo antes do primeiro. */
  cobrancaEnviadaEm?: string | null;
  /** O dia do próximo e-mail de renovação do Pix. */
  proximoAvisoEm?: string | null;
  bandeiraDoCartao?: string | null;
  /** A troca em andamento; nula quando não há. */
  troca?: TrocaDaForma | null;
  /** A fatura da renovação que não passou no cartão; nula com o pagamento em dia. */
  urlDaFatura?: string | null;
}

/** POST /api/versoes/link/abrir: o link de download que ainda vale. */
export interface LinkDeDownload {
  valeAte: string;
  downloadsRestantes: number;
}

/** POST /api/versoes/link: o pedido do link pela conta logada. `enviado` falso: o e-mail não saiu, e a mensagem diz o que acontece agora. */
export interface EnvioDoLink {
  mensagem: string;
  enviado: boolean;
}

/** GET /api/admin/pagamentos: o ambiente do gateway — NUNCA a chave nem o token, só se estão configurados. */
export interface AmbienteDoGateway {
  gateway: string;
  modo: 'simulado' | 'sandbox' | 'producao';
  baseUrl: string;
  chaveConfigurada: boolean;
  webhookConfigurado: boolean;
  formas: FormaDePagamento[];
  diasDeVencimento: number;
  rotaDoWebhook: string;
}

/** Uma chave Pix da conta Asaas (situacao: ACTIVE, AWAITING_ACTIVATION...). */
export interface ChavePix {
  id: string;
  chave: string;
  tipo: string;
  situacao: string;
  criadaEm: string | null;
}

/** Uma compra na lista do admin (as últimas 100, da mais nova). */
export interface CompraDoAdmin {
  codigo: string;
  email: string;
  nome: string;
  plano: PlanoDoUsuario;
  periodicidade: PeriodicidadeDoPlano;
  valor: number;
  forma: FormaDePagamento;
  situacao: SituacaoDaCompra;
  cobranca: string;
  criadaEm: string;
  pagaEm: string | null;
  /** O que o pagamento fez na conta: nulo na não paga e na paga antes da versão que grava isto; ausente numa API anterior. */
  ativacao?: 'ativada' | 'sem-ativacao' | null;
}

/** GET /api/admin/pagamentos/assinaturas: a em atraso ou cancelada. A `ativa` desta lista já venceu e está na tolerância. */
export interface AssinaturaDoAdmin {
  usuarioId: number;
  email: string;
  nome: string;
  situacao: 'ativa' | 'vencida' | 'cancelada';
  plano: PlanoDoUsuario;
  periodicidade: PeriodicidadeDoPlano;
  valor: number;
  forma: FormaDePagamento | null;
  acessoAte: string | null;
  canceladaEm: string | null;
  canceladaPor: string | null;
}

/** GET /api/planos/sem-periodo: quem pagou antes de o fim do período ser gravado; a validade espera a decisão do admin. */
export interface CompradorSemPeriodo {
  usuario: UsuarioDoPlano;
  /** As compras pagas, da mais nova; vazia quando o pagamento não veio pelo Asaas. */
  compras: CompraDoAdmin[];
  /** Até quando iria o período somado dessas compras. */
  periodoEstimadoAte: string | null;
}

// ----- assinaturas-e-leads, item 8: os leads e o envio de e-mail, só do admin -----

export type EtapaDoLead =
  | 'pediu-demonstracao' | 'pediu-teste' | 'email-falhou' | 'email-enviado' | 'abriu-link' | 'baixou' | 'entrou'
  | 'iniciou-compra' | 'comprou' | 'cancelou';

/** A situação do contato, que só o admin muda. */
export type SituacaoDoLead = 'novo' | 'em-contato' | 'ganho' | 'perdido';

/** Um lead na lista (GET /api/admin/leads): `etapa` é a mais avançada, que aconteceu em `etapaEm`. */
export interface LeadResumo {
  id: number;
  nome: string;
  email: string;
  empresa: string | null;
  etapa: EtapaDoLead;
  etapaTitulo: string;
  etapaEm: string;
  /** O utm_source, o site que trouxe a visita ou `direto`; nula quando não foi registrada. */
  origem: string | null;
  campanha: string | null;
  situacao: SituacaoDoLead;
  primeiroContatoEm: string;
}

/** O lead inteiro (GET /api/admin/leads/{id}); a etapa que não aconteceu vem com a data nula. */
export interface Lead extends LeadResumo {
  midia: string | null;
  site: string | null;
  anotacao: string;
  etapas: { etapa: EtapaDoLead; titulo: string; em: string | null }[];
  aceites: { tipo: 'teste' | 'demonstracao'; cobre: string; em: string }[];
  autorizaMarketing: boolean;
  ultimaAtividadeEm: string;
}

/** Quantos leads chegaram a cada etapa e as origens que existem no recorte (GET /api/admin/leads/totais). */
export interface TotaisDosLeads {
  total: number;
  etapas: { etapa: EtapaDoLead; titulo: string; total: number }[];
  origens: string[];
}

/** Os filtros dos leads: vazio não filtra; o período é em dias UTC (yyyy-MM-dd). */
export interface FiltroDeLeads {
  etapa: EtapaDoLead | '';
  situacao: SituacaoDoLead | '';
  origem: string;
  de: string;
  ate: string;
}

export type SituacaoDoEnvio = 'pendente' | 'enviado' | 'falhou';

/** Um envio de e-mail registrado: o corpo e o link não são guardados. */
export interface EnvioDeEmail {
  id: number;
  para: string;
  tipo: string;
  situacao: SituacaoDoEnvio;
  tentativas: number;
  erro: string | null;
  criadoEm: string;
  ultimaTentativaEm: string | null;
  /** Quando a API tenta de novo sozinha; nula quando não tenta mais. */
  proximaTentativaEm: string | null;
  enviadoEm: string | null;
}

/** GET /api/admin/email: o que está configurado (NUNCA os valores), o último teste, as falhas e os envios. */
export interface EstadoDoEmail {
  configuracao: { pronta: boolean; servidor: boolean; credenciais: boolean; remetente: boolean; site: boolean; faltas: string[] };
  ultimoTeste: EnvioDeEmail | null;
  falhasSemNovaTentativa: number;
  envios: Pagina<EnvioDeEmail>;
}

/** A simulação do pagamento no sandbox: o efeito na conta chega pelo webhook, como num pagamento real. */
export interface SimulacaoDePagamento {
  compra: string;
  cobranca: string;
  situacaoNoGateway: string;
}

// ----- US #461: os catálogos nomeados, editados e publicados pelo site -----

/** Uma empresa relacionada a um catálogo: os usuários dela recebem o catálogo no dev.kit. */
export interface EmpresaVinculada {
  id: number;
  nome: string;
  relacionadaEm: string;
}

/** Um catálogo na gestão do admin (GET /api/catalogos) — o básico vem primeiro. */
export interface CatalogoNomeado {
  origem?: string | null;
  id: number;
  slug: string;
  nome: string;
  descricao: string;
  basico: boolean;
  /** A versão publicada mais nova (0 = nunca publicado). */
  versao: number;
  publicadaEm: string | null;
  /** Os itens ativos (não retirados), publicados ou não. */
  itens: number;
  /** Os itens com rascunho que ainda não chegou às máquinas. */
  pendentes: number;
  empresas: EmpresaVinculada[];
  criadoEm: string;
}

export interface CatalogoNovo {
  slug: string;
  nome: string;
  descricao: string;
}

/** A situação de um item editável em relação à última release do catálogo. */
export type SituacaoDoItem = 'novo' | 'alterado' | 'publicado' | 'retirada-pendente' | 'retirado';

/**
 * Um item editável (skill, Rule ou fluxo). O `conteudo` é o MESMO JSON que o dev.kit grava (SkillJson,
 * TechPlanJson, o envelope devkit-fluxo), como texto: nulo na lista, inteiro no detalhe.
 */
export interface ItemEditavel {
  id: number;
  tipo: TipoDeItem;
  nome: string;
  descricao: string;
  categoria: string;
  hash: string;
  /** A versão na última release (0 = nunca publicado). */
  versaoPublicada: number;
  situacao: SituacaoDoItem;
  alteradoEm: string;
  alteradoPor: string;
  /** O que o item usa (`tipo:nome`). */
  dependencias: string[];
  conteudo: string | null;
  /** O slug do catálogo do item (US #687); ausente numa API anterior. */
  catalogo?: string | null;
  /** Para onde o item vai: o básico (base), uma empresa, ou preso a um repositório (projeto). */
  escopo?: EscopoDoItem | null;
  /** A stack da Rule (vazia em qualquer stack e nos outros tipos). */
  stack?: string | null;
  /** A Rule é de impacto: nunca vai para o básico. */
  ruleDeImpacto?: boolean;
  /**
   * (projeto visual, item 1) Os repositórios da skill marcada para o pacote ("Usar para pacote dos repositórios"): vazio na
   * global, nulo/ausente na skill sem a marcação, nos outros tipos e na API anterior.
   */
  repositoriosDoPacote?: string[] | null;
  /** (new-direction · item 9) O produto da Rule (a regra de produto); vazio/ausente na Rule comum, nos outros tipos e na API anterior. */
  produto?: string | null;
}

// ----- US #687: a edição de artefato do catálogo -----

export type EscopoDoItem = 'base' | 'empresa' | 'projeto';

export interface LinhaDaDiferenca {
  tipo: 'igual' | 'adicionada' | 'removida';
  texto: string;
  /** O número da linha no rascunho (nulo na removida). */
  numero: number | null;
}

export interface DiferencasDoItem {
  versaoPublicada: number;
  publicado: string;
  rascunho: string;
  linhas: LinhaDaDiferenca[];
  adicionadas: number;
  removidas: number;
}

export interface HistoricoDoItem {
  em: string;
  acao: 'rascunho' | 'descartado' | 'retirado' | 'publicado';
  versao: number;
  release: string;
  autor: string;
}

export interface AnexoDoItem {
  id: number;
  nome: string;
  tipoDeConteudo: string;
  tamanhoBytes: number;
  autor: string;
  em: string;
}

/** Criar ou editar um item: o conteúdo é o JSON no formato do dev.kit; a categoria vazia é a derivada do nome. */
export interface ItemEditado {
  tipo: TipoDeItem;
  conteudo: string;
  categoria?: string;
}

/** A conferência de uma publicação — também o corpo do 409 quando ela é recusada. */
export interface RelatorioDePublicacao {
  slug: string;
  versaoAtual: number;
  proxima: number;
  podePublicar: boolean;
  minDevKit: number;
  /** '+ skill:x v1', '~ plan:y v2', '- fluxo:z (retirado)', '· skill:w (dados da vitrine)'. */
  mudancas: string[];
  problemas: string[];
}

export interface PublicacaoDoCatalogo {
  release: ReleaseDoCatalogo;
  relatorio: RelatorioDePublicacao;
}

/** A importação única da release catalogo-vN do GitHub para o básico do site. */
export interface ImportacaoDoBasico {
  versao: number;
  itens: number;
  retirados: number;
  importada: boolean;
  mensagem: string;
}

/** Um catálogo que o dev.kit de quem consulta sincroniza (GET /api/catalogos/meus). */
export interface CatalogoDisponivel {
  slug: string;
  nome: string;
  basico: boolean;
  versao: number;
  publicadaEm: string | null;
}

// ----- US #602: os relatos dos usuários do dev.kit -----

/** A categoria de um relato (CategoriasDeRelato). */
export type CategoriaDeRelato = 'defeito' | 'sugestao' | 'duvida';

/** O estado de um relato (EstadosDeRelato): chega novo, e quem administra o leva a em análise e a resolvido. */
export type EstadoDoRelato = 'novo' | 'em-analise' | 'resolvido';

/** O relato que o dev.kit manda (POST /api/relatos): o usuário e a empresa vêm do token. */
export interface RelatoNovo {
  categoria: CategoriaDeRelato;
  texto: string;
  contexto?: string | null;
  /** PNG ou JPEG em base64. */
  captura?: string | null;
  versaoDevKit?: string | null;
  /** O id da fila do dev.kit: o reenvio devolve o mesmo relato. */
  chaveDoCliente?: string | null;
}

export interface RelatoRecebido {
  id: number;
  estado: EstadoDoRelato;
  recebidoEm: string;
}

/** Um relato na lista da gestão (o admin geral e o gestor da empresa). */
export interface RelatoResumo {
  id: number;
  categoria: CategoriaDeRelato;
  estado: EstadoDoRelato;
  /** O começo do texto. */
  resumo: string;
  autor: string;
  empresaId: number | null;
  empresa: string | null;
  criadoEm: string;
  atualizadoEm: string;
  temCaptura: boolean;
  respondido: boolean;
}

/** O relato inteiro, no detalhe da gestão. */
export interface RelatoDetalhe {
  id: number;
  categoria: CategoriaDeRelato;
  estado: EstadoDoRelato;
  texto: string;
  /** Mascarado; vazio quando o usuário não consentiu. */
  contexto: string;
  /** Base64; nula sem captura. */
  captura: string | null;
  versaoDevKit: string;
  autor: string;
  empresaId: number | null;
  empresa: string | null;
  criadoEm: string;
  atualizadoEm: string;
  /** Vazia enquanto não houver. */
  resposta: string;
  respondidoPor: string;
  respondidoEm: string | null;
}

/** Um relato do próprio usuário (GET /api/relatos/meus). */
export interface MeuRelato {
  id: number;
  categoria: CategoriaDeRelato;
  estado: EstadoDoRelato;
  texto: string;
  criadoEm: string;
  atualizadoEm: string;
  resposta: string;
  respondidoEm: string | null;
  chaveDoCliente: string | null;
}

/** O filtro da lista de relatos: vazio (ou nulo) é sem filtro; a empresa só vale para o admin; de/até em AAAA-MM-DD. */
export interface FiltroDeRelatos {
  estado: EstadoDoRelato | '';
  categoria: CategoriaDeRelato | '';
  empresa: number | null;
  de: string;
  ate: string;
}

// ----- US #669: o design compartilhado -----

/** O tipo de uma versão de design: a tela real ou a proposta (imagem, nada implementado). */
export type TipoDeVersaoDeDesign = 'captura' | 'proposta';

/** Uma versão imutável de uma tela (o contrato VersaoDeDesignV1). A imagem vem pelo `link` estável, com o token. */
export interface VersaoDeDesign {
  numero: number;
  tipo: TipoDeVersaoDeDesign;
  base: number | null;
  tema: 'light' | 'dark';
  largura: number;
  altura: number;
  /** web, desktop ou proposta. */
  origem: string;
  alvo: string;
  /** O branch de onde a versão saiu — atributo, e não projeto. */
  branch: string;
  commit: string;
  descricao: string;
  autor: string;
  autorTipo: 'usuario' | 'agente';
  runner: string;
  criadaEm: string;
  sha256: string;
  bytes: number;
  /** O caminho da imagem na API (/api/design/{projeto}/{tela}/v{n}); a página do site é o mesmo sem o /api. */
  link: string;
  podeApagar: boolean;
}

/** Uma tela do projeto, com as versões em ordem. */
export interface TelaDeDesign {
  id: string;
  nome: string;
  estado: string;
  versoes: VersaoDeDesign[];
}

/** Um projeto de design: as telas de UM repositório num nível (empresa, time ou usuário). */
export interface ProjetoDeDesign {
  id: number;
  repositorio: string;
  /** O caminho normalizado (github.com/acme/portal). */
  chave: string;
  nivel: NivelDeConvencao;
  time: string;
  /** Quem criou o projeto (o nome, ou o login): só ele dá e tira acesso. */
  dono: string;
  atualizadoEm: string;
  telas: TelaDeDesign[];
  /** O papel de quem consulta: dono, editor (também envia) ou leitor (vê e baixa). */
  papel?: PapelNoDesign | '';
}

/** O papel de alguém num projeto de design: o dono, quem o criou; o editor, que também envia; o leitor, que vê e baixa. */
export type PapelNoDesign = 'dono' | 'editor' | 'leitor';

/** Os papéis que o dono concede. */
export type PapelDeAcessoAoDesign = Exclude<PapelNoDesign, 'dono'>;

/** Um usuário no acesso ao projeto de design: o id, o login e o nome (vazio sem nome). */
export interface UsuarioDoDesign {
  id: number;
  login: string;
  nome: string;
}

/** Um acesso concedido pelo dono. */
export interface AcessoAoDesign {
  usuario: UsuarioDoDesign;
  papel: PapelDeAcessoAoDesign;
  concedidoEm: string;
}

/** Os acessos do projeto (o contrato AcessosDoDesignV1): os candidatos só vêm para o dono. */
export interface AcessosDoDesign {
  projeto: number;
  repositorio: string;
  dono: UsuarioDoDesign | null;
  papel: PapelNoDesign | '';
  acessos: AcessoAoDesign[];
  candidatos: UsuarioDoDesign[];
}

/** O mesmo modelo de acesso nos projetos em ondas, identificado pelo nome. */
export interface AcessosDoProjeto extends Omit<AcessosDoDesign, 'repositorio'> {
  recurso: 'projeto';
  nome: string;
}

/** O uso do teto por quem consulta: o que ele enviou e o teto de cada usuário do Pro (`plano` é o da empresa, e não muda o teto). */
export interface UsoDoDesign {
  versoes: number;
  tetoDeVersoes: number;
  bytes: number;
  tetoDeBytes: number;
  plano: string;
}

/** Um arquivo baixado da API: o conteúdo e o nome sugerido. */
export interface ArquivoBaixado {
  conteudo: Blob;
  nome: string;
}

/** O filtro do dashboard: período (AAAA-MM-DD, inclusive) e máquina (vazio = todas). */
export interface Filtro {
  de: string;
  ate: string;
  maquina: number | null;
}

// ----- US #687: o painel de utilidade -----

/** Um cartão do "Saúde agora". */
export interface CartaoDeSaude {
  quantidade: number;
  novos24h: number;
  /** Desde quando está o caso mais antigo. */
  maisAntigo: string | null;
  /** Os work items do fechamento (#669), a amostra da máquina… */
  itens: string[];
}

export interface SaudeAgora {
  tasksParadas: CartaoDeSaude;
  perguntas: CartaoDeSaude;
  fechamentos: CartaoDeSaude;
  maquinas: CartaoDeSaude;
}

export interface ResultadoDoUso {
  aprovadas: number;
  integradas: number;
  aprovadasNaSemana: number;
  percentualNaPrimeira: number | null;
  variacaoNaPrimeira: number | null;
  notaMedia: number | null;
  rodadasAteANota: number | null;
  medianaAteAprovacaoMinutos: number | null;
  variacaoDaMedianaMinutos: number | null;
  percentualEsperandoDev: number | null;
  turnosPorEntrega: number | null;
  turnos: number;
  comandosDelegados: number;
  arquivosAlterados: number;
}

export interface TurnosDoDia {
  dia: string;
  trabalhou: number;
  esperouDev: number;
  limiteDeUso: number;
  falhou: number;
}

export type TipoDoSelo = 'sugestao' | 'corrigido' | 'us' | '';

export interface CausaDeTravamento {
  causa: string;
  vezes: number;
  selo: string;
  tipoDoSelo: TipoDoSelo;
}

/** O painel de utilidade (GET /api/dashboard/utilidade). */
export interface UtilidadeResposta {
  de: string;
  ate: string;
  saude: SaudeAgora;
  resultado: ResultadoDoUso;
  turnosPorDesfecho: TurnosDoDia[];
  ondeTravam: CausaDeTravamento[];
  /** A faixa Adoção; ausente só numa API anterior a ela. */
  adocao?: Adocao | null;
}

/**
 * A adoção no período, nos filtros do painel (período, máquina e harness): o usuário ativo é o dono da licença que uma
 * máquina ativa pediu com o login dele; a máquina ativa sem licença de usuário é o uso sem login.
 */
export interface Adocao {
  usuariosAtivos: number;
  usuariosCadastrados: number;
  maquinasAtivas: number;
  maquinasRegistradas: number;
  maquinasSemLogin: number;
}

/** O harness — o CLI do provedor cognitivo que roda o turno — dos filtros do log e das exceções (o codex desde a versão 5). */
export type Harness = 'claude' | 'kiro' | 'glm' | 'codex';

/** O recorte do log de eventos: o tipo e o detalhe exatos e o harness da sessão — vazio é sem recorte. */
export interface RecorteDoLog {
  tipo?: string;
  detalhe?: string;
  harness?: Harness | null;
}

// ----- As novidades por versão (termos, item 4) -----

export type TipoDoItemDaNovidade = 'novo' | 'melhoria' | 'correcao';

/** Calculada pela API com as versões publicadas: sem release, a mais nova que saiu e as anteriores. */
export type SituacaoDaNovidade = 'vai-sair' | 'em-producao' | 'ja-saiu';

/** Um item do que muda, em texto simples. */
export interface ItemDaNovidade { tipo: TipoDoItemDaNovidade; texto: string }

/** A novidade de uma versão para o admin (GET /api/admin/novidades). `noSite` falso é o rascunho. */
export interface Novidade {
  id: number;
  versao: string;
  titulo: string;
  previsao: string | null;
  itens: ItemDaNovidade[];
  noSite: boolean;
  situacao: SituacaoDaNovidade;
  saiuEm: string | null;
  /** A revisão do cadastro: volta na alteração e na exclusão, e a velha recebe 409 com o `atual`. */
  revisao: number;
  alteradaEm: string;
  alteradaPor: string;
}

/** A novidade como o site a mostra (GET /api/novidades, sem login): só as visíveis, sem o id nem quem escreveu. */
export type NovidadePublica = Pick<Novidade, 'versao' | 'titulo' | 'previsao' | 'itens' | 'situacao' | 'saiuEm'>;

/** O cadastro inteiro: sem revisão ao criar, com a lida ao alterar. */
export interface EnvioDaNovidade { versao: string; titulo: string; previsao: string; itens: ItemDaNovidade[]; noSite: boolean; revisao?: number }
