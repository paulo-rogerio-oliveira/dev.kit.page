import type { DecisaoHumanaDoItem, ImportacaoDaDecisao, ReservasDoCicloDoItem } from './cicloDosItens';

export interface ReferenciaDeProposta { projeto: string; tela: string; versao: number; hash: string }
export interface DesignDoItem { alteraTela: boolean; revisao: number; propostas: ReferenciaDeProposta[] }
export interface ModeloDoProjeto { agente: string; modelo: string }

export interface ResumoDoProjeto {
  id: number; slug: string; nome: string; nivel: string; time: string; situacao: string; versao: number;
  atualizadoEm: string; papel: string; totalDeItens: number; itensConcluidos: number;
  itensEmExecucao: number; itensComPergunta: number; itensFalhos: number; progresso: number; temPendencias: boolean;
  /** (boards-estados, item 5) A marca de disparo do host; ausente na API antiga e nula no aprovado que aguarda o disparo. */
  disparadoEm?: string | null;
}

/** (boards-estados) Os três estados de um conjunto do espelho no Azure Boards; vazio é o padrão pela categoria do tipo. */
export interface EstadosDoWorkItem { inicial?: string | null; execucao?: string | null; finalizacao?: string | null }
/** (boards-estados) Os estados configurados no dev.kit para o work item pai e para os itens. O site só os mostra. */
export interface EstadosNoBoard { pai?: EstadosDoWorkItem | null; itens?: EstadosDoWorkItem | null }
export interface EdicaoDoItem {
  versaoEsperada: number; titulo: string; descricao: string; fluxo: string; agente: string; modelo: string;
  dependencias: number[]; componentes: string[]; prioridade: number;
}

export interface ItemDoProjeto {
  numero: number; titulo: string; descricao: string; fluxo: string;
  repositorios: string[]; componentes: string[]; dependencias: number[];
  onda: number; workItemId: number; situacao: string; tipo: string;
  prioridade: number; horas: number; branch: string; atualizadoEm?: string;
  decisaoHumana?: DecisaoHumanaDoItem | null;
  importacaoDaDecisao?: ImportacaoDaDecisao | null;
  reservasDeEscrita?: ReservasDoCicloDoItem | null;
  design?: DesignDoItem | null;
  agente?: string | null; modelo?: string | null;
}

export interface PoliticaDoProjeto {
  slug: string; politica: string; revisao: number; fluxoDaFinalizacao: string;
  adotadaEm: string; motivo: string; identidadeDoFluxo: string; revisaoDoFluxo: string;
  modeloDaFinalizacao?: ModeloDoProjeto | null;
}

export interface Projeto {
  id: number; slug: string; nome: string; nivel: string; time: string;
  repositorios: string[]; branch: string; semanaConvertida: boolean;
  definicao: string; anexos: string[]; autonomia: boolean; paralelismo: number;
  destinoDaPr: string; situacao: string; versao: number; autor: string;
  atualizadoEm: string; itens: ItemDoProjeto[]; podeApagar: boolean;
  featureId: number; epicId: number; iteracao: string; board: string;
  branchesDasTasks?: string[];
  baseDoBranch?: string | null; fluxoPadrao?: string | null;
  agente?: string | null; modelo?: string | null; modelos?: ModeloDoProjeto[] | null; politicaDeFinalizacao?: PoliticaDoProjeto | null;
  alteradoEm?: string | null;
  papel?: 'dono' | 'editor' | 'leitor' | '';
  /** Projecao operacional; itens conserva o cadastro historico. */
  itensDoGrafo?: number[] | null; pendenciaDoGrafo?: string | null;
  skillDoPacote?: string | null; skillsDoPacote?: OpcaoDeSkillDoPacote[] | null;
  configuracaoDoPacote?: 'Debug' | 'Release' | null;
  /**
   * (boards-estados, item 5) Campos opcionais do host, ausentes na API e no dev.kit antigos: o nível do work item pai
   * (`epic`, `feature` ou `requisito`; vazio é feature, e o `featureId` é o id do pai em qualquer nível), os estados do
   * espelho e a marca de disparo (nula no aprovado que aguarda o disparo).
   */
  nivelNoBoard?: string | null; estadosNoBoard?: EstadosNoBoard | null; disparadoEm?: string | null;
}

