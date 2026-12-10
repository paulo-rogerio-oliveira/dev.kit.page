import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../../api/cliente';
import type { DocumentoMatrix, EixoMatrix, RelacaoMatrix, RevisaoMatrix } from '../../api/matrix';
import type { ItemDoProjeto } from '../../api/projetos';
import {
  adicionarAvaliacao, adicionarComponente, adicionarLayer, ajustar, alturaEstimada, avaliacaoADefinir, avaliacoesDaPaleta, cadastrarNoMapa, caminhoDaSeta,
  chipsDeEvidencia, descricaoDoAutor, EVIDENCIAS_PADRAO, evidenciasConhecidas, LARGURA_DO_CARTAO, layersLigadas, layersSemDecisao, lerDesenho, ligarLayer, limitarZoom, linhaDoCartao, mapaDaRevisao,
  marcaDoAutor, ordemDoOrganizar, organizar, pendenciasDoDesenho, posicaoLivre, posicoesEfetivas, relacionar, rotuloDaAvaliacao, rotuloSemDecisao,
  type CartaoDoDesenho, type ModeloDeAvaliacao, type Posicao,
} from './desenho';
import { DialogoDoImpacto, type PreparoDoImpacto } from './DialogoDoImpacto';
import { acaoDoEstado, plural, resolvida, tomDaAcao, ultimo } from './modelo';
import type { EdicaoDaMatrix } from './useEdicaoMatrix';
import type { EdicaoDoDesenho } from './useDesenhoMatrix';
// A ordem importa: o desenho refina a base da Matrix.
import './Matrix.css';
import './Desenho.css';

