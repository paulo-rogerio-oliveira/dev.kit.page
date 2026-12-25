import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { Compra } from '../api/tipos';
import { ESPERA_DO_REENVIO_SEGUNDOS, textoDoReenvio, useEsperaDoReenvio } from '../componentes/BaixarDevKit';
import { AguardandoPagamento, useAcompanharCompra, type FimDoAcompanhamento } from '../componentes/Cobranca';
import { PaginaEmCartao } from '../componentes/PaginaEmCartao';
import { useAtualizarPlanoDaSessao } from '../componentes/useAtualizarPlanoDaSessao';
import { diaPorExtenso, INTERVALO_DO_POLLING_MS } from '../pagamentos';
import { NOME_DO_PLANO } from '../planos';

/**
 * A volta da compra (US #425, /compra-concluida; assinaturas-e-leads, item 6, proposta compra-concluida v2). `?compra=<codigo>` é o
 * da tela de compra e o da página do cartão no Asaas: tudo o que a página afirma vem de GET /api/pagamentos/compras/{codigo}, e
 * não do endereço. `?simulado=1` é o checkout sem gateway (desenvolvimento e e2e): nada foi cobrado.
 *
 * A resposta é anônima: não traz o e-mail nem diz se a conta já existia. Por isso a página mostra sempre os dois caminhos (entrar,
 * e definir a senha pelo e-mail), e o campo que a API não trouxe não vira afirmação.
 */
export function CompraConcluida() {
  const [parametros] = useSearchParams();
  const codigo = parametros.get('compra')?.trim() || null;
  const [fim, setFim] = useState<FimDoAcompanhamento | null>(null);
  useEffect(() => setFim(null), [codigo]);
  const falha = useAcompanharCompra(fim ? null : codigo, setFim, true);

  if (parametros.get('simulado') === '1')
    return (
      <PaginaEmCartao secao="compra" titulo="Compra concluída" aviso={<p className="aviso" role="status">Checkout simulado: nenhum pagamento foi cobrado.</p>}
        texto="Este é o ambiente de demonstração: nenhuma conta foi criada e nenhum e-mail foi enviado.">
        <div className="acoes-do-cartao"><Link className="botao botao-fantasma" to="/comprar">Voltar à compra</Link></div>
      </PaginaEmCartao>
    );

  if (!codigo || fim === 'nao-encontrada')
    return (
      <PaginaEmCartao secao="compra" titulo="Não encontramos esta compra"
        texto="O endereço não traz o código de uma compra. Se você já pagou, o resultado vai para o e-mail informado na compra, e o plano aparece em Minha conta.">
        <div className="acoes-do-cartao">
          <Link className="botao botao-primario" to="/conta">Entrar na minha conta</Link>
          <Link className="botao botao-fantasma" to="/comprar">Ver os planos</Link>
        </div>
      </PaginaEmCartao>
    );

  if (!fim)
    return (
      <PaginaEmCartao secao="compra" titulo="Estamos conferindo o pagamento" texto="Pode deixar esta página aberta. No cartão, a confirmação costuma levar alguns instantes.">
        <AguardandoPagamento falha={falha} />
      </PaginaEmCartao>
    );

  if (fim.situacao !== 'paga')
    return (
      <PaginaEmCartao secao="compra" titulo={fim.situacao === 'estornada' ? 'O pagamento foi estornado' : 'A compra não foi paga'}
        texto={fim.situacao === 'estornada' ? 'A compra não vale mais. Para assinar, faça outra.' : `A cobrança ${fim.situacao === 'vencida' ? 'venceu' : 'foi cancelada'}. Gere outra para assinar.`}>
        <div className="acoes-do-cartao"><Link className="botao botao-primario" to={`/comprar?plano=${fim.plano}-${fim.periodicidade}`}>Comprar de novo</Link></div>
      </PaginaEmCartao>
    );

  return <CompraPaga compra={fim} atualizar={setFim} />;
}

/**
 * Quanto falta para a API aceitar o reenvio. Ela ignora o pedido feito a menos de um minuto da última tentativa, que acontece logo
 * depois do pagamento; os 30 segundos a mais são o tempo que o próprio envio pode levar. O que está em nova tentativa não espera:
 * a fila já o manda.
 */
function esperaDoEnvioRecente({ email, pagaEm }: Compra): number {
  if (email === 'tentando' || !pagaEm) return 0;
  const passaram = Math.floor((Date.now() - Date.parse(pagaEm)) / 1000);
  return Math.min(ESPERA_DO_REENVIO_SEGUNDOS, Math.max(0, ESPERA_DO_REENVIO_SEGUNDOS + 30 - passaram));
}

