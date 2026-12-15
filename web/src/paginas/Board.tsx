import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { comRetorno } from '../navegacao';
import { Topo } from '../componentes/Topo';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { CatalogoRemoto, MaquinaRemota, RetratoDaMaquina } from '../api/remoto';
import { dispositivoAtual, type DecisaoPendente, type PendenciaRemota, type ResponderDecisao } from '../api/remoto';
import { BotaoDeDetalhes, BotaoDeDispensar, CartaoDaDecisao, OrigemDaPendencia, RevisaoDaDecisao, type AoDecidir, type AoDispensar } from '../componentes/DecisoesRemotas';
import { ImagemAmpliada, MiniaturaDoDesign } from '../componentes/AnexosDoChat';
import { useSessao } from '../sessao';
import { prepararBoardPwa } from '../boardPwa';
import { AvisosDoBoard, HistoricoDeAvisos, NotificacoesDoBoard, pendenciasNovas, useAvisosDoBoard } from '../componentes/NotificacoesDoBoard';
import { Abas } from '../componentes/Abas';
import { Chips } from '../componentes/Chips';
import { filtrarPorDia, periodoDaUrl, periodosDoDia, type PeriodoDoDia } from '../componentes/filtroDeDia';
import { ChatRemoto, type RascunhoDoChat } from '../componentes/ChatRemoto';
import { contextoVazio } from '../componentes/ContextoDoChatRemoto';
import { BotaoDoDevKit, FaixaDoAcionamento, useControleDoDevKit } from '../componentes/ControleDoDevKit';
import { useConversaRemota } from '../componentes/useConversaRemota';
import { ChatDaTask } from '../componentes/ChatDaTask';
import { useCatalogoRemoto } from '../componentes/useCatalogoRemoto';
import { DesfechoDaCriacao, NovoDesignNoBoard, NovoProjetoNoBoard, useCriacaoRemota, type CriacaoDoBoard } from '../componentes/CriacaoRemota';
import { PacoteDoBoard } from '../componentes/PacoteDoBoard';
import { ArtefatosLocaisDoCard } from '../componentes/ArtefatosLocaisDoCard';
import { VinculoDoServico } from '../componentes/VinculoDoServico';
import { ImpactosDaTask } from '../componentes/matrix/Impactos';
import { foiDisparado } from '../componentes/projetos/situacaoDoProjeto';
import './Board.css';
import '../componentes/ChatRemoto.css';

const atualizacaoMs = 15_000;

function idade(data: string | null | undefined, agora: number) {
  if (!data) return 'ainda não recebida';
  const segundos = Math.max(0, Math.floor((agora - Date.parse(data)) / 1000));
  if (!Number.isFinite(segundos)) return 'data indisponível';
  if (segundos < 60) return `há ${segundos} s`;
  if (segundos < 3600) return `há ${Math.floor(segundos / 60)} min`;
  return `há ${Math.floor(segundos / 3600)} h`;
}

/** Listas longas do painel mostram as primeiras entradas e um Ver mais (US #858: menos coisa renderizada de uma vez). */
const primeirasEntradas = 5;

function VerMais({ total, todos, alternar }: { total: number; todos: boolean; alternar: () => void }) {
  if (total <= primeirasEntradas) return null;
  return <button className="br-mais" aria-expanded={todos} onClick={alternar}>{todos ? 'Ver menos' : `Ver mais (${total - primeirasEntradas})`}</button>;
}

function PendenciaSemDados({ pendencia: p, dispensada, dispensar }: { pendencia: PendenciaRemota; dispensada: boolean; dispensar: AoDispensar }) {
  const [aberto, setAberto] = useState(false);
  const detalhes = `board-pendencia-${encodeURIComponent(p.id)}-detalhes`;
  return <section className={`br-card br-need br-decisao-card br-compacta${dispensada ? ' br-dispensada' : ''}`} aria-label={p.titulo}>
    <div className="br-decisao-titulo"><b>{p.titulo}</b><BotaoDeDispensar pendencia={p} dispensada={dispensada} dispensar={dispensar} /></div>
    <OrigemDaPendencia pendencia={p} />
    <div id={detalhes} className="br-detalhes">{aberto && <>{p.pergunta && <p>{p.pergunta}</p>}{p.jaTentei && <p>{p.jaTentei}</p>}</>}</div>
    <p className="br-note">Aguardando os dados da decisão.</p>
    <div className="br-row"><BotaoDeDetalhes aberto={aberto} alternar={() => setAberto(a => !a)} controla={detalhes} /></div>
  </section>;
}

/** O projeto que já saiu do andamento: concluído ou em fechamento (ondas encerradas: itens integrados ou retirados, ajuste 8). */
function projetoTerminando(situacao: string) { return situacao === 'concluido' || situacao === 'fechando'; }

/**
 * (runners · item 6, F10) Em fechamento, as ondas ENCERRARAM; só com todos os itens integrados elas integraram. O item retirado
 * por decisão humana não vira integrado — no retrato ele ainda chega como planejado (limite F5), então a frase conta os integrados.
 */
function emFechamento(integrados: number, total: number) {
  return integrados === total ? 'em fechamento · todos os itens integrados' : `em fechamento · ondas encerradas · ${integrados} de ${total} integrados`;
}

