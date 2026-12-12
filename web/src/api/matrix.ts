/** Contrato matrix-v1 e matrix-v2, espelhado com Contracts/V1/Matrix.cs e os clientes locais. */
/** Quem cadastrou o eixo (matrix-desenho-v1): o agente, numa task de agente, ou o usuário; editar não troca o autor. */
export interface AutorDoEixoMatrix { tipo: 'agente' | 'usuario'; nome: string; em: string }
/** A tela do Design que ilustra o componente: projeto, tela e versão (a partir de 1). */
export interface ReferenciaVisualMatrix { projeto: string; tela: string; versao: number }
/**
 * Eixo do mapa e da matriz: um componente ou uma layer (a layer também é um componente). id, nome e orientação são a definição
 * normativa — só eles entram na comparação que torna resultados obsoletos. O resto é o cadastro (matrix-desenho-v1), opcional e
 * omitido quando vazio; o rótulo (a intenção do impacto) só existe no componente da matriz. O id é estável: não se renomeia.
 */
export interface EixoMatrix {
  id: string; nome: string; orientacao: string;
  descricao?: string | null; autor?: AutorDoEixoMatrix | null; papel?: 'componente' | 'layer' | null;
  referenciaVisual?: ReferenciaVisualMatrix | null; rotulo?: string | null;
}
export interface RelacaoMatrix {
  id: string; origem: string; destino: string; layers: string[];
  gatilho: string; motivo: string; propagacao: string; verificacao: string;
}
export interface MapaMatrix {
  nome: string; repositorios: string[]; componentes: EixoMatrix[]; layers: EixoMatrix[]; relacoes: RelacaoMatrix[];
}
export interface ResponsavelMatrix { id: string; item: number | null }
/** Desativação com motivo, origem e data; obrigação nunca é apagada. */
export interface DesativacaoDaObrigacaoMatrix { motivo: string; origem: string; em: string }
/** Uma obrigação da célula (matrix-v2), com id estável `<id da célula>.N`; a `.1` é a obrigação original. */
export interface ObrigacaoDaCelulaMatrix {
  id: string; texto: string; origem: string; criterio: string; evidenciaEsperada: string;
  desativacao?: DesativacaoDaObrigacaoMatrix | null;
}
export interface CelulaMatrix {
  id: string; componente: string; layer: string; obrigacao: 'alterar' | 'preservar' | 'verificar';
  aplicavel: boolean; justificativa: string; origem: string; responsaveis: ResponsavelMatrix[];
  /** No JSON do v2 não vêm: espelham a obrigação ".1" (criterioDa, evidenciaEsperadaDa). */
  criterio?: string; evidenciaEsperada?: string;
  /** matrix-v2. Ausente no v1: a obrigação única é a ".1" derivada dos campos da célula (obrigacoesDa). */
  obrigacoes?: ObrigacaoDaCelulaMatrix[] | null;
}
export interface TransferenciaDeValidacaoMatrix {
  id: string; item: number; revisaoDeOrigem: number; responsavelDaFinalizacao: string;
  motivo: string; origem: string; snapshotDoItem: string; em: string; celulasDeOrigem: CelulaMatrix[];
  revogacao?: { motivo: string; origem: string; em: string } | null;
}
export interface MatrizMatrix {
  revisaoDoMapa: number; componentes: EixoMatrix[]; layers: EixoMatrix[]; celulas: CelulaMatrix[];
  coberturas?: { relacao: string; celula: string }[] | null;
  transferencias?: TransferenciaDeValidacaoMatrix[] | null;
}
export type TipoDeRegistroMatrix = 'implementacao' | 'avaliacao' | 'verificacao-final' | 'aceite';
export type ResultadoDoRegistroMatrix = 'atendido' | 'parcial' | 'nao-atendido' | 'nao-aplicavel' | 'aceito';
/** Um resultado ou um aceite. O aceite (matrix-v2) é decisão do desenvolvedor: motivo, autor e data, com as evidências e os SHAs do último resultado. */
export interface RegistroMatrix {
  celula: string; revisaoDaDefinicao: number; responsavel: string; tipo: TipoDeRegistroMatrix;
  resultado: ResultadoDoRegistroMatrix; justificativa: string;
  evidencias: string[]; shas: Record<string, string>;
  evento?: string; sessaoAvaliada?: string; avaliador?: number; revisaoEfetiva?: number;
  revisaoDoContexto?: number; revisaoDaEntrega?: string;
  /** Id estável da obrigação; ausente no registro v1 e nos registros da ".1". */
  obrigacao?: string | null;
  motivo?: string | null; autor?: string | null; em?: string | null;
}
export interface VinculoMatrix { responsavel: string; sessao: string; item: number | null; maquina: string }
export interface EventoMatrix {
  evento: string; matriz: string; maquina: string; sessaoAvaliada: string; avaliador: number;
  revisao: number; revisaoEfetiva: number; revisaoDoContexto: number; responsaveis: string[];
  celulas: string[]; dependencias?: string[]; shas: Record<string, string>; revisaoDaEntrega: string;
  finalizacao?: import('./remoto').ReciboDaFinalizacao | null;
}
export interface DocumentoMatrix {
  contrato: number; aplicacao: string; tipo: 'mapa' | 'matriz' | 'registro' | 'vinculo' | 'evento'; id: string; projeto: string;
  mapa?: MapaMatrix | null; matriz?: MatrizMatrix | null; registro?: RegistroMatrix | null; vinculo?: VinculoMatrix | null;
  evento?: EventoMatrix | null;
}
/** O cabeçalho da listagem; com o cabeçalho do desenho, a API também lista os streams `desenho` (este cliente os ignora ali). */
export interface CabecalhoMatrix { aplicacao: string; tipo: DocumentoMatrix['tipo'] | 'desenho'; id: string; projeto: string; versao: number }
export interface RevisaoMatrix { versao: number; autor: string; em: string; documento: DocumentoMatrix }
export interface EdicaoMatrix { versaoEsperada: number; documento: DocumentoMatrix }
export interface ResultadoMatrix {
  aplicado: boolean; revisao: RevisaoMatrix; mudancas: { celulas: string[]; responsaveis: string[] };
}

