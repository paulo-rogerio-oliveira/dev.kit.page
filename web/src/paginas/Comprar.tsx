import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ErroDaApi } from '../api/cliente';
import type { PeriodicidadeDoPlano, PlanoDoUsuario, PrecoDoPlano } from '../api/tipos';
import { TelaDeAcesso } from '../componentes/TelaDeAcesso';
import { Topo } from '../componentes/Topo';
import { NOME_DO_PLANO, precoCompleto, precoDe, usePrecosDosPlanos } from '../planos';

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
 * A compra individual (US #425, /comprar): o e-mail e o plano vão ao checkout do gateway — a API devolve a URL dele
 * (ou a do checkout SIMULADO, sem gateway configurado, que vai direto à compra concluída). A conta nasce quando o
 * gateway avisa o pagamento: o link de definir a senha chega por e-mail. Na tela dividida da marca (versão 5).
 * (projeto sync) Os planos Básico e Pro, com os preços gravados pelo admin.
 */
export function Comprar() {
  const [parametros] = useSearchParams();
  const navegar = useNavigate();
  const precos = usePrecosDosPlanos();
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [plano, setPlano] = useState<string>(() => opcaoDaUrl(parametros.get('plano')).valor);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const escolhida = opcaoDaUrl(plano);
  const semPreco = precos !== null && precoDe(precos, escolhida.plano, escolhida.periodicidade) === null;

  async function comprar(evento: FormEvent) {
    evento.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      const checkout = await api.checkout(email.trim(), nome.trim(), escolhida.plano, escolhida.periodicidade);
      if (checkout.simulado) navegar(checkout.url);
      else window.location.assign(checkout.url);
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? falha.message : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <TelaDeAcesso
      topo={<Topo secao="comprar" />}
      rotulo="Assinatura individual"
      titulo="Assine o dev.kit e leve o seu time de agentes."
      destaque="time de agentes"
      texto="Para uma pessoa: a licença se renova sozinha pelo login, e você cancela quando quiser."
      itens={['Básico: o dev.kit na sua máquina', 'Pro: Projetos e Design sincronizados e o Remote control', 'Cancele quando quiser, sem fidelidade']}
    >
      <form className="cartao formulario formulario-de-acesso" onSubmit={comprar} aria-labelledby="titulo-comprar">
        <div className="formulario-cabecalho">
          <h1 id="titulo-comprar">Assinar o dev.kit</h1>
          <p>Escolha o plano e siga para o pagamento.</p>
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
          E-mail
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@empresa.com.br" required autoComplete="email" />
        </label>
        <label>
          Nome
          <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={100} placeholder="Seu nome completo" autoComplete="name" />
        </label>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button className="botao botao-primario botao-grande" type="submit" disabled={enviando}>{enviando ? 'Abrindo o pagamento…' : 'Ir para o pagamento'}</button>
        <p className="nota-do-formulario centralizada">Pagamento seguro · cancele quando quiser</p>
      </form>
    </TelaDeAcesso>
  );
}
