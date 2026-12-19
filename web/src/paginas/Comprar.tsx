import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type {
  CheckoutCriado, ConfiguracaoDoCheckout, FormaDePagamento, PeriodicidadeDoPlano, PlanoDoUsuario, PrecoDoPlano, SituacaoDaCompra,
} from '../api/tipos';
import { BotaoCopiar } from '../componentes/BotaoCopiar';
import { TelaDeAcesso } from '../componentes/TelaDeAcesso';
import { Topo } from '../componentes/Topo';
import {
  DESCRICAO_DA_FORMA, diaDoVencimento, documentoValido, FORMAS_DE_PAGAMENTO, INTERVALO_DO_POLLING_MS, limparDocumento, mascararDocumento,
  mascararTelefone, NOME_DA_FORMA, NOME_DA_SITUACAO, quandoExpira, SITUACOES_ENCERRADAS, telefoneValido,
} from '../pagamentos';
import { NOME_DO_PLANO, precoCompleto, precoDe, usePrecosDosPlanos } from '../planos';
import './Pagamentos.css';

/**
 * As opções da compra individual, na ordem do seletor (projeto sync): o plano (Básico ou Pro) e a periodicidade. O valor
 * cobrado é o que o admin gravou — o site só o mostra, lido de /api/planos/precos, e não o envia.
 */
export const PLANOS_INDIVIDUAIS: { valor: string; plano: PlanoDoUsuario; periodicidade: PeriodicidadeDoPlano }[] = [
  { valor: 'basico-mensal', plano: 'basico', periodicidade: 'mensal' },
  { valor: 'basico-anual', plano: 'basico', periodicidade: 'anual' },
  { valor: 'pro-mensal', plano: 'pro', periodicidade: 'mensal' },
  { valor: 'pro-anual', plano: 'pro', periodicidade: 'anual' },
];

/** O link antigo (?plano=individual-mensal|individual-anual) é o Básico na periodicidade dele, como a API o aceita. */
function opcaoDaUrl(valor: string | null) {
  const atual = valor?.startsWith('individual-') ? `basico-${valor.slice('individual-'.length)}` : valor;
  return PLANOS_INDIVIDUAIS.find((p) => p.valor === atual) ?? PLANOS_INDIVIDUAIS[0];
}

/** "Pro mensal · R$ 79,00/mês"; sem o preço gravado (ou sem resposta da API), só o nome — a tela não inventa valor. */
export function rotuloDaOpcao(opcao: (typeof PLANOS_INDIVIDUAIS)[number], precos: PrecoDoPlano[] | null) {
  const valor = precoDe(precos, opcao.plano, opcao.periodicidade);
  const nome = `${NOME_DO_PLANO[opcao.plano]} ${opcao.periodicidade}`;
  return valor === null ? nome : `${nome} · ${precoCompleto(valor)}/${opcao.periodicidade === 'mensal' ? 'mês' : 'ano'}`;
}

/**
 * Sem resposta da configuração do checkout, a tela é a mesma do simulado (as três formas, o documento opcional): a API confere
 * tudo de novo e, com o Asaas configurado, recusa o que faltar com a mensagem dela.
 */
const CONFIGURACAO_PADRAO: ConfiguracaoDoCheckout = { simulado: true, formas: [...FORMAS_DE_PAGAMENTO], exigeDocumento: false };

/** A cobrança em andamento: a resposta do checkout e a situação que o polling traz. */
interface Cobranca {
  checkout: CheckoutCriado;
  codigo: string;
  forma: FormaDePagamento;
  situacao: SituacaoDaCompra;
  /** O cartão: se o navegador abriu a página do Asaas sozinho (senão o botão faz isso). */
  abriuSozinho: boolean;
}

/**
 * A compra individual (US #425, /comprar), na tela dividida da marca (versão 5), com os planos Básico e Pro e os preços
 * gravados pelo admin (projeto sync).
 *
 * (pagamento-asaas, item 2) Com o gateway Asaas configurado, pede os dados da cobrança — nome, e-mail, CPF/CNPJ (máscara e
 * dígitos verificadores) e telefone opcional — e a forma: o Pix mostra o QR Code e o copia-e-cola com a expiração; o boleto,
 * a linha digitável e o PDF; o cartão abre a página hospedada do Asaas (os dados do cartão não passam pelo dev.kit). A
 * tela acompanha a situação da compra (GET /api/pagamentos/compras/{codigo}) e vai à compra concluída quando paga; vencida,
 * estornada ou cancelada, explica e oferece gerar uma cobrança nova. Sem gateway configurado, o checkout SIMULADO de antes
 * continua: vai direto à compra concluída.
 */
