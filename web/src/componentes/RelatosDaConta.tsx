import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { CategoriaDeRelato, MeuRelato } from '../api/tipos';
import { lerCaptura, type Captura } from '../captura';
import { formatar } from '../formatar';
import { CATEGORIAS_DE_RELATO, SeloDaCategoria, SeloDoEstado } from './ListaDeRelatos';
import './RelatosDaConta.css';

/** O teto da mensagem (RelatosV1.TamanhoMaximoDoTexto). */
export const TAMANHO_MAXIMO_DO_RELATO = 4000;

/** O relato em edição. A chave nasce no envio e vale enquanto nada muda: reenviar depois de uma falha não duplica o relato. */
export interface RascunhoDeRelato {
  categoria: CategoriaDeRelato;
  texto: string;
  captura: Captura | null;
  chave: string | null;
}

export const RELATO_EM_BRANCO: RascunhoDeRelato = { categoria: 'sugestao', texto: '', captura: null, chave: null };

/** O dia e a hora locais, como na proposta: "28/12/2026 10:12". */
const quando = (iso: string) => `${formatar.dataLocal(iso)} ${formatar.hora(iso)}`;

/** O motivo da falha para quem relata: o fetch sem resposta traz um texto técnico, e o 429 dos relatos é por hora. */
function motivoDaFalha(falha: unknown): string {
  if (!(falha instanceof ErroDaApi)) return 'O dev.kit não respondeu: confira a sua conexão.';
  if (falha.status === 429) return 'Você chegou ao limite de relatos por hora: tente de novo mais tarde.';
  return mensagemDaFalha(falha);
}

/**
 * A aba Relatos da Minha conta (projeto termos, item 2; proposta conta-relatos v003): enviar um defeito, uma sugestão ou uma
 * dúvida e acompanhar o estado e a resposta dos próprios relatos, pelas rotas da US #602. A gestão de todos fica em /relatos.
 * O rascunho é da página: trocar de aba não perde o texto.
 */
export function RelatosDaConta({ token, comEmpresa, sair, rascunho, aoMudarRascunho }: {
  token: string;
  /** Quem é de uma empresa: o gestor dela também vê o relato, e o formulário avisa. */
  comEmpresa: boolean;
  sair: (motivo?: 'expirou') => void;
  rascunho: RascunhoDeRelato;
  aoMudarRascunho: (mudar: (atual: RascunhoDeRelato) => RascunhoDeRelato) => void;
}) {
  const [relatos, setRelatos] = useState<MeuRelato[] | null>(null);
  const [erroDaLista, setErroDaLista] = useState('');
  // Só a leitura mais nova vale: a que começou antes do envio não apaga da lista o relato recém-enviado.
  const leitura = useRef(0);

  const carregar = useCallback(async () => {
    const vez = ++leitura.current;
    try {
      const lidos = await api.meusRelatos(token);
      if (vez !== leitura.current) return;
      setRelatos(lidos);
      setErroDaLista('');
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
      else if (vez === leitura.current) setErroDaLista(motivoDaFalha(falha));
    }
  }, [token, sair]);

  // Relida quando a página volta a ficar visível, como a conta: a resposta do admin aparece sem recarregar.
  useEffect(() => {
    void carregar();
    const voltou = () => { if (document.visibilityState === 'visible') void carregar(); };
    document.addEventListener('visibilitychange', voltou);
    return () => document.removeEventListener('visibilitychange', voltou);
  }, [carregar]);

  function aoEnviar(novo: MeuRelato) {
    setRelatos((atuais) => atuais && [novo, ...atuais.filter((r) => r.id !== novo.id)]);
    void carregar();
  }

  return (
    <div className="relatos-da-conta">
      <section className="cartao" aria-labelledby="titulo-relatar">
        <h2 id="titulo-relatar">Fale com o dev.kit</h2>
        <p className="nota-da-secao">Um defeito, uma sugestão ou uma dúvida. A resposta aparece aqui ao lado.</p>
        <FormularioDeRelato token={token} comEmpresa={comEmpresa} sair={sair} rascunho={rascunho} aoMudarRascunho={aoMudarRascunho} aoEnviar={aoEnviar} />
      </section>
      <section className="cartao" aria-labelledby="titulo-meus-relatos">
        <h2 id="titulo-meus-relatos">Meus relatos</h2>
        {relatos ? (
          relatos.length === 0
            ? <p className="vazio">Você ainda não enviou nenhum relato. O que você enviar aparece aqui, com o estado e a resposta.</p>
            : relatos.map((r) => <CartaoDoRelato key={r.id} relato={r} />)
        ) : erroDaLista ? (
          <div className="falha-dos-relatos">
            <p className="erro" role="alert">Não foi possível carregar os seus relatos. {erroDaLista}</p>
            <button className="botao botao-fantasma botao-pequeno" type="button" onClick={() => { setErroDaLista(''); void carregar(); }}>Tentar de novo</button>
          </div>
        ) : (
          <p className="carregando" role="status">Carregando os seus relatos…</p>
        )}
      </section>
    </div>
  );
}