type Modo = 'editar' | 'execucao';
type Arrastavel = 'componente' | 'layer' | 'avaliacao' | 'evidencia';
const TIPOS: Arrastavel[] = ['componente', 'layer', 'avaliacao', 'evidencia'];
const mime = (t: Arrastavel) => `application/x-devkit-${t}`;
/** O que está sendo arrastado da paleta: o tipo vai no MIME (legível no dragover) e o valor no corpo (legível no drop). */
let arrastando: { tipo: Arrastavel; valor: string } | null = null;
function lerArraste(ev: DragEvent): { tipo: Arrastavel; valor: string } | null {
  const tipos = [...(ev.dataTransfer?.types ?? [])];
  const tipo = TIPOS.find(t => tipos.includes(mime(t)));
  if (!tipo) return arrastando;
  return { tipo, valor: ev.dataTransfer.getData(mime(tipo)) || (arrastando?.tipo === tipo ? arrastando.valor : '') };
}
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function DesenhoDaMatrix({ edicao: e, desenho: d, mapas, registros, historico, editar, token, login, projeto, aplicacao, repositorios, itens, navegacao,
  novoComponente, aoSalvarMapa, abrirMapa }: {
  edicao: EdicaoDaMatrix; desenho: EdicaoDoDesenho; mapas: RevisaoMatrix[]; registros: RevisaoMatrix[]; historico: RevisaoMatrix[]; editar: boolean;
  token: string; login: string; projeto: string; aplicacao: string; repositorios: string[]; itens: ItemDoProjeto[]; navegacao: ReactNode;
  /** Contador do "+ Componente" do cabeçalho: abre o cadastro na paleta. */
  novoComponente: number; aoSalvarMapa: (r: RevisaoMatrix) => void; abrirMapa: () => void;
}) {
  const m = e.documento.matriz!;
  const podeEditar = editar && d.recurso === 'disponivel' && !e.ocupado && !d.ocupado;
  const [modoEscolhido, setModoEscolhido] = useState<Modo | null>(null);
  const modo: Modo = podeEditar ? modoEscolhido ?? 'editar' : 'execucao';
  const [paleta, setPaleta] = useState(true);
  const paletaAberta = paleta && modo === 'editar';
  const [cadastrando, setCadastrando] = useState<'componente' | 'layer' | null>(null);
  const [selecionado, setSelecionado] = useState('');
  const [zoom, setZoom] = useState(1);
  const [dialogo, setDialogo] = useState<{ componente: string; abertura: number; preparo?: PreparoDoImpacto } | null>(null);
  const [alturas, setAlturas] = useState<Record<string, number>>({});
  const [aviso, setAviso] = useState('');
  const [erros, setErros] = useState<string[]>([]);
  const [alvo, setAlvo] = useState('');
  const area = useRef<HTMLDivElement>(null);
  const cartoesRefs = useRef(new Map<string, HTMLElement>());
  const marcador = `mx-seta-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;

  const pedidoAtendido = useRef(novoComponente);
  useEffect(() => {
    if (novoComponente === pedidoAtendido.current) return;
    pedidoAtendido.current = novoComponente;
    if (podeEditar) { setModoEscolhido('editar'); setPaleta(true); setCadastrando('componente'); }
  }, [novoComponente, podeEditar]);

  const mapaAtual = ultimo(mapas);
  const mapaFixado = mapaDaRevisao(mapas, m.revisaoDoMapa);
  const lido = useMemo(() => lerDesenho({ documento: e.documento, versao: e.versao, mapa: mapaFixado, desenho: d.atual, registros, historico }),
    [e.documento, e.versao, mapaFixado, d.atual, registros, historico]);
  const posicoes = posicoesEfetivas(lido, d.rascunho, alturas);
  const alturaDe = (c: CartaoDoDesenho) => alturas[c.componente] || alturaEstimada(c);
  const cartaoDe = (id: string) => lido.cartoes.find(c => c.componente === id);

  useLayoutEffect(() => {
    const medidas: Record<string, number> = {};
    cartoesRefs.current.forEach((el, id) => { if (el.offsetHeight) medidas[id] = el.offsetHeight; });
    if (Object.entries(medidas).some(([id, h]) => alturas[id] !== h)) setAlturas(a => ({ ...a, ...medidas }));
  });

  // A paleta: os componentes e as layers do mapa atual (mais os da matriz que o mapa não tem), as avaliações e as evidências.
  const componentesDaPaleta = [...(mapaAtual?.documento.mapa?.componentes ?? []), ...m.componentes.filter(c => !mapaAtual?.documento.mapa?.componentes.some(x => x.id === c.id))];
  const layersDaPaleta = [...(mapaAtual?.documento.mapa?.layers ?? []), ...m.layers.filter(l => !mapaAtual?.documento.mapa?.layers.some(x => x.id === l.id))];
  // A paleta traz as evidências genéricas, como na proposta; o diálogo sugere também as que a matriz já usa.
  const avaliacoes = avaliacoesDaPaleta(lido), evidencias = evidenciasConhecidas(lido);
  const semDecisao = lido.cartoes.reduce((n, c) => n + layersSemDecisao(c).length, 0);
  const todasAvaliacoes = lido.cartoes.flatMap(c => c.avaliacoes.filter(a => !avaliacaoADefinir(a)));

  // O eixo novo de uma revisão do mapa posterior à fixada leva a matriz a essa revisão (trocar a referência não derruba avaliação).
  const comMapaAtual = (doc: DocumentoMatrix, eixo: EixoMatrix, lista: 'componentes' | 'layers') =>
    mapaAtual && !mapaFixado?.[lista].some(x => x.id === eixo.id) && mapaAtual.documento.mapa?.[lista].some(x => x.id === eixo.id)
      ? { ...doc, matriz: { ...doc.matriz!, revisaoDoMapa: Math.max(doc.matriz!.revisaoDoMapa, mapaAtual.versao) } } : doc;
  const mudar = (doc: DocumentoMatrix) => { e.mudar(doc); setErros([]); };
  const selecionar = (id: string) => setSelecionado(id);

  function adicionarCartao(id: string, posicao?: Posicao) {
    if (!podeEditar) return;
    if (m.componentes.some(c => c.id === id)) { selecionar(id); setAviso(`${cartaoDe(id)?.nome ?? id} já está no desenho.`); return; }
    const eixo = componentesDaPaleta.find(c => c.id === id);
    if (!eixo) return;
    mudar(comMapaAtual(adicionarComponente(e.documento, eixo), eixo, 'componentes'));
    // Sem coordenadas finitas (soltar pelo teclado ou um evento sem posição), o cartão vai para a posição livre.
    d.mover(id, posicao && Number.isFinite(posicao.x) && Number.isFinite(posicao.y) ? posicao : posicaoLivre(posicoes));
    selecionar(id);
    setAviso(`${eixo.nome} entrou no desenho. Ligue as layers na porta de cima.`);
  }
  function ligar(componente: string, layer: string) {
    if (!podeEditar) return;
    const cartao = cartaoDe(componente), eixo = layersDaPaleta.find(l => l.id === layer);
    if (!cartao || !eixo) return;
    if (cartao.layers.some(l => l.layer === layer && l.estado === 'ligada')) { setAviso(`${eixo.nome} já está ligada a ${cartao.nome}.`); return; }
    const doc = m.layers.some(l => l.id === layer) ? e.documento : comMapaAtual(adicionarLayer(e.documento, eixo), eixo, 'layers');
    mudar(ligarLayer(doc, historico, componente, layer));
    selecionar(componente);
    setAviso(`${eixo.nome} ligada a ${cartao.nome}. Solte a avaliação na porta de baixo.`);
  }
  function soltarAvaliacao(componente: string, texto: string) {
    if (!podeEditar) return;
    const cartao = cartaoDe(componente), modelo = avaliacoes.find(a => a.texto === texto);
    if (!cartao || !modelo) return;
    selecionar(componente);
    const ligadas = layersLigadas(cartao).map(l => l.layer);
    if (!ligadas.length) { setErros([`Ligue uma layer na porta de cima de ${cartao.nome} antes da avaliação.`]); return; }
    // A layer recém-ligada espera a avaliação: ela a recebe direto. Sem layer à espera, o diálogo pergunta em quais layers vale.
    const aDefinir = cartao.avaliacoes.filter(avaliacaoADefinir).flatMap(a => a.layers);
    if (aDefinir.length) {
      mudar(adicionarAvaliacao(e.documento, e.rascunho.base, componente, modelo, aDefinir));
      setAviso(`${modelo.texto} ligada a ${cartao.nome}.`);
    } else setDialogo({ componente, abertura: Date.now(), preparo: { avaliacao: modelo, layers: ligadas } });
  }
  function soltar(componente: string, item: { tipo: Arrastavel; valor: string }) {
    if (item.tipo === 'layer') ligar(componente, item.valor);
    else if (item.tipo === 'avaliacao') soltarAvaliacao(componente, item.valor);
    else if (item.tipo === 'evidencia') { selecionar(componente); setDialogo({ componente, abertura: Date.now(), preparo: { evidencia: item.valor } }); }
  }
  /** O teclado no lugar do arraste: o item da paleta vai ao cartão selecionado. */
  function ativar(tipo: Arrastavel, valor: string) {
    if (tipo === 'componente') { adicionarCartao(valor); return; }
    if (!selecionado) { setAviso('Selecione um cartão do desenho e ative o item da paleta para ligá-lo.'); return; }
    soltar(selecionado, { tipo, valor });
  }
  async function cadastrar(papel: 'componente' | 'layer', dados: { id: string; nome: string; descricao: string }): Promise<string> {
    if (!mapaAtual) return 'O mapa da aplicação não foi carregado.';
    try {
      const documento = cadastrarNoMapa(mapaAtual.documento, papel, dados, login);
      await api.editarMatrix(token, { versaoEsperada: mapaAtual.versao, documento }, false);
      const r = await api.editarMatrix(token, { versaoEsperada: mapaAtual.versao, documento }, true);
      aoSalvarMapa(r.revisao);
      setAviso(`${papel === 'layer' ? 'Layer' : 'Componente'} ${dados.nome} criado no mapa r${r.revisao.versao}. ${papel === 'layer' ? 'Solte-a na porta de cima de um cartão.' : 'Arraste-o para o desenho.'}`);
      return '';
    } catch (falha) {
      return falha instanceof ErroDaApi && falha.status === 409 ? 'O mapa mudou em outro cliente: releia a aplicação antes de cadastrar.' : mensagemDaFalha(falha);
    }
  }
  async function criarRelacao(r: Omit<RelacaoMatrix, 'id'>): Promise<string> {
    if (!mapaAtual) return 'O mapa da aplicação não foi carregado.';
    try {
      const { documento } = relacionar(mapaAtual.documento, r);
      await api.editarMatrix(token, { versaoEsperada: mapaAtual.versao, documento }, false);
      const salvo = await api.editarMatrix(token, { versaoEsperada: mapaAtual.versao, documento }, true);
      aoSalvarMapa(salvo.revisao);
      // A seta é do mapa na revisão fixada pela matriz: a matriz passa à revisão nova (não derruba avaliação), sobre o rascunho de agora.
      e.mudar(atual => ({ ...atual, matriz: { ...atual.matriz!, revisaoDoMapa: salvo.revisao.versao } }));
      setAviso(`Relação ${cartaoDe(r.origem)?.nome ?? r.origem} → ${cartaoDe(r.destino)?.nome ?? r.destino} gravada no mapa r${salvo.revisao.versao}. A seta entra na matriz com a revisão.`);
      return '';
    } catch (falha) {
      return falha instanceof ErroDaApi && falha.status === 409 ? 'O mapa mudou em outro cliente: releia a aplicação antes de ligar.' : mensagemDaFalha(falha);
    }
  }
  async function revisarESalvar() {
    if (e.alterado) {
      const pendencias = pendenciasDoDesenho(e.documento);
      setErros(pendencias);
      if (!pendencias.length) void e.revisar();
      return;
    }
    if (d.pendente) {
      const r = await d.salvar(lido.cartoes.map(c => c.componente), posicoes);
      if (r) setAviso(`Posições salvas no desenho r${r.versao}. Nenhuma avaliação foi alterada.`);
    }
  }
  function ajustarAoQuadro() {
    const el = area.current;
    if (!el) return;
    const a = ajustar(posicoes, alturas, el.clientWidth, el.clientHeight);
    setZoom(a.zoom);
    requestAnimationFrame(() => el.scrollTo?.({ left: a.x, top: a.y }));
  }

  // As setas: os pontos de saída e de chegada se repartem pela altura do cartão, na ordem vertical dos outros cartões.
  const lados = (lista: typeof lido.setas, chave: 'origem' | 'destino', outro: 'origem' | 'destino') => {
    const grupos = new Map<string, typeof lido.setas>();
    for (const s of lista) grupos.set(s[chave], [...(grupos.get(s[chave]) ?? []), s]);
    grupos.forEach(g => g.sort((a, b) => (posicoes[a[outro]]?.y ?? 0) - (posicoes[b[outro]]?.y ?? 0)));
    return grupos;
  };
  const saidas = lados(lido.setas, 'origem', 'destino'), chegadas = lados(lido.setas, 'destino', 'origem');
  const caminhos = lido.setas.map(s => {
    const o = cartaoDe(s.origem)!, dd = cartaoDe(s.destino)!;
    const so = saidas.get(s.origem)!, sd = chegadas.get(s.destino)!;
    return { s, ...caminhoDaSeta({ ...posicoes[s.origem], altura: alturaDe(o) }, { ...posicoes[s.destino], altura: alturaDe(dd) },
      { indice: so.indexOf(s), total: so.length }, { indice: sd.indexOf(s), total: sd.length }) };
  });
  const largura = Math.max(900, ...lido.cartoes.map(c => posicoes[c.componente].x + LARGURA_DO_CARTAO + 320));
  const altura = Math.max(640, ...lido.cartoes.map(c => posicoes[c.componente].y + alturaDe(c) + 160));
  const resolvidas = todasAvaliacoes.filter(a => resolvida(a.estado)).length;
  // A revisão da matriz vai pelo caminho de sempre (o mesmo da grade); as posições, só com o recurso do desenho servido.
  const salvarHabilitado = editar && !e.ocupado && !d.ocupado && (e.alterado || (podeEditar && d.pendente));

  const cartaoVisto = (c: CartaoDoDesenho, variante: 'quadro' | 'lista') => <CartaoDoImpacto key={c.componente} cartao={c} variante={variante} posicao={posicoes[c.componente]}
    zoom={zoom} modo={modo} podeEditar={podeEditar} selecionado={selecionado === c.componente} login={login} alvo={alvo.startsWith(`${c.componente}:`) ? alvo.slice(c.componente.length + 1) : ''}
    registrar={variante === 'quadro' ? el => { if (el) cartoesRefs.current.set(c.componente, el); else cartoesRefs.current.delete(c.componente); } : undefined}
    aoSelecionar={() => selecionar(c.componente)} aoEditar={() => { selecionar(c.componente); setDialogo({ componente: c.componente, abertura: Date.now() }); }}
    aoMover={p => d.mover(c.componente, p)} aoAlvo={lado => setAlvo(lado ? `${c.componente}:${lado}` : '')} aoSoltar={item => { setAlvo(''); soltar(c.componente, item); }}
    aoPorta={lado => { selecionar(c.componente); setModoEscolhido('editar'); setPaleta(true);
      setAviso(lado === 'cima' ? `Escolha a layer na paleta para ligar a ${c.nome}.` : `Escolha a avaliação na paleta para ligar a ${c.nome}.`); }} />;

  return <section className="mx-desenho" aria-label="Desenho da matriz">
    <div className="mx-desenho-barra">
      {navegacao}
      <p className="mx-desenho-info">{aplicacao} · mapa r{m.revisaoDoMapa} · {plural(lido.cartoes.length, 'impacto', 'impactos')} · {plural(semDecisao, 'layer sem decisão', 'layers sem decisão')}
        {modo === 'execucao' && todasAvaliacoes.length > 0 && <> · {resolvidas} de {todasAvaliacoes.length} avaliações conferidas</>}</p>
      <div className="mx-segmentos mx-desenho-modos" role="group" aria-label="Modo do desenho">
        <button type="button" aria-pressed={modo === 'editar'} disabled={!podeEditar} title={podeEditar ? undefined : 'Somente leitura'} onClick={() => setModoEscolhido('editar')}>✎ Editar</button>
        <button type="button" aria-pressed={modo === 'execucao'} onClick={() => setModoEscolhido('execucao')}>▶ Execução</button></div>
      <button type="button" className="mx-desenho-paleta-botao" aria-pressed={paletaAberta} disabled={modo !== 'editar'} onClick={() => setPaleta(v => !v)}>▦ Paleta</button>
      <button type="button" className="mx-primary mx-desenho-salvar" disabled={!salvarHabilitado} onClick={() => void revisarESalvar()}
        title={e.alterado ? 'Matriz alterada nesta aba: revise antes de salvar' : d.pendente ? 'Posições alteradas nesta aba' : 'Nenhuma alteração'}>Revisar e salvar</button>
    </div>
    {d.recurso === 'indisponivel' && <p role="status" className="mx-alerta mx-desenho-aviso">Desenho só leitura: a API deste servidor não serve o recurso matrix-desenho-v1. As posições, a descrição, o autor, a referência visual e o rótulo do impacto não são gravados até a API ser atualizada; a Grade continua editável.</p>}
    {d.recurso === 'falha' && <p role="alert" className="mx-alerta mx-desenho-aviso">{d.erro} <button type="button" onClick={d.repetir}>Tentar novamente</button></p>}
    {d.recurso === 'carregando' && <p role="status" className="mx-muted">Carregando as posições do desenho…</p>}
    {d.recurso === 'sem-matriz' && <p role="status" className="mx-nota mx-desenho-aviso">A matriz ainda não tem revisão salva: Revisar e salvar grava a primeira. Depois dela, o desenho guarda as posições e o cadastro do impacto.</p>}
    {d.erro && d.recurso === 'disponivel' && <p role="alert" className="mx-alerta mx-desenho-aviso">{d.erro}</p>}
    {aviso && <p role="status" className="mx-nota mx-desenho-aviso">{aviso}</p>}
    {erros.length > 0 && <div role="alert" className="mx-alerta mx-desenho-aviso">{erros.map(x => <p key={x}>{x}</p>)}</div>}
    <div className={`mx-desenho-quadro${paletaAberta ? ' mx-com-paleta' : ''}`}>
      <div className="mx-desenho-area" ref={area}
        onDragOver={ev => { const item = lerArraste(ev); if (item?.tipo === 'componente' && podeEditar) ev.preventDefault(); }}
        onDrop={ev => {
          const item = lerArraste(ev);
          if (item?.tipo !== 'componente' || !podeEditar) return;
          ev.preventDefault(); arrastando = null;
          const r = area.current!.getBoundingClientRect();
          adicionarCartao(item.valor, { x: (ev.clientX - r.left + area.current!.scrollLeft) / zoom - LARGURA_DO_CARTAO / 2, y: (ev.clientY - r.top + area.current!.scrollTop) / zoom - 24 });
        }}>
        <div className="mx-desenho-palco" style={{ width: largura * zoom, height: altura * zoom }}>
          <div className="mx-desenho-pontos" aria-hidden="true" />
          <div className="mx-desenho-escala" style={{ width: largura, height: altura, transform: `scale(${zoom})` }}>
            <svg className="mx-desenho-setas" width={largura} height={altura} aria-hidden="true">
              <defs><marker id={marcador} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
              {caminhos.map(c => <path key={c.s.relacao} d={c.d} markerEnd={`url(#${marcador})`} data-relacao={c.s.relacao} />)}
            </svg>
            {caminhos.map(c => <span key={c.s.relacao} className="mx-seta-rotulo" aria-hidden="true" style={{ left: c.rotulo.x, top: c.rotulo.y }}>impacta</span>)}
            {lido.cartoes.map(c => cartaoVisto(c, 'quadro'))}
          </div>
        </div>
        {!lido.cartoes.length && <p className="mx-desenho-vazio">Nenhum impacto no desenho. {podeEditar ? 'Arraste um componente da paleta para criar o cartão.' : ''}</p>}
      </div>
      <ul className="mx-sr" aria-label="Setas do desenho">{lido.setas.map(s => <li key={s.relacao}>{cartaoDe(s.origem)?.nome} impacta {cartaoDe(s.destino)?.nome}</li>)}</ul>
      <div className="mx-desenho-rodape">
        <div className="mx-desenho-zoom" role="group" aria-label="Zoom do desenho">
          <button type="button" aria-label="Diminuir o zoom" disabled={zoom <= 0.5} onClick={() => setZoom(z => limitarZoom(z - 0.1))}>−</button>
          <output aria-label="Zoom">{Math.round(zoom * 100)}%</output>
          <button type="button" aria-label="Aumentar o zoom" disabled={zoom >= 1.5} onClick={() => setZoom(z => limitarZoom(z + 0.1))}>+</button>
          <button type="button" onClick={ajustarAoQuadro}>⛶ Ajustar</button>
          <button type="button" onClick={() => { d.substituir(organizar(lido.cartoes, lido.setas, alturas)); setAviso(podeEditar ? 'Cartões organizados pela direção dos impactos. Revisar e salvar grava as posições.' : 'Cartões organizados só nesta aba.'); }}>☰ Organizar</button>
        </div>
        <p className="mx-desenho-legenda" aria-label="Legenda do desenho"><span className="mx-legenda-impacto">Impacto</span><span className="mx-legenda-layer">Layer</span>
          <span className="mx-legenda-avaliacao">Avaliação</span><span className="mx-legenda-evidencia">Evidência</span><span className="mx-legenda-sem-decisao">Sem decisão</span></p>
      </div>
      {paletaAberta && <PaletaDoDesenho componentes={componentesDaPaleta} layers={layersDaPaleta} avaliacoes={avaliacoes} evidencias={EVIDENCIAS_PADRAO}
        noDesenho={m.componentes.map(c => c.id)} login={login} cadastrando={cadastrando} setCadastrando={setCadastrando} selecionado={cartaoDe(selecionado)?.nome}
        fechar={() => setPaleta(false)} ativar={ativar} cadastrar={cadastrar} />}
    </div>
    <ol className="mx-desenho-lista" aria-label="Impactos na ordem do Organizar">{ordemDoOrganizar(lido.cartoes, lido.setas).map(c => <li key={c.componente}>
      {cartaoVisto(c, 'lista')}
      {lido.setas.filter(s => s.origem === c.componente).map(s => <p key={s.relacao} className="mx-desenho-lista-seta"><span className="mx-seta-rotulo">impacta</span> → {cartaoDe(s.destino)?.nome}</p>)}
    </li>)}</ol>
    {!lido.cartoes.length && <p className="mx-desenho-lista-vazia">Nenhum impacto no desenho. <button type="button" className="mx-link" onClick={abrirMapa}>Abrir o mapa da aplicação</button></p>}
    {dialogo && <DialogoDoImpacto key={dialogo.abertura} componente={dialogo.componente} edicao={e} desenho={lido} mapaAtual={mapaAtual} historico={historico}
      editavel={podeEditar && modo === 'editar'} token={token} login={login} itens={itens} projeto={projeto} aplicacao={aplicacao} repositorios={repositorios}
      avaliacoes={avaliacoes} evidencias={evidencias} layersDoMapa={layersDaPaleta} preparo={dialogo.preparo}
      trocar={componente => { setSelecionado(componente); setDialogo(x => x && { ...x, componente }); }} fechar={() => setDialogo(null)} relacionar={criarRelacao} />}
  </section>;
}

function CartaoDoImpacto({ cartao: c, variante, posicao, zoom, modo, podeEditar, selecionado, login, alvo, registrar, aoSelecionar, aoEditar, aoMover, aoAlvo, aoSoltar, aoPorta }: {
  cartao: CartaoDoDesenho; variante: 'quadro' | 'lista'; posicao: Posicao; zoom: number; modo: Modo; podeEditar: boolean; selecionado: boolean; login: string;
  alvo: string; registrar?: (el: HTMLElement | null) => void; aoSelecionar: () => void; aoEditar: () => void; aoMover: (p: Posicao) => void;
  aoAlvo: (lado: 'cima' | 'baixo' | '') => void; aoSoltar: (item: { tipo: Arrastavel; valor: string }) => void; aoPorta: (lado: 'cima' | 'baixo') => void;
}) {
  const inicio = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const ligadas = layersLigadas(c), semDecisao = layersSemDecisao(c), evidencias = chipsDeEvidencia(c), linha = linhaDoCartao(c);
  const movel = variante === 'quadro' && modo === 'editar' && podeEditar, editavel = podeEditar && modo === 'editar';
  const lado =(item: { tipo: Arrastavel } | null) => item?.tipo === 'layer' ? 'cima' : item?.tipo === 'avaliacao' || item?.tipo === 'evidencia' ? 'baixo' : '';
  return <article ref={registrar} tabIndex={0} aria-label={`Impacto ${c.nome}`} data-componente={c.componente}
    className={`mx-cartao mx-cartao-${variante}${selecionado ? ' mx-selecionado' : ''}${movel ? ' mx-movel' : ''}`}
    style={variante === 'quadro' ? { left: posicao.x, top: posicao.y } : undefined}
    onClick={aoSelecionar} onDoubleClick={aoEditar}
    onKeyDown={ev => {
      if (ev.target !== ev.currentTarget) return;
      if (ev.key === 'Enter') { ev.preventDefault(); aoEditar(); return; }
      if (!movel || !ev.key.startsWith('Arrow')) return;
      ev.preventDefault();
      const passo = ev.shiftKey ? 40 : 8;
      aoMover({ x: posicao.x + (ev.key === 'ArrowRight' ? passo : ev.key === 'ArrowLeft' ? -passo : 0), y: posicao.y + (ev.key === 'ArrowDown' ? passo : ev.key === 'ArrowUp' ? -passo : 0) });
    }}
    onPointerDown={ev => {
      if (!movel || ev.button !== 0 || (ev.target as HTMLElement).closest('button,input,select,textarea,a')) return;
      inicio.current = { px: ev.clientX, py: ev.clientY, x: posicao.x, y: posicao.y };
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
      aoSelecionar();
    }}
    onPointerMove={ev => { const i = inicio.current; if (i) aoMover({ x: i.x + (ev.clientX - i.px) / zoom, y: i.y + (ev.clientY - i.py) / zoom }); }}
    onPointerUp={ev => { inicio.current = null; ev.currentTarget.releasePointerCapture?.(ev.pointerId); }}
    onPointerCancel={() => { inicio.current = null; }}
    onDragOver={ev => { const l = podeEditar && modo === 'editar' ? lado(lerArraste(ev)) : ''; if (l) { ev.preventDefault(); ev.stopPropagation(); if (alvo !== l) aoAlvo(l); } }}
    onDragLeave={ev => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) aoAlvo(''); }}
    onDrop={ev => { const item = lerArraste(ev); if (!item || !lado(item) || !podeEditar || modo !== 'editar') return; ev.preventDefault(); ev.stopPropagation(); arrastando = null; aoSoltar(item); }}>
    {variante === 'quadro' && <button type="button" className={`mx-porta mx-porta-layer${alvo === 'cima' ? ' mx-alvo' : ''}`} aria-label={`Porta de cima de ${c.nome}: ligar layer`}
      disabled={!podeEditar} onClick={ev => { ev.stopPropagation(); aoPorta('cima'); }} />}
    {(ligadas.length > 0 || semDecisao.length > 0) && <div className="mx-cartao-chips mx-cartao-topo">
      {ligadas.map(l => <span key={l.layer} className="mx-chip mx-chip-layer"><i aria-hidden="true" />{l.nome}</span>)}
      {semDecisao.map(l => <span key={l.layer} className="mx-chip mx-chip-sem-decisao">{rotuloSemDecisao(l)}</span>)}</div>}
    <div className="mx-cartao-corpo">
      <div className="mx-cartao-titulo"><span className="mx-cartao-icone" aria-hidden="true" /><strong>{c.nome}</strong>
        <span className="mx-cartao-autor" title={c.autor ? descricaoDoAutor(c.autor, login) : 'Componente do mapa da aplicação'}>{marcaDoAutor(c.autor, login)}</span>
        {/* O texto visível acompanha o nome acessível: Editar só quando o diálogo abre editável; no leitor e na Execução, Abrir. */}
        <button type="button" className="mx-cartao-editar" aria-label={`${editavel ? 'Editar' : 'Abrir'} impacto ${c.nome}`} onClick={ev => { ev.stopPropagation(); aoEditar(); }}>
          {editavel ? '✎' : '›'}{selecionado ? (editavel ? ' Editar' : ' Abrir') : ''}</button></div>
      {c.rotulo ? <p className="mx-cartao-rotulo">“{c.rotulo}”</p> : <p className="mx-cartao-sem-rotulo">Sem rótulo do impacto</p>}
      {linha && <p className="mx-cartao-linha">{linha}</p>}
    </div>
    <div className="mx-cartao-chips mx-cartao-baixo">
      {c.avaliacoes.map(a => {
        const acao = acaoDoEstado(a.estado), aDefinir = avaliacaoADefinir(a);
        return <span key={a.obrigacoes.join()} className={`mx-chip mx-chip-avaliacao${aDefinir ? ' mx-chip-a-definir' : ''}${modo === 'execucao' && !aDefinir ? ` mx-chip-estado mx-tom-${tomDaAcao(acao)}` : ''}`}
          title={aDefinir ? 'Solte uma avaliação na porta de baixo' : `${a.criterio} · ${acao}`} aria-label={`${rotuloDaAvaliacao(a, c.layers)}${modo === 'execucao' && !aDefinir ? ` · ${acao}` : ''}`}>
          <i aria-hidden="true" />{rotuloDaAvaliacao(a, c.layers)}</span>;
      })}
      {evidencias.map(x => <span key={x.nome} className="mx-chip mx-chip-evidencia" title={x.texto}><i aria-hidden="true" />{x.nome}</span>)}
      {!c.avaliacoes.length && <span className="mx-cartao-sem-avaliacao">Nenhuma avaliação ligada</span>}
    </div>
    {variante === 'quadro' && <button type="button" className={`mx-porta mx-porta-avaliacao${alvo === 'baixo' ? ' mx-alvo' : ''}`} aria-label={`Porta de baixo de ${c.nome}: ligar avaliação`}
      disabled={!podeEditar} onClick={ev => { ev.stopPropagation(); aoPorta('baixo'); }} />}
  </article>;
}

