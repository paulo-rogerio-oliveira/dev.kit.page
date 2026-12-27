import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { AssinaturaDaConta, Conta, FormaDeCompra, SituacaoDaTroca } from '../api/tipos';
import {
  abrirPaginaDoCartao, aoTrocarParaCartao, aoTrocarParaPix, datasDaAssinatura, desfechoDaTroca, fimDoPeriodoPago, formaNaFrase, momentoDaAssinatura,
  nomeDaForma, periodoAcabou, primeiraCobrancaNoCartao, restanteDoTeste, seloDaAssinatura, type VisaoDaAssinatura,
} from '../assinatura';
import { formatar } from '../formatar';
import { diaPorExtenso, INTERVALO_DO_POLLING_MS, quandoExpira } from '../pagamentos';
import { NOME_DO_PLANO, precoCompleto } from '../planos';
import { CaixaDoDialogo } from './CaixaDoDialogo';
import { Selo } from './Selo';
import '../paginas/Pagamentos.css';
import './Assinatura.css';

/** O que o Asaas diz ao devolver a pessoa: /conta?troca=confirmando, cancelada ou expirada. */
export type VoltaDoAsaas = 'confirmando' | 'cancelada' | 'expirada';

interface Aviso { texto: string; sucesso: boolean }

/** O que o cartão e os diálogos usam da Minha conta. */
interface DaConta {
  token: string;
  sair: (motivo?: 'expirou') => void;
  /** Lê a conta de novo; nulo quando a API não respondeu. */
  recarregar: () => Promise<Conta | null>;
  /** A assinatura que uma rota devolveu vale já, antes da releitura. */
  aoMudar: (assinatura: AssinaturaDaConta) => void;
}

const SEM_RESPOSTA = 'Sem resposta da API: não dá para saber se o pedido foi feito. Confira a situação antes de tentar de novo.';
const motivoDa = (falha: unknown) => (falha instanceof ErroDaApi ? mensagemDaFalha(falha) : SEM_RESPOSTA);
const expirou = (falha: unknown) => falha instanceof ErroDaApi && falha.status === 401;

/** O cartão Assinatura da Minha conta (assinaturas-e-leads, item 7): a assinatura, o teste grátis ou a compra avulsa. */
export function CartaoDaAssinatura({ visao, conta, volta, aoEncerrar, ...daConta }: DaConta & {
  visao: VisaoDaAssinatura;
  conta: Conta;
  volta: VoltaDoAsaas | null;
  /** Cancelada a assinatura própria de quem está numa empresa, o cartão sai da tela: quem diz o que aconteceu é a Minha conta. */
  aoEncerrar: (texto: string) => void;
}) {
  if (visao.tipo === 'assinatura')
    return <Assinatura assinatura={visao.assinatura} deEmpresa={visao.deEmpresa} conta={conta} volta={volta} aoEncerrar={aoEncerrar} {...daConta} />;
  return visao.tipo === 'teste' ? <TesteGratis ate={visao.ate} /> : <CompraAvulsa ate={visao.ate} conta={conta} />;
}

function TesteGratis({ ate }: { ate: string }) {
  const { texto, encerrado } = restanteDoTeste(ate);
  return (
    <section aria-labelledby="titulo-assinatura" className="cartao secao-da-assinatura">
      <header className="assinatura-topo">
        <h2 id="titulo-assinatura">Assinatura</h2>
        <Selo variante={encerrado ? 'marca' : 'info'} ponto>{texto}</Selo>
      </header>
      <p className="assinatura-plano">Teste grátis</p>
      <dl className="assinatura-datas"><div><dt>{encerrado ? 'O teste terminou em' : 'O teste vai até'}</dt><dd>{formatar.data(ate)}</dd></div></dl>
      <div className="assinatura-linha">
        <p>{encerrado ? 'Assine para voltar a usar o dev.kit. Os projetos na sua máquina continuam com você.' : 'Assine para continuar usando o dev.kit depois do teste.'}</p>
        <Link className="botao botao-primario" to="/comprar">Assinar</Link>
      </div>
    </section>
  );
}