/**
 * O desenho da matriz (matrix-desenho-v1): as posições dos cartões, um documento por aplicação e matriz, com versão esperada
 * própria — fora do mapa e fora da revisão normativa da matriz. Não muda prontidão, cobertura nem resultado.
 */
export interface CartaoDoDesenhoMatrix { componente: string; x: number; y: number }
export interface DesenhoMatrix { aplicacao: string; matriz: string; cartoes: CartaoDoDesenhoMatrix[] }
export interface EdicaoDoDesenhoMatrix { versaoEsperada: number; desenho: DesenhoMatrix }
export interface RevisaoDoDesenhoMatrix { versao: number; autor: string; em: string; desenho: DesenhoMatrix }
export interface ResultadoDoDesenhoMatrix { aplicado: boolean; revisao: RevisaoDoDesenhoMatrix }

/** O sinal de suporte da API (anunciado no heartbeat) e o cabeçalho que o cliente manda para ler e gravar v2. */
export const RECURSO_DE_OBRIGACOES = 'matrix-v2';
export const CABECALHO_DE_OBRIGACOES = 'X-DevKit-Matrix-Obrigacoes';
/**
 * matrix-desenho-v1: o cadastro dos eixos e o documento de desenho. Com o cabeçalho, a API recebe e grava o cadastro e serve a
 * rota do desenho; sem ele, serve os eixos sem cadastro e preserva, ao gravar, o que o cliente omitiu. O Board manda o cabeçalho
 * sempre, mas só grava cadastro e desenho quando a API o serve (a rota do desenho responde): a anterior não tem a rota.
 */
export const RECURSO_DE_DESENHO = 'matrix-desenho-v1';
export const CABECALHO_DE_DESENHO = 'X-DevKit-Matrix-Desenho';
/** Os contratos que este cliente conhece; qualquer outro é recusado sem substituir a definição. */
export const contratosConhecidos = [1, 2] as const;
export const contratoConhecido = (contrato: number) => (contratosConhecidos as readonly number[]).includes(contrato);

export const rotaMatrix = (alvo: Pick<CabecalhoMatrix, 'aplicacao' | 'tipo' | 'id'>) =>
  `/api/matrix/${[alvo.aplicacao, alvo.tipo, alvo.id].map(encodeURIComponent).join('/')}`;
/** As operações de obrigação e de aceite da matriz (matrix-v2), as mesmas do devcli. */
export const rotaDasObrigacoes = (alvo: Pick<CabecalhoMatrix, 'aplicacao' | 'id'>, ...trechos: string[]) =>
  `/api/matrix/${[alvo.aplicacao, 'matriz', alvo.id, ...trechos].map(encodeURIComponent).join('/')}`;
/** O documento de desenho da matriz (matrix-desenho-v1): GET devolve o histórico (vazio sem desenho); PUT grava com versão própria. */
export const rotaDoDesenho = (alvo: Pick<CabecalhoMatrix, 'aplicacao' | 'id'>) => rotaDasObrigacoes(alvo, 'desenho');
