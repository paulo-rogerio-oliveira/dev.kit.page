import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type {
  CheckoutCriado, ConfiguracaoDoCheckout, DadosDeCobranca, FormaDeCompra, PeriodicidadeDoPlano, PlanoDoUsuario, PrecoDoPlano, SituacaoDaCompra,
} from '../api/tipos';
import { AguardandoPagamento, PixDaCobranca, useAcompanharCompra } from '../componentes/Cobranca';
import { LinkEmNovaAba } from '../componentes/LinkEmNovaAba';
import { TelaDeAcesso } from '../componentes/TelaDeAcesso';
import { Topo } from '../componentes/Topo';
import { ROTA_DOS_TERMOS } from '../navegacao';
import {
  acessoAte, cepValido, comoRenova, DESCRICAO_DA_FORMA, documentoValido, FORMAS_DE_PAGAMENTO, limparDocumento, mascararCep, mascararDocumento, mascararTelefone,
  NOME_DA_FORMA, SITUACOES_ENCERRADAS, TAMANHO_MAXIMO_DO_NUMERO, telefoneValido,
} from '../pagamentos';
import { NOME_DO_PLANO, precoCompleto, precoDe, useOfertaDosPlanos } from '../planos';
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

/**
 * O link antigo (?plano=individual-mensal|individual-anual) é o Básico na periodicidade dele, como a API o aceita. (bugs-v9,
 * item 3) Só entre as `opcoes` à venda: o plano desligado pelo admin, pedido pelo link, cai na primeira à venda.
 */
function opcaoDaUrl(valor: string | null, opcoes: readonly (typeof PLANOS_INDIVIDUAIS)[number][] = PLANOS_INDIVIDUAIS) {
  const atual = valor?.startsWith('individual-') ? `basico-${valor.slice('individual-'.length)}` : valor;
  return opcoes.find((p) => p.valor === atual) ?? opcoes[0] ?? PLANOS_INDIVIDUAIS[0];
}

/** (bugs-v9, item 3) O texto do painel da marca: como renova cada forma à venda, e só ela. */
export function textoDaVenda(formas: readonly FormaDeCompra[]): string {
  const cartao = formas.includes('cartao');
  const pix = formas.includes('pix');
  const renovacao = cartao && pix ? 'no cartão, a renovação é automática; no Pix, enviamos a cobrança por e-mail'
    : cartao ? 'no cartão, a renovação é automática' : 'no Pix, enviamos a cobrança por e-mail';
  return `Para uma pessoa: ${renovacao}. Cancele quando quiser.`;
}

/** (bugs-v9, item 3) O resumo do painel da marca: os planos e as formas que estão à venda, e só eles. */
function itensDaVenda(planos: readonly PlanoDoUsuario[], formas: readonly FormaDeCompra[]): string[] {
  const doPlano: Record<PlanoDoUsuario, string> = { basico: 'Básico: o dev.kit na sua máquina', pro: 'Pro: Projetos e Design sincronizados e o Remote control' };
  const nomes = FORMAS_DE_PAGAMENTO.filter((f) => formas.includes(f)).map((f) => NOME_DA_FORMA[f]);
  const pagamento = nomes.length > 1 ? `${nomes[0]} ou ${nomes.slice(1).join(' ou ').toLowerCase()}`
    : nomes[0] === 'Pix' ? 'Pagamento por Pix' : `Pagamento por ${(nomes[0] ?? '').toLowerCase()}`;
  return [...planos.map((p) => doPlano[p]), pagamento];
}

/** "Pro mensal · R$ 79,00/mês"; sem o preço gravado (ou sem resposta da API), só o nome — a tela não inventa valor. */
export function rotuloDaOpcao(opcao: (typeof PLANOS_INDIVIDUAIS)[number], precos: PrecoDoPlano[] | null) {
  const valor = precoDe(precos, opcao.plano, opcao.periodicidade);
  const nome = `${NOME_DO_PLANO[opcao.plano]} ${opcao.periodicidade}`;
  return valor === null ? nome : `${nome} · ${precoCompleto(valor)}/${opcao.periodicidade === 'mensal' ? 'mês' : 'ano'}`;
}

/**
 * Sem resposta da configuração do checkout, a tela é a mesma do simulado (as duas formas, o documento opcional): a API confere
 * tudo de novo e, com o Asaas configurado, recusa o que faltar com a mensagem dela.
 */
const CONFIGURACAO_PADRAO: ConfiguracaoDoCheckout = { simulado: true, formas: [...FORMAS_DE_PAGAMENTO], exigeDocumento: false };

