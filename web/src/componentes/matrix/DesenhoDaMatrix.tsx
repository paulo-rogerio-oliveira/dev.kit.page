import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as EventoDePonteiro, type ReactNode } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../../api/cliente';
import type { DocumentoMatrix, EixoMatrix, RelacaoMatrix, RevisaoMatrix } from '../../api/matrix';
import type { ItemDoProjeto } from '../../api/projetos';
import {
  acumularRoda, adicionarAvaliacao, ajustar, alturaEstimada, avaliacaoADefinir, avaliacoesDaPaleta, cadastrarNoMapa, caminhoDaLigacao, caminhoDaSeta,
  chipsDeEvidencia, descricaoDoAutor, DICA_DE_NAVEGACAO, EVIDENCIAS_PADRAO, evidenciasConhecidas, jaImpacta, LARGURA_DA_CONFIRMACAO, LARGURA_DO_CARTAO, layersLigadas, layersSemDecisao, lerDesenho,
  levarEixoDoMapa, ligarLayer, linhaDoCartao, mapaDaRevisao, marcaDoAutor, ordemDoOrganizar, organizar, pendenciasDoDesenho, proximoZoom, posicaoDaConfirmacao,
  posicaoLivre, posicoesEfetivas, relacaoDoGesto, relacionar, rolagemDoArraste, rotuloDaAvaliacao, rotuloSemDecisao, ZOOM_MAXIMO, ZOOM_MINIMO, zoomNoPonteiro,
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
/** Os controles e a legenda flutuam no pé do quadro: a confirmação Ligar não abre embaixo deles. */
const ALTURA_DO_RODAPE = 64;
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
  /** O vínculo visual em curso: a seta tracejada desde a porta de impacto da origem e, ao soltar num cartão, a confirmação Ligar. */
  const [ligacao, setLigacao] = useState<{ origem: string; ponteiro: Posicao; alvo: string; confirmando: boolean } | null>(null);
  const [navegando, setNavegando] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const cartoesRefs = useRef(new Map<string, HTMLElement>());
  const marcador = `mx-seta-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  // Zoom e rolagem são da tela (nada é gravado): o zoom vale na hora para a roda seguinte, e a rolagem que o ancora entra depois do render.
  const zoomAtual = useRef(zoom);
  zoomAtual.current = zoom;
  const rolagemPendente = useRef<Posicao | null>(null);
  const arrasteDoFundo = useRef<{ ponteiro: Posicao; rolagem: Posicao } | null>(null);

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

  const mudar = (doc: DocumentoMatrix) => { e.mudar(doc); setErros([]); };
  const selecionar = (id: string) => setSelecionado(id);

  function adicionarCartao(id: string, posicao?: Posicao) {
    if (!podeEditar) return;
    if (m.componentes.some(c => c.id === id)) { selecionar(id); setAviso(`${cartaoDe(id)?.nome ?? id} já está no desenho.`); return; }
    const eixo = componentesDaPaleta.find(c => c.id === id);
    if (!eixo) return;
    // O eixo de uma revisão do mapa posterior à fixada leva a matriz a essa revisão (o mesmo caminho do "+ Layer" do impacto).
    mudar(levarEixoDoMapa(e.documento, eixo, 'componentes', mapas));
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
    mudar(ligarLayer(levarEixoDoMapa(e.documento, eixo, 'layers', mapas), historico, componente, layer));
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
      setAviso(papel === 'layer' ? `Layer ${dados.nome} criada no mapa r${r.revisao.versao}. Solte-a na porta de cima de um cartão.`
        : `Componente ${dados.nome} criado no mapa r${r.revisao.versao}. Arraste-o para o desenho.`);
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
      const pendencias = pendenciasDoDesenho(e.documento, e.rascunho.base);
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
    rolagemPendente.current = null;
    zoomAtual.current = a.zoom;
    setZoom(a.zoom);
    requestAnimationFrame(() => el.scrollTo?.({ left: a.x, top: a.y }));
  }

  // ---------- Navegação com o mouse: a roda amplia no ponteiro e arrastar o fundo move a área (também no leitor e em Execução) ----------

  /** O zoom novo ancorado no ponto da parte visível (sem ponto, o centro dela: os botões − e +). */
  function aplicarZoom(novo: number, ponteiro?: Posicao) {
    const el = area.current, atual = zoomAtual.current;
    const rolagem = rolagemPendente.current ?? { x: el?.scrollLeft ?? 0, y: el?.scrollTop ?? 0 };
    const r = zoomNoPonteiro(atual, novo, ponteiro ?? { x: (el?.clientWidth ?? 0) / 2, y: (el?.clientHeight ?? 0) / 2 }, rolagem);
    if (r.zoom === atual) return;
    zoomAtual.current = r.zoom;
    rolagemPendente.current = r.rolagem;
    setZoom(r.zoom);
  }
  const aplicarZoomPelaRoda = useRef(aplicarZoom);
  aplicarZoomPelaRoda.current = aplicarZoom;
  // A rolagem que ancora o zoom entra quando o palco já tem o tamanho novo.
  useLayoutEffect(() => {
    const el = area.current, r = rolagemPendente.current;
    if (!el || !r) return;
    rolagemPendente.current = null;
    el.scrollLeft = r.x;
    el.scrollTop = r.y;
  }, [zoom]);
  // A roda precisa de um ouvinte não passivo para impedir a rolagem da página (o onWheel do React é passivo).
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    // O movimento vertical da roda se acumula até um passo (o trackpad manda eventos pequenos); a página nunca rola por baixo do quadro.
    let acumulado = 0;
    const roda = (ev: WheelEvent) => {
      if (!ev.deltaY) return;
      ev.preventDefault();
      const a = acumularRoda(acumulado, ev.deltaY, ev.deltaMode);
      acumulado = a.acumulado;
      if (!a.passo) return;
      const r = el.getBoundingClientRect();
      aplicarZoomPelaRoda.current(proximoZoom(zoomAtual.current, a.passo), { x: ev.clientX - r.left, y: ev.clientY - r.top });
    };
    el.addEventListener('wheel', roda, { passive: false });
    return () => el.removeEventListener('wheel', roda);
  }, []);
  function iniciarArrasteDoFundo(ev: EventoDePonteiro<HTMLDivElement>) {
    const el = area.current;
    if (!el || ev.button !== 0 || ligacao || (ev.target as HTMLElement).closest('.mx-cartao,.mx-ligar,button,input,textarea,select,a,[role=dialog]')) return;
    // A barra de rolagem continua do navegador.
    const r = el.getBoundingClientRect();
    if ((el.clientWidth && ev.clientX - r.left > el.clientWidth) || (el.clientHeight && ev.clientY - r.top > el.clientHeight)) return;
    arrasteDoFundo.current = { ponteiro: { x: ev.clientX, y: ev.clientY }, rolagem: { x: el.scrollLeft, y: el.scrollTop } };
    el.setPointerCapture?.(ev.pointerId);
    setNavegando(true);
  }
  function arrastarOFundo(ev: EventoDePonteiro<HTMLDivElement>) {
    const a = arrasteDoFundo.current, el = area.current;
    if (!a || !el) return;
    const r = rolagemDoArraste(a.rolagem, a.ponteiro, { x: ev.clientX, y: ev.clientY });
    el.scrollLeft = r.x;
    el.scrollTop = r.y;
  }
  function terminarArrasteDoFundo(ev: EventoDePonteiro<HTMLDivElement>) {
    if (!arrasteDoFundo.current) return;
    arrasteDoFundo.current = null;
    area.current?.releasePointerCapture?.(ev.pointerId);
    setNavegando(false);
  }

  // ---------- O vínculo visual: da porta de impacto até o cartão alvo, com a confirmação Ligar (a regra do desktop, item 4) ----------

  /** O ponto do desenho (sem zoom) sob o ponteiro. */
  function noDesenho(x: number, y: number): Posicao {
    const el = area.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return { x: (x - r.left + el.scrollLeft) / zoomAtual.current, y: (y - r.top + el.scrollTop) / zoomAtual.current };
  }
  /** O cartão do quadro sob o ponteiro (a lista do celular não conta). */
  function cartaoSob(x: number, y: number): string {
    const el = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
    const c = el?.closest<HTMLElement>('[data-componente]');
    return c && area.current?.contains(c) ? c.dataset.componente ?? '' : '';
  }
  function iniciarLigacao(origem: string, ev: EventoDePonteiro<HTMLButtonElement>) {
    if (!podeEditar || modo !== 'editar' || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    // Como na proposta, o vínculo em curso não seleciona a origem: só a porta acesa e o alvo destacado marcam o gesto.
    setSelecionado('');
    setErros([]);
    setLigacao({ origem, ponteiro: noDesenho(ev.clientX, ev.clientY), alvo: '', confirmando: false });
  }
  const cancelarLigacao = () => { setLigacao(null); setAviso('Ligação cancelada: o desenho não mudou.'); };
  /** Soltar a seta: sobre outro cartão abre a confirmação Ligar; fora dele, no próprio cartão ou num impacto que o desenho já tem, desiste com o motivo. */
  function soltarLigacao(destino: string) {
    const l = ligacao;
    if (!l || l.confirmando) return;
    const o = cartaoDe(l.origem), d = cartaoDe(destino);
    if (!o || !d || destino === l.origem) { setLigacao(null); setAviso('Ligação cancelada: solte a seta sobre outro cartão para ligar o impacto.'); return; }
    if (jaImpacta(lido, l.origem, destino)) { setLigacao(null); setAviso(`${o.nome} já impacta ${d.nome}: a relação já está no desenho, nada mudou.`); return; }
    setLigacao({ ...l, alvo: destino, confirmando: true });
  }
  const gestoDaLigacao = useRef({ soltarLigacao, noDesenho, cartaoSob, cancelarLigacao });
  gestoDaLigacao.current = { soltarLigacao, noDesenho, cartaoSob, cancelarLigacao };
  const arrastandoLigacao = !!ligacao && !ligacao.confirmando;
  useEffect(() => {
    if (!arrastandoLigacao) return;
    const g = () => gestoDaLigacao.current;
    const mover = (ev: PointerEvent) => {
      const ponteiro = g().noDesenho(ev.clientX, ev.clientY), sob = g().cartaoSob(ev.clientX, ev.clientY);
      setLigacao(l => l && !l.confirmando ? { ...l, ponteiro, alvo: sob === l.origem ? '' : sob } : l);
    };
    const soltar = (ev: PointerEvent) => g().soltarLigacao(g().cartaoSob(ev.clientX, ev.clientY));
    const desistir = () => g().cancelarLigacao();
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') desistir(); };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', desistir);
    window.addEventListener('keydown', tecla);
    return () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', desistir);
      window.removeEventListener('keydown', tecla);
    };
  }, [arrastandoLigacao]);
  /**
   * O Ligar da confirmação: a relação do gesto (relacaoDoGesto, os padrões do desktop) pelo mesmo criarRelacao do diálogo, que grava o
   * mapa com a versão esperada e leva a matriz à revisão nova; o 409 do mapa mudado e a recusa das regras fecham a confirmação e viram o
   * alerta, sem seta nova. A relação que o mapa mais novo já tem não se repete: a matriz passa à revisão dele.
   */
  async function ligarPeloGesto(motivo: string): Promise<void> {
    const l = ligacao;
    const o = l && cartaoDe(l.origem), d = l && cartaoDe(l.alvo);
    if (!l?.confirmando || !o || !d) return;
    const falhou = (erro: string) => { setLigacao(null); setErros([erro]); };
    if (jaImpacta(lido, l.origem, l.alvo)) { setLigacao(null); setAviso(`${o.nome} já impacta ${d.nome}: a relação já está no desenho, nada mudou.`); return; }
    const doMapa = mapaAtual?.documento.mapa;
    if (!mapaAtual || !doMapa) { falhou('O mapa da aplicação não foi carregado.'); return; }
    if (doMapa.relacoes.some(r => r.origem === l.origem && r.destino === l.alvo)) {
      e.mudar(atual => ({ ...atual, matriz: { ...atual.matriz!, revisaoDoMapa: Math.max(atual.matriz!.revisaoDoMapa, mapaAtual.versao) } }));
      setLigacao(null);
      setAviso(`${o.nome} já impacta ${d.nome} no mapa r${mapaAtual.versao}: a matriz passa a essa revisão, e a seta entra com a revisão que você salvar.`);
      return;
    }
    let relacao: Omit<RelacaoMatrix, 'id'>;
    try { relacao = relacaoDoGesto(lido, doMapa, l.origem, l.alvo, motivo); }
    catch (x) { falhou(x instanceof Error ? x.message : String(x)); return; }
    const falha = await criarRelacao(relacao);
    setLigacao(null);
    if (falha) setErros([falha]);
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
  const origemDaLigacao = ligacao ? cartaoDe(ligacao.origem) : undefined, alvoDaLigacao = ligacao?.alvo ? cartaoDe(ligacao.alvo) : undefined;
  const comAltura = (c: CartaoDoDesenho) => ({ ...posicoes[c.componente], altura: alturaDe(c) });
  const caminhoLigacao = ligacao && origemDaLigacao ? caminhoDaLigacao(comAltura(origemDaLigacao), ligacao.ponteiro, alvoDaLigacao && comAltura(alvoDaLigacao)) : null;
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
      setAviso(lado === 'cima' ? `Escolha a layer na paleta para ligar a ${c.nome}.` : `Escolha a avaliação na paleta para ligar a ${c.nome}.`); }}
    ligando={ligacao?.origem === c.componente} alvoDaLigacao={!!ligacao && ligacao.alvo === c.componente} aoLigar={ev => iniciarLigacao(c.componente, ev)}
    aoPortaDeImpacto={() => { selecionar(c.componente); setDialogo({ componente: c.componente, abertura: Date.now() });
      setAviso(`Pelo teclado, ligue ${c.nome} a outro impacto em “+ Impacto” no impacto; com o mouse, arraste a porta da direita até o outro cartão.`); }} />;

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
      <div className={`mx-desenho-area${navegando ? ' mx-navegando' : ''}${ligacao ? ' mx-ligando-impacto' : ''}`} ref={area}
        onPointerDown={iniciarArrasteDoFundo} onPointerMove={arrastarOFundo} onPointerUp={terminarArrasteDoFundo} onPointerCancel={terminarArrasteDoFundo}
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
              <defs><marker id={marcador} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker>
                <marker id={`${marcador}-ligacao`} className="mx-ponta-ligacao" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
              {caminhos.map(c => <path key={c.s.relacao} d={c.d} markerEnd={`url(#${marcador})`} data-relacao={c.s.relacao} />)}
              {caminhoLigacao && <path className="mx-ligacao" d={caminhoLigacao.d} markerEnd={`url(#${marcador}-ligacao)`} />}
            </svg>
            {caminhos.map(c => <span key={c.s.relacao} className="mx-seta-rotulo" aria-hidden="true" style={{ left: c.rotulo.x, top: c.rotulo.y }}>impacta</span>)}
            {caminhoLigacao && <span className="mx-seta-rotulo mx-ligacao-rotulo" aria-hidden="true" style={{ left: caminhoLigacao.rotulo.x, top: caminhoLigacao.rotulo.y }}>impacta</span>}
            {lido.cartoes.map(c => cartaoVisto(c, 'quadro'))}
          </div>
          {/* A confirmação fica fora da escala: o texto não encolhe com o zoom; abre ao lado do cartão alvo. */}
          {ligacao?.confirmando && origemDaLigacao && alvoDaLigacao && <LigarImpacto key={`${ligacao.origem}>${ligacao.alvo}`} origem={origemDaLigacao.nome} destino={alvoDaLigacao.nome}
            posicao={posicaoDaConfirmacao(comAltura(alvoDaLigacao), comAltura(origemDaLigacao), zoom, { x: area.current?.scrollLeft ?? 0, y: area.current?.scrollTop ?? 0,
              largura: area.current?.clientWidth ?? 0, altura: Math.max(0, (area.current?.clientHeight ?? 0) - ALTURA_DO_RODAPE) })}
            cancelar={cancelarLigacao} ligar={ligarPeloGesto} />}
        </div>
        {!lido.cartoes.length && <p className="mx-desenho-vazio">Nenhum impacto no desenho. {podeEditar ? 'Arraste um componente da paleta para criar o cartão.' : ''}</p>}
      </div>
      <ul className="mx-sr" aria-label="Setas do desenho">{lido.setas.map(s => <li key={s.relacao}>{cartaoDe(s.origem)?.nome} impacta {cartaoDe(s.destino)?.nome}</li>)}</ul>
      <div className="mx-desenho-rodape">
        <div className="mx-desenho-zoom" role="group" aria-label="Zoom do desenho">
          <button type="button" aria-label="Diminuir o zoom" disabled={zoom <= ZOOM_MINIMO} onClick={() => aplicarZoom(proximoZoom(zoomAtual.current, -1))}>−</button>
          <output aria-label="Zoom">{Math.round(zoom * 100)}%</output>
          <button type="button" aria-label="Aumentar o zoom" disabled={zoom >= ZOOM_MAXIMO} onClick={() => aplicarZoom(proximoZoom(zoomAtual.current, 1))}>+</button>
          <span className="mx-desenho-zoom-divisa" aria-hidden="true" />
          <button type="button" onClick={ajustarAoQuadro}>⛶ Ajustar</button>
          <button type="button" onClick={() => { d.substituir(organizar(lido.cartoes, lido.setas, alturas)); setAviso(podeEditar ? 'Cartões organizados pela direção dos impactos. Revisar e salvar grava as posições.' : 'Cartões organizados só nesta aba.'); }}>☰ Organizar</button>
          <span className="mx-desenho-zoom-divisa" aria-hidden="true" />
          <span className="mx-desenho-dica"><i aria-hidden="true">✋</i><span>{DICA_DE_NAVEGACAO}</span></span>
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
    {dialogo && <DialogoDoImpacto key={dialogo.abertura} componente={dialogo.componente} edicao={e} desenho={lido} mapas={mapas} historico={historico}
      editavel={podeEditar && modo === 'editar'} token={token} login={login} itens={itens} projeto={projeto} aplicacao={aplicacao} repositorios={repositorios}
      avaliacoes={avaliacoes} evidencias={evidencias} layersDoMapa={layersDaPaleta} preparo={dialogo.preparo}
      trocar={componente => { setSelecionado(componente); setDialogo(x => x && { ...x, componente }); }} fechar={() => setDialogo(null)} relacionar={criarRelacao} />}
  </section>;
}

function CartaoDoImpacto({ cartao: c, variante, posicao, zoom, modo, podeEditar, selecionado, login, alvo, registrar, aoSelecionar, aoEditar, aoMover, aoAlvo, aoSoltar, aoPorta,
  ligando, alvoDaLigacao, aoLigar, aoPortaDeImpacto }: {
  cartao: CartaoDoDesenho; variante: 'quadro' | 'lista'; posicao: Posicao; zoom: number; modo: Modo; podeEditar: boolean; selecionado: boolean; login: string;
  alvo: string; registrar?: (el: HTMLElement | null) => void; aoSelecionar: () => void; aoEditar: () => void; aoMover: (p: Posicao) => void;
  aoAlvo: (lado: 'cima' | 'baixo' | '') => void; aoSoltar: (item: { tipo: Arrastavel; valor: string }) => void; aoPorta: (lado: 'cima' | 'baixo') => void;
  /** A porta de impacto (à direita): a seta sai dela; o cartão sob a seta é o alvo destacado. */
  ligando: boolean; alvoDaLigacao: boolean; aoLigar: (ev: EventoDePonteiro<HTMLButtonElement>) => void; aoPortaDeImpacto: () => void;
}) {
  const inicio = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const ligadas = layersLigadas(c), semDecisao = layersSemDecisao(c), evidencias = chipsDeEvidencia(c), linha = linhaDoCartao(c);
  const movel = variante === 'quadro' && modo === 'editar' && podeEditar, editavel = podeEditar && modo === 'editar';
  const lado =(item: { tipo: Arrastavel } | null) => item?.tipo === 'layer' ? 'cima' : item?.tipo === 'avaliacao' || item?.tipo === 'evidencia' ? 'baixo' : '';
  return <article ref={registrar} tabIndex={0} aria-label={`Impacto ${c.nome}`} data-componente={c.componente}
    className={`mx-cartao mx-cartao-${variante}${selecionado ? ' mx-selecionado' : ''}${movel ? ' mx-movel' : ''}${variante === 'quadro' && alvoDaLigacao ? ' mx-alvo-da-ligacao' : ''}`}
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
    {/* A porta de impacto: arrastar dela até outro cartão liga o impacto; pelo teclado, o impacto abre no "+ Impacto". */}
    {variante === 'quadro' && <button type="button" className={`mx-porta mx-porta-impacto${ligando ? ' mx-ligando' : ''}`}
      aria-label={`Porta de impacto de ${c.nome}: arraste até outro cartão para ligar`} title={editavel ? 'Arraste até outro cartão para ligar o impacto' : undefined}
      disabled={!editavel} onPointerDown={aoLigar} onClick={ev => { ev.stopPropagation(); if (ev.detail === 0) aoPortaDeImpacto(); }} />}
  </article>;
}

/** A confirmação "Ligar impacto" da proposta matriz-desenho v3: a frase da seta, o motivo opcional e os botões Cancelar e Ligar. */
function LigarImpacto({ origem, destino, posicao, cancelar, ligar }: {
  origem: string; destino: string; posicao: Posicao; cancelar: () => void; ligar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const titulo = useId();
  return <form className="mx-ligar" role="dialog" aria-labelledby={titulo} style={{ left: posicao.x, top: posicao.y, width: LARGURA_DA_CONFIRMACAO }}
    onKeyDown={ev => { if (ev.key === 'Escape') { ev.preventDefault(); cancelar(); } }}
    onSubmit={async ev => { ev.preventDefault(); setOcupado(true); await ligar(motivo); }}>
    <h4 id={titulo}>Ligar impacto</h4>
    <p><strong>{origem}</strong> impacta <strong>{destino}</strong>. A seta grava a relação no mapa.</p>
    <input aria-label="Motivo (opcional)" autoFocus maxLength={500} placeholder={`Motivo (opcional): ${destino} depende de ${origem}`} value={motivo}
      title={`O que muda em ${destino} quando ${origem} muda`} onChange={v => setMotivo(v.target.value)} />
    <div className="mx-actions"><button type="button" onClick={cancelar}>Cancelar</button>
      <button type="submit" className="mx-primary" disabled={ocupado}>Ligar</button></div>
  </form>;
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
    <p className="mx-paleta-ajuda">Arraste um componente para criar o cartão. A layer vai na porta de cima e a avaliação na de baixo: ligadas, viram chips. Arraste a porta da direita até outro cartão para ligar o impacto. Duplo clique ou ✎ Editar abre o impacto.</p>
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
