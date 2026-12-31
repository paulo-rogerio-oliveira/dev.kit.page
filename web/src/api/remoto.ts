import type { ArtefatosLocais } from './artefatosLocais';

/** Contrato de leitura da fase 1, espelhado de Contracts/V1/RemotoV1.cs. */
export interface MaquinaRemota {
  maquinaId: string;
  nome: string;
  versaoDevKit: string;
  origem: string;
  appAberto: boolean;
  estadoDoAgente: string;
  turnoEmAndamento: boolean;
  conectada: boolean;
  ultimoHeartbeatEm: string | null;
  retratoGeradoEm: string | null;
  /** O serviço da máquina tem o client credentials ativo (item 9 do remote-control-v3); ausente na API antiga. */
  vinculada?: boolean;
}

export interface RetratoDaMaquina {
  maquina: MaquinaRemota;
  recebidoEm: string;
  retrato: {
    contrato: number;
    maquinaId: string;
    geradoEm: string;
    projetos: Array<{
      slug: string; nome: string; situacao: string; ondaAtual: number;
      itens: Array<{ numero: number; titulo: string; situacao: string; onda: number }> | null;
      repositorios?: string[] | null; branch?: string | null; artefatos?: EstadoDoArtefato[] | null; podeGerarArtefato?: boolean | null;
      previsaoDoPacote?: import('./projetos').PrevisaoRemotaDoPacote[] | null;
      skillDoPacote?: string | null;
      configuracaoDoPacote?: 'Debug' | 'Release' | null;
      /**
       * (boards-estados r3, campo novo) A marca de disparo do projeto, produzida pelo host. Ausente ou nula (o dev.kit
       * anterior, ou o aprovado ainda não disparado), o card deriva pelos itens e pelas execuções.
       */
      disparadoEm?: string | null;
      artefatosLocais?: ArtefatosLocais | null;
    }> | null;
    fluxos: Array<{
      id: string; nome: string; etapa: string; situacao: string;
      projeto?: string | null; item?: number | null; agente?: string | null; desdeEm?: string | null;
      /** (semana 7, campo novo) A task aceita a conversa pelo site: o item do Executando abre o chat dela. */
      conversavel?: boolean | null;
      finalizacao?: ReciboDaFinalizacao | null;
    }> | null;
    pendencias: PendenciaRemota[] | null;
    /** Recurso cancelar-turno-do-chat: somente turnos canceláveis publicados pelo host. */
    turnos?: TurnoDoChat[] | null;
  };
}

/** Estado da execução no host. Nunca contém caminho local ou URL de download. */
export interface EstadoDoArtefato {
  id: number; tipo: string; repositorio: string; sha: string; estado: string; etapa: string;
  detalhe: string; idRemoto: number; criadoEm: string;
  pedidoId?: string; branch?: string; produtor?: import('./projetos').MetadadosDoProdutor | string | null;
  configuracaoDoPacote?: 'Debug' | 'Release' | null;
}

export interface ReciboDaFinalizacao {
  contrato: number; sessao: string; execucao: number; projeto: string; branch: string; destino: string;
  revisaoDaPolitica: number; fluxo: string; revisaoDoFluxo: string; agente: string; modelo: string;
  shas: Record<string, string>;
}
export interface TurnoDoChat { id: string; desdeEm: string; sessao?: string | null }

export interface PendenciaRemota {
  id: string; tipo: string; titulo: string; pergunta?: string | null; opcoes?: string[] | null;
  jaTentei?: string | null; projeto?: string | null; item?: number | null; fluxo?: string | null;
  snapshot?: SnapshotDaDecisao | null;
  /** (ajuste 9) O escopo exato da autorização (tipo `autorizacao`): o que o segundo fator autoriza, e nada além. */
  escopo?: EscopoDaAutorizacao | null;
}
export interface EscopoDaAutorizacao {
  ato: 'concluir-projeto' | 'integrar-item' | 'arquivar-tasks' | 'executar-comando' | string;
  alvo: string; sha?: string | null; itens?: string[] | null; comando?: string | null;
}
export interface SnapshotDaDecisao {
  origem: string; destino: string; sha: string;
  notas: Array<{ avaliador: string; nota: number; minima: number }>;
  testesAprovados: number; testesFalhos: number; regressaoConcluida: boolean;
  arquivos: number; commits: number; alteracoes: string; capturas: Array<{ titulo: string; url: string }>;
}
export interface RespostaDaDecisao {
  id: number; maquinaId: string; pendenciaId: string; snapshotId: string; acao: string; opcao: string | null;
  origem: string | null; destino: string | null; sha: string | null; em: string; segundoFator: boolean; estado: string;
  /** (controle-v4, item 3) Campo novo e opcional: de onde o dev decidiu; nulo na decisão gravada antes. */
  dispositivo?: Dispositivo | null;
}
/** `dispensada` é campo novo (correções do board remoto): o card fechado no site, só com `?dispensadas=true`. */
export interface DecisaoPendente { pendencia: PendenciaRemota; snapshotId: string; bloqueio: string | null; resposta: RespostaDaDecisao | null; dispensada?: boolean }
export interface ResponderDecisao {
  /** (semana 7) Sem `codigo`: o aprovar e o autorizar valem com o login confirmado; a API ainda aceita e ignora o campo do cliente antigo. */
  snapshotId: string; acao: 'responder' | 'aprovar' | 'ajuste' | 'autorizar'; opcao?: string;
  /** (controle-v4, item 3) O dispositivo da decisão, que a máquina leva à auditoria. */
  dispositivo?: Dispositivo;
}

