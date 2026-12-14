import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import type { DocumentoMatrix, EixoMatrix, RevisaoMatrix, ResponsavelMatrix } from '../../api/matrix';
import type { ItemDoProjeto } from '../../api/projetos';
import {
  adicionarAvaliacao, ajustar, alturaEstimada, avaliacaoADefinir, avaliacoesDaPaleta, caminhoDaSeta,
  chipsDeEvidencia, descricaoDoAutor, EVIDENCIAS_PADRAO, espalharRotulos, evidenciasConhecidas, LARGURA_DO_CARTAO, layersLigadas, layersSemDecisao, lerDesenho, limitarZoom, linhaDoCartao, mapaDaRevisao,
  marcaDoAutor, ordemDoOrganizar, organizar, pendenciasDoDesenho, posicaoLivre, posicoesEfetivas, previaDoGesto, rotuloDaAvaliacao, rotuloSemDecisao, semDecisaoDoCartao,
  type CartaoDoDesenho, type ModeloDeAvaliacao, type Posicao,
} from './desenho';
import { DialogoDoImpacto, type PreparoDoImpacto } from './DialogoDoImpacto';
import { acaoDoEstado, plural, resolvida, tomDaAcao } from './modelo';
import { pedeCelulaMinima, useGestosDoDesenho } from './useGestosDoDesenho';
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

/** Um dono escolhível na célula mínima e na decisão única: o responsável (a task, com o item do projeto quando há) e o rótulo da opção. */
interface OpcaoDeDono { responsavel: ResponsavelMatrix; rotulo: string }

