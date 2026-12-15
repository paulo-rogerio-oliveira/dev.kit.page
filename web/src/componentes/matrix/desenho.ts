import type {
  AutorDoEixoMatrix, CelulaMatrix, DocumentoMatrix, EixoMatrix, MapaMatrix, ObrigacaoDaCelulaMatrix, ReferenciaVisualMatrix,
  ResponsavelMatrix, RevisaoDoDesenhoMatrix, RevisaoMatrix,
} from '../../api/matrix';
import {
  camposDoCadastro, celulasAlteradas, comoV2, estadoDaObrigacao, igualEstavel, normalizar, obrigacoesAtivasDa, obrigacoesDa, piorEstado,
  proximoIdDeObrigacao, temCadastro, textoDa, ultimoResultadoDaObrigacao, validarCelula, type EstadoMatrix,
} from './modelo';

/**
 * O desenho da matriz lido sobre o contrato (matrix-desenho-v1), com as mesmas regras do git.kit (DesenhoDaMatrix.Ler), sem mudar
 * prontidão nem cobertura:
 * - cartão = componente da matriz, com o rótulo do impacto, o cadastro e a posição do documento de desenho (nula sem posição);
 * - layer ligada = célula aplicável; não se aplica = célula aplicavel=false, com a justificativa como motivo; sem célula = "sem decisão";
 * - avaliação = obrigação v2 ativa das células aplicáveis, agrupada pelas layers em que vale (mesmo texto, critério e evidência), com o
 *   pior estado delas;
 * - evidência e artefato = a evidência esperada e as evidências do último resultado de cada obrigação;
 * - seta = relação do mapa (na revisão fixada pela matriz) entre dois componentes da matriz, com as células que a cobrem.
 */
export type EstadoDaLayerNoDesenho = 'ligada' | 'nao-se-aplica' | 'sem-decisao';
export interface LayerDoCartao { layer: string; nome: string; estado: EstadoDaLayerNoDesenho; celula?: string; motivo?: string }
export interface AvaliacaoDoCartao {
  obrigacoes: string[]; layers: string[]; texto: string; criterio: string; evidenciaEsperada: string; estado: EstadoMatrix; evidencias: string[];
}
export interface CartaoDoDesenho {
  componente: string; nome: string; rotulo: string; descricao: string; autor: AutorDoEixoMatrix | null; referenciaVisual: ReferenciaVisualMatrix | null;
  x: number | null; y: number | null; layers: LayerDoCartao[]; avaliacoes: AvaliacaoDoCartao[]; responsaveis: ResponsavelMatrix[];
}
export interface SetaDoDesenho { relacao: string; origem: string; destino: string; layers: string[]; celulas: string[] }
export interface DesenhoLido {
  aplicacao: string; matriz: string; projeto: string; revisaoDaMatriz: number; revisaoDoMapa: number; versaoDoDesenho: number;
  cartoes: CartaoDoDesenho[]; setas: SetaDoDesenho[];
}
export interface Posicao { x: number; y: number }

export function lerDesenho({ documento, versao, mapa, desenho, registros, historico }: {
  documento: DocumentoMatrix; versao: number; mapa: MapaMatrix | null | undefined; desenho: RevisaoDoDesenhoMatrix | null | undefined;
  registros: RevisaoMatrix[]; historico: RevisaoMatrix[];
}): DesenhoLido {
  const m = documento.matriz;
  if (!m) throw new Error('O desenho é de uma matriz.');
  const posicoes = new Map((desenho?.desenho.cartoes ?? []).map(c => [c.componente, c]));
  const cartoes = m.componentes.map((componente): CartaoDoDesenho => {
    const layers = m.layers.map((layer): LayerDoCartao => {
      const c = m.celulas.find(x => x.componente === componente.id && x.layer === layer.id);
      return !c ? { layer: layer.id, nome: layer.nome, estado: 'sem-decisao' }
        : c.aplicavel ? { layer: layer.id, nome: layer.nome, estado: 'ligada', celula: c.id }
          : { layer: layer.id, nome: layer.nome, estado: 'nao-se-aplica', celula: c.id, motivo: c.justificativa };
    });
    const grupos = new Map<string, { celula: CelulaMatrix; obrigacao: ObrigacaoDaCelulaMatrix }[]>();
    for (const c of m.celulas.filter(x => x.componente === componente.id && x.aplicavel))
      for (const o of obrigacoesAtivasDa(c)) {
        const chave = JSON.stringify([o.texto, o.criterio, o.evidenciaEsperada]);
        grupos.set(chave, [...(grupos.get(chave) ?? []), { celula: c, obrigacao: o }]);
      }
    const avaliacoes = [...grupos.values()].map((g): AvaliacaoDoCartao => ({
      obrigacoes: g.map(x => x.obrigacao.id),
      layers: [...new Set(g.map(x => x.celula.layer))],
      texto: g[0].obrigacao.texto, criterio: g[0].obrigacao.criterio, evidenciaEsperada: g[0].obrigacao.evidenciaEsperada,
      estado: piorEstado(g.map(x => estadoDaObrigacao(x.celula, x.obrigacao.id, registros, historico))),
      evidencias: [...new Set(g.flatMap(x => ultimoResultadoDaObrigacao(registros, x.celula.id, x.obrigacao.id)?.evidencias ?? []))],
    }));
    const posicao = posicoes.get(componente.id);
    const responsaveis = [...new Map(m.celulas.filter(x => x.componente === componente.id).flatMap(x => x.responsaveis).map(r => [r.id, r])).values()];
    return {
      componente: componente.id, nome: componente.nome, rotulo: componente.rotulo ?? '', descricao: componente.descricao ?? '',
      autor: componente.autor ?? null, referenciaVisual: componente.referenciaVisual ?? null,
      x: posicao?.x ?? null, y: posicao?.y ?? null, layers, avaliacoes, responsaveis,
    };
  });
  const daMatriz = (id: string) => m.componentes.some(c => c.id === id);
  const setas = (mapa?.relacoes ?? []).filter(r => daMatriz(r.origem) && daMatriz(r.destino)).map((r): SetaDoDesenho => ({
    relacao: r.id, origem: r.origem, destino: r.destino, layers: r.layers,
    celulas: (m.coberturas ?? []).filter(c => c.relacao === r.id).map(c => c.celula),
  }));
  return { aplicacao: documento.aplicacao, matriz: documento.id, projeto: documento.projeto, revisaoDaMatriz: versao,
    revisaoDoMapa: m.revisaoDoMapa, versaoDoDesenho: desenho?.versao ?? 0, cartoes, setas };
}

