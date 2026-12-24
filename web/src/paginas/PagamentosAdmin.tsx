import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { AmbienteDoGateway, AssinaturaDoAdmin, ChavePix, CompraDoAdmin, CompradorSemPeriodo, SituacaoDaCompra } from '../api/tipos';
import { BotaoCopiar } from '../componentes/BotaoCopiar';
import { Pagina } from '../componentes/Pagina';
import { Selo, type VarianteDoSelo } from '../componentes/Selo';
import { Topo } from '../componentes/Topo';
import { formatar } from '../formatar';
import { comRetorno } from '../navegacao';
import { NOME_DA_FORMA, NOME_DA_SITUACAO } from '../pagamentos';
import { NOME_DO_PLANO, precoCompleto, proEsperaDecisao } from '../planos';
import { useSessao } from '../sessao';
import './Pagamentos.css';

const NOME_DO_MODO: Record<AmbienteDoGateway['modo'], string> = { simulado: 'Simulado', sandbox: 'Sandbox', producao: 'Produção' };
const VARIANTE_DO_MODO: Record<AmbienteDoGateway['modo'], VarianteDoSelo> = { simulado: 'neutro', sandbox: 'info', producao: 'marca' };
const VARIANTE_DA_SITUACAO: Record<SituacaoDaCompra, VarianteDoSelo> = {
  pendente: 'aviso', paga: 'sucesso', vencida: 'neutro', estornada: 'marca', cancelada: 'neutro',
};
/** A situação da chave Pix no Asaas, em português; a desconhecida fica como veio. */
const SITUACAO_DA_CHAVE: Record<string, string> = {
  ACTIVE: 'Ativa', AWAITING_ACTIVATION: 'Aguardando ativação', AWAITING_ACCOUNT_ACTIVATION: 'Aguardando a conta',
  AWAITING_DELETION: 'Em exclusão', DELETED: 'Excluída', ERROR: 'Erro',
};

/** A `ativa` da lista do admin já venceu e está na tolerância: o acesso continua por enquanto. */
const SITUACAO_DA_ASSINATURA: Record<AssinaturaDoAdmin['situacao'], { rotulo: string; variante: VarianteDoSelo }> = {
  ativa: { rotulo: 'Em atraso, na tolerância', variante: 'aviso' },
  vencida: { rotulo: 'Em atraso, sem acesso', variante: 'marca' },
  cancelada: { rotulo: 'Cancelada', variante: 'neutro' },
};

/** A validade se decide na licença do usuário, e o plano, na aba Planos: o voltar de lá traz a Pagamentos. */
const licencaDe = (usuarioId: number) => comRetorno(`/usuarios?licenca=${usuarioId}`, '/pagamentos');

/**
 * O que ainda falta para a compra anterior sair da lista: no Básico, só a validade; no Pro, a validade e o plano. Quem já tem o
 * plano decidido só está na lista pela validade. `comValidade` nulo: a leitura dos usuários falhou, e a validade do Pro não é sabida.
 */
function faltaDecidir({ usuario }: CompradorSemPeriodo, comValidade: ReadonlySet<number> | null): string {
  if (!proEsperaDecisao(usuario)) return 'Falta a validade';
  if (usuario.pagoAte || comValidade?.has(usuario.id)) return 'Falta o plano';
  return comValidade ? 'Faltam a validade e o plano' : 'Falta o plano; confira também a validade';
}

/**
 * (pagamento-asaas, item 2) A aba Pagamentos do admin (/pagamentos): o ambiente do gateway — o modo (simulado, sandbox ou
 * produção), a URL em uso e se a chave de API e o token do webhook estão configurados, NUNCA os valores —, as chaves Pix
 * da conta Asaas (listar e criar a aleatória, EVP, de que o Pix depende) e as compras recentes; no sandbox, cada compra
 * pendente tem o "Simular pagamento", que confirma a cobrança no Asaas — o efeito na conta chega pelo webhook.
 * (assinaturas-e-leads, item 8) A compra paga que não ativou a conta fica destacada; as assinaturas em atraso ou canceladas e as
 * compras de antes de a validade ser gravada, que esperam a decisão do admin, têm cada uma a sua tabela.
 */