/** A compra paga: o que ela ativou, o que falta e o e-mail. */
function CompraPaga({ compra, atualizar }: { compra: Compra; atualizar: (compra: Compra) => void }) {
  const plano = NOME_DO_PLANO[compra.plano];
  const semAtivacao = compra.ativacao === 'sem-ativacao';
  const ativa = compra.ativacao === 'ativada';
  const ate = diaPorExtenso(compra.acessoAte);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const { espera, esperar } = useEsperaDoReenvio(esperaDoEnvioRecente(compra));
  useAtualizarPlanoDaSessao(true);

  // A nova tentativa que terminou com a página aberta acabou de acontecer: a espera conta dela.
  const emailAnterior = useRef(compra.email);
  useEffect(() => {
    if (emailAnterior.current === 'tentando' && compra.email !== 'tentando') esperar();
    emailAnterior.current = compra.email;
  }, [compra.email, esperar]);

  // O e-mail em nova tentativa sai sem a pessoa fazer nada: a página acompanha até a API dizer que saiu, ou que desistiu.
  useEffect(() => {
    if (compra.email !== 'tentando') return;
    const controle = new AbortController();
    const relogio = window.setTimeout(() => {
      api.compra(compra.codigo, controle.signal).then(atualizar, () => { if (!controle.signal.aborted) atualizar({ ...compra }); });
    }, INTERVALO_DO_POLLING_MS);
    return () => { controle.abort(); window.clearTimeout(relogio); };
  }, [compra, atualizar]);

  async function reenviar() {
    setAviso('');
    setErro('');
    setEnviando(true);
    try {
      setAviso((await api.reenviarEmailDaCompra(compra.codigo)).mensagem);
      esperar();
      // A situação nova do e-mail; sem ela, fica a que já estava na tela.
      await api.compra(compra.codigo).then(atualizar, () => undefined);
    } catch (falha) {
      setErro(falha instanceof ErroDaApi ? mensagemDaFalha(falha) : 'Não foi possível falar com a API. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <PaginaEmCartao secao="compra" aviso={<p className="aviso sucesso" role="status">Pagamento confirmado.</p>}
      titulo={semAtivacao ? 'Recebemos o seu pagamento' : `O seu ${plano} está ${ativa ? 'ativo' : 'pago'}`}
      texto={semAtivacao
        ? `A ativação do ${plano} ${compra.periodicidade} depende do suporte, que já vê a sua compra. Você não precisa pagar de novo.`
        : `${plano} ${compra.periodicidade}${ate ? `, com acesso até ${ate}` : ''}. ${compra.forma === 'cartao'
          ? 'A renovação é cobrada sozinha no cartão, até você cancelar.'
          : `Cinco dias antes${ate ? '' : ' do vencimento'}, enviamos o Pix da renovação por e-mail.`}`}>
      <ul className="passos-da-compra">
        {semAtivacao && <Passo icone="…" titulo="Ativação com o suporte">O suporte trata com você pelo e-mail informado na compra.</Passo>}
        {ativa && <Passo icone="✓" titulo={`Plano ${plano} liberado`}>{compra.plano === 'pro' ? 'Projetos, Design e Remote control.' : 'O dev.kit na sua máquina.'}</Passo>}
        {ativa && compra.plano === 'pro' && <Passo icone="…" titulo="Remote control em preparação">Leva alguns minutos. A situação aparece em Minha conta.</Passo>}
        {!semAtivacao && !ativa && <Passo icone="…" titulo="Plano e validade em Minha conta">Entre para ver até quando vai o acesso.</Passo>}
        <PassoDoEmail email={compra.email} />
      </ul>
      <div className="acoes-do-cartao">
        <Link className="botao botao-primario" to="/conta">Entrar na minha conta</Link>
        <button className="botao botao-fantasma" type="button" disabled={enviando || espera > 0} onClick={() => void reenviar()}>
          {enviando ? 'Enviando…' : textoDoReenvio(espera, 'Reenviar o e-mail')}
        </button>
      </div>
      {aviso && <p className="aviso sucesso" role="status">{aviso}</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      {!semAtivacao && <p className="nota-do-cartao">Primeiro acesso? O e-mail traz o link para definir a senha, que vale 24 horas.</p>}
    </PaginaEmCartao>
  );
}

function PassoDoEmail({ email }: { email: Compra['email'] }) {
  switch (email) {
    case 'enviado': return <Passo icone="✓" titulo="E-mail enviado">Foi para o endereço informado na compra. Se não encontrar, veja a caixa de spam.</Passo>;
    case 'tentando': return <Passo icone="!" titulo="O e-mail ainda não saiu">Estamos tentando de novo. Você também pode reenviar agora.</Passo>;
    case 'falhou': return <Passo icone="!" titulo="O e-mail não saiu">Não há outra tentativa marcada. Reenvie pelo botão abaixo ou, se continuar assim, fale com o suporte.</Passo>;
    default: return <Passo icone="…" titulo="O e-mail da compra">O resultado vai para o e-mail informado na compra. Se não chegar em alguns minutos, reenvie.</Passo>;
  }
}

function Passo({ titulo, icone, children }: { titulo: string; icone: '✓' | '…' | '!'; children: ReactNode }) {
  return (
    <li className={icone === '✓' ? 'passo-feito' : undefined}>
      <span className="passo-icone" aria-hidden="true">{icone}</span>
      <strong>{titulo}</strong>
      <small>{children}</small>
    </li>
  );
}
