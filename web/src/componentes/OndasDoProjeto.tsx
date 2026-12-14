import { useState } from 'react';
import type { ItemDoProjeto, Projeto } from '../api/projetos';
import { useSessao } from '../sessao';
import { EditorDoItem } from './projetos/EditorDoItem';
import { anterioresTexto, bloqueioDoDisparo, EstadoDoPedido, itensTexto, jaDisparado, ondaNoBoard, PedidoAoHost, useComandoRemoto } from './projetos/PedidoAoHost';

const estados: Record<string, string> = { planejado: 'Planejado', rodando: 'Rodando', integrado: 'Integrado', falhou: 'Falhou', pergunta: 'Pergunta' };
const curto = (url: string) => url.replace(/\.git$/, '').split(/[/:]/).filter(Boolean).slice(-2).join('/');
export function fluxoDoItem(projeto: Projeto, item: ItemDoProjeto) {
  const valor = item.fluxo || projeto.fluxoPadrao || '';
  const nome = valor.startsWith('ref:') ? valor.slice(4).split('@')[0].split(':').slice(1).join(':').replace(/-/g, ' ') : valor;
  return `${nome || 'Fluxo pendente'} · ${item.fluxo ? 'item' : projeto.fluxoPadrao ? 'projeto' : 'escolha pendente'}`;
}

/**
 * A aba Ondas do projeto. (visual · item 8, proposta fixes-board-ondas v37) O DISPARAR ONDA N no título de cada onda com item
 * pronto — com o projeto aprovado e já disparado e o papel de editor ou dono, com ou sem autonomia —, pelo comando remoto ao host
 * do dev; a onda sem item pronto mostra só a dica do que aguarda, e a adiantada (com item aberto antes de a anterior terminar) diz
 * isso. (avaliação do código) O botão fica desabilitado, com o porquê, sem vaga no paralelismo e enquanto o pedido enviado não tem
 * resposta do host; a nota diz o que abre e o que espera vaga.
 */