/** O mapa na revisão que a matriz fixou: é dele que saem as setas (sem ela no histórico, a mais recente). */
export function mapaDaRevisao(mapas: RevisaoMatrix[], revisaoDoMapa: number | undefined): MapaMatrix | null {
  return mapas.find(r => r.versao === revisaoDoMapa)?.documento.mapa ?? mapas[mapas.length - 1]?.documento.mapa ?? null;
}

// ---------- Chips: os textos são os do desktop ----------

/** Avaliação sem texto nasce quando a layer é ligada antes da avaliação: o cartão a mostra "a definir" até completar. */
export const avaliacaoADefinir = (a: AvaliacaoDoCartao) => !textoDa({ id: '', texto: a.texto, origem: '', criterio: '', evidenciaEsperada: '' }).trim();
export const textoDaAvaliacao = (a: AvaliacaoDoCartao) => avaliacaoADefinir(a) ? 'Avaliação a definir'
  : textoDa({ id: '', texto: a.texto, origem: '', criterio: a.criterio, evidenciaEsperada: a.evidenciaEsperada });
/** "Avaliação de código · Serviço, devcli": a avaliação e as layers em que vale. */
export function rotuloDaAvaliacao(a: AvaliacaoDoCartao, layers: LayerDoCartao[]): string {
  const nomes = a.layers.map(id => layers.find(l => l.layer === id)?.nome ?? id);
  return nomes.length ? `${textoDaAvaliacao(a)} · ${nomes.join(', ')}` : textoDaAvaliacao(a);
}
/** As layers ligadas (laranja) e as sem decisão (tracejadas, "devcli · sem decisão"); a não aplicável não vira chip. */
export const layersLigadas = (c: CartaoDoDesenho) => c.layers.filter(l => l.estado === 'ligada');
export const layersSemDecisao = (c: CartaoDoDesenho) => c.layers.filter(l => l.estado === 'sem-decisao');
export const rotuloSemDecisao = (l: LayerDoCartao) => `${l.nome} · sem decisão`;
/** Evidência e artefato (cinza): a esperada de cada avaliação e as entregues no último resultado, sem repetir. */
export const evidenciasDoCartao = (c: CartaoDoDesenho) =>
  [...new Set(c.avaliacoes.flatMap(a => [a.evidenciaEsperada.trim(), ...a.evidencias]).filter(Boolean))];
/** Os chips de evidência do cartão: um por nome de artefato, com o texto inteiro (nome · tipo) para a dica. */
export function chipsDeEvidencia(c: CartaoDoDesenho): { nome: string; texto: string }[] {
  const chips = new Map<string, string>();
  for (const texto of evidenciasDoCartao(c)) if (!chips.has(nomeDoArtefato(texto))) chips.set(nomeDoArtefato(texto), texto);
  return [...chips].map(([nome, texto]) => ({ nome, texto }));
}

/** O tamanho da marca do autor: o nome de outro usuário (um login, às vezes um e-mail) não pode espremer o título do cartão. */
export const MARCA_MAXIMA = 10;
/**
 * A marca do autor no cartão e na paleta: o agente, você (o usuário logado), o nome curto de outro usuário (o primeiro trecho do login,
 * sem domínio, cortado em {@link MARCA_MAXIMA} letras com reticências; o nome inteiro vai na dica) ou "mapa" (sem cadastro).
 */
