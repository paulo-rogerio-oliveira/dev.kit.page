import { useEffect, useRef, useState } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import { recursoDoCicloDosItens, type AcaoHumanaDoItem, type ImpactoDaDecisaoDoItem } from '../api/cicloDosItens';
import type { ItemDoProjeto, Projeto } from '../api/projetos';
import { formatar } from '../formatar';
import { espelhoNoResumo, estadoDoItem } from './projetos/situacaoDoProjeto';

export const encerrado = (i: ItemDoProjeto) => !!i.decisaoHumana || ['concluido-manual', 'cancelado'].includes(i.situacao);
const podeDecidir = (p: Projeto) => ['dono', 'editor'].includes(p.papel ?? '') && p.situacao !== 'concluido';
const rotulo = (acao: AcaoHumanaDoItem) => acao === 'cancelar-item' ? 'Cancelar item' : 'Concluir manualmente';
const semCompatibilidade = 'Esta API ainda não oferece as decisões humanas de item. Atualize o serviço.';

/**
 * (repo-e-matriz · item 9) Por que a decisão humana não vale para o item agora — o motivo do Concluir manualmente e do
 * Cancelar item desligados no menu ··· do card —, ou vazio. A compatibilidade da API é conferida ao escolher a ação.
 */
export function motivoSemDecisao(projeto: Projeto, item: ItemDoProjeto) {
  if (!podeDecidir(projeto)) return 'Somente dono ou editor pode decidir em um projeto aberto.';
  return encerrado(item) ? 'O item já foi encerrado pelo dev. Consulte o histórico no modal do item.' : '';
}

const curto = (url: string) => url.replace(/\.git$/, '').split(/[/:]/).filter(Boolean).slice(-2).join('/');
const papelDe = (p: Projeto) => p.papel === 'dono' ? 'Dono' : p.papel === 'editor' ? 'Editor' : p.papel === 'leitor' ? 'Leitor' : 'Acesso ainda não confirmado';

/**
 * (repo-e-matriz · item 9, pedido do dev de 27/12 19:08) O detalhamento do item, que saiu do painel ao lado das ondas e mora no
 * modal do item (o mesmo do Editar): a situação, a sessão e a execução, os componentes, os repositórios, os dependentes, a
 * proposta fixada e o histórico (o recibo da decisão humana). Só leitura: as decisões ficam no menu ··· do card.
 */
