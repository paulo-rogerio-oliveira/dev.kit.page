import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import { recursoDoModelo, recursoDoRepositorioNovo, type CatalogoRemoto, type ComandoRemoto, type ConversaRemota, type MaquinaRemota, type NovoDesignRemoto,
  type NovoProjetoRemoto, type RepositorioNovoRemoto, type TipoDeCriacao } from '../api/remoto';
import type { UsoDoDesign } from '../api/tipos';
import type { AcaoNoProjetoRemoto, OrigemDoArtefato, OrigensDoPacote } from '../api/projetos';
import type { OperacaoDoPreviewRemoto } from '../api/artefatosLocais';
import type { ConversaDaMaquina } from './useConversaRemota';
import { produtosOferecidos, type ProdutoDoUsuario } from '../api/produtos';
import { tiposDeCriacao } from './useCatalogoRemoto';
import { useSessao } from '../sessao';

const emCurso = ['pendente', 'na-fila', 'entregue'];
/** Quanto tempo o desfecho da última criação fica à vista no painel. */
const vistaDoDesfechoMs = 15 * 60_000;

function hora(data: string) { return new Date(data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }

/** (controle-v4, item 2) O comando projeto com `acao` é o "Gerar artefato", e não a criação. */
export function ehGerarArtefato(comando: Pick<ComandoRemoto, 'tipo' | 'texto'>) {
  if (comando.tipo !== 'projeto') return false;
  try { return (JSON.parse(comando.texto) as { acao?: string } | null)?.acao === 'artefato'; } catch { return false; }
}
export function ehPreviewLocal(comando: Pick<ComandoRemoto, 'tipo' | 'texto'>) {
  if (comando.tipo !== 'projeto') return false;
  try { return (JSON.parse(comando.texto) as { acao?: string } | null)?.acao === 'preview-local'; } catch { return false; }
}
export function rotuloDaCriacao(tipo: string, texto = '') {
  return ehPreviewLocal({ tipo, texto }) ? 'Preview local' : ehGerarArtefato({ tipo, texto }) ? 'Gerar pacote' : tipo === 'projeto' ? 'Novo projeto' : 'Novo design';
}

/** Onde a criação está, com o texto do dev.kit quando ele já respondeu (o que criou, ou o motivo da recusa). */
function situacao(comando: ComandoRemoto, conversa: ConversaRemota) {
  const resposta = conversa.respostas.filter(r => r.comandoId === comando.id).at(-1)?.texto ?? '';
  const artefato = ehGerarArtefato(comando);
  if (ehPreviewLocal(comando)) {
    switch (comando.estado) {
      case 'pendente': case 'na-fila': return { classe: '', titulo: 'aguardando o host', texto: 'Pedido na fila da máquina. Isso não confirma prontidão, abertura ou parada.' };
      case 'entregue': return { classe: '', titulo: 'recebido pelo host', texto: 'A operação foi entregue. Consulte o estado confirmado no card do preview.' };
      case 'concluido': case 'respondido': return { classe: '', titulo: 'pedido processado', texto: resposta || 'Consulte o resultado confirmado no retrato do host; recebimento não comprova prontidão.' };
    }
  }
  switch (comando.estado) {
    case 'pendente': case 'na-fila': return { classe: '', titulo: 'aguardando o dev.kit', texto: artefato
      ? 'O pedido está na fila: quem gera é o dev.kit da máquina, no executor delegado, pelo mesmo caminho do devcli.'
      : 'O pedido está na fila: quem cria é o dev.kit da máquina, pelo mesmo caminho do devcli.' };
    case 'entregue': return { classe: '', titulo: 'em execução no dev.kit', texto: artefato ? 'O dev.kit recebeu o pedido e está gerando o artefato.' : 'O dev.kit recebeu o pedido e está criando.' };
    case 'concluido': case 'respondido': return artefato
      ? origensDoPacote(resposta) ? { classe: '', titulo: 'previsão atualizada', texto: 'Produtores consultados no host. Consulte a previsão por repositório no painel do pacote.' }
      : { classe: '', titulo: origemConferida(resposta) ? 'origem conferida' : 'pedido aceito', texto: origemConferida(resposta)
        ? 'Confira o repositório e o commit no painel antes de confirmar a geração.'
        : resposta || 'Pedido aceito. Acompanhe a execução e a publicação nos artefatos do projeto.' }
      : { classe: ' br-ok', titulo: 'concluído', texto: resposta || 'Criado pelo dev.kit.' };
    // O dev.kit antigo não conhece o comando e recusa com o motivo (regra de impacto #2): o site o mostra como veio.
    case 'recusado': return { classe: ' br-recusa', titulo: 'recusado', texto: (resposta || comando.erro || 'O dev.kit recusou o pedido.').replace(/^Não executado:\s*/, '') };
    case 'expirado': return { classe: ' br-recusa', titulo: 'expirado', texto: 'O prazo venceu antes de o dev.kit receber o pedido: a máquina pode estar desligada.' };
    default: return { classe: ' br-recusa', titulo: 'falhou', texto: comando.erro || 'A fila não aceitou o pedido. Tente de novo.' };
  }
}

/** Envelope da consulta de origem, transportado como resposta correlacionada da fila existente. */
export function origemConferida(texto: string): OrigemDoArtefato | null {
  try {
    const origem = JSON.parse(texto) as OrigemDoArtefato;
    return origem?.tipo === 'origem-artefato' && typeof origem.repositorio === 'string' && typeof origem.branch === 'string'
      && typeof origem.projeto === 'string' && typeof origem.formato === 'string' && /^[a-f0-9]{40}$/i.test(origem.sha) ? origem : null;
  } catch { return null; }
}

/** O host envia os resultados do projeto inteiro; a projeção descarta qualquer campo interno da skill. */
export function origensDoPacote(texto: string): OrigensDoPacote | null {
  try {
    const origem = JSON.parse(texto) as { tipo: string; projeto: string; resultados: Record<string, unknown>[] };
    if (origem.tipo !== 'origens-artefato' || typeof origem.projeto !== 'string' || !Array.isArray(origem.resultados)) return null;
    return { tipo: 'origens-artefato', projeto: origem.projeto, resultados: origem.resultados.map(o => {
      // (projeto visual, item 1) A origem da skill do repositório: com ela, o produtor é a skill. O host anterior não a manda;
      // nele o Produtor é o nome da skill do projeto ou, sem skill, o próprio formato — o Produtor que não é o formato é a
      // escolha antiga do projeto (o legado).
      const bruta = String(o.origem ?? o.Origem ?? '');
      const produtor = String(o.produtor ?? o.Produtor ?? '');
      const formato = String(o.formato ?? o.Formato ?? '');
      const aplicavel = (o.aplicavel ?? o.Aplicavel) === true;
      const doHostAnterior = !bruta && aplicavel && !!produtor && produtor !== formato;
      const origemDaSkill = (['especifica', 'global', 'legado', 'nativo'] as const).find(v => v === bruta) ?? (doHostAnterior ? 'legado' : '');
      // Onde o filtro da escolha antiga aceita o repositório (o "válida em …" do painel); ausente sem escolha e no host anterior.
      const legado = o.legadoAceito ?? o.LegadoAceito;
      return {
        repositorio: String(o.repositorio ?? o.Repositorio ?? ''), formato, aplicavel, motivo: String(o.motivo ?? o.Motivo ?? ''),
        produtor, falhou: (o.falhou ?? o.Falhou) === true,
        origem: origemDaSkill, skill: ['especifica', 'global', 'legado'].includes(origemDaSkill) ? produtor : '',
        ...(typeof legado === 'boolean' ? { legadoAceito: legado } : {}),
      };
    }) };
  } catch { return null; }
}

/**
 * (remote-control-v3, item 4) CRIAR projeto e projeto de design pelo site: o formulário vira um comando na fila, e o dev.kit
 * da máquina executa pelo mesmo caminho do devcli (`projeto --criar` e `design --repo`). Uma criação por vez; o desfecho —
 * o que foi criado, ou a recusa com o motivo — é o do dev.kit, que chega pela conversa (SSE). O site não aprova nem dispara.
 */
export function useCriacaoRemota({ maquina, conversa, agora }: { maquina: MaquinaRemota | undefined; conversa: ConversaDaMaquina; agora: number }) {
  const [aberta, setAberta] = useState<TipoDeCriacao | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState('');
  // (repo-e-matriz, item 3) O pedido com repositório novo espera o desfecho da máquina com o formulário aberto: a recusa do dev.kit
  // (o nome que já existe, o gh sem login) volta ao diálogo, que nada criou — nem o repositório, nem o projeto.
  const [aguardando, setAguardando] = useState<string | null>(null);
  const [recusa, setRecusa] = useState('');
  const recibosDePreview = useRef(new Map<string, string>());
  const ultima = conversa.conversa.comandos.filter(c => tiposDeCriacao.includes(c.tipo))
    .sort((a, b) => Date.parse(a.criadoEm) - Date.parse(b.criadoEm)).at(-1);
  const ocupado = enviando || (!!ultima && emCurso.includes(ultima.estado) && agora < Date.parse(ultima.expiraEm));
  const motivo = !maquina ? 'Nenhuma máquina conectada.'
    : ocupado ? 'Aguardando o dev.kit terminar a criação anterior.'
      : 'O dev.kit da máquina cria pelo mesmo caminho do devcli.';

  useEffect(() => { setAberta(null); setFalha(''); setAguardando(null); setRecusa(''); recibosDePreview.current.clear(); }, [maquina?.maquinaId]);

  const aguardado = aguardando ? conversa.conversa.comandos.find(c => c.id === aguardando) : undefined;
  const textoDoAguardado = aguardado && !emCurso.includes(aguardado.estado) ? situacao(aguardado, conversa.conversa).texto : '';
  const vencido = !!aguardado && emCurso.includes(aguardado.estado) && agora >= Date.parse(aguardado.expiraEm);
  useEffect(() => {
    if (!aguardado) return;
    if (aguardado.estado === 'concluido' || aguardado.estado === 'respondido') { setAguardando(null); setAberta(null); return; }
    if (emCurso.includes(aguardado.estado) && !vencido) return;
    setAguardando(null);
    setRecusa(vencido ? 'O prazo venceu antes de o dev.kit receber o pedido: a máquina pode estar desligada. Nada foi criado.' : textoDoAguardado);
  }, [aguardado, vencido, textoDoAguardado]);

  async function criar(tipo: TipoDeCriacao, formulario: NovoProjetoRemoto | NovoDesignRemoto | AcaoNoProjetoRemoto, id: string = crypto.randomUUID(),
    { aguardarDesfecho = false }: { aguardarDesfecho?: boolean } = {}) {
    setEnviando(true); setFalha(''); setRecusa('');
    try {
      const desfecho = await conversa.criar(tipo, formulario, id);
      // Aceito pela fila, o formulário fecha: o desfecho do dev.kit aparece no painel. A recusa da API (a antiga não conhece
      // o tipo, o formulário fora da regra) fica no formulário, com o motivo. Com `aguardarDesfecho`, ele fica aberto até a máquina
      // responder: fecha no concluído e mostra a recusa.
      if (desfecho.ok) { if (aguardarDesfecho) setAguardando(id); else setAberta(null); }
      else if (desfecho.mensagem) setFalha(desfecho.mensagem);
      return desfecho.ok;
    } finally { setEnviando(false); }
  }

  return {
    maquina, aberta, enviando, falha, motivo, criar,
    /** (repo-e-matriz, item 3) O pedido enviado espera a máquina, com o diálogo aberto. */
    aguardando: !!aguardando,
    /** (repo-e-matriz, item 3) A recusa da máquina ao pedido que o diálogo esperou: o motivo, e nada foi criado. */
    recusa,
    /** (controle-v4, item 2) O "Gerar artefato" do card: a ação no projeto pela mesma fila, sem formulário. */
    gerarArtefato: (projeto: string, opcoes: Omit<AcaoNoProjetoRemoto, 'acao' | 'projeto'> = {}) => criar('projeto', { acao: 'artefato', projeto, ...opcoes }),
    conferirPacote: async (projeto: string) => {
      const id = crypto.randomUUID();
      return await criar('projeto', { acao: 'artefato', projeto, conferir: true }, id) ? id : null;
    },
    origemDoArtefato: ultima && ehGerarArtefato(ultima)
      ? origemConferida(conversa.conversa.respostas.filter(r => r.comandoId === ultima.id).at(-1)?.texto ?? '') : null,
    origensDoPacote: conversa.conversa.respostas.flatMap<OrigensDoPacote>(r => {
      const origem = origensDoPacote(r.texto);
      return origem && r.comandoId ? [{ ...origem, comandoId: r.comandoId }] : [];
    }),
    /**
     * Os pedidos de pacote que o host aceitou ("Pedido <id>: …"). (artefato-test, item 2) `em` é quando a API recebeu a resposta:
     * o Gerar pacote espera o retrato descrever o pedido por um prazo contado dali (aguardandoORetrato).
     */
    pedidosDoPacote: conversa.conversa.respostas.flatMap(r => {
      const comando = conversa.conversa.comandos.find(c => c.id === r.comandoId && ehGerarArtefato(c));
      const id = /^Pedido ([a-f0-9]{32}):/i.exec(r.texto)?.[1];
      if (!comando || !id) return [];
      try { return [{ id, projeto: (JSON.parse(comando.texto) as AcaoNoProjetoRemoto).projeto, em: r.recebidaEm }]; } catch { return []; }
    }),
    operarPreview: (pedido: OperacaoDoPreviewRemoto) => {
      const chave = JSON.stringify(pedido);
      let id = recibosDePreview.current.get(chave);
      if (!id || pedido.operacao === 'consultar') {
        id = crypto.randomUUID();
        if (recibosDePreview.current.size >= 100) recibosDePreview.current.delete(recibosDePreview.current.keys().next().value!);
        recibosDePreview.current.set(chave, id);
      }
      return criar('projeto', pedido, id);
    },
    desabilitado: !maquina || ocupado,
    abrir: (tipo: TipoDeCriacao) => { setFalha(''); setRecusa(''); setAguardando(null); setAberta(tipo); },
    fechar: () => { setFalha(''); setRecusa(''); setAguardando(null); setAberta(null); },
    desfecho: ultima && agora - Date.parse(ultima.criadoEm) < vistaDoDesfechoMs ? { comando: ultima, ...situacao(ultima, conversa.conversa) } : null,
  };
}

export type CriacaoDoBoard = ReturnType<typeof useCriacaoRemota>;

/** A faixa do painel: onde a última criação está e o desfecho que o dev.kit mandou. */
export function DesfechoDaCriacao({ criacao }: { criacao: CriacaoDoBoard }) {
  const d = criacao.desfecho;
  return <>
    {criacao.falha && !criacao.aberta && <p className="br-criacao br-recusa" role="alert">Envio não confirmado. {criacao.falha} Repetir o mesmo pedido de preview conserva o identificador.</p>}
    {d && <div className={`br-criacao${d.classe}`} role="status" aria-label="Desfecho da criação">
    <strong>{d.comando.estado === 'concluido' && !ehGerarArtefato(d.comando) && !ehPreviewLocal(d.comando) ? '✓ ' : ''}{rotuloDaCriacao(d.comando.tipo, d.comando.texto)} · {hora(d.comando.criadoEm)} · {d.titulo}</strong>
    <span>{d.texto}</span>
    </div>}
  </>;
}

/**
 * O diálogo comum: o foco entra no primeiro campo, e o Escape cancela. `lateral` (repo-e-matriz, item 3) é o painel ao lado do
 * diálogo — o "Criar repositório" —, fora do formulário dele (o Enter no painel não envia o projeto).
 */
function Dialogo({ titulo, id, fechar, children, lateral, par }: {
  titulo: string; id: string; fechar: () => void; children: ReactNode; lateral?: ReactNode; par?: Ref<HTMLDivElement>;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { caixa.current?.querySelector<HTMLElement>('input, select, textarea')?.focus(); }, []);
  const dialogo = <div ref={caixa} className="br-dialogo br-form" role="dialog" aria-modal="true" aria-labelledby={id}>
    <h2 id={id}>{titulo}</h2>
    {children}
  </div>;
  return <div className="br-dialogo-fundo" onKeyDown={e => { if (e.key === 'Escape') fechar(); }}>
    {par === undefined ? dialogo : <div ref={par} className="br-dialogo-par">{dialogo}{lateral}</div>}
  </div>;
}

function Rodape({ criacao, pronto }: { criacao: CriacaoDoBoard; pronto: boolean }) {
  return <>
    {criacao.maquina && !criacao.maquina.appAberto && <p role="status">O dev.kit está fechado nesta máquina: o pedido espera ele abrir (use Ligar dev.kit).</p>}
    {criacao.falha && <p role="alert" className="br-recusa">Não enviado. {criacao.falha}</p>}
    {criacao.recusa && <p role="alert" className="br-recusa">Recusado pela máquina: {criacao.recusa}</p>}
    {criacao.aguardando && <p role="status" className="br-aguardando">A máquina está criando: o diálogo fecha quando ela confirmar, e a recusa volta aqui sem nada criado.</p>}
    <div className="br-row">
      <button type="button" className="br-btn" disabled={criacao.enviando} onClick={criacao.fechar}>{criacao.aguardando ? 'Fechar' : 'Cancelar'}</button>
      <button type="submit" className="br-btn br-perigo" disabled={!pronto || criacao.enviando || criacao.aguardando}>
        {criacao.enviando ? 'Enviando…' : criacao.aguardando ? 'Criando na máquina…' : 'Criar no dev.kit'}</button>
    </div>
  </>;
}

/** Os agentes pelo nome que o dev.kit mostra; o que não está aqui aparece como a máquina o enviou. */
const nomesDosAgentes: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', kiro: 'Kiro', kimi: 'Kimi', glm: 'GLM' };

/**
 * Os modelos que a máquina enviou no catálogo, na forma que a API aceita. O agente sozinho (`claude`) não entra: para o dev.kit
 * ele é escolha pendente, e o projeto nasceria sem poder iniciar.
 */
export function modelosDoCatalogo(catalogo: CatalogoRemoto | null) {
  return [...new Set(catalogo?.agentes ?? [])].filter(a => /^[a-z][a-z0-9-]*:[A-Za-z0-9._/[\]-]+$/.test(a)).map(valor => {
    const [cli, modelo] = [valor.slice(0, valor.indexOf(':')), valor.slice(valor.indexOf(':') + 1)];
    return { valor, rotulo: catalogo?.modelos?.find(m => m.valor === valor)?.rotulo
      ?? `${nomesDosAgentes[cli] ?? cli} · ${/^[a-z]+(\[|$)/.test(modelo) ? modelo.charAt(0).toUpperCase() + modelo.slice(1) : modelo}` };
  });
}

/**
 * O que a API aceita no Novo projeto (`GET /api/projetos/recursos`), conferido a cada abertura do formulário: o modelo e
 * (repo-e-matriz, item 3) o repositório novo. A API anterior (sem a rota, ou sem o sinal) é `pronto` sem o recurso: o formulário
 * fica como antes dela. `falhou` deixa tentar de novo, e criar sem o modelo e sem repositório novo continua possível.
 */
function useRecursosDoNovoProjeto() {
  const { sessao, sair } = useSessao();
  const [estado, setEstado] = useState<'conferindo' | 'pronto' | 'falhou'>('conferindo');
  const [recursos, setRecursos] = useState<string[]>([]);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    if (!sessao) return;
    let vivo = true;
    setEstado('conferindo');
    api.recursosDosProjetos(sessao.token).then(r => {
      if (!vivo) return;
      setRecursos(Array.isArray(r?.recursos) ? r.recursos : []);
      setEstado('pronto');
    }).catch(falha => {
      if (!vivo) return;
      if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
      else if (falha instanceof ErroDaApi && falha.status === 404) { setRecursos([]); setEstado('pronto'); }
      else setEstado('falhou');
    });
    return () => { vivo = false; };
  }, [sessao, sair, tentativa]);
  return { estado, aceita: (recurso: string) => estado === 'pronto' && recursos.includes(recurso), conferir: () => setTentativa(t => t + 1) };
}