/** De onde o site manda: o comando da conversa e a decisão (ConversaV1.Dispositivos). */
export type Dispositivo = 'celular' | 'navegador';
/** O dispositivo deste acesso: a tela estreita do Board é a do celular. */
export function dispositivoAtual(): Dispositivo {
  return window.matchMedia('(max-width:700px)').matches ? 'celular' : 'navegador';
}
/** A dispensa do card (Contracts/V1/DecisoesV1.cs): só no site, a task da máquina não muda. */
export interface DispensaDaPendencia { maquinaId: string; pendenciaId: string; dispensada: boolean; em: string }

/** Conversa v1: o estado é confirmado pela API, nunca inferido do heartbeat. */
export interface ComandoRemoto {
  id: string; maquinaId: string; tipo: string; texto: string; dispositivo: string;
  estado: 'pendente' | 'na-fila' | 'entregue' | 'respondido' | 'concluido' | 'recusado' | 'expirado' | 'falhou';
  criadoEm: string; expiraEm: string; entregueEm: string | null; concluidoEm: string | null; erro: string;
  /** (semana 7, campo novo) A task de destino da mensagem; ausente na do Orquestrador. */
  sessao?: string | null;
}
/** (remote-control-v3, item 4) Os comandos de criação pelo site: o formulário vai em JSON no texto. */
export type TipoDeCriacao = 'projeto' | 'design';
/** O formulário do Novo projeto (Contracts/V1/CriacaoRemotaV1.cs): os repositórios pelo nome do catálogo da máquina. */
export interface NovoProjetoRemoto {
  nome: string; repositorios: string[]; definicao?: string; nivel?: 'usuario' | 'time' | 'empresa';
  /** (new-direction, item 10) Os produtos marcados, pelo nome do catálogo: as Rules deles entram na execução dos itens. */
  produtos?: string[];
  /** (funcionamento-workflow) O `cli:modelo` do projeto inteiro; só vai à API que anuncia {@link recursoDoModelo}. */
  modelo?: string;
  /**
   * (repo-e-matriz, item 3) Os repositórios que a máquina cria no GitHub ao confirmar o projeto; só vai à API e à máquina que
   * anunciam {@link recursoDoRepositorioNovo}.
   */
  repositoriosNovos?: RepositorioNovoRemoto[];
}
/** (repo-e-matriz, item 3) Um repositório novo do Novo projeto (Contracts/V1/CriacaoRemotaV1.cs, RepositorioNovoRemotoV1). */
export interface RepositorioNovoRemoto { dono: string; nome: string; publico: boolean }
/** O sinal de `GET /api/projetos/recursos` (CriacaoRemotaV1.RecursoModelo): a API aceita o modelo no Novo projeto. */
export const recursoDoModelo = 'modelo-no-novo-projeto-v1';
/**
 * (repo-e-matriz, item 3) CriacaoRemotaV1.RecursoRepositorioNovo: em `GET /api/projetos/recursos`, a API aceita os
 * `repositoriosNovos`; nos `recursos` do catálogo, o dev.kit da máquina os cria.
 */
export const recursoDoRepositorioNovo = 'repositorio-novo-no-projeto-v1';
/** O formulário do Novo design: o repositório pelo nome do catálogo. */
export interface NovoDesignRemoto { repositorio: string }

/**
 * O envio: a mensagem ao Orquestrador, o Ligar/Reiniciar que o serviço da máquina executa (item 8), o pedido do catálogo dos
 * atalhos do chat (o handshake, remote-control-v3) ou a criação de projeto e de projeto de design (item 4).
 */
