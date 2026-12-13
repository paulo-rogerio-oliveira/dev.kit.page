import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../api/cliente';
import type { ItemDoProjeto, Projeto } from '../../api/projetos';
import type { ComandoRemoto, MaquinaRemota } from '../../api/remoto';
import { dispositivoAtual } from '../../api/remoto';

/**
 * A prontidão do disparo do projeto (a matriz conferida pela API): a mesma para o Disparar projeto do topo e o Disparar onda N da
 * aba Ondas — uma consulta por versão do projeto. É informativa: a API e o host repetem os portões no comando real.
 */
export function useProntidaoDoDisparo(token: string, projeto: Projeto, tratar: (e: unknown) => string) {
  const [pendencia, setPendencia] = useState<string | null>('Conferindo matriz de impacto…');
  useEffect(() => {
    const c = new AbortController(); setPendencia('Conferindo matriz de impacto…');
    void api.prontidaoDoProjeto(token, projeto.id, c.signal).then(r => { if (!c.signal.aborted) setPendencia(r.pendencia); })
      .catch(e => { if (!c.signal.aborted) setPendencia(`Conferência indisponível. ${tratar(e)}`); });
    return () => c.abort();
  }, [token, projeto.id, projeto.versao, tratar]);
  return pendencia;
}

/** Por que o disparo (do projeto ou da onda) fica bloqueado aqui: a prontidão pendente ou o item planejado sem agente/modelo. */
export function bloqueioDoDisparo(projeto: Projeto, pendencia: string | null) {
  const semModelo = projeto.itens.some(i => i.situacao === 'planejado' && (!i.agente || !i.modelo));
  return pendencia || (semModelo ? 'Há itens sem agente/modelo selecionado.' : null);
}

/** O comando enviado ao host e o acompanhamento dele (a cada 1,5 s, até o estado final); o erro da consulta fica à vista. */
export function useComandoRemoto(token: string, tratar: (e: unknown) => string) {
  const [comando, setComando] = useState<ComandoRemoto | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    if (!comando || ['concluido', 'recusado', 'expirado', 'falhou'].includes(comando.estado)) return;
    const c = new AbortController();
    const timer = window.setTimeout(() => {
      void api.comandoRemoto(token, comando.id, c.signal).then(r => { if (!c.signal.aborted) setComando(r); })
        .catch(e => { if (!c.signal.aborted) setErro(tratar(e)); });
    }, 1500);
    return () => { c.abort(); window.clearTimeout(timer); };
  }, [token, comando, tratar]);
  return { comando, setComando, erro, setErro };
}

/** "Pedido 9: na-fila. A execução é confirmada pelo host." — o estado do pedido, sem afirmar o disparo antes do host. */
export function EstadoDoPedido({ comando }: { comando: ComandoRemoto | null }) {
  return comando ? <p role="status">Pedido {comando.id}: {comando.estado}. {comando.erro || 'A execução é confirmada pelo host.'}</p> : null;
}

/**
 * O cartão do PEDIDO AO HOST (o Disparar projeto do topo e o Disparar onda N da aba Ondas): a máquina, o Enviar pedido e o Cancelar
 * pedido. O <paramref name="pedido"/> vai como o comando "projeto" do controle remoto, com um id por abertura do cartão (o reenvio
 * da falha não duplica); quem confere os portões e executa é o host do dev — enfileirar não confirma execução.
 */
export function PedidoAoHost({ token, titulo, pedido, nota, enviado, cancelar, tratar }: {
  token: string; titulo: string; pedido: Record<string, unknown>; nota: ReactNode;
  enviado: (comando: ComandoRemoto) => void; cancelar: () => void; tratar: (e: unknown) => string;
}) {
  const envioAtual = useRef<AbortController | null>(null);
  const idDoPedido = useRef(crypto.randomUUID().replaceAll('-', ''));
  const [maquinas, setMaquinas] = useState<MaquinaRemota[]>([]);
  const [maquina, setMaquina] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => () => envioAtual.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController();
    void api.maquinasRemotas(token, c.signal).then(lista => {
      if (!c.signal.aborted) { setMaquinas(lista); if (lista.length === 1) setMaquina(lista[0].maquinaId); }
    }).catch(e => { if (!c.signal.aborted) setErro(tratar(e)); });
    return () => c.abort();
  }, [token, tratar]);
  async function enviar() {
    const c = new AbortController(); envioAtual.current = c;
    setOcupado(true); setErro('');
    try {
      const r = await api.enviarComandoRemoto(token, { id: idDoPedido.current, maquinaId: maquina,
        tipo: 'projeto', texto: JSON.stringify(pedido), dispositivo: dispositivoAtual() }, c.signal);
      if (!c.signal.aborted) enviado(r);
    } catch (e) { if (!c.signal.aborted) setErro(tratar(e)); }
    finally { if (!c.signal.aborted) setOcupado(false); }
  }
  return <div className="cartao projeto-acao-remota"><strong>{titulo}</strong>
    <label>Máquina<select value={maquina} onChange={e => setMaquina(e.target.value)}><option value="">Escolher máquina</option>{maquinas.map(m => <option key={m.maquinaId} value={m.maquinaId}>{m.nome}</option>)}</select></label>
    <button className="botao" disabled={!maquina || ocupado} onClick={() => void enviar()}>Enviar pedido</button>
    <button className="botao botao-fantasma" disabled={ocupado} onClick={cancelar}>Cancelar pedido</button>
    <p className="projetos-nota">{nota}</p>
    {erro && <p className="erro" role="alert">{erro}</p>}
  </div>;
}