/** As formas da configuração que o site vende (o boleto, se vier listado, não); sem nenhuma, todas, e a API confere. */
function formasAVenda(config: ConfiguracaoDoCheckout): readonly FormaDeCompra[] {
  const formas = FORMAS_DE_PAGAMENTO.filter((f) => config.formas.includes(f));
  return formas.length > 0 ? formas : FORMAS_DE_PAGAMENTO;
}

/** A cobrança em andamento: a resposta do checkout e a situação que o polling traz. */
interface Cobranca {
  checkout: CheckoutCriado;
  codigo: string;
  forma: FormaDeCompra;
  situacao: SituacaoDaCompra;
  /** O cartão: se o navegador abriu a página do Asaas sozinho (senão o botão faz isso). */
  abriuSozinho: boolean;
}

/**
 * A compra individual (US #425, /comprar), na tela dividida da marca (versão 5), com os planos Básico e Pro e os preços
 * gravados pelo admin (projeto sync).
 *
 * (pagamento-asaas, item 2) Com o gateway Asaas configurado, pede os dados da cobrança — nome, e-mail, CPF/CNPJ (máscara e
 * dígitos verificadores) e telefone opcional — e a forma: o Pix mostra o QR Code e o copia e cola com a expiração; o cartão
 * abre a página hospedada do Asaas (os dados do cartão não passam pelo dev.kit). A tela acompanha a situação da compra e vai à
 * compra concluída quando paga; vencida, estornada ou cancelada, explica e oferece gerar uma cobrança nova. Sem gateway
 * configurado, o checkout SIMULADO de antes continua: vai direto à compra concluída.
 *
 * (assinaturas-e-leads, item 6; propostas comprar v7 e comprar-mobile v3) Sem boleto. Antes de pagar, o resumo diz o valor, até
 * quando vai o acesso e como renova, e muda com a forma escolhida.
 *
 * (bugs-v9, item 2; proposta comprar v3 do projeto de design do repositório) Com o cartão escolhido aparecem o CEP (com máscara)
 * e o número do endereço de cobrança, que o Asaas Checkout exige do cliente; no Pix, não. Com o gateway configurado, os dois são
 * obrigatórios no cartão e vão à API só nele. O Asaas também exige o telefone no cartão (diagnóstico no sandbox, mensagem 5145):
 * nele o rótulo perde o "(opcional)", como na proposta comprar v4 — o único desvio declarado da v3.
 *
 * (bugs-v9, item 3) Só o que o admin deixou à venda: o seletor de plano e o resumo do painel leem os planos de /api/planos/precos
 * (aVenda) e as formas de /api/pagamentos/configuracao. A API recusa de novo o plano e a forma desligados.
 */