export function marcaDoAutor(autor: AutorDoEixoMatrix | null | undefined, login: string): string {
  if (!autor) return 'mapa';
  if (autor.tipo === 'agente') return 'agente';
  if (autor.nome === login && !!login) return 'você';
  const nome = autor.nome.split('@')[0].split(/[\s._-]/)[0].trim() || autor.nome.trim();
  return nome.length > MARCA_MAXIMA ? `${nome.slice(0, MARCA_MAXIMA)}…` : nome;
}
/**
 * O nome do artefato no chip do cartão: o texto da evidência até o primeiro " · " ("ChatDaTaskTests · log de testes" vira
 * "ChatDaTaskTests"); o diálogo mostra o texto inteiro, com o tipo, como na proposta.
 */
export const nomeDoArtefato = (texto: string) => texto.split(' · ')[0].trim() || texto.trim();
/** Os tipos de artefato sugeridos ao lado do nome, como na proposta ("ChatDaTaskTests · log de testes", "Recaptura claro e escuro · PNG"). */
export const TIPOS_DE_ARTEFATO = ['log de testes', 'PNG', 'diff', 'pacote', 'log da entrega'];
/** O texto da evidência esperada: o nome do artefato e, se houver, o tipo, separados por " · ". */
export const textoDaEvidencia = (nome: string, tipo = '') => [nome.trim(), tipo.trim()].filter(Boolean).join(' · ');
export function descricaoDoAutor(autor: AutorDoEixoMatrix | null | undefined, login: string): string {
  if (!autor) return 'Componente do mapa, sem autor cadastrado';
  if (autor.tipo === 'agente') return `Agente · ${autor.nome}`;
  return autor.nome === login && !!login ? `Você · ${autor.nome}` : `Usuário · ${autor.nome}`;
}
/** "item 1", "itens 1 e 2" ou os ids das tasks: quem responde pelas células do cartão. */
export function responsaveisDoCartao(c: Pick<CartaoDoDesenho, 'responsaveis'>): string {
  const itens = [...new Set(c.responsaveis.flatMap(r => r.item ? [r.item] : []))].sort((a, b) => a - b);
  const outros = c.responsaveis.filter(r => !r.item).map(r => r.id);
  const partes = [itens.length === 1 ? `item ${itens[0]}` : itens.length ? `itens ${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}` : '', ...outros];
  return partes.filter(Boolean).join(', ');
}
export const linhaDoCartao = (c: CartaoDoDesenho) => [c.descricao.trim(), responsaveisDoCartao(c)].filter(Boolean).join(' · ');

// ---------- Posições: Organizar, Ajustar e as setas ----------

export const LARGURA_DO_CARTAO = 250;
export const ESPACO_ENTRE_COLUNAS = 40;
export const ESPACO_ENTRE_CARTOES = 40;
export const MARGEM_DO_DESENHO = 16;
/**
 * As linhas que os chips ocupam na largura útil do cartão: cada chip mede o texto (11 px, ~6,2 px por letra) mais o molde e o ponto, e
 * a linha quebra quando o próximo não cabe. Os rótulos longos ("Resultado por célula · Desktop") ficam um ou dois por linha, não três.
 */
export function linhasDosChips(textos: string[], largura = LARGURA_DO_CARTAO - 24): number {
  if (!textos.length) return 0;
  let linhas = 1, usado = 0;
  for (const t of textos) {
    const w = 26 + t.length * 6.2;
    if (usado > 0 && usado + 6 + w > largura) { linhas++; usado = w; } else usado += (usado > 0 ? 6 : 0) + w;
  }
  return linhas;
}
/** A altura que o cartão ocupa antes de medido: os chips de cima e os de baixo pelas linhas que realmente ocupam. */
export function alturaEstimada(c: CartaoDoDesenho): number {
  const topo = linhasDosChips([...layersLigadas(c).map(l => l.nome), ...layersSemDecisao(c).map(rotuloSemDecisao)]);
  const baixo = linhasDosChips([...c.avaliacoes.map(a => rotuloDaAvaliacao(a, c.layers)), ...chipsDeEvidencia(c).map(x => x.nome)]);
  return 96 + (topo ? 12 + topo * 24 : 0) + (baixo ? 12 + baixo * 24 : 22) + (c.rotulo ? 18 : 0);
}

/** A coluna de cada cartão: o maior caminho de impactos até ele (a origem da alteração fica na primeira). Ciclos não alongam. */
export function colunas(cartoes: { componente: string }[], setas: SetaDoDesenho[]): Map<string, number> {
  const ids = cartoes.map(c => c.componente);
  const coluna = new Map(ids.map(id => [id, 0]));
  for (let volta = 0; volta < ids.length; volta++) {
    let mudou = false;
    for (const s of setas) {
      if (!coluna.has(s.origem) || !coluna.has(s.destino) || s.origem === s.destino) continue;
      const proxima = coluna.get(s.origem)! + 1;
      if (proxima > coluna.get(s.destino)! && proxima < ids.length) { coluna.set(s.destino, proxima); mudou = true; }
    }
    if (!mudou) break;
  }
  return coluna;
}

/** A ordem do Organizar: por coluna e, dentro dela, na ordem dos componentes da matriz. É também a ordem da lista no celular. */
export function ordemDoOrganizar<T extends { componente: string }>(cartoes: T[], setas: SetaDoDesenho[]): T[] {
  const coluna = colunas(cartoes, setas);
  return cartoes.map((c, i) => ({ c, i })).sort((a, b) => coluna.get(a.c.componente)! - coluna.get(b.c.componente)! || a.i - b.i).map(x => x.c);
}

