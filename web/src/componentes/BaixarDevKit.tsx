import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, codigoDaFalha, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { EnvioDoLink, LoginResponse, VersaoDoDevKit } from '../api/tipos';
import { salvarArquivo } from '../arquivos';
import { formatar } from '../formatar';
import { planoDaSessao } from '../planos';
import { papelDa, useSessao } from '../sessao';

/** O que a página sabe da última versão: ainda perguntando, a versão, ou indisponível (o 503 da API). */
export type EstadoDaVersao = { tipo: 'carregando' } | { tipo: 'pronta'; versao: VersaoDoDevKit } | { tipo: 'indisponivel' };

/**
 * A última versão do dev.kit, lida UMA vez em `GET /api/versoes/ultima` pela página que mostra os downloads — a landing
 * tem o teste grátis no topo, no hero, nos planos e na chamada final, e todos repartem a mesma resposta. A rota continua
 * anônima: só o zip exige o login.
 */
export function useUltimaVersao(): EstadoDaVersao {
  const [estado, setEstado] = useState<EstadoDaVersao>({ tipo: 'carregando' });
  useEffect(() => {
    let vivo = true;
    api.ultimaVersao()
      .then((versao) => vivo && setEstado({ tipo: 'pronta', versao }))
      .catch(() => vivo && setEstado({ tipo: 'indisponivel' }));
    return () => {
      vivo = false;
    };
  }, []);
  return estado;
}

/** O porquê do download sem link: ainda consultando ou indisponível. */
export const motivoSemDownload = (estado: EstadoDaVersao) =>
  estado.tipo === 'carregando' ? 'Consultando a última versão…' : 'Download indisponível no momento.';

/** Quanto o Reenviar espera depois de cada envio (a rota também tem o limite por IP). */
export const ESPERA_DO_REENVIO_SEGUNDOS = 60;

/** O Reenviar com espera, o mesmo no diálogo e na página do link. */
export function useEsperaDoReenvio(inicial = 0) {
  const [espera, setEspera] = useState(inicial);
  useEffect(() => {
    if (espera <= 0) return;
    const passo = window.setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => window.clearTimeout(passo);
  }, [espera]);
  return { espera, esperar: useCallback(() => setEspera(ESPERA_DO_REENVIO_SEGUNDOS), []) };
}

/** "Reenviar em 0:42" durante a espera; senão, o nome do botão. */
export const textoDoReenvio = (espera: number, nome: string) =>
  espera > 0 ? `Reenviar em ${Math.floor(espera / 60)}:${String(espera % 60).padStart(2, '0')}` : nome;

/**
 * A conta de teste, que só baixa pelo link do e-mail: o usuário sem empresa e fora do Pro (quem assina o Básico tem a empresa
 * individual da compra). É a regra da API com o que o login traz; quando os dois divergem, vale o 403 `teste-pelo-email` dela.
 */
export function baixaSoPeloEmail(sessao: LoginResponse | null): boolean {
  return !!sessao && papelDa(sessao) === 'dev' && !sessao.empresa && planoDaSessao(sessao) !== 'pro';
}

/** A aba do "Baixar o dev.kit" (proposta nd-baixar-cadastro v2) ou a confirmação (nd-baixar-confirmacao v2). */
type Etapa = 'cadastro' | 'entrar' | 'confirmacao';

/** O que os botões de download da página usam: pedir o download (logado baixa; sem login abre o diálogo) e o estado. */
export interface DownloadDoDevKit {
  pedir: () => void;
  baixando: boolean;
  /** A conta de teste: o botão envia o link para o e-mail dela, em vez de baixar. */
  peloEmail: boolean;
  /** O diálogo (e o aviso de falha do download): a página o põe UMA vez. */
  dialogo: ReactNode;
}