function CompraAvulsa({ ate, conta }: { ate: string; conta: Conta }) {
  const vencida = Date.parse(ate) <= Date.now();
  // Quem comprou o Pro e o Básico: o Pro acaba antes, e o acesso segue no Básico.
  const proAntes = conta.proPagoAte && Date.parse(conta.proPagoAte) < Date.parse(ate) ? conta.proPagoAte : null;
  return (
    <section aria-labelledby="titulo-assinatura" className="cartao secao-da-assinatura">
      <header className="assinatura-topo">
        <h2 id="titulo-assinatura">Assinatura</h2>
        <Selo variante={vencida ? 'marca' : 'sucesso'} ponto>{vencida ? 'Vencida' : 'Válida'}</Selo>
      </header>
      <p className="assinatura-plano">{conta.plano && !vencida ? `${NOME_DO_PLANO[conta.plano]} · ` : ''}compra avulsa</p>
      <dl className="assinatura-datas">
        {proAntes && !vencida && <div><dt>Pro até</dt><dd>{formatar.data(proAntes)}</dd></div>}
        <div><dt>{vencida ? 'O acesso terminou em' : 'Acesso até'}</dt><dd>{formatar.data(ate)}</dd></div>
      </dl>
      <div className="assinatura-linha">
        <p>{vencida ? 'Esta compra venceu. Assine para voltar a ter acesso.' : 'Esta compra não renova sozinha. Assine para continuar depois dessa data.'}</p>
        <Link className="botao botao-primario" to="/comprar">Assinar</Link>
      </div>
    </section>
  );
}

