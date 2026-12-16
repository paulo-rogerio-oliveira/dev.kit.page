// Os tipos do roteiro.mjs, para os testes do conteúdo (src/conteudo/landing.test.ts e vitrine.test.ts) conferirem o
// vídeo do hero: os capítulos (os mesmos da página), as telas claras e nenhuma legenda por cima. O roteiro continua
// JavaScript: quem o roda é o Node, pelo `npm run midia`.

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
  /** O capítulo do roteiro a que o quadro pertence (os da página, em VIDEO_DO_HERO). */
  capitulo?: string;
  tela?: Tela;
  passos?: Passo[];
  legenda?: string;
}

export interface MidiaDoRoteiro {
  nome: string;
  /** O palco atrás da captura: o escuro da marca (padrão) ou o claro do app (a vitrine). */
  fundo?: 'escuro' | 'claro';
  /** O -crf de cada formato quando a mídia pede outro (orçamento apertado); sem ele, o padrão do gravador. */
  crf?: { mp4?: number; webm?: number };
  slides: Slide[];
}

export const TELAS: Record<string, Tela>;
/** O vídeo do hero, em tema claro: o único vídeo da landing desde o landing-2. */
export const VITRINE: MidiaDoRoteiro;
