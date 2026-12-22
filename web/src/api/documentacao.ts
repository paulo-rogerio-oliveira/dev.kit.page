/**
 * A documentação do produto por tópico (new-direction, item 6): o contrato de GET /api/docs/indice e GET /api/docs/{topico}
 * (DevKitPage.Contracts.V1.DocumentacaoV1), só com login. A fonte é o dev.kit.docs num commit fixo (`revisao`).
 */
export type CategoriaDaDocumentacao = 'recurso' | 'fluxo';
export type GrupoDaDocumentacao = 'recursos' | 'fluxos' | 'fluxos-de-projeto';

export interface TopicoDaDocumentacao {
  id: string;
  titulo: string;
  descricao: string;
  categoria: CategoriaDaDocumentacao;
  grupo: GrupoDaDocumentacao;
  /** Só nos fluxos: a identidade estável do fluxo básico (basico:<arquivo>). */
  identidade?: string | null;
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

/** Os grupos da aba, na ordem da proposta nd-documentacao v2. */
export const GRUPOS_DA_DOCUMENTACAO: { grupo: GrupoDaDocumentacao; titulo: string }[] = [
  { grupo: 'recursos', titulo: 'Recursos do dev.kit' },
  { grupo: 'fluxos', titulo: 'Fluxos' },
  { grupo: 'fluxos-de-projeto', titulo: 'Fluxos de projeto' },
];

export const rotaDoTopico = (id: string) => `/api/docs/${encodeURIComponent(id)}`;