/** Organizar: colunas pela direção das setas, cartões empilhados e cada coluna centrada na mais alta. */
export function organizar(cartoes: CartaoDoDesenho[], setas: SetaDoDesenho[], alturas: Record<string, number> = {}): Record<string, Posicao> {
  const coluna = colunas(cartoes, setas);
  const altura = (c: CartaoDoDesenho) => alturas[c.componente] || alturaEstimada(c);
  const porColuna = new Map<number, CartaoDoDesenho[]>();
  for (const c of ordemDoOrganizar(cartoes, setas)) porColuna.set(coluna.get(c.componente)!, [...(porColuna.get(coluna.get(c.componente)!) ?? []), c]);
  const total = (lista: CartaoDoDesenho[]) => lista.reduce((s, c) => s + altura(c), 0) + ESPACO_ENTRE_CARTOES * Math.max(0, lista.length - 1);
  const maior = Math.max(0, ...[...porColuna.values()].map(total));
  const posicoes: Record<string, Posicao> = {};
  for (const [n, lista] of porColuna) {
    let y = MARGEM_DO_DESENHO + Math.round((maior - total(lista)) / 2);
    for (const c of lista) {
      posicoes[c.componente] = { x: MARGEM_DO_DESENHO + n * (LARGURA_DO_CARTAO + ESPACO_ENTRE_COLUNAS), y };
      y += altura(c) + ESPACO_ENTRE_CARTOES;
    }
  }
  return posicoes;
}

/** As posições efetivas: a do rascunho, a salva no documento de desenho e, para o cartão ainda não posto, a do Organizar. */
export function posicoesEfetivas(desenho: DesenhoLido, rascunho: Record<string, Posicao>, alturas: Record<string, number> = {}): Record<string, Posicao> {
  const organizado = organizar(desenho.cartoes, desenho.setas, alturas);
  return Object.fromEntries(desenho.cartoes.map(c => [c.componente,
    rascunho[c.componente] ?? (c.x !== null && c.y !== null ? { x: c.x, y: c.y } : organizado[c.componente])]));
}

/** Uma posição livre para o cartão novo: à direita do mais à direita, na altura do primeiro. */
export function posicaoLivre(posicoes: Record<string, Posicao>): Posicao {
  const todas = Object.values(posicoes);
  if (!todas.length) return { x: MARGEM_DO_DESENHO, y: MARGEM_DO_DESENHO };
  return { x: Math.max(...todas.map(p => p.x)) + LARGURA_DO_CARTAO + ESPACO_ENTRE_COLUNAS, y: Math.min(...todas.map(p => p.y)) };
}

export const ZOOM_MINIMO = 0.5;
export const ZOOM_MAXIMO = 1.5;
export const limitarZoom = (z: number) => Math.round(Math.min(ZOOM_MAXIMO, Math.max(ZOOM_MINIMO, z)) * 100) / 100;
/** Ajustar: o zoom que cabe todos os cartões na área visível (entre 50% e 150%) e o canto de onde rolar. */
export function ajustar(posicoes: Record<string, Posicao>, alturas: Record<string, number>, largura: number, altura: number): { zoom: number; x: number; y: number } {
  const ids = Object.keys(posicoes);
  if (!ids.length || largura <= 0 || altura <= 0) return { zoom: 1, x: 0, y: 0 };
  const x0 = Math.min(...ids.map(id => posicoes[id].x)), y0 = Math.min(...ids.map(id => posicoes[id].y));
  const x1 = Math.max(...ids.map(id => posicoes[id].x + LARGURA_DO_CARTAO)), y1 = Math.max(...ids.map(id => posicoes[id].y + (alturas[id] || 180)));
  const folga = 2 * MARGEM_DO_DESENHO;
  const zoom = limitarZoom(Math.min(largura / (x1 - x0 + folga), altura / (y1 - y0 + folga)));
  return { zoom, x: Math.max(0, (x0 - MARGEM_DO_DESENHO) * zoom), y: Math.max(0, (y0 - MARGEM_DO_DESENHO) * zoom) };
}

export interface CurvaDaSeta { inicio: Posicao; c1: Posicao; c2: Posicao; fim: Posicao }
export interface CaminhoDaSeta { d: string; rotulo: Posicao; inicio: Posicao; fim: Posicao; curva: CurvaDaSeta }
/**
 * A seta de um impacto a outro: sai da borda direita da origem e chega à esquerda do destino, em curva. Com várias setas no mesmo
 * lado do cartão, os pontos se repartem pela altura dele. O rótulo "impacta" fica no meio da curva — salvo quando dois rótulos cairiam
 * um sobre o outro (<see cref="espalharRotulos"/>).
 */
