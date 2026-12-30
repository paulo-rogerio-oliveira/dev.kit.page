import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AcaoHumanaDoItem } from '../api/cicloDosItens';
import type { ItemDoProjeto, Projeto } from '../api/projetos';
import { EditorDoItem } from './projetos/EditorDoItem';
import { DecisaoDoItem, motivoSemDecisao } from './DecisaoDoItem';
import { MenuDeAcoes } from './MenuDeAcoes';
import { useSessao } from '../sessao';
import { destinoDoAcompanhar } from './projetos/acompanhar';

const estados: Record<string, string> = { planejado: 'Planejado', rodando: 'Rodando', integrado: 'Integrado', falhou: 'Falhou', pergunta: 'Pergunta',
  'concluido-manual': 'Concluído pelo dev', cancelado: 'Cancelado pelo dev' };
export function fluxoDoItem(projeto: Projeto, item: ItemDoProjeto) {
  const valor = item.fluxo || projeto.fluxoPadrao || '';
  const nome = valor.startsWith('ref:') ? valor.slice(4).split('@')[0].split(':').slice(1).join(':').replace(/-/g, ' ') : valor;
  return `${nome || 'Fluxo pendente'} · ${item.fluxo ? 'item' : projeto.fluxoPadrao ? 'projeto' : 'escolha pendente'}`;
}

/**
 * As ondas do plano. (repo-e-matriz · item 9, proposta projeto-ondas v4 e pedidos do dev de 27/12 18:59, 19:03 e 19:08) A aba é
 * só as ondas e os cards, sem resumo, agrupadores nem textos acessórios: cada card tem o estado, o menu ··· (Concluir
 * manualmente e Cancelar item), o título, o ✎ Editar e o ↗ Acompanhar. O clique no card (ou no título, pelo teclado) abre o
 * MESMO modal do Editar, que reúne o detalhamento do item; o painel de detalhamento ao lado saiu, como a busca e os filtros.
 * O + Novo item mora no ··· das ações do projeto e chega aqui pelo parâmetro `item=novo`. A onda atual só é destacada com o
 * projeto em andamento (nula antes do disparo).
 */
export function OndasDoProjeto({ projeto, itens, ondaAtual, salvo, tratar }: {
  projeto: Projeto; itens: ItemDoProjeto[]; ondaAtual: number | null; salvo: (p: Projeto) => void; tratar: (e: unknown) => string;
}) {
  const { sessao } = useSessao();
  const [consulta, setConsulta] = useSearchParams();
  const [editor, setEditor] = useState<ItemDoProjeto | 'novo' | null>(null);
  const [decisao, setDecisao] = useState<{ numero: number; acao: AcaoHumanaDoItem } | null>(null);
  const [mensagem, setMensagem] = useState('');
  const editar = ['dono', 'editor'].includes(projeto.papel ?? '') && !['fechando', 'concluido'].includes(projeto.situacao);
  const ondas = [...new Set(itens.map(i => i.onda))].sort((a, b) => a - b);
  const pedidoDoNovo = editar && consulta.get('item') === 'novo';
  const consultaAtual = useRef(consulta);
  consultaAtual.current = consulta;
  useEffect(() => {
    if (!pedidoDoNovo) return;
    setEditor('novo');
    const q = new URLSearchParams(consultaAtual.current); q.delete('item'); setConsulta(q, { replace: true });
  }, [pedidoDoNovo, setConsulta]);
  const abrir = (i: ItemDoProjeto) => { setMensagem(''); setEditor(i); };
  // O clique em qualquer parte do card abre o modal; os botões e o link dele fazem só o que dizem.
  const noCard = (e: MouseEvent, i: ItemDoProjeto) => { if (!(e.target as HTMLElement).closest('button, a, [role=menu]')) abrir(i); };
  return <div className="projeto-ondas-painel">
    {mensagem && <p role="status">{mensagem}</p>}
    {itens.length === 0 && <p role="status">Ainda sem itens no plano.</p>}
    <div className="projeto-ondas">{ondas.map(onda => <section className="projeto-onda" key={onda} aria-label={`Onda ${onda}`} aria-current={onda === ondaAtual ? 'step' : undefined}>
      <h3>Onda {onda}</h3>
      {itens.filter(i => i.onda === onda).map(i => {
        const semDecisao = motivoSemDecisao(projeto, i);
        const editavel = editar && i.situacao === 'planejado';
        return <div className="projeto-item" key={i.numero} onClick={e => noCard(e, i)}
          title="Abre o item no modal: os campos e o detalhamento (situação, execução, componentes, repositórios, proposta e histórico).">
          <div className="projeto-item-topo"><span className={`projeto-situacao ${i.situacao}`}>{estados[i.situacao] ?? i.situacao}</span>
            <MenuDeAcoes rotulo={`Mais ações do item ${i.numero}`} acoes={(['concluir-manualmente', 'cancelar-item'] as const).map(acao => ({
              rotulo: acao === 'cancelar-item' ? 'Cancelar item' : 'Concluir manualmente', perigo: acao === 'cancelar-item',
              desabilitada: !!semDecisao, motivo: semDecisao || (acao === 'cancelar-item'
                ? 'Retira o trabalho restante após confirmação com motivo; entrega e histórico são preservados.'
                : 'Revisa o efeito nas ondas e confirma com motivo; não conta como integrado.'),
              aoEscolher: () => { setMensagem(''); setDecisao({ numero: i.numero, acao }); },
            }))} /></div>
          <h4><button type="button" className="projeto-item-seletor" onClick={() => abrir(i)}>{i.numero} · {i.titulo}</button></h4>
          <div className="projeto-item-acoes-do-card">
            {editar && <button type="button" className="botao botao-fantasma" disabled={!editavel} onClick={() => abrir(i)} aria-label={`Editar item ${i.numero}`}
              title={editavel ? 'Abre o item no modal Editar; salvar não dispara.' : 'Só o item planejado é editável; o clique no card abre o detalhamento.'}><span aria-hidden="true">✎</span> Editar</button>}
            <Link className="projeto-item-acompanhar" to={destinoDoAcompanhar(projeto.slug)} aria-label={`Acompanhar item ${i.numero}`}
              title="Abre o Executando do Board filtrado pelo projeto, com as execuções deste item."><span aria-hidden="true">↗</span> Acompanhar</Link>
          </div>
        </div>;
      })}
    </section>)}</div>
    {editor && <EditorDoItem key={editor === 'novo' ? 'novo' : editor.numero} projeto={projeto} item={editor === 'novo' ? null : editor}
      editavel={editor === 'novo' ? editar : editar && editor.situacao === 'planejado'} fechar={() => setEditor(null)} tratar={tratar}
      salvo={p => { salvo(p); setEditor(null); setMensagem('Item salvo. O plano aguarda aprovação; nenhuma execução foi disparada.'); }} />}
    {decisao && sessao && <DecisaoDoItem key={`${projeto.id}-${decisao.numero}-${decisao.acao}`} projeto={projeto} numero={decisao.numero}
      acao={decisao.acao} token={sessao.token} atualizar={salvo} fechar={() => setDecisao(null)}
      registrada={() => { setDecisao(null); setMensagem('Decisão registrada no recibo. A integração e a parada física continuam sendo conferidas separadamente.'); }} />}
  </div>;
}
