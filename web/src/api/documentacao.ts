/**
 * A documentação do produto por tópico (new-direction, item 6): o contrato de GET /api/docs/indice e GET /api/docs/{topico}
 * (DevKitPage.Contracts.V1.DocumentacaoV1), só com login. A fonte é o dev.kit.docs num commit fixo (`revisao`).
 */
export type CategoriaDaDocumentacao = 'guia' | 'recurso' | 'fluxo';
export type GrupoDaDocumentacao = 'guia' | 'recursos' | 'fluxos' | 'fluxos-de-projeto';

export interface TopicoDaDocumentacao {
  id: string;
  titulo: string;
  descricao: string;
  categoria: CategoriaDaDocumentacao;
  grupo: GrupoDaDocumentacao;
  /** Só nos fluxos: a identidade estável do fluxo básico (basico:<arquivo>). */
  identidade?: string | null;
  /** Só no Guia de uso (doc-user-2, item 2): a data de publicação do tópico, que dá o selo NOVO nos primeiros 30 dias. */
  publicadoEm?: string | null;
}

export interface IndiceDaDocumentacao {
  versao: number;
  revisao: string;
  atualizadoEm: string;
  topicos: TopicoDaDocumentacao[];
}

export interface ConteudoDaDocumentacao {
  topico: TopicoDaDocumentacao;
  markdown: string;
  revisao: string;
  atualizadoEm: string;
}

/** Os grupos da aba, na ordem da proposta nd-documentacao v12: o Guia de uso no topo. */
export const GRUPOS_DA_DOCUMENTACAO: { grupo: GrupoDaDocumentacao; titulo: string }[] = [
  { grupo: 'guia', titulo: 'Guia de uso' },
  { grupo: 'recursos', titulo: 'Recursos do dev.kit' },
  { grupo: 'fluxos', titulo: 'Fluxos' },
  { grupo: 'fluxos-de-projeto', titulo: 'Fluxos de projeto' },
];

/** Por quantos dias, desde a publicação, o tópico do guia leva o selo NOVO. */
export const DIAS_DO_SELO_NOVO = 30;

/** O tópico é novo: tem data de publicação válida e está nos primeiros {@link DIAS_DO_SELO_NOVO} dias dela. Sem data, não. */
export function topicoNovo(topico: Pick<TopicoDaDocumentacao, 'publicadoEm'>, agora: Date = new Date()): boolean {
  if (!topico.publicadoEm) return false;
  const publicado = new Date(topico.publicadoEm).getTime();
  if (Number.isNaN(publicado)) return false;
  const decorrido = agora.getTime() - publicado;
  return decorrido >= 0 && decorrido < DIAS_DO_SELO_NOVO * 24 * 60 * 60 * 1000;
}

export const rotaDoTopico = (id: string) => `/api/docs/${encodeURIComponent(id)}`;
