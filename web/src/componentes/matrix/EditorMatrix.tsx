import { useEffect, useState } from 'react';
import type { CelulaMatrix, DocumentoMatrix, MatrizMatrix, RevisaoMatrix } from '../../api/matrix';
import type { Projeto } from '../../api/projetos';
import { useSessao } from '../../sessao';
import { RegistrosDaCelula } from './AvaliacaoDaMatrix';
import { CelulaDaMatrix } from './CelulaDaMatrix';
import { DesenhoDaMatrix } from './DesenhoDaMatrix';
import { DesenhoDoRecorte } from './DesenhoDoRecorte';
import { DialogoMatrix } from './DialogoMatrix';
import { EixosDaMatrix } from './EixosDaMatrix';
import { HistoricoDaMatrix, MapaDaMatrix } from './MapaDaMatrix';
import { ConflitoDaMatrix, FalhaDaMatrix, PreviaDaMatrix } from './RevisaoDaMatrix';
import { lerDesenho, mapaDaRevisao, posicoesEfetivas } from './desenho';
import {
  acaoDoEstado, celulasAlteradas, comoV2, estadoDaObrigacao, obrigacoesAtivasDa, pendentesDa, situacaoDaCelula, textoDa, tomDaAcao, ultimo, validarCelula,
} from './modelo';
import { useDesenhoMatrix } from './useDesenhoMatrix';
import { useEdicaoMatrix } from './useEdicaoMatrix';
import './Matrix.css';