function Assinatura({ assinatura, deEmpresa, conta, volta, aoEncerrar, token, sair, recarregar, aoMudar }: DaConta & {
  assinatura: AssinaturaDaConta;
  /** O acesso é o da empresa: esta assinatura não o dá nem o tira, e aqui só se cancela. */
  deEmpresa: boolean;
  conta: Conta;
  volta: VoltaDoAsaas | null;
  aoEncerrar: (texto: string) => void;
}) {
  const [dialogo, setDialogo] = useState<'cancelar' | 'trocar' | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [erro, setErro] = useState('');
  // O que o Asaas disse na volta vale para a troca que estava aberta; uma troca nova o descarta.
  const [voltaDaTroca, setVoltaDaTroca] = useState(volta);
  const quemPediu = useRef<Element | null>(null);
  const doAviso = useRef<HTMLParagraphElement>(null);

  // O botão que abriu o diálogo pode ter saído da tela (o Cancelar, depois de cancelar): o foco vai ao aviso do que aconteceu.
  useEffect(() => {
    if (aviso && document.activeElement === document.body) doAviso.current?.focus();
  }, [aviso]);

  const troca = assinatura.situacao === 'cancelada' ? null : assinatura.troca ?? null;
  useAcompanharTroca({ troca: troca?.iniciadaEm ?? null, conferirAgora: volta !== null, assinatura, token, sair, recarregar, aoMudar, avisar: setAviso });

  function abrir(qual: 'cancelar' | 'trocar') {
    quemPediu.current = document.activeElement;
    setAviso(null);
    setErro('');
    setDialogo(qual);
  }

  const momento = momentoDaAssinatura(assinatura);
  const selo = seloDaAssinatura(assinatura);
  const { plano, periodicidade, forma } = assinatura;
  const cancelada = momento === 'cancelada';
  const ate = formatar.data(assinatura.acessoAte);
  const proxima = diaPorExtenso(assinatura.proximaCobranca);
  const datas = !deEmpresa ? datasDaAssinatura(assinatura) : proxima ? [['Próxima cobrança', proxima]] : [];
  return (
    <>
      <section aria-labelledby="titulo-assinatura" className="cartao secao-da-assinatura">
        {aviso && <p ref={doAviso} tabIndex={-1} className={aviso.sucesso ? 'aviso sucesso' : 'aviso'} role="status">{aviso.texto}</p>}
        {erro && !dialogo && <p className="erro" role="alert">{erro}</p>}
        <header className="assinatura-topo">
          <h2 id="titulo-assinatura">Assinatura</h2>
          <Selo variante={selo.variante} ponto>{selo.texto}</Selo>
        </header>
        <p className="assinatura-plano">
          {NOME_DO_PLANO[plano]} {periodicidade} · {precoCompleto(assinatura.valor)} <small>{periodicidade === 'mensal' ? 'por mês' : 'por ano'}</small>
        </p>
        {datas.length > 0 && (
          <dl className="assinatura-datas">
            {datas.map(([rotulo, dia]) => <div key={rotulo}><dt>{rotulo}</dt><dd>{dia}</dd></div>)}
          </dl>
        )}

        {cancelada ? (
          <div className="assinatura-linha">
            <p>{periodoAcabou(assinatura) ? 'O acesso terminou.' : 'Não haverá novas cobranças.'} Os projetos na sua máquina continuam com você.</p>
            <Link className="botao botao-primario" to={`/comprar?plano=${plano}-${periodicidade}`}>Assinar de novo</Link>
          </div>
        ) : (
          <>
            <div className="assinatura-forma">
              <div>
                <strong>{nomeDaForma(assinatura)}</strong>
                <small>{forma === 'pix' ? 'A cobrança chega por e-mail antes de cada vencimento' : 'Cobrança automática pelo Asaas'}</small>
              </div>
              {!troca && !deEmpresa && <button type="button" className="botao botao-fantasma" onClick={() => abrir('trocar')}>Trocar forma de pagamento</button>}
            </div>
            {troca && (
              <TrocaEmAndamento assinatura={assinatura} volta={voltaDaTroca} token={token} sair={sair} trocarDeNovo={() => abrir('trocar')}
                aoDesistir={(nova, situacao) => {
                  aoMudar(nova);
                  setVoltaDaTroca(null);
                  setAviso(desfechoDaTroca(situacao, nova));
                }}
                recarregar={recarregar} />
            )}

            {deEmpresa && <p className="assinatura-nota">Esta assinatura é sua, e não da empresa. O seu acesso é o da empresa e não depende dela.</p>}
            {!deEmpresa && forma === 'pix' && momento !== 'em-dia' && (
              <div className="assinatura-linha">
                <p>{momento === 'renovar' ? `Pague até ${ate} para continuar sem interrupção.`
                  : momento === 'atraso' ? `O período pago terminou em ${ate}. Pague agora para não perder o acesso.`
                    : 'O pagamento não chegou, e o acesso terminou. Pague o Pix para voltar.'}</p>
                <Link className="botao botao-primario" to="/renovar">Renovar agora com Pix</Link>
              </div>
            )}
            {!deEmpresa && forma === 'cartao' && momento === 'conferindo' && (
              <p className="assinatura-nota">O período pago terminou em {ate}, e o Asaas ainda não informou o resultado da cobrança no cartão.</p>
            )}
            {!deEmpresa && forma === 'cartao' && (momento === 'atraso' || momento === 'vencida') && (
              <div className="assinatura-linha">
                <p>{momento === 'atraso' ? 'A cobrança no cartão não passou. Pague a fatura ou troque a forma de pagamento para não perder o acesso.'
                  : `O pagamento não chegou, e o acesso terminou. ${assinatura.urlDaFatura ? 'Pague a fatura ou troque' : 'Troque'} a forma de pagamento para voltar.`}</p>
                {assinatura.urlDaFatura && <a className="botao botao-primario" href={assinatura.urlDaFatura} target="_blank" rel="noreferrer">Pagar a fatura</a>}
              </div>
            )}

            <div className="assinatura-linha">
              <p>{forma === 'pix' ? 'Ao cancelar, não enviamos mais cobranças.' : deEmpresa || periodoAcabou(assinatura) ? 'Ao cancelar, o cartão não é mais cobrado.' : 'Ao cancelar, o acesso continua até o fim do período pago.'}</p>
              <button type="button" className="botao botao-fantasma" onClick={() => abrir('cancelar')}>Cancelar assinatura</button>
            </div>
          </>
        )}
      </section>

      {dialogo === 'cancelar' && (
        <DialogoDeCancelar assinatura={assinatura} deEmpresa={deEmpresa} conta={conta} token={token} sair={sair} recarregar={recarregar} quemPediu={quemPediu} aoFalhar={setErro}
          fechar={() => setDialogo(null)}
          aoCancelar={(nova) => {
            setDialogo(null);
            setErro('');
            aoMudar(nova);
            if (deEmpresa) aoEncerrar('Assinatura cancelada. Não haverá novas cobranças, e o seu acesso pela empresa não muda.');
            else setAviso({ texto: `Assinatura cancelada. ${periodoAcabou(nova) ? 'O acesso terminou.' : `O acesso continua até ${formatar.data(nova.acessoAte)}.`}`, sucesso: true });
            void recarregar();
          }} />
      )}
      {dialogo === 'trocar' && (
        <DialogoDeTrocar assinatura={assinatura} token={token} sair={sair} recarregar={recarregar} quemPediu={quemPediu}
          fechar={() => setDialogo(null)}
          aoTrocar={(nova, irAoAsaas) => {
            setDialogo(null);
            setVoltaDaTroca(null);
            aoMudar(nova);
            if (nova.troca) {
              if (irAoAsaas && nova.troca.url) abrirPaginaDoCartao(nova.troca.url);
            } else {
              setAviso(desfechoDaTroca('concluida', nova));
              void recarregar();
            }
          }} />
      )}
    </>
  );
}

