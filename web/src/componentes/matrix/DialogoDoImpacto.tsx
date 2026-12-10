import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/cliente';
import type { EixoMatrix, ReferenciaVisualMatrix, RelacaoMatrix, RevisaoMatrix } from '../../api/matrix';
import type { ItemDoProjeto } from '../../api/projetos';
import { normalizarRepo } from '../ArtefatosDoProjeto';
import { DialogoMatrix } from './DialogoMatrix';
import {
  adicionarAvaliacao, avaliacaoADefinir, definirEvidencia, definirResponsavel, descricaoDoAutor, desligarLayerNova, editarImpacto,
  impactosAlterados, levarEixoDoMapa, ligarLayer, naoSeAplica, pendenciasDoDesenho, removerAvaliacaoNova, textoDaAvaliacao, textoDaEvidencia, TIPOS_DE_ARTEFATO,
  type DesenhoLido, type ModeloDeAvaliacao,
} from './desenho';
import { celulasAlteradas, obrigacoesDa, obrigacoesEditadas, plural, ultimo } from './modelo';
import type { EdicaoDaMatrix } from './useEdicaoMatrix';

/** O que o arraste levou ao diálogo: a avaliação a ligar (com as layers sugeridas) ou a evidência a definir. */
export interface PreparoDoImpacto { avaliacao?: ModeloDeAvaliacao; layers?: string[]; evidencia?: string }
interface OpcaoVisual { valor: string; rotulo: string; referencia: ReferenciaVisualMatrix }

const valorDaReferencia = (r: ReferenciaVisualMatrix) => `${r.projeto}/${r.tela}/${r.versao}`;
const rotuloDaReferencia = (r: ReferenciaVisualMatrix) => `${r.tela} · v${r.versao}`;
/** O projeto do Design como id estável da referência: o caminho do repositório (github.com/acme/portal → github.com-acme-portal). */
const projetoDoDesign = (chave: string) => chave.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 200);

/** A origem do cadastro, como o subtítulo do diálogo a diz. */
function origemDoCadastro(e: EixoMatrix | undefined, login: string) {
  if (!e?.autor) return 'componente do mapa da aplicação';
  if (e.autor.tipo === 'agente') return 'componente criado pelo agente no planejamento';
  return e.autor.nome === login ? 'componente criado por você' : `componente criado por ${e.autor.nome}`;
}