export interface AlvoDoEditorMatrix {
  documento: DocumentoMatrix; historico: RevisaoMatrix[]; mapa: RevisaoMatrix[]; registros: RevisaoMatrix[];
  recorte?: string[]; responsavel?: string;
  autores?: Record<string, string>;
  minhasTasks?: string[];
}
export function EditorMatrix({ alvo, projeto, token, conta, editar, solicitar, visao = 'matriz', aplicacoes, selecionarAplicacao, aoRevisar }: {
  alvo: AlvoDoEditorMatrix; projeto?: Projeto; token: string; conta: string; editar: boolean; solicitar?: (motivo?: string) => void;
  visao?: string; aplicacoes?: { id: string; nome: string }[]; selecionarAplicacao?: (id: string) => void;
  aoRevisar?: (ativa: boolean) => void;
}) {
  const { sessao } = useSessao();
  const [historico, setHistorico] = useState(alvo.historico);
  const [registros, setRegistros] = useState(alvo.registros);
  useEffect(() => setRegistros(alvo.registros), [alvo.registros]);
  const [mapas, setMapas] = useState(alvo.mapa);
  const [vista, setVista] = useState(visao);
  useEffect(() => setVista(visao), [visao]);
  const [origemEmConsulta, setOrigemEmConsulta] = useState(false);
  const [celula, setCelula] = useState('');
  const [selecionada, setSelecionada] = useState('');
  const [componente, setComponente] = useState('');
  const [layer, setLayer] = useState('');
  const [eixos, setEixos] = useState<'componentes' | 'layers' | ''>('');
  const [filtro, setFiltro] = useState('');
  const [somenteMinhas, setSomenteMinhas] = useState(false);
  const [painelRevisao, setPainelRevisao] = useState(false);
  const [layerDaRevisao, setLayerDaRevisao] = useState('');
  const [pendentes, setPendentes] = useState(false);
  const [ocultarEsmaecidas, setOcultarEsmaecidas] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [novoComponente, setNovoComponente] = useState(0);
  // A visão da matriz a que o mapa volta: o desenho (padrão no projeto) ou a grade.
  const [vistaDaMatriz, setVistaDaMatriz] = useState(visao === 'desenho' ? 'desenho' : 'matriz');
  useEffect(() => { if (vista === 'desenho' || vista === 'matriz') setVistaDaMatriz(vista); }, [vista]);
  // O desenho da matriz (aplicação e id são os do alvo: o editor é recriado quando a matriz muda) vem antes da edição, que o usa ao salvar. Na task, o desenho do recorte é só leitura.
  const d = useDesenhoMatrix({ token, aplicacao: alvo.documento.aplicacao, matriz: alvo.documento.id, existe: historico.length > 0, ativo: vista === 'desenho' });
  const e = useEdicaoMatrix({ documento: alvo.documento, versao: ultimo(historico)?.versao ?? 0, token, conta,
    // (projeto visual · item 9) O mapa gravado junto com a matriz pelo Salvar mapa e matriz entra no histórico do mapa.
    aoSalvarMapa: r => setMapas(h => [...h, r]),
    aoSalvar: r => {
      setHistorico(h => [...h, r]); setCelula(''); setPainelRevisao(false); setAviso(`Revisão r${r.versao} salva e disponível às tasks afetadas. Histórico anterior preservado.`);
      // As posições do desenho vão depois da revisão: o documento de desenho só aceita os componentes da revisão atual da matriz.
      if (!alvo.recorte && d.pendente && r.documento.matriz) {
        const lido = lerDesenho({ documento: r.documento, versao: r.versao, mapa: mapaDaRevisao(mapas, r.documento.matriz.revisaoDoMapa), desenho: d.atual, registros, historico: [...historico, r] });
        void d.salvar(lido.cartoes.map(c => c.componente), posicoesEfetivas(lido, d.rascunho)).then(x => {
          if (x) setAviso(`Revisão r${r.versao} salva e disponível às tasks afetadas; posições no desenho r${x.versao}. Histórico anterior preservado.`);
        });
      }
    } });
  useEffect(() => { if (e.previa) setPainelRevisao(true); }, [e.previa]);
  const emRevisao = !!e.previa || painelRevisao;
  const naMatriz = vista === 'matriz' || vista === 'desenho';
  useEffect(() => { aoRevisar?.(emRevisao && (vista === 'matriz' || vista === 'desenho')); return () => aoRevisar?.(false); }, [aoRevisar, emRevisao, vista]);
  const m = e.documento.matriz;
  const layerEditada = m?.layers.find(l => l.id === layerDaRevisao) ?? m?.layers[0];
  const mapa = ultimo(mapas);
  const modificar = (matriz: MatrizMatrix) => e.mudar({ ...e.documento, matriz });
  const noRecorte = (c: CelulaMatrix) => !alvo.recorte || alvo.recorte.includes(c.id);
  const podeEditar = editar && !e.ocupado;
  const minhasTasks = alvo.responsavel ? [alvo.responsavel] : alvo.minhasTasks ?? [];
  /** As células da task em destaque: o recorte vinculado, ou, na visão do projeto, as das tasks das suas máquinas. Sem nenhuma, nada se esmaece. */
  const destaque = alvo.recorte ? new Set(alvo.recorte)
    : m && minhasTasks.length ? new Set(m.celulas.filter(c => c.responsaveis.some(r => minhasTasks.includes(r.id))).map(c => c.id)) : null;
  const sua = (c: CelulaMatrix) => !!destaque?.has(c.id);
  const esmaecida = (c: CelulaMatrix) => !!destaque && !destaque.has(c.id);
  const pendente = (c: CelulaMatrix) => c.aplicavel && pendentesDa(c, registros, historico).length > 0;
  const visivel = (c: CelulaMatrix) => (!filtro || c.responsaveis.some(r => r.id === filtro)) &&
    (!somenteMinhas || c.responsaveis.some(r => minhasTasks.includes(r.id))) && (!pendentes || pendente(c)) && !(ocultarEsmaecidas && esmaecida(c));
  const responsaveis = [...new Map((m?.celulas ?? []).flatMap(c => c.responsaveis).map(r => [r.id, r])).values()];
  const itemNome = (id: string, item: number | null) => item ? `Item ${item} · ${projeto?.itens.find(i => i.numero === item)?.titulo ?? id}` : id;
  const componenteAtual = componente || m?.componentes[0]?.id;
  const moveis = m?.celulas.filter(c => c.componente === componenteAtual && (!layer || c.layer === layer) && visivel(c)) ?? [];
  const selecionadaAtual = moveis.find(c => c.id === selecionada) ?? moveis[0];
  const selecionadaDaGrade = m?.celulas.find(c => c.id === selecionada && visivel(c)) ?? m?.celulas.find(visivel);
  const navegaveis = alvo.recorte ? (m?.celulas ?? []).filter(c => alvo.recorte!.includes(c.id)).map(c => c.id) : (m?.celulas ?? []).map(c => c.id);
  /** A célula nasce na forma do documento: no contrato 2 já com a ".1" explícita, sem o parágrafo legado do campo v1. */
  function novaCelula(componente: string, layer: string) {
    if (!m || !podeEditar || alvo.recorte) return;
    // Reintrodução do mesmo par usa o ID histórico, como exige matrix-v1.
    const antiga = historico.flatMap(r => r.documento.matriz?.celulas ?? []).find(c => c.componente === componente && c.layer === layer);
    const base: CelulaMatrix = antiga ?? { id: `imp-${crypto.randomUUID()}`, componente, layer, obrigacao: 'alterar', aplicavel: true,
      justificativa: '', origem: 'Edição manual no Page', responsaveis: [], criterio: '', evidenciaEsperada: '' };
    const c = e.documento.contrato < 2 ? base : comoV2(base);
    modificar({ ...m, celulas: [...m.celulas, c] }); setCelula(c.id);
  }
  const revisar = () => {
    const falha = m?.celulas.map(validarCelula).find(Boolean);
    setErro(falha || ''); if (!falha) void e.revisar();
  };
  /** O rótulo da célula pela ação e as suas obrigações em linhas (até três; o resto como "+N mais", na íntegra no diálogo). */
  const celulaVista = (c: CelulaMatrix, movel = false) => {
    const s = situacaoDaCelula(c, registros, historico, sessao?.login ?? ''), ativas = obrigacoesAtivasDa(c);
    return <button className={`mx-cell${sua(c) ? ' mx-sua' : ''}${esmaecida(c) ? ' mx-esmaecida' : ''}${movel && selecionadaAtual?.id === c.id ? ' mx-selecionada' : ''}`}
    onClick={() => { setSelecionada(c.id); if (!movel) setCelula(c.id); }} aria-label={`${m?.componentes.find(x => x.id === c.componente)?.nome} × ${m?.layers.find(x => x.id === c.layer)?.nome} · ${c.id}`}>
    <span className={`mx-estado mx-tom-${tomDaAcao(s.acao)}`}><i className="mx-dot" aria-hidden="true" />{s.rotulo}</span>
    {ativas.length === 1 ? <strong>{textoDa(ativas[0]) || 'Definir obrigação'}</strong> : ativas.length ? <ul className="mx-obrigacoes">
      {ativas.slice(0, 3).map(o => <li key={o.id} className={`mx-tom-${tomDaAcao(acaoDoEstado(estadoDaObrigacao(c, o.id, registros, historico)))}`}>
        <i className="mx-dot" aria-hidden="true" />{textoDa(o)}</li>)}
      {ativas.length > 3 && <li className="mx-obrigacoes-mais">+{ativas.length - 3} mais</li>}</ul> : <strong>Definir obrigação</strong>}
    <small>{c.responsaveis.map(r => itemNome(r.id, r.item).length > 24 && r.item ? `Item ${r.item}` : itemNome(r.id, r.item)).join(', ') || 'Sem responsável'}</small></button>;
  };

  /** As visões da aba Impactos do projeto: o desenho (padrão), a grade de hoje, o mapa da aplicação e o histórico. */
  const visoes = <nav className="mx-segmentos mx-desenho-visoes" aria-label="Visões de Impactos">
    {(['desenho', 'matriz', 'mapa', 'historico'] as const).map(v => <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)}>
      {v === 'desenho' ? 'Desenho' : v === 'matriz' ? 'Grade' : v === 'mapa' ? 'Mapa da aplicação ↗' : 'Histórico'}</button>)}</nav>;
  /** (projeto visual · item 9) As visões da aba Impactos da task: o desenho do recorte (só leitura), a grade e o histórico. */
  const visoesDoRecorte = <nav className="mx-segmentos mx-desenho-visoes" aria-label="Visões de Impactos">
    {(['desenho', 'matriz', 'historico'] as const).map(v => <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)}>
      {v === 'desenho' ? 'Desenho' : v === 'matriz' ? 'Grade' : 'Histórico'}</button>)}</nav>;
  const desenhoEditavel = podeEditar && d.recurso === 'disponivel';
  return <section className="mx" aria-label={alvo.recorte ? 'Impactos da task' : 'Impactos do projeto'}>
    {vista !== 'mapa' && !emRevisao && <><header className={`mx-heading${vista === 'desenho' ? ' mx-heading-desenho' : ''}`}><div><h3>{alvo.recorte ? 'Impactos da task · recorte' : 'Matriz deste projeto'}</h3>
      <p>{alvo.recorte ? (vista === 'desenho' ? 'Os cartões das células desta task e os vizinhos a que uma seta os liga, só leitura; o desenho se edita em Impactos do projeto.'
        : 'Edite as células atribuídas; as demais tasks aparecem sempre como dependências.') : vista === 'desenho'
        ? 'Cada cartão é um componente impactado, com a intenção da mudança, as layers e as avaliações que provam o impacto.' : 'Defina o que cada task deve entregar e como isso será avaliado.'}</p></div><div className="mx-actions">
      {!alvo.recorte && <><button disabled={vista === 'desenho' ? !desenhoEditavel || !m : !podeEditar}
        onClick={() => vista === 'desenho' ? setNovoComponente(n => n + 1) : setEixos(eixos === 'componentes' ? '' : 'componentes')}>+ Componente</button>
        <button disabled={!podeEditar} onClick={() => setEixos(eixos === 'layers' ? '' : 'layers')}>Layers</button></>}
      {solicitar && <button onClick={() => solicitar()}>✦ Preencher com Orquestrador</button>}<span className="mx-badge">r{e.versao} · {editar ? 'Editor' : 'Leitor'}</span></div></header>
    {vista !== 'desenho' && <div className="mx-app"><strong>Aplicação {mapa?.documento.mapa?.nome ?? e.documento.aplicacao} · demanda {projeto?.nome ?? e.documento.id}</strong>
      <small>Outra aplicação da equipe mantém seu próprio mapa e suas próprias obrigações.</small></div>}
    {alvo.recorte ? <div className="mx-desenho-barra">{visoesDoRecorte}</div> : vista !== 'desenho' && <div className="mx-desenho-barra">{visoes}</div>}</>}
    {aviso && <p role="status" className="mx-nota">{aviso}</p>}
    {!editar && <div className="mx-nota"><p role="status">Somente leitura · edição exige editor ou dono.</p>{solicitar && <button onClick={() => solicitar('Solicitar acesso de editor à definição da Matrix')}>Solicitar acesso</button>}</div>}
    <FalhaDaMatrix edicao={e} solicitar={solicitar} />
    {vista === 'mapa' && mapa && <MapaDaMatrix key={`${mapa.documento.aplicacao}-${mapa.versao}`} documento={mapa.documento} versao={mapa.versao} token={token} conta={conta} editar={editar}
      matriz={m ?? null} aplicacoes={aplicacoes} selecionarAplicacao={selecionarAplicacao} voltar={() => setVista(vistaDaMatriz)} historico={() => setVista('historico')}
      aoSalvar={r => { setMapas(h => [...h, r]); setAviso(`Revisão r${r.versao} do mapa salva. As obrigações da demanda foram preservadas.`); }} preparar={nova => {
        const antigas = historico.flatMap(r => r.documento.matriz?.celulas ?? []);
        // No contrato 2 as células vindas do mapa já nascem com a ".1" explícita: é a primeira revisão da demanda que grava o id estável.
        modificar({ ...nova, celulas: nova.celulas.map(c => {
          const n: CelulaMatrix = { ...c, id: antigas.find(a => a.componente === c.componente && a.layer === c.layer)?.id ?? c.id };
          return e.documento.contrato < 2 ? n : comoV2(n);
        }) });
        setVista('matriz'); setAviso('Prévia preparada. Defina responsáveis e revise cada nova célula antes de salvar.');
      }} />}
    {vista === 'historico' && <div className="mx-review-grid"><HistoricoDaMatrix historico={historico} autores={alvo.autores} registros={registros} /><HistoricoDaMatrix historico={mapas} autores={alvo.autores} /></div>}
    {vista === 'entregas' && <section><h3>Evidências e avaliações da demanda</h3>{!registros.length && <p>Ainda sem comprovação registrada.</p>}
      {[...new Set(registros.flatMap(r => r.documento.registro ? [r.documento.registro.celula] : []))].flatMap(id => {
        const c = m?.celulas.find(x => x.id === id);
        return c ? [<article className="mx-card" key={id}><h4>{id}</h4>
          <RegistrosDaCelula tipo="implementacao" celula={c} registros={registros} historico={historico} autores={alvo.autores} login={sessao?.login ?? ''} />
          <RegistrosDaCelula tipo="avaliacao" celula={c} registros={registros} historico={historico} autores={alvo.autores} login={sessao?.login ?? ''} /></article>] : [];
      })}</section>}
    {naMatriz && (e.conflito ? <ConflitoDaMatrix edicao={e} /> : emRevisao ? <section className="mx-review"><header className="mx-heading"><div><h3>Revisar alterações antes de salvar</h3>
      <p>{e.previa ? (e.previaDoMapa ? `Mapa da aplicação r${e.rascunho.mapa?.versaoEsperada ?? 0} → r${e.previaDoMapa.versao} e matriz do projeto r${e.versao} → r${e.previa.revisao.versao}`
        : `Matriz do projeto r${e.versao} → r${e.previa.revisao.versao}`) : 'Alterações pendentes de nova revisão'} · nenhuma publicação ou integração.</p></div><span className="mx-badge">{editar ? 'Editor' : 'Leitor'}</span></header><div className="mx-review-grid">
      {e.previa ? <PreviaDaMatrix edicao={e} cabecalho={false} voltar={() => { e.voltar(); setPainelRevisao(false); }} /> :
        <section className="mx-card"><h3>Resumo da revisão</h3><p role="status">Eixos alterados. Confira novamente as células e tasks afetadas antes de salvar.</p>
          <button onClick={() => { setPainelRevisao(false); e.voltar(); }}>Voltar à edição</button><button className="mx-primary" disabled={!podeEditar} onClick={revisar}>Revisar eixos alterados</button></section>}
      <HistoricoDaMatrix historico={historico} autores={alvo.autores} registros={registros} celulas={e.previa?.mudancas.celulas} />
      {/* (projeto visual · item 9) Com o mapa no rascunho, a revisão que o Salvar mapa e matriz vai gravar dele aparece ao lado do histórico da matriz. */}
      {e.previaDoMapa && <HistoricoDaMatrix historico={[...mapas, e.previaDoMapa]} autores={alvo.autores} />}
      <section className="mx-card"><h3>Editar componentes e layers</h3><p>Eixos configuráveis desta aplicação; nenhuma layer é fixa no modelo.</p>
        <div className="mx-chips">{m?.componentes.map(c => <span key={c.id}>{c.nome}</span>)}<button disabled={!podeEditar || !!alvo.recorte} onClick={() => setEixos('componentes')}>+ Componente</button></div>
        <div className="mx-chips">{m?.layers.map(l => <button key={l.id} aria-pressed={layerEditada?.id === l.id} onClick={() => setLayerDaRevisao(l.id)}>{l.nome}</button>)}<button disabled={!podeEditar || !!alvo.recorte} onClick={() => setEixos('layers')}>+ Layer</button></div>
        {m && layerEditada && <label>Nome da layer<input disabled={!podeEditar || !!alvo.recorte} value={layerEditada.nome} onChange={v => modificar({ ...m, layers: m.layers.map(l => l.id === layerEditada.id ? { ...l, nome: v.target.value } : l) })} /></label>}
        {m && eixos && <EixosDaMatrix titulo={eixos === 'componentes' ? 'Componentes' : 'Layers'} eixos={m[eixos]} desabilitado={!podeEditar || !!alvo.recorte}
          mudar={lista => modificar({ ...m, [eixos]: lista, celulas: m.celulas.filter(c => lista.some(x => x.id === (eixos === 'componentes' ? c.componente : c.layer))) })} />}
        {e.previa && <button disabled={!podeEditar || !!alvo.recorte} onClick={() => void e.revisar()}>Revisar eixos alterados</button>}<p>Desativar preserva o histórico e exige revisão das células e tasks afetadas.</p></section>
      <section className="mx-card"><h3>Definição ≠ comprovação</h3><p>Definição r{e.versao} · recorte {alvo.responsavel ?? 'do projeto'}.</p>
        <p>Implementador: atendimento e evidências. Avaliador: resultado e justificativa, revisão do recorte e SHAs conferidos. Desenvolvedor: aceite com motivo do resultado parcial ou não atendido.</p><p>Uma edição da definição não reescreve o resultado registrado.</p>
        <button onClick={() => setVista('entregas')}>Consultar comprovação</button></section></div></section> : vista === 'desenho' ? <>
      {!m ? <><div className="mx-desenho-barra">{visoes}</div><p>Nenhuma matriz preparada. Abra o mapa da aplicação para selecionar os impactos da demanda.</p></>
        : alvo.recorte ? <DesenhoDoRecorte desenho={d} documento={e.documento} versao={e.versao} mapa={mapaDaRevisao(mapas, m.revisaoDoMapa)} registros={registros}
          historico={historico} celulas={alvo.recorte} mostrarVizinhos={!ocultarEsmaecidas} alternarVizinhos={() => setOcultarEsmaecidas(v => !v)} />
        : <DesenhoDaMatrix edicao={e} desenho={d} mapas={mapas} registros={registros} historico={historico} editar={editar} token={token} login={sessao?.login ?? ''}
          projeto={projeto?.slug || e.documento.projeto || e.documento.id} aplicacao={mapa?.documento.mapa?.nome ?? e.documento.aplicacao}
          repositorios={projeto?.repositorios ?? mapa?.documento.mapa?.repositorios ?? []} itens={projeto?.itens ?? []} navegacao={visoes} novoComponente={novoComponente}
          abrirMapa={() => setVista('mapa')} />}
      {m && eixos && <EixosDaMatrix titulo={eixos === 'componentes' ? 'Componentes' : 'Layers'} eixos={m[eixos]} desabilitado={!podeEditar}
        mudar={lista => modificar({ ...m, [eixos]: lista, celulas: m.celulas.filter(c => lista.some(x => x.id === (eixos === 'componentes' ? c.componente : c.layer))) })} />}
    </> : <>
      {!m ? <p>Nenhuma matriz preparada. Abra o mapa da aplicação para selecionar os impactos da demanda.</p> : <>
        {alvo.recorte?.length === 0 && <section className="mx-card" aria-label="Recorte sem obrigações"><h3>Nenhuma obrigação atribuída a esta task</h3>
          <p>O recorte está vinculado e carregado. As obrigações das demais tasks permanecem em consulta.</p>
          <button onClick={() => { setFiltro(''); setSomenteMinhas(false); setPendentes(false); }}>Consultar dependências</button>
          {solicitar && <button onClick={() => solicitar('Solicitar revisão do recorte vinculado sem obrigações atribuídas')}>Pedir revisão do recorte</button>}</section>}
        <div className="mx-actions mx-filters"><label>Tasks<select value={filtro} onChange={v => { setFiltro(v.target.value); setSomenteMinhas(false); }}><option value="">Todas as tasks</option>
          {responsaveis.map(r => <option key={r.id} value={r.id}>{itemNome(r.id, r.item)}</option>)}</select></label>
          <button aria-pressed={somenteMinhas} onClick={() => {
            if (!minhasTasks.length) { setAviso('Nenhuma task desta matriz está vinculada às suas máquinas. Abra a task no Board para consultar seu recorte.'); return; }
            setFiltro(''); setSomenteMinhas(v => !v);
          }}>Minha task</button>
          <label className="mx-check"><input type="checkbox" checked={pendentes} onChange={v => setPendentes(v.target.checked)} />Pendentes {m.celulas.filter(noRecorte).reduce((n, c) => n + pendentesDa(c, registros, historico).length, 0)}</label>
          <span className="mx-badge">Sem responsável {m.celulas.filter(c => !c.responsaveis.length).length}</span>
        </div>
        <div className="mx-grade"><table><caption className="mx-sr">Componentes × layers · revisão {e.versao}</caption><thead><tr><th>Componente</th>{m.layers.map(l => <th scope="col" key={l.id}>{l.nome}</th>)}</tr></thead>
          <tbody>{m.componentes.map(c => <tr key={c.id}><th scope="row">{c.nome}<small title={c.orientacao}>{!alvo.recorte ? <button className="mx-orientacao" onClick={() => setVista('mapa')}>Ver orientação ↗</button> : 'Orientação de origem'}</small></th>{m.layers.map(l => {
            const cell = m.celulas.find(x => x.componente === c.id && x.layer === l.id);
            if (ocultarEsmaecidas && (!cell || esmaecida(cell))) return <td key={l.id} className="mx-fora" aria-hidden="true" />;
            return <td key={l.id}>{cell ? visivel(cell) && celulaVista(cell) : <button className={`mx-cell mx-empty${destaque ? ' mx-esmaecida' : ''}`} disabled={!podeEditar || !!alvo.recorte} onClick={() => novaCelula(c.id, l.id)}>○ Não analisada{alvo.recorte ? ' · fora do recorte' : ' · definir'}</button>}</td>;
          })}</tr>)}</tbody></table></div>
        <div className="mx-lista"><div className="mx-actions"><label>Componente<select value={componenteAtual} onChange={v => setComponente(v.target.value)}>
          {m.componentes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
          <label>Layer<select value={layer} onChange={v => setLayer(v.target.value)}><option value="">Todas as layers</option>{m.layers.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}</select></label></div>
          {m.layers.filter(l => !layer || l.id === layer).map(l => { const c = m.celulas.find(x => x.componente === componenteAtual && x.layer === l.id);
            if (ocultarEsmaecidas && (!c || esmaecida(c))) return null;
            return <div className="mx-mobile-cell mx-card" key={l.id}><strong>{l.nome}</strong>{c ? visivel(c) && celulaVista(c, true) :
              <button className={`mx-cell mx-empty${destaque ? ' mx-esmaecida' : ''}`} disabled={!podeEditar || !!alvo.recorte} onClick={() => novaCelula(componenteAtual!, l.id)}>○ Não analisada{alvo.recorte ? ' · fora do recorte' : ' · definir'}</button>}</div>; })}
          {selecionadaAtual && <section className="mx-card mx-cell-summary"><small>EDITAR CÉLULA · {selecionadaAtual.id}</small>
            <h3>{m.componentes.find(c => c.id === selecionadaAtual.componente)?.nome} × {m.layers.find(l => l.id === selecionadaAtual.layer)?.nome}</h3>
            <p>{selecionadaAtual.responsaveis.map(r => itemNome(r.id, r.item)).join(', ') || 'Responsável a definir'}</p>
            <p className="mx-alerta">Esta edição vale somente para esta demanda. O mapa da aplicação permanece como referência.</p>
            <label>Obrigações<span className="mx-value">{obrigacoesAtivasDa(selecionadaAtual).map(textoDa).join('\n') || 'Definir obrigação'}</span></label>
            <div className="mx-columns mx-pair"><label>Aplicabilidade<span className="mx-value">{selecionadaAtual.aplicavel ? 'Obrigatório' : 'Não se aplica'}</span></label>
              <label>Responsável<span className="mx-value">{selecionadaAtual.responsaveis.map(r => itemNome(r.id, r.item)).join(', ') || 'A definir'}</span></label></div>
            <label>Como validar<span className="mx-value">{obrigacoesAtivasDa(selecionadaAtual).map(o => o.criterio).join('\n')}</span></label>
            <button className="mx-primary" onClick={() => setCelula(selecionadaAtual.id)}>Abrir editor completo →</button>
          </section>}
        </div>
        {!m.celulas.filter(visivel).length && <p role="status">Nenhuma célula neste filtro.</p>}
        {destaque && <div className="mx-destaque" role="status"><p>Suas células: {m.celulas.filter(c => destaque.has(c.id)).length}, com a barra azul. As esmaecidas são de outras tasks e servem só de consulta.</p>
          <button aria-pressed={ocultarEsmaecidas} onClick={() => setOcultarEsmaecidas(v => !v)}>{ocultarEsmaecidas ? 'Mostrar esmaecidas' : 'Ocultar esmaecidas'}</button></div>}
        <p className="mx-legenda">{(['Conferido', 'Aceito por você', 'Aceito', 'Falta avaliar', 'Falta implementar', 'Aceitar ou avaliar', 'Não analisada', 'Não se aplica'] as const).map(acao =>
          <span key={acao} className={`mx-tom-${tomDaAcao(acao)}`}><i className="mx-dot" aria-hidden="true" />{acao}</span>)}</p>
        <p className="mx-muted">{m.celulas.filter(c => c.aplicavel).length} aplicáveis · {m.componentes.length * m.layers.length - m.celulas.length} sem análise · revisão {e.versao}
          {alvo.recorte && ` · ${alvo.recorte.length} célula(s) atribuída(s); demais em consulta`}</p>
        {eixos && !alvo.recorte && <EixosDaMatrix titulo={eixos === 'componentes' ? 'Componentes' : 'Layers'} eixos={m[eixos]} desabilitado={!podeEditar}
          mudar={lista => modificar({ ...m, [eixos]: lista, celulas: m.celulas.filter(c => lista.some(x => x.id === (eixos === 'componentes' ? c.componente : c.layer))) })} />}
        {erro && <p role="alert" className="mx-alerta">{erro}</p>}
        <div className="mx-actions">{e.alterado && <span>{celulasAlteradas(e.rascunho.base.matriz, m).length} célula(s) alterada(s) · rascunho preservado</span>}
          {e.alterado && <button disabled={!podeEditar} onClick={revisar}>Revisar alterações e salvar →</button>}
          {selecionadaDaGrade && <button className="mx-primary" onClick={() => setCelula(selecionadaDaGrade.id)}>{podeEditar && noRecorte(selecionadaDaGrade) ? 'Editar' : 'Consultar'} {selecionadaDaGrade.id.toUpperCase()} →</button>}</div>
      </>}
      <p className="mx-nota">Uma definição compartilhada, uma responsabilidade por célula. Cada task recebe seu recorte. Envio, PR, integração e publicação mantêm seus portões.</p>
    </>)}
    {celula && m?.celulas.some(c => c.id === celula) && <CelulaDaMatrix key={celula} id={celula} edicao={e} token={token} editar={editar} itens={projeto?.itens ?? []}
      registros={registros} historico={historico} fechar={() => setCelula('')} recorte={alvo.recorte} solicitar={solicitar} aplicacao={mapa?.documento.mapa?.nome}
      autores={alvo.autores} login={sessao?.login ?? ''} aoAceitar={setRegistros} navegacao={{ ids: navegaveis, ir: setCelula }} consultarOrigem={() => { setCelula(''); if (alvo.recorte) setOrigemEmConsulta(true); else setVista('mapa'); }} />}
    {origemEmConsulta && mapa && <DialogoMatrix titulo="Mapa da aplicação · consulta da origem" fechar={() => setOrigemEmConsulta(false)}>
      <MapaDaMatrix documento={mapa.documento} versao={mapa.versao} token={token} conta={conta} editar={false} matriz={m ?? null} aoSalvar={() => {}} preparar={() => {}} />
    </DialogoMatrix>}
  </section>;
}