export function Comprar() {
  const [parametros] = useSearchParams();
  const navegar = useNavigate();
  const { precos, aVenda } = useOfertaDosPlanos();
  /** (bugs-v9, item 3) Só os planos à venda; o desligado pelo admin nem aparece no seletor (e a API o recusa). */
  const opcoes = PLANOS_INDIVIDUAIS.filter((p) => aVenda.includes(p.plano));
  const [configuracao, setConfiguracao] = useState<ConfiguracaoDoCheckout | null>(null);
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [documento, setDocumento] = useState('');
  const [telefone, setTelefone] = useState('');
  const [cep, setCep] = useState('');
  const [numeroDoEndereco, setNumeroDoEndereco] = useState('');
  const [forma, setForma] = useState<FormaDeCompra>('pix');
  const [plano, setPlano] = useState<string>(() => opcaoDaUrl(parametros.get('plano')).valor);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [cobranca, setCobranca] = useState<Cobranca | null>(null);
  const escolhida = opcaoDaUrl(plano, opcoes);
  const preco = precoDe(precos, escolhida.plano, escolhida.periodicidade);
  const config = configuracao ?? CONFIGURACAO_PADRAO;
  const formas = formasAVenda(config);
  /** O gateway de verdade: a forma vai à API, e o cartão leva (e exige) o endereço de cobrança. */
  const comGateway = configuracao !== null && !configuracao.simulado;
  const noCartao = forma === 'cartao';
  /** (bugs-v9; o rótulo da proposta comprar v4) O Asaas Checkout exige o telefone do cliente: obrigatório só no cartão. */
  const exigeTelefone = comGateway && noCartao;

  useEffect(() => {
    const controle = new AbortController();
    api.configuracaoDoCheckout(controle.signal)
      .then((c) => {
        setConfiguracao(c);
        setForma((atual) => (formasAVenda(c).includes(atual) ? atual : formasAVenda(c)[0]));
      })
      .catch(() => { /* Sem a configuração, vale a tela do simulado (CONFIGURACAO_PADRAO). */ });
    return () => controle.abort();
  }, []);

  /** A conferência antes de enviar: a API repete tudo, isto só evita a ida e volta. */
  function conferir(): string | null {
    if (config.exigeDocumento && !limparDocumento(documento)) return 'Informe o CPF ou o CNPJ de quem paga.';
    if (limparDocumento(documento) && !documentoValido(documento)) return 'O CPF ou o CNPJ não confere: revise os dígitos.';
    if (!telefoneValido(telefone)) return exigeTelefone ? 'O telefone tem o DDD e 8 ou 9 dígitos.' : 'O telefone tem o DDD e 8 ou 9 dígitos, ou fica em branco.';
    if (exigeTelefone && !telefone.replace(/\D/g, '')) return 'Informe o celular com DDD: o Asaas o exige no cartão.';
    if (comGateway && noCartao && (!cepValido(cep) || !numeroDoEndereco.trim())) return 'Informe o CEP e o número do endereço de cobrança.';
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
        // No simulado a forma é ignorada pela API: o corpo fica o de antes. O endereço de cobrança vai só no cartão.
        // O `satisfies` confere os nomes contra DadosDeCobranca: o espalhamento sozinho não os conferiria.
        ...(comGateway ? ({ forma } satisfies DadosDeCobranca) : {}),
        ...(comGateway && noCartao ? ({ cep: cep.trim(), numeroDoEndereco: numeroDoEndereco.trim() } satisfies DadosDeCobranca) : {}),
      });
      if (checkout.simulado) { navegar(checkout.url); return; }
      if (!checkout.compra) { window.location.assign(checkout.url); return; }
      let abriuSozinho = false;
      if (forma === 'cartao') {
        // O cartão é pago na página do Asaas, numa aba nova: esta acompanha a situação. Bloqueada a aba, o botão a abre.
        const aba = window.open(checkout.url, '_blank');
        if (aba) { aba.opener = null; abriuSozinho = true; }
      }
      setCobranca({ checkout, codigo: checkout.compra, forma, situacao: 'pendente', abriuSozinho });
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? mensagemDaFalha(falha) : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  const codigo = cobranca?.situacao === 'pendente' ? cobranca.codigo : null;
  const falhaDoAcompanhamento = useAcompanharCompra(codigo, (fim) => {
    if (fim !== 'nao-encontrada' && fim.situacao === 'paga') { navegar(`/compra-concluida?compra=${encodeURIComponent(fim.codigo)}`); return; }
    const situacao = fim === 'nao-encontrada' ? 'cancelada' : fim.situacao;
    setCobranca((atual) => (atual && atual.codigo === codigo ? { ...atual, situacao } : atual));
  });

  function voltar() {
    setCobranca(null);
    setErro('');
  }

  return (
    <TelaDeAcesso
      topo={<Topo secao="comprar" />}
      rotulo="Assinatura individual"
      titulo="Assine o dev.kit e leve o seu time de agentes."
      destaque="time de agentes"
      texto={textoDaVenda(formas)}
      itens={itensDaVenda(aVenda, formas)}
    >
      {cobranca ? (
        <PainelDaCobranca cobranca={cobranca} falha={falhaDoAcompanhamento} gerando={enviando} erro={erro}
          gerarDeNovo={() => void comprar()} voltar={voltar} />
      ) : (
        <form className="cartao formulario formulario-de-acesso formulario-de-compra" onSubmit={comprar} aria-labelledby="titulo-comprar">
          <div className="formulario-cabecalho">
            <h1 id="titulo-comprar">Assinar o dev.kit</h1>
            <p>Escolha o plano, informe os dados da cobrança e a forma de pagamento.</p>
          </div>
          <label>
            Plano
            <select value={escolhida.valor} onChange={(e) => setPlano(e.target.value)}>
              {opcoes.map((p) => <option key={p.valor} value={p.valor}>{rotuloDaOpcao(p, precos)}</option>)}
            </select>
          </label>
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
              {exigeTelefone ? 'Telefone' : 'Telefone (opcional)'}
              <input type="tel" value={telefone} onChange={(e) => setTelefone(mascararTelefone(e.target.value))} placeholder="(11) 98765-4321"
                autoComplete="tel" maxLength={15} required={exigeTelefone} />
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
          {noCartao && (
            <div className="endereco-de-cobranca">
              <div className="campos-lado-a-lado campos-do-endereco">
                <label>
                  CEP
                  <input value={cep} onChange={(e) => setCep(mascararCep(e.target.value))} placeholder="00000-000" inputMode="numeric"
                    autoComplete="postal-code" maxLength={9} required={comGateway} aria-describedby="nota-do-endereco" />
                </label>
                <label>
                  Número
                  <input value={numeroDoEndereco} onChange={(e) => setNumeroDoEndereco(e.target.value)} placeholder="Nº do endereço de cobrança"
                    autoComplete="off" maxLength={TAMANHO_MAXIMO_DO_NUMERO} required={comGateway} aria-describedby="nota-do-endereco" />
                </label>
              </div>
              <p id="nota-do-endereco" className="nota-do-formulario">Endereço de cobrança do titular, pedido pelo Asaas no cartão.</p>
            </div>
          )}
          <p id="resumo-da-compra" className="resumo-da-compra" aria-live="polite">
            <strong>{preco === null ? 'Acesso' : `${precoCompleto(preco)} hoje${noCartao ? ' no cartão' : ''}, com acesso`} até {acessoAte(escolhida.periodicidade)}.</strong>
            {' '}{comoRenova(forma, escolhida.periodicidade)}
            {precos !== null && preco === null && ' O valor do plano aparece no pagamento.'}
          </p>
          {config.simulado && configuracao && <p className="nota-do-formulario">Ambiente de demonstração: o pagamento é simulado e nada é cobrado.</p>}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao botao-primario botao-grande" type="submit" disabled={enviando} aria-describedby="resumo-da-compra">{enviando ? 'Abrindo o pagamento…' : 'Ir para o pagamento'}</button>
          {/* (termos, item 3; proposta comprar v010) Em outra aba: o formulário preenchido fica como está. */}
          <p className="nota-do-formulario centralizada">
            Ao continuar, você aceita os <LinkEmNovaAba className="link-do-formulario" para={ROTA_DOS_TERMOS}>Termos de uso</LinkEmNovaAba>. Pagamento seguro pelo Asaas.
          </p>
        </form>
      )}
    </TelaDeAcesso>
  );
}