export function DialogoDoImpacto({ componente, edicao: e, desenho, mapas, historico, editavel, token, login, itens, projeto, aplicacao, repositorios,
  avaliacoes, evidencias, layersDoMapa, preparo, trocar, fechar, relacionar }: {
  /** As revisões do mapa: a atual dá os componentes e as layers; a fixada pela matriz decide se a layer nova a leva à revisão nova. */
  componente: string; edicao: EdicaoDaMatrix; desenho: DesenhoLido; mapas: RevisaoMatrix[]; historico: RevisaoMatrix[];
  editavel: boolean; token: string; login: string; itens: ItemDoProjeto[]; projeto: string; aplicacao: string; repositorios: string[];
  avaliacoes: ModeloDeAvaliacao[]; evidencias: string[]; layersDoMapa: EixoMatrix[]; preparo?: PreparoDoImpacto;
  trocar: (componente: string) => void; fechar: () => void; relacionar: (r: Omit<RelacaoMatrix, 'id'>) => Promise<string>;
}) {
  // A edição é ao vivo no rascunho da matriz; Cancelar devolve o rascunho ao que era na abertura do diálogo.
  const inicial = useRef(e.documento);
  const [erros, setErros] = useState<string[]>([]);
  const [motivoPara, setMotivoPara] = useState('');
  const [motivo, setMotivo] = useState('');
  const [novaLayer, setNovaLayer] = useState<string | null>(null);
  // O preparo é só da abertura (cada abertura é uma instância nova): depois, o diálogo é do usuário.
  const [novaAvaliacao, setNovaAvaliacao] = useState<(ModeloDeAvaliacao & { layers: string[] }) | null>(() =>
    editavel && preparo?.avaliacao ? { ...preparo.avaliacao, layers: preparo.layers ?? [] } : null);
  const [novaEvidencia, setNovaEvidencia] = useState<{ texto: string; tipo: string; avaliacao: number } | null>(() =>
    editavel && preparo?.evidencia ? { texto: preparo.evidencia, tipo: '', avaliacao: 0 } : null);
  const [novaRelacao, setNovaRelacao] = useState<{ saida: boolean; outro: string; motivo: string; gatilho: string; propagacao: string; verificacao: string; layers: string[] } | null>(null);
  const [relacionando, setRelacionando] = useState(false);
  const [visuais, setVisuais] = useState<OpcaoVisual[]>([]);
  useEffect(() => { if (e.previa) fechar(); }, [e.previa, fechar]);

  const m = e.documento.matriz!;
  const mapaAtual = ultimo(mapas);
  const eixo = m.componentes.find(c => c.id === componente);
  const cartao = desenho.cartoes.find(c => c.componente === componente);
  const nome = (id: string) => m.componentes.find(c => c.id === id)?.nome ?? id;
  const rotuloDe = (id: string) => desenho.cartoes.find(c => c.componente === id)?.rotulo ?? '';
  const ligadas = cartao?.layers.filter(l => l.estado === 'ligada') ?? [];
  const entradas = desenho.setas.filter(s => s.destino === componente), saidas = desenho.setas.filter(s => s.origem === componente);
  // A prontidão do disparo exige dono na layer ligada e também na decisão "não se aplica": o select vale para as duas.
  const semResponsavel = m.celulas.some(c => c.componente === componente && !c.responsaveis.length);
  const salvas = new Set((e.rascunho.base.matriz?.celulas ?? []).flatMap(c => obrigacoesDa(c).map(o => o.id)));
  const ocupado = e.ocupado || relacionando;
  const mudar = (novo: typeof e.documento) => { if (editavel) { e.mudar(novo); setErros([]); } };

  useEffect(() => {
    const ctrl = new AbortController();
    const repos = repositorios.map(normalizarRepo);
    void api.projetosDeDesign(token).then(lista => {
      if (ctrl.signal.aborted) return;
      setVisuais(lista.filter(p => repos.includes(normalizarRepo(p.repositorio)) || repos.includes(normalizarRepo(p.chave))).flatMap(p => p.telas.flatMap(t => {
        const ultima = t.versoes[t.versoes.length - 1];
        if (!ultima) return [];
        const referencia = { projeto: projetoDoDesign(p.chave), tela: t.id, versao: ultima.numero };
        return [{ valor: valorDaReferencia(referencia), rotulo: rotuloDaReferencia(referencia), referencia }];
      })));
    }).catch(() => { /* Sem o Design, a referência fica a que o componente já tem. */ });
    return () => ctrl.abort();
  }, [token, repositorios]);

  if (!eixo || !cartao) return null;
  const referencia = eixo.referenciaVisual ?? null;
  const opcoesVisuais = referencia && !visuais.some(v => v.valor === valorDaReferencia(referencia))
    ? [{ valor: valorDaReferencia(referencia), rotulo: rotuloDaReferencia(referencia), referencia }, ...visuais] : visuais;
  const alterados = impactosAlterados(e.rascunho.base, e.documento);
  const obrigacoes = obrigacoesEditadas(e.rascunho.base.matriz, m), celulas = celulasAlteradas(e.rascunho.base.matriz, m).length;
  const cancelar = () => { if (editavel && inicial.current !== e.documento) e.mudar(inicial.current); fechar(); };
  const revisarESalvar = () => {
    const pendencias = pendenciasDoDesenho(e.documento, e.rascunho.base);
    setErros(pendencias);
    if (!pendencias.length) void e.revisar();
  };
  const tentar = (operacao: () => void) => { try { operacao(); } catch (falha) { setErros([falha instanceof Error ? falha.message : String(falha)]); } };
  const outrosDoMapa = (mapaAtual?.documento.mapa?.componentes ?? []).filter(c => c.id !== componente && m.componentes.some(x => x.id === c.id));

  return <DialogoMatrix classe="mx-impacto-editor" rotulo={`${editavel ? 'EDITAR IMPACTO' : 'IMPACTO'} · ${componente.toUpperCase()}`} titulo={eixo.nome} fechar={cancelar}
    contexto={<><span className="mx-impacto-origem"><strong>{projeto}</strong> · {origemDoCadastro(eixo, login)} · {editavel ? 'você pode editar' : 'somente leitura'}</span>
      <span className="mx-badge">Aplicação {aplicacao} · mapa r{m.revisaoDoMapa} · matriz r{e.versao}</span></>}
    rodape={<><p className="mx-impacto-resumo"><strong>{plural(alterados.length, 'impacto alterado', 'impactos alterados')}</strong> · descrição, autor, referência visual, rótulo e posição não derrubam as avaliações já feitas
      {obrigacoes > 0 && <> · {plural(obrigacoes, 'obrigação alterada', 'obrigações alteradas')}: o resultado dela volta a ser avaliado</>}
      {celulas > 0 && obrigacoes === 0 && <> · {plural(celulas, 'célula alterada', 'células alteradas')}</>}</p>
      <div className="mx-actions">{editavel ? <><button type="button" onClick={cancelar}>Cancelar</button>
        <button type="button" className="mx-primary" disabled={ocupado || !e.alterado} onClick={revisarESalvar}>Revisar e salvar →</button></>
        : <button type="button" onClick={fechar}>Fechar</button>}</div></>}>
    {erros.length > 0 && <div role="alert" className="mx-alerta">{erros.map(x => <p key={x}>{x}</p>)}</div>}
    <div className="mx-impacto-colunas">
      <div>
        <section className="mx-impacto-secao"><h4>Componente</h4>
          <select aria-label="Componente" value={componente} onChange={v => trocar(v.target.value)}>{m.componentes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
          <label>Descrição<textarea disabled={!editavel || ocupado} value={eixo.descricao ?? ''} onChange={v => mudar(editarImpacto(e.documento, componente, { descricao: v.target.value }))} /></label>
          <div className="mx-columns mx-pair"><div><span className="mx-impacto-rotulo-campo">Autor</span><span className="mx-value" aria-label="Autor">{descricaoDoAutor(eixo.autor, login)}</span></div>
            <label>Referência visual (opcional)<select disabled={!editavel || ocupado} value={referencia ? valorDaReferencia(referencia) : ''}
              onChange={v => mudar(editarImpacto(e.documento, componente, { referenciaVisual: opcoesVisuais.find(o => o.valor === v.target.value)?.referencia ?? null }))}>
              <option value="">Nenhuma</option>{opcoesVisuais.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}</select></label></div>
        </section>
        <section className="mx-impacto-secao"><h4>Rótulo do impacto</h4>
          <input aria-label="Rótulo do impacto" disabled={!editavel || ocupado} value={eixo.rotulo ?? ''} maxLength={500}
            onChange={v => mudar(editarImpacto(e.documento, componente, { rotulo: v.target.value }))} />
          <p className="mx-muted">A intenção da mudança, como aparece no cartão.</p>
        </section>
        {/* Como na proposta, o "+ Ligar" fica dentro da caixa, à direita: a origem do impacto se liga ali. */}
        <section className="mx-impacto-secao"><h4>Impactado por</h4>
          <div className="mx-impacto-linha mx-impacto-origens"><div className="mx-impacto-entradas">
            {entradas.length ? entradas.map(s => <div className="mx-impacto-entrada" key={s.relacao}><span className="mx-chip mx-chip-impacto">← {nome(s.origem)}</span><span>{rotuloDe(s.origem)}</span></div>)
              : <span>Nenhum: este impacto é a origem da alteração</span>}</div>
            {editavel && <button type="button" className="mx-link mx-impacto-ligar" disabled={ocupado}
              onClick={() => setNovaRelacao({ saida: false, outro: '', motivo: '', gatilho: '', propagacao: '', verificacao: '', layers: ligadas.map(l => l.layer) })}>+ Ligar</button>}</div>
        </section>
        <section className="mx-impacto-secao"><div className="mx-impacto-titulo"><h4>Próximos impactos</h4>
          {editavel && <button type="button" className="mx-link" disabled={ocupado} onClick={() => setNovaRelacao({ saida: true, outro: '', motivo: '', gatilho: eixo.rotulo ?? '', propagacao: '', verificacao: '', layers: [] })}>+ Impacto</button>}</div>
          {saidas.map(s => <div className="mx-impacto-linha" key={s.relacao}><span className="mx-chip mx-chip-impacto">→ {nome(s.destino)}</span><span>{rotuloDe(s.destino)}</span></div>)}
          {!saidas.length && <div className="mx-impacto-linha"><span className="mx-muted">Nenhum impacto seguinte</span></div>}
          {novaRelacao && <form className="mx-impacto-form" aria-label={novaRelacao.saida ? 'Novo impacto seguinte' : 'Ligar impacto de origem'} onSubmit={async ev => {
            ev.preventDefault();
            const r = novaRelacao;
            const origem = r.saida ? componente : r.outro, destino = r.saida ? r.outro : componente;
            if (!r.outro) { setErros(['Escolha o impacto a ligar.']); return; }
            setRelacionando(true);
            const falha = await relacionar({ origem, destino, layers: r.layers, gatilho: r.gatilho, motivo: r.motivo, propagacao: r.propagacao, verificacao: r.verificacao });
            setRelacionando(false);
            if (falha) setErros([falha]); else { setNovaRelacao(null); setErros([]); }
          }}>
            <label>{novaRelacao.saida ? 'Impacta' : 'Impactado por'}<select value={novaRelacao.outro} onChange={v => {
              const outro = v.target.value, cartaoDoOutro = desenho.cartoes.find(c => c.componente === outro);
              setNovaRelacao(r => r && { ...r, outro, propagacao: r.propagacao || (r.saida ? cartaoDoOutro?.rotulo ?? '' : eixo.rotulo ?? ''),
                gatilho: r.gatilho || (r.saida ? eixo.rotulo ?? '' : cartaoDoOutro?.rotulo ?? ''),
                layers: r.layers.length ? r.layers : (r.saida ? cartaoDoOutro?.layers.filter(l => l.estado === 'ligada').map(l => l.layer) ?? [] : ligadas.map(l => l.layer)) });
            }}><option value="">Escolha o componente</option>{outrosDoMapa.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
            <label>Por que existe este impacto?<input value={novaRelacao.motivo} onChange={v => setNovaRelacao(r => r && { ...r, motivo: v.target.value })} /></label>
            <div className="mx-columns mx-pair"><label>Propagar quando houver alteração em<input value={novaRelacao.gatilho} onChange={v => setNovaRelacao(r => r && { ...r, gatilho: v.target.value })} /></label>
              <label>Orientação de impacto<input value={novaRelacao.propagacao} onChange={v => setNovaRelacao(r => r && { ...r, propagacao: v.target.value })} /></label></div>
            <label>Como verificar<input value={novaRelacao.verificacao} onChange={v => setNovaRelacao(r => r && { ...r, verificacao: v.target.value })} /></label>
            <fieldset><legend>Layers do componente afetado</legend><div className="mx-actions">{(mapaAtual?.documento.mapa?.layers ?? []).map(l => <label className="mx-check" key={l.id}>
              <input type="checkbox" checked={novaRelacao.layers.includes(l.id)} onChange={v => setNovaRelacao(r => r && { ...r, layers: v.target.checked ? [...r.layers, l.id] : r.layers.filter(x => x !== l.id) })} />{l.nome}</label>)}</div></fieldset>
            <p className="mx-muted">A relação é gravada no mapa da aplicação (r{mapaAtual?.versao ?? 0} → r{(mapaAtual?.versao ?? 0) + 1}) ao ligar, e Cancelar não a desfaz; a seta entra na matriz com a revisão que você salvar, e a prontidão do disparo passa a pedir a cobertura dessa relação na matriz, que o Board ainda não edita.</p>
            <div className="mx-actions"><button type="button" onClick={() => setNovaRelacao(null)}>Cancelar ligação</button>
              <button type="submit" className="mx-outline-primary" disabled={relacionando}>{novaRelacao.saida ? 'Ligar impacto' : 'Ligar origem'}</button></div>
          </form>}
        </section>
      </div>
      <div>
        <section className="mx-impacto-secao"><div className="mx-impacto-titulo"><h4>Layers</h4>
          {editavel && <button type="button" className="mx-link" disabled={ocupado} onClick={() => setNovaLayer('')}>+ Layer</button>}</div>
          {cartao.layers.map(l => <div className={`mx-impacto-linha mx-impacto-layer-${l.estado}`} key={l.layer}>
            {/* A layer é laranja ligada ou não se aplica (a decisão está ao lado); só a sem decisão é tracejada. */}
            <span className={`mx-chip ${l.estado === 'sem-decisao' ? 'mx-chip-sem-decisao' : 'mx-chip-layer'}`}><i aria-hidden="true" />{l.nome}</span>
            <span className="mx-impacto-estado">{l.estado === 'ligada' ? <strong className="mx-impacto-ligada">Ligada</strong>
              : l.estado === 'nao-se-aplica' ? `Não se aplica · ${l.motivo}` : 'Sem decisão'}
              {l.estado === 'sem-decisao' && editavel && motivoPara !== l.layer && <button type="button" className="mx-link" disabled={ocupado} onClick={() => { setMotivoPara(l.layer); setMotivo(''); }}>Não se aplica…</button>}
              <input type="checkbox" aria-label={`Ligar ${l.nome}`} checked={l.estado === 'ligada'} disabled={!editavel || ocupado} onChange={v => {
                if (v.target.checked) { mudar(ligarLayer(e.documento, historico, componente, l.layer)); return; }
                const nova = !e.rascunho.base.matriz?.celulas.some(c => c.id === l.celula);
                if (nova) mudar(desligarLayerNova(e.documento, e.rascunho.base, componente, l.layer)); else { setMotivoPara(l.layer); setMotivo(''); }
              }} /></span>
            {motivoPara === l.layer && <div className="mx-impacto-motivo"><label>Motivo de não se aplicar {l.nome}<input value={motivo} onChange={v => setMotivo(v.target.value)} /></label>
              <div className="mx-actions"><button type="button" onClick={() => setMotivoPara('')}>Voltar</button>
                <button type="button" className="mx-outline-primary" disabled={!motivo.trim()} onClick={() => tentar(() => { mudar(naoSeAplica(e.documento, historico, componente, l.layer, motivo)); setMotivoPara(''); })}>Marcar não se aplica</button></div></div>}
          </div>)}
          {novaLayer !== null && <div className="mx-impacto-form"><label>Layer do mapa<select value={novaLayer} onChange={v => setNovaLayer(v.target.value)}>
            <option value="">Escolha a layer</option>{layersDoMapa.filter(l => !m.layers.some(x => x.id === l.id)).map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}</select></label>
            <div className="mx-actions"><button type="button" onClick={() => setNovaLayer(null)}>Cancelar</button>
              {/* O mesmo caminho do arraste da paleta: a layer de um mapa mais novo leva a matriz a essa revisão do mapa. */}
              <button type="button" className="mx-outline-primary" disabled={!novaLayer} onClick={() => { const l = layersDoMapa.find(x => x.id === novaLayer); if (l) mudar(ligarLayer(levarEixoDoMapa(e.documento, l, 'layers', mapas), historico, componente, l.id)); setNovaLayer(null); }}>Ligar layer</button></div></div>}
          {semResponsavel && editavel && <><label className="mx-impacto-responsavel">Responsável pelas layers sem dono<select value="" onChange={v => {
            const item = Number(v.target.value); if (item) mudar(definirResponsavel(e.documento, componente, { id: `item-${item}`, item }));
          }}><option value="">A definir</option>{itens.map(i => <option key={i.numero} value={i.numero}>Item {i.numero} · {i.titulo}</option>)}</select></label>
            <p className="mx-muted">Vale para a layer ligada e para a marcada não se aplica: a prontidão do disparo exige dono nas duas.</p></>}
          <p className="mx-muted">Layer sem decisão fica no cartão como “sem decisão” até ser ligada ou marcada Não se aplica com motivo.</p>
        </section>
        <section className="mx-impacto-secao"><div className="mx-impacto-titulo"><h4>Avaliações</h4>
          {editavel && <button type="button" className="mx-link" disabled={ocupado || !ligadas.length} onClick={() => setNovaAvaliacao({ ...avaliacoes[0], layers: ligadas.map(l => l.layer) })}>+ Avaliação</button>}</div>
          {cartao.avaliacoes.map(a => { const nova = a.obrigacoes.every(o => !salvas.has(o)); return <div className="mx-impacto-linha" key={a.obrigacoes.join()}>
            <span className={`mx-chip mx-chip-avaliacao${avaliacaoADefinir(a) ? ' mx-chip-a-definir' : ''}`}><i aria-hidden="true" />{textoDaAvaliacao(a)}</span>
            <span className="mx-impacto-chips">{a.layers.map(id => <span key={id} className="mx-chip mx-chip-layer mx-chip-curto">{cartao.layers.find(l => l.layer === id)?.nome ?? id}</span>)}
              {editavel && nova && !avaliacaoADefinir(a) && <button type="button" className="mx-link" aria-label={`Tirar ${textoDaAvaliacao(a)}`} onClick={() => mudar(removerAvaliacaoNova(e.documento, e.rascunho.base, a.obrigacoes))}>×</button>}</span></div>; })}
          {!cartao.avaliacoes.length && <div className="mx-impacto-linha"><span className="mx-muted">Nenhuma avaliação ligada</span></div>}
          {novaAvaliacao && <form className="mx-impacto-form" aria-label="Nova avaliação" onSubmit={ev => {
            ev.preventDefault();
            tentar(() => { mudar(adicionarAvaliacao(e.documento, e.rascunho.base, componente, novaAvaliacao, novaAvaliacao.layers)); setNovaAvaliacao(null); });
          }}>
            <label>Avaliação<input list="mx-avaliacoes-da-paleta" value={novaAvaliacao.texto} onChange={v => {
              const modelo = avaliacoes.find(a => a.texto === v.target.value);
              setNovaAvaliacao(a => a && (modelo ? { ...modelo, layers: a.layers } : { ...a, texto: v.target.value }));
            }} /></label>
            <datalist id="mx-avaliacoes-da-paleta">{avaliacoes.map(a => <option key={a.texto} value={a.texto} />)}</datalist>
            <label>Como validar<textarea value={novaAvaliacao.criterio} onChange={v => setNovaAvaliacao(a => a && { ...a, criterio: v.target.value })} /></label>
            <label>Evidência esperada<input value={novaAvaliacao.evidenciaEsperada} onChange={v => setNovaAvaliacao(a => a && { ...a, evidenciaEsperada: v.target.value })} /></label>
            <fieldset><legend>Vale para as layers</legend><div className="mx-actions">{ligadas.map(l => <label className="mx-check" key={l.layer}>
              <input type="checkbox" checked={novaAvaliacao.layers.includes(l.layer)} onChange={v => setNovaAvaliacao(a => a && { ...a, layers: v.target.checked ? [...a.layers, l.layer] : a.layers.filter(x => x !== l.layer) })} />{l.nome}</label>)}</div></fieldset>
            <div className="mx-actions"><button type="button" onClick={() => setNovaAvaliacao(null)}>Cancelar</button>
              <button type="submit" className="mx-outline-primary" disabled={!novaAvaliacao.layers.length}>Ligar avaliação</button></div>
          </form>}
        </section>
        <section className="mx-impacto-secao"><div className="mx-impacto-titulo"><h4>Artefato e evidência</h4>
          {editavel && <button type="button" className="mx-link" disabled={ocupado || !cartao.avaliacoes.length} onClick={() => setNovaEvidencia({ texto: '', tipo: '', avaliacao: 0 })}>+ Evidência</button>}</div>
          {cartao.avaliacoes.flatMap(a => [
            ...(a.evidenciaEsperada.trim() ? [<div className="mx-impacto-linha" key={`${a.obrigacoes.join()}-esperada`}><span className="mx-chip mx-chip-evidencia"><i aria-hidden="true" />{a.evidenciaEsperada}</span><span>prova a {textoDaAvaliacao(a)}</span></div>] : []),
            ...a.evidencias.map(x => <div className="mx-impacto-linha" key={`${a.obrigacoes.join()}-${x}`}><span className="mx-chip mx-chip-evidencia"><i aria-hidden="true" />{x}</span><span>entregue · {textoDaAvaliacao(a)}</span></div>),
          ])}
          {!cartao.avaliacoes.some(a => a.evidenciaEsperada.trim() || a.evidencias.length) && <div className="mx-impacto-linha"><span className="mx-muted">Nenhuma evidência definida</span></div>}
          {novaEvidencia && cartao.avaliacoes.length > 0 && <form className="mx-impacto-form" aria-label="Nova evidência" onSubmit={ev => {
            ev.preventDefault();
            const a = cartao.avaliacoes[novaEvidencia.avaliacao];
            tentar(() => { mudar(definirEvidencia(e.documento, a.obrigacoes, textoDaEvidencia(novaEvidencia.texto, novaEvidencia.tipo))); setNovaEvidencia(null); });
          }}>
            <div className="mx-columns mx-pair"><label>Evidência ou artefato<input list="mx-evidencias-da-paleta" value={novaEvidencia.texto} onChange={v => setNovaEvidencia(x => x && { ...x, texto: v.target.value })} /></label>
              <label>Tipo (opcional)<input list="mx-tipos-de-artefato" value={novaEvidencia.tipo} onChange={v => setNovaEvidencia(x => x && { ...x, tipo: v.target.value })} /></label></div>
            <datalist id="mx-evidencias-da-paleta">{evidencias.map(x => <option key={x} value={x} />)}</datalist>
            <datalist id="mx-tipos-de-artefato">{TIPOS_DE_ARTEFATO.map(x => <option key={x} value={x} />)}</datalist>
            <label>Prova a avaliação<select value={novaEvidencia.avaliacao} onChange={v => setNovaEvidencia(x => x && { ...x, avaliacao: Number(v.target.value) })}>
              {cartao.avaliacoes.map((a, i) => <option key={a.obrigacoes.join()} value={i}>{textoDaAvaliacao(a)}</option>)}</select></label>
            <p className="mx-muted">É a evidência esperada da avaliação: mudá-la torna obsoleto só o resultado dela.</p>
            <div className="mx-actions"><button type="button" onClick={() => setNovaEvidencia(null)}>Cancelar</button>
              <button type="submit" className="mx-outline-primary" disabled={!novaEvidencia.texto.trim()}>Definir evidência</button></div>
          </form>}
        </section>
      </div>
    </div>
  </DialogoMatrix>;
}
