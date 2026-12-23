import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { VersaoDoDevKit } from '../api/tipos';
import { salvarArquivo } from '../arquivos';
import { formatar } from '../formatar';
import { useSessao } from '../sessao';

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

/** A aba do "Baixar o dev.kit" (proposta nd-baixar-cadastro v2) ou a confirmação (nd-baixar-confirmacao v2). */
type Etapa = 'cadastro' | 'entrar' | 'confirmacao';

/** O que os botões de download da página usam: pedir o download (logado baixa; sem login abre o diálogo) e o estado. */
export interface DownloadDoDevKit {
  pedir: () => void;
  baixando: boolean;
  /** O diálogo (e o aviso de falha do download): a página o põe UMA vez. */
  dialogo: ReactNode;
}

/**
 * O download do dev.kit com LOGIN (new-direction, item 8; reverte o download anônimo da US #425). Logado, o botão baixa
 * direto, com o token da sessão; sem login, abre o "Baixar o dev.kit" (proposta nd-baixar-cadastro v2), com o cadastro
 * curto (padrão) e o Entrar; depois do cadastro, a confirmação "Enviamos o link" (nd-baixar-confirmacao v2). O 401 do zip
 * (a sessão venceu) encerra a sessão e abre o Entrar.
 * @param abrirAoCarregar O link do e-mail (`/?baixar=1`): sem login, abre o diálogo no Entrar.
 */
export function useDownloadDoDevKit({ abrirAoCarregar = false }: { abrirAoCarregar?: boolean } = {}): DownloadDoDevKit {
  const { sessao, sair } = useSessao();
  const [etapa, setEtapa] = useState<Etapa | null>(() => (abrirAoCarregar && !sessao ? 'entrar' : null));
  const [baixando, setBaixando] = useState(false);
  const [falha, setFalha] = useState('');
  const [avisoDoEntrar, setAvisoDoEntrar] = useState('');

  const baixarCom = useCallback(async (token: string) => {
    setFalha('');
    setBaixando(true);
    try {
      salvarArquivo(await api.baixarDevKit(token));
    } catch (erro) {
      if (erro instanceof ErroDaApi && erro.status === 401) {
        sair('expirou');
        setAvisoDoEntrar('A sua sessão venceu: entre de novo para baixar.');
        setEtapa('entrar');
      } else {
        setFalha(`Não foi possível baixar o dev.kit: ${mensagemDaFalha(erro)}`);
      }
    } finally {
      setBaixando(false);
    }
  }, [sair]);

  const pedir = useCallback(() => {
    if (baixando) return;
    if (sessao) void baixarCom(sessao.token);
    else {
      setAvisoDoEntrar('');
      setEtapa('cadastro');
    }
  }, [baixando, sessao, baixarCom]);

  const dialogo = (
    <>
      {etapa && (
        <DialogoDoDownload
          etapaInicial={etapa}
          aviso={avisoDoEntrar}
          fechar={() => setEtapa(null)}
          aoEntrar={(token) => {
            setEtapa(null);
            void baixarCom(token);
          }}
        />
      )}
      {falha && <p className="baixar-falha" role="alert">{falha}</p>}
    </>
  );
  return { pedir, baixando, dialogo };
}

/**
 * O botão de download do dev.kit, que é também o TESTE GRÁTIS. Desde o new-direction (item 8) o zip exige o login: o
 * botão chama o {@link useDownloadDoDevKit} da página — logado baixa direto; sem login abre o cadastro curto.
 *
 * Duas variantes (landing-2, item 1):
 * - `chamada`: o botão primário "Testar grátis" do topo, do hero e da chamada final (com a seta decorativa, quando
 *   pedida). Sem versão, desabilitado com o motivo no título; quem mostra o motivo por extenso é a nota da página.
 * - `nota` (padrão): o grupo dos planos, com a versão, a data, o tamanho e o que o teste pede.
 */