/**
 * Acompanha a troca aberta (GET /api/conta/assinatura/troca) até ela terminar, e só então lê a conta e diz o que valeu: quem
 * conclui é o webhook, e não a volta da página do cartão. Com `conferirAgora`, a troca que terminou antes de a pessoa voltar
 * também é dita, uma vez.
 */
function useAcompanharTroca({ troca, conferirAgora, assinatura, token, sair, recarregar, aoMudar, avisar }: DaConta & {
  /** Quando a troca aberta começou, que a identifica; nulo sem troca aberta. */
  troca: string | null;
  conferirAgora: boolean;
  assinatura: AssinaturaDaConta;
  avisar: (aviso: Aviso | null) => void;
}) {
  const atual = useRef({ assinatura, recarregar, aoMudar, avisar, sair });
  useEffect(() => { atual.current = { assinatura, recarregar, aoMudar, avisar, sair }; });
  const conferir = useRef(conferirAgora);

  useEffect(() => {
    if (!troca && !conferir.current) return;
    const controle = new AbortController();
    let relogio: number | undefined;
    const consultar = async () => {
      try {
        const lida = await api.trocaDaForma(token, controle.signal);
        if (controle.signal.aborted) return;
        conferir.current = false;
        if (lida.situacao !== 'aberta') {
          const conta = await atual.current.recarregar();
          if (controle.signal.aborted && !conta) return;
          if (conta) {
            if (conta.assinatura && conta.assinatura.situacao !== 'cancelada') atual.current.avisar(desfechoDaTroca(lida.situacao, conta.assinatura));
            return;
          }
        } else {
          const { assinatura: daTela } = atual.current;
          if (daTela.troca?.url !== lida.url || daTela.troca?.expiraEm !== lida.expiraEm) atual.current.aoMudar({ ...daTela, troca: lida });
        }
      } catch (falha) {
        if (controle.signal.aborted) return;
        if (expirou(falha)) { atual.current.sair('expirou'); return; }
        // Sem troca nenhuma (404): não há o que acompanhar. As outras falhas são de agora, e a próxima volta tenta de novo.
        if (falha instanceof ErroDaApi && falha.status === 404) { conferir.current = false; return; }
      }
      relogio = window.setTimeout(() => void consultar(), INTERVALO_DO_POLLING_MS);
    };
    if (conferir.current) void consultar();
    else relogio = window.setTimeout(() => void consultar(), INTERVALO_DO_POLLING_MS);
    return () => { controle.abort(); window.clearTimeout(relogio); };
  }, [troca, token]);
}