/**
 * O download do dev.kit com LOGIN (new-direction, item 8; reverte o download anônimo da US #425). Logado, o assinante, o usuário
 * de empresa e o admin baixam direto, com o token da sessão; a conta de teste recebe o link no próprio e-mail
 * (assinaturas-e-leads, item 6). Sem login, abre o "Baixar o dev.kit" (proposta nd-baixar-cadastro v2), com o cadastro curto
 * (padrão) e o Entrar. O 401 (a sessão venceu) encerra a sessão e abre o Entrar.
 * @param abrirAoCarregar A aba com que o diálogo abre sem login: o Entrar no link antigo do e-mail (`/?baixar=1`), o cadastro
 * no link inválido (`/?baixar=cadastro`).
 */
export function useDownloadDoDevKit({ abrirAoCarregar = null }: { abrirAoCarregar?: 'cadastro' | 'entrar' | null } = {}): DownloadDoDevKit {
  const { sessao, sair } = useSessao();
  const [etapa, setEtapa] = useState<Etapa | null>(() => (sessao ? null : abrirAoCarregar));
  const [envio, setEnvio] = useState<EnvioDoLink | null>(null);
  const [baixando, setBaixando] = useState(false);
  const [falha, setFalha] = useState('');
  const [avisoDoEntrar, setAvisoDoEntrar] = useState('');
  // A API recusou o download direto desta sessão: daqui em diante, o botão também envia o link.
  const [recusada, setRecusada] = useState('');
  // O botão que pediu: ao fechar o diálogo, o foco volta a ele.
  const quemPediu = useRef<Element | null>(null);

  /** O 401 leva ao Entrar; o resto vira o aviso da página. */
  const falhou = useCallback((erro: unknown, oQue: string) => {
    if (erro instanceof ErroDaApi && erro.status === 401) {
      sair('expirou');
      setAvisoDoEntrar('A sua sessão venceu: entre de novo para baixar.');
      setEtapa('entrar');
    } else {
      setFalha(`Não foi possível ${oQue}: ${mensagemDaFalha(erro)}`);
    }
  }, [sair]);

  const enviarOLink = useCallback(async (token: string) => {
    setFalha('');
    setBaixando(true);
    try {
      setEnvio(await api.pedirLinkDeDownload(token));
    } catch (erro) {
      setEnvio(null);
      falhou(erro, 'enviar o link de download');
    } finally {
      setBaixando(false);
    }
  }, [falhou]);

  const baixarCom = useCallback(async (quem: LoginResponse) => {
    if (baixaSoPeloEmail(quem)) return enviarOLink(quem.token);
    setFalha('');
    setBaixando(true);
    try {
      salvarArquivo(await api.baixarDevKit(quem.token));
    } catch (erro) {
      if (codigoDaFalha(erro) === 'teste-pelo-email') {
        setRecusada(quem.token);
        return enviarOLink(quem.token);
      }
      falhou(erro, 'baixar o dev.kit');
    } finally {
      setBaixando(false);
    }
  }, [enviarOLink, falhou]);

  const peloEmail = baixaSoPeloEmail(sessao) || (!!sessao && sessao.token === recusada);
  const pedir = useCallback(() => {
    if (baixando) return;
    quemPediu.current = document.activeElement;
    if (sessao) void (peloEmail ? enviarOLink(sessao.token) : baixarCom(sessao));
    else {
      setAvisoDoEntrar('');
      setEtapa('cadastro');
    }
  }, [baixando, sessao, peloEmail, enviarOLink, baixarCom]);

  const dialogo = (
    <>
      {etapa && (
        <DialogoDoDownload
          etapaInicial={etapa}
          quemPediu={quemPediu}
          aviso={avisoDoEntrar}
          fechar={() => setEtapa(null)}
          aoEntrar={(quem) => {
            setEtapa(null);
            void baixarCom(quem);
          }}
        />
      )}
      {envio && sessao && (
        <DialogoDoEnvio envio={envio} quemPediu={quemPediu} enviando={baixando} fechar={() => setEnvio(null)} reenviar={() => void enviarOLink(sessao.token)} />
      )}
      {falha && <p className="baixar-falha" role="alert">{falha}</p>}
    </>
  );
  return { pedir, baixando, peloEmail, dialogo };
}

