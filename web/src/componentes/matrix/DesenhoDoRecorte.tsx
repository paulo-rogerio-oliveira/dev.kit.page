import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DocumentoMatrix, MapaMatrix, RevisaoMatrix } from '../../api/matrix';
import {
  ajustar, alturaEstimada, caminhoDaSeta, chipsDeEvidencia, espalharRotulos, evidenciasDoCartao, LARGURA_DO_CARTAO, lerDesenho, lerDesenhoDoRecorte, limitarZoom,
  MARGEM_DO_DESENHO, ordemDoOrganizar, posicoesEfetivas, rotuloDaAvaliacao, rotuloSemDecisao, type CartaoDoRecorte,
} from './desenho';
import type { EdicaoDoDesenho } from './useDesenhoMatrix';
// A ordem importa: o desenho refina a base da Matrix.
import './Matrix.css';
import './Desenho.css';

/**
 * (projeto visual · item 9, proposta projetos-abas-impactos v17) O DESENHO DO RECORTE na aba Impactos da task do Board, só leitura: os
 * cartões dos componentes com célula desta task (a barra azul; os chips das layers da task com o fio azul) e os vizinhos a que uma seta os
 * liga (esmaecidos, "vizinho do recorte · item N"), com as posições salvas no desenho da matriz — sem elas, o Organizar. Sem paleta, sem
 * portas, sem edição: o desenho se edita em Impactos do projeto.
 */