export function OndasDoProjeto({ projeto, itens, ondaAtual, pendencia, salvo, tratar }: {
  projeto: Projeto; itens: ItemDoProjeto[]; ondaAtual: number; pendencia: string | null; salvo: (p: Projeto) => void; tratar: (e: unknown) => string;
}) {
  const { sessao } = useSessao();
  const [filtro, setFiltro] = useState('');
  const [busca, setBusca] = useState('');
  const [editor, setEditor] = useState<ItemDoProjeto | 'novo' | null>(null);
  const [mensagem, setMensagem] = useState('');
  const [ondaPedida, setOndaPedida] = useState<number | null>(null);
  const { comando, setComando, erro } = useComandoRemoto(sessao!.token, tratar);
  const editar = ['dono', 'editor'].includes(projeto.papel ?? '') && !['fechando', 'concluido'].includes(projeto.situacao);
  const disparaOnda = editar && projeto.situacao === 'aprovado' && jaDisparado(itens);
  const bloqueio = bloqueioDoDisparo(projeto, pendencia);
  // Um disparo por vez: enquanto o pedido enviado não tem a resposta do host, outro Disparar onda N espera.
  const emAndamento = comando && !['concluido', 'recusado', 'expirado', 'falhou'].includes(comando.estado)
    ? `O pedido ${comando.id} ainda está ${comando.estado}: espere a resposta do host antes de outro disparo.` : null;
  const paralelismo = Math.max(1, projeto.paralelismo);
  const visiveis = itens.filter(i => (!filtro || i.situacao === filtro) && `${i.numero} ${i.titulo}`.toLocaleLowerCase().includes(busca.toLocaleLowerCase()));
  const ondas = [...new Set(itens.map(i => i.onda))].sort((a, b) => a - b);
  return <div>
    <div className="projeto-filtros-itens" role="group" aria-label="Filtrar itens">
      {['', 'planejado', 'rodando', 'integrado'].map(f => <button key={f} className="botao botao-fantasma" aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
        {f ? estados[f] : 'Todos'} · {itens.filter(i => !f || i.situacao === f).length}</button>)}
      <input aria-label="Buscar item" placeholder="Buscar item…" value={busca} onChange={e => setBusca(e.target.value)} />
      {editar && <button className="botao botao-fantasma" onClick={() => setEditor('novo')}>+ Item</button>}
    </div>
    {mensagem && <p role="status">{mensagem}</p>}
    <EstadoDoPedido comando={comando} />
    {erro && <p className="erro" role="alert">{erro}</p>}
    {visiveis.length === 0 && <p role="status">{itens.length ? 'Nenhum item corresponde aos filtros.' : 'Ainda sem itens no plano.'}</p>}
    <div className="projeto-ondas">{ondas.filter(o => visiveis.some(i => i.onda === o)).map(onda => {
      const dica = ondaNoBoard(itens, onda, paralelismo);
      const pronto = disparaOnda && dica.prontos.length > 0;
      const umOuVarios = (n: number[]) => n.length === 1 ? 'o' : 'os';
      const esperaVaga = (n: number[]) => `${umOuVarios(n)} ${itensTexto(n)} ${n.length === 1 ? 'espera' : 'esperam'} vaga`;
      // "o item 6 espera vaga no paralelismo 2" — os prontos que não cabem agora (vazio quando todos cabem).
      const ficam = dica.esperamVaga.length ? `${esperaVaga(dica.esperamVaga)} no paralelismo ${paralelismo}` : '';
      const motivo = bloqueio ?? emAndamento ?? (dica.abrem.length === 0
        ? `O paralelismo do projeto (${paralelismo}) está ocupado: ${esperaVaga(dica.prontos)} — dispare quando um item em execução terminar.`
        : null);
      return <section className="projeto-onda" key={onda} aria-label={`Onda ${onda}`} aria-current={onda === ondaAtual ? 'step' : undefined}>
        <h3>Onda {onda}<span className="projeto-onda-direita">
          {disparaOnda && !pronto && dica.aguarda.length > 0 && <span className="projeto-onda-dica">aguarda {dica.aguarda.length === 1 ? 'o' : 'os'} {itensTexto(dica.aguarda)}</span>}
          {dica.adiantada && <span className="projeto-onda-dica">adiantada</span>}
          <small>{itens.filter(i => i.onda === onda && i.situacao === 'integrado').length} de {itens.filter(i => i.onda === onda).length}</small>
          {/* Abre e fecha o pedido da onda (vermelho com o pedido aberto, como na proposta); um pedido de onda por vez. */}
          {pronto && <button className="botao botao-primario botao-pequeno" disabled={!!motivo || (ondaPedida !== null && ondaPedida !== onda)}
            aria-expanded={ondaPedida === onda} aria-controls={ondaPedida === onda ? `pedido-da-onda-${onda}` : undefined}
            title={motivo ?? `Abre ${umOuVarios(dica.abrem)} ${itensTexto(dica.abrem)} da onda ${onda}${dica.anteriores.length ? ' sem esperar a onda anterior' : ''}`
              + `${ficam ? `; ${ficam}` : ''}; o host confere e dispara com as mesmas regras.`}
            onClick={() => setOndaPedida(ondaPedida === onda ? null : onda)}>Disparar onda {onda}</button>}
        </span></h3>
        {ondaPedida === onda && <div id={`pedido-da-onda-${onda}`}><PedidoAoHost token={sessao!.token} titulo={`Disparar onda ${onda} · ${projeto.nome}`}
          pedido={{ acao: 'disparar', projeto: projeto.slug, onda }} tratar={tratar}
          enviado={r => { setComando(r); setOndaPedida(null); }} cancelar={() => setOndaPedida(null)}
          nota={<>O pedido vai ao app do dev, que dispara a onda {onda} com as mesmas regras: abre só {umOuVarios(dica.abrem)} <b>{itensTexto(dica.abrem)}</b> (dependências integradas), no paralelismo {paralelismo}, com componentes, memória e disco conferidos, e deixa o recibo no histórico.{ficam ? ` ${ficam.charAt(0).toLocaleUpperCase()}${ficam.slice(1)}.` : ''}{dica.anteriores.length ? ` ${anterioresTexto(dica.anteriores)}` : ''} Enfileirar não confirma execução.</>} /></div>}
        {visiveis.filter(i => i.onda === onda).map(i => <div className="projeto-item" key={i.numero}>
          <div className="projeto-item-topo"><span className={`projeto-situacao ${i.situacao}`}>{estados[i.situacao] ?? i.situacao}</span>
            {editar && <button className="botao botao-fantasma" disabled={i.situacao !== 'planejado'} onClick={() => setEditor(i)} aria-label={`Editar item ${i.numero}`}>Editar ↗</button>}</div>
          <h4>{i.numero} · {i.titulo}</h4>
          <p>{i.dependencias.length ? `Depende de: ${i.dependencias.join(', ')}` : 'Sem dependências'}</p>
          <p title={i.fluxo || projeto.fluxoPadrao || ''}>{fluxoDoItem(projeto, i)}</p>
          <span className="projeto-situacao">{i.agente && i.modelo ? `${i.agente} · ${i.modelo}` : 'Sem modelo selecionado'}</span>
          <p>{(i.repositorios.length ? i.repositorios : projeto.repositorios).map(curto).join(' · ')}</p>
          {i.branch && <code>{i.branch}</code>}
          {i.workItemId > 0 && <small>Work item #{i.workItemId}</small>}
        </div>)}
      </section>;
    })}</div>
    {editor && <EditorDoItem projeto={projeto} item={editor === 'novo' ? null : editor} fechar={() => setEditor(null)} tratar={tratar}
      salvo={p => { salvo(p); setEditor(null); setMensagem('Item salvo. O plano aguarda aprovação; nenhuma execução foi disparada.'); }} />}
  </div>;
}
