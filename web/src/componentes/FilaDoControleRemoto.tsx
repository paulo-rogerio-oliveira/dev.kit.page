import { useCallback, useEffect, useState } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { DetalheDoRecurso, EventoDaProvisao, PermissaoDeProvisao, RecursoProvisionado } from '../api/tipos';
import { formatar } from '../formatar';
import { Selo, type VarianteDoSelo } from './Selo';

/** De quanto em quanto tempo a seção relê os recursos enquanto o worker executa um pedido. */
export const INTERVALO_DE_ACOMPANHAMENTO_MS = 5000;

/** O pedido ainda nas mãos do worker: a seção acompanha. */
export const emCurso = (r: RecursoProvisionado) => r.estado === 'pedido' || r.estado === 'em-provisao';

/**
 * O estado em palavras, com a cor do selo — a remoção tem as próprias. Serve ao recurso da conta e à fila que o admin vê na
 * lista de /usuarios (que não traz a próxima tentativa).
 */
export function situacaoDoRecurso(r: Pick<RecursoProvisionado, 'estado' | 'operacao'> & { proximaTentativaEm?: string | null }): { texto: string; variante: VarianteDoSelo } {
  const remocao = r.operacao === 'remover';
  switch (r.estado) {
    case 'pedido': return { texto: remocao ? 'Remoção pedida' : r.proximaTentativaEm ? 'Aguardando nova tentativa' : 'Pedida', variante: 'info' };
    case 'em-provisao': return { texto: remocao ? 'Removendo' : 'Em provisão', variante: 'aviso' };
    case 'pronto': return { texto: 'Pronta', variante: 'sucesso' };
    case 'falhou': return { texto: remocao ? 'Remoção falhou' : 'Falhou', variante: 'marca' };
    default: return { texto: 'Removida', variante: 'neutro' };
  }
}

const ROTULO_DO_EVENTO: Record<string, string> = {
  'pedido': 'Pedido', 'inicio': 'Em provisão', 'pronto': 'Pronta', 'falha-transitoria': 'Falhou (transitória)', 'falha': 'Falhou',
  'repeticao': 'Repetição', 'remocao-pedida': 'Remoção pedida', 'removido': 'Removida', 'passo': 'Passo feito',
  'alerta-de-custo': 'Alerta de custo',
};

/** "03/11 11:40" no fuso de quem lê. */
export const horaCurta = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');

/** A auditoria do recurso, do mais antigo ao mais novo: quando, o quê, quem (o login; o worker não aparece) e o detalhe. */
export function LinhaDoTempo({ eventos }: { eventos: EventoDaProvisao[] }) {
  return (
    <ol className="linha-do-tempo" aria-label="Histórico">
      {eventos.map((e, i) => (
        <li key={i}>
          <time dateTime={e.em}>{horaCurta(e.em)}</time>
          {[ROTULO_DO_EVENTO[e.evento] ?? e.evento, e.autor !== 'worker' ? e.autor : null, e.detalhe || null].filter(Boolean).join(' · ')}
        </li>
      ))}
    </ol>
  );
}

/**
 * Um recurso da conta: o estado, os nomes no Azure, o erro (com a próxima tentativa), o Repetir no que falhou e o histórico
 * da auditoria sob demanda. Remover não fica com o usuário (remote-control-v3, item 5): a fila é do admin, que a pede ao
 * liberar a provisão e só a remove confirmando, na retirada.
 */
