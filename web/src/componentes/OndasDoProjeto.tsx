import { useState } from 'react';
import type { ItemDoProjeto, Projeto } from '../api/projetos';
import { EditorDoItem } from './projetos/EditorDoItem';
import { DecisaoDoItem } from './DecisaoDoItem';
import { useSessao } from '../sessao';
import { espelhoNoResumo, estadoDoItem } from './projetos/situacaoDoProjeto';

/**
 * (boards-estados, item 5) O work item do item no espelho: o tipo, o id e, com espelho, o estado configurado para a fase do
 * item (o board pode ter sido mexido à mão: o site mostra a configuração, não lê o estado do board).
 */
function WorkItemDoItem({ projeto, item }: { projeto: Projeto; item: ItemDoProjeto }) {
  if (item.workItemId <= 0) return null;
  const estado = espelhoNoResumo(projeto) ? estadoDoItem(item, projeto.estadosNoBoard) : '';
  return <span title={estado ? 'Estado configurado no espelho para a fase do item.' : undefined}>
    {item.tipo?.trim() || 'Work item'} #{item.workItemId}{estado && ` · ${estado}`}</span>;
}

const estados: Record<string, string> = { planejado: 'Planejado', rodando: 'Rodando', integrado: 'Integrado', falhou: 'Falhou', pergunta: 'Pergunta',
  'concluido-manual': 'Concluído pelo dev', cancelado: 'Cancelado pelo dev' };
const curto = (url: string) => url.replace(/\.git$/, '').split(/[/:]/).filter(Boolean).slice(-2).join('/');
export function fluxoDoItem(projeto: Projeto, item: ItemDoProjeto) {
  const valor = item.fluxo || projeto.fluxoPadrao || '';
  const nome = valor.startsWith('ref:') ? valor.slice(4).split('@')[0].split(':').slice(1).join(':').replace(/-/g, ' ') : valor;
  return `${nome || 'Fluxo pendente'} · ${item.fluxo ? 'item' : projeto.fluxoPadrao ? 'projeto' : 'escolha pendente'}`;
}

/**
 * As ondas do plano. (boards-estados, item 5) A onda atual só é destacada com o projeto em andamento (nula antes do disparo).
 * O card do item é o compacto da proposta: situação, Editar, título e a linha das dependências e do work item, que abre os
 * detalhes (fluxo, modelo, repositórios e branch) sem acrescentar linha. A barra dos itens (filtro, busca e + Item) vem
 * depois das ondas, como a composição da proposta, sem perder função.
 */
export function OndasDoProjeto({ projeto, itens, ondaAtual, salvo, tratar }: {
  projeto: Projeto; itens: ItemDoProjeto[]; ondaAtual: number | null; salvo: (p: Projeto) => void; tratar: (e: unknown) => string;
}) {
  const { sessao } = useSessao();
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [filtro, setFiltro] = useState('');
  const [busca, setBusca] = useState('');
  const [editor, setEditor] = useState<ItemDoProjeto | 'novo' | null>(null);
  const [mensagem, setMensagem] = useState('');
  const editar = ['dono', 'editor'].includes(projeto.papel ?? '') && !['fechando', 'concluido'].includes(projeto.situacao);
  const visiveis = itens.filter(i => (!filtro || i.situacao === filtro) && `${i.numero} ${i.titulo}`.toLocaleLowerCase().includes(busca.toLocaleLowerCase()));
  const ondas = [...new Set(itens.map(i => i.onda))].sort((a, b) => a - b);
  return <div className="projeto-ondas-painel">
    {mensagem && <p role="status">{mensagem}</p>}
    {visiveis.length === 0 && <p role="status">{itens.length ? 'Nenhum item corresponde aos filtros.' : 'Ainda sem itens no plano.'}</p>}
    <div className="projeto-ondas">{ondas.filter(o => visiveis.some(i => i.onda === o)).map(onda => <section className="projeto-onda" key={onda} aria-label={`Onda ${onda}`} aria-current={onda === ondaAtual ? 'step' : undefined}>
      <h3>Onda {onda}<small>{itens.filter(i => i.onda === onda && i.situacao === 'integrado').length} de {itens.filter(i => i.onda === onda).length}</small></h3>
      {visiveis.filter(i => i.onda === onda).map(i => <div className="projeto-item" key={i.numero}>
        <div className="projeto-item-topo"><span className={`projeto-situacao ${i.situacao}`}>{estados[i.situacao] ?? i.situacao}</span>
          {editar && <button className="botao botao-fantasma" disabled={i.situacao !== 'planejado'} onClick={() => setEditor(i)} aria-label={`Editar item ${i.numero}`}>Editar ↗</button>}</div>
        <h4><button className="projeto-item-seletor" aria-pressed={selecionado === i.numero}
          onClick={() => setSelecionado(i.numero)}>{i.numero} · {i.titulo}</button></h4>
        <details className="projeto-item-detalhes">
          <summary>{i.dependencias.length ? <span>Depende de: {i.dependencias.join(', ')}</span> : i.workItemId <= 0 && 'Sem dependências'}
            {i.dependencias.length > 0 && i.workItemId > 0 && ' · '}<WorkItemDoItem projeto={projeto} item={i} />
            <span className="somente-leitor"> · detalhes do item {i.numero}</span></summary>
          <p title={i.fluxo || projeto.fluxoPadrao || ''}>{fluxoDoItem(projeto, i)}</p>
          <span className="projeto-situacao">{i.agente && i.modelo ? `${i.agente} · ${i.modelo}` : 'Sem modelo selecionado'}</span>
          <p>{(i.repositorios.length ? i.repositorios : projeto.repositorios).map(curto).join(' · ')}</p>
          {i.branch && <code>{i.branch}</code>}
        </details>
      </div>)}
    </section>)}</div>
    {/* Depois das ondas no DOM também: a ordem do Tab e do leitor de tela é a mesma da tela. */}
    <div className="projeto-filtros-itens" role="group" aria-label="Filtrar itens">
      {['', 'planejado', 'rodando', 'integrado'].map(f => <button key={f} className="botao botao-fantasma" aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
        {f ? estados[f] : 'Todos'} · {itens.filter(i => !f || i.situacao === f).length}</button>)}
      <input aria-label="Buscar item" placeholder="Buscar item…" value={busca} onChange={e => setBusca(e.target.value)} />
      {editar && <button className="botao botao-fantasma" onClick={() => setEditor('novo')}>+ Item</button>}
    </div>
    {selecionado !== null && sessao && <DecisaoDoItem key={`${projeto.id}-${selecionado}`} projeto={projeto} numero={selecionado}
      token={sessao.token} atualizar={salvo} />}
    {editor && <EditorDoItem projeto={projeto} item={editor === 'novo' ? null : editor} fechar={() => setEditor(null)} tratar={tratar}
      salvo={p => { salvo(p); setEditor(null); setMensagem('Item salvo. O plano aguarda aprovação; nenhuma execução foi disparada.'); }} />}
  </div>;
}
