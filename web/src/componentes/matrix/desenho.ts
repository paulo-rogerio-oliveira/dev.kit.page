import type {
  AutorDoEixoMatrix, CelulaMatrix, DocumentoMatrix, EixoMatrix, MapaMatrix, ObrigacaoDaCelulaMatrix, ReferenciaVisualMatrix, RelacaoMatrix,
  ResponsavelMatrix, RevisaoDoDesenhoMatrix, RevisaoMatrix,
} from '../../api/matrix';
import {
  camposDoCadastro, celulasAlteradas, comoV2, estadoDaObrigacao, identificador, igualEstavel, normalizar, obrigacoesAtivasDa, obrigacoesDa, piorEstado,
  proximoIdDeObrigacao, temCadastro, textoDa, ultimo, ultimoResultadoDaObrigacao, validarCelula, type EstadoMatrix,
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
/** A altura que o cartão ocupa antes de medido (os chips em linhas de três). */
export function alturaEstimada(c: CartaoDoDesenho): number {
  const linhas = (n: number) => Math.ceil(n / 3);
  const topo = linhas(layersLigadas(c).length + layersSemDecisao(c).length);
  const baixo = linhas(c.avaliacoes.length) + linhas(evidenciasDoCartao(c).length);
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

// ---------- Navegação com o mouse (repo-e-matriz · item 5, as contas do desktop: RolagemDoDesenho) ----------

/** O passo do zoom: o mesmo dos botões, da roda e do desktop. */
export const PASSO_DO_ZOOM = 0.1;
/** A dica ao lado dos controles do desenho, como na proposta matriz-desenho v3 (DesenhoDaMatrixViewModel.DicaDeNavegacao). */
export const DICA_DE_NAVEGACAO = 'Arraste o fundo para mover · roda: zoom no ponteiro';
/**
 * O zoom ancorado: o ponto do desenho sob o ponteiro (na parte visível da área) fica sob ele depois do zoom.
 * Devolve o zoom novo (entre 50% e 150%) e a rolagem que o mantém; no limite, o zoom não muda e a rolagem também não.
 */
export function zoomNoPonteiro(zoom: number, novo: number, ponteiro: Posicao, rolagem: Posicao): { zoom: number; rolagem: Posicao } {
  const z = limitarZoom(novo);
  if (z === zoom) return { zoom, rolagem };
  const noDesenho = { x: (rolagem.x + ponteiro.x) / zoom, y: (rolagem.y + ponteiro.y) / zoom };
  const n = (v: number) => Math.max(0, Math.round(v));
  return { zoom: z, rolagem: { x: n(noDesenho.x * z - ponteiro.x), y: n(noDesenho.y * z - ponteiro.y) } };
}
/** Quanto da roda (em pixels) faz um passo do zoom: um "clique" do mouse (100 px) é um passo; o trackpad, com eventos pequenos, acumula. */
export const LIMIAR_DA_RODA = 50;
/**
 * A roda acumulada: soma o movimento vertical (linhas e páginas convertidas em pixels) até o limiar e então dá um passo — para cima
 * amplia (+1), para baixo reduz (−1) —, zerando a soma; trocar de sentido recomeça a soma. Sem movimento vertical, nada.
 */
export function acumularRoda(acumulado: number, deltaY: number, modo = 0): { passo: number; acumulado: number } {
  const px = deltaY * (modo === 1 ? 40 : modo === 2 ? 800 : 1);
  const total = acumulado && Math.sign(px) !== Math.sign(acumulado) ? px : acumulado + px;
  if (Math.abs(total) < LIMIAR_DA_RODA) return { passo: 0, acumulado: total };
  return { passo: total < 0 ? 1 : -1, acumulado: 0 };
}
/** O zoom seguinte na grade de 10% (o − e o + e a roda): de 103% (depois do Ajustar), + vai a 110% e − a 100%; sempre entre 50% e 150%. */
export function proximoZoom(zoom: number, direcao: number): number {
  const grade = direcao > 0 ? Math.floor(zoom * 10 + 1e-6) / 10 + PASSO_DO_ZOOM : Math.ceil(zoom * 10 - 1e-6) / 10 - PASSO_DO_ZOOM;
  return limitarZoom(grade);
}
/** Arrastar o fundo: a área acompanha o ponteiro (a rolagem anda ao contrário dele), nunca negativa. */
export function rolagemDoArraste(rolagemNoInicio: Posicao, ponteiroNoInicio: Posicao, ponteiro: Posicao): Posicao {
  return { x: Math.max(0, rolagemNoInicio.x - (ponteiro.x - ponteiroNoInicio.x)), y: Math.max(0, rolagemNoInicio.y - (ponteiro.y - ponteiroNoInicio.y)) };
}

// ---------- O vínculo visual: a porta de impacto (repo-e-matriz · item 5, a regra do desktop: GestosDoDesenhoMatrix.TracarSeta) ----------

/** O desenho já tem a seta de um impacto ao outro (a relação do mapa fixado pela matriz). */
export const jaImpacta = (desenho: Pick<DesenhoLido, 'setas'>, origem: string, destino: string) => desenho.setas.some(s => s.origem === origem && s.destino === destino);
/**
 * A relação que o gesto grava pelo mesmo criarRelacao do diálogo, com os mesmos padrões do desktop (TracarSeta): as layers ligadas da
 * origem que o mapa tem, o gatilho pelo rótulo da origem, a orientação pelo rótulo do destino e a verificação "Conferir destino quando
 * origem muda."; sem motivo, o motivo é a própria frase da seta ("Origem impacta Destino."). Recusa o mesmo cartão e a origem sem layer.
 */
export function relacaoDoGesto(desenho: Pick<DesenhoLido, 'cartoes'>, mapa: MapaMatrix, origem: string, destino: string, motivo: string): Omit<RelacaoMatrix, 'id'> {
  const o = desenho.cartoes.find(c => c.componente === origem), d = desenho.cartoes.find(c => c.componente === destino);
  if (!o || !d) throw new Error('Ligue dois impactos do desenho.');
  if (origem === destino) throw new Error('A relação liga dois componentes diferentes.');
  const layers = layersLigadas(o).map(l => l.layer).filter(l => mapa.layers.some(x => x.id === l));
  if (!layers.length) throw new Error(`Ligue uma layer em ${o.nome} antes de relacioná-lo: a relação vale nas layers ligadas da origem.`);
  const porque = motivo.trim() || `${o.nome} impacta ${d.nome}.`;
  return { origem, destino, layers, gatilho: o.rotulo.trim() || `alteração em ${o.nome}`, motivo: porque,
    propagacao: d.rotulo.trim() || porque, verificacao: `Conferir ${d.nome} quando ${o.nome} muda.` };
}
/**
 * A seta TRACEJADA do vínculo em curso: sai da porta de impacto (o meio da lateral direita da origem) e acompanha o ponteiro; sobre um
 * cartão, chega no meio da lateral esquerda dele, como as setas do desenho, com o rótulo "impacta" no meio da curva.
 */
export function caminhoDaLigacao(origem: Posicao & { altura: number }, ponteiro: Posicao, alvo?: Posicao & { altura: number }): CaminhoDaSeta {
  const inicio = { x: origem.x + LARGURA_DO_CARTAO, y: origem.y + origem.altura / 2 };
  const fim = alvo ? { x: alvo.x, y: alvo.y + alvo.altura / 2 } : ponteiro;
  const dx = Math.max(60, Math.abs(fim.x - inicio.x) / 2);
  const c1 = { x: inicio.x + dx, y: inicio.y }, c2 = { x: fim.x - dx, y: fim.y };
  const rotulo = { x: (inicio.x + 3 * c1.x + 3 * c2.x + fim.x) / 8, y: (inicio.y + 3 * c1.y + 3 * c2.y + fim.y) / 8 };
  const n = (v: number) => Math.round(v * 10) / 10;
  return { d: `M ${n(inicio.x)} ${n(inicio.y)} C ${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(fim.x)} ${n(fim.y)}`, rotulo, inicio, fim };
}
/** O tamanho da confirmação Ligar (a altura é a de uma linha de motivo), para abri-la ao lado do alvo sem sair da área. */
export const LARGURA_DA_CONFIRMACAO = 300;
export const ALTURA_DA_CONFIRMACAO = 200;
type CaixaDoCartao = Posicao & { altura: number };
/**
 * Onde a confirmação Ligar abre, em pixels da área (já com o zoom): à direita do alvo, como na proposta; sem lugar ali, à esquerda,
 * acima ou abaixo dele — a primeira que cabe na parte visível sem cobrir o alvo nem a origem (e com eles a seta tracejada). Sem
 * nenhuma livre, a primeira que não cobre o alvo, trazida à parte visível. Sem a medida da área (antes do layout), à direita.
 */
export function posicaoDaConfirmacao(alvo: CaixaDoCartao, origem: CaixaDoCartao | null, zoom: number,
  visivel: { x: number; y: number; largura: number; altura: number }): Posicao {
  const folga = 18, w = LARGURA_DA_CONFIRMACAO, h = ALTURA_DA_CONFIRMACAO;
  const caixa = (c: CaixaDoCartao) => ({ x0: c.x * zoom, y0: c.y * zoom, x1: (c.x + LARGURA_DO_CARTAO) * zoom, y1: (c.y + c.altura) * zoom });
  const a = caixa(alvo), o = origem ? caixa(origem) : null;
  const direita = { x: a.x1 + folga, y: a.y0 };
  if (visivel.largura <= 0 || visivel.altura <= 0) return direita;
  const dentro = (v: number, inicio: number, tamanho: number, fim: number) => Math.min(Math.max(v, inicio), Math.max(inicio, fim - tamanho));
  const naLargura = (x: number) => dentro(x, visivel.x, w, visivel.x + visivel.largura);
  const naAltura = (y: number) => dentro(y, visivel.y, h, visivel.y + visivel.altura);
  const candidatos: Posicao[] = [{ x: direita.x, y: naAltura(a.y0) }, { x: a.x0 - folga - w, y: naAltura(a.y0) },
    { x: naLargura(a.x0), y: a.y0 - folga - h }, { x: naLargura(a.x0), y: a.y1 + folga }];
  const cabe = (p: Posicao) => p.x >= visivel.x && p.x + w <= visivel.x + visivel.largura && p.y >= visivel.y && p.y + h <= visivel.y + visivel.altura;
  const cobre = (p: Posicao, c: ReturnType<typeof caixa> | null) => !!c && p.x < c.x1 && p.x + w > c.x0 && p.y < c.y1 && p.y + h > c.y0;
  return candidatos.find(p => cabe(p) && !cobre(p, a) && !cobre(p, o))
    ?? candidatos.map(p => ({ x: naLargura(p.x), y: naAltura(p.y) })).find(p => !cobre(p, a))
    ?? direita;
}

export interface CaminhoDaSeta { d: string; rotulo: Posicao; inicio: Posicao; fim: Posicao }
/**
 * A seta de um impacto a outro: sai da borda direita da origem e chega à esquerda do destino, em curva. Com várias setas no mesmo
 * lado do cartão, os pontos se repartem pela altura dele. O rótulo "impacta" fica no meio da curva.
 */
export function caminhoDaSeta(origem: Posicao & { altura: number }, destino: Posicao & { altura: number },
  saida = { indice: 0, total: 1 }, chegada = { indice: 0, total: 1 }): CaminhoDaSeta {
  const inicio = { x: origem.x + LARGURA_DO_CARTAO, y: origem.y + origem.altura * (saida.indice + 1) / (saida.total + 1) };
  const fim = { x: destino.x, y: destino.y + destino.altura * (chegada.indice + 1) / (chegada.total + 1) };
  const dx = Math.max(40, Math.abs(fim.x - inicio.x) / 2);
  const c1 = { x: inicio.x + dx, y: inicio.y }, c2 = { x: fim.x - dx, y: fim.y };
  const rotulo = { x: (inicio.x + 3 * c1.x + 3 * c2.x + fim.x) / 8, y: (inicio.y + 3 * c1.y + 3 * c2.y + fim.y) / 8 };
  const n = (v: number) => Math.round(v * 10) / 10;
  return { d: `M ${n(inicio.x)} ${n(inicio.y)} C ${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(fim.x)} ${n(fim.y)}`, rotulo, inicio, fim };
}

/** O documento de desenho a gravar: as posições dos cartões da revisão atual da matriz, arredondadas. */
export function documentoDoDesenho(aplicacao: string, matriz: string, componentes: string[], posicoes: Record<string, Posicao>) {
  return { aplicacao, matriz, cartoes: componentes.filter(c => posicoes[c]).map(c => ({ componente: c, x: Math.round(posicoes[c].x), y: Math.round(posicoes[c].y) })) };
}

// ---------- Operações do desenho sobre o rascunho da matriz (as do devcli: OperacoesDeComponenteMatrix) ----------

export const ORIGEM_DO_DESENHO = (hoje: string) => `desenho do projeto no Page em ${hoje}`;
export const NAO_SE_APLICA_CRITERIO = 'Não se aplica nesta demanda.';
export const NAO_SE_APLICA_EVIDENCIA = 'Motivo registrado na célula.';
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

/** Um eixo do mapa levado à matriz: o cadastro vem junto, sem rótulo (o rótulo é do impacto, não do componente). */
function copiaDoEixo(e: EixoMatrix): EixoMatrix {
  const copia = structuredClone(e);
  delete copia.rotulo;
  return copia;
}
/** Arrastar um componente da paleta: o cartão nasce sem células — as layers ficam "sem decisão" até serem ligadas. */
export function adicionarComponente(d: DocumentoMatrix, eixo: EixoMatrix): DocumentoMatrix {
  const m = d.matriz!;
  return m.componentes.some(c => c.id === eixo.id) ? d : { ...d, matriz: { ...m, componentes: [...m.componentes, copiaDoEixo(eixo)] } };
}
export function adicionarLayer(d: DocumentoMatrix, eixo: EixoMatrix): DocumentoMatrix {
  const m = d.matriz!;
  return m.layers.some(c => c.id === eixo.id) ? d : { ...d, matriz: { ...m, layers: [...m.layers, copiaDoEixo(eixo)] } };
}
/**
 * Leva à matriz um eixo do mapa — o componente arrastado ao quadro, a layer da paleta ou a do "+ Layer" do impacto —, por um caminho
 * só: a cópia sem rótulo e, quando o eixo só existe numa revisão do mapa posterior à fixada pela matriz, a matriz passa a essa revisão
 * (trocar a referência do mapa não derruba avaliação; sem isso, a prontidão recusa "Eixo da matriz ausente na revisão do mapa").
 * O eixo que a matriz já tem não muda nada.
 */
export function levarEixoDoMapa(d: DocumentoMatrix, eixo: EixoMatrix, lista: 'componentes' | 'layers', mapas: RevisaoMatrix[]): DocumentoMatrix {
  const m = d.matriz!;
  if (m[lista].some(x => x.id === eixo.id)) return d;
  const com = lista === 'componentes' ? adicionarComponente(d, eixo) : adicionarLayer(d, eixo);
  const atual = ultimo(mapas);
  const noFixado = mapaDaRevisao(mapas, m.revisaoDoMapa)?.[lista].some(x => x.id === eixo.id);
  if (!atual || noFixado || !atual.documento.mapa?.[lista].some(x => x.id === eixo.id)) return com;
  return { ...com, matriz: { ...com.matriz!, revisaoDoMapa: Math.max(m.revisaoDoMapa, atual.versao) } };
}

/** O id da célula da coordenada (IdDaCelula): o que ela já teve em alguma revisão, senão componente-layer, senão um novo. */
export function idDaCelula(historico: RevisaoMatrix[], d: DocumentoMatrix, componente: string, layer: string): string {
  const antigas = [...historico.flatMap(r => r.documento.matriz?.celulas ?? []), ...(d.matriz?.celulas ?? [])];
  const daCoordenada = antigas.find(c => c.componente === componente && c.layer === layer)?.id;
  if (daCoordenada) return daCoordenada;
  const id = `${componente}-${layer}`;
  return identificador(id) && !antigas.some(c => c.id === id) ? id : `imp-${crypto.randomUUID()}`;
}

function comCelula(d: DocumentoMatrix, celula: CelulaMatrix, contrato2: boolean): DocumentoMatrix {
  const doc = contrato2 && d.contrato < 2 ? normalizar({ ...d, contrato: 2 }) : d;
  const m = doc.matriz!;
  const c = doc.contrato >= 2 ? comoV2(celula) : celula;
  return { ...doc, matriz: { ...m, celulas: m.celulas.some(x => x.id === c.id) ? m.celulas.map(x => x.id === c.id ? c : x) : [...m.celulas, c] } };
}

/**
 * Ligar a layer pela porta de cima (Ligar): a célula fica aplicável. Sem célula, nasce com o verbo alterar, o rótulo como
 * justificativa, a origem do desenho, os responsáveis do cartão e uma avaliação a definir (a obrigação ".1" em branco), que o
 * cartão mostra até a avaliação ser solta na porta de baixo; com a célula "não se aplica", reativa-a. O id é o da coordenada.
 */
export function ligarLayer(d: DocumentoMatrix, historico: RevisaoMatrix[], componente: string, layer: string, hoje = hojeIso()): DocumentoMatrix {
  const m = d.matriz!;
  const nome = m.componentes.find(c => c.id === componente)?.nome ?? componente;
  const rotulo = m.componentes.find(c => c.id === componente)?.rotulo?.trim();
  const existente = m.celulas.find(c => c.componente === componente && c.layer === layer);
  const responsaveis = [...new Map(m.celulas.filter(c => c.componente === componente).flatMap(c => c.responsaveis).map(r => [r.id, r])).values()];
  if (existente) {
    if (existente.aplicavel) return d;
    return comCelula(d, { ...existente, aplicavel: true, justificativa: rotulo || existente.justificativa,
      responsaveis: existente.responsaveis.length ? existente.responsaveis : responsaveis }, false);
  }
  const id = idDaCelula(historico, d, componente, layer);
  const origem = ORIGEM_DO_DESENHO(hoje);
  return comCelula(d, { id, componente, layer, obrigacao: 'alterar', aplicavel: true, justificativa: rotulo || `Impacto em ${nome}`, origem, responsaveis,
    obrigacoes: [{ id: `${id}.1`, texto: '', origem, criterio: '', evidenciaEsperada: '' }] }, true);
}

/** Marcar a layer "não se aplica" com o motivo (NaoSeAplica): a célula fica aplicavel=false; sem célula, nasce como decisão. */
export function naoSeAplica(d: DocumentoMatrix, historico: RevisaoMatrix[], componente: string, layer: string, motivo: string, hoje = hojeIso()): DocumentoMatrix {
  if (!motivo.trim()) throw new Error('Marcar a layer como não se aplica exige o motivo.');
  const m = d.matriz!;
  const existente = m.celulas.find(c => c.componente === componente && c.layer === layer);
  if (existente) return comCelula(d, { ...existente, aplicavel: false, justificativa: motivo.trim() }, false);
  const responsaveis = [...new Map(m.celulas.filter(c => c.componente === componente).flatMap(c => c.responsaveis).map(r => [r.id, r])).values()];
  const origem = ORIGEM_DO_DESENHO(hoje), id = idDaCelula(historico, d, componente, layer);
  const celula: CelulaMatrix = { id, componente, layer, obrigacao: 'verificar', aplicavel: false, justificativa: motivo.trim(), origem, responsaveis,
    criterio: NAO_SE_APLICA_CRITERIO, evidenciaEsperada: NAO_SE_APLICA_EVIDENCIA };
  return comCelula(d, celula, false);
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

/** A relação nova do mapa (Relacionar): o impacto de um componente no outro, a seta do desenho. O id é origem-destino. */
export function relacionar(mapa: DocumentoMatrix, r: Omit<RelacaoMatrix, 'id'>): { documento: DocumentoMatrix; relacao: RelacaoMatrix } {
  const m = mapa.mapa!;
  if (r.origem === r.destino) throw new Error('A relação liga dois componentes diferentes.');
  if (!m.componentes.some(c => c.id === r.origem) || !m.componentes.some(c => c.id === r.destino)) throw new Error('Relacione componentes do mapa da aplicação.');
  if (!r.layers.length || ![r.gatilho, r.motivo, r.propagacao, r.verificacao].every(t => t.trim())) throw new Error('A relação nova exige layers, gatilho, motivo, propagação e verificação.');
  let id = `${r.origem}-${r.destino}`;
  for (let n = 2; m.relacoes.some(x => x.id === id) || !identificador(id); n++) id = identificador(`${r.origem}-${r.destino}-${n}`) ? `${r.origem}-${r.destino}-${n}` : `rel-${crypto.randomUUID()}`;
  const relacao = { ...r, id, gatilho: r.gatilho.trim(), motivo: r.motivo.trim(), propagacao: r.propagacao.trim(), verificacao: r.verificacao.trim() };
  return { documento: { ...mapa, mapa: { ...m, relacoes: [...m.relacoes, relacao] } }, relacao };
}

/** O componente ou a layer nova no mapa (SalvarEixo): o autor é o usuário logado e o papel o da lista; o id é estável. */
export function cadastrarNoMapa(mapa: DocumentoMatrix, papel: 'componente' | 'layer', novo: { id: string; nome: string; descricao?: string }, login: string, em = new Date().toISOString()): DocumentoMatrix {
  const m = mapa.mapa!;
  const id = novo.id.trim();
  if (!identificador(id)) throw new Error('Informe o identificador estável (letras, números, ponto, hífen ou sublinhado).');
  if (!novo.nome.trim()) throw new Error(papel === 'layer' ? 'Layer nova exige o nome.' : 'Componente novo exige o nome.');
  if (m.componentes.some(c => c.id === id) || m.layers.some(c => c.id === id)) throw new Error(`${id} já existe no mapa: o id é estável e não se repete.`);
  const eixo = comCadastro({ id, nome: novo.nome.trim(), orientacao: '', descricao: novo.descricao?.trim(), autor: { tipo: 'usuario', nome: login, em } }, {}, papel);
  eixo.papel = papel;
  return { ...mapa, mapa: papel === 'layer' ? { ...m, layers: [...m.layers, eixo] } : { ...m, componentes: [...m.componentes, eixo] } };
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