function RecursoDaConta({ recurso, comSelo, token, aoMudar, tratar }: {
  recurso: RecursoProvisionado;
  /** Com mais de uma fila, cada uma tem o seu selo; com uma só, ele está no cabeçalho da seção. */
  comSelo: boolean;
  token: string;
  aoMudar: (mensagem: string) => void;
  tratar: (falha: unknown) => void;
}) {
  const [detalhe, setDetalhe] = useState<DetalheDoRecurso | null>(null);
  const [aberto, setAberto] = useState(false);
  const situacao = situacaoDoRecurso(recurso);
  const removido = recurso.estado === 'removido';

  // O histórico aberto acompanha o recurso (a varredura troca o objeto a cada mudança).
  useEffect(() => {
    if (aberto) api.detalheDoRecurso(token, recurso.id).then(setDetalhe).catch(tratar);
  }, [aberto, recurso, token, tratar]);

  async function agir(acao: () => Promise<unknown>, mensagem: string) {
    try {
      await acao();
      aoMudar(mensagem);
    } catch (falha) {
      tratar(falha);
    }
  }

  return (
    <article className={`recurso-provisionado${removido ? ' recurso-removido' : ''}`} aria-label={`Fila ${recurso.fila} na conta ${recurso.nome}`}>
      <header className="recurso-cabecalho">
        <h3>Fila <code>{recurso.fila}</code></h3>
        {comSelo && <Selo variante={situacao.variante} ponto>{situacao.texto}</Selo>}
      </header>
      <dl className="recurso-dados">
        <dt>Conta</dt><dd><code>{recurso.nome}</code></dd>
        <dt>Grupo</dt><dd><code>{recurso.grupoDeRecursos}</code></dd>
        <dt>Região</dt><dd>{recurso.regiao}</dd>
        {recurso.prontoEm && !removido
          ? <><dt>Pronta em</dt><dd>{formatar.dataHora(recurso.prontoEm)}</dd></>
          : <><dt>{removido ? 'Removida em' : 'Pedida em'}</dt><dd>{formatar.dataHora(removido ? recurso.atualizadoEm : recurso.criadoEm)}</dd></>}
      </dl>
      {recurso.erro && !removido && (
        <p className={recurso.estado === 'falhou' ? 'erro' : 'nota-da-cota'} role={recurso.estado === 'falhou' ? 'alert' : undefined}>
          {recurso.estado === 'pedido' && recurso.proximaTentativaEm ? `Nova tentativa às ${horaCurta(recurso.proximaTentativaEm)} (tentativa ${recurso.tentativas}): ` : ''}
          {recurso.erro}
        </p>
      )}
      <div className="recurso-acoes">
        <button className="botao botao-fantasma botao-pequeno" type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
          {aberto ? 'Ocultar histórico' : 'Histórico'}
        </button>
        {recurso.estado === 'falhou' && (
          <button className="botao botao-fantasma botao-pequeno" type="button"
            onClick={() => void agir(() => api.repetirProvisao(token, recurso.id), 'Pedido devolvido ao worker: ele tenta de novo do começo.')}>
            Repetir
          </button>
        )}
      </div>
      {aberto && (detalhe ? <LinhaDoTempo eventos={detalhe.eventos} /> : <p className="carregando" role="status">Carregando…</p>)}
    </article>
  );
}

/** O que a seção diz da fila, em palavras: pedida, em provisão, pronta ou falhou. */
function textoDaFila(fila: RecursoProvisionado | undefined, comprouOPro: boolean, doAdmin: boolean): string {
  const inclui = doAdmin ? 'A fila leva os comandos do site ao seu dev.kit.' : 'O seu plano Pro inclui a fila de comandos do dev.kit.';
  if (!fila)
    return `${inclui} ${comprouOPro ? 'O pedido sai com a compra e aparece aqui em alguns minutos.' : 'Ela ainda não foi pedida para esta conta: fale com o administrador do dev.kit.'}`;
  if (fila.operacao === 'remover')
    return `${inclui} ${fila.estado === 'removido' ? 'A desta conta foi removida.' : fila.estado === 'falhou' ? 'A remoção da desta conta falhou.' : 'A desta conta está sendo removida.'}`;
  if (fila.estado === 'pronto') return `${inclui} Ela está pronta para o Remote control.`;
  if (fila.estado === 'falhou') return `${inclui} A criação dela falhou${comprouOPro ? ', e a sua compra continua valendo' : ''}. Repita o pedido ou fale com o suporte.`;
  return `${inclui} Ela ${comprouOPro ? 'foi pedida com a compra' : 'já foi pedida'} e fica pronta em alguns minutos.`;
}