export interface ComandoNovo {
  id: string; maquinaId: string; tipo: 'mensagem' | 'ligar' | 'reiniciar' | 'catalogo' | 'cancelar-turno' | TipoDeCriacao; texto: string; dispositivo: Dispositivo;
  /** O usuário confirmou reiniciar com o turno em andamento (sem isto, a API responde 409 `turno-em-andamento`). */
  confirmarReinicio?: boolean;
  /** (correções do board remoto) O fluxo do catálogo escolhido no `/`, o agente `cli:modelo` e os parâmetros dele. */
  fluxo?: number; agente?: string; parametros?: Record<string, string>;
  /** (semana 7) A task de destino (o id da execução no retrato): a mensagem vai ao agente dela, só como texto. */
  sessao?: string;
}
/** Uma imagem da fala: o link da API de design, ou o aviso do porquê ela não está no site. */
export interface AnexoDaFala { titulo: string; url?: string | null; aviso?: string | null }
export interface RespostaRemota {
  id: string; maquinaId: string; comandoId: string | null; tipo: string; texto: string; geradaEm: string; recebidaEm: string;
  /** Destino derivado do comando. Ausente em servidores anteriores; nulo no Orquestrador. */
  sessao?: string | null;
}
/** A fala do chat do dev.kit (o recurso `falas-do-desktop`): quem falou e onde a fala nasceu. */
export interface FalaRemota {
  id: string; maquinaId: string; autor: 'dev' | 'orquestrador' | 'agente' | string; origem: 'desktop' | 'remoto' | string; texto: string;
  comandoId: string | null; ditaEm: string; recebidaEm: string;
  /** Campo novo: as imagens citadas na fala (a versão de design gravada). */
  anexos?: AnexoDaFala[] | null;
  /** (semana 7, campo novo) A task da fala; ausente na do chat do Orquestrador. */
  sessao?: string | null;
}
export interface ConversaRemota {
  /** `falas` é campo novo do contrato v1: a API antiga não o manda. */
  comandos: ComandoRemoto[]; respostas: RespostaRemota[]; ultimoEvento: number; falas?: FalaRemota[] | null;
}
/** O catálogo da máquina (contrato seção 5, Contracts/V1/CatalogoRemotoV1.cs): o que os atalhos / # @ do chat oferecem. */
export interface CatalogoRemoto {
  contrato: number; maquinaId: string; geradoEm: string; comandoId: string | null;
  workItems: Array<{ id: number; titulo: string; tipo?: string | null; estado?: string | null }> | null;
  repositorios: Array<{ nome: string; branchPadrao?: string | null }> | null;
  /** `id`, `parametros` e `agentePadrao` são campos novos (correções do board remoto): o dev.kit antigo não os manda. */
  fluxos: Array<FluxoDoCatalogo> | null;
  projetos: Array<{ slug: string; nome: string; situacao?: string | null }> | null;
  /** `repositorio` é campo novo (item 4) e `miniatura` (o link da última versão no site), das correções do board remoto. */
  designs: Array<{ nome: string; telas: number; repositorio?: string | null; miniatura?: string | null }> | null;
  /** Campos novos: os agentes `cli` ou `cli:modelo` da máquina e os membros do time (o parâmetro de usuário). */
  agentes?: string[] | null;
  membros?: string[] | null;
  modelos?: Array<{ valor: string; rotulo: string }> | null;
  /** (new-direction, item 10, campo novo) Os produtos das Rules da máquina e quantas Rules cada um tem. */
  produtos?: Array<{ nome: string; rules?: number }> | null;
  /** (funcionamento-workflow, item 7) O que o dev.kit desta máquina sabe executar, como `recursoDoModelo`; o antigo não o manda. */
  recursos?: string[] | null;
  /** (repo-e-matriz, item 3, campo novo) Os donos do gh da máquina (a conta, depois as organizações): o seletor Dono do Criar repositório. */
  donos?: string[] | null;
}
export interface FluxoDoCatalogo {
  nome: string; descricao?: string | null; id?: number | null; parametros?: ParametroDoFluxo[] | null; agentePadrao?: string | null; agente?: string | null;
}
/** Um parâmetro do fluxo: o `{NOME}`, o tipo do campo, as opções, a marca de usuário do board, se é obrigatório e o padrão. */
export interface ParametroDoFluxo {
  nome: string; rotulo?: string | null; tipo: 'texto' | 'lista' | 'sim-nao' | string; opcoes?: string[] | null; usuario?: boolean;
  obrigatorio?: boolean; padrao?: string | null;
}
/** O último catálogo recebido da máquina, com a data em que a API o recebeu (vale também com o dev.kit fechado). */
export interface CatalogoDaMaquina { maquinaId: string; recebidoEm: string; catalogo: CatalogoRemoto }
export interface EventoDaConversa {
  id: number; tipo: string; maquinaId: string; comando: ComandoRemoto | null; resposta: RespostaRemota | null; em: string;
  fala?: FalaRemota | null;
}
