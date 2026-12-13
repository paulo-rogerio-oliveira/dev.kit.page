import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/cliente';
import type { Projeto } from '../api/projetos';
import { dispositivoAtual } from '../api/remoto';
import { useSessao } from '../sessao';
import { bloqueioDoDisparo, EstadoDoPedido, PedidoAoHost, useComandoRemoto } from './projetos/PedidoAoHost';

/**
 * A disponibilidade é apenas informativa. API e host repetem os portões no comando real. (visual · item 8) A prontidão vem de quem
 * monta o detalhe (<c>useProntidaoDoDisparo</c>), a mesma do Disparar onda N da aba Ondas; o cartão do pedido e o acompanhamento
 * do comando são os mesmos dos dois botões.
 */
export function AcoesDoProjeto({ projeto: p, pendencia, tratar }: { projeto: Projeto; pendencia: string | null; tratar: (e: unknown) => string }) {
  const { sessao } = useSessao();
  const token = sessao!.token;
  const [consulta, setConsulta] = useSearchParams();
  const envioAtual = useRef<AbortController | null>(null);
  const idDoPacote = useRef('');
  const [acao, setAcao] = useState<'disparar' | null>(null);
  const { comando, setComando, erro, setErro } = useComandoRemoto(token, tratar);
  const [ocupado, setOcupado] = useState(false);
  const pacoteEmAndamento = !!comando && ['pendente', 'na-fila', 'entregue'].includes(comando.estado);
  const editar = ['dono', 'editor'].includes(p.papel ?? '');
  const semModelo = p.itens.some(i => i.situacao === 'planejado' && (!i.agente || !i.modelo));
  const bloqueio = bloqueioDoDisparo(p, pendencia);
  useEffect(() => () => envioAtual.current?.abort(), []);
  async function gerarPacote() {
    if (!editar || ocupado || pacoteEmAndamento) return;
    const c = new AbortController(); envioAtual.current = c;
    setOcupado(true); setErro('');
    try {
      const hosts = await api.maquinasRemotas(token, c.signal);
      const host = hosts.find(m => m.maquinaId === consulta.get('maquina')) ?? (hosts.length === 1 ? hosts[0] : undefined);
      if (!host) throw new Error('Abra o Board e use a máquina do projeto para gerar o pacote.');
      idDoPacote.current ||= crypto.randomUUID().replaceAll('-', '');
      const r = await api.enviarComandoRemoto(token, { id: idDoPacote.current, maquinaId: host.maquinaId, tipo: 'projeto',
        texto: JSON.stringify({ acao: 'artefato', projeto: p.slug }), dispositivo: dispositivoAtual() }, c.signal);
      if (!c.signal.aborted) { setComando(r); idDoPacote.current = ''; }
    } catch (e) { if (!c.signal.aborted) setErro(tratar(e)); }
    finally { if (!c.signal.aborted) setOcupado(false); }
  }
  return <>
    <div className="projeto-acoes">
      {/* (visual · item 4) A primeira ação: o Board com o projeto escolhido no Executando, à vista (/board?projeto=<slug>). */}
      <Link className="botao botao-fantasma projeto-acompanhar" to={`/board?projeto=${encodeURIComponent(p.slug)}`}
        title="Abre o Board com este projeto escolhido em Projetos em execução e o Executando à vista.">↗ Acompanhar</Link>
      <button className="botao" disabled={!editar || ocupado || pacoteEmAndamento} title={pacoteEmAndamento ? 'Um pedido deste projeto está em andamento.' : !editar ? 'Exige editor ou dono do projeto.' : 'Gera o projeto inteiro no host, sem confirmação.'} onClick={() => void gerarPacote()}>Gerar pacote</button>
      <button className="botao botao-fantasma" disabled={!editar || !!bloqueio || p.situacao !== 'aprovado'} title={bloqueio ?? ''} onClick={() => setAcao('disparar')}>{p.situacao === 'aprovado' ? 'Disparar projeto' : 'Aprovar e disparar'}</button>
      <button className="botao botao-fantasma" disabled={!editar} title="Consultar e editar os itens na aba Ondas" onClick={() => { const q = new URLSearchParams(consulta); q.set('visao', 'ondas'); setConsulta(q); }}>Editar projeto</button>
    </div>
    {bloqueio && <div className="projeto-bloqueio" role="status"><strong>Disparo bloqueado · conferir matriz e plano</strong><p>{pendencia} {semModelo && 'Há itens sem agente/modelo selecionado.'} Abra Impactos para consultar a definição.</p></div>}
    {acao && <PedidoAoHost token={token} titulo={`Disparar projeto · ${p.nome}`} pedido={{ acao, projeto: p.slug }}
      nota="O host confere as permissões e o plano antes de executar. Enfileirar não confirma execução."
      enviado={r => { setComando(r); setAcao(null); }} cancelar={() => setAcao(null)} tratar={tratar} />}
    <EstadoDoPedido comando={comando} />
    {erro && <p className="erro" role="alert">{erro}</p>}
  </>;
}