function PaletaDoDesenho({ componentes, layers, avaliacoes, evidencias, noDesenho, login, cadastrando, setCadastrando, selecionado, fechar, ativar, cadastrar }: {
  componentes: EixoMatrix[]; layers: EixoMatrix[]; avaliacoes: ModeloDeAvaliacao[]; evidencias: string[]; noDesenho: string[]; login: string;
  cadastrando: 'componente' | 'layer' | null; setCadastrando: (v: 'componente' | 'layer' | null) => void; selecionado?: string;
  fechar: () => void; ativar: (tipo: Arrastavel, valor: string) => void; cadastrar: (papel: 'componente' | 'layer', dados: { id: string; nome: string; descricao: string }) => Promise<string>;
}) {
  const [busca, setBusca] = useState('');
  const confere = (s: string) => !busca.trim() || semAcento(s).includes(semAcento(busca.trim()));
  const arrastavel = (tipo: Arrastavel, valor: string) => ({
    draggable: true,
    onDragStart: (ev: DragEvent) => { arrastando = { tipo, valor }; ev.dataTransfer.setData(mime(tipo), valor); ev.dataTransfer.setData('text/plain', valor); ev.dataTransfer.effectAllowed = 'copy'; },
    onDragEnd: () => { arrastando = null; },
  });
  const destino = selecionado ? ` ao impacto ${selecionado}` : '';
  return <aside className="mx-paleta" aria-label="Paleta">
    <header className="mx-paleta-topo"><h4>Paleta</h4><button type="button" className="mx-paleta-fechar" aria-label="Fechar paleta" onClick={fechar}>×</button></header>
    {/* Duas linhas, como na proposta: o texto de ajuda inteiro cabe na largura da paleta; Enter não quebra a busca. */}
    <textarea className="mx-paleta-busca" rows={2} aria-label="Buscar na paleta" placeholder="⌕ Buscar componente, layer ou avaliação" value={busca}
      onChange={v => setBusca(v.target.value.replace(/\n/g, ' '))} onKeyDown={ev => { if (ev.key === 'Enter') ev.preventDefault(); }} />
    <section><div className="mx-paleta-secao"><h5>Componentes</h5><button type="button" className="mx-link" onClick={() => setCadastrando(cadastrando === 'componente' ? null : 'componente')}>+ Novo</button></div>
      {cadastrando === 'componente' && <CadastroNaPaleta papel="componente" cancelar={() => setCadastrando(null)} cadastrar={cadastrar} />}
      <ul className="mx-paleta-componentes">{componentes.filter(c => confere(c.nome)).map(c => <li key={c.id}>
        <button type="button" {...arrastavel('componente', c.id)} aria-label={noDesenho.includes(c.id) ? `${c.nome} · no desenho` : `Adicionar ${c.nome} ao desenho`}
          className={noDesenho.includes(c.id) ? 'mx-no-desenho' : ''} onClick={() => ativar('componente', c.id)}>
          <span title={c.nome}>{c.nome}</span><small title={c.autor ? descricaoDoAutor(c.autor, login) : 'Componente do mapa da aplicação'}>{marcaDoAutor(c.autor, login)}</small></button></li>)}</ul></section>
    <section><div className="mx-paleta-secao"><h5>Layers</h5><button type="button" className="mx-link" onClick={() => setCadastrando(cadastrando === 'layer' ? null : 'layer')}>+ Nova</button></div>
      {cadastrando === 'layer' && <CadastroNaPaleta papel="layer" cancelar={() => setCadastrando(null)} cadastrar={cadastrar} />}
      <div className="mx-paleta-chips">{layers.filter(l => confere(l.nome)).map(l => <button type="button" key={l.id} {...arrastavel('layer', l.id)} className="mx-chip mx-chip-layer"
        aria-label={`Ligar a layer ${l.nome}${destino}`} onClick={() => ativar('layer', l.id)}><i aria-hidden="true" />{l.nome}</button>)}</div></section>
    <section><div className="mx-paleta-secao"><h5>Avaliações</h5></div>
      <div className="mx-paleta-chips">{avaliacoes.filter(a => confere(a.texto)).map(a => <button type="button" key={a.texto} {...arrastavel('avaliacao', a.texto)} className="mx-chip mx-chip-avaliacao"
        title={a.criterio} aria-label={`Ligar a avaliação ${a.texto}${destino}`} onClick={() => ativar('avaliacao', a.texto)}><i aria-hidden="true" />{a.texto}</button>)}</div></section>
    <section><div className="mx-paleta-secao"><h5>Evidências e artefatos</h5></div>
      <div className="mx-paleta-chips">{evidencias.filter(confere).map(x => <button type="button" key={x} {...arrastavel('evidencia', x)} className="mx-chip mx-chip-evidencia"
        aria-label={`Definir a evidência ${x}${destino}`} onClick={() => ativar('evidencia', x)}><i aria-hidden="true" />{x}</button>)}</div></section>
    <p className="mx-paleta-ajuda">Arraste um componente para criar o cartão. A layer vai na porta de cima e a avaliação na de baixo: ligadas, viram chips. A seta liga só um impacto a outro. Duplo clique ou ✎ Editar abre o impacto.</p>
  </aside>;
}