/** (repo-e-matriz, item 3) As regras do GitHub para o repositório novo — as mesmas da API (RegrasDoRepositorioNovo) e do dev.kit. */
const donoValido = (dono: string) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(dono);
const nomeValido = (nome: string) => /^[A-Za-z0-9._-]{1,100}$/.test(nome) && nome !== '.' && nome !== '..' && !/\.git$/i.test(nome);

/** Um repositório novo do formulário: o que vai no pedido e se está marcado para entrar no projeto. */
type RepositorioNovoNoFormulario = RepositorioNovoRemoto & { marcado: boolean };

/**
 * (repo-e-matriz, item 3, proposta nd-board-novo-projeto v6) O painel CRIAR REPOSITÓRIO, ao lado do Novo projeto: nome, dono (os
 * donos do gh que a máquina enviou, ou digitado) e visibilidade. "Incluir no projeto" só põe o repositório na lista, com o selo
 * NOVO — nada é criado aqui: quem cria no GitHub é a máquina, ao confirmar o projeto.
 */
function CriarRepositorio({ maquina, donos, ocupados, topo, incluir, cancelar }: {
  maquina: string; donos: string[]; ocupados: string[]; topo: number;
  incluir: (novo: RepositorioNovoRemoto) => void; cancelar: () => void;
}) {
  const [nome, setNome] = useState('');
  const [dono, setDono] = useState(donos[0] ?? '');
  const [publico, setPublico] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { campo.current?.focus(); }, []);
  const n = nome.trim(); const d = dono.trim();
  const repetido = ocupados.some(o => o.toLowerCase() === `${d}/${n}`.toLowerCase());
  const erro = n && !nomeValido(n) ? 'O nome usa letras, números, ponto, hífen e sublinhado (até 100, sem .git).'
    : d && !donoValido(d) ? 'O dono é um usuário ou organização do GitHub (letras, números e hífen, até 39).'
      : n && d && repetido ? `${d}/${n} já está na lista de repositórios.` : '';
  const pronto = !!n && !!d && !erro;
  return <section className="br-painel-repositorio br-form" role="group" aria-labelledby="br-criar-repositorio-titulo" id="br-criar-repositorio"
    style={{ top: topo }} onKeyDown={e => {
      if (e.key === 'Escape') { e.stopPropagation(); cancelar(); }
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'text') { e.preventDefault(); if (pronto) incluir({ dono: d, nome: n, publico }); }
    }}>
    <h3 id="br-criar-repositorio-titulo">Criar repositório</h3>
    <p>{maquina} cria no GitHub com a conta dela (gh) quando o projeto for criado, clona e cadastra no catálogo.</p>
    <label>Nome<input ref={campo} type="text" value={nome} maxLength={100} onChange={e => setNome(e.target.value)} /></label>
    {donos.length > 0
      ? <label>Dono<select value={dono} onChange={e => setDono(e.target.value)}>{donos.map(o => <option key={o} value={o}>{o}</option>)}</select></label>
      : <div className="br-campo">
        <label>Dono<input type="text" value={dono} maxLength={39} aria-describedby="br-dono-dica" onChange={e => setDono(e.target.value)} /></label>
        <span className="br-dica" id="br-dono-dica">A máquina não enviou os donos do gh: digite o usuário ou a organização do GitHub.</span>
      </div>}
    <fieldset className="br-visibilidade">
      <legend>Visibilidade</legend>
      <label className="br-opcao"><input type="radio" name="br-visibilidade" checked={!publico} onChange={() => setPublico(false)} />Privado</label>
      <label className="br-opcao"><input type="radio" name="br-visibilidade" checked={publico} onChange={() => setPublico(true)} />Público</label>
    </fieldset>
    {erro && <p role="alert" className="br-recusa">{erro}</p>}
    <div className="br-row">
      <button type="button" className="br-btn" onClick={cancelar}>Cancelar</button>
      <button type="button" className="br-btn br-perigo" disabled={!pronto} onClick={() => incluir({ dono: d, nome: n, publico })}>Incluir no projeto</button>
    </div>
  </section>;
}