/**
 * (boards-estados, item 5) A situação no card do projeto. O aprovado se divide em aguardando disparo e em execução pela
 * marca de disparo do retrato (`disparadoEm`, r3), com a regra da página do projeto (`foiDisparado`). Sem a marca (o
 * dev.kit anterior), vale como antes um item que saiu do planejado ou uma execução do projeto no retrato.
 */
function situacaoNoCard(p: { situacao: string; ondaAtual: number; disparadoEm?: string | null }, itens: { situacao: string }[], ondas: number, emExecucao: boolean) {
  const rodando = itens.filter(i => i.situacao === 'rodando').length;
  if (p.situacao === 'concluido') return 'incorporado ao projeto';
  if (p.situacao === 'fechando') return emFechamento(itens.filter(i => i.situacao === 'integrado').length, itens.length);
  if (p.situacao === 'rascunho') return 'rascunho';
  if (p.situacao === 'aguardando') return 'aguardando aprovação';
  if (p.situacao === 'pausado') return `pausado · onda ${p.ondaAtual} de ${ondas}`;
  if (p.situacao === 'aprovado' && !emExecucao && !foiDisparado(p.disparadoEm, itens.some(i => i.situacao !== 'planejado')))
    return 'aprovado · aguardando disparo';
  return `${p.situacao === 'aprovado' ? 'em execução · ' : ''}onda ${p.ondaAtual} de ${ondas} · ${rodando} rodando`;
}

/** As pendências do retrato que o dev fechou no site (correções do board remoto): a decisão marcada ou a dispensa local. */
function dispensadasDe(pendencias: PendenciaRemota[], decisoes: DecisaoPendente[], locais: Map<string, boolean>) {
  return new Set(pendencias.filter(p => locais.get(p.id) ?? decisoes.find(d => d.pendencia.id === p.id)?.dispensada).map(p => p.id));
}

/**
 * (visual · item 4) O ACOMPANHAR do projeto no Board: o slug do endereço (/board?projeto=<slug> — o botão do cartão e o de /projetos),
 * quem o escolhe e quem o desfaz (o Todos os projetos da faixa e a troca manual no select).
 */
interface AcompanhamentoDoBoard { acompanhado: string; acompanhar: (slug: string) => void; deixarDeAcompanhar: () => void }