export function Comprar() {
  const [parametros] = useSearchParams();
  const navegar = useNavigate();
  const precos = usePrecosDosPlanos();
  const [configuracao, setConfiguracao] = useState<ConfiguracaoDoCheckout | null>(null);
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [documento, setDocumento] = useState('');
  const [telefone, setTelefone] = useState('');
  const [forma, setForma] = useState<FormaDePagamento>('pix');
  const [plano, setPlano] = useState<string>(() => opcaoDaUrl(parametros.get('plano')).valor);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [cobranca, setCobranca] = useState<Cobranca | null>(null);
  const escolhida = opcaoDaUrl(plano);
  const semPreco = precos !== null && precoDe(precos, escolhida.plano, escolhida.periodicidade) === null;
  const config = configuracao ?? CONFIGURACAO_PADRAO;
  const formas = config.formas.length > 0 ? config.formas : [...FORMAS_DE_PAGAMENTO];

  useEffect(() => {
    const controle = new AbortController();
    api.configuracaoDoCheckout(controle.signal)
      .then((c) => {
        setConfiguracao(c);
        if (c.formas.length > 0) setForma((atual) => (c.formas.includes(atual) ? atual : c.formas[0]));
      })
      .catch(() => { /* Sem a configuração, vale a tela do simulado (CONFIGURACAO_PADRAO). */ });
    return () => controle.abort();
  }, []);

  /** A conferência antes de enviar: a API repete tudo, isto só evita a ida e volta. */
  function conferir(): string | null {
    if (config.exigeDocumento && !limparDocumento(documento)) return 'Informe o CPF ou o CNPJ de quem paga.';
    if (limparDocumento(documento) && !documentoValido(documento)) return 'O CPF ou o CNPJ não confere: revise os dígitos.';
    if (!telefoneValido(telefone)) return 'O telefone tem o DDD e 8 ou 9 dígitos, ou fica em branco.';
    return null;
  }

  async function comprar(evento?: FormEvent) {
    evento?.preventDefault();
    setErro('');
    const problema = conferir();
    if (problema) { setErro(problema); return; }
    setEnviando(true);
    try {
      const checkout = await api.checkout(email.trim(), nome.trim(), escolhida.plano, escolhida.periodicidade, {
        documento: documento.trim(),
        telefone: telefone.trim(),
        // No simulado a forma é ignorada pela API: o corpo fica o de antes.
        ...(configuracao && !configuracao.simulado ? { forma } : {}),
      });
      if (checkout.simulado) { navegar(checkout.url); return; }
      if (!checkout.compra) { window.location.assign(checkout.url); return; }
      const formaCobrada = checkout.forma ?? forma;
      let abriuSozinho = false;
      if (formaCobrada === 'cartao') {
        // O cartão é pago na página do Asaas, numa aba nova: esta acompanha a situação. Bloqueada a aba, o botão a abre.
        const aba = window.open(checkout.url, '_blank');
        if (aba) { aba.opener = null; abriuSozinho = true; }
      }
      setCobranca({ checkout, codigo: checkout.compra, forma: formaCobrada, situacao: 'pendente', abriuSozinho });
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? mensagemDaFalha(falha) : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  // O polling da situação: a cada intervalo, até paga (vai à compra concluída) ou encerrada (vencida, estornada, cancelada).
  const codigo = cobranca?.codigo;
  const situacao = cobranca?.situacao;
  const [falhaDoPolling, setFalhaDoPolling] = useState('');
  const ultimaFalha = useRef('');
  useEffect(() => {
    if (!codigo || situacao !== 'pendente') return;
    const controle = new AbortController();
    let relogio: number | undefined;
    const consultar = async () => {
      try {
        const compra = await api.compra(codigo, controle.signal);
        ultimaFalha.current = '';
        setFalhaDoPolling('');
        if (compra.situacao === 'paga') {
          navegar(`/compra-concluida?pago=1&plano=${compra.plano}&periodicidade=${compra.periodicidade}`);
          return;
        }
        if (compra.situacao !== 'pendente') {
          setCobranca((atual) => (atual && atual.codigo === codigo ? { ...atual, situacao: compra.situacao } : atual));
          return;
        }
      } catch (falha) {
        if (controle.signal.aborted) return;
        if (falha instanceof ErroDaApi && falha.status === 404) {
          setFalhaDoPolling('A compra não foi encontrada. Gere uma cobrança nova.');
          setCobranca((atual) => (atual && atual.codigo === codigo ? { ...atual, situacao: 'cancelada' } : atual));
          return;
        }
        // Uma falha de rede passageira não encerra a compra: a tela avisa e continua consultando.
        const texto = 'Sem resposta da API agora; continuamos conferindo o pagamento.';
        if (ultimaFalha.current !== texto) { ultimaFalha.current = texto; setFalhaDoPolling(texto); }
      }
      relogio = window.setTimeout(() => void consultar(), INTERVALO_DO_POLLING_MS);
    };
    relogio = window.setTimeout(() => void consultar(), INTERVALO_DO_POLLING_MS);
    return () => { controle.abort(); window.clearTimeout(relogio); };
  }, [codigo, situacao, navegar]);

  function voltar() {
    setCobranca(null);
    setFalhaDoPolling('');
    setErro('');
  }

  return (
    <TelaDeAcesso
      topo={<Topo secao="comprar" />}
      rotulo="Assinatura individual"
      titulo="Assine o dev.kit e leve o seu time de agentes."
      destaque="time de agentes"
      texto="Para uma pessoa: a licença se renova sozinha pelo login, e você cancela quando quiser."
      itens={['Básico: o dev.kit na sua máquina', 'Pro: Projetos e Design sincronizados e o Remote control', 'Pix, boleto ou cartão de crédito']}
    >
      {cobranca ? (
        <PainelDaCobranca cobranca={cobranca} falha={falhaDoPolling} gerando={enviando} erro={erro}
          gerarDeNovo={() => void comprar()} voltar={voltar} />
      ) : (
        <form className="cartao formulario formulario-de-acesso formulario-de-compra" onSubmit={comprar} aria-labelledby="titulo-comprar">
          <div className="formulario-cabecalho">
            <h1 id="titulo-comprar">Assinar o dev.kit</h1>
            <p>Escolha o plano, informe os dados da cobrança e a forma de pagamento.</p>
          </div>
          <label>
            Plano
            <select value={escolhida.valor} onChange={(e) => setPlano(e.target.value)} aria-describedby="preco-do-plano">
              {PLANOS_INDIVIDUAIS.map((p) => <option key={p.valor} value={p.valor}>{rotuloDaOpcao(p, precos)}</option>)}
            </select>
          </label>
          <p id="preco-do-plano" className="nota-do-formulario">
            {semPreco ? 'O valor do plano aparece no pagamento.' : 'O valor é o da tabela de preços do dev.kit; a renovação segue o preço vigente.'}
          </p>
          <label>
            Nome
            <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={100} placeholder="Seu nome completo" autoComplete="name"
              required={config.exigeDocumento} />
          </label>
          <label>
            E-mail
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@empresa.com.br" required autoComplete="email" />
          </label>
          <div className="campos-lado-a-lado">
            <label>
              {config.exigeDocumento ? 'CPF ou CNPJ' : 'CPF ou CNPJ (opcional)'}
              <input value={documento} onChange={(e) => setDocumento(mascararDocumento(e.target.value))} placeholder="000.000.000-00"
                inputMode="text" autoComplete="off" required={config.exigeDocumento} maxLength={18}
                aria-invalid={limparDocumento(documento).length >= 11 && !documentoValido(documento) ? true : undefined} />
            </label>
            <label>
              Telefone (opcional)
              <input type="tel" value={telefone} onChange={(e) => setTelefone(mascararTelefone(e.target.value))} placeholder="(11) 98765-4321"
                autoComplete="tel" maxLength={15} />
            </label>
          </div>
          <fieldset className="formas-de-pagamento">
            <legend>Forma de pagamento</legend>
            {formas.map((f) => (
              <label key={f} className={`forma-de-pagamento${forma === f ? ' escolhida' : ''}`}>
                <input type="radio" name="forma" value={f} checked={forma === f} onChange={() => setForma(f)} />
                <span className="forma-nome">{NOME_DA_FORMA[f]}</span>
                <small className="forma-descricao">{DESCRICAO_DA_FORMA[f]}</small>
              </label>
            ))}
          </fieldset>
          {config.simulado && configuracao && <p className="nota-do-formulario">Ambiente de demonstração: o pagamento é simulado e nada é cobrado.</p>}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao botao-primario botao-grande" type="submit" disabled={enviando}>{enviando ? 'Abrindo o pagamento…' : 'Ir para o pagamento'}</button>
          <p className="nota-do-formulario centralizada">Pagamento seguro pelo Asaas · cancele quando quiser</p>
        </form>
      )}
    </TelaDeAcesso>
  );
}

/** O que pagar e como: o Pix (QR e copia-e-cola), o boleto (linha e PDF) ou o cartão (a página do Asaas), com a situação ao vivo. */
function PainelDaCobranca({ cobranca, falha, gerando, erro, gerarDeNovo, voltar }: {
  cobranca: Cobranca;
  falha: string;
  gerando: boolean;
  erro: string;
  gerarDeNovo: () => void;
  voltar: () => void;
}) {
  const { checkout, forma, situacao } = cobranca;
  const encerrada = SITUACOES_ENCERRADAS.includes(situacao);
  const valor = typeof checkout.valor === 'number' ? precoCompleto(checkout.valor) : null;
  const plano = checkout.plano && checkout.periodicidade ? `${NOME_DO_PLANO[checkout.plano]} ${checkout.periodicidade}` : null;
  const expira = quandoExpira(checkout.pix?.expiraEm);
  const vencimento = diaDoVencimento(checkout.boleto?.vencimento);

  return (
    <section className="cartao formulario formulario-de-acesso painel-da-cobranca" aria-labelledby="titulo-cobranca">
      <div className="formulario-cabecalho">
        <h1 id="titulo-cobranca">{forma === 'pix' ? 'Pague com Pix' : forma === 'boleto' ? 'Pague o boleto' : 'Pague com cartão'}</h1>
        <p>{[plano, valor].filter(Boolean).join(' · ') || 'Assinatura do dev.kit'}</p>
      </div>

      {encerrada ? (
        <div className="aviso cobranca-encerrada" role="alert">
          <strong>{situacao === 'vencida' ? 'A cobrança venceu sem pagamento.' : situacao === 'estornada' ? 'O pagamento foi estornado.' : 'A cobrança foi cancelada.'}</strong>
          {' '}{falha || 'Gere uma cobrança nova para assinar: os dados ficam preenchidos.'}
        </div>
      ) : (
        <p className="situacao-da-cobranca" role="status">
          <span className="pulso" aria-hidden="true" />{NOME_DA_SITUACAO[situacao]} · a tela avança sozinha quando o pagamento for confirmado.
        </p>
      )}

      {!encerrada && forma === 'pix' && checkout.pix && (
        <div className="pix">
          <img className="pix-qr" src={`data:image/png;base64,${checkout.pix.qrCodeBase64}`} alt="QR Code do Pix" width={220} height={220} />
          <div className="campo-copiavel">
            <span className="rotulo-copiavel">Pix copia e cola</span>
            <span className="codigo-da-cobranca">
              <code>{checkout.pix.copiaECola}</code>
              <BotaoCopiar texto={checkout.pix.copiaECola} rotulo="Copiar o código Pix" />
            </span>
          </div>
          {expira && <p className="nota-do-formulario">O QR Code expira em {expira}.</p>}
        </div>
      )}

      {!encerrada && forma === 'boleto' && checkout.boleto && (
        <div className="boleto">
          <div className="campo-copiavel">
            <span className="rotulo-copiavel">Linha digitável</span>
            <span className="codigo-da-cobranca">
              <code>{checkout.boleto.linhaDigitavel}</code>
              <BotaoCopiar texto={checkout.boleto.linhaDigitavel} rotulo="Copiar a linha digitável" />
            </span>
          </div>
          {vencimento && <p className="nota-do-formulario">Vence em {vencimento}. A compensação leva até 3 dias úteis.</p>}
          <a className="botao botao-fantasma" href={checkout.boleto.url ?? checkout.url} target="_blank" rel="noopener noreferrer">Abrir o boleto (PDF)</a>
        </div>
      )}

      {!encerrada && forma === 'cartao' && (
        <div className="cartao-hospedado">
          <p>{cobranca.abriuSozinho
            ? 'Abrimos a página segura do Asaas numa aba nova. Conclua o pagamento lá; os dados do cartão não passam pelo dev.kit.'
            : 'O pagamento com cartão é na página segura do Asaas; os dados do cartão não passam pelo dev.kit.'}</p>
          <a className="botao botao-primario botao-grande" href={checkout.url} target="_blank" rel="noopener noreferrer">
            {cobranca.abriuSozinho ? 'Abrir de novo a página do cartão' : 'Pagar com cartão no Asaas'}
          </a>
        </div>
      )}

      {/* Sem o QR ou a linha (a conta sem chave Pix, por exemplo), a fatura do Asaas mostra o Pix e o boleto. */}
      {!encerrada && ((forma === 'pix' && !checkout.pix) || (forma === 'boleto' && !checkout.boleto)) && (
        <div className="fatura-hospedada">
          <p>O {NOME_DA_FORMA[forma]} está na fatura do Asaas.</p>
          <a className="botao botao-primario botao-grande" href={checkout.url} target="_blank" rel="noopener noreferrer">Abrir a fatura no Asaas</a>
        </div>
      )}

      {!encerrada && falha && <p className="nota-do-formulario aviso-do-polling">{falha}</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}

      <div className="acoes-da-cobranca">
        {encerrada && <button className="botao botao-primario" type="button" onClick={gerarDeNovo} disabled={gerando}>{gerando ? 'Gerando…' : 'Gerar nova cobrança'}</button>}
        <button className="botao botao-fantasma" type="button" onClick={voltar}>{encerrada ? 'Mudar a forma de pagamento' : 'Voltar e mudar a forma'}</button>
      </div>
    </section>
  );
}