/**
 * O botão de download do dev.kit, que é também o TESTE GRÁTIS. Desde o new-direction (item 8) o zip exige o login: o
 * botão chama o {@link useDownloadDoDevKit} da página — logado baixa direto; sem login abre o cadastro curto. Na conta de teste
 * logada o nome vira "Enviar o link para o meu e-mail" (`textoPeloEmail` o encurta onde não cabe).
 *
 * Duas variantes (landing-2, item 1):
 * - `chamada`: o botão primário "Testar grátis" do topo, do hero e da chamada final (com a seta decorativa, quando
 *   pedida). Sem versão, desabilitado com o motivo no título; quem mostra o motivo por extenso é a nota da página.
 * - `nota` (padrão): o grupo dos planos, com a versão, a data, o tamanho e o que o teste pede.
 */
export function BaixarDevKit({ estado, texto, textoPeloEmail = 'Enviar o link para o meu e-mail', download, variante = 'nota', seta = false }: {
  estado: EstadoDaVersao;
  texto: string;
  textoPeloEmail?: string;
  download: DownloadDoDevKit;
  variante?: 'chamada' | 'nota';
  seta?: boolean;
}) {
  const { sessao } = useSessao();
  const { peloEmail } = download;
  const nome = peloEmail ? textoPeloEmail : texto;
  const conteudo = <>{download.baixando ? (peloEmail ? 'Enviando…' : 'Baixando…') : nome}{seta && !download.baixando && <span aria-hidden="true"> →</span>}</>;
  const pronta = estado.tipo === 'pronta';

  if (variante === 'chamada') {
    return (
      <button className="botao botao-primario cta" type="button" disabled={!pronta || download.baixando} aria-busy={download.baixando}
        title={pronta ? undefined : motivoSemDownload(estado)} onClick={download.pedir}>
        {conteudo}
      </button>
    );
  }

  const grupo = `Download do dev.kit: ${nome}`;
  if (estado.tipo !== 'pronta') {
    return (
      <div className="baixar" role="group" aria-label={grupo}>
        <button className="botao botao-escuro cta" type="button" disabled>{conteudo}</button>
        <span className="baixar-nota">{motivoSemDownload(estado)}</span>
      </div>
    );
  }

  const { versao } = estado;
  return (
    <div className="baixar" role="group" aria-label={grupo}>
      <button className="botao botao-escuro cta" type="button" disabled={download.baixando} aria-busy={download.baixando} onClick={download.pedir}>
        {conteudo}
      </button>
      <span className="baixar-nota">
        versão {versao.versao} · {formatar.data(versao.publicadaEm)} · {formatar.megabytes(versao.tamanhoBytes)} · 14 dias grátis
        {peloEmail ? ' · o link vai para o e-mail da sua conta' : sessao ? '' : ' · com um cadastro curto'}
      </span>
    </div>
  );
}

/** O que recebe o foco dentro do diálogo. */
const FOCAVEIS = 'button:not(:disabled), input:not(:disabled), a[href]';

/**
 * A caixa do diálogo, com o teclado: Esc e o × fecham, o Tab circula dentro dela, o foco entra no primeiro campo (ou ação) a
 * cada `etapa` e volta, ao fechar, para o botão que a abriu.
 */
function CaixaDoDialogo({ etapa, titulo, quemPediu, fechar, children }: {
  etapa: Etapa;
  titulo: string;
  quemPediu: RefObject<Element | null>;
  fechar: () => void;
  children: ReactNode;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const aoFechar = useRef(fechar);
  useEffect(() => { aoFechar.current = fechar; });

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { aoFechar.current(); return; }
      if (e.key !== 'Tab' || !caixa.current) return;
      const focaveis = [...caixa.current.querySelectorAll<HTMLElement>(FOCAVEIS)];
      const [primeiro, ultimo] = [focaveis[0], focaveis[focaveis.length - 1]];
      const atual = document.activeElement;
      const fora = !caixa.current.contains(atual) || atual === caixa.current;
      if (e.shiftKey ? fora || atual === primeiro : fora || atual === ultimo) {
        e.preventDefault();
        (e.shiftKey ? ultimo : primeiro)?.focus();
      }
    };
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('keydown', tecla);
      if (quemPediu.current instanceof HTMLElement) quemPediu.current.focus();
    };
  }, [quemPediu]);
  useEffect(() => {
    (caixa.current?.querySelector<HTMLElement>('input, .dialogo-baixar-acoes button:not(:disabled)') ?? caixa.current)?.focus();
  }, [etapa]);

  return (
    <div className="dialogo-baixar-fundo" onMouseDown={(e) => e.target === e.currentTarget && fechar()}>
      <div ref={caixa} tabIndex={-1} className={`dialogo-baixar dialogo-baixar-${etapa}`} role="dialog" aria-modal="true" aria-labelledby={titulo}>
        <button type="button" className="dialogo-baixar-fechar" aria-label="Fechar" onClick={fechar}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        {children}
      </div>
    </div>
  );
}

