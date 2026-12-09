import { useState, type ReactNode } from 'react';
import { ErroDaApi, api, mensagemDaFalha } from '../../api/cliente';
import type { CabecalhoMatrix, CelulaMatrix, ObrigacaoDaCelulaMatrix, RegistroMatrix, ResultadoDoRegistroMatrix, RevisaoMatrix } from '../../api/matrix';
import { ReentradaDaMatrix } from './RevisaoDaMatrix';
import { estadoDaObrigacao, motivoDaObsolescencia, obrigacaoEfetiva, obrigacoesDa, pendentesDa, textoDa, ultimo, type EstadoMatrix } from './modelo';

export const resultados: Record<Exclude<ResultadoDoRegistroMatrix, 'aceito'>, string> = {
  atendido: 'Atendido', parcial: 'Parcial', 'nao-atendido': 'Não atendido', 'nao-aplicavel': 'Não aplicável',
};

const nomeDe = (autores: Record<string, string>, id: string | null | undefined) =>
  !id ? '' : autores[id] ?? (/^\d+$/.test(id) ? `Usuário ${id}` : id);
const dataDe = (em: string | null | undefined) => em ? new Date(em).toLocaleString('pt-BR') : '';
const emOrdem = (lista: RevisaoMatrix[]) => lista.slice().sort((a, b) => a.versao - b.versao);