export function BaixarDevKit({ estado, texto, download, variante = 'nota', seta = false }: {
  estado: EstadoDaVersao;
  texto: string;
  download: DownloadDoDevKit;
  variante?: 'chamada' | 'nota';
  seta?: boolean;
}) {
  const { sessao } = useSessao();
  const conteudo = <>{download.baixando ? 'Baixando…' : texto}{seta && !download.baixando && <span aria-hidden="true"> →</span>}</>;
  const pronta = estado.tipo === 'pronta';

  if (variante === 'chamada') {
    return (
      <button className="botao botao-primario cta" type="button" disabled={!pronta || download.baixando} aria-busy={download.baixando}
        title={pronta ? undefined : motivoSemDownload(estado)} onClick={download.pedir}>
        {conteudo}
      </button>
    );
  }

  const grupo = `Download do dev.kit: ${texto}`;
  if (estado.tipo !== 'pronta') {
    return (
      <div className="baixar" role="group" aria-label={grupo}>
        <button className="botao botao-escuro cta" type="button" disabled>{conteudo}</button>
        <span className="baixar-nota">{motivoSemDownload(estado)}</span>
      </div>
    );
  }

  const { versao } = estado;
  // A versão COMPLETA (9.1) do projeto versoes-e-novidades; uma API anterior a ele só manda o inteiro.
  const numero = versao.versaoCompleta || versao.versao;
  return (
    <div className="baixar" role="group" aria-label={grupo}>
      <button className="botao botao-escuro cta" type="button" disabled={download.baixando} aria-busy={download.baixando} onClick={download.pedir}>
        {conteudo}
      </button>
      <span className="baixar-nota">
        versão {numero} · {formatar.data(versao.publicadaEm)} · {formatar.megabytes(versao.tamanhoBytes)} · 14 dias grátis
        {sessao ? '' : ' · com um cadastro curto'}
      </span>
    </div>
  );
}

/** O tempo do Reenviar como na proposta: "0:42". */
const relogio = (segundos: number) => `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`;

/**
 * O diálogo "Baixar o dev.kit" (propostas nd-baixar-cadastro v2 e nd-baixar-confirmacao v2): as abas Criar cadastro
 * (nome, e-mail e o aceite LGPD; `POST /api/conta/cadastro`) e Já tenho conta · Entrar (o login de sempre), e a confirmação
 * com o e-mail inteiro, o Reenviar com espera e o Trocar o e-mail. Esc e o × fecham; o foco começa no primeiro campo.
 */
function DialogoDoDownload({ etapaInicial, aviso, fechar, aoEntrar }: {
  etapaInicial: Etapa;
  aviso: string;
  fechar: () => void;
  aoEntrar: (token: string) => void;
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
  const [espera, setEspera] = useState(0);
  const caixa = useRef<HTMLDivElement>(null);

  // Esc fecha; o foco entra no diálogo (o primeiro campo, ou o botão da confirmação) a cada etapa.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fechar();
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [fechar]);
  useEffect(() => {
    caixa.current?.querySelector<HTMLElement>('input, .dialogo-baixar-acoes button:not(:disabled)')?.focus();
  }, [etapa]);
  useEffect(() => {
    if (espera <= 0) return;
    const passo = window.setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => window.clearTimeout(passo);
  }, [espera]);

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
      setEspera(ESPERA_DO_REENVIO_SEGUNDOS);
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
      else aoEntrar(resposta.token);
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  const titulo = `${id}-titulo`;
  return (
    <div className="dialogo-baixar-fundo" onMouseDown={(e) => e.target === e.currentTarget && fechar()}>
      <div ref={caixa} className={`dialogo-baixar dialogo-baixar-${etapa}`} role="dialog" aria-modal="true" aria-labelledby={titulo}>
        <button type="button" className="dialogo-baixar-fechar" aria-label="Fechar" onClick={fechar}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>

        {etapa === 'confirmacao' ? (
          <>
            <span className="dialogo-baixar-visto" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5.5 13.5 9 17.5 18.5 5.5" /></svg>
            </span>
            <h2 id={titulo}>Enviamos o link</h2>
            <p className="dialogo-baixar-para" role="status">
              Enviamos o link de download para <strong className="dialogo-baixar-email">{enviado}</strong>
            </p>
            <p className="dialogo-baixar-orientacao">
              Abra o e-mail no computador em que vai usar o dev.kit: o link baixa o app de teste e vale por 24 h. Não chegou? Confira o spam.
            </p>
            {erro && <p className="erro" role="alert">{erro}</p>}
            <div className="dialogo-baixar-acoes">
              <button type="button" className="botao dialogo-baixar-secundario" disabled={espera > 0 || enviando} onClick={() => void cadastrar()}>
                {espera > 0 ? `Reenviar em ${relogio(espera)}` : enviando ? 'Reenviando…' : 'Reenviar o link'}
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
      </div>
    </div>
  );
}
