import { useEffect, useState } from 'react';
import type { CelulaMatrix, ObrigacaoDaCelulaMatrix, RevisaoMatrix } from '../../api/matrix';
import type { ItemDoProjeto } from '../../api/projetos';
import { DialogoMatrix } from './DialogoMatrix';
import { ObrigacoesDaCelula, RegistrosDaCelula } from './AvaliacaoDaMatrix';
import { ConflitoDaMatrix, FalhaDaMatrix, PreviaDaMatrix } from './RevisaoDaMatrix';
import {
  celulasAlteradas, comContexto, comCriterio, comEvidenciaEsperada, comTextoDaObrigacao, comoV2, contextoDa, criterioDa,
  evidenciaEsperadaDa, exportarRascunho, normalizar, obrigacoesDa, obrigacoesEditadas, pendentesDa, plural, proximoIdDeObrigacao, textoDa, validarCelula,
} from './modelo';
import type { EdicaoDaMatrix } from './useEdicaoMatrix';

export interface NavegacaoDaCelula { ids: string[]; ir: (id: string) => void }
const hoje = () => new Date().toISOString().slice(0, 10);

export function CelulaDaMatrix({ id, edicao: e, token, editar, itens, registros, historico, fechar, recorte, solicitar, consultarOrigem, aplicacao, autores, login = '', navegacao, aoAceitar }: {
  id: string; edicao: EdicaoDaMatrix; token: string; editar: boolean; itens: ItemDoProjeto[]; registros: RevisaoMatrix[];
  historico: RevisaoMatrix[]; fechar: () => void; recorte?: string[]; solicitar?: (motivo?: string) => void; consultarOrigem?: () => void;
  aplicacao?: string; autores?: Record<string, string>; login?: string; navegacao?: NavegacaoDaCelula; aoAceitar?: (registros: RevisaoMatrix[]) => void;
}) {
  const [aba, setAba] = useState('definicao');
  const [erro, setErro] = useState('');
  const [acrescentando, setAcrescentando] = useState(false);
  const [nova, setNova] = useState({ texto: '', criterio: '', evidenciaEsperada: '' });
  const [desativando, setDesativando] = useState('');
  const [motivoDaDesativacao, setMotivoDaDesativacao] = useState('');
  useEffect(() => { if (e.previa) fechar(); }, [e.previa, fechar]);
  const m = e.documento.matriz!, c = m.celulas.find(c => c.id === id)!;
  const obr = obrigacoesDa(c);
  const permitido = editar && (!recorte || recorte.includes(id));
  const ocupado = e.ocupado || !!e.conflito || !!e.previa;
  const pendentes = pendentesDa(c, registros, historico).length;
  const mudar = (parcial: Partial<CelulaMatrix>) => {
    if (!permitido) return;
    e.mudar({ ...e.documento, matriz: { ...m, celulas: m.celulas.map(x => x.id === id ? { ...x, ...parcial } : x) } });
  };
  /** Muda as obrigações da célula: o documento passa ao contrato 2 (cada célula com as suas obrigações, a ".1" preservada byte a byte). */
  const mudarObrigacoes = (obrigacoes: ObrigacaoDaCelulaMatrix[]) => {
    if (!permitido) return;
    e.mudar(normalizar({ ...e.documento, contrato: 2, matriz: { ...m, celulas: m.celulas.map(x => x.id === id ? { ...comoV2(x), obrigacoes } : x) } }));
    setErro('');
  };
  const salvas = obrigacoesDa(e.rascunho.base.matriz?.celulas.find(x => x.id === id) ?? c).map(o => o.id);
  const titulo = `${m.componentes.find(x => x.id === c.componente)?.nome} × ${m.layers.find(x => x.id === c.layer)?.nome}`;
  const alteradas = celulasAlteradas(e.rascunho.base.matriz, m), editadas = obrigacoesEditadas(e.rascunho.base.matriz, m);
  const tasks = [...new Set([...(e.rascunho.base.matriz?.celulas ?? []), ...m.celulas].filter(x => alteradas.includes(x.id)).flatMap(x => x.responsaveis.map(r => r.item ? `Item ${r.item}` : r.id)))];
  const task = c.responsaveis.map(r => r.item ? `Item ${r.item} · ${itens.find(i => i.numero === r.item)?.titulo ?? r.id}` : r.id).join(', ') || 'Responsável a definir';
  const nomeDe = (celulaId: string) => { const x = m.celulas.find(c => c.id === celulaId); return x ? `${m.componentes.find(y => y.id === x.componente)?.nome} × ${m.layers.find(y => y.id === x.layer)?.nome}` : celulaId; };
  const posicao = navegacao ? navegacao.ids.indexOf(id) : -1;
  const anterior = posicao > 0 ? navegacao!.ids[posicao - 1] : '', proxima = navegacao && posicao >= 0 && posicao < navegacao.ids.length - 1 ? navegacao.ids[posicao + 1] : '';
  const nav = navegacao && navegacao.ids.length > 1 && posicao >= 0 ? <nav className="mx-navegacao" aria-label="Células da task">
    <button type="button" className="mx-link" disabled={!anterior} onClick={() => navegacao.ir(anterior)}>‹ {anterior ? nomeDe(anterior) : ''}</button>
    <span>{posicao + 1} de {navegacao.ids.length} células{recorte ? ' da sua task' : ''}</span>
    <button type="button" className="mx-link" disabled={!proxima} onClick={() => navegacao.ir(proxima)}>{proxima ? nomeDe(proxima) : ''} ›</button>
  </nav> : null;
  return <DialogoMatrix classe={`mx-cell-editor${e.conflito ? ' mx-conflict-editor' : ''}`} rotulo={e.conflito ? `CONFLITO · ${id.toUpperCase()}` : recorte ? 'IMPACTOS DA TASK · RECORTE' : `EDITAR CÉLULA · ${id.toUpperCase()}`} titulo={e.conflito ? 'Conflito de edição' : titulo}
    contexto={!e.conflito && <><strong>{e.documento.projeto || e.documento.id} / {task}</strong><span>Aplicação {aplicacao ?? e.documento.aplicacao} · r{e.versao}</span></>} fechar={fechar} rodape={<><div className="mx-change-summary">
      <strong>{plural(editadas, 'obrigação alterada', 'obrigações alteradas')} · {plural(alteradas.length, 'célula alterada', 'células alteradas')}{tasks.length > 0 && ` · afeta ${tasks.join(', ')}`}</strong>
      <small>{e.alterado ? 'Revisar alterações antes de salvar e distribuir às tasks responsáveis.' : `${id} · definição r${e.versao} · nenhuma alteração`}</small></div>
    <div className="mx-actions"><button onClick={fechar}>Fechar</button>{e.conflito && <><button onClick={() => exportarRascunho(e.rascunho)}>Exportar rascunho</button>
      <button className="mx-primary" onClick={e.reaplicarRevisao}>Reaplicar e revisar</button></>}{permitido && !e.previa && !e.conflito &&
      <button className="mx-primary" disabled={ocupado || !e.alterado} onClick={() => {
        const falha = m.celulas.map(validarCelula).find(Boolean); setErro(falha || ''); if (!falha) void e.revisar();
      }}>Revisar e salvar →</button>}</div></>}>
    <FalhaDaMatrix edicao={e} solicitar={solicitar} />
    {e.conflito ? <ConflitoDaMatrix edicao={e} acoesNoRodape /> : e.previa ? <PreviaDaMatrix edicao={e} /> : <>
      <div className="mx-columns"><div>
        <p className="mx-alerta">{recorte ? 'Somente as células atribuídas a esta task podem ser editadas. Dependências ficam em consulta.' : 'Esta edição vale somente para esta demanda. O mapa da aplicação permanece como referência.'}</p>
        {!permitido && <p role="status">Somente leitura{editar ? ' · célula de outra task' : ' · salvar exige editor ou dono'}. {!editar && solicitar && <button onClick={() => solicitar('Solicitar acesso de editor à definição da Matrix')}>Solicitar acesso</button>}</p>}
        <p className="mx-muted mx-origin">Origem: {c.origem} {consultarOrigem && <button onClick={consultarOrigem}>Consultar ↗</button>}</p>
        <nav className="mx-tabs" aria-label="Conteúdo da célula">{(['definicao', 'evidencias', 'avaliacao'] as const).map(a =>
          <button key={a} aria-pressed={aba === a} onClick={() => setAba(a)}>{a === 'definicao' ? 'Definição' : a === 'evidencias' ? 'Evidências' : <>Avaliação{' '}{pendentes > 0 && <span className="mx-badge mx-badge-contagem">{pendentes}</span>}</>}</button>)}</nav>
        {aba === 'definicao' && <>
          <fieldset disabled={!permitido || ocupado}>
            <label>Obrigação neste projeto<textarea value={textoDa(obr[0])} onChange={v => mudar(comTextoDaObrigacao(c, v.target.value))} /></label>
            <div className="mx-columns mx-pair"><label>Ação<select value={c.obrigacao} onChange={v => mudar({ obrigacao: v.target.value as CelulaMatrix['obrigacao'] })}>
              <option value="alterar">Alterar</option><option value="preservar">Preservar</option><option value="verificar">Verificar</option></select></label>
              <label>Aplicabilidade<select value={c.aplicavel ? 'sim' : 'nao'} onChange={v => mudar({ aplicavel: v.target.value === 'sim' })}>
                <option value="sim">Obrigatório</option><option value="nao">Não se aplica</option></select></label></div>
            {!!itens.length && <label>Task responsável<select value={c.responsaveis.length > 1 ? 'compartilhada' : String(c.responsaveis[0]?.item ?? '')}
              onChange={v => mudar({ responsaveis: v.target.value ? [{ id: c.responsaveis.find(r => r.item === Number(v.target.value))?.id ?? `item-${v.target.value}`, item: Number(v.target.value) }] : [] })}>
              <option value="">A definir</option>{c.responsaveis.length > 1 && <option value="compartilhada">Compartilhada · {c.responsaveis.length} responsáveis</option>}
              {itens.map(i => <option key={i.numero} value={i.numero}>Item {i.numero} · {i.titulo}</option>)}
            </select></label>}
            <details><summary>Origem e responsáveis compartilhados</summary><label>Origem da obrigação<input value={c.origem} onChange={v => mudar({ origem: v.target.value })} /></label><fieldset><legend>Tasks responsáveis</legend>{itens.map(i => {
              const marcado = c.responsaveis.some(r => r.item === i.numero);
              return <label className="mx-check" key={i.numero}><input type="checkbox" checked={marcado} onChange={v => mudar({ responsaveis: v.target.checked ?
                [...c.responsaveis, { id: `item-${i.numero}`, item: i.numero }] : c.responsaveis.filter(r => r.item !== i.numero) })} />Item {i.numero} · {i.titulo}</label>;
            })}
              <label>Outros responsáveis (IDs separados por vírgula)<input value={c.responsaveis.filter(r => r.item === null).map(r => r.id).join(', ')}
                onChange={v => mudar({ responsaveis: [...c.responsaveis.filter(r => r.item !== null), ...v.target.value.split(',').map(s => s.trim()).filter(Boolean).map(id => ({ id, item: null }))] })} /></label>
            </fieldset></details>
          </fieldset>
          {obr.length > 1 && <section className="mx-mais-obrigacoes" aria-label="Obrigações a mais desta célula"><h4>Obrigações a mais desta célula</h4>
            <p className="mx-muted">Cada uma tem o próprio resultado e o próprio aceite; editar uma não derruba o resultado das outras.</p>
            {obr.slice(1).map(o => { const numero = o.id.slice(o.id.lastIndexOf('.') + 1); return <fieldset className="mx-obrigacao-editavel" key={o.id} disabled={!permitido || ocupado}>
              <legend>{o.id}{o.desativacao ? ` · desativada em ${o.desativacao.em.slice(0, 10)} · ${o.desativacao.motivo}` : ''}</legend>
              <label>Obrigação {numero}<textarea value={textoDa(o)} onChange={v => mudarObrigacoes(obr.map(x => x.id === o.id ? { ...x, texto: v.target.value } : x))} /></label>
              <label>Como validar {numero}<textarea value={o.criterio} onChange={v => mudarObrigacoes(obr.map(x => x.id === o.id ? { ...x, criterio: v.target.value } : x))} /></label>
              <label>Evidência esperada {numero}<textarea value={o.evidenciaEsperada} onChange={v => mudarObrigacoes(obr.map(x => x.id === o.id ? { ...x, evidenciaEsperada: v.target.value } : x))} /></label>
              <label>Origem da obrigação {numero}<input value={o.origem} onChange={v => mudarObrigacoes(obr.map(x => x.id === o.id ? { ...x, origem: v.target.value } : x))} /></label>
              {!o.desativacao && <div className="mx-actions">
                <button type="button" onClick={() => { setDesativando(o.id); setMotivoDaDesativacao(''); }}>Desativar obrigação… histórico preservado</button>
                {!salvas.includes(o.id) && <button type="button" onClick={() => mudarObrigacoes(obr.filter(x => x.id !== o.id))}>Remover obrigação {numero}</button>}
              </div>}
              {desativando === o.id && !o.desativacao && <div className="mx-desativacao"><label>Motivo da desativação *<input value={motivoDaDesativacao} onChange={v => setMotivoDaDesativacao(v.target.value)} /></label>
                <p className="mx-muted">A obrigação não é apagada: os resultados dela ficam no histórico e ela deixa de contar para a célula.</p>
                <div className="mx-actions"><button type="button" onClick={() => setDesativando('')}>Cancelar</button>
                  <button type="button" className="mx-outline-primary" disabled={!motivoDaDesativacao.trim()} onClick={() => {
                    mudarObrigacoes(obr.map(x => x.id === o.id ? { ...x, desativacao: { motivo: motivoDaDesativacao.trim(), origem: `desativada no Page em ${hoje()}`, em: new Date().toISOString() } } : x));
                    setDesativando('');
                  }}>Confirmar desativação</button></div></div>}
            </fieldset>; })}
          </section>}
          {permitido && !ocupado && (acrescentando ? <form className="mx-nova-obrigacao" aria-label="Nova obrigação desta célula" onSubmit={evento => {
            evento.preventDefault();
            if (!nova.texto.trim() || !nova.criterio.trim() || !nova.evidenciaEsperada.trim()) { setErro('Informe a obrigação, como validar e a evidência esperada da nova obrigação.'); return; }
            mudarObrigacoes([...obr, { id: proximoIdDeObrigacao(c), ...nova, origem: `acrescentada no Page em ${hoje()}` }]);
            setAcrescentando(false); setNova({ texto: '', criterio: '', evidenciaEsperada: '' });
          }}><strong>Nova obrigação desta célula · {proximoIdDeObrigacao(c)}</strong>
            <label>Obrigação<textarea value={nova.texto} onChange={v => setNova({ ...nova, texto: v.target.value })} /></label>
            <label>Como validar<textarea value={nova.criterio} onChange={v => setNova({ ...nova, criterio: v.target.value })} /></label>
            <label>Evidência esperada<textarea value={nova.evidenciaEsperada} onChange={v => setNova({ ...nova, evidenciaEsperada: v.target.value })} /></label>
            <p className="mx-muted">A célula passa ao contrato matrix-v2: a obrigação original vira a {id}.1 e conserva o resultado; só a nova precisa de avaliação.</p>
            <div className="mx-actions"><button type="button" onClick={() => { setAcrescentando(false); setErro(''); }}>Cancelar</button><button type="submit" className="mx-outline-primary">Adicionar obrigação</button></div>
          </form> : <button type="button" onClick={() => setAcrescentando(true)}>+ Adicionar obrigação</button>)}
        </>}
      </div>{aba === 'definicao' && <div>
        <fieldset disabled={!permitido || ocupado}>
          <label>Justificativa / motivo<textarea value={contextoDa(c)} onChange={v => mudar(comContexto(c, v.target.value))} /></label>
          <label>Como validar<textarea value={criterioDa(c)} onChange={v => mudar(comCriterio(c, v.target.value))} /></label>
          <label>Evidência esperada<textarea value={evidenciaEsperadaDa(c)} onChange={v => mudar(comEvidenciaEsperada(c, v.target.value))} /></label>
        </fieldset>
        <div className="mx-card mx-dashed"><strong>Comprovação separada da definição</strong><p>Implementador: atendimento e links. Avaliador: atendido, parcial, não atendido ou não aplicável, com motivo, revisão e SHAs.</p>
          <p>Com resultado parcial ou não atendido vigente, o desenvolvedor decide: aceita a obrigação, com motivo, ou manda avaliar de novo.</p></div>
        {solicitar && <p className="mx-scope-request">Novo impacto fora deste recorte? <button type="button" onClick={() => solicitar('Solicitar atualização de impactos fora deste recorte')}>Solicitar atualização ao Orquestrador ↗</button></p>}
        {erro && <p role="alert" className="mx-alerta">{erro}</p>}
      </div>}</div>
      {/* Os resultados em cartões ocupam a largura toda do diálogo, como na proposta; a definição segue em duas colunas. */}
      {aba === 'definicao' && nav}
      {aba === 'evidencias' && <RegistrosDaCelula tipo="implementacao" celula={c} registros={registros} historico={historico} autores={autores} login={login} antesDaNota={nav} />}
      {aba === 'avaliacao' && <ObrigacoesDaCelula celula={c} registros={registros} historico={historico} autores={autores} login={login}
        podeAceitar={permitido && !ocupado} token={token} alvo={{ aplicacao: e.documento.aplicacao, id: e.documento.id }} aoAceitar={aoAceitar ?? (() => {})} antesDaNota={nav} />}
    </>}
  </DialogoMatrix>;
}