export function caminhoDaSeta(origem: Posicao & { altura: number }, destino: Posicao & { altura: number },
  saida = { indice: 0, total: 1 }, chegada = { indice: 0, total: 1 }): CaminhoDaSeta {
  const inicio = { x: origem.x + LARGURA_DO_CARTAO, y: origem.y + origem.altura * (saida.indice + 1) / (saida.total + 1) };
  const fim = { x: destino.x, y: destino.y + destino.altura * (chegada.indice + 1) / (chegada.total + 1) };
  const dx = Math.max(40, Math.abs(fim.x - inicio.x) / 2);
  const c1 = { x: inicio.x + dx, y: inicio.y }, c2 = { x: fim.x - dx, y: fim.y };
  const curva = { inicio, c1, c2, fim };
  const rotulo = pontoDaCurva(curva, 0.5);
  const n = (v: number) => Math.round(v * 10) / 10;
  return { d: `M ${n(inicio.x)} ${n(inicio.y)} C ${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(fim.x)} ${n(fim.y)}`, rotulo, inicio, fim, curva };
}

/** O ponto da curva no parâmetro t (0: a origem; 1: o destino). */
export function pontoDaCurva(c: CurvaDaSeta, t: number): Posicao {
  const u = 1 - t;
  return { x: u * u * u * c.inicio.x + 3 * u * u * t * c.c1.x + 3 * u * t * t * c.c2.x + t * t * t * c.fim.x,
    y: u * u * u * c.inicio.y + 3 * u * u * t * c.c1.y + 3 * u * t * t * c.c2.y + t * t * t * c.fim.y };
}

/** A caixa do rótulo "impacta" (a pílula de 11 px com a folga), para saber quando dois se cobrem. */
export const ROTULO_DA_SETA = { largura: 64, altura: 20 };
/** Os pontos da curva onde o rótulo pode parar, do meio para as pontas. */
const PARAMETROS_DO_ROTULO = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.15, 0.85];
/**
 * A posição de cada rótulo "impacta": o meio da curva; quando ali ele cobrir outro rótulo ou cair sobre um cartão (a seta que volta
 * para a esquerda passa por cima deles), desliza pela curva, do meio para as pontas, até o primeiro ponto livre; sem nenhum, fica no meio.
 */
export function espalharRotulos(caminhos: CaminhoDaSeta[], cartoes: (Posicao & { altura: number })[] = []): Posicao[] {
  const meia = { x: ROTULO_DA_SETA.largura / 2 + 3, y: ROTULO_DA_SETA.altura / 2 + 1 };
  const cobre = (a: Posicao, b: Posicao) => Math.abs(a.x - b.x) < ROTULO_DA_SETA.largura + 6 && Math.abs(a.y - b.y) < ROTULO_DA_SETA.altura + 2;
  const sobreCartao = (p: Posicao) => cartoes.some(c => p.x + meia.x > c.x && p.x - meia.x < c.x + LARGURA_DO_CARTAO && p.y + meia.y > c.y && p.y - meia.y < c.y + c.altura);
  const postos: Posicao[] = [];
  return caminhos.map(c => {
    const livre = PARAMETROS_DO_ROTULO.map(t => pontoDaCurva(c.curva, t)).find(p => !sobreCartao(p) && !postos.some(q => cobre(p, q)));
    const ponto = livre ?? c.rotulo;
    postos.push(ponto);
    return ponto;
  });
}

/** O documento de desenho a gravar: as posições dos cartões da revisão atual da matriz, arredondadas. */
export function documentoDoDesenho(aplicacao: string, matriz: string, componentes: string[], posicoes: Record<string, Posicao>) {
  return { aplicacao, matriz, cartoes: componentes.filter(c => posicoes[c]).map(c => ({ componente: c, x: Math.round(posicoes[c].x), y: Math.round(posicoes[c].y) })) };
}

// ---------- O desenho sobre o rascunho da matriz ----------
// (projeto visual · item 9) Os gestos que tocam os DOIS documentos — criar cartão, cadastrar eixo, ligar layer, marcar não se aplica, a
// decisão única e traçar seta — foram para a API (useGestosDoDesenho): as regras são as mesmas do desktop e do devcli, e nada fica
// duplicado aqui. Ficam no Board só o que é do rascunho da matriz (as avaliações e as evidências, que a matriz-v2 já serve) e as leituras.

const hojeIso = () => new Date().toISOString().slice(0, 10);

/** Os itens da paleta que não vêm da matriz: as avaliações e as evidências mais comuns, com critério e evidência de partida. */
export interface ModeloDeAvaliacao { texto: string; criterio: string; evidenciaEsperada: string }
export const AVALIACOES_PADRAO: ModeloDeAvaliacao[] = [
  { texto: 'Avaliação de código', criterio: 'Código e testes do impacto conferidos pelo avaliador de código.', evidenciaEsperada: 'Log de testes' },
  { texto: 'Avaliação visual', criterio: 'Tela conferida com a proposta, nos temas e larguras afetados.', evidenciaEsperada: 'Recaptura' },
  { texto: 'Regressão', criterio: 'Regressão completa verde no SHA final do projeto.', evidenciaEsperada: 'Log da regressão' },
];
export const EVIDENCIAS_PADRAO = ['Log de testes', 'Recaptura', 'Diff', 'Pacote'];