function ConteudoDoBoard({ foto, agora, periodo, decisoes, destacada, desabilitado, decidir, revisar, designs, criacao, dispensadas, dispensar, abrirTask, solicitarImpactos, consultarArtefatos, acompanhamento: { acompanhado, acompanhar, deixarDeAcompanhar } }: { foto: RetratoDaMaquina | null; agora: number; periodo: PeriodoDoDia; decisoes: DecisaoPendente[]; destacada: string; desabilitado: boolean; decidir: AoDecidir; revisar: (d: DecisaoPendente) => void; designs: NonNullable<CatalogoRemoto['designs']>; criacao: CriacaoDoBoard; dispensadas: Set<string>; dispensar: AoDispensar; abrirTask: (id: string) => void; solicitarImpactos: (id: string, motivo?: string) => void; consultarArtefatos: () => void; acompanhamento: AcompanhamentoDoBoard }) {
  const local = useLocation();
  const origem = local.pathname + local.search + local.hash;
  const retrato = foto?.retrato;
  const [todosOsProjetos, setTodosOsProjetos] = useState(false);
  const [todosOsDesigns, setTodosOsDesigns] = useState(false);
  const [todasAsExecucoes, setTodasAsExecucoes] = useState(false);
  const [projetoDasExecucoes, setProjetoDasExecucoes] = useState('');
  const [vistas, setVistas] = useState<'pendentes' | 'dispensadas'>('pendentes');
  const [ampliada, setAmpliada] = useState<{ titulo: string; link: string } | null>(null);
  // (ajuste 8) O painel lista os projetos em andamento; o "Mostrar concluídos" traz os concluídos e os em fechamento.
  const [comConcluidos, setComConcluidos] = useState(false);
  const todosOsRecebidos = retrato?.projetos ?? [];
  const terminando = todosOsRecebidos.filter(p => projetoTerminando(p.situacao)).length;
  const projetos = comConcluidos ? todosOsRecebidos : todosOsRecebidos.filter(p => !projetoTerminando(p.situacao));
  const recebidas = retrato?.fluxos ?? [];
  // O filtro de dia vale para as execuções; as pendências nunca são escondidas por data — só a que o dev fechou no site.
  const noPeriodo = filtrarPorDia(recebidas, periodo, agora);
  // (visual · item 4, proposta visual-board-acompanhar v1) O projeto ACOMPANHADO escolhe o projeto em Projetos em execução — também o
  // que não tem execução (o select o mostra com 0) — e traz o Executando à vista, com a faixa. O projeto do endereço que não está no
  // retrato desta máquina não filtra nada. O filtro é o do retrato (o projeto de cada execução pela régua do dev.kit, a mesma da tela
  // Fluxos e do devcli processos --projeto).
  const acompanhadoNoRetrato = acompanhado && todosOsRecebidos.some(p => p.slug === acompanhado) ? acompanhado : '';
  const nomeDoAcompanhado = todosOsRecebidos.find(p => p.slug === acompanhadoNoRetrato)?.nome ?? acompanhadoNoRetrato;
  const projetosEmExecucao = [...new Set([...recebidas.map(f => f.projeto).filter((p): p is string => !!p),
    ...(acompanhadoNoRetrato ? [acompanhadoNoRetrato] : [])])].sort();
  const projetoAtivo = acompanhadoNoRetrato
    || (projetoDasExecucoes === '-' || projetosEmExecucao.includes(projetoDasExecucoes) ? projetoDasExecucoes : '');
  const execucoes = noPeriodo.filter(f => !projetoAtivo || (f.projeto || '-') === projetoAtivo);
  const executando = useRef<HTMLHeadingElement>(null);
  const [pedidoDeFoco, setPedidoDeFoco] = useState(0);
  // O foco vai ao Executando filtrado: à vista no painel, com o título focado (o leitor de tela anuncia), a cada Acompanhar.
  useEffect(() => {
    if (!acompanhadoNoRetrato) return;
    executando.current?.scrollIntoView?.({ block: 'start' });
    executando.current?.focus({ preventScroll: true });
  }, [acompanhadoNoRetrato, pedidoDeFoco]);
  function acompanharProjeto(slug: string) { setProjetoDasExecucoes(''); setTodasAsExecucoes(false); acompanhar(slug); setPedidoDeFoco(n => n + 1); }
  const todas = retrato?.pendencias ?? [];
  const abertas = todas.filter(p => !dispensadas.has(p.id));
  const fechadas = todas.filter(p => dispensadas.has(p.id));
  const mostradas = vistas === 'dispensadas' ? fechadas : abertas;
  return <>
    <div className="br-secao-titulo"><h2>Precisa de você · {abertas.length}</h2>
      {(fechadas.length > 0 || vistas === 'dispensadas') && <Chips rotulo="Filtro das pendências" valor={vistas} aoMudar={setVistas}
        opcoes={[{ valor: 'pendentes', rotulo: 'Pendentes' }, { valor: 'dispensadas', rotulo: 'Dispensadas', contagem: fechadas.length }]} />}</div>
    {mostradas.map(p => {
      const d = decisoes.find(d => d.pendencia.id === p.id);
      return d ? <CartaoDaDecisao key={`${p.id}-${d.snapshotId}`} decisao={{ ...d, dispensada: dispensadas.has(p.id) }} destacada={destacada === p.id} desabilitado={desabilitado} decidir={decidir} revisar={revisar} dispensar={dispensar} />
        : <PendenciaSemDados key={p.id} pendencia={p} dispensada={dispensadas.has(p.id)} dispensar={dispensar} />;
    })}
    {!todas.length && <p className="br-note">Nenhuma pendência recebida.</p>}
    {!!todas.length && !mostradas.length && <p className="br-note">{vistas === 'dispensadas' ? 'Nenhum card dispensado.' : 'Nenhuma pendência aberta: as outras foram dispensadas no site.'}</p>}
    <p className="br-note">Confira os detalhes antes de decidir. O texto do chat nunca aprova.</p>
    {/* (item 4) Os projetos abrem a página Projetos no projeto, e o Novo projeto cria pelo dev.kit da máquina. */}
    <div className="br-secao-titulo"><h2>Projetos{projetos.length > 0 && ` · ${projetos.length}`}</h2>
      <Link className="br-ver" to={comRetorno('/projetos', origem)}>Ver todos</Link>
      <button className="br-btn br-novo" disabled={criacao.desabilitado} title={criacao.motivo} onClick={() => criacao.abrir('projeto')}>+ Novo projeto</button></div>
    {(todosOsProjetos ? projetos : projetos.slice(0, primeirasEntradas)).map(p => {
      const itens = p.itens ?? [];
      const integrados = itens.filter(i => i.situacao === 'integrado').length;
      const ondas = Math.max(p.ondaAtual, ...itens.map(i => i.onda));
      // (controle-v4, item 2) O card abre o projeto e, embaixo, gera artefato e mostra os últimos links. (visual · item 4) O
      // Acompanhar é a primeira ação; o cartão acompanhado fica com o contorno azul.
      return <div className={`br-card br-proj-card${p.slug === acompanhadoNoRetrato ? ' br-foco' : ''}`} key={p.slug}>
        <Link className="br-proj br-abrir" to={comRetorno(`/projetos?slug=${encodeURIComponent(p.slug)}`, origem)} aria-label={`Abrir ${p.nome}`}>
          <b>{p.nome}<span>{integrados} de {itens.length}</span></b>
          <div className="br-bar" role="progressbar" aria-label={`Progresso de ${p.nome}`} aria-valuenow={integrados} aria-valuemin={0} aria-valuemax={itens.length || 1}><i style={{ width: `${itens.length ? integrados / itens.length * 100 : 0}%` }} /></div>
          <small>{situacaoNoCard(p, itens, ondas, recebidas.some(f => f.projeto === p.slug))}</small>
        </Link>
        <div className="br-proj-acoes">
          <button type="button" className="br-btn br-acompanhar" aria-label={`Acompanhar ${p.nome}`} aria-pressed={p.slug === acompanhadoNoRetrato}
            title="Escolhe este projeto em Projetos em execução e traz o Executando à vista, com a faixa Acompanhando."
            onClick={() => acompanharProjeto(p.slug)}>↗ Acompanhar</button>
          <Link className="br-btn br-abrir-projeto" to={comRetorno(`/projetos?slug=${encodeURIComponent(p.slug)}`, origem)} aria-label={`Abrir o projeto ${p.nome}`}>Abrir projeto</Link>
        </div>
        {p.artefatosLocais && <ArtefatosLocaisDoCard locais={p.artefatosLocais} slug={p.slug} maquina={foto?.maquina}
          atualizado={!!foto && agora - Date.parse(foto.recebidoEm) < 90_000 && agora - Date.parse(foto.recebidoEm) >= -5000}
          operarPreview={async pedido => { await criacao.operarPreview(pedido); }} consultar={consultarArtefatos}
          desabilitado={criacao.desabilitado || desabilitado} />}
        <PacoteDoBoard nome={p.nome} slug={p.slug} criacao={criacao}
          previsaoRemota={p.previsaoDoPacote} skillNoRetrato={p.skillDoPacote} configuracaoNoRetrato={p.configuracaoDoPacote}
          locais={p.artefatosLocais}
          repositorios={p.repositorios ?? []} branch={p.branch ?? ''} estados={p.artefatos ?? []} capacidade={p.podeGerarArtefato === true}
          desabilitado={criacao.desabilitado || desabilitado || p.podeGerarArtefato === false}
          agora={agora} />
      </div>;
    })}
    <VerMais total={projetos.length} todos={todosOsProjetos} alternar={() => setTodosOsProjetos(t => !t)} />
    {(terminando > 0 || comConcluidos) && <label className="br-interruptor">
      <input type="checkbox" checked={comConcluidos} onChange={e => setComConcluidos(e.target.checked)} />
      Mostrar concluídos{terminando > 0 && ` (${terminando})`}
    </label>}
    {!todosOsRecebidos.length && <p className="br-note">Nenhum projeto recebido.</p>}
    {!!todosOsRecebidos.length && !projetos.length && <p className="br-note">Nenhum projeto em andamento.</p>}
    <DesfechoDaCriacao criacao={criacao} />
    {/* Os projetos de design vêm do catálogo da máquina (o handshake): abrem o Design compartilhado no repositório. */}
    <div className="br-secao-titulo"><h2>Design{designs.length > 0 && ` · ${designs.length}`}</h2>
      <Link className="br-ver" to={comRetorno('/design', origem)}>Ver todos</Link>
      <button className="br-btn br-novo" disabled={criacao.desabilitado} title={criacao.motivo} onClick={() => criacao.abrir('design')}>+ Novo design</button></div>
    {(todosOsDesigns ? designs : designs.slice(0, primeirasEntradas)).map(d => {
      const destino = comRetorno(d.repositorio ? `/design?repositorio=${encodeURIComponent(d.repositorio)}` : '/design', origem);
      // A miniatura é a última versão do projeto no site: o clique nela amplia, e o card continua abrindo o Design.
      return <div className={`br-design-card${d.miniatura ? ' br-com-miniatura' : ''}`} key={d.nome}>
        {d.miniatura && <MiniaturaDoDesign titulo={`${d.nome} · última versão`} link={d.miniatura} ampliar={setAmpliada} />}
        <Link className="br-card br-design br-abrir" to={destino} aria-label={`Abrir o design de ${d.nome}`}>
          <b>{d.nome}<span>{d.telas === 1 ? '1 tela' : `${d.telas} telas`}</span></b><small>Abrir no Design</small>
        </Link>
      </div>;
    })}
    {ampliada && <ImagemAmpliada {...ampliada} fechar={() => setAmpliada(null)} />}
    <VerMais total={designs.length} todos={todosOsDesigns} alternar={() => setTodosOsDesigns(t => !t)} />
    {!designs.length && <p className="br-note">Nenhum projeto de design no catálogo da máquina.</p>}
    <p className="br-note">Criar pelo site vira um pedido na fila: o dev.kit executa como o devcli e devolve o resultado aqui. Aprovar o plano e disparar o projeto também viram pedido, na página do projeto: o dev.kit repete os portões antes de executar.</p>
    <h2 id="board-executando" ref={executando} tabIndex={-1}>Executando · {execucoes.length}<span className="br-periodo"> {periodosDoDia.find(p => p.valor === periodo)!.rotulo.toLowerCase()}</span></h2>
    {projetosEmExecucao.length > 0 && <label className={`br-projeto-execucoes${acompanhadoNoRetrato ? ' br-foco' : ''}`}>Projetos em execução
      <select value={projetoAtivo} onChange={e => {
        // A escolha à mão encerra o acompanhamento (a faixa é do Acompanhar) e filtra como sempre.
        if (acompanhado) deixarDeAcompanhar();
        setProjetoDasExecucoes(e.target.value); setTodasAsExecucoes(false);
      }}>
        <option value="">Todos os projetos · {noPeriodo.length}</option>
        {projetosEmExecucao.map(slug => <option key={slug} value={slug}>
          {todosOsRecebidos.find(p => p.slug === slug)?.nome ?? slug} · {noPeriodo.filter(f => f.projeto === slug).length}
        </option>)}
        {recebidas.some(f => !f.projeto) && <option value="-">Sem projeto · {noPeriodo.filter(f => !f.projeto).length}</option>}
      </select>
    </label>}
    {acompanhadoNoRetrato && <p className="br-acompanhando" role="status">
      Acompanhando <b>{nomeDoAcompanhado}</b>: o Acompanhar escolheu o projeto aqui e trouxe a lista à vista.{' '}
      <button type="button" onClick={deixarDeAcompanhar}>Todos os projetos</button>
    </p>}
    {acompanhado && !acompanhadoNoRetrato && !!retrato && <p className="br-note">O projeto {acompanhado} não está no retrato desta máquina: o Executando mostra todos os projetos.</p>}
    {!!execucoes.length && <section className="br-card">{(todasAsExecucoes ? execucoes : execucoes.slice(0, primeirasEntradas)).map(f => {
      const conteudo = <>
        <div><span>{f.nome}</span>{f.etapa && <small>{f.etapa}{f.agente ? ` · ${f.agente}` : ''}</small>}</div>
        <span className={`br-chip${f.situacao === 'fila' || f.situacao === 'na-fila' ? ' br-warn' : ''}`}>{f.situacao === 'fila' || f.situacao === 'na-fila' ? 'na fila' : f.situacao}</span>
      </>;
      // Conversa e Impactos são ações independentes da mesma task, sem controles interativos aninhados.
      return <div className="br-item" key={f.id}>
        {f.conversavel
          ? <button type="button" className="br-item-task" onClick={() => abrirTask(f.id)} aria-label={`Conversar com a task ${f.nome}`}
              title="Abrir a conversa com o agente desta task">{conteudo}</button>
          : conteudo}
        <ImpactosDaTask maquina={foto!.maquina.maquinaId} sessao={f.id} projeto={f.projeto} item={f.item} solicitar={motivo => solicitarImpactos(f.id, motivo)} />
      </div>;
    })}</section>}
    <VerMais total={execucoes.length} todos={todasAsExecucoes} alternar={() => setTodasAsExecucoes(t => !t)} />
    {!execucoes.length && <p className="br-note">{acompanhadoNoRetrato ? `Nenhuma execução de ${nomeDoAcompanhado} no período.`
      : projetoAtivo ? 'Nenhuma execução deste projeto no período.' : recebidas.length ? 'Nenhuma execução neste período.' : 'Nenhuma execução recebida.'}</p>}
    <p className="br-note">Última atualização {idade(retrato?.geradoEm, agora)}.</p>
  </>;
}