/** A troca para o cartão ainda aberta: a forma atual segue valendo, e a tela não diz que mudou. */
function TrocaEmAndamento({ assinatura, volta, token, sair, recarregar, trocarDeNovo, aoDesistir }: Pick<DaConta, 'token' | 'sair' | 'recarregar'> & {
  assinatura: AssinaturaDaConta;
  volta: VoltaDoAsaas | null;
  trocarDeNovo: () => void;
  aoDesistir: (assinatura: AssinaturaDaConta, situacao: SituacaoDaTroca) => void;
}) {
  const [desistindo, setDesistindo] = useState(false);
  const [erro, setErro] = useState('');
  const troca = assinatura.troca!;
  const vencida = volta === 'expirada' || (!!troca.expiraEm && Date.parse(troca.expiraEm) <= Date.now());
  // Com o cartão já informado, a API recusa a desistência até o Asaas decidir.
  const confirmando = !troca.url || (volta === 'confirmando' && !vencida);
  const continua = `${formaNaFrase(assinatura)} continua valendo`;
  const ate = quandoExpira(troca.expiraEm);

  async function desistir() {
    if (desistindo) return;
    setErro('');
    setDesistindo(true);
    try {
      const nova = await api.desistirDaTroca(token);
      // O cartão novo pode ter valido antes do pedido: quem diz como a troca terminou é a API.
      const fim = await api.trocaDaForma(token).catch(() => null);
      aoDesistir(nova, fim?.situacao ?? 'aberta');
    } catch (falha) {
      if (expirou(falha)) { sair('expirou'); return; }
      setErro(motivoDa(falha));
      setDesistindo(false);
      void recarregar();
    }
  }

  return (
    <div className="troca-em-andamento" role="group" aria-label="Troca da forma de pagamento">
      <div role="status">
        <strong>{confirmando ? 'Aguardando a confirmação do cartão' : vencida ? 'A página do cartão expirou' : 'Aguardando o cartão'}</strong>
        <p>{confirmando ? `O Asaas ainda não confirmou o cartão novo. Até lá, ${continua}. Esta tela avança sozinha.`
          : vencida ? `Nada mudou: ${continua}. Para trocar, abra uma página nova.`
            : `Falta informar o cartão na página do Asaas${ate ? `, que vale até ${ate}` : ''}. Até ele ser confirmado, ${continua}.`}</p>
      </div>
      {!confirmando && (
        <div className="troca-acoes">
          {vencida
            ? <button type="button" className="botao botao-fantasma" onClick={trocarDeNovo}>Trocar forma de pagamento</button>
            : <a className="botao botao-primario" href={troca.url!}>Continuar no Asaas</a>}
          <button type="button" className="botao botao-fantasma" aria-disabled={desistindo} onClick={() => void desistir()}>{desistindo ? 'Desistindo…' : 'Desistir da troca'}</button>
        </div>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
    </div>
  );
}

/**
 * A confirmação do cancelamento (proposta conta-cancelar v1): a data final, o que deixa de funcionar e o que continua. O foco
 * entra no Manter, e as duas ações têm o mesmo peso.
 */
function DialogoDeCancelar({ assinatura, deEmpresa, conta, token, sair, recarregar, quemPediu, fechar, aoFalhar, aoCancelar }: Omit<DaConta, 'aoMudar'> & {
  assinatura: AssinaturaDaConta;
  deEmpresa: boolean;
  conta: Conta;
  quemPediu: RefObject<Element | null>;
  fechar: () => void;
  /** A falha fica também no cartão, para quem fecha o diálogo. */
  aoFalhar: (erro: string) => void;
  aoCancelar: (assinatura: AssinaturaDaConta) => void;
}) {
  const titulo = `${useId()}-titulo`;
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const acabou = periodoAcabou(assinatura);
  const ate = formatar.data(assinatura.acessoAte);
  // O Pro dado pelo admin não tem prazo (proPagoAte nulo): cancelar a assinatura não o tira.
  const perdeOPro = assinatura.plano === 'pro' && conta.proPagoAte !== null;

  async function cancelar() {
    if (enviando) return;
    setErro('');
    setEnviando(true);
    try {
      aoCancelar(await api.cancelarAssinatura(token, motivo.trim()));
    } catch (falha) {
      if (expirou(falha)) { sair('expirou'); return; }
      // A resposta pode ter se perdido depois de cancelar: a conta de agora decide.
      const agora = (await recarregar())?.assinatura;
      if (agora?.situacao === 'cancelada') { aoCancelar(agora); return; }
      const texto = `${agora?.situacao === 'ativa' ? 'A assinatura continua ativa. ' : ''}${motivoDa(falha)}`;
      setErro(texto);
      aoFalhar(texto);
      setEnviando(false);
    }
  }

  return (
    <CaixaDoDialogo etapa="cancelar" titulo={titulo} quemPediu={quemPediu} fechar={() => { if (!enviando) fechar(); }}>
      <div className="dialogo-da-assinatura">
        <div>
          <h2 id={titulo}>Cancelar a assinatura?</h2>
          <p className="dialogo-baixar-texto">
            Não haverá novas cobranças. {deEmpresa ? 'O seu acesso pela empresa não muda.' : acabou ? <>O período pago terminou em <strong>{ate}</strong>, e o acesso para agora.</>
              : <>{perdeOPro || assinatura.plano === 'basico' ? `O seu ${NOME_DO_PLANO[assinatura.plano]} continua` : 'O período pago continua'} até <strong>{ate}</strong>.</>}
          </p>
        </div>
        <ul className="lista-do-dialogo">
          <li>{deEmpresa ? 'A licença do dev.kit é a da empresa e continua valendo.' : acabou ? 'A licença do dev.kit para de renovar.' : 'Depois dessa data, a licença do dev.kit para de renovar.'}</li>
          {perdeOPro && !deEmpresa && <li>Projetos, Design e Remote control deixam de abrir no site.</li>}
          <li>Os projetos na sua máquina continuam com você.</li>
        </ul>
        <label className="motivo-do-cancelamento">
          Por que está cancelando? (opcional)
          <textarea value={motivo} maxLength={500} rows={3} onChange={(e) => setMotivo(e.target.value)} />
        </label>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-baixar-acoes">
          <button type="button" className="botao botao-fantasma" aria-disabled={enviando} onClick={() => { if (!enviando) fechar(); }}>Manter a assinatura</button>
          <button type="button" className="botao botao-fantasma" aria-disabled={enviando} onClick={() => void cancelar()}>{enviando ? 'Cancelando…' : 'Cancelar a assinatura'}</button>
        </div>
      </div>
    </CaixaDoDialogo>
  );
}

/** A escolha da forma nova (proposta conta-trocar-pagamento v2), com o que acontece antes de confirmar. */
function DialogoDeTrocar({ assinatura, token, sair, recarregar, quemPediu, fechar, aoTrocar }: Omit<DaConta, 'aoMudar'> & {
  assinatura: AssinaturaDaConta;
  quemPediu: RefObject<Element | null>;
  fechar: () => void;
  /** Só depois de a API confirmar: a forma nova, ou a troca aberta que espera o cartão. */
  aoTrocar: (assinatura: AssinaturaDaConta, irAoAsaas: boolean) => void;
}) {
  const id = useId();
  const noCartao = assinatura.forma === 'cartao';
  const [escolha, setEscolha] = useState<FormaDeCompra>(noCartao ? 'pix' : 'cartao');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const valor = precoCompleto(assinatura.valor);
  const primeira = primeiraCobrancaNoCartao(assinatura);
  const opcoes: { forma: FormaDeCompra; nome: string; descricao: string }[] = [
    ...(noCartao ? [{ forma: 'pix' as const, nome: 'Pix', descricao: 'Enviamos a cobrança por e-mail antes de cada vencimento, e você paga pelo QR Code.' }] : []),
    {
      forma: 'cartao', nome: noCartao ? 'Outro cartão de crédito' : 'Cartão de crédito',
      descricao: primeira.hoje ? `${fimDoPeriodoPago(assinatura)}: a primeira cobrança no cartão${noCartao ? ' novo' : ''} é hoje.`
        : `Nada é cobrado agora. A primeira cobrança no cartão${noCartao ? ' novo' : ''} é em ${primeira.dia}.`,
    },
  ];

  /** Se a API já mostra a troca pedida: a forma nova, ou uma troca para o cartão que não era a de antes. */
  const trocou = (nova: AssinaturaDaConta) => (escolha === 'pix' ? nova.forma === 'pix' : !!nova.troca && nova.troca.iniciadaEm !== assinatura.troca?.iniciadaEm);

  async function trocar() {
    if (enviando) return;
    setErro('');
    setEnviando(true);
    let texto = 'A API não confirmou a troca: a forma de pagamento de antes continua na tela.';
    try {
      const nova = await api.trocarFormaDePagamento(token, escolha);
      if (trocou(nova)) { aoTrocar(nova, true); return; }
      void recarregar();
    } catch (falha) {
      if (expirou(falha)) { sair('expirou'); return; }
      // A resposta pode ter se perdido depois da troca: a conta de agora decide, sem sair sozinha para a página do cartão.
      const agora = (await recarregar())?.assinatura;
      if (agora && agora.situacao !== 'cancelada' && trocou(agora)) { aoTrocar(agora, false); return; }
      texto = motivoDa(falha);
    }
    setErro(texto);
    setEnviando(false);
  }

  const titulo = `${id}-titulo`;
  return (
    <CaixaDoDialogo etapa="trocar" titulo={titulo} quemPediu={quemPediu} fechar={() => { if (!enviando) fechar(); }}>
      <div className="dialogo-da-assinatura">
        <div>
          <h2 id={titulo}>Trocar forma de pagamento</h2>
          <p className="dialogo-baixar-texto">Hoje: {formaNaFrase(assinatura).replace(/^o /, '')}. O plano e o valor não mudam.</p>
        </div>
        <fieldset className="formas-de-pagamento">
          <legend className="visualmente-oculto">Forma de pagamento nova</legend>
          {opcoes.map(({ forma, nome, descricao }) => (
            <label key={forma} className={`forma-de-pagamento${escolha === forma ? ' escolhida' : ''}`}>
              <input type="radio" name={`${id}-forma`} value={forma} checked={escolha === forma} onChange={() => { if (!enviando) setEscolha(forma); }} />
              <span className="forma-nome">{nome}</span>
              <span className="forma-descricao">{descricao}</span>
            </label>
          ))}
        </fieldset>
        <div className="o-que-acontece" role="status">
          <strong>O que acontece ao trocar para {escolha === 'pix' ? 'o Pix' : noCartao ? 'outro cartão' : 'o cartão'}</strong>
          <ul className="lista-do-dialogo">
            {(escolha === 'pix' ? aoTrocarParaPix(assinatura, valor) : aoTrocarParaCartao(assinatura, valor)).map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="dialogo-baixar-acoes">
          <button type="button" className="botao botao-fantasma" aria-disabled={enviando} onClick={() => { if (!enviando) fechar(); }}>{noCartao ? 'Manter o cartão' : 'Manter o Pix'}</button>
          <button type="button" className="botao botao-primario" aria-disabled={enviando} onClick={() => void trocar()}>
            {enviando ? 'Trocando…' : escolha === 'pix' ? 'Trocar para o Pix' : 'Informar o cartão no Asaas'}
          </button>
        </div>
        <p className="dialogo-baixar-nota">{escolha === 'pix' ? 'Você pode voltar ao cartão quando quiser.' : noCartao ? 'Você pode trocar de novo quando quiser.' : 'Você pode voltar ao Pix quando quiser.'}</p>
      </div>
    </CaixaDoDialogo>
  );
}