/** O visto verde do que deu certo, ou o "!" do e-mail que ainda não saiu. */
function SeloDoEnvio({ saiu = true }: { saiu?: boolean }) {
  return (
    <span className={`dialogo-baixar-visto${saiu ? '' : ' dialogo-baixar-pendente'}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={saiu ? 'M5.5 13.5 9 17.5 18.5 5.5' : 'M12 5v9M12 18.5v.1'} />
      </svg>
    </span>
  );
}

const ORIENTACAO = 'Abra o e-mail no computador em que vai usar o dev.kit: o link baixa o app de teste e vale por 24 h. Não chegou? Confira o spam.';

/**
 * A confirmação da conta de teste logada (assinaturas-e-leads, item 6): a API diz se o e-mail saiu, e o título e a mensagem
 * são os do que aconteceu. O Reenviar é o do cadastro, com a mesma espera.
 */
function DialogoDoEnvio({ envio, quemPediu, enviando, fechar, reenviar }: {
  envio: EnvioDoLink;
  quemPediu: RefObject<Element | null>;
  enviando: boolean;
  fechar: () => void;
  reenviar: () => void;
}) {
  const titulo = `${useId()}-titulo`;
  const { espera, esperar } = useEsperaDoReenvio(ESPERA_DO_REENVIO_SEGUNDOS);
  // Cada resposta do Reenviar recomeça a espera.
  useEffect(() => esperar(), [envio, esperar]);
  return (
    <CaixaDoDialogo etapa="confirmacao" titulo={titulo} quemPediu={quemPediu} fechar={fechar}>
      <SeloDoEnvio saiu={envio.enviado} />
      <h2 id={titulo}>{envio.enviado ? 'Enviamos o link' : 'O e-mail ainda não saiu'}</h2>
      <p className="dialogo-baixar-para" role="status">{envio.mensagem}</p>
      {envio.enviado && <p className="dialogo-baixar-orientacao">{ORIENTACAO}</p>}
      <div className="dialogo-baixar-acoes">
        <button type="button" className="botao dialogo-baixar-secundario" disabled={espera > 0 || enviando} onClick={reenviar}>
          {enviando ? 'Reenviando…' : textoDoReenvio(espera, 'Reenviar o link')}
        </button>
        <button type="button" className="botao dialogo-baixar-secundario" onClick={fechar}>Fechar</button>
      </div>
    </CaixaDoDialogo>
  );
}

/**
 * O diálogo "Baixar o dev.kit" (propostas nd-baixar-cadastro v2 e nd-baixar-confirmacao v2): as abas Criar cadastro
 * (nome, e-mail e o aceite LGPD; `POST /api/conta/cadastro`) e Já tenho conta · Entrar (o login de sempre), e a confirmação
 * com o e-mail inteiro, o Reenviar com espera e o Trocar o e-mail. A resposta do cadastro é a mesma quando o envio falha (ela
 * não revela a conta), então a confirmação diz para onde o link vai, e não que ele já foi.
 */
function DialogoDoDownload({ etapaInicial, quemPediu, aviso, fechar, aoEntrar }: {
  etapaInicial: Etapa;
  quemPediu: RefObject<Element | null>;
  aviso: string;
  fechar: () => void;
  aoEntrar: (quem: LoginResponse) => void;
}) {
  const { entrar } = useSessao();
  const navegar = useNavigate();
  const id = useId();
  const [etapa, setEtapa] = useState<Etapa>(etapaInicial);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [aceite, setAceite] = useState(false);
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [enviado, setEnviado] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const { espera, esperar } = useEsperaDoReenvio();

  function trocar(proxima: Etapa) {
    setErro('');
    setEtapa(proxima);
  }

  async function cadastrar(evento?: FormEvent) {
    evento?.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      await api.cadastrar(nome.trim(), email.trim(), aceite);
      setEnviado(email.trim().toLowerCase());
      esperar();
      setEtapa('confirmacao');
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? mensagemDaFalha(falha) : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  async function entrarEBaixar(evento: FormEvent) {
    evento.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      const resposta = await api.login(login.trim(), senha);
      entrar(resposta);
      if (resposta.deveTrocarSenha) navegar('/trocar-senha');
      else aoEntrar(resposta);
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  const titulo = `${id}-titulo`;
  return (
    <CaixaDoDialogo etapa={etapa} titulo={titulo} quemPediu={quemPediu} fechar={fechar}>
      {etapa === 'confirmacao' ? (
        <>
          <SeloDoEnvio />
          <h2 id={titulo}>Confira o seu e-mail</h2>
          <p className="dialogo-baixar-para" role="status">
            O link de download vai para <strong className="dialogo-baixar-email">{enviado}</strong>
          </p>
          <p className="dialogo-baixar-orientacao">{ORIENTACAO}</p>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="dialogo-baixar-acoes">
            <button type="button" className="botao dialogo-baixar-secundario" disabled={espera > 0 || enviando} onClick={() => void cadastrar()}>
              {enviando ? 'Reenviando…' : textoDoReenvio(espera, 'Reenviar o link')}
            </button>
            <button type="button" className="botao dialogo-baixar-secundario" onClick={() => trocar('cadastro')}>Trocar o e-mail</button>
          </div>
        </>
      ) : (
        <>
          <h2 id={titulo}>Baixar o dev.kit</h2>
          <p className="dialogo-baixar-texto">O app de teste é protegido: faça um cadastro curto e enviamos o link de download para o seu e-mail.</p>
          <div className="dialogo-baixar-abas" role="tablist" aria-label="Como baixar">
            <button type="button" role="tab" aria-selected={etapa === 'cadastro'} onClick={() => trocar('cadastro')}>Criar cadastro</button>
            <button type="button" role="tab" aria-selected={etapa === 'entrar'} onClick={() => trocar('entrar')}>Já tenho conta · Entrar</button>
          </div>

          {etapa === 'cadastro' ? (
            <form className="dialogo-baixar-formulario" role="tabpanel" aria-label="Criar cadastro" onSubmit={cadastrar}>
              <label>
                Nome
                <input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" maxLength={200} required />
              </label>
              <label>
                E-mail
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
              </label>
              <label className="dialogo-baixar-aceite">
                <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} required />
                <span>Concordo em receber o link e os avisos do teste. Os dados seguem a política de privacidade (LGPD).</span>
              </label>
              {erro && <p className="erro" role="alert">{erro}</p>}
              <button className="botao botao-primario botao-grande" type="submit" disabled={enviando}>
                {enviando ? 'Enviando…' : 'Enviar o link de download'}
              </button>
              <p className="dialogo-baixar-nota">14 dias grátis · Windows · o link vale por 24 h</p>
            </form>
          ) : (
            <form className="dialogo-baixar-formulario" role="tabpanel" aria-label="Já tenho conta · Entrar" onSubmit={entrarEBaixar}>
              {aviso && <p className="aviso" role="status">{aviso}</p>}
              <label>
                E-mail ou login
                <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" required />
              </label>
              <label>
                Senha
                <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required />
              </label>
              <Link className="link-do-formulario" to="/definir-senha">Esqueci a senha</Link>
              {erro && <p className="erro" role="alert">{erro}</p>}
              <button className="botao botao-primario botao-grande" type="submit" disabled={enviando}>
                {enviando ? 'Entrando…' : 'Entrar e baixar'}
              </button>
            </form>
          )}
        </>
      )}
    </CaixaDoDialogo>
  );
}