/**
 * Board isolado da administração, com decisões auditadas e aprovação vinculada ao snapshot.
 * O Ligar e o Reiniciar vão ao serviço da máquina pela mesma conversa do chat.
 */
export function Board() {
  useEffect(prepararBoardPwa, []);
  const { sessao, sair } = useSessao();
  const [parametros, setParametros] = useSearchParams();
  const aba = parametros.get('aba') === 'chat' ? 'chat' : 'board';
  const periodo = periodoDaUrl(parametros.get('dia'));
  function mudarParametro(nome: string, valor: string) { const p = new URLSearchParams(parametros); p.set(nome, valor); setParametros(p, { replace: true }); }
  // (semana 7, item 4) A task cuja conversa está aberta no chat (o id da execução no retrato): no celular, ela vai para a aba Chat.
  const taskAberta = parametros.get('task') ?? '';
  function abrirTask(id: string) { const p = new URLSearchParams(parametros); p.set('aba', 'chat'); p.set('task', id); setParametros(p); }
  function voltarAoOrquestrador() { const p = new URLSearchParams(parametros); p.delete('task'); setParametros(p); }
  // (visual · item 4) O projeto acompanhado mora no endereço (/board?projeto=<slug>): o Acompanhar do cartão e o de /projetos abrem igual,
  // e no celular a aba Board vem à frente. O Todos os projetos (e a troca à mão no select) o tiram do endereço.
  const acompanhamento: AcompanhamentoDoBoard = {
    acompanhado: parametros.get('projeto') ?? '',
    acompanhar: slug => { const p = new URLSearchParams(parametros); p.set('projeto', slug); p.set('aba', 'board'); setParametros(p); },
    deixarDeAcompanhar: () => { const p = new URLSearchParams(parametros); p.delete('projeto'); setParametros(p, { replace: true }); },
  };
  const [maquinas, setMaquinas] = useState<MaquinaRemota[]>([]);
  const [selecionada, setSelecionada] = useState('');
  const [foto, setFoto] = useState<RetratoDaMaquina | null>(null);
  const [decisoes, setDecisoes] = useState<DecisaoPendente[]>([]);
  const [revisao, setRevisao] = useState<DecisaoPendente | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);
  const [agora, setAgora] = useState(Date.now());
  const geracao = useRef(0);
  const notificacao = parametros.get('notificacao');
  const [destinoPush, setDestinoPush] = useState<{ maquinaId: string; pendenciaId: string; snapshotId: string } | null>(null);
  // O aviso do site some sozinho, agrupa os repetidos e fica na seção Avisos do painel (US #858).
  const { avisos, avisar, encerrar } = useAvisosDoBoard();
  const [destacada, setDestacada] = useState('');
  const conhecidas = useRef<{ maquinaId: string; ids: Set<string> } | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setDestinoPush(null);
    if (!notificacao || !sessao) return;
    if (!/^[a-f0-9]{32}$/.test(notificacao)) { avisar('Notificação inválida. Consulte as pendências do Board.'); return; }
    // Sem aviso de "abrindo": o desfecho (aberta, resolvida ou indisponível) é o aviso que importa.
    void api.destinoDoPush(sessao.token, notificacao, ctrl.signal).then(d => {
      if (!ctrl.signal.aborted) setDestinoPush(d);
    }).catch(e => {
      if (ctrl.signal.aborted) return;
      if (e instanceof ErroDaApi && e.status === 401) sair('expirou');
      else avisar(mensagemDaFalha(e));
    });
    return () => ctrl.abort();
  }, [notificacao, sessao, sair, avisar]);

  // As pendências que chegam entre um retrato e o seguinte viram aviso; o primeiro retrato de cada máquina, não.
  useEffect(() => {
    const pendencias = foto?.retrato?.pendencias;
    if (!foto || !pendencias) return;
    const anteriores = conhecidas.current?.maquinaId === foto.maquina.maquinaId ? conhecidas.current.ids : null;
    for (const p of pendenciasNovas(anteriores, pendencias)) avisar(`Nova pendência: ${p.titulo}`, `pendencia:${p.id}`);
    conhecidas.current = { maquinaId: foto.maquina.maquinaId, ids: new Set(pendencias.map(p => p.id)) };
  }, [foto, avisar]);

  useEffect(() => {
    if (!sessao) return;
    const controller = new AbortController();
    const atual = ++geracao.current;
    let timer: number;
    async function carregar() {
      let mudouMaquina = false;
      try {
        const lista = await api.maquinasRemotas(sessao!.token, controller.signal);
        if (controller.signal.aborted || atual !== geracao.current) return;
        setMaquinas(lista);
        if (destinoPush && !lista.some(m => m.maquinaId === destinoPush.maquinaId)) {
          setDestinoPush(null); avisar('A máquina desta notificação não está disponível para sua conta.');
        }
        const preferida = destinoPush?.maquinaId ?? selecionada;
        const id = lista.some(m => m.maquinaId === preferida) ? preferida : lista[0]?.maquinaId ?? '';
        if (id !== selecionada) {
          setFoto(null);
          setSelecionada(id);
          if (id) { mudouMaquina = true; setCarregando(true); return; }
        }
        let novaFoto: RetratoDaMaquina | null = null;
        let novasDecisoes: DecisaoPendente[] = [];
        if (id) {
          try { [novaFoto, novasDecisoes] = await Promise.all([api.retratoRemoto(sessao!.token, id, controller.signal), api.decisoesRemotas(sessao!.token, id, controller.signal)]); }
          catch (falha) { if (!(falha instanceof ErroDaApi && falha.status === 404)) throw falha; }
        }
        if (controller.signal.aborted || atual !== geracao.current) return;
        setFoto(novaFoto);
        setDecisoes(novasDecisoes);
        setErro('');
      } catch (falha) {
        if (controller.signal.aborted || atual !== geracao.current) return;
        if (falha instanceof ErroDaApi && falha.status === 401) { sair('expirou'); return; }
        setErro(`Não foi possível atualizar o Board. ${mensagemDaFalha(falha)}`);
      } finally {
        if (!mudouMaquina && !controller.signal.aborted && atual === geracao.current) {
          setCarregando(false);
          timer = window.setTimeout(carregar, atualizacaoMs);
        }
      }
    }
    void carregar();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [sessao, selecionada, tentativa, sair, destinoPush, avisar]);

  useEffect(() => {
    if (!destinoPush || carregando || erro || selecionada !== destinoPush.maquinaId || !foto) return;
    const d = decisoes.find(d => d.pendencia.id === destinoPush.pendenciaId && d.snapshotId === destinoPush.snapshotId);
    setDestinoPush(null);
    if (!d || (d.resposta && d.resposta.estado !== 'vencida')) {
      avisar('Esta decisão foi resolvida ou o snapshot mudou. Consulte as pendências atuais.'); return;
    }
    avisar('Decisão aberta a partir da notificação. Confira os dados atuais antes de decidir.');
    if (d.pendencia.tipo === 'aprovacao') setRevisao(d);
    else {
      const p = new URLSearchParams(parametros); p.set('aba', 'board'); setParametros(p, { replace: true });
      // O cartão apontado pela notificação abre os detalhes, além de receber o foco.
      setDestacada(d.pendencia.id);
      const cartao = document.getElementById(`board-decisao-${encodeURIComponent(d.pendencia.id)}`);
      cartao?.scrollIntoView?.({ block: 'nearest' }); cartao?.focus();
    }
  }, [destinoPush, carregando, erro, selecionada, foto, decisoes, parametros, setParametros, avisar]);

  useEffect(() => {
    const timer = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const maquina = maquinas.find(m => m.maquinaId === selecionada);
  // O heartbeat perde validade mesmo que uma atualização da API falhe.
  const conectada = !!maquina?.conectada && !!maquina.ultimoHeartbeatEm && agora - Date.parse(maquina.ultimoHeartbeatEm) <= 180_000;
  const estado = maquina ? `${conectada ? (maquina.origem === 'servico' ? 'Serviço ativo' : 'dev.kit conectado') : 'Máquina desconectada'} · dev.kit ${maquina.appAberto ? 'aberto' : 'fechado'}` : 'Nenhuma máquina conectada';
  const agente = maquina?.estadoDoAgente === 'limite' ? 'Agente em limite' : maquina?.estadoDoAgente === 'pausado' ? 'Agente pausado' : '';
  const desabilitado = carregando || !!erro || !conectada;
  async function decidir(d: DecisaoPendente, pedido: ResponderDecisao) {
    const atual = geracao.current;
    try {
      // (controle-v4, item 3) A decisão leva o dispositivo: a máquina o registra na auditoria do que executar.
      const resposta = await api.responderDecisao(sessao!.token, selecionada, d.pendencia.id, { ...pedido, dispositivo: dispositivoAtual() });
      if (atual === geracao.current)
        setDecisoes(lista => lista.map(item => item.pendencia.id === d.pendencia.id && item.snapshotId === d.snapshotId ? { ...item, resposta } : item));
      return resposta;
    } catch (e) {
      if (e instanceof ErroDaApi && e.status === 401) sair('expirou');
      throw e;
    }
  }
  // (correções do board remoto) O × do card: só no site. A resposta da API vale para a decisão e para o card ainda sem dados.
  const [dispensasLocais, setDispensasLocais] = useState(new Map<string, boolean>());
  useEffect(() => setDispensasLocais(new Map()), [selecionada]);
  async function dispensar(p: PendenciaRemota, dispensarCard: boolean) {
    const maquinaId = selecionada;
    try {
      await api.dispensarDecisao(sessao!.token, maquinaId, p.id, dispensarCard);
    } catch (e) {
      if (e instanceof ErroDaApi && e.status === 401) sair('expirou');
      throw e;
    }
    if (maquinaId !== selecionada) return;
    setDispensasLocais(m => new Map(m).set(p.id, dispensarCard));
    setDecisoes(lista => lista.map(d => d.pendencia.id === p.id ? { ...d, dispensada: dispensarCard } : d));
    avisar(dispensarCard ? `Card dispensado no site: ${p.titulo}. A task no dev.kit não muda; o filtro Dispensadas o traz de volta.` : `Card restaurado: ${p.titulo}.`);
  }
  // O Desvincular do serviço: a lista já mostra a máquina sem vínculo, e a próxima leitura confirma pela API.
  async function desvincular() {
    const maquinaId = selecionada;
    try {
      await api.desvincularMaquina(sessao!.token, maquinaId);
    } catch (e) {
      if (e instanceof ErroDaApi && e.status === 401) sair('expirou');
      throw e;
    }
    setMaquinas(lista => lista.map(m => m.maquinaId === maquinaId ? { ...m, vinculada: false } : m));
    avisar('Serviço desvinculado: o heartbeat e a fila desta máquina pararam até o próximo login no dev.kit nela.');
  }
  const mudou = !!revisao && !decisoes.some(d => d.pendencia.id === revisao.pendencia.id && d.snapshotId === revisao.snapshotId);
  // UMA conversa por máquina para o chat e o controle do dev.kit: o mesmo histórico e o mesmo SSE.
  const conversa = useConversaRemota(selecionada);
  // O rascunho do Orquestrador sobrevive à abertura de uma task, sem atravessar máquinas.
  const [rascunhos, setRascunhos] = useState<Record<string, RascunhoDoChat>>({});
  const controle = useControleDoDevKit({ maquina, conectada, conversa: conversa.conversa, acionar: conversa.acionar, agora });
  // (item 4) O catálogo da máquina (o handshake) é UM para o chat e o painel: os atalhos, os designs e os formulários.
  const catalogo = useCatalogoRemoto({ maquina, conectada, conversa });
  const criacao = useCriacaoRemota({ maquina, conversa, agora });
  const doCatalogo = catalogo.catalogo?.catalogo ?? null;
  const dispensadas = dispensadasDe(foto?.retrato?.pendencias ?? [], decisoes, dispensasLocais);
  const abertas = (foto?.retrato?.pendencias ?? []).filter(p => !dispensadas.has(p.id)).length;
  // A task só abre enquanto o retrato a anuncia como conversável; a que terminou (ou o link velho) volta ao Orquestrador.
  const execucaoDaTask = taskAberta ? foto?.retrato?.fluxos?.find(f => f.id === taskAberta && f.conversavel) : undefined;

  return <div className="pagina pagina-do-board"><Topo secao="board" /><div className="board-remoto" data-aba={aba}>
    <header className="br-top">
      <b>dev.kit</b><span className="br-spacer" />
      <div className="br-machine">
        <div className={`br-host${conectada ? '' : ' br-offline'}`}><i aria-hidden="true" />
          {maquinas.length > 1 ? <select aria-label="Máquina" value={selecionada} onChange={e => { ++geracao.current; setFoto(null); setDecisoes([]); setRevisao(null); setErro(''); setCarregando(true); setSelecionada(e.target.value); voltarAoOrquestrador(); }}>
            {maquinas.map(m => <option key={m.maquinaId} value={m.maquinaId}>{m.nome || 'Máquina'}</option>)}
          </select> : <span className="br-name" title={maquina?.nome || 'Máquina'}>{maquina?.nome || 'Máquina'}</span>}
          <span className="br-desktop-state"> · {estado.toLowerCase()}</span>
        </div>
        <small title="Idade do último heartbeat recebido"><span className="br-mobile-state">{estado} · </span><span className="br-desktop-state">Última atualização </span>{idade(maquina?.ultimoHeartbeatEm, agora)}{agente && ` · ${agente}`}{maquina?.turnoEmAndamento && ' · turno em andamento'}</small>
      </div>
    </header>
    <FaixaDoAcionamento controle={controle} />
    {revisao && <RevisaoDaDecisao key={`${selecionada}-${revisao.snapshotId}`} decisao={mudou ? { ...revisao, bloqueio: 'O snapshot mudou. Volte ao Board e revise as novas evidências.' } : revisao} decidir={decidir} voltar={() => { setRevisao(null); setTentativa(t => t + 1); }} desabilitado={desabilitado || mudou} />}
    <div className="br-navegacao" hidden={!!revisao}><Abas rotulo="Navegação do Board" prefixo="board-aba" abas={[{ id: 'chat', rotulo: 'Chat' }, { id: 'board', rotulo: 'Board', contagem: foto?.retrato?.pendencias ? abertas : undefined }]} ativa={aba} aoMudar={id => mudarParametro('aba', id)}>
    {/* Como no Board do dev.kit: o chat na coluna principal e o painel de auxílio à direita, na mesma ordem de leitura. */}
    <main className="br-main">
      {execucaoDaTask && maquina
        ? <ChatDaTask key={`${selecionada}-${execucaoDaTask.id}`} maquina={maquina} execucao={execucaoDaTask} conectada={conectada} voltar={voltarAoOrquestrador}
          turno={foto?.retrato.turnos?.find(t => t.sessao === execucaoDaTask.id)} />
        : <ChatRemoto key={selecionada} maquina={maquina} conectada={conectada} agora={agora} conversaRemota={conversa} catalogo={catalogo}
          rascunho={{ valor: rascunhos[selecionada] ?? { texto: '', contexto: contextoVazio },
            alterar: valor => setRascunhos(atuais => ({ ...atuais, [selecionada]: valor })) }}
          turno={foto?.retrato.turnos?.find(t => !t.sessao)} acoes={<BotaoDoDevKit controle={controle} />} />}
      <aside className="br-side" aria-label="Board">
        <div className="br-readonly"><strong>Decisões remotas</strong><span>Fase 3</span></div>
        <Chips rotulo="Filtro de dia" opcoes={periodosDoDia} valor={periodo} aoMudar={valor => mudarParametro('dia', valor)} />
        {carregando && <p role="status" className="br-note">Carregando Board…</p>}
        {erro && <div role="alert" className="br-card br-need"><p>{erro}</p>{foto && <p>Exibindo o último retrato recebido; os dados podem estar desatualizados.</p>}<button className="br-btn" onClick={() => setTentativa(t => t + 1)}>Tentar novamente</button></div>}
        {!carregando && !erro && !maquina && <p className="br-note">Nenhuma máquina cadastrada. Abra o dev.kit na máquina para enviar o primeiro heartbeat.</p>}
        {maquina && !conectada && <p role="status" className="br-note">Máquina desconectada. O último retrato pode estar desatualizado.</p>}
        {!carregando && maquina && !foto && !erro && <p className="br-note">Aguardando o primeiro retrato desta máquina.</p>}
        {(!carregando || foto) && <ConteudoDoBoard key={selecionada} foto={foto} agora={agora} periodo={periodo} decisoes={decisoes} destacada={destacada} desabilitado={desabilitado} decidir={decidir} revisar={setRevisao}
          designs={doCatalogo?.designs ?? []} criacao={criacao} dispensadas={dispensadas} dispensar={dispensar} abrirTask={abrirTask}
          consultarArtefatos={() => setTentativa(t => t + 1)} acompanhamento={acompanhamento}
          solicitarImpactos={(id, motivo) => {
            void conversa.enviar(`${motivo ?? 'Revisar explicitamente a matriz de impactos'} da task ${id}: novo impacto a apurar. Preserve as atribuições das demais tasks e os portões existentes.`)
              .then(enviado => avisar(enviado ? 'Pedido de revisão da matriz enviado ao Orquestrador.' : 'Pedido não enviado. Confira a conexão e tente novamente.'));
          }} />}
        {/* A chave é própria: o ConteudoDoBoard, irmão dele, já usa a da máquina. */}
        {maquina && <VinculoDoServico key={`vinculo-${selecionada}`} maquina={maquina} desvincular={desvincular} />}
        <HistoricoDeAvisos avisos={avisos} />
        <NotificacoesDoBoard />
      </aside>
    </main>
    </Abas></div>
    {criacao.aberta === 'projeto' && <NovoProjetoNoBoard key={`projeto-${selecionada}`} criacao={criacao} catalogo={doCatalogo} recebidoEm={catalogo.catalogo?.recebidoEm ?? null} />}
    {criacao.aberta === 'design' && <NovoDesignNoBoard key={`design-${selecionada}`} criacao={criacao} catalogo={doCatalogo} />}
    <AvisosDoBoard avisos={avisos} encerrar={encerrar} />
    <div className="br-pwa"><strong>Instale o dev.kit</strong> pelo menu do navegador, quando a instalação estiver disponível.</div>
    {/* Sem rodapé (proposta chat-remoto v016): o "Ligar e Reiniciar…" é a dica do botão, e o "decisões auditadas", o selo do chat. */}
  </div></div>;
}
