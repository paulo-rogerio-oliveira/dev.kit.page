import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { AcaoNoProjetoRemoto, Artefato, PedidoDoPacote, ProdutorDoPacote, ResultadoDoPacote, MetadadosDoProdutor } from '../api/projetos';
import type { EstadoDoArtefato } from '../api/remoto';
import type { ArtefatosLocais } from '../api/artefatosLocais';
import { ArtefatosLocaisDoCard, type AcoesDePreviewNoCard } from './ArtefatosLocaisDoCard';
import './ArtefatosDoProjeto.css';

const releituraMs = 15_000;
const estadosAtivos = ['enfileirando', 'enfileirado', 'gerando', 'agente-pendente'];

/** A consulta fica suspensa sem token (painel fechado). Falhas preservam os metadados anteriores. */
export function useArtefatosDoBoard(token: string | undefined, versao: string) {
  const [porSlug, setPorSlug] = useState(new Map<string, Artefato[]>());
  const [erro, setErro] = useState('');
  const [bloqueado, setBloqueado] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const conta = useRef(token);
  const atualizar = useCallback(() => setTentativa(t => t + 1), []);
  useEffect(() => {
    if (conta.current !== token) { conta.current = token; setPorSlug(new Map()); setErro(''); setBloqueado(false); }
    if (!token) { setAtualizando(false); return; }
    const controller = new AbortController();
    let timer: number;
    async function carregar() {
      setAtualizando(true);
      try {
        const lista = await api.artefatosRecentes(token!, controller.signal);
        if (!controller.signal.aborted) { setPorSlug(new Map(lista.map(p => [p.slug, p.artefatos]))); setErro(''); setBloqueado(false); }
      } catch (falha) {
        if (!controller.signal.aborted) {
          if (falha instanceof ErroDaApi && [401, 403].includes(falha.status)) setBloqueado(true);
          setErro(`Não foi possível atualizar os artefatos. ${mensagemDaFalha(falha)}`);
        }
      } finally {
        if (!controller.signal.aborted) { setAtualizando(false); timer = window.setTimeout(carregar, releituraMs); }
      }
    }
    void carregar();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [token, versao, tentativa]);
  return { porSlug: conta.current === token ? porSlug : new Map<string, Artefato[]>(), erro, bloqueado, atualizando, atualizar };
}

export function repositorioCurto(repo: string) { return repo.replace(/\.git$/i, '').split(/[/:]/).filter(Boolean).at(-1) ?? repo; }
export function tamanhoDoArtefato(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`;
  if (Math.round(bytes / 102.4) < 10240) return `${(bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
}
function prazo(expiraEm: string, agora: number) {
  const minutos = Math.floor((Date.parse(expiraEm) - agora) / 60_000);
  return minutos <= 0 ? 'link vencido' : minutos < 60 ? `expira em ${minutos} min` : `expira em ${Math.floor(minutos / 60)} h`;
}
export function rotuloDoEstado(estado: string) {
  return ({ enfileirando: 'Gerando', enfileirado: 'Gerando · na fila', gerando: 'Gerando', 'em-andamento': 'Gerando',
    'agente-pendente': 'Gerando · agente resolvendo os parâmetros da skill', 'local-pronto': 'Gerado · local',
    'envio-pendente': 'Envio pendente', 'registro-pendente': 'Registro pendente', publicado: 'Gerado',
    'nao-aplicavel': 'Não gerado', falhou: 'Falhou', parcial: 'Parcial', expirado: 'Link vencido',
    'publicacao-pendente': 'Envio pendente' } as Record<string, string>)[estado] ?? 'Aguardando resultado';
}
/** Mesma identidade do NomeDoRepositorio do host: host/caminho, sem transporte, usuário ou sufixo Git. */
export function normalizarRepo(repo: string) {
  let nome = repo.trim();
  try {
    const url = new URL(nome);
    if (url.hostname) nome = url.hostname + url.pathname;
  } catch {
    nome = nome.replace(/^[^@]+@([^:]+):(.+)$/, '$1/$2');
  }
  return nome.replace(/\/+$/, '').replace(/\.git$/i, '').toLowerCase();
}
/** (projeto visual, item 1) O rótulo curto da origem da skill do pacote, como o desktop o escreve ("skill X (específica)"). */
const rotuloCurtoDaOrigem: Record<string, string> = { especifica: 'específica', global: 'global', legado: 'legado' };
/** O rótulo do selo de origem na previsão por repositório. */
export const rotuloDaOrigem = (origem?: string | null) =>
  ({ especifica: 'específica', global: 'global', legado: 'legado' } as Record<string, string>)[origem ?? ''] ?? 'nativo';
export const rotuloDoProdutor = (p?: MetadadosDoProdutor | string | null) => typeof p === 'string' ? p : p
  ? p.tipo === 'skill' ? `skill ${p.nome}${p.origem && rotuloCurtoDaOrigem[p.origem] ? ` (${rotuloCurtoDaOrigem[p.origem]})` : ''}`
    : ({ principal: 'executável principal', 'todos-os-executaveis': 'todos os executáveis', previa: 'prévia', 'nao-aplicavel': 'não gera' }[p.tipo]) : '';

/**
 * (projeto visual, item 1) O que a previsão diz de um repositório, sem repetir a skill: o fim do motivo da skill ("comando
 * direto"), a prévia do front, ou o executável detectado.
 */
function detalheDoProdutor(p: ProdutorDoPacote) {
  if (p.skill) return p.motivo.replace(/^skill .+?\):\s*/, '');
  if (p.formato === 'preview' && p.aplicavel) return `prévia · ${frontDaPrevia(p)}`;
  return p.aplicavel && !p.falhou && p.produtor && p.produtor !== p.formato ? `${p.produtor} · ${p.motivo}` : p.motivo;
}
/** (projeto visual, item 7) O front da prévia: "Front Vite" quando o host diz a tecnologia; no host anterior, o motivo dele. */
const frontDaPrevia = (p: ProdutorDoPacote) => p.tecnologia ? `Front ${p.tecnologia}` : p.motivo;
/**
 * (projeto visual, item 7, proposta artefato-geracao-board v79) A prévia do front que vem JUNTO do pacote do mesmo repositório
 * (a API e o front): "+ prévia local · Front Vite"; a que não gera, com o motivo.
 */
const previaJunto = (p: ProdutorDoPacote) => !p.aplicavel ? `+ prévia: não gera · ${p.motivo}`
  : `+ prévia${p.local ? ' local' : ''} · ${frontDaPrevia(p)}`;
/** O front de um resultado de prévia: a tecnologia vem no nome do produtor "previa" (o host do item 7). */
function frontDoResultado(r: ResultadoDoPacote | EstadoDoArtefato) {
  const p = r.produtor;
  return p && typeof p === 'object' && p.tipo === 'previa' && p.nome ? `Front ${p.nome}` : 'Prévia do front';
}
/**
 * (projeto visual, item 7) Um bloco por repositório, na ordem do pedido: com a API e o front no mesmo repositório (um pacote e
 * uma prévia), a prévia entra no bloco do pacote, logo abaixo dele; o resto, um bloco por resultado, como antes.
 */
export function agruparPorRepositorio<T extends { repositorio: string; tipo: string }>(resultados: T[]) {
  const grupos = new Map<string, T[]>();
  for (const r of resultados) grupos.set(normalizarRepo(r.repositorio), [...(grupos.get(normalizarRepo(r.repositorio)) ?? []), r]);
  return [...grupos.values()].flatMap(g => {
    const pacotes = g.filter(r => r.tipo === 'pacote'), previas = g.filter(r => r.tipo === 'preview');
    return pacotes.length === 1 && previas.length === 1 && g.length === 2 ? [{ principal: pacotes[0], previa: previas[0] as T | undefined }]
      : g.map(principal => ({ principal, previa: undefined as T | undefined }));
  });
}
const rotuloDoPedido = (pedido: PedidoDoPacote) => pedido.resultados.some(r => r.estado === 'agente-pendente')
  ? rotuloDoEstado('agente-pendente') : rotuloDoEstado(pedido.estado);
const corDoSelo = (estado: string) => ['publicado', 'local-pronto'].includes(estado) ? 'pacote-selo-sucesso'
  : ['nao-aplicavel', 'falhou', 'parcial'].includes(estado) ? 'pacote-selo-erro' : 'pacote-selo-pendente';
const seloCurto = (rotulo: string) => rotulo.startsWith('Gerando') ? 'Gerando' : rotulo;
function linkValido(link: string) {
  try { const url = new URL(link); return !url.username && !url.password && (url.protocol === 'https:' || url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)); }
  catch { return false; }
}

type Opcoes = Omit<AcaoNoProjetoRemoto, 'acao' | 'projeto'>;
export interface PropsDoPacote extends AcoesDePreviewNoCard {
  nome: string; slug: string; artefatos: Artefato[]; gerar: (slug: string, opcoes?: Opcoes) => void | Promise<boolean>;
  desabilitado: boolean; motivo: string; agora: number; repositorios?: string[]; branch?: string;
  estados?: EstadoDoArtefato[]; capacidade?: boolean; erro?: string; erroDoPedido?: string;
  atualizar?: () => void; atualizando?: boolean; linksAutorizados?: boolean;
  pedidos?: PedidoDoPacote[]; produtores?: ProdutorDoPacote[];
  /**
   * (projeto visual, item 1) A escolha ANTIGA do projeto (o legado): o painel só a mostra — vale onde nenhuma skill marcada
   * vale, até ser retirada no dev.kit. A skill do pacote é de cada repositório, e o Board não a escolhe mais.
   */
  skillDoPacote?: string;
  /**
   * (projeto visual, item 7) O "Abrir no app do dev" da prévia local: pede ao app da máquina, pela fila, para abrir a prévia do
   * artefato no navegador dela. Ausente (sem máquina ou com outro pedido em curso), o botão fica desabilitado.
   */
  abrirPrevia?: (slug: string, artefato: number) => void | Promise<boolean>;
  configuracaoDoPacote?: 'Debug' | 'Release'; salvarConfiguracao?: (valor: 'Debug' | 'Release') => Promise<void>;
  locais?: ArtefatosLocais | null; previewDesabilitado?: boolean; mostrarLocais?: boolean;
}

/** Painel do projeto inteiro. As ações individuais existentes se limitam a retomar a etapa do mesmo resultado. */
export function ArtefatosDoCard({ nome, slug, artefatos, gerar, desabilitado, motivo, agora, repositorios = [], branch = '',
  estados = [], capacidade = false, erro = '', erroDoPedido = '', atualizar, atualizando = false, linksAutorizados = true,
  pedidos = [], produtores = [], skillDoPacote = '', abrirPrevia, configuracaoDoPacote = 'Debug', salvarConfiguracao,
  locais, maquina, atualizado, operarPreview, consultar, previewDesabilitado = desabilitado, mostrarLocais = true }: PropsDoPacote) {
  const [enviando, setEnviando] = useState(false);
  const [destinosAbertos, setDestinosAbertos] = useState<number[]>([]);
  const [aguardando, setAguardando] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [abrindo, setAbrindo] = useState(false);
  const trava = useRef(false);
  /** (projeto visual, item 7) Pede ao app do dev a prévia local do artefato; o endereço local não vem ao site. */
  async function abrir(artefato: number) {
    if (!abrirPrevia || abrindo) return;
    setAbrindo(true); setMensagem('');
    try {
      const aceito = await abrirPrevia(slug, artefato);
      setMensagem(aceito === false ? 'O pedido não foi enviado. Confira o motivo e tente novamente.'
        : 'Pedido enviado ao app do dev: ele abre a prévia local no navegador da máquina.');
    } catch (falha) { setMensagem(mensagemDaFalha(falha)); }
    finally { setAbrindo(false); }
  }
  const botaoDaPrevia = (artefato: number) => <button className="br-btn" disabled={!abrirPrevia || abrindo}
    title={abrirPrevia ? 'Pede ao app do dev.kit da máquina para abrir a prévia local no navegador dela; o endereço local não sai da máquina.'
      : 'Conecte a máquina do dev.kit (sem outro pedido em curso) para abrir a prévia local.'}
    onClick={() => void abrir(artefato)}>Abrir no app do dev</button>;
  /** (projeto visual, item 7, proposta artefato-geracao-board v79) A prévia do front no bloco do pacote do mesmo repositório. */
  function blocoDaPrevia(p: ResultadoDoPacote | EstadoDoArtefato, link?: Artefato) {
    const local = p.estado === 'local-pronto';
    const url = link?.link ?? ('link' in p ? p.link : '');
    const valido = p.estado === 'publicado' && linksAutorizados && linkValido(url);
    return <div className="pacote-previa" key={`previa-${p.id}`} aria-label={`Prévia do front de ${repositorioCurto(p.repositorio)}`}>
      <div className="pacote-resultado-acoes"><span className={`br-chip ${corDoSelo(p.estado)}`}>{local ? 'Prévia local' : seloCurto(rotuloDoEstado(p.estado))}</span>
        {local && botaoDaPrevia(p.id)}
        {valido && <a className="br-btn" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir a prévia de ${repositorioCurto(p.repositorio)}`}>Abrir prévia</a>}
      </div>
      <small>{frontDoResultado(p)}{local ? ' · sem Static Web Apps' : p.estado === 'publicado' ? ' · Static Web Apps' : ''}</small>
      {local ? <p>O app do dev abre a prévia no navegador dele.</p>
        : <p className={['nao-aplicavel', 'falhou'].includes(p.estado) ? 'pacote-motivo-erro' : undefined}>{p.detalhe}</p>}
    </div>;
  }
  const resultados = pedidos.flatMap(p => p.resultados);
  const emAndamento = [...estados, ...resultados].some(e => estadosAtivos.includes(e.estado));
  const revisao = [...estados, ...resultados].map(e => `${e.id}/${e.estado}`).join('|') + artefatos.map(a => `${a.id}/${a.expiraEm}`).join('|');
  useEffect(() => { setAguardando(false); }, [revisao, erroDoPedido]);
  const bloqueado = desabilitado || enviando || aguardando || emAndamento || !capacidade;
  const razao = emAndamento || aguardando ? 'Um pedido deste projeto está em andamento. Aguarde o resultado.'
    : desabilitado && motivo ? motivo : !capacidade ? 'Atualize o host para gerar o pacote do projeto.' : motivo;
  async function pedir(opcoes: Opcoes = {}) {
    if (bloqueado || trava.current) return;
    trava.current = true; setEnviando(true); setMensagem('');
    try {
      const aceito = await gerar(slug, opcoes);
      if (aceito === false) { setMensagem('O pedido não foi enviado. Confira o motivo e tente novamente.'); return; }
      setAguardando(true);
      setMensagem('Pedido aceito na fila. Acompanhe a geração e o motivo por repositório.');
    } catch (falha) { setMensagem(mensagemDaFalha(falha)); }
    finally { trava.current = false; setEnviando(false); }
  }

  async function escolherConfiguracao(valor: 'Debug' | 'Release') {
    if (bloqueado || !salvarConfiguracao || trava.current) return;
    trava.current = true; setEnviando(true); setMensagem('');
    try { await salvarConfiguracao(valor); setMensagem(`Configuração do pacote salva: ${valor}.`); }
    catch (falha) { setMensagem(mensagemDaFalha(falha)); }
    finally { trava.current = false; setEnviando(false); }
  }
  const ordenados = [...pedidos].sort((a, b) => Date.parse(b.criadoEm) - Date.parse(a.criadoEm));
  const ultimo = ordenados[0];
  function linha(r: ResultadoDoPacote | EstadoDoArtefato, link?: Artefato, previa?: ResultadoDoPacote | EstadoDoArtefato) {
    const completo = 'link' in r ? r : undefined;
    const url = link?.link ?? completo?.link ?? '';
    const expira = link?.expiraEm ?? completo?.validoAte;
    const retido = !link?.retidoAte || Date.parse(link.retidoAte) > agora;
    const vencido = !!expira && Date.parse(expira) <= agora;
    const valido = r.estado === 'publicado' && linksAutorizados && retido && !vencido && linkValido(url);
    const tipo = link?.tipo ?? r.tipo;
    const produtor = rotuloDoProdutor(r.produtor);
    const configuracao = completo?.ciclo?.configuracaoDoPacote ?? ('configuracaoDoPacote' in r ? r.configuracaoDoPacote : null);
    const branchDaOrigem = completo?.ciclo?.branch ?? ('branch' in r ? r.branch : '') ?? branch;
    const destinoAusente = tipo === 'preview' && ['falhou', 'nao-aplicavel', 'local-pronto'].includes(r.estado)
      && /destino|--swa-app/i.test(r.detalhe);
    // (projeto visual, item 7) O front sozinho no repositório com a prévia local pronta: o app do dev a abre, sem link no site.
    const previaLocal = tipo === 'preview' && r.estado === 'local-pronto';
    const geracao = link ? geracaoDoPublicado(link, locais) : null;
    return <div className="pacote-resultado" key={`${r.id}-${r.repositorio}`}>
      <div className="pacote-resultado-acoes"><span className={`br-chip ${corDoSelo(vencido ? 'expirado' : r.estado)}`}>{vencido ? 'Link vencido' : previaLocal ? 'Prévia local' : seloCurto(rotuloDoEstado(r.estado))}</span>
        {destinoAusente && <button className="br-btn" onClick={() => setDestinosAbertos(ids => ids.includes(r.id) ? ids : [...ids, r.id])}>Configurar</button>}
        {previaLocal && botaoDaPrevia(r.id)}
        {valido && <a className="br-btn" href={url} target="_blank" rel="noopener noreferrer" aria-label={`${tipo === 'preview' ? 'Abrir a prévia' : 'Baixar o pacote'} de ${repositorioCurto(r.repositorio)} · ${r.sha.slice(0, 7)}${geracao !== null ? `, geração ${geracao}` : ''}`}>{tipo === 'preview' ? 'Abrir prévia' : 'Baixar'}</a>}
      </div>
      <strong>{repositorioCurto(r.repositorio)}</strong>
      {geracao !== null && <span>Geração nº {geracao}</span>}
      <small><code>{r.sha.slice(0, 7)}</code>{branchDaOrigem && ` · ${branchDaOrigem}`} · {produtor || tipo || 'produtor a detectar'}
        {tipo === 'pacote' && configuracao && ` · ${configuracao}`}
        {tipo !== 'preview' && ` · ${tamanhoDoArtefato(link?.tamanho ?? completo?.tamanho ?? 0)}`}{expira && ` · ${prazo(expira, agora)}`}</small>
      <p className={['nao-aplicavel', 'falhou'].includes(r.estado) ? 'pacote-motivo-erro' : undefined}>{r.detalhe}</p>
      {destinoAusente && destinosAbertos.includes(r.id) && <div role="note" className="pacote-orientacao-destino">
        <p>Abra Configurar destino no desktop desta máquina ou execute no host o comando abaixo. O destino é compartilhado por todos os projetos da máquina.</p>
        <code>{`devcli projeto --projeto ${slug} --artefato --swa-app <app> --swa-grupo <grupo> --swa-assinatura <id> --aplicar`}</code>
        <p>Use o Static Web App da prévia e informe também --preview-api-url e --preview-site-url quando exigidos pelo projeto. Esta orientação não altera a configuração.</p>
      </div>}
      {r.estado === 'agente-pendente' && !r.detalhe.toLowerCase().includes('agente resolvendo os parâmetros da skill') && <p>Gerando · agente resolvendo os parâmetros da skill</p>}
      {!linksAutorizados && <p>Consulte a lista com uma sessão autorizada para abrir o resultado.</p>}
      {vencido && <p>O link venceu. Atualize os links sem gerar novamente.</p>}
      {(r.estado === 'envio-pendente' || r.estado === 'registro-pendente' || r.estado === 'local-pronto' && tipo === 'pacote') && <button className="br-btn" disabled={bloqueado} onClick={() => void pedir({ retomar: r.id })}>
        {r.estado === 'registro-pendente' ? 'Tentar registro novamente' : 'Tentar envio novamente'}</button>}
      {previaLocal && <p>{frontDoResultado(r)} · sem Static Web Apps. O app do dev abre a prévia no navegador dele.</p>}
      {(r.estado === 'falhou' || r.estado === 'nao-aplicavel') && <p>Corrija o motivo informado no host e use Gerar pacote para tentar novamente.</p>}
      {previa && blocoDaPrevia(previa, artefatos.find(a => a.id === previa.idRemoto))}
    </div>;
  }
  /** O bloco de cada repositório: o pacote e, com a API e o front, a prévia logo abaixo (projeto visual, item 7). */
  const blocos = (lista: (ResultadoDoPacote | EstadoDoArtefato)[]) => agruparPorRepositorio(lista)
    .map(({ principal, previa }) => linha(principal, artefatos.find(a => a.id === principal.idRemoto), previa));
  const reposDoUltimo = new Set(ultimo?.resultados.map(r => normalizarRepo(r.repositorio)));
  const idsAgrupados = new Set(resultados.map(r => r.id));
  const semPedido = estados.filter(e => !idsAgrupados.has(e.id));
  const semEstado = artefatos.filter(a => !estados.some(e => e.idRemoto === a.id) && !resultados.some(r => r.idRemoto === a.id));
  const legadoValido = skillDoPacote ? legadoValeEm(repositorios, produtores) : [];
  const comEscopoDoLegado = produtores.some(p => typeof p.legadoAceito === 'boolean');
  return <section className="br-artefatos pacote-projeto" aria-label={`Artefatos de ${nome}`}>
    <div className="br-artefatos-titulo"><span>Pacote do projeto · {nome}</span>
      <button className="br-btn br-gerar" disabled={bloqueado} title={razao} onClick={() => void pedir()}>Gerar pacote</button></div>
    {bloqueado && razao && <p>{razao}</p>}
    {locais && mostrarLocais && <ArtefatosLocaisDoCard locais={locais} slug={slug} maquina={maquina} atualizado={atualizado}
      operarPreview={operarPreview} consultar={consultar} desabilitado={previewDesabilitado} />}
    <div className="pacote-card"><h3>Pacote do projeto</h3>
      <p>Um clique gera o projeto integrado: o estado atual de {branch || 'cada branch do projeto'} em todos os repositórios. Sem perguntas.</p>
      <label>Configuração<select aria-label="Configuração do pacote" value={configuracaoDoPacote}
        disabled={bloqueado || !salvarConfiguracao} onChange={e => void escolherConfiguracao(e.target.value as 'Debug' | 'Release')}>
        <option value="Debug">Debug · padrão</option><option value="Release">Release</option>
      </select></label>
      <p>Debug abre ao lado do dev.kit instalado. Release é a distribuição: uma instância por máquina.</p>
      {/* (projeto visual, item 1, proposta artefato-geracao-board v70) A skill do pacote é de CADA repositório: o seletor do
          projeto saiu; a previsão do host diz a skill que vale em cada um e de onde ela vem (específica, global, legado ou
          nativo). Só metadados: o comando da skill nunca chega ao site. */}
      <p className="pacote-explicacao">A skill do pacote é de cada repositório: vem da marcação <strong>Usar para pacote dos repositórios</strong> na skill (a específica prevalece sobre a global).</p>
      <div className="pacote-produtores" aria-label="Skill do pacote por repositório">{repositorios.map(repo => {
        const doRepositorio = produtores.filter(p => normalizarRepo(p.repositorio) === normalizarRepo(repo));
        const produtor = doRepositorio[0];
        // (projeto visual, item 7) A API e o front no mesmo repositório: a prévia do front vem logo abaixo do pacote.
        const previa = doRepositorio.slice(1).find(p => p.formato === 'preview');
        const origem = produtor?.origem || (produtor?.skill ? 'legado' : 'nativo');
        return <div key={repo}><strong>{repositorioCurto(repo)}</strong>{produtor
          ? <span className="pacote-previsao">{produtor.falhou ? 'Falhou' : produtor.skill || (!produtor.aplicavel ? 'Não gera' : 'sem skill marcada')}
            {!produtor.falhou && (produtor.aplicavel || produtor.skill) && <span className={`pacote-origem pacote-origem-${origem}`}>{rotuloDaOrigem(origem)}</span>}
            {` · ${detalheDoProdutor(produtor)}`}</span>
          : <span>Aguardando a previsão do produtor no host.</span>}
          {previa && <span className="pacote-previa-junto">{previaJunto(previa)}</span>}</div>;
      })}</div>
      {skillDoPacote && <p className="pacote-legado" role="note">Escolha antiga do projeto: <strong>{skillDoPacote}</strong> (legado), {
        !produtores.length ? 'vale onde nenhuma skill marcada vale, até ser retirada no dev.kit.'
          : legadoValido.length > 0 ? `válida em ${legadoValido.join(', ')} até ser retirada no dev.kit.`
            : comEscopoDoLegado ? 'não vale em nenhum repositório do projeto: o filtro dela não aceita nenhum. Retire-a no dev.kit.'
              : 'não vale em nenhum repositório agora: a marcação por repositório prevalece. Retire-a no dev.kit.'}</p>}
      <a className="pacote-editar-skills" href="/catalogo">Editar as skills no Catálogo</a>
    </div>
    {(mensagem || erroDoPedido) && <p role="status">{erroDoPedido || mensagem}</p>}
    {erro && <p role="alert">{erro} Os resultados anteriores foram preservados; os dados podem estar desatualizados.</p>}
    <div className="pacote-card"><h3>Último pacote</h3>
      {ultimo ? <><small>{new Date(ultimo.criadoEm).toLocaleString('pt-BR')} · {rotuloDoPedido(ultimo)}</small>
        {blocos(ultimo.resultados)}
        {repositorios.filter(r => !reposDoUltimo.has(normalizarRepo(r))).map(r => <p key={r}><strong>{repositorioCurto(r)}</strong> · Sem resultado neste pedido.</p>)}
      </> : <><p>Nenhum pedido identificado nesta consulta.</p>
        {repositorios.map(repo => {
          const estado = estados.find(e => normalizarRepo(e.repositorio) === normalizarRepo(repo));
          const a = artefatos.find(e => normalizarRepo(e.repositorio) === normalizarRepo(repo));
          // (projeto visual, item 7) O mesmo pedido do repositório: o pacote e a prévia do front no mesmo bloco.
          const doPedido = estado?.pedidoId ? estados.filter(e => e.pedidoId === estado.pedidoId && normalizarRepo(e.repositorio) === normalizarRepo(repo)) : [];
          return estado ? doPedido.length > 1 ? blocos(doPedido) : linha(estado, artefatos.find(a => a.id === estado.idRemoto)) : a ? linha(estadoDe(a), a)
            : <p key={repo}><strong>{repositorioCurto(repo)}</strong> · Aguardando resultado.</p>;
        })}
        {!repositorios.length && artefatos.map(a => linha(estadoDe(a), a))}
      </>}
      {atualizar && <button className="br-btn" disabled={atualizando} onClick={atualizar}>{atualizando ? 'Atualizando links…' : 'Atualizar lista e links'}</button>}
    </div>
    <div className="pacote-card"><h3>Anteriores</h3>
      {ordenados.slice(1).map(p => <details key={p.id}><summary><span className={`br-chip ${corDoSelo(p.estado)}`}>{seloCurto(rotuloDoPedido(p))}</span>{rotuloDoPedido(p).includes('agente resolvendo') && <span> · agente resolvendo os parâmetros da skill</span>}<span className="pacote-anterior-origem">{new Date(p.criadoEm).toLocaleString('pt-BR')} · {p.resultados.map(r => repositorioCurto(r.repositorio)).join(' · ')}</span></summary>
        {blocos(p.resultados)}</details>)}
      {(ultimo ? semPedido : semPedido.filter(e => estados.find(a => normalizarRepo(a.repositorio) === normalizarRepo(e.repositorio))?.id !== e.id)).map(e => <details key={`local-${e.id}`}><summary>{rotuloDoEstado(e.estado)} · {repositorioCurto(e.repositorio)}</summary>{linha(e)}</details>)}
      {semEstado.filter(a => ultimo || repositorios.length > 0 && artefatos.find(e => normalizarRepo(e.repositorio) === normalizarRepo(a.repositorio))?.id !== a.id).map(a => <details key={`remoto-${a.id}`}><summary>Gerado · {repositorioCurto(a.repositorio)} · {a.sha.slice(0, 7)}</summary>{linha(estadoDe(a), a)}</details>)}
    </div>
  </section>;
}

/** O retrato identifica; somente a lista autorizada da API fornece o link e o prazo atuais. Ambiguidade não cria vínculo. */
function geracaoDoPublicado(a: Artefato, locais?: ArtefatosLocais | null): number | null {
  if (locais?.contrato !== 1) return null;
  function corresponde(p: { idRemoto: number; tipo: string; sha: string; hash: string; tamanho: number }) {
    return Number.isSafeInteger(p.idRemoto) && p.idRemoto > 0 && p.idRemoto === a.id && p.tipo === a.tipo
      && /^[a-f0-9]{40}([a-f0-9]{24})?$/i.test(p.sha) && p.sha.toLowerCase() === a.sha.toLowerCase()
      && p.hash.toLowerCase() === a.hash.toLowerCase() && p.tamanho === a.tamanho;
  }
  const geracoes = locais.artefatos.filter(g =>
    (g.publicacao && corresponde(g.publicacao))
    || (g.pacote && corresponde({ ...g.pacote, tipo: 'pacote' })));
  return geracoes.length === 1 ? geracoes[0].id : null;
}

/**
 * (projeto visual, item 1, proposta artefato-geracao-board v70) Onde a escolha antiga do projeto é válida — "válida em git.kit
 * até ser retirada": os repositórios que o filtro dela aceita (`legadoAceito`, dito pelo host). Nesses, a marcada prevalece
 * onde houver, e a lista acima mostra a origem que vale. O host anterior não manda o escopo: vale onde a origem é o legado.
 */
function legadoValeEm(repositorios: string[], produtores: ProdutorDoPacote[]) {
  const comEscopo = produtores.some(p => typeof p.legadoAceito === 'boolean');
  return repositorios.filter(repo => produtores.some(p => normalizarRepo(p.repositorio) === normalizarRepo(repo)
    && (comEscopo ? p.legadoAceito === true : p.origem === 'legado' || (!p.origem && !!p.skill)))).map(repositorioCurto);
}

function estadoDe(a: Artefato): EstadoDoArtefato {
  return { id: a.id, tipo: a.tipo, repositorio: a.repositorio, sha: a.sha, estado: 'publicado', etapa: 'concluido', detalhe: '', idRemoto: a.id, criadoEm: a.criadoEm };
}