/** A tela recebe somente metadados; conteúdo, comando e argumentos ficam no host. */
export interface OpcaoDeSkillDoPacote { nome: string; tipo: 'somente-comando' | 'com-parametros' }
/** (projeto visual, item 1) De onde vem a skill do pacote de um repositório; ausente no host anterior. */
export type OrigemDaSkillDoPacote = 'especifica' | 'global' | 'legado' | 'nativo';
export interface MetadadosDoProdutor {
  nome: string; tipo: 'skill' | 'principal' | 'todos-os-executaveis' | 'previa' | 'nao-aplicavel';
  origem?: OrigemDaSkillDoPacote | null;
}
/**
 * A previsão de um repositório no retrato. `legadoAceito` (projeto visual, item 1): o filtro da escolha antiga do projeto aceita
 * o repositório — onde ela continua valendo como legado até ser retirada; ausente sem escolha antiga e no host anterior.
 * `local` (projeto visual, item 7): a prévia do front fica local, sem Static Web Apps (a tecnologia vai no nome do produtor
 * "previa"); ausente no pacote e no host anterior.
 */
export interface PrevisaoRemotaDoPacote {
  repositorio: string; produtor: MetadadosDoProdutor; motivo: string; aplicavel: boolean; formato: string; legadoAceito?: boolean | null;
  local?: boolean | null;
}
/** A previsão de um repositório no painel: o rótulo do produtor e, desde a skill por repositório, a skill, a origem e o legado. */
export interface ProdutorDoPacote {
  repositorio: string; formato: string; aplicavel: boolean; motivo: string; produtor?: string; falhou?: boolean;
  skill?: string; origem?: OrigemDaSkillDoPacote | ''; legadoAceito?: boolean;
  /** (projeto visual, item 7) A prévia do front: a tecnologia (Vite, Angular, React) e se ela fica local, sem Static Web Apps. */
  tecnologia?: string; local?: boolean;
}
export interface OrigensDoPacote { tipo: 'origens-artefato'; projeto: string; resultados: ProdutorDoPacote[]; comandoId?: string }
export interface ResultadoDoPacote {
  id: number; projetoId: number; tipo: string; repositorio: string; sha: string; situacao: string; link: string;
  validoAte: string | null; hash: string; tamanho: number; ambiente: string; detalhe: string; criadoEm: string; idRemoto: number;
  estado: string; ciclo?: { estado: string; etapa: string; branch: string; pedidoId: string; configuracaoDoPacote?: 'Debug' | 'Release' | null } | null;
  produtor?: MetadadosDoProdutor | null;
}
export interface PedidoDoPacote { id: string; projetoId: number; criadoEm: string; estado: string; resultados: ResultadoDoPacote[] }

/**
 * (controle-v4, item 2) Um artefato do projeto (Contracts/V1/ArtefatosV1.cs): o pacote .NET para baixar (o link assinado vence
 * em `expiraEm`) ou o preview da página estática. Nunca é produção.
 */
export interface Artefato {
  id: number; projetoId: number; tipo: 'pacote' | 'preview'; repositorio: string; sha: string; link: string;
  expiraEm: string | null; hash: string; tamanho: number; ambiente: string; autor: string; criadoEm: string; retidoAte?: string | null;
}

/** Os últimos artefatos de um projeto, para o card do Board (`GET /api/projetos/artefatos`). */
export interface ArtefatosDoProjeto { projetoId: number; slug: string; nome: string; artefatos: Artefato[] }

/**
 * A ação no projeto pelo site: o texto do comando `projeto` com `acao` (sem ela, o texto é o Novo projeto). (projeto visual, item
 * 7) `abrir-previa` pede ao app do dev para abrir a prévia local do `artefato` (o id do host) no navegador da máquina.
 * `preview-local` opera a prévia local pela mesma fila (iniciar, consultar, abrir ou parar), com a receita e o conjunto do retrato.
 */
export interface AcaoNoProjetoRemoto {
  acao: 'artefato' | 'abrir-previa' | 'preview-local'; projeto: string; repositorio?: string; sha?: string; formato?: 'pacote' | 'preview'; retomar?: number;
  conferir?: boolean; artefato?: number; receita?: string; aplicacao?: string; operacao?: string; versao?: number; conjunto?: string;
}

export interface OrigemDoArtefato {
  tipo: 'origem-artefato'; projeto: string; repositorio: string; branch: string; sha: string; formato: string;
}