/** As avaliações da paleta: as padrão e as que a matriz já usa (pelo texto), sem as a definir. */
export function avaliacoesDaPaleta(desenho: DesenhoLido | null): ModeloDeAvaliacao[] {
  const daMatriz = (desenho?.cartoes ?? []).flatMap(c => c.avaliacoes).filter(a => !avaliacaoADefinir(a))
    .map(a => ({ texto: textoDaAvaliacao(a), criterio: a.criterio, evidenciaEsperada: a.evidenciaEsperada }));
  const todas = [...AVALIACOES_PADRAO, ...daMatriz];
  return todas.filter((a, i) => todas.findIndex(b => b.texto === a.texto) === i);
}
/** As evidências conhecidas para sugerir no diálogo: as da paleta (as genéricas) e as que a matriz já usa ou recebeu. */
export function evidenciasConhecidas(desenho: DesenhoLido | null): string[] {
  return [...new Set([...EVIDENCIAS_PADRAO, ...(desenho?.cartoes ?? []).flatMap(evidenciasDoCartao)])];
}

/** O eixo com o cadastro editado: campo vazio some (omitido do JSON); o papel vem junto quando o eixo ganha cadastro. */
export function comCadastro(e: EixoMatrix, parcial: Partial<Pick<EixoMatrix, 'descricao' | 'referenciaVisual' | 'rotulo'>>, papel: 'componente' | 'layer'): EixoMatrix {
  const novo: EixoMatrix = { ...e, ...parcial };
  for (const campo of camposDoCadastro) {
    const v = novo[campo];
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) delete novo[campo];
  }
  if (!novo.papel && temCadastro(novo)) novo.papel = papel;
  return novo;
}

/** Rotular e cadastrar o impacto: só o cadastro do componente da matriz muda; nenhuma célula, nenhum resultado. */
export function editarImpacto(d: DocumentoMatrix, componente: string, parcial: Partial<Pick<EixoMatrix, 'descricao' | 'referenciaVisual' | 'rotulo'>>): DocumentoMatrix {
  const m = d.matriz!;
  return { ...d, matriz: { ...m, componentes: m.componentes.map(c => c.id === componente ? comCadastro(c, parcial, 'componente') : c) } };
}