export function DesenhoDoRecorte({ desenho: d, documento, versao, mapa, registros, historico, celulas, mostrarVizinhos, alternarVizinhos }: {
  desenho: EdicaoDoDesenho; documento: DocumentoMatrix; versao: number; mapa: MapaMatrix | null | undefined; registros: RevisaoMatrix[]; historico: RevisaoMatrix[];
  /** As células da task (o recorte vinculado) e o Ocultar/Mostrar esmaecidas da grade, que aqui esconde ou mostra os vizinhos. */
  celulas: string[]; mostrarVizinhos: boolean; alternarVizinhos: () => void;
}) {
  const marcador = `mx-recorte-seta-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  const [alturas, setAlturas] = useState<Record<string, number>>({});
  const [zoom, setZoom] = useState(1);
  const cartoesRefs = useRef(new Map<string, HTMLElement>());
  const area = useRef<HTMLDivElement>(null);
  const rodape = useRef<HTMLDivElement>(null);
  const ajustouNaLeitura = useRef(false);
  const lido = useMemo(() => lerDesenho({ documento, versao, mapa, desenho: d.atual, registros, historico }), [documento, versao, mapa, d.atual, registros, historico]);
  const recorte = useMemo(() => lerDesenhoDoRecorte(lido, celulas), [lido, celulas]);
  const cartoes = (recorte?.cartoes ?? []).filter(c => c.sua || mostrarVizinhos);
  const setas = (recorte?.setas ?? []).filter(s => cartoes.some(c => c.componente === s.origem) && cartoes.some(c => c.componente === s.destino));
  useLayoutEffect(() => {
    const medidas: Record<string, number> = {};
    cartoesRefs.current.forEach((el, id) => { if (el.offsetHeight) medidas[id] = el.offsetHeight; });
    if (Object.entries(medidas).some(([id, h]) => alturas[id] !== h)) setAlturas(a => ({ ...a, ...medidas }));
    // O Ajustar da primeira leitura, com todos os cartões medidos e antes de pintar: o recorte inteiro cabe na aba ao abrir (depois, o zoom é do dev).
    if (!ajustouNaLeitura.current && cartoes.length && cartoes.every(c => alturas[c.componente])) ajustarAoQuadro(true);
  });
  // Só os cartões do recorte entram no Organizar: as colunas e a altura são as deste desenho, não as da matriz inteira.
  const posicoes = posicoesEfetivas({ ...lido, cartoes, setas }, {}, alturas);
  const alturaDe = (c: CartaoDoRecorte) => alturas[c.componente] || alturaEstimada(c);
  const cartaoDe = (id: string) => cartoes.find(c => c.componente === id);
  /** O zoom que cabe o recorte no quadro; na primeira leitura (`soCabendo`) só diminui, sem passar de 100%. */
  function ajustarAoQuadro(soCabendo = false) {
    const el = area.current;
    if (!el || !el.clientWidth || !el.clientHeight) return;
    ajustouNaLeitura.current = true;
    // O rodapé (zoom e legenda) cobre o fim da área: o desenho para acima dele, com a margem do desenho.
    const coberto = rodape.current ? el.getBoundingClientRect().bottom - rodape.current.getBoundingClientRect().top : 0;
    const a = ajustar(posicoes, alturas, el.clientWidth, Math.max(0, el.clientHeight - coberto - MARGEM_DO_DESENHO));
    const aumenta = soCabendo && a.zoom > 1;
    setZoom(aumenta ? 1 : a.zoom);
    requestAnimationFrame(() => el.scrollTo?.(aumenta ? { left: 0, top: 0 } : { left: a.x, top: a.y }));
  }
  // As setas: os pontos de saída e de chegada se repartem pela altura do cartão, na ordem vertical dos outros cartões.
  const lados = (lista: typeof setas, chave: 'origem' | 'destino', outro: 'origem' | 'destino') => {
    const grupos = new Map<string, typeof setas>();
    for (const s of lista) grupos.set(s[chave], [...(grupos.get(s[chave]) ?? []), s]);
    grupos.forEach(g => g.sort((a, b) => (posicoes[a[outro]]?.y ?? 0) - (posicoes[b[outro]]?.y ?? 0)));
    return grupos;
  };
  const saidas = lados(setas, 'origem', 'destino'), chegadas = lados(setas, 'destino', 'origem');
  const caminhos = setas.map(s => {
    const o = cartaoDe(s.origem)!, dd = cartaoDe(s.destino)!;
    const so = saidas.get(s.origem)!, sd = chegadas.get(s.destino)!;
    return { s, ...caminhoDaSeta({ ...posicoes[s.origem], altura: alturaDe(o) }, { ...posicoes[s.destino], altura: alturaDe(dd) },
      { indice: so.indexOf(s), total: so.length }, { indice: sd.indexOf(s), total: sd.length }) };
  });
  // Os rótulos "impacta" no meio de cada curva, sem um cobrir o outro nem cair sobre um cartão.
  const rotulos = espalharRotulos(caminhos, cartoes.map(c => ({ ...posicoes[c.componente], altura: alturaDe(c) })));
  const largura = Math.max(900, ...cartoes.map(c => posicoes[c.componente].x + LARGURA_DO_CARTAO + 320));
  const altura = Math.max(560, ...cartoes.map(c => posicoes[c.componente].y + alturaDe(c) + 160));
  // De quem é o recorte: o item das células da task, para o cabeçalho ("Recorte do item 2") e a nota das células suas.
  const itens = [...new Set(celulas.flatMap(id => documento.matriz?.celulas.find(c => c.id === id)?.responsaveis.flatMap(r => r.item ? [r.item] : []) ?? []))];
  const notaDasSuas = itens.length === 1 ? `suas células · item ${itens[0]}` : 'célula desta task';
  // O cartão do recorte: o mesmo no quadro e na lista do celular (aí sem posição, como a lista do editor).
  const artigo = (c: CartaoDoRecorte, naLista = false) => {
    // A não aplicável não vira chip, como no desenho da matriz; as layers da task levam o fio azul.
    const chips = c.layers.filter(l => l.estado !== 'nao-se-aplica');
    // Só o cartão do quadro é medido: o da lista (oculto no desktop) não tem altura e não pode tomar a medida dele.
    return <article key={c.componente} ref={naLista ? undefined : el => { if (el) cartoesRefs.current.set(c.componente, el); else cartoesRefs.current.delete(c.componente); }}
      className={`mx-cartao ${naLista ? '' : 'mx-cartao-quadro '}${c.sua ? 'mx-cartao-sua' : 'mx-cartao-vizinho'}`} style={naLista ? undefined : { left: posicoes[c.componente].x, top: posicoes[c.componente].y }}
      aria-label={`Impacto ${c.nome}${c.sua ? ' · célula desta task' : ' · vizinho do recorte'}`} data-componente={c.componente}>
      {chips.length > 0 && <div className="mx-cartao-chips mx-cartao-topo">{chips.map(l =>
        <span key={l.layer} className={`mx-chip ${l.estado === 'sem-decisao' ? 'mx-chip-sem-decisao' : c.sua && c.layersSua.has(l.layer) ? 'mx-chip-layer mx-chip-layer-sua' : 'mx-chip-layer'}`}>
          <i aria-hidden="true" />{l.estado === 'sem-decisao' ? rotuloSemDecisao(l) : l.nome}</span>)}</div>}
      <div className="mx-cartao-corpo">
        <div className="mx-cartao-titulo"><span className="mx-cartao-icone" aria-hidden="true" /><strong>{c.nome}</strong></div>
        {c.rotulo ? <p className="mx-cartao-rotulo">“{c.rotulo}”</p> : <p className="mx-cartao-sem-rotulo">Sem rótulo do impacto</p>}
        <p className="mx-recorte-nota">{c.sua ? notaDasSuas : `vizinho do recorte${c.item ? ` · item ${c.item}` : ''}`}</p>
      </div>
      {c.sua && <div className="mx-cartao-chips mx-cartao-baixo">
        {c.avaliacoes.map(a => <span key={a.obrigacoes.join()} className="mx-chip mx-chip-avaliacao" title={a.criterio}><i aria-hidden="true" />{rotuloDaAvaliacao(a, c.layers)}</span>)}
        {chipsDeEvidencia(c).map(x => <span key={x.nome} className="mx-chip mx-chip-evidencia" title={x.texto}><i aria-hidden="true" />{x.nome}</span>)}
        {!c.avaliacoes.length && !evidenciasDoCartao(c).length && <span className="mx-cartao-sem-avaliacao">Nenhuma avaliação ligada</span>}
      </div>}
    </article>;
  };

  if (d.recurso === 'indisponivel') return <p role="status" className="mx-alerta">Desenho do recorte indisponível: a API deste servidor não serve o recurso matrix-desenho-v1. A Grade continua com as células da task.</p>;
  if (d.recurso === 'falha') return <p role="alert" className="mx-alerta">{d.erro} <button type="button" onClick={d.repetir}>Tentar novamente</button></p>;
  if (d.recurso === 'carregando') return <p role="status" className="mx-muted">Carregando as posições do desenho…</p>;
  return <section className="mx-recorte" aria-label="Desenho do recorte">
    <p className="mx-recorte-cabecalho"><span>{itens.length === 1 ? `Recorte do item ${itens[0]}` : 'Recorte da task'} · {celulas.length} célula{celulas.length === 1 ? '' : 's'} sua{celulas.length === 1 ? '' : 's'} · desenho só leitura</span>
      <span className="mx-recorte-selo">Só leitura — sem paleta nem edição · o desenho se edita em Impactos do projeto</span></p>
    <div className="mx-desenho-quadro">
      <div className="mx-desenho-area" ref={area}>
        <div className="mx-desenho-palco" style={{ width: largura * zoom, height: altura * zoom }}>
          <div className="mx-desenho-pontos" aria-hidden="true" />
          <div className="mx-desenho-escala" style={{ width: largura, height: altura, transform: `scale(${zoom})` }}>
            <svg className="mx-desenho-setas" width={largura} height={altura} aria-hidden="true">
              <defs><marker id={marcador} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
              {caminhos.map(c => <path key={c.s.relacao} d={c.d} markerEnd={`url(#${marcador})`} data-relacao={c.s.relacao} />)}
            </svg>
            {caminhos.map((c, i) => <span key={c.s.relacao} className="mx-seta-rotulo" aria-hidden="true" style={{ left: rotulos[i].x, top: rotulos[i].y }}>impacta</span>)}
            {cartoes.map(c => artigo(c))}
          </div>
        </div>
        {!cartoes.length && <p className="mx-desenho-vazio">Nenhuma célula atribuída a esta task: sem cartões no desenho do recorte.</p>}
      </div>
      <ul className="mx-sr" aria-label="Setas do recorte">{setas.map(s => <li key={s.relacao}>{cartaoDe(s.origem)?.nome} impacta {cartaoDe(s.destino)?.nome}</li>)}</ul>
      <div className="mx-desenho-rodape" ref={rodape}>
        <div className="mx-desenho-zoom" role="group" aria-label="Zoom do desenho">
          <button type="button" aria-label="Diminuir o zoom" disabled={zoom <= 0.5} onClick={() => setZoom(z => limitarZoom(z - 0.1))}>−</button>
          <output aria-label="Zoom">{Math.round(zoom * 100)}%</output>
          <button type="button" aria-label="Aumentar o zoom" disabled={zoom >= 1.5} onClick={() => setZoom(z => limitarZoom(z + 0.1))}>+</button>
          <button type="button" onClick={() => ajustarAoQuadro()}>⛶ Ajustar</button>
        </div>
        <p className="mx-desenho-legenda" aria-label="Legenda do recorte"><span className="mx-legenda-sua">Sua célula</span><span className="mx-legenda-impacto">Impacto</span><span className="mx-legenda-vizinho">Vizinho do recorte</span></p>
      </div>
    </div>
    {/* No celular o quadro é oculto (como no editor): a lista dos cartões na ordem do Organizar, com as setas. */}
    <ol className="mx-desenho-lista" aria-label="Cartões do recorte na ordem do Organizar">{ordemDoOrganizar(cartoes, setas).map(c => <li key={c.componente}>
      {artigo(c, true)}
      {setas.filter(s => s.origem === c.componente).map(s => <p key={s.relacao} className="mx-desenho-lista-seta"><span className="mx-seta-rotulo">impacta</span> → {cartaoDe(s.destino)?.nome}</p>)}
    </li>)}</ol>
    {recorte && <div className="mx-destaque" role="status"><p>Suas células: {celulas.length}, com a barra azul. As esmaecidas são vizinhos do recorte, de outras tasks, e servem só de consulta.</p>
      <button aria-pressed={!mostrarVizinhos} onClick={alternarVizinhos}>{mostrarVizinhos ? 'Ocultar esmaecidas' : 'Mostrar esmaecidas'}</button></div>}
  </section>;
}
