// Os tipos do roteiro.mjs, para os testes do conteúdo (src/conteudo/landing.test.ts e vitrine.test.ts) conferirem o
// roteiro: as mídias que a home usa, sem legenda sobreposta (US #467), e a vitrine do tour com os seus capítulos. O
// roteiro continua JavaScript: quem o roda é o Node, pelo `npm run midia`.

export interface Tela {
  arquivo: string;
  largura: number;
  altura: number;
}

/** Um passo da câmera: o destaque [x, y, largura, altura] em pixels da captura e o zoom. */
export interface Passo {
  em: number;
  destaque: [number, number, number, number];
  zoom: number;
  legenda?: string;
}

export interface Slide {
  tipo: 'tela' | 'terminal';
  duracao: number;
  /** O capítulo do roteiro a que o quadro pertence (os da vitrine). */
  capitulo?: string;
  tela?: Tela;
  passos?: Passo[];
  legenda?: string;
}

export interface MidiaDoRoteiro {
  nome: string;
  /** O palco atrás da captura: o escuro da marca (padrão) ou o claro do app (a vitrine). */
  fundo?: 'escuro' | 'claro';
  /** O -crf de cada formato quando a mídia pede outro (orçamento apertado); sem ele, o padrão das mídias da home. */
  crf?: { mp4?: number; webm?: number };
  slides: Slide[];
}

export const TELAS: Record<string, Tela>;
export const MIDIAS: MidiaDoRoteiro[];
/** A vitrine do tour em tema claro: gravada à parte, ainda não usada pela home. */
export const VITRINE: MidiaDoRoteiro;