/**
 * O formulário do NOVO PROJETO: nome, os repositórios e os produtos (new-direction, item 10) do catálogo da máquina (o
 * handshake do item 1), o modelo do projeto (funcionamento-workflow, item 7), a definição e o compartilhamento. Nasce em rascunho no
 * dev.kit — o plano, a aprovação e o disparo continuam lá.
 */
export function NovoProjetoNoBoard({ criacao, catalogo, recebidoEm }: { criacao: CriacaoDoBoard; catalogo: CatalogoRemoto | null; recebidoEm: string | null }) {
  const { sessao, sair } = useSessao();
  const comEmpresa = Boolean(sessao?.empresa);
  const repositorios = catalogo?.repositorios ?? [];
  const [nome, setNome] = useState('');
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [definicao, setDefinicao] = useState('');
  const [nivel, setNivel] = useState<'usuario' | 'time' | 'empresa'>(comEmpresa ? 'empresa' : 'usuario');
  // (new-direction, item 10) Os produtos das Rules da máquina: as Rules dos marcados entram na execução dos itens.
  // (new-sync, item 11) Com eles, os produtos da página Produtos que ainda não chegaram à máquina.
  const [doSite, setDoSite] = useState<ProdutoDoUsuario[] | null>(null);
  const [falhaDoSite, setFalhaDoSite] = useState('');
  const token = sessao?.token;
  useEffect(() => {
    if (!token) return;
    const c = new AbortController();
    api.produtos(token, c.signal).then(lidos => { if (!c.signal.aborted) setDoSite(lidos); }).catch(falha => {
      if (c.signal.aborted) return;
      if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
      else setFalhaDoSite(mensagemDaFalha(falha));
    });
    return () => c.abort();
  }, [token, sair]);
  const produtos = produtosOferecidos(catalogo?.produtos ?? [], doSite ?? []);
  const [produtosMarcados, setProdutosMarcados] = useState<string[]>([]);
  // O modelo começa vazio e é exigido quando dá para escolher: a API o aceita, e a máquina enviou os dela e diz que o aplica. O
  // dev.kit anterior ao campo também envia os agentes, mas ignoraria a escolha: para ele o formulário é o de antes, com o aviso.
  const suporte = useRecursosDoNovoProjeto();
  const apiAceitaModelo = suporte.aceita(recursoDoModelo);
  const modelos = modelosDoCatalogo(catalogo);
  const aplicaModelo = !!catalogo?.recursos?.includes(recursoDoModelo);
  const comModelo = apiAceitaModelo && aplicaModelo && modelos.length > 0;
  const [marcado, setMarcado] = useState('');
  const modelo = modelos.some(m => m.valor === marcado) ? marcado : '';
  // (repo-e-matriz, item 3) O "+ Criar repositório" só com a API e a máquina que o anunciam. A API anterior: o formulário de antes,
  // sem aviso. A máquina com o dev.kit anterior: o link some, com a explicação.
  const apiCria = suporte.aceita(recursoDoRepositorioNovo);
  const maquinaCria = !!catalogo?.recursos?.includes(recursoDoRepositorioNovo);
  const podeCriar = apiCria && maquinaCria;
  const [novos, setNovos] = useState<RepositorioNovoNoFormulario[]>([]);
  const [painel, setPainel] = useState<{ topo: number } | null>(null);
  const par = useRef<HTMLDivElement>(null);
  const quadro = useRef<HTMLFieldSetElement>(null);
  const link = useRef<HTMLButtonElement>(null);
  const novosMarcados = podeCriar ? novos.filter(n => n.marcado) : [];
  const pronto = nome.trim().length > 0 && escolhidos.length + novosMarcados.length > 0 && suporte.estado !== 'conferindo' && (!comModelo || modelo !== '');
  function alternar(repositorio: string) {
    setEscolhidos(atual => atual.includes(repositorio) ? atual.filter(r => r !== repositorio) : [...atual, repositorio]);
  }
  function alternarProduto(produto: string) {
    setProdutosMarcados(atual => atual.includes(produto) ? atual.filter(p => p !== produto) : [...atual, produto]);
  }
  // O painel fica na altura do quadro Repositórios, ao lado do diálogo (como a v6): medido ao abrir e de novo a cada mudança de
  // tamanho do diálogo (a fonte que carrega depois, o aviso que entra acima), para não ficar na altura de um layout que já passou.
  function medirTopo() {
    return quadro.current && par.current ? Math.max(0, quadro.current.getBoundingClientRect().top - par.current.getBoundingClientRect().top - 8) : 0;
  }
  function abrirPainel() { setPainel({ topo: medirTopo() }); }
  const painelAberto = !!painel;
  useLayoutEffect(() => {
    if (!painelAberto || typeof ResizeObserver === 'undefined') return;
    const remedir = () => setPainel(atual => {
      const topo = medirTopo();
      return atual && Math.abs(atual.topo - topo) > 0.5 ? { topo } : atual;
    });
    const observador = new ResizeObserver(remedir);
    if (par.current) observador.observe(par.current);
    if (quadro.current) observador.observe(quadro.current);
    remedir();
    return () => observador.disconnect();
  }, [painelAberto]);
  function fecharPainel() { setPainel(null); link.current?.focus(); }
  const ocupados = [...novos.map(n => `${n.dono}/${n.nome}`),
    ...repositorios.map(r => r.nome).filter(r => /^github\.com\//i.test(r)).map(r => r.replace(/^github\.com\//i, ''))];
  return <Dialogo titulo="Novo projeto no dev.kit" id="br-novo-projeto" fechar={criacao.fechar} par={par}
    lateral={podeCriar && painel && <CriarRepositorio maquina={criacao.maquina?.nome || 'A máquina'} donos={catalogo?.donos ?? []} ocupados={ocupados}
      topo={painel.topo} cancelar={fecharPainel} incluir={novo => { setNovos(atual => [...atual, { ...novo, marcado: true }]); fecharPainel(); }} />}>
    <form onSubmit={e => {
      e.preventDefault();
      if (pronto) void criacao.criar('projeto', {
        nome: nome.trim(), repositorios: escolhidos, ...(definicao.trim() ? { definicao: definicao.trim() } : {}), nivel,
        ...(produtosMarcados.length ? { produtos: produtosMarcados } : {}), ...(comModelo ? { modelo } : {}),
        ...(novosMarcados.length ? { repositoriosNovos: novosMarcados.map(({ dono, nome: repositorio, publico }) => ({ dono, nome: repositorio, publico })) } : {}),
      }, undefined, { aguardarDesfecho: novosMarcados.length > 0 });
    }}>
      <p>{criacao.maquina?.nome || 'Máquina'} · o dev.kit cria pelo mesmo caminho do <code>devcli projeto --criar</code>. O projeto nasce em rascunho: o plano, a aprovação e o disparo seguem no dev.kit.</p>
      <label>Nome<input type="text" value={nome} maxLength={200} required onChange={e => setNome(e.target.value)} /></label>
      <fieldset ref={quadro} className="br-repositorios">
        <legend>Repositórios (catálogo da máquina)</legend>
        {podeCriar && <button ref={link} type="button" className="br-link-criar" aria-expanded={!!painel} aria-controls="br-criar-repositorio"
          onClick={() => painel ? fecharPainel() : abrirPainel()}>+ Criar repositório</button>}
        {repositorios.map(r => <label key={r.nome} className="br-opcao">
          <input type="checkbox" checked={escolhidos.includes(r.nome)} onChange={() => alternar(r.nome)} />{r.nome}
        </label>)}
        {podeCriar && novos.map(n => <label key={`${n.dono}/${n.nome}`} className="br-opcao br-repositorio-novo" title={`github.com/${n.dono}/${n.nome}`}>
          <input type="checkbox" checked={n.marcado} aria-label={`${n.nome} · novo em ${n.dono}, ${n.publico ? 'público' : 'privado'}, criado pela máquina ao confirmar`}
            onChange={() => setNovos(atual => atual.map(x => x === n ? { ...x, marcado: !x.marcado } : x))} />
          <span className="br-repositorio-novo-nome">{n.nome}</span><span className="br-selo-novo" aria-hidden="true">NOVO</span>
          <span className="br-repositorio-novo-detalhe" aria-hidden="true">· {n.publico ? 'público' : 'privado'} · criado pela máquina ao confirmar</span>
        </label>)}
        {/* Com o repositório novo na lista, ele ocupa o lugar da dica do catálogo (a v6). */}
        {!(podeCriar && novos.length) && <span className="br-dica">{repositorios.length
          ? `Catálogo de ${recebidoEm ? new Date(recebidoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'} · Atualizar no chat traz os repositórios novos.`
          : 'O catálogo da máquina ainda não trouxe repositórios: use Atualizar no chat (o handshake).'}</span>}
        {apiCria && !maquinaCria && <span className="br-dica" role="note">O dev.kit desta máquina ainda não cria repositório pelo site: atualize-o na máquina
          (ou crie pelo <code>devcli repositorios --criar</code>) e use Atualizar no chat.</span>}
      </fieldset>
      {suporte.estado === 'conferindo' && <p role="status">Conferindo os modelos da máquina…</p>}
      {comModelo && <div className="br-campo">
        <label>Modelo do projeto
          <select value={modelo} required aria-describedby="br-modelo-dica" onChange={e => setMarcado(e.target.value)}>
            <option value="">Escolha o modelo</option>
            {modelos.map(m => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
          </select>
        </label>
        <span className="br-dica" id="br-modelo-dica">Usado em todos os itens e na finalização.</span>
      </div>}
      {apiAceitaModelo && !comModelo && <p className="br-aviso-do-modelo" role="status">
        {aplicaModelo ? 'Esta máquina não enviou modelos' : 'O dev.kit desta máquina ainda não recebe o modelo pelo site'}: o modelo do projeto será escolhido no dev.kit.</p>}
      {suporte.estado === 'falhou' && <p className="br-aviso-do-modelo" role="alert">Não foi possível conferir os modelos. Sem a escolha, o modelo do projeto será escolhido no dev.kit.{' '}
        <button type="button" className="br-btn" onClick={suporte.conferir}>Tentar novamente</button></p>}
      <fieldset>
        <legend>Produtos (da máquina e do site)</legend>
        {produtos.map(p => <label key={p.nome} className="br-opcao">
          <input type="checkbox" checked={produtosMarcados.includes(p.nome)} onChange={() => alternarProduto(p.nome)} />
          {`${p.nome} · ${p.rules} ${p.rules === 1 ? 'Rule' : 'Rules'}${p.soNoSite ? ' · do site' : ''}`}
        </label>)}
        <span className="br-dica">{produtos.length
          ? `As Rules dos produtos marcados entram na execução dos itens; nenhum marcado, só as Rules gerais.${produtos.some(p => p.soNoSite) ? ' Os do site chegam à máquina ao sincronizar.' : ''}`
          : doSite ? 'Nenhum produto cadastrado: crie na página Produtos do site ou no dev.kit (tela Rules).' : falhaDoSite ? '' : 'Lendo os produtos do site…'}</span>
        {falhaDoSite && <span className="br-dica" role="status">Não foi possível ler os produtos do site. {falhaDoSite}</span>}
      </fieldset>
      <label>Definição (opcional)<textarea value={definicao} maxLength={3000} onChange={e => setDefinicao(e.target.value)} /></label>
      <label>Compartilhamento
        <select value={nivel} onChange={e => setNivel(e.target.value as typeof nivel)}>
          <option value="usuario">Só eu</option>
          {comEmpresa && <><option value="time">Meu time</option><option value="empresa">Empresa</option></>}
        </select>
      </label>
      <Rodape criacao={criacao} pronto={pronto} />
    </form>
  </Dialogo>;
}

/**
 * O formulário do NOVO PROJETO DE DESIGN: o repositório do catálogo e o USO do teto de versões do plano (regra de impacto
 * #25). A criação não grava versão, mas com o teto cheio as versões seguintes do projeto serão recusadas no envio — o site avisa.
 */
export function NovoDesignNoBoard({ criacao, catalogo }: { criacao: CriacaoDoBoard; catalogo: CatalogoRemoto | null }) {
  const { sessao, sair } = useSessao();
  const repositorios = catalogo?.repositorios ?? [];
  const comDesign = new Set((catalogo?.designs ?? []).map(d => d.repositorio).filter(Boolean));
  const [repositorio, setRepositorio] = useState(() => (repositorios.find(r => !comDesign.has(r.nome)) ?? repositorios[0])?.nome ?? '');
  const [uso, setUso] = useState<UsoDoDesign | null>(null);
  const [falhaDoUso, setFalhaDoUso] = useState('');
  useEffect(() => {
    if (!sessao) return;
    let vivo = true;
    api.usoDoDesign(sessao.token).then(u => { if (vivo) setUso(u); }).catch(falha => {
      if (!vivo) return;
      if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
      else setFalhaDoUso(mensagemDaFalha(falha));
    });
    return () => { vivo = false; };
  }, [sessao, sair]);
  const cheio = !!uso && uso.versoes >= uso.tetoDeVersoes;
  return <Dialogo titulo="Novo projeto de design" id="br-novo-design" fechar={criacao.fechar}>
    <form onSubmit={e => { e.preventDefault(); if (repositorio) void criacao.criar('design', { repositorio }); }}>
      <p>{criacao.maquina?.nome || 'Máquina'} · o dev.kit abre (ou cria) o projeto do repositório, como o <code>devcli design --repo</code>. Nenhuma versão é gravada nem enviada.</p>
      <label>Repositório (catálogo da máquina)
        <select value={repositorio} onChange={e => setRepositorio(e.target.value)} disabled={!repositorios.length}>
          {!repositorios.length && <option value="">—</option>}
          {repositorios.map(r => <option key={r.nome} value={r.nome}>{r.nome}{comDesign.has(r.nome) ? ' · já tem design' : ''}</option>)}
        </select>
      </label>
      {!repositorios.length && <p>O catálogo da máquina ainda não trouxe repositórios: use Atualizar no chat (o handshake).</p>}
      {uso && <div className={`br-uso${cheio ? ' br-cheio' : ''}`} role={cheio ? 'alert' : undefined}>
        <span>Teto do plano {uso.plano}: {uso.versoes} de {uso.tetoDeVersoes} versões de design.</span>
        {cheio && <span> O teto está cheio: o projeto é criado, mas as versões novas dele serão recusadas no envio até liberar espaço (apague versões antigas ou fale com o gestor).</span>}
        <div className="br-bar" role="progressbar" aria-label="Uso do teto de versões" aria-valuenow={uso.versoes} aria-valuemin={0} aria-valuemax={uso.tetoDeVersoes}>
          <i style={{ width: `${Math.min(100, uso.tetoDeVersoes ? uso.versoes / uso.tetoDeVersoes * 100 : 0)}%` }} />
        </div>
      </div>}
      {falhaDoUso && <p>Não foi possível ler o uso do teto de versões. {falhaDoUso}</p>}
      <Rodape criacao={criacao} pronto={!!repositorio} />
    </form>
  </Dialogo>;
}