/** O que pagar e como: o Pix (o QR Code e o copia e cola) ou o cartão (a página do Asaas), com a situação ao vivo. */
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

  return (
    <section className="cartao formulario formulario-de-acesso painel-da-cobranca" aria-labelledby="titulo-cobranca">
      <div className="formulario-cabecalho">
        <h1 id="titulo-cobranca">{forma === 'pix' ? 'Pague com Pix' : 'Pague com cartão'}</h1>
        <p>{[plano, valor].filter(Boolean).join(' · ') || 'Assinatura do dev.kit'}</p>
      </div>

      {encerrada ? (
        <div className="aviso cobranca-encerrada" role="alert">
          <strong>{situacao === 'vencida' ? 'A cobrança venceu sem pagamento.' : situacao === 'estornada' ? 'O pagamento foi estornado.' : 'A cobrança foi cancelada.'}</strong>
          {' '}Gere uma cobrança nova para assinar: os dados ficam preenchidos.
        </div>
      ) : (
        <>
          <AguardandoPagamento falha={falha} />
          {forma === 'cartao' ? (
            <div className="cartao-hospedado">
              <p>{cobranca.abriuSozinho
                ? 'Abrimos a página segura do Asaas numa aba nova. Conclua o pagamento lá; os dados do cartão não passam pelo dev.kit.'
                : 'O pagamento com cartão é na página segura do Asaas; os dados do cartão não passam pelo dev.kit.'}</p>
              <a className="botao botao-primario botao-grande" href={checkout.url} target="_blank" rel="noopener noreferrer">
                {cobranca.abriuSozinho ? 'Abrir de novo a página do cartão' : 'Pagar com cartão no Asaas'}
              </a>
            </div>
          ) : checkout.pix ? <PixDaCobranca pix={checkout.pix} /> : (
            // Sem o QR (a conta sem chave Pix, por exemplo), a fatura do Asaas mostra o Pix.
            <div className="fatura-hospedada">
              <p>O Pix está na fatura do Asaas.</p>
              <a className="botao botao-primario botao-grande" href={checkout.url} target="_blank" rel="noopener noreferrer">Abrir a fatura no Asaas</a>
            </div>
          )}
        </>
      )}

      {erro && <p className="erro" role="alert">{erro}</p>}

      <div className="acoes-da-cobranca">
        {encerrada && <button className="botao botao-primario" type="button" onClick={gerarDeNovo} disabled={gerando}>{gerando ? 'Gerando…' : 'Gerar nova cobrança'}</button>}
        <button className="botao botao-fantasma" type="button" onClick={voltar}>{encerrada ? 'Mudar a forma de pagamento' : 'Voltar e mudar a forma'}</button>
      </div>
    </section>
  );
}