/** O detalhe técnico só ajuda com a fila pronta, na falha ou com o erro da tentativa; enquanto ela é criada, bastam o selo e o texto. */
const comDetalhe = (r: RecursoProvisionado) => !emCurso(r) || !!r.erro;

/**
 * A FILA DO CONTROLE REMOTO na conta (controle remoto v2, item 4; proposta `conta-assinatura` v2), que SÓ aparece no Pro e com a
 * provisão liberada (`GET /api/provisao/permissao`), e a API recusa do mesmo jeito. Ela só mostra a SITUAÇÃO: quem pede a fila
 * é a compra do Pro (assinaturas-e-leads, item 10) ou o admin, ao liberar a provisão, e o usuário não a cria nem a remove. O
 * pedido é assíncrono: a seção relê os recursos enquanto o worker executa (pedido, em provisão, pronto ou falhou).
 */
export function FilaDoControleRemoto({ token, sair, comprouOPro = false, doAdmin = false }: {
  token: string;
  sair: (motivo?: 'expirou') => void;
  /** Quem tem o Pro pago: a compra pediu a fila, e a seção a espera aparecer. */
  comprouOPro?: boolean;
  doAdmin?: boolean;
}) {
  const [permissao, setPermissao] = useState<PermissaoDeProvisao | null>(null);
  const [recursos, setRecursos] = useState<RecursoProvisionado[] | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const tratar = useCallback((falha: unknown) => {
    if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
    else setErro(mensagemDaFalha(falha));
  }, [sair]);

  // A rota devolve todos os recursos do usuário: aqui ficam só as filas (os aplicativos têm a seção deles).
  const carregar = useCallback(() => api.recursosProvisionados(token)
    .then((lidos) => setRecursos(lidos.filter((r) => r.tipo === 'fila'))).catch(tratar), [token, tratar]);

  useEffect(() => {
    api.permissaoDeProvisao(token).then((lida) => {
      setPermissao(lida);
      if (lida.liberada) void carregar();
    }).catch((falha) => {
      // Sem a rota (uma API anterior à provisão) a seção só não aparece; o 401 encerra a sessão como no resto da conta.
      if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
    });
  }, [token, carregar, sair]);

  const acompanhar = (recursos ?? []).some(emCurso) || (comprouOPro && recursos?.length === 0);
  useEffect(() => {
    if (!acompanhar) return;
    const relogio = window.setInterval(() => void carregar(), INTERVALO_DE_ACOMPANHAMENTO_MS);
    return () => window.clearInterval(relogio);
  }, [acompanhar, carregar]);

  if (!permissao?.liberada) return null;

  async function mudou(mensagem: string) {
    setErro('');
    setAviso(mensagem);
    await carregar();
  }

  // A fila que vale: a removida só conta quando não há outra.
  const fila = recursos?.find((r) => r.estado !== 'removido') ?? recursos?.[0];
  const situacao = fila && situacaoDoRecurso(fila);
  const detalhados = (recursos ?? []).filter(comDetalhe);
  return (
    <section aria-labelledby="titulo-provisao" className="cartao secao-da-provisao">
      <p className="rotulo-da-pagina">Remote control</p>
      <header className="provisao-topo">
        <h2 id="titulo-provisao">Fila do controle remoto</h2>
        {situacao && recursos!.length === 1 && <Selo variante={situacao.variante} ponto>{situacao.texto}</Selo>}
      </header>
      {recursos && <p className="nota-da-secao" role="status">{textoDaFila(fila, comprouOPro, doAdmin)}</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      {aviso && <p className="aviso" role="status">{aviso}</p>}
      {!recursos ? (
        !erro && <p className="carregando" role="status">Carregando…</p>
      ) : detalhados.length > 0 && (
        <div className="recursos-da-conta">
          {detalhados.map((r) => <RecursoDaConta key={r.id} recurso={r} comSelo={recursos.length > 1} token={token} aoMudar={(m) => void mudou(m)} tratar={tratar} />)}
        </div>
      )}
    </section>
  );
}