/** "3 layers sem decisão: Board, devcli e Catálogo": as layers que a decisão única do cartão novo vai marcar. */
export function semDecisaoDoCartao(c: CartaoDoDesenho): string {
  const nomes = layersSemDecisao(c).map(l => l.nome);
  return nomes.length === 0 ? '' : nomes.length === 1 ? `1 layer sem decisão: ${nomes[0]}`
    : `${nomes.length} layers sem decisão: ${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
}

/**
 * (projeto visual · item 9) A prévia do gesto, na barra do desenho enquanto há rascunho: o que o Salvar mapa e matriz grava em cada
 * revisão — "mapa r1 → r2 · +1 componente; matriz r1 → r2 · +1 célula com dono".
 */
export function previaDoGesto(base: DocumentoMatrix | null, documento: DocumentoMatrix, versaoDaMatriz: number,
  mapaBase: DocumentoMatrix | null, versaoDoMapa: number, mapaNovo: DocumentoMatrix | null): string {
  /** "+1 componente", "-2 células com dono": o item da prévia, ou nada quando nada mudou. */
  const item = (n: number, singular: string, plural: string) => n ? [`${n > 0 ? '+' : ''}${n} ${Math.abs(n) === 1 ? singular : plural}`] : [];
  const partes: string[] = [];
  if (mapaBase?.mapa && mapaNovo?.mapa && !igualEstavel(mapaBase.mapa, mapaNovo.mapa)) {
    const antes = mapaBase.mapa, depois = mapaNovo.mapa;
    const novos = (a: { id: string }[], b: { id: string }[]) => b.filter(x => !a.some(y => y.id === x.id)).length;
    const itens = [...item(novos(antes.componentes, depois.componentes), 'componente', 'componentes'), ...item(novos(antes.layers, depois.layers), 'layer', 'layers'),
      ...item(novos(antes.relacoes, depois.relacoes), 'relação', 'relações')];
    if (itens.length) partes.push(`mapa r${versaoDoMapa} → r${versaoDoMapa + 1} · ${itens.join(' · ')}`);
  }
  const a = base?.matriz, b = documento.matriz;
  if (a && b) {
    const comDono = (m: typeof a) => m.celulas.filter(c => c.aplicavel && c.responsaveis.length > 0).length;
    const naoSeAplica = (m: typeof a) => m.celulas.filter(c => !c.aplicavel).length;
    const ligadas = comDono(b) - comDono(a), nsa = naoSeAplica(b) - naoSeAplica(a);
    const eixos = [...b.componentes, ...b.layers].filter(x => ![...a.componentes, ...a.layers].some(y => y.id === x.id)).length;
    const itens = [...item(ligadas, 'célula com dono', 'células com dono'), ...item(nsa, 'layer não se aplica', 'layers não se aplicam'), ...item(eixos, 'eixo', 'eixos')];
    if (itens.length) partes.push(`matriz r${versaoDaMatriz} → r${versaoDaMatriz + 1} · ${itens.join(' · ')}`);
  }
  return partes.join('; ');
}

/**
 * (projeto visual · item 9) O DESENHO DO RECORTE de uma task, lido sobre o desenho da matriz: os cartões dos componentes com célula do
 * recorte ("suas") e os vizinhos a que uma seta os liga (só consulta), as setas com pelo menos uma ponta da task e as posições salvas.
 * É a leitura da aba Impactos da task no Board, só leitura — o desenho se edita em Impactos do projeto.
 */
export interface CartaoDoRecorte extends CartaoDoDesenho { sua: boolean; item: number | null; layersSua: Set<string> }
export interface DesenhoDoRecorte { cartoes: CartaoDoRecorte[]; setas: SetaDoDesenho[] }
export function lerDesenhoDoRecorte(desenho: DesenhoLido, celulasDoRecorte: string[]): DesenhoDoRecorte | null {
  const suas = new Set(celulasDoRecorte);
  if (!suas.size) return null;
  const donos = new Set(desenho.cartoes.filter(c => c.layers.some(l => l.celula && suas.has(l.celula))).map(c => c.componente));
  const setas = desenho.setas.filter(s => donos.has(s.origem) || donos.has(s.destino));
  const noRecorte = new Set([...donos, ...setas.flatMap(s => [s.origem, s.destino])]);
  const cartoes = desenho.cartoes.filter(c => noRecorte.has(c.componente)).map((c): CartaoDoRecorte => {
    // De quem é o vizinho: o item mais frequente entre os responsáveis das células dele.
    const itens = c.responsaveis.flatMap(r => r.item ? [r.item] : []);
    const item = !donos.has(c.componente) && itens.length
      ? [...new Set(itens)].sort((a, b) => itens.filter(x => x === b).length - itens.filter(x => x === a).length)[0] : null;
    return { ...c, sua: donos.has(c.componente), item, layersSua: new Set(c.layers.filter(l => l.celula && suas.has(l.celula)).map(l => l.layer)) };
  });
  return { cartoes, setas };
}

/** Desfazer uma ligação ainda não salva: a célula some e a layer volta a "sem decisão". A célula salva só sai como não se aplica. */
export function desligarLayerNova(d: DocumentoMatrix, base: DocumentoMatrix, componente: string, layer: string): DocumentoMatrix {
  const m = d.matriz!;
  const c = m.celulas.find(x => x.componente === componente && x.layer === layer);
  if (!c || base.matriz?.celulas.some(x => x.id === c.id)) return d;
  return { ...d, matriz: { ...m, celulas: m.celulas.filter(x => x.id !== c.id) } };
}

/**
 * O responsável das células do cartão que ainda não têm dono: a layer ligada e também a decisão "não se aplica" — a prontidão do
 * disparo exige dono nas duas ("Célula sem responsável, inclusive na não aplicação"), como o devcli NaoSeAplica pede o --responsavel.
 */
export function definirResponsavel(d: DocumentoMatrix, componente: string, responsavel: ResponsavelMatrix): DocumentoMatrix {
  const m = d.matriz!;
  return { ...d, matriz: { ...m, celulas: m.celulas.map(c => c.componente === componente && !c.responsaveis.length ? { ...c, responsaveis: [responsavel] } : c) } };
}

/**
 * Ligar a avaliação pela porta de baixo nas layers escolhidas: cada célula ligada ganha a obrigação (texto, critério e evidência);
 * a avaliação a definir da layer recém-ligada é preenchida, e a célula que já tem a mesma avaliação não a repete.
 */
export function adicionarAvaliacao(d: DocumentoMatrix, base: DocumentoMatrix, componente: string, avaliacao: ModeloDeAvaliacao, layers: string[], hoje = hojeIso()): DocumentoMatrix {
  if (!avaliacao.texto.trim() || !avaliacao.criterio.trim() || !avaliacao.evidenciaEsperada.trim()) throw new Error('Informe a avaliação, como validar e a evidência esperada.');
  const doc = d.contrato < 2 ? normalizar({ ...d, contrato: 2 }) : d;
  const m = doc.matriz!;
  const salvas = new Set((base.matriz?.celulas ?? []).flatMap(c => obrigacoesDa(c).map(o => o.id)));
  const celulas = m.celulas.map(c => {
    if (c.componente !== componente || !c.aplicavel || !layers.includes(c.layer)) return c;
    const v2 = comoV2(c), obrigacoes = v2.obrigacoes;
    if (obrigacoes.some(o => !o.desativacao && textoDa(o) === avaliacao.texto.trim())) return v2;
    const vaga = obrigacoes.find(o => !o.desativacao && !o.texto.trim() && !salvas.has(o.id));
    const nova = { texto: avaliacao.texto.trim(), criterio: avaliacao.criterio.trim(), evidenciaEsperada: avaliacao.evidenciaEsperada.trim() };
    return vaga ? { ...v2, obrigacoes: obrigacoes.map(o => o.id === vaga.id ? { ...o, ...nova } : o) }
      : { ...v2, obrigacoes: [...obrigacoes, { id: proximoIdDeObrigacao(v2), ...nova, origem: `acrescentada no desenho do Page em ${hoje}` }] };
  });
  return { ...doc, matriz: { ...m, celulas } };
}

/** A evidência esperada da avaliação (todas as obrigações do grupo): editar a obrigação torna obsoleto só o resultado dela. */
export function definirEvidencia(d: DocumentoMatrix, obrigacoes: string[], evidencia: string): DocumentoMatrix {
  if (!evidencia.trim()) throw new Error('Informe a evidência ou o artefato.');
  const m = d.matriz!;
  return { ...d, matriz: { ...m, celulas: m.celulas.map(c => {
    if (!obrigacoesDa(c).some(o => obrigacoes.includes(o.id))) return c;
    if (!c.obrigacoes) return { ...c, evidenciaEsperada: evidencia.trim() };
    return { ...c, obrigacoes: c.obrigacoes.map(o => obrigacoes.includes(o.id) ? { ...o, evidenciaEsperada: evidencia.trim() } : o) };
  }) } };
}

/** Tirar a avaliação ainda não salva das layers; a já salva só sai desativada, com motivo, na Grade. */
export function removerAvaliacaoNova(d: DocumentoMatrix, base: DocumentoMatrix, obrigacoes: string[]): DocumentoMatrix {
  const salvas = new Set((base.matriz?.celulas ?? []).flatMap(c => obrigacoesDa(c).map(o => o.id)));
  const m = d.matriz!;
  return { ...d, matriz: { ...m, celulas: m.celulas.map(c => {
    if (!c.obrigacoes?.some(o => obrigacoes.includes(o.id) && !salvas.has(o.id))) return c;
    const restantes = c.obrigacoes.filter(o => !obrigacoes.includes(o.id) || salvas.has(o.id));
    // A ".1" fica sempre: sem outra, volta a ser a avaliação a definir.
    return { ...c, obrigacoes: restantes.length ? restantes : [{ id: `${c.id}.1`, texto: '', origem: c.origem, criterio: '', evidenciaEsperada: '' }] };
  }) } };
}

/**
 * O que falta para salvar a matriz desenhada, com o nome do impacto e da layer: a avaliação a definir, o responsável da layer
 * ligada, o da decisão "não se aplica" tomada ou mudada nesta edição e as demais regras da célula (validarCelula). Vazio quando tudo
 * pode ir à revisão. A não aplicação já salva sem dono (a API a aceita) não trava a edição de outro impacto: a prontidão a cobra, e o
 * diálogo do impacto ou a Grade a corrigem. Sem a base, toda não aplicação sem dono é cobrada.
 */
export function pendenciasDoDesenho(d: DocumentoMatrix, base?: DocumentoMatrix | null): string[] {
  const m = d.matriz;
  if (!m) return [];
  const nome = (c: CelulaMatrix) => `${m.componentes.find(x => x.id === c.componente)?.nome ?? c.componente} × ${m.layers.find(x => x.id === c.layer)?.nome ?? c.layer}`;
  const decididasAgora = new Set(celulasAlteradas(base?.matriz, m));
  return m.celulas.flatMap(c => {
    if (c.aplicavel && obrigacoesAtivasDa(c).some(o => !o.texto.trim())) return [`${nome(c)}: falta a avaliação — solte uma avaliação na porta de baixo ou use + Avaliação no impacto.`];
    if (c.aplicavel && !c.responsaveis.length) return [`${nome(c)}: falta o responsável da layer ligada — defina no impacto.`];
    if (!c.aplicavel && !c.responsaveis.length && decididasAgora.has(c.id)) return [`${nome(c)}: falta o responsável da decisão “não se aplica” — defina no impacto.`];
    const falha = validarCelula(c);
    return falha ? [`${nome(c)}: ${falha}`] : [];
  });
}

/** Os impactos (componentes da matriz) que a edição tocou: o eixo, as células dele, ou o componente entrou ou saiu da matriz. */
export function impactosAlterados(antes: DocumentoMatrix | null | undefined, depois: DocumentoMatrix | null | undefined): string[] {
  const a = antes?.matriz, b = depois?.matriz;
  const celulas = celulasAlteradas(a, b);
  const todas = [...(a?.celulas ?? []), ...(b?.celulas ?? [])];
  return [...new Set([...(a?.componentes ?? []), ...(b?.componentes ?? [])].map(c => c.id))].filter(id =>
    !igualEstavel(a?.componentes.find(c => c.id === id) ?? null, b?.componentes.find(c => c.id === id) ?? null)
      || todas.some(c => c.componente === id && celulas.includes(c.id)));
}

/** Os componentes cujo cadastro ou rótulo mudou sem mudar a definição: aparecem na revisão como mudança que não derruba avaliação. */
export function impactosComCadastroAlterado(antes: DocumentoMatrix | null | undefined, depois: DocumentoMatrix | null | undefined): string[] {
  const a = antes?.matriz?.componentes ?? [], b = depois?.matriz?.componentes ?? [];
  const so = (e?: EixoMatrix) => e ? Object.fromEntries(camposDoCadastro.map(c => [c, e[c] ?? null])) : null;
  return b.filter(e => { const x = a.find(y => y.id === e.id); return !!x && JSON.stringify(so(x)) !== JSON.stringify(so(e)); }).map(e => e.nome);
}