function FormularioDeRelato({ token, comEmpresa, sair, rascunho, aoMudarRascunho, aoEnviar }: {
  token: string;
  comEmpresa: boolean;
  sair: (motivo?: 'expirou') => void;
  rascunho: RascunhoDeRelato;
  aoMudarRascunho: (mudar: (atual: RascunhoDeRelato) => RascunhoDeRelato) => void;
  aoEnviar: (novo: MeuRelato) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [semTexto, setSemTexto] = useState(false);
  const [erro, setErro] = useState('');
  const [erroDaCaptura, setErroDaCaptura] = useState('');
  const mensagem = useRef<HTMLTextAreaElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const anexar = useRef<HTMLButtonElement>(null);

  function mudar(mudanca: Partial<Omit<RascunhoDeRelato, 'chave'>>) {
    setEnviado(false);
    aoMudarRascunho((atual) => ({ ...atual, ...mudanca, chave: null }));
  }

  async function escolher(evento: ChangeEvent<HTMLInputElement>) {
    const escolhido = evento.target.files?.[0];
    evento.target.value = ''; // escolher o mesmo arquivo de novo também dispara o onChange
    if (!escolhido) return;
    setErroDaCaptura('');
    try {
      mudar({ captura: await lerCaptura(escolhido) });
    } catch (falha) {
      setErroDaCaptura(mensagemDaFalha(falha));
    }
  }

  function removerCaptura() {
    setErroDaCaptura('');
    mudar({ captura: null });
    anexar.current?.focus();
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) return;
    setErro('');
    setEnviado(false);
    const texto = rascunho.texto.trim();
    if (!texto) {
      setSemTexto(true);
      mensagem.current?.focus();
      return;
    }
    const pedido = { ...rascunho, chave: rascunho.chave ?? crypto.randomUUID() };
    aoMudarRascunho(() => pedido);
    setEnviando(true);
    try {
      const { id, estado, recebidoEm } = await api.relatar(token, {
        categoria: pedido.categoria, texto, captura: pedido.captura?.base64 ?? null, chaveDoCliente: pedido.chave,
      });
      // O que foi escrito durante o envio não se perde: só o rascunho enviado é limpo.
      aoMudarRascunho((atual) => (atual === pedido ? RELATO_EM_BRANCO : atual));
      setErroDaCaptura('');
      setEnviado(true);
      aoEnviar({ id, estado, categoria: pedido.categoria, texto, criadoEm: recebidoEm, atualizadoEm: recebidoEm, resposta: '', respondidoEm: null, chaveDoCliente: pedido.chave });
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
      else setErro(motivoDaFalha(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form aria-labelledby="titulo-relatar" noValidate onSubmit={(e) => void enviar(e)}>
      <label>
        Assunto
        <select value={rascunho.categoria} onChange={(e) => mudar({ categoria: e.target.value as CategoriaDeRelato })}>
          {CATEGORIAS_DE_RELATO.map((c) => <option key={c.valor} value={c.valor}>{c.rotulo}</option>)}
        </select>
      </label>
      <label>
        Mensagem
        <textarea ref={mensagem} value={rascunho.texto} maxLength={TAMANHO_MAXIMO_DO_RELATO} placeholder="Conte o que aconteceu ou o que faria diferença para você."
          aria-required="true" aria-invalid={semTexto} aria-describedby={semTexto ? 'relato-sem-texto' : undefined}
          onChange={(e) => { setSemTexto(false); mudar({ texto: e.target.value }); }} />
      </label>
      {semTexto && <p id="relato-sem-texto" className="erro" role="alert">Escreva a mensagem antes de enviar.</p>}
      <div className="captura-opcional">
        <input ref={arquivo} type="file" hidden aria-label="Captura de tela" accept="image/png,image/jpeg" onChange={(e) => void escolher(e)} />
        <button ref={anexar} className="botao botao-fantasma botao-pequeno" type="button" aria-describedby="nota-da-captura" onClick={() => arquivo.current?.click()}>
          {rascunho.captura ? 'Trocar captura' : 'Anexar captura'}
        </button>
        <span id="nota-da-captura">{rascunho.captura ? rascunho.captura.nome : 'Opcional · PNG ou JPEG até 2 MB'}</span>
        {rascunho.captura && <button className="link" type="button" aria-label={`Remover ${rascunho.captura.nome}`} onClick={removerCaptura}>Remover</button>}
      </div>
      {erroDaCaptura && <p className="erro" role="alert">{erroDaCaptura}</p>}
      {erro && <p className="erro" role="alert">O relato não foi enviado. {erro} O que você escreveu continua aqui.</p>}
      <button className="botao botao-primario" type="submit" aria-disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar relato'}</button>
      {enviado && <p className="aviso sucesso" role="status">Relato enviado. Ele já está em Meus relatos.</p>}
      {comEmpresa && <p className="nota-do-formulario">O gestor da sua empresa também vê o que você envia.</p>}
    </form>
  );
}

function CartaoDoRelato({ relato }: { relato: MeuRelato }) {
  return (
    <article className="meu-relato" aria-label={`Relato ${relato.id}`}>
      <header>
        <SeloDaCategoria categoria={relato.categoria} />
        <SeloDoEstado estado={relato.estado} />
        <time dateTime={relato.criadoEm}>{quando(relato.criadoEm)}</time>
      </header>
      <p className="texto-do-relato">{relato.texto}</p>
      {relato.resposta && (
        <div className="resposta-do-relato">
          <small>Resposta do dev.kit{relato.respondidoEm ? ` · ${quando(relato.respondidoEm)}` : ''}</small>
          <p className="texto-do-relato">{relato.resposta}</p>
        </div>
      )}
    </article>
  );
}