/** Um resultado ou um aceite da obrigação, como vai no histórico: vigente ou com o motivo de ter ficado para trás. */
function ArtigoDoRegistro({ revisao, historico, autores, login }: {
  revisao: RevisaoMatrix; historico: RevisaoMatrix[]; autores: Record<string, string>; login: string;
}) {
  const v = revisao.documento.registro!, motivo = motivoDaObsolescencia(v, historico), situacao = motivo ? `Histórico · ${motivo}` : 'Vigente';
  const evidencias = <ul>{v.evidencias.map((e, i) => <li key={i}>{/^https?:\/\//i.test(e) ? <a href={e} target="_blank" rel="noreferrer">{e}</a> : e}</li>)}</ul>;
  const shas = Object.entries(v.shas).map(([repo, sha]) => <p key={repo}>{repo}: <code>{sha}</code></p>);
  if (v.tipo === 'aceite') return <article className="mx-card">
    <strong>Aceito · {situacao}</strong>
    <p>{v.motivo}</p>
    <p>Aceite {v.autor && v.autor === login ? 'de você' : `de ${nomeDe(autores, v.autor)}`} · {dataDe(v.em)} · revisão {v.revisaoDaDefinicao} · {v.responsavel}</p>
    {evidencias}{shas}
  </article>;
  return <article className="mx-card">
    <strong>{resultados[v.resultado as Exclude<ResultadoDoRegistroMatrix, 'aceito'>]} · {situacao}</strong>
    <p>{v.justificativa}</p><p>Recorte r{v.revisaoDaDefinicao} · {v.responsavel} · {autores[revisao.autor] ?? `Usuário ${revisao.autor}`} · {new Date(revisao.em).toLocaleString('pt-BR')}</p>
    {v.evento && <p>Evento {v.evento} · {v.tipo === 'verificacao-final' ? 'verificação da finalização' : `avaliador ${v.avaliador}`} · task {v.sessaoAvaliada} · revisão efetiva {v.revisaoEfetiva}</p>}
    {evidencias}{shas}
  </article>;
}

/** Os registros do implementador (evidências) ou do avaliador (resultados, verificação final e aceites) da célula; com várias obrigações, agrupados por obrigação. */
export function RegistrosDaCelula({ tipo, celula, obrigacao = null, registros, historico, autores = {}, login = '', antesDaNota }: {
  tipo: 'implementacao' | 'avaliacao'; celula: CelulaMatrix; obrigacao?: string | null; registros: RevisaoMatrix[];
  historico: RevisaoMatrix[]; autores?: Record<string, string>; login?: string; antesDaNota?: ReactNode;
}) {
  const daVez = (r: RegistroMatrix) => r.celula === celula.id && (obrigacao === null || obrigacaoEfetiva(r) === obrigacao) &&
    (r.tipo === tipo || tipo === 'avaliacao' && (r.tipo === 'verificacao-final' || r.tipo === 'aceite'));
  const lista = registros.filter(r => r.documento.registro && daVez(r.documento.registro)).slice().reverse();
  const artigo = (r: RevisaoMatrix) => <ArtigoDoRegistro key={`${r.documento.tipo}-${r.versao}`} revisao={r} historico={historico} autores={autores} login={login} />;
  const agrupar = obrigacao === null && obrigacoesDa(celula).length > 1;
  return <section><h3>{tipo === 'implementacao' ? 'Evidências do implementador' : 'Resultados por obrigação'}</h3>
    {!lista.length && <p>Ainda sem {tipo === 'implementacao' ? 'comprovação' : 'avaliação'} registrada.</p>}
    {!agrupar && lista.map(artigo)}
    {agrupar && obrigacoesDa(celula).map((o, i) => {
      const grupo = lista.filter(r => obrigacaoEfetiva(r.documento.registro!) === o.id);
      return grupo.length ? <section key={o.id}><h4>{i + 1}. {textoDa(o)}</h4>{grupo.map(artigo)}</section> : null;
    })}
    {antesDaNota}
    <p className="mx-nota">Editar a definição não reescreve a comprovação nem o resultado do avaliador.</p>
  </section>;
}

function falhaDoAceite(e: unknown): string {
  const codigo = e instanceof ErroDaApi ? e.status : 0;
  return codigo === 400 ? mensagemDaFalha(e)
    : codigo === 401 ? 'Sessão expirada. Reentre para registrar o aceite.'
    : codigo === 403 ? 'Aceitar exige editor ou dono do projeto.'
    : codigo === 404 ? 'Aceite indisponível neste servidor ou sem acesso à matriz.'
    : codigo === 0 ? 'Sem conexão. O aceite não foi registrado; tente novamente.'
    : `Não foi possível registrar o aceite. ${mensagemDaFalha(e)}`;
}

interface Retrato { acao: string; titulo?: string; icone: '✓' | '●' | '○'; tom: 'ok' | 'warn' | 'info' | 'risk' | 'muted'; linhas: string[]; divulgacao: string; aceitavel: boolean }
/** O que o cartão mostra da obrigação: a ação no título, quem e quando nas linhas, o que há para abrir e se o servidor aceita o aceite. */
function retratoDa(o: ObrigacaoDaCelulaMatrix, celula: CelulaMatrix, registros: RevisaoMatrix[], historico: RevisaoMatrix[], autores: Record<string, string>, login: string): Retrato {
  const daObrigacao = registros.filter(x => x.documento.registro?.celula === celula.id && obrigacaoEfetiva(x.documento.registro) === o.id);
  /** O último registro (menos aceite) da obrigação, qualquer que seja o desfecho: é dele que o aceite parte. */
  const resultado = ultimo(emOrdem(daObrigacao).filter(x => x.documento.registro?.tipo !== 'aceite'));
  const aceite = ultimo(emOrdem(daObrigacao).filter(x => x.documento.registro?.tipo === 'aceite'))?.documento.registro;
  const r = resultado?.documento.registro;
  const quem = `${nomeDe(autores, resultado?.autor)} · ${resultado ? new Date(resultado.em).toLocaleString('pt-BR') : ''}`;
  const divulgacao = daObrigacao.length ? 'Ver histórico' : '';
  const parcialOuNaoAtendido = r?.resultado === 'parcial' || r?.resultado === 'nao-atendido';
  if (o.desativacao) return { acao: 'Desativada', icone: '○', tom: 'muted', linhas: [textoDa(o), `Desativada em ${o.desativacao.em.slice(0, 10)} · ${o.desativacao.motivo} · ${o.desativacao.origem}`], divulgacao, aceitavel: false };
  const estado: EstadoMatrix = estadoDaObrigacao(celula, o.id, registros, historico);
  switch (estado) {
    case 'Comprovado': return { acao: 'Conferido', titulo: textoDa(o), icone: '✓', tom: 'ok', linhas: [`${quem} · revisão ${r?.revisaoDaDefinicao ?? ''}`], divulgacao: 'Ver evidências', aceitavel: false };
    case 'Aceito': return { acao: aceite?.autor && aceite.autor === login ? 'Aceito por você' : 'Aceito', titulo: textoDa(o), icone: '✓', tom: 'ok',
      linhas: [`${aceite?.autor === login ? 'Você' : nomeDe(autores, aceite?.autor)} · ${dataDe(aceite?.em)} · “${aceite?.motivo ?? ''}”`], divulgacao: 'Ver aceite', aceitavel: false };
    case 'Parcial': case 'Não atendido': return { acao: 'Aceitar ou avaliar de novo', icone: '●', tom: 'risk',
      linhas: [textoDa(o), `${r ? resultados[r.resultado as Exclude<ResultadoDoRegistroMatrix, 'aceito'>] : ''} · ${quem}`], divulgacao: 'Ver resultado', aceitavel: parcialOuNaoAtendido };
    case 'A avaliar': case 'A avaliar · revisão alterada': return { acao: estado === 'A avaliar' ? 'Falta avaliar' : 'Falta avaliar · revisão alterada', icone: '○', tom: 'info',
      linhas: [textoDa(o), r ? `${r.tipo === 'implementacao' ? 'Comprovação' : 'Resultado'} ${resultados[r.resultado as Exclude<ResultadoDoRegistroMatrix, 'aceito'>]} · ${quem} · obsoleto` : 'Aguardando a avaliação do responsável.'], divulgacao, aceitavel: false };
    default: return { acao: 'Falta implementar', icone: '○', tom: 'warn', linhas: [textoDa(o), 'Ainda sem comprovação registrada.'], divulgacao, aceitavel: false };
  }
}

/**
 * As obrigações da célula em cartões: o estado pela ação, quem e quando, a divulgação do resultado, do aceite ou das
 * evidências e, na obrigação com resultado parcial ou não atendido vigente, o aceite do desenvolvedor com motivo obrigatório.
 */
export function ObrigacoesDaCelula({ celula, registros, historico, autores = {}, login = '', podeAceitar, token, alvo, aoAceitar, antesDaNota }: {
  celula: CelulaMatrix; registros: RevisaoMatrix[]; historico: RevisaoMatrix[]; autores?: Record<string, string>; login?: string;
  podeAceitar: boolean; token: string; alvo: Pick<CabecalhoMatrix, 'aplicacao' | 'id'>; aoAceitar: (registros: RevisaoMatrix[]) => void;
  /** Entra entre os cartões e a nota de rodapé: a navegação entre as células, na posição da proposta. */
  antesDaNota?: ReactNode;
}) {
  const obr = obrigacoesDa(celula), ativas = obr.filter(o => !o.desativacao);
  const pendentes = pendentesDa(celula, registros, historico).length;
  const retratos = obr.map(o => ({ o, ...retratoDa(o, celula, registros, historico, autores, login) }));
  /** Só deixa aceitar o que o servidor aceita: resultado parcial ou não atendido vigente, da obrigação ativa. */
  const aceitaveis = retratos.filter(r => r.aceitavel).map(r => r.o.id);
  const [aberto, setAberto] = useState<string | null>(null);
  const [aceitando, setAceitando] = useState<string | null>(() => aceitaveis[0] ?? null);
  const [motivos, setMotivos] = useState<Record<string, string>>({});
  const [erro, setErro] = useState('');
  const [status, setStatus] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  async function confirmar(id: string) {
    const motivo = (motivos[id] ?? '').trim();
    setStatus(null);
    if (!motivo) { setErro('Informe o motivo do aceite: é a sua decisão que fica no histórico.'); return; }
    setOcupado(true); setErro('');
    try {
      await api.aceitarObrigacao(token, alvo, id, motivo, true);
      aoAceitar(await api.historicoMatrix(token, { aplicacao: alvo.aplicacao, tipo: 'registro', id: alvo.id }));
      setAceitando(null); setMotivos({});
      setAviso(`Aceite da obrigação ${id} registrado em seu nome. Ela conta para a cobertura e ficou no histórico.`);
    } catch (e) {
      setStatus(e instanceof ErroDaApi ? e.status : 0);
      setErro(falhaDoAceite(e));
    } finally { setOcupado(false); }
  }

  return <section aria-label="Obrigações desta célula">
    <h3>Obrigações desta célula · {!ativas.length ? 'nenhuma ativa' : pendentes ? `falta ${pendentes} de ${ativas.length}` : 'nenhuma pendente'}</h3>
    {aviso && <p role="status" className="mx-nota">{aviso}</p>}
    {retratos.map(({ o, acao, titulo, icone, tom, linhas, divulgacao }) => {
      const painel = `mx-obrigacao-${o.id.replaceAll('.', '-')}`;
      return <article className={`mx-obrigacao mx-tom-${tom}`} key={o.id} aria-label={`Obrigação ${o.id}`}>
        <header className="mx-obrigacao-topo">
          <div><strong><span className="mx-icone" aria-hidden="true">{icone}</span> <span className="mx-acao">{acao}</span>{titulo && ` · ${titulo}`}</strong>
            {linhas.map((linha, i) => i === linhas.length - 1 ? <small key={i}>{linha}</small> : <p className="mx-obrigacao-texto" key={i}>{linha}</p>)}</div>
          {divulgacao && <button type="button" aria-expanded={aberto === o.id} aria-controls={painel} onClick={() => setAberto(aberto === o.id ? null : o.id)}>
            {divulgacao} <span aria-hidden="true">{aberto === o.id ? '▴' : '▾'}</span></button>}
        </header>
        {aberto === o.id && <div id={painel} className="mx-obrigacao-detalhe">
          {!registros.some(x => x.documento.registro?.celula === celula.id && obrigacaoEfetiva(x.documento.registro) === o.id) && <p>Nenhum registro anterior para esta obrigação.</p>}
          {registros.filter(x => x.documento.registro?.celula === celula.id && obrigacaoEfetiva(x.documento.registro) === o.id).slice().reverse()
            .map(r => <ArtigoDoRegistro key={`${r.documento.tipo}-${r.versao}`} revisao={r} historico={historico} autores={autores} login={login} />)}
        </div>}
        {/* A primeira obrigação a aceitar abre o formulário; as demais mostram o link só com o resultado aberto. */}
        {aceitaveis.includes(o.id) && podeAceitar && (aceitando === o.id || aberto === o.id) && <div className="mx-aceite">
          {aceitando === o.id ? <form onSubmit={e => { e.preventDefault(); void confirmar(o.id); }} aria-label={`Aceite da obrigação ${o.id}`}>
            <label>Motivo do aceite *<input value={motivos[o.id] ?? ''} disabled={ocupado} onChange={v => setMotivos({ ...motivos, [o.id]: v.target.value })} /></label>
            <p>Conta para a cobertura e guarda autor, data e evidências no histórico.</p>
            {erro && <p role="alert" className="mx-alerta">{erro}{status === 401 && <> <ReentradaDaMatrix /></>}</p>}
            <div className="mx-actions"><button type="button" disabled={ocupado} onClick={() => { setAceitando(null); setErro(''); }}>Cancelar</button>
              <button type="submit" className="mx-outline-primary" disabled={ocupado}>{ocupado ? 'Registrando…' : 'Confirmar aceite'}</button></div>
          </form> : <button type="button" className="mx-link" onClick={() => { setAceitando(o.id); setErro(''); }}>Aceitar esta obrigação</button>}
        </div>}
      </article>;
    })}
    {antesDaNota}
    <p className="mx-nota">Editar a definição não reescreve a comprovação nem o resultado do avaliador.</p>
  </section>;
}