// ─── (visual · item 8) O Disparar onda N: a mesma régua da tela e do devcli (DisparoDaOnda.Prever, no host) ──────────────

const ativos = ['solicitado', 'aguardando-confirmacao', 'rodando', 'pergunta'];
const retirados = ['concluido-manual', 'cancelado'];
const lista = (numeros: number[]) => numeros.length <= 1 ? numeros.join('') : `${numeros.slice(0, -1).join(', ')} e ${numeros[numeros.length - 1]}`;
/** "item 3" ou "itens 3 e 4". */
export const itensTexto = (numeros: number[]) => `${numeros.length === 1 ? 'item' : 'itens'} ${lista(numeros)}`;

/** A onda no Board: os itens prontos (o botão), o que ela aguarda (a dica), se está adiantada e o que segue nas anteriores. */
export interface OndaNoBoard { onda: number; prontos: number[]; aguarda: number[]; adiantada: boolean; anteriores: ItemDoProjeto[] }

/**
 * A régua da onda no Board, a mesma do host: pronto é o item planejado com as dependências resolvidas (integradas, ou retiradas do
 * grafo) e sem componente em uso por item em execução; a onda sem pronto diz o que aguarda; adiantada é a onda depois da corrente
 * com item já aberto. O host confere tudo de novo ao receber o pedido.
 */
export function ondaNoBoard(itens: ItemDoProjeto[], onda: number): OndaNoBoard {
  const numeros = new Set(itens.map(i => i.numero));
  const resolvido = (n: number) => !numeros.has(n) || itens.some(i => i.numero === n && (i.situacao === 'integrado' || retirados.includes(i.situacao)));
  const emUso = new Set(itens.filter(i => ativos.includes(i.situacao)).flatMap(i => i.componentes.map(c => c.trim().toLocaleLowerCase())));
  const daOnda = itens.filter(i => i.onda === onda);
  const planejados = daOnda.filter(i => i.situacao === 'planejado');
  const prontos = planejados.filter(i => i.dependencias.every(resolvido) && !i.componentes.some(c => emUso.has(c.trim().toLocaleLowerCase())))
    .map(i => i.numero).sort((a, b) => a - b);
  const aguarda = prontos.length ? [] : [...new Set(planejados.flatMap(i => i.dependencias.filter(d => !resolvido(d))))].sort((a, b) => a - b);
  const pendente = (i: ItemDoProjeto) => i.situacao !== 'integrado' && !retirados.includes(i.situacao);
  const corrente = Math.min(...itens.filter(pendente).map(i => i.onda));
  return { onda, prontos, aguarda, adiantada: onda > corrente && daOnda.some(i => ativos.includes(i.situacao)),
    anteriores: itens.filter(i => i.onda < onda && pendente(i)).sort((a, b) => a.onda - b.onda || a.numero - b.numero) };
}

/** "A onda 1 segue com o item 5 rodando." — vazio sem onda anterior incompleta. */
export function anterioresTexto(anteriores: ItemDoProjeto[]) {
  if (!anteriores.length) return '';
  const ondas = [...new Set(anteriores.map(i => i.onda))];
  const porSituacao = [...new Set(anteriores.map(i => i.situacao))]
    .map(s => { const n = anteriores.filter(i => i.situacao === s).map(i => i.numero); return `${n.length === 1 ? 'o' : 'os'} ${itensTexto(n)} ${s}`; });
  return `${ondas.length === 1 ? `A onda ${ondas[0]} segue` : `As ondas ${lista(ondas)} seguem`} com ${porSituacao.join(' e ')}.`;
}