function CadastroNaPaleta({ papel, cancelar, cadastrar }: {
  papel: 'componente' | 'layer'; cancelar: () => void; cadastrar: (papel: 'componente' | 'layer', dados: { id: string; nome: string; descricao: string }) => Promise<string>;
}) {
  const [dados, setDados] = useState({ id: '', nome: '', descricao: '' });
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  return <form className="mx-paleta-cadastro" aria-label={papel === 'layer' ? 'Nova layer no mapa' : 'Novo componente no mapa'} onSubmit={async ev => {
    ev.preventDefault(); setOcupado(true);
    const falha = await cadastrar(papel, dados);
    setOcupado(false);
    if (falha) setErro(falha); else cancelar();
  }}>
    <label>Identificador estável<input value={dados.id} onChange={v => setDados({ ...dados, id: v.target.value })} /></label>
    <label>Nome<input value={dados.nome} onChange={v => setDados({ ...dados, nome: v.target.value })} /></label>
    <label>Descrição<textarea value={dados.descricao} onChange={v => setDados({ ...dados, descricao: v.target.value })} /></label>
    <p className="mx-muted">Entra no mapa da aplicação com você como autor; o id não se renomeia.</p>
    {erro && <p role="alert" className="mx-alerta">{erro}</p>}
    <div className="mx-actions"><button type="button" onClick={cancelar}>Cancelar</button>
      <button type="submit" className="mx-outline-primary" disabled={ocupado || !dados.id.trim() || !dados.nome.trim()}>{papel === 'layer' ? 'Criar layer' : 'Criar componente'}</button></div>
  </form>;
}
