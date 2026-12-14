// Os tipos do que gravar.mjs expõe a um teste (src/conteudo/vitrine.test.ts): o HTML das cenas e o orçamento. O
// gravador continua JavaScript: quem o roda é o Node, pelo `npm run midia`.
import type { MidiaDoRoteiro } from './roteiro.mjs';

/** O orçamento do repositório (docs/arquitetura.md), em bytes: por arquivo e no total da pasta. */
export const ORCAMENTO: { porArquivo: number; total: number };

/** O documento da mídia inteira — os slides empilhados, cada um visível na sua janela de tempo — e a duração em segundos. */
export function html(midia: MidiaDoRoteiro): { total: number; documento: string };