export function PagamentosAdmin() {
  const { sessao, sair } = useSessao();
  const token = sessao!.token;
  const [ambiente, setAmbiente] = useState<AmbienteDoGateway | null>(null);
  const [chaves, setChaves] = useState<ChavePix[] | null>(null);
  const [erroDasChaves, setErroDasChaves] = useState('');
  const [compras, setCompras] = useState<CompraDoAdmin[] | null>(null);
  const [assinaturas, setAssinaturas] = useState<AssinaturaDoAdmin[] | null>(null);
  const [semPeriodo, setSemPeriodo] = useState<CompradorSemPeriodo[] | null>(null);
  /** Os usuários com a validade já definida pelo admin; nulo sem a leitura. */
  const [comValidade, setComValidade] = useState<ReadonlySet<number> | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null);

  const tratar = useCallback((falha: unknown) => {
    if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
    else setErro(mensagemDaFalha(falha));
  }, [sair]);

  const lerCompras = useCallback(() => Promise.all([
    api.comprasDoAdmin(token).then(setCompras).catch(tratar),
    api.assinaturasDoAdmin(token).then(setAssinaturas).catch(tratar),
    api.compradoresSemPeriodo(token).then(async (lista) => {
      // Só o Pro à espera do plano pode já ter a validade: sem nenhum, a lista de usuários nem é pedida.
      const usuarios = lista.some((c) => proEsperaDecisao(c.usuario)) ? await api.usuarios(token).catch((falha) => { tratar(falha); return null; }) : null;
      setComValidade(usuarios && new Set(usuarios.filter((u) => u.licenca?.definidaPeloAdmin).map((u) => u.id)));
      setSemPeriodo(lista);
    }).catch(tratar),
  ]), [token, tratar]);

  useEffect(() => {
    api.ambienteDoGateway(token).then((a) => {
      setAmbiente(a);
      // Sem a chave, o gateway não responde (503): as chaves Pix nem são pedidas.
      if (a.modo === 'simulado') { setChaves([]); return; }
      api.chavesPix(token).then(setChaves).catch((falha) => {
        if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
        else { setChaves([]); setErroDasChaves(mensagemDaFalha(falha)); }
      });
    }).catch(tratar);
    void lerCompras();
  }, [token, tratar, lerCompras, sair]);

  async function criarChave() {
    setErro(''); setErroDasChaves(''); setAviso('');
    setOcupado('chave');
    try {
      const nova = await api.criarChavePix(token);
      setChaves((atuais) => [nova, ...(atuais ?? []).filter((c) => c.id !== nova.id)]);
      setAviso(`Chave Pix aleatória criada (${SITUACAO_DA_CHAVE[nova.situacao] ?? nova.situacao}). O Asaas pede 1 minuto entre uma criação e outra.`);
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.status === 401) sair('expirou');
      else setErroDasChaves(mensagemDaFalha(falha));
    } finally {
      setOcupado(null);
    }
  }

  async function simular(compra: CompraDoAdmin) {
    setErro(''); setAviso('');
    setOcupado(compra.codigo);
    try {
      const simulacao = await api.simularPagamento(token, compra.codigo);
      setAviso(`Pagamento simulado no sandbox: a cobrança ${simulacao.cobranca} está ${simulacao.situacaoNoGateway} no Asaas. A compra passa a paga quando o webhook chegar — use Atualizar.`);
      await lerCompras();
    } catch (falha) {
      tratar(falha);
    } finally {
      setOcupado(null);
    }
  }

  const sandbox = ambiente?.modo === 'sandbox';
  const semAtivacao = compras?.filter((c) => c.situacao === 'paga' && c.ativacao === 'sem-ativacao').length ?? 0;
  const subtitulo = ambiente ? `Asaas · ${NOME_DO_MODO[ambiente.modo]}${compras ? ` · ${compras.length} ${compras.length === 1 ? 'compra' : 'compras'}` : ''}` : undefined;

  return (
    <div className="pagina">
      <Topo secao="pagamentos" />
      <Pagina rotulo="Administração" titulo="Pagamentos" subtitulo={subtitulo} emLinha>
        {erro && <p className="erro" role="alert">{erro}</p>}
        {aviso && <p className="aviso sucesso pagamentos-aviso" role="status">{aviso}</p>}

        <div className="pagamentos-cartoes">
          <section className="cartao pagamentos-cartao" aria-labelledby="titulo-ambiente">
            <header className="pagamentos-cartao-topo">
              <h2 id="titulo-ambiente">Ambiente do gateway</h2>
              {ambiente && <Selo variante={VARIANTE_DO_MODO[ambiente.modo]} ponto>{NOME_DO_MODO[ambiente.modo]}</Selo>}
            </header>
            {!ambiente ? (!erro && <p className="carregando" role="status">Carregando…</p>) : (
              <>
                <dl className="dados-do-ambiente">
                  <dt>URL em uso</dt>
                  <dd><code>{ambiente.baseUrl}</code></dd>
                  <dt>Chave de API</dt>
                  <dd>{ambiente.chaveConfigurada ? <Selo variante="sucesso">configurada</Selo> : <Selo variante="aviso">não configurada</Selo>}</dd>
                  <dt>Token do webhook</dt>
                  <dd>{ambiente.webhookConfigurado ? <Selo variante="sucesso">configurado</Selo> : <Selo variante="aviso">não configurado</Selo>}</dd>
                  <dt>Webhook</dt>
                  <dd><code>{ambiente.rotaDoWebhook}</code></dd>
                  <dt>Formas</dt>
                  <dd>{ambiente.formas.map((f) => NOME_DA_FORMA[f] ?? f).join(', ') || '—'}</dd>
                  <dt>Vencimento</dt>
                  <dd>{ambiente.diasDeVencimento} {ambiente.diasDeVencimento === 1 ? 'dia' : 'dias'} após a compra</dd>
                </dl>
                <p className="pagamentos-nota">
                  {ambiente.modo === 'simulado'
                    ? 'Sem a chave de API, o checkout é simulado: nada é cobrado. A chave e o token são segredos do App Service, nunca exibidos aqui.'
                    : 'A chave de API e o token do webhook são segredos do App Service: esta tela mostra só se estão configurados.'}
                </p>
              </>
            )}
          </section>

          <section className="cartao pagamentos-cartao" aria-labelledby="titulo-chaves">
            <header className="pagamentos-cartao-topo">
              <h2 id="titulo-chaves">Chaves Pix</h2>
              <button className="botao botao-primario" type="button" onClick={() => void criarChave()}
                disabled={!ambiente || ambiente.modo === 'simulado' || ocupado !== null}>
                {ocupado === 'chave' ? 'Criando…' : 'Criar chave aleatória'}
              </button>
            </header>
            <p className="pagamentos-nota">O Pix do checkout depende de uma chave ativa na conta Asaas. A aleatória (EVP) não expõe CPF, CNPJ, e-mail nem telefone.</p>
            {erroDasChaves && <p className="erro" role="alert">{erroDasChaves}</p>}
            {ambiente?.modo === 'simulado' ? (
              <p className="vazio">Configure a chave de API do Asaas para listar e criar as chaves Pix.</p>
            ) : !chaves ? (
              <p className="carregando" role="status">Carregando…</p>
            ) : chaves.length === 0 ? (
              !erroDasChaves && <p className="vazio">Nenhuma chave Pix na conta. Crie a aleatória para receber pelo Pix.</p>
            ) : (
              <ul className="lista-de-chaves" aria-label="Chaves Pix da conta">
                {chaves.map((c) => (
                  <li key={c.id}>
                    <span className="chave-pix"><code>{c.chave}</code><BotaoCopiar texto={c.chave} rotulo={`Copiar a chave ${c.chave}`} /></span>
                    <span className="chave-detalhes">
                      <Selo>{c.tipo}</Selo>
                      <Selo variante={c.situacao === 'ACTIVE' ? 'sucesso' : 'aviso'} ponto>{SITUACAO_DA_CHAVE[c.situacao] ?? c.situacao}</Selo>
                      {c.criadaEm && <small>{formatar.dataHora(c.criadaEm)}</small>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="cartao cartao-de-tabela" aria-labelledby="titulo-compras">
          <header className="pagamentos-tabela-topo">
            <div>
              <h2 id="titulo-compras">Cobranças recentes</h2>
              <p className="pagamentos-nota">
                {sandbox ? 'No sandbox, "Simular pagamento" confirma a cobrança no Asaas; a conta é ativada pelo webhook, como num pagamento real.'
                  : ambiente?.modo === 'producao' ? 'Em produção o pagamento é real: não há simulação.'
                  : 'As últimas 100 compras pelo Asaas, da mais nova.'}
              </p>
            </div>
            <button className="botao botao-fantasma" type="button" onClick={() => { setAviso(''); void lerCompras(); }} disabled={ocupado !== null}>Atualizar</button>
          </header>
          {semAtivacao > 0 && (
            <p className="pagamentos-alerta" role="status">
              <strong>{semAtivacao === 1 ? '1 compra paga não ativou a conta.' : `${semAtivacao} compras pagas não ativaram a conta.`}</strong>{' '}
              Acontece com a conta de empresa ou de admin, a bloqueada e a de licença revogada. Confira a conta em Usuários e acerte o acesso ou o estorno com quem comprou.
            </p>
          )}
          {!compras ? (
            !erro && <p className="carregando" role="status">Carregando…</p>
          ) : compras.length === 0 ? (
            <p className="vazio">Nenhuma compra pelo Asaas ainda.</p>
          ) : (
            <div className="tabela-rolavel-simples">
              <table className="tabela tabela-do-cartao tabela-das-compras">
                <thead><tr><th>Criada</th><th>Comprador</th><th>Plano</th><th>Valor</th><th>Forma</th><th>Situação</th><th>Cobrança</th></tr></thead>
                <tbody>
                  {compras.map((c) => (
                    <tr key={c.codigo} className={c.situacao === 'paga' && c.ativacao === 'sem-ativacao' ? 'compra-sem-ativacao' : undefined}>
                      <td className="pagamentos-data">{formatar.dataHora(c.criadaEm)}</td>
                      <td><span className="nome-e-login"><strong>{c.nome || '—'}</strong><small>{c.email}</small></span></td>
                      <td className="pagamentos-sem-quebra">{NOME_DO_PLANO[c.plano] ?? c.plano} {c.periodicidade}</td>
                      <td className="pagamentos-sem-quebra">{precoCompleto(c.valor)}</td>
                      <td>{NOME_DA_FORMA[c.forma] ?? c.forma}</td>
                      {/* (item 3) A ação do sandbox mora com a situação que ela muda: com os dados reais, uma coluna só para ela
                          passava da largura do cartão a 1440 px e cortava o botão. */}
                      <td>
                        <span className="situacao-e-acao">
                          <Selo variante={VARIANTE_DA_SITUACAO[c.situacao] ?? 'neutro'} ponto>{NOME_DA_SITUACAO[c.situacao] ?? c.situacao}</Selo>
                          {c.situacao === 'paga' && c.ativacao === 'sem-ativacao' && <Selo variante="marca">Sem ativação</Selo>}
                          {sandbox && c.situacao === 'pendente' && (
                            <button className="botao botao-fantasma botao-pequeno" type="button" disabled={ocupado !== null}
                              aria-label={`Simular pagamento da compra de ${c.email}`} onClick={() => void simular(c)}>
                              {ocupado === c.codigo ? 'Simulando…' : 'Simular pagamento'}
                            </button>
                          )}
                        </span>
                      </td>
                      <td><code className="pagamentos-cobranca">{c.cobranca}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="cartao cartao-de-tabela" aria-labelledby="titulo-assinaturas">
          <header className="pagamentos-tabela-topo">
            <div>
              <h2 id="titulo-assinaturas">Assinaturas em atraso ou canceladas</h2>
              <p className="pagamentos-nota">As que estão em dia não aparecem. Na tolerância o acesso continua, e na cancelada ele vai até a data paga.</p>
            </div>
          </header>
          {!assinaturas ? (
            !erro && <p className="carregando" role="status">Carregando…</p>
          ) : assinaturas.length === 0 ? (
            <p className="vazio">Nenhuma assinatura em atraso ou cancelada.</p>
          ) : (
            <div className="tabela-rolavel-simples" role="region" aria-label="Tabela das assinaturas em atraso ou canceladas" tabIndex={0}>
              <table className="tabela tabela-do-cartao tabela-das-compras">
                <thead><tr><th>Assinante</th><th>Plano</th><th>Valor</th><th>Forma</th><th>Situação</th><th>Pago até</th></tr></thead>
                <tbody>
                  {assinaturas.map((a) => (
                    <tr key={a.usuarioId}>
                      <td><span className="nome-e-login"><strong>{a.nome || '—'}</strong><small>{a.email}</small></span></td>
                      <td className="pagamentos-sem-quebra">{NOME_DO_PLANO[a.plano] ?? a.plano} {a.periodicidade}</td>
                      <td className="pagamentos-sem-quebra">{precoCompleto(a.valor)}</td>
                      <td>{a.forma ? NOME_DA_FORMA[a.forma] ?? a.forma : '—'}</td>
                      <td>
                        <span className="situacao-e-acao">
                          <Selo variante={SITUACAO_DA_ASSINATURA[a.situacao]?.variante ?? 'neutro'} ponto>{SITUACAO_DA_ASSINATURA[a.situacao]?.rotulo ?? a.situacao}</Selo>
                          {a.canceladaEm && <small className="pagamentos-detalhe">em {formatar.dataLocal(a.canceladaEm)}{a.canceladaPor ? `, por ${a.canceladaPor}` : ''}</small>}
                        </span>
                      </td>
                      <td className="pagamentos-data">{formatar.data(a.acessoAte)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="cartao cartao-de-tabela" aria-labelledby="titulo-sem-validade">
          <header className="pagamentos-tabela-topo">
            <div>
              <h2 id="titulo-sem-validade">Compras anteriores, sem validade definida</h2>
              <p className="pagamentos-nota">Pagas antes de a validade ser gravada: o acesso continua como estava até você decidir. No Básico, decida a validade; no Pro, a validade e o plano.</p>
            </div>
          </header>
          {!semPeriodo ? (
            !erro && <p className="carregando" role="status">Carregando…</p>
          ) : semPeriodo.length === 0 ? (
            <p className="vazio">Nenhuma compra anterior espera a sua decisão.</p>
          ) : (
            <div className="tabela-rolavel-simples" role="region" aria-label="Tabela das compras sem validade definida" tabIndex={0}>
              <table className="tabela tabela-do-cartao tabela-das-compras">
                <thead><tr><th>Comprador</th><th>Plano atual</th><th>Última compra</th><th>Período das compras iria até</th><th>Decidir</th></tr></thead>
                <tbody>
                  {semPeriodo.map((comprador) => {
                    const { usuario, compras: pagas, periodoEstimadoAte } = comprador;
                    const verbo = proEsperaDecisao(usuario) ? 'Decidir' : 'Mudar';
                    return (
                      <tr key={usuario.id}>
                        <td>
                          <span className="nome-e-login">
                            <strong>{usuario.nome || usuario.login}</strong><small>{usuario.login}</small>
                            <span className="falta-decidir">{faltaDecidir(comprador, comValidade)}</span>
                          </span>
                        </td>
                        <td className="pagamentos-sem-quebra">{NOME_DO_PLANO[usuario.plano] ?? usuario.plano}</td>
                        <td>
                          {pagas.length === 0 ? 'sem registro no Asaas' : (
                            <span className="nome-e-login">
                              <span>{NOME_DO_PLANO[pagas[0].plano] ?? pagas[0].plano} {pagas[0].periodicidade} · {precoCompleto(pagas[0].valor)}</span>
                              <small>paga em {formatar.data(pagas[0].pagaEm)}{pagas.length > 1 ? ` · ${pagas.length} compras` : ''}</small>
                            </span>
                          )}
                        </td>
                        <td className="pagamentos-data">{formatar.data(periodoEstimadoAte)}</td>
                        <td>
                          <span className="acoes-da-decisao">
                            <Link className="botao botao-fantasma botao-pequeno" to={licencaDe(usuario.id)} aria-label={`Definir a validade de ${usuario.login}`}>Definir validade</Link>
                            <Link className="link" to={comRetorno('/planos', '/pagamentos')} aria-label={`${verbo} o plano de ${usuario.login}`}>{verbo} o plano</Link>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </Pagina>
    </div>
  );
}