export function DesenhoDaMatrix({ edicao: e, desenho: d, mapas, registros, historico, editar, token, login, projeto, aplicacao, repositorios, itens, navegacao,
  novoComponente, abrirMapa }: {
  edicao: EdicaoDaMatrix; desenho: EdicaoDoDesenho; mapas: RevisaoMatrix[]; registros: RevisaoMatrix[]; historico: RevisaoMatrix[]; editar: boolean;
  token: string; login: string; projeto: string; aplicacao: string; repositorios: string[]; itens: ItemDoProjeto[]; navegacao: ReactNode;
  /** Contador do "+ Componente" do cabeçalho: abre o cadastro na paleta. */
  novoComponente: number; abrirMapa: () => void;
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
  // (projeto visual · item 9) O popover da célula mínima (o dono e a frase) e a decisão única do cartão novo ("As demais não se aplicam").
  const [celulaMinima, setCelulaMinima] = useState<{ componente: string; layer: string; nome: string; dono: OpcaoDeDono | null; frase: string; erro: string } | null>(null);
  const [decisao, setDecisao] = useState<{ componente: string; pedeDono: boolean; dono: OpcaoDeDono | null; motivo: string; erro: string } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const cartoesRefs = useRef(new Map<string, HTMLElement>());
  const marcador = `mx-seta-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;

  const pedidoAtendido = useRef(novoComponente);
  useEffect(() => {
    if (novoComponente === pedidoAtendido.current) return;
    pedidoAtendido.current = novoComponente;
    if (podeEditar) { setModoEscolhido('editar'); setPaleta(true); setCadastrando('componente'); }
  }, [novoComponente, podeEditar]);

  const mapaAtual = mapas[mapas.length - 1];
  // As setas saem do mapa que a matriz fixa; com um mapa em edição, as relações novas já aparecem (o rascunho é a revisão seguinte).
  const mapaFixado = e.mapa?.documento.mapa ?? mapaDaRevisao(mapas, m.revisaoDoMapa);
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

  // A paleta: os componentes e as layers do mapa em edição (o do rascunho, ou o atual; mais os da matriz que o mapa não tem), as avaliações e as evidências.
  const mapaEmEdicao = e.mapa?.documento ?? mapaAtual?.documento ?? null;
  const componentesDaPaleta = [...(mapaEmEdicao?.mapa?.componentes ?? []), ...m.componentes.filter(c => !mapaEmEdicao?.mapa?.componentes.some(x => x.id === c.id))];
  const layersDaPaleta = [...(mapaEmEdicao?.mapa?.layers ?? []), ...m.layers.filter(l => !mapaEmEdicao?.mapa?.layers.some(x => x.id === l.id))];
  // A paleta traz as evidências genéricas, como na proposta; o diálogo sugere também as que a matriz já usa.
  const avaliacoes = avaliacoesDaPaleta(lido), evidencias = evidenciasConhecidas(lido);
  const semDecisao = lido.cartoes.reduce((n, c) => n + layersSemDecisao(c).length, 0);
  const todasAvaliacoes = lido.cartoes.flatMap(c => c.avaliacoes.filter(a => !avaliacaoADefinir(a)));

  // (projeto visual · item 9) Os gestos vão à API, que aplica as mesmas regras do desktop e do devcli, e o resultado entra no rascunho dos dois documentos.
  const gestos = useGestosDoDesenho({ token, edicao: e, mapas, aplicacao: e.documento.aplicacao });
  // Os donos escolhíveis: os itens do projeto (cada um com o responsável que a matriz já usa para ele) e os responsáveis da matriz sem item.
  const responsaveisDaMatriz = [...new Map(m.celulas.flatMap(c => c.responsaveis).map(r => [r.id, r])).values()];
  const donos: OpcaoDeDono[] = [
    ...itens.map(i => ({ responsavel: responsaveisDaMatriz.find(r => r.item === i.numero) ?? { id: `item-${i.numero}`, item: i.numero }, rotulo: `Item ${i.numero} · ${i.titulo}` })),
    ...responsaveisDaMatriz.filter(r => !r.item).map(r => ({ responsavel: r, rotulo: `Task · ${r.id}` }))];

  const mudar = (doc: DocumentoMatrix) => { e.mudar(doc); setErros([]); };
  const selecionar = (id: string) => setSelecionado(id);

  async function adicionarCartao(id: string, posicao?: Posicao) {
    if (!podeEditar) return;
    if (m.componentes.some(c => c.id === id)) { selecionar(id); setAviso(`${cartaoDe(id)?.nome ?? id} já está no desenho.`); return; }
    const eixo = componentesDaPaleta.find(c => c.id === id);
    if (!eixo) return;
    // O componente que não está no mapa nasce nele no mesmo gesto; Salvar mapa e matriz grava os dois.
    const desfecho = await gestos.aplicar({ tipo: 'criar-cartao', componente: id });
    if ('erro' in desfecho) { setErros([desfecho.erro]); return; }
    // Sem coordenadas finitas (soltar pelo teclado ou um evento sem posição), o cartão vai para a posição livre.
    d.mover(id, posicao && Number.isFinite(posicao.x) && Number.isFinite(posicao.y) ? posicao : posicaoLivre(posicoes));
    selecionar(id);
    setAviso(`${eixo.nome} entrou no desenho num gesto só: ligue as layers na porta de cima ou decida as demais de uma vez no cartão; Salvar mapa e matriz grava as duas revisões juntas.`);
  }
  async function ligar(componente: string, layer: string) {
    if (!podeEditar) return;
    const cartao = cartaoDe(componente), eixo = layersDaPaleta.find(l => l.id === layer);
    if (!cartao || !eixo) return;
    if (cartao.layers.some(l => l.layer === layer && l.estado === 'ligada')) { setAviso(`${eixo.nome} já está ligada a ${cartao.nome}.`); return; }
    selecionar(componente);
    // O cartão sem de onde derivar a célula (nenhuma avaliação e nenhuma célula com dono): o popover pede o dono e a frase.
    if (pedeCelulaMinima(cartao)) { setCelulaMinima({ componente, layer, nome: eixo.nome, dono: donos[0] ?? null, frase: '', erro: '' }); return; }
    const desfecho = await gestos.aplicar({ tipo: 'ligar-layer', componente, layer });
    if ('erro' in desfecho) { setErros([desfecho.erro]); return; }
    setAviso(`${eixo.nome} ligada a ${cartao.nome}. Solte a avaliação na porta de baixo.`);
  }
  async function confirmarCelulaMinima() {
    if (!celulaMinima || !celulaMinima.dono || !celulaMinima.frase.trim()) return;
    const { componente, layer, nome } = celulaMinima;
    const desfecho = await gestos.aplicar({ tipo: 'ligar-layer', componente, layer, frase: celulaMinima.frase, dono: celulaMinima.dono.responsavel });
    if ('erro' in desfecho) { setCelulaMinima(c => c && { ...c, erro: desfecho.erro }); return; }
    setCelulaMinima(null);
    setAviso(`${nome} ligada a ${cartaoDe(componente)?.nome}: a célula mínima tem o dono e a frase; o critério e a evidência são os do pedido do item.`);
  }
  function abrirDecisao(componente: string) {
    const cartao = cartaoDe(componente);
    if (!cartao || !layersSemDecisao(cartao).length) return;
    selecionar(componente);
    setCelulaMinima(null);
    setDecisao({ componente, pedeDono: pedeCelulaMinima(cartao), dono: donos[0] ?? null, motivo: '', erro: '' });
  }
  async function confirmarDecisao() {
    if (!decisao || !decisao.motivo.trim()) return;
    const desfecho = await gestos.aplicar({ tipo: 'decidir-as-demais', componente: decisao.componente, motivo: decisao.motivo, dono: decisao.pedeDono ? decisao.dono?.responsavel ?? null : null });
    if ('erro' in desfecho) { setDecisao(x => x && { ...x, erro: desfecho.erro }); return; }
    const nome = cartaoDe(decisao.componente)?.nome ?? decisao.componente, n = desfecho.resultado.decididas.length;
    setDecisao(null);
    setAviso(`As demais layers de ${nome} não se aplicam (${plural(n, 'layer decidida', 'layers decididas')}). Salvar mapa e matriz grava a decisão.`);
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
    if (item.tipo === 'layer') void ligar(componente, item.valor);
    else if (item.tipo === 'avaliacao') soltarAvaliacao(componente, item.valor);
    else if (item.tipo === 'evidencia') { selecionar(componente); setDialogo({ componente, abertura: Date.now(), preparo: { evidencia: item.valor } }); }
  }
  /** O teclado no lugar do arraste: o item da paleta vai ao cartão selecionado. */
  function ativar(tipo: Arrastavel, valor: string) {
    if (tipo === 'componente') { void adicionarCartao(valor); return; }
    if (!selecionado) { setAviso('Selecione um cartão do desenho e ative o item da paleta para ligá-lo.'); return; }
    soltar(selecionado, { tipo, valor });
  }
  async function cadastrar(papel: 'componente' | 'layer', dados: { id: string; nome: string; descricao: string }): Promise<string> {
    // O componente ou a layer nova entra no mapa em edição, com você como autor; só o Salvar mapa e matriz o grava.
    const desfecho = await gestos.aplicar({ tipo: 'cadastrar-eixo', componente: dados.id.trim(), papel, nome: dados.nome, descricao: dados.descricao });
    if ('erro' in desfecho) return desfecho.erro;
    setAviso(papel === 'layer' ? `Layer ${dados.nome} criada no mapa r${(mapaAtual?.versao ?? 0) + 1}, ainda no rascunho. Solte-a na porta de cima de um cartão; Salvar mapa e matriz grava o mapa.`
      : `Componente ${dados.nome} criado no mapa r${(mapaAtual?.versao ?? 0) + 1}, ainda no rascunho. Arraste-o para o desenho; Salvar mapa e matriz grava o mapa.`);
    return '';
  }
  async function criarRelacao(r: { origem: string; destino: string; motivo: string }): Promise<{ erro: string } | { matriz: DocumentoMatrix }> {
    // A seta: a relação no mapa e a cobertura na matriz, num gesto só (a API deriva o gatilho, a propagação e a verificação dos rótulos).
    const desfecho = await gestos.aplicar({ tipo: 'tracar-seta', componente: r.origem, destino: r.destino, motivo: r.motivo });
    if ('erro' in desfecho) return { erro: desfecho.erro };
    setAviso(`Relação ${cartaoDe(r.origem)?.nome ?? r.origem} → ${cartaoDe(r.destino)?.nome ?? r.destino} traçada no rascunho: a seta entra na matriz com a revisão, e Salvar mapa e matriz grava o mapa e a matriz juntos.`);
    return { matriz: desfecho.resultado.matriz };
  }
  /** O SALVAR MAPA E MATRIZ: as duas revisões numa operação só, com as duas versões esperadas (como o desktop); as posições, logo depois. */
  async function salvarMapaEMatriz() {
    if (e.alterado) {
      const pendencias = pendenciasDoDesenho(e.documento, e.rascunho.base);
      setErros(pendencias);
      if (!pendencias.length) await e.salvarJunto();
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
  // Os rótulos "impacta" no meio de cada curva, sem um cobrir o outro nem cair sobre um cartão.
  const rotulos = espalharRotulos(caminhos, lido.cartoes.map(c => ({ ...posicoes[c.componente], altura: alturaDe(c) })));
  const largura = Math.max(900, ...lido.cartoes.map(c => posicoes[c.componente].x + LARGURA_DO_CARTAO + 320));
  const altura = Math.max(640, ...lido.cartoes.map(c => posicoes[c.componente].y + alturaDe(c) + 160));
  const resolvidas = todasAvaliacoes.filter(a => resolvida(a.estado)).length;
  // A revisão vai pelo gesto composto quando há mapa no rascunho, e pelo caminho de sempre (o mesmo da grade) quando só a matriz mudou; as posições, só com o recurso do desenho servido.
  const salvarHabilitado = editar && !e.ocupado && !d.ocupado && (e.alterado || (podeEditar && d.pendente));
  // A prévia do gesto, sobre o desenho enquanto há rascunho: o que o Salvar mapa e matriz grava em cada revisão.
  const previa = e.alterado ? previaDoGesto(e.rascunho.base, e.documento, e.versao, mapaAtual?.documento ?? null, mapaAtual?.versao ?? 0, e.mapa?.documento ?? null) : '';
  const editavel = podeEditar && modo === 'editar';
  const novoNoRascunho = (c: CartaoDoDesenho) => !e.rascunho.base.matriz?.componentes.some(x => x.id === c.componente);

  const cartaoVisto = (c: CartaoDoDesenho, variante: 'quadro' | 'lista') => <CartaoDoImpacto key={c.componente} cartao={c} variante={variante} posicao={posicoes[c.componente]}
    zoom={zoom} modo={modo} podeEditar={podeEditar} selecionado={selecionado === c.componente} login={login} alvo={alvo.startsWith(`${c.componente}:`) ? alvo.slice(c.componente.length + 1) : ''}
    registrar={variante === 'quadro' ? el => { if (el) cartoesRefs.current.set(c.componente, el); else cartoesRefs.current.delete(c.componente); } : undefined}
    aoSelecionar={() => selecionar(c.componente)} aoEditar={() => { selecionar(c.componente); setDialogo({ componente: c.componente, abertura: Date.now() }); }}
    aoMover={p => d.mover(c.componente, p)} aoAlvo={lado => setAlvo(lado ? `${c.componente}:${lado}` : '')} aoSoltar={item => { setAlvo(''); soltar(c.componente, item); }}
    aoPorta={lado => { selecionar(c.componente); setModoEscolhido('editar'); setPaleta(true);
      setAviso(lado === 'cima' ? `Escolha a layer na paleta para ligar a ${c.nome}.` : `Escolha a avaliação na paleta para ligar a ${c.nome}.`); }}
    // (projeto visual · item 9) O cartão novo com layers sem decisão: "As demais não se aplicam" decide as outras de uma vez, com o motivo.
    demais={editavel && novoNoRascunho(c) && layersSemDecisao(c).length > 0 ? { aberta: decisao?.componente === c.componente, semDecisao: semDecisaoDoCartao(c),
      pedeDono: decisao?.componente === c.componente && decisao.pedeDono, dono: decisao?.componente === c.componente ? decisao.dono : null, donos,
      motivo: decisao?.componente === c.componente ? decisao.motivo : '', erro: decisao?.componente === c.componente ? decisao.erro : '',
      abrir: () => abrirDecisao(c.componente), mudarMotivo: v => setDecisao(x => x && { ...x, motivo: v }), mudarDono: dono => setDecisao(x => x && { ...x, dono }),
      confirmar: () => void confirmarDecisao(), cancelar: () => setDecisao(null) } : null} />;

  return <section className="mx-desenho" aria-label="Desenho da matriz">
    <div className="mx-desenho-barra">
      {navegacao}
      <p className="mx-desenho-info">{aplicacao} · mapa r{m.revisaoDoMapa} · {plural(lido.cartoes.length, 'impacto', 'impactos')} · {plural(semDecisao, 'layer sem decisão', 'layers sem decisão')}
        {modo === 'execucao' && todasAvaliacoes.length > 0 && <> · {resolvidas} de {todasAvaliacoes.length} avaliações conferidas</>}</p>
      <div className="mx-segmentos mx-desenho-modos" role="group" aria-label="Modo do desenho">
        <button type="button" aria-pressed={modo === 'editar'} disabled={!podeEditar} title={podeEditar ? undefined : 'Somente leitura'} onClick={() => setModoEscolhido('editar')}>✎ Editar</button>
        <button type="button" aria-pressed={modo === 'execucao'} onClick={() => setModoEscolhido('execucao')}>▶ Execução</button></div>
      <button type="button" className="mx-desenho-paleta-botao" aria-pressed={paletaAberta} disabled={modo !== 'editar'} onClick={() => setPaleta(v => !v)}>▦ Paleta</button>
      <button type="button" className="mx-primary mx-desenho-salvar" disabled={!salvarHabilitado} onClick={() => void salvarMapaEMatriz()}
        title={e.mapa ? 'O mapa e a matriz do rascunho entram juntos, cada um com a sua versão esperada' : e.alterado ? 'Matriz alterada nesta aba: grava a revisão dela' : d.pendente ? 'Posições alteradas nesta aba' : 'Nenhuma alteração'}>Salvar mapa e matriz</button>
    </div>
    {d.recurso === 'indisponivel' && <p role="status" className="mx-alerta mx-desenho-aviso">Desenho só leitura: a API deste servidor não serve o recurso matrix-desenho-v1. As posições, a descrição, o autor, a referência visual e o rótulo do impacto não são gravados até a API ser atualizada; a Grade continua editável.</p>}
    {d.recurso === 'falha' && <p role="alert" className="mx-alerta mx-desenho-aviso">{d.erro} <button type="button" onClick={d.repetir}>Tentar novamente</button></p>}
    {d.recurso === 'carregando' && <p role="status" className="mx-muted">Carregando as posições do desenho…</p>}
    {d.recurso === 'sem-matriz' && <p role="status" className="mx-nota mx-desenho-aviso">A matriz ainda não tem revisão salva: Salvar mapa e matriz grava a primeira. Depois dela, o desenho guarda as posições e o cadastro do impacto.</p>}
    {d.erro && d.recurso === 'disponivel' && <p role="alert" className="mx-alerta mx-desenho-aviso">{d.erro}</p>}
    {aviso && <p role="status" className="mx-nota mx-desenho-aviso">{aviso}</p>}
    {previa && <p role="status" className="mx-nota mx-desenho-aviso mx-desenho-previa">{e.mapa ? 'Salvar mapa e matriz grava as duas revisões juntas: ' : 'Salvar mapa e matriz grava a revisão da matriz: '}{previa}.</p>}
    {erros.length > 0 && <div role="alert" className="mx-alerta mx-desenho-aviso">{erros.map(x => <p key={x}>{x}</p>)}</div>}
    <div className={`mx-desenho-quadro${paletaAberta ? ' mx-com-paleta' : ''}`}>
      <div className="mx-desenho-area" ref={area}
        onDragOver={ev => { const item = lerArraste(ev); if (item?.tipo === 'componente' && podeEditar) ev.preventDefault(); }}
        onDrop={ev => {
          const item = lerArraste(ev);
          if (item?.tipo !== 'componente' || !podeEditar) return;
          ev.preventDefault(); arrastando = null;
          const r = area.current!.getBoundingClientRect();
          void adicionarCartao(item.valor, { x: (ev.clientX - r.left + area.current!.scrollLeft) / zoom - LARGURA_DO_CARTAO / 2, y: (ev.clientY - r.top + area.current!.scrollTop) / zoom - 24 });
        }}>
        <div className="mx-desenho-palco" style={{ width: largura * zoom, height: altura * zoom }}>
          <div className="mx-desenho-pontos" aria-hidden="true" />
          <div className="mx-desenho-escala" style={{ width: largura, height: altura, transform: `scale(${zoom})` }}>
            <svg className="mx-desenho-setas" width={largura} height={altura} aria-hidden="true">
              <defs><marker id={marcador} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
              {caminhos.map(c => <path key={c.s.relacao} d={c.d} markerEnd={`url(#${marcador})`} data-relacao={c.s.relacao} />)}
            </svg>
            {caminhos.map((c, i) => <span key={c.s.relacao} className="mx-seta-rotulo" aria-hidden="true" style={{ left: rotulos[i].x, top: rotulos[i].y }}>impacta</span>)}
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
          <button type="button" onClick={() => { d.substituir(organizar(lido.cartoes, lido.setas, alturas)); setAviso(podeEditar ? 'Cartões organizados pela direção dos impactos. Salvar mapa e matriz grava as posições.' : 'Cartões organizados só nesta aba.'); }}>☰ Organizar</button>
        </div>
        <p className="mx-desenho-legenda" aria-label="Legenda do desenho"><span className="mx-legenda-impacto">Impacto</span><span className="mx-legenda-layer">Layer</span>
          <span className="mx-legenda-avaliacao">Avaliação</span><span className="mx-legenda-evidencia">Evidência</span><span className="mx-legenda-sem-decisao">Sem decisão</span></p>
      </div>
      {paletaAberta && <PaletaDoDesenho componentes={componentesDaPaleta} layers={layersDaPaleta} avaliacoes={avaliacoes} evidencias={EVIDENCIAS_PADRAO}
        noDesenho={m.componentes.map(c => c.id)} login={login} cadastrando={cadastrando} setCadastrando={setCadastrando} selecionado={cartaoDe(selecionado)?.nome}
        fechar={() => setPaleta(false)} ativar={ativar} cadastrar={cadastrar} />}
    </div>
    {celulaMinima && <form className="mx-celula-minima" aria-label="Nova célula do desenho" onSubmit={ev => { ev.preventDefault(); void confirmarCelulaMinima(); }}>
      <p><strong>Nova célula · {cartaoDe(celulaMinima.componente)?.nome} × {celulaMinima.nome}</strong></p>
      <label>Dono<select value={donos.findIndex(x => x.rotulo === celulaMinima.dono?.rotulo)} onChange={v => setCelulaMinima(c => c && { ...c, dono: donos[Number(v.target.value)] ?? null })}>
        {donos.map((x, i) => <option key={x.rotulo} value={i}>{x.rotulo}</option>)}</select></label>
      <label>Frase<input value={celulaMinima.frase} onChange={v => setCelulaMinima(c => c && { ...c, frase: v.target.value })} /></label>
      <p className="mx-muted">ⓘ Critério e evidência: os do pedido do item {celulaMinima.dono?.responsavel.item ?? 'do dono'}.</p>
      {celulaMinima.erro && <p role="alert" className="mx-alerta">{celulaMinima.erro}</p>}
      <div className="mx-actions"><button type="button" onClick={() => setCelulaMinima(null)}>Cancelar</button>
        <button type="submit" className="mx-primary" disabled={!celulaMinima.dono || !celulaMinima.frase.trim()}>Ligar</button></div>
    </form>}
    <ol className="mx-desenho-lista" aria-label="Impactos na ordem do Organizar">{ordemDoOrganizar(lido.cartoes, lido.setas).map(c => <li key={c.componente}>
      {cartaoVisto(c, 'lista')}
      {lido.setas.filter(s => s.origem === c.componente).map(s => <p key={s.relacao} className="mx-desenho-lista-seta"><span className="mx-seta-rotulo">impacta</span> → {cartaoDe(s.destino)?.nome}</p>)}
    </li>)}</ol>
    {!lido.cartoes.length && <p className="mx-desenho-lista-vazia">Nenhum impacto no desenho. <button type="button" className="mx-link" onClick={abrirMapa}>Abrir o mapa da aplicação</button></p>}
    {dialogo && <DialogoDoImpacto key={dialogo.abertura} componente={dialogo.componente} edicao={e} desenho={lido}
      editavel={editavel} token={token} login={login} itens={itens} projeto={projeto} aplicacao={aplicacao} repositorios={repositorios}
      avaliacoes={avaliacoes} evidencias={evidencias} layersDoMapa={layersDaPaleta} preparo={dialogo.preparo} gestos={gestos}
      trocar={componente => { setSelecionado(componente); setDialogo(x => x && { ...x, componente }); }} fechar={() => setDialogo(null)} relacionar={criarRelacao} />}
  </section>;
}

/** (projeto visual · item 9) A decisão única do cartão novo, passada pelo desenho ao cartão em que ela está aberta. */
interface DecisaoDoCartao {
  aberta: boolean; semDecisao: string; pedeDono: boolean; dono: OpcaoDeDono | null; donos: OpcaoDeDono[]; motivo: string; erro: string;
  abrir: () => void; mudarMotivo: (v: string) => void; mudarDono: (d: OpcaoDeDono | null) => void; confirmar: () => void; cancelar: () => void;
}

function CartaoDoImpacto({ cartao: c, variante, posicao, zoom, modo, podeEditar, selecionado, login, alvo, registrar, aoSelecionar, aoEditar, aoMover, aoAlvo, aoSoltar, aoPorta, demais }: {
  cartao: CartaoDoDesenho; variante: 'quadro' | 'lista'; posicao: Posicao; zoom: number; modo: Modo; podeEditar: boolean; selecionado: boolean; login: string;
  alvo: string; registrar?: (el: HTMLElement | null) => void; aoSelecionar: () => void; aoEditar: () => void; aoMover: (p: Posicao) => void;
  aoAlvo: (lado: 'cima' | 'baixo' | '') => void; aoSoltar: (item: { tipo: Arrastavel; valor: string }) => void; aoPorta: (lado: 'cima' | 'baixo') => void;
  /** A decisão única do cartão novo com layers sem decisão; nula nos cartões salvos e sem pendência. */
  demais: DecisaoDoCartao | null;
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
      {/* (projeto visual · item 9) O cartão novo com layers sem decisão: "As demais não se aplicam", com o motivo (e o dono, quando o cartão não tem célula de onde tomá-lo). */}
      {demais && <div className="mx-cartao-demais" onClick={ev => ev.stopPropagation()}>
        <p>{demais.semDecisao}</p>
        {!demais.aberta && <button type="button" className="mx-outline-primary" onClick={demais.abrir}>As demais não se aplicam</button>}
        {demais.aberta && <form className="mx-impacto-form" aria-label="As demais não se aplicam" onSubmit={ev => { ev.preventDefault(); demais.confirmar(); }}>
          {demais.pedeDono && <label>Dono<select value={demais.donos.findIndex(x => x.rotulo === demais.dono?.rotulo)} onChange={v => demais.mudarDono(demais.donos[Number(v.target.value)] ?? null)}>
            {demais.donos.map((x, i) => <option key={x.rotulo} value={i}>{x.rotulo}</option>)}</select></label>}
          <label>Motivo das demais não se aplicam<textarea value={demais.motivo} onChange={v => demais.mudarMotivo(v.target.value)} /></label>
          <p className="mx-muted">Até decidir, as layers sem decisão seguem contadas pela prontidão do disparo.</p>
          {demais.erro && <p role="alert" className="mx-alerta">{demais.erro}</p>}
          <div className="mx-actions"><button type="button" onClick={demais.cancelar}>Cancelar</button>
            <button type="submit" className="mx-primary" disabled={!demais.motivo.trim() || (demais.pedeDono && !demais.dono)}>Decidir</button></div>
        </form>}
      </div>}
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
    <p className="mx-muted">Entra no mapa da aplicação com você como autor; o id não se renomeia. Só o Salvar mapa e matriz grava o mapa.</p>
    {erro && <p role="alert" className="mx-alerta">{erro}</p>}
    <div className="mx-actions"><button type="button" onClick={cancelar}>Cancelar</button>
      <button type="submit" className="mx-outline-primary" disabled={ocupado || !dados.id.trim() || !dados.nome.trim()}>{papel === 'layer' ? 'Criar layer' : 'Criar componente'}</button></div>
  </form>;
}