export function DetalheDoItem({ projeto, item }: { projeto: Projeto; item: ItemDoProjeto }) {
  const recibo = item.decisaoHumana;
  const sessoes = [...new Set((item.reservasDeEscrita?.reservas ?? []).map(r => r.sessao).filter(Boolean))];
  const propostas = item.design?.propostas ?? [];
  return <section className="projeto-item-detalhe" aria-label={`Detalhe do item ${item.numero}`}>
    <h3>Detalhamento</h3>
    <dl className="projeto-item-informacoes">
      <div><dt>Situação</dt><dd>{recibo ? rotulo(recibo.acao) : item.situacao} · onda {item.onda}</dd></div>
      <div><dt>Sessão e execução</dt><dd>{item.branch ? `Branch: ${item.branch}. ` : 'Sem branch registrado. '}
        {sessoes.length ? `Sessão ${sessoes.join(', ')}.` : 'Sem sessão em execução.'}</dd></div>
      {/* (boards-estados, item 5) O work item do item no espelho, que saiu do card: o tipo, o id e o estado configurado para a fase. */}
      {item.workItemId > 0 && <div><dt>Work item</dt><dd title={espelhoNoResumo(projeto) ? 'Estado configurado no espelho para a fase do item.' : undefined}>
        {item.tipo?.trim() || 'Work item'} #{item.workItemId}{espelhoNoResumo(projeto) && ` · ${estadoDoItem(item, projeto.estadosNoBoard)}`}</dd></div>}
      <div><dt>Componentes</dt><dd>{item.componentes.join(', ') || 'Nenhum componente registrado'}</dd></div>
      <div><dt>Repositórios</dt><dd>{(item.repositorios.length ? item.repositorios : projeto.repositorios).map(curto).join(' · ') || 'Os do projeto'}</dd></div>
      <div><dt>Dependentes</dt><dd>{projeto.itens.filter(i => i.dependencias.includes(item.numero)).map(i => i.numero).join(', ') || 'Nenhum item depende deste no plano registrado'}</dd></div>
      <div><dt>Proposta fixada</dt><dd>{propostas.length
        ? propostas.map(r => `${r.projeto}/${r.tela}/v${r.versao}`).join(' · ')
        : item.design?.alteraTela ? 'Proposta visual ausente' : 'Sem proposta visual vinculada'}</dd></div>
      <div><dt>Seu papel</dt><dd>{papelDe(projeto)}</dd></div>
      <div><dt>Histórico</dt><dd>{recibo ? `${formatar.dataHora(recibo.em)} · ${rotulo(recibo.acao)} · ${recibo.motivo}`
        : `Nenhuma decisão registrada para este item; situação atual: ${item.situacao}.`}</dd></div>
    </dl>
    {recibo && <div className="projeto-item-recibo" role="status">
      <strong>{recibo.acao === 'cancelar-item' ? 'Cancelado pelo dev' : 'Concluído pelo dev'}</strong>
      <p>{recibo.motivo}</p><p>Autor: {recibo.autor} · {formatar.dataHora(recibo.em)}</p>
      <p>Pedido: <code>{recibo.pedido}</code></p>
      {recibo.paradaPendente && <p>Pedido de parada registrado. A parada física depende da confirmação do host; as reservas são preservadas até essa confirmação.</p>}
    </div>}
    <p className="projetos-nota">Concluir manualmente e Cancelar item (no menu ··· do card) são distintos de Integrado e Excluir item. Entrega, histórico e commits já integrados são preservados.</p>
  </section>;
}

interface Confirmacao {
  acao: AcaoHumanaDoItem; motivo: string; pedido: string;
  original?: Projeto; impacto?: ImpactoDaDecisaoDoItem; erro: string;
}

/**
 * Consumidor do contrato do item4: efeitos vêm da simulação; só um clique humano aplica a decisão. (repo-e-matriz · item 9)
 * Aberto pela ação do menu ··· do card: ao montar, confere a compatibilidade da API e simula a ação escolhida; a confirmação
 * aplica com o motivo. `fechar` sai sem gravar; `registrada` recebe o projeto com o recibo.
 */
export function DecisaoDoItem({ projeto, numero, acao, token, atualizar, fechar, registrada }: {
  projeto: Projeto; numero: number; acao: AcaoHumanaDoItem; token: string; atualizar: (projeto: Projeto) => void;
  fechar: () => void; registrada: (projeto: Projeto) => void;
}) {
  const [modal, setModal] = useState<Confirmacao>({ acao, motivo: '', pedido: '', erro: '' });
  const [ocupado, setOcupado] = useState(true);
  const sequencia = useRef(0);
  const vivo = useRef(true);
  const atualizarRef = useRef(atualizar);
  atualizarRef.current = atualizar;
  const item = projeto.itens.find(i => i.numero === numero);

  useEffect(() => {
    vivo.current = true;
    void preparar(acao);
    return () => { vivo.current = false; sequencia.current++; };
    // A simulação inicial é só da ação escolhida no menu, ao abrir; a revisão seguinte é pedida pelo Reler e revisar.
  }, []);

  async function preparar(acaoEscolhida: AcaoHumanaDoItem, motivo = '') {
    const vez = ++sequencia.current;
    const pedido = crypto.randomUUID();
    setOcupado(true);
    setModal({ acao: acaoEscolhida, motivo, pedido, erro: '' });
    try {
      const recursos = await api.recursosDosProjetos(token);
      if (!vivo.current || sequencia.current !== vez) return;
      if (recursos.recursos?.includes(recursoDoCicloDosItens) !== true) throw new ErroDaApi(426, semCompatibilidade);
      const atual = await api.projetoComCicloDosItens(token, projeto.id);
      if (!vivo.current || sequencia.current !== vez) return;
      atualizarRef.current(atual);
      const alvo = atual.itens.find(i => i.numero === numero);
      if (!podeDecidir(atual)) throw new ErroDaApi(403, 'Seu acesso não permite decidir. Releia o projeto.');
      if (!alvo || encerrado(alvo)) throw new ErroDaApi(409, 'O item já foi encerrado ou não está mais disponível. Consulte o recibo e o histórico.');
      const impacto = await api.decidirItemDoProjeto(token, projeto.id, numero, { pedido, acao: acaoEscolhida, versaoEsperada: atual.versao });
      if (!vivo.current || sequencia.current !== vez) return;
      if (impacto.projeto.versao !== atual.versao) throw new ErroDaApi(409, 'O projeto mudou durante a simulação. Releia antes de confirmar.');
      setModal({ acao: acaoEscolhida, motivo, pedido, original: atual, impacto, erro: '' });
    } catch (falha) {
      if (vivo.current && sequencia.current === vez) setModal({ acao: acaoEscolhida, motivo, pedido, erro: mensagemDaFalha(falha) });
    } finally { if (vivo.current && sequencia.current === vez) setOcupado(false); }
  }

  async function confirmar() {
    if (!modal.impacto || !modal.original || ocupado || !modal.motivo.trim() || modal.motivo.length > 2000) return;
    const decisao = modal;
    const original = modal.original;
    const vez = ++sequencia.current;
    setOcupado(true);
    try {
      const resposta = await api.decidirItemDoProjeto(token, projeto.id, numero, {
        pedido: decisao.pedido, acao: decisao.acao, versaoEsperada: original.versao,
        aplicar: true, confirmar: true, motivo: decisao.motivo.trim(),
        confirmacao: `${original.slug}/${numero}/${decisao.acao}/remota:${original.versao}`,
      });
      if (!vivo.current || sequencia.current !== vez) return;
      atualizarRef.current(resposta.projeto);
      registrada(resposta.projeto);
    } catch (falha) {
      if (!vivo.current || sequencia.current !== vez) return;
      const erro = `${mensagemDaFalha(falha)} Releia e revise os efeitos antes de confirmar novamente.`;
      setModal({ ...decisao, impacto: undefined, original: undefined, erro });
      // Releitura não reaplica nem simula sozinha; o motivo continua no diálogo.
      try {
        const atual = await api.projetoComCicloDosItens(token, projeto.id);
        if (vivo.current && sequencia.current === vez) atualizarRef.current(atual);
      } catch { /* A falha original e o rascunho continuam visíveis; confirmar permanece bloqueado. */ }
    } finally { if (vivo.current && sequencia.current === vez) setOcupado(false); }
  }

  function sair() {
    if (ocupado) return;
    sequencia.current++;
    fechar();
  }

  if (!item) return <p role="status">Item não disponível no retrato atual.</p>;
  return <ConfirmacaoDoItem modal={modal} projeto={projeto} item={item} ocupado={ocupado} fechar={sair}
    motivo={texto => setModal(atual => ({ ...atual, motivo: texto }))}
    revisar={() => void preparar(modal.acao, modal.motivo)} confirmar={() => void confirmar()} />;
}

function ConfirmacaoDoItem({ modal, projeto, item, ocupado, fechar, motivo, revisar, confirmar }: {
  modal: Confirmacao; projeto: Projeto; item: ItemDoProjeto; ocupado: boolean; fechar: () => void;
  motivo: (texto: string) => void; revisar: () => void; confirmar: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    dialogo.current?.showModal();
    campo.current?.focus();
    return () => { document.documentElement.style.overflow = overflow; anterior?.focus(); };
  }, []);
  const cancelar = modal.acao === 'cancelar-item';
  return <dialog ref={dialogo} className="item-decisao-modal" aria-modal="true" aria-labelledby="item-decisao-titulo"
    onCancel={e => { e.preventDefault(); fechar(); }} onKeyDown={e => {
      if (e.key !== 'Tab') return;
      const controles = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('textarea, button:not(:disabled), a[href]'));
      const primeiro = controles[0], ultimo = controles.at(-1);
      if (!primeiro || !ultimo) return;
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    }}>
    <div className="item-decisao-punho" aria-hidden="true" />
    <h2 id="item-decisao-titulo">{cancelar ? 'Cancelar' : 'Concluir manualmente'} o item {item.numero}?</h2>
    <p className="item-decisao-alvo">{projeto.nome}<br /><code>{item.branch}</code></p>
    <div className="item-decisao-aviso"><strong>Decisão humana, não integração</strong>
      <p>O item sai do curso das ondas. Ele não passa a contar como integrado e não é excluído do plano.</p></div>
    <dl className="item-decisao-efeitos">
      <div><dt>Dependentes</dt><dd>{modal.impacto ? modal.impacto.dependentes.join(', ') || 'Nenhum item espera por este' : 'Aguardando revisão dos efeitos'}</dd></div>
      <div><dt>Entrega parcial</dt><dd>Branch e commits preservados</dd></div>
      <div><dt>Histórico</dt><dd>Continua acessível, com autor e data</dd></div>
      <div><dt>Já integrado</dt><dd>Nada é revertido</dd></div>
    </dl>
    {modal.impacto && <p className="item-decisao-consequencia">{modal.impacto.consequencia}</p>}
    <label htmlFor="item-decisao-motivo">Motivo da decisão</label>
    <textarea ref={campo} id="item-decisao-motivo" maxLength={2000} value={modal.motivo} readOnly={ocupado}
      onChange={e => motivo(e.target.value)} aria-describedby="item-decisao-ajuda" />
    <p id="item-decisao-ajuda" className="item-decisao-ajuda">O motivo é obrigatório, tem até 2.000 caracteres e fica registrado com o seu usuário.</p>
    {ocupado && <p role="status">Conferindo a decisão…</p>}
    {modal.erro && <p role="alert" className="erro">{modal.erro}</p>}
    <div className="item-decisao-botoes">
      <button className="botao botao-fantasma" disabled={ocupado} onClick={fechar}>Voltar</button>
      {!modal.impacto && !ocupado ? <button className="botao" onClick={revisar}>Reler e revisar</button>
        : <button className={`botao ${cancelar ? 'botao-perigo' : 'item-concluir'}`}
          disabled={ocupado || !modal.impacto || !modal.motivo.trim() || modal.motivo.length > 2000} onClick={confirmar}>{rotulo(modal.acao)}</button>}
    </div>
  </dialog>;
}
