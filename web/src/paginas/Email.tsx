import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { EnvioDeEmail, EstadoDoEmail, SituacaoDoEnvio } from '../api/tipos';
import { Pagina } from '../componentes/Pagina';
import { Selo } from '../componentes/Selo';
import { Topo } from '../componentes/Topo';
import { formatar } from '../formatar';
import { useSessao } from '../sessao';
import './Pagamentos.css';
import './Email.css';

/** Quantos envios por página. */
export const ENVIOS_POR_PAGINA = 20;

/** O que cada envio é (TiposDeEmailV1); o tipo desconhecido fica como veio. */
const NOME_DO_TIPO: Record<string, string> = {
  adesao: 'Entrada na empresa',
  cadastro: 'Link do teste',
  link: 'Definir a senha',
  compra: 'Compra aprovada',
  'compra-suporte': 'Compra sem ativação',
  'renovacao-antes': 'Renovação, antes de vencer',
  'renovacao-vencimento': 'Renovação, no vencimento',
  'renovacao-fim': 'Renovação, último dia',
  'cartao-recusado': 'Cartão recusado',
  cancelamento: 'Cancelamento',
  'forma-trocada': 'Forma de pagamento trocada',
  teste: 'Teste de envio',
};
const nomeDoTipo = (tipo: string) => NOME_DO_TIPO[tipo] ?? tipo;

/** "em 22/12 às 10:58" — o dia só quando não é hoje. */
function quando(iso: string, agora = new Date()): string {
  const [dia, hora] = formatar.momento(iso, agora).split(' ');
  return new Date(iso).toDateString() === agora.toDateString() ? `às ${hora}` : `em ${dia} às ${hora}`;
}

/** A situação de um envio: a falha que a API ainda vai repetir sozinha não pede nada ao admin. */
function SituacaoDoEmail({ envio }: { envio: EnvioDeEmail }) {
  if (envio.situacao === 'enviado') return <Selo variante="sucesso" ponto>Enviado</Selo>;
  if (envio.situacao === 'pendente') return <Selo variante="info" ponto>Na fila</Selo>;
  return (
    <span className="situacao-do-envio">
      {envio.proximaTentativaEm
        ? <Selo variante="aviso" ponto>Nova tentativa {quando(envio.proximaTentativaEm)}</Selo>
        : <Selo variante="marca" ponto>Falhou</Selo>}
      {envio.erro && <small>{envio.erro}</small>}
    </span>
  );
}

function ResultadoDoTeste({ teste }: { teste: EnvioDeEmail }) {
  if (teste.situacao === 'enviado') {
    return <p className="aviso sucesso resultado-do-teste" role="status">Último teste: entregue ao servidor em {formatar.momento(teste.enviadoEm).replace(' ', ' às ')}.</p>;
  }
  if (teste.situacao === 'pendente') return <p className="aviso resultado-do-teste" role="status">Último teste: ainda sem resultado.</p>;
  return (
    <p className="resultado-do-teste teste-com-falha" role="alert">
      <strong>Último teste: falhou em {formatar.momento(teste.ultimaTentativaEm ?? teste.criadoEm).replace(' ', ' às ')}.</strong> {teste.erro || 'O servidor não disse o motivo.'}
    </p>
  );
}

/**
 * O envio de e-mail (assinaturas-e-leads, item 8, /email, só do admin): se está configurado — NUNCA os valores —, o e-mail de teste
 * com o resultado ou o motivo da falha, os últimos envios e o reenvio do que não chegou, que gera um link novo.
 */
export function Email() {
  const { sessao, sair } = useSessao();
  const token = sessao!.token;
  const [estado, setEstado] = useState<EstadoDoEmail | null>(null);
  const [situacao, setSituacao] = useState<SituacaoDoEnvio | ''>('');
  const [pagina, setPagina] = useState(1);
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState('');
  const [erroDoTeste, setErroDoTeste] = useState('');
  const [pedirEndereco, setPedirEndereco] = useState(false);
  const [endereco, setEndereco] = useState('');
  const [aviso, setAviso] = useState('');
  const [erroDoReenvio, setErroDoReenvio] = useState('');
  const [ocupado, setOcupado] = useState<'teste' | number | null>(null);

  const venceu = useCallback((falha: unknown) => {
    if (!(falha instanceof ErroDaApi) || falha.status !== 401) return false;
    sair('expirou');
    return true;
  }, [sair]);

  useEffect(() => {
    let atual = true;
    api.estadoDoEmail(token, situacao, pagina, ENVIOS_POR_PAGINA)
      .then((lido) => { if (atual) { setEstado(lido); setErro(''); } })
      .catch((falha) => { if (atual && !venceu(falha)) { setEstado(null); setErro(mensagemDaFalha(falha)); } });
    return () => { atual = false; };
  }, [token, situacao, pagina, versao, venceu]);

  async function testar(evento: FormEvent) {
    evento.preventDefault();
    setErroDoTeste(''); setAviso(''); setOcupado('teste');
    try {
      const teste = await api.testarEmail(token, pedirEndereco ? endereco.trim() : undefined);
      setEstado((antes) => antes && { ...antes, ultimoTeste: teste });
      setVersao((n) => n + 1);
    } catch (falha) {
      if (venceu(falha)) return;
      setErroDoTeste(mensagemDaFalha(falha));
      // O admin sem e-mail cadastrado (o semeado): a API pede um endereço, e o campo aparece.
      if (falha instanceof ErroDaApi && falha.status === 400) setPedirEndereco(true);
    } finally {
      setOcupado(null);
    }
  }

  async function reenviar(envio: EnvioDeEmail) {
    setAviso(''); setErroDoReenvio(''); setOcupado(envio.id);
    try {
      const novo = await api.reenviarEmail(token, envio.id);
      if (novo.situacao === 'enviado') setAviso(`E-mail reenviado para ${novo.para}.`);
      else if (novo.situacao === 'pendente') setAviso(`O reenvio para ${novo.para} está na fila.`);
      else setErroDoReenvio(`O reenvio para ${novo.para} falhou. ${novo.erro ?? ''}`.trim());
      setVersao((n) => n + 1);
    } catch (falha) {
      if (venceu(falha)) return;
      setErroDoReenvio(mensagemDaFalha(falha));
      // O 409 diz que a lista envelheceu: já enviado, em andamento ou com um envio mais novo.
      if (falha instanceof ErroDaApi && falha.status === 409) setVersao((n) => n + 1);
    } finally {
      setOcupado(null);
    }
  }

  const configuracao = estado?.configuracao;
  const envios = estado?.envios;
  // Sem a leitura (carregando ou com erro) não se sabe quantas são: a frase das falhas só aparece com ela.
  const falhas = estado?.falhasSemNovaTentativa;
  const totalDePaginas = envios ? Math.max(1, Math.ceil(envios.total / envios.tamanho)) : 1;
  // Sem usuário e senha o envio ainda pode estar pronto (o servidor sem autenticação): aí a falta não é um alerta.
  const parte = (rotulo: string, pronta: boolean, plural = false) => (
    <>
      <dt>{rotulo}</dt>
      <dd><Selo variante={pronta ? 'sucesso' : configuracao?.pronta ? 'neutro' : 'aviso'}>{pronta ? '' : 'não '}configurado{plural ? 's' : ''}</Selo></dd>
    </>
  );

  return (
    <div className="pagina pagina-do-email">
      <Topo secao="e-mail" />
      <Pagina rotulo="Administração" titulo="E-mail" subtitulo="Se o envio está funcionando e o que não chegou.">
        {erro && (
          <div className="falha-do-email">
            <p className="erro" role="alert">{erro}</p>
            <button className="botao botao-fantasma botao-pequeno" type="button" onClick={() => { setErro(''); setVersao((n) => n + 1); }}>Tentar de novo</button>
          </div>
        )}

        <div className="pagamentos-cartoes">
          <section className="cartao pagamentos-cartao" aria-labelledby="titulo-configuracao">
            <header className="pagamentos-cartao-topo">
              <h2 id="titulo-configuracao">Configuração</h2>
              {configuracao && <Selo variante={configuracao.pronta ? 'sucesso' : 'marca'} ponto>{configuracao.pronta ? 'Pronta para enviar' : 'Não envia'}</Selo>}
            </header>
            {!configuracao ? (
              erro ? <p className="pagamentos-nota">Não foi possível ler a configuração.</p> : <p className="carregando" role="status">Carregando…</p>
            ) : (
              <>
                <dl className="dados-do-ambiente dados-do-email">
                  {parte('Servidor SMTP', configuracao.servidor)}
                  {parte('Usuário e senha', configuracao.credenciais, true)}
                  {parte('Remetente', configuracao.remetente)}
                  {parte('Endereço do site', configuracao.site)}
                </dl>
                {configuracao.faltas.length > 0 && (
                  <ul className="faltas-do-email" aria-label="O que falta para enviar">
                    {configuracao.faltas.map((f) => <li key={f}>{f}</li>)}
                  </ul>
                )}
                <p className="pagamentos-nota">Os valores ficam no App Service e não aparecem aqui.</p>
              </>
            )}
          </section>

          <section className="cartao pagamentos-cartao" aria-labelledby="titulo-teste">
            <form className="teste-de-envio" onSubmit={(e) => void testar(e)}>
              <header className="pagamentos-cartao-topo">
                <h2 id="titulo-teste">Teste de envio</h2>
                <button className="botao botao-primario" type="submit" disabled={!estado || ocupado !== null}>
                  {ocupado === 'teste' ? 'Enviando…' : 'Enviar e-mail de teste'}
                </button>
              </header>
              <p className="pagamentos-nota">{pedirEndereco ? 'O seu usuário não tem e-mail: diga para onde mandar o teste.' : 'A mensagem vai para o seu próprio e-mail de administrador.'}</p>
              {pedirEndereco && (
                <label>
                  E-mail para receber o teste
                  <input type="email" required maxLength={200} value={endereco} onChange={(e) => setEndereco(e.target.value)} />
                </label>
              )}
              {erroDoTeste && <p className="erro" role="alert">{erroDoTeste}</p>}
              {estado && (estado.ultimoTeste ? <ResultadoDoTeste teste={estado.ultimoTeste} /> : <p className="pagamentos-nota">Nenhum teste enviado ainda.</p>)}
              <p className="pagamentos-nota">Quando falha, o motivo aparece aqui, por exemplo: o servidor recusou o usuário ou a senha.</p>
            </form>
          </section>
        </div>

        <section className="cartao cartao-de-tabela" aria-labelledby="titulo-envios">
          <header className="pagamentos-tabela-topo">
            <div>
              <h2 id="titulo-envios">Últimos envios</h2>
              {falhas !== undefined && (
                <p className="pagamentos-nota">
                  {falhas === 0 ? 'Nenhuma falha precisa de atenção.' : `${falhas} ${falhas === 1 ? 'falha precisa' : 'falhas precisam'} de atenção. Reenviar gera um link novo.`}
                </p>
              )}
            </div>
            <select aria-label="Filtrar por situação" value={situacao} onChange={(e) => { setPagina(1); setSituacao(e.target.value as SituacaoDoEnvio | ''); }}>
              <option value="">Todas as situações</option>
              <option value="enviado">Enviados</option>
              <option value="falhou">Falhas</option>
              <option value="pendente">Na fila</option>
            </select>
          </header>
          {aviso && <p className="aviso sucesso aviso-do-email" role="status">{aviso}</p>}
          {erroDoReenvio && <p className="erro aviso-do-email" role="alert">{erroDoReenvio}</p>}
          {!envios ? (
            erro ? <p className="vazio">Não foi possível ler os envios.</p> : <p className="carregando" role="status">Carregando os envios…</p>
          ) : envios.total === 0 ? (
            <p className="vazio">{situacao ? 'Nenhum envio nesta situação.' : 'Nenhum e-mail enviado ainda.'}</p>
          ) : (
            <>
              <div className="tabela-rolavel-simples" role="region" aria-label="Tabela dos últimos envios" tabIndex={0}>
                <table className="tabela tabela-do-cartao tabela-dos-envios">
                  <thead><tr><th>Quando</th><th>Para</th><th>Tipo</th><th>Situação</th><th>Tentativas</th><th><span className="visualmente-oculto">Ações</span></th></tr></thead>
                  <tbody>
                    {envios.itens.map((e) => (
                      <tr key={e.id}>
                        <td className="quando-do-envio">{formatar.momento(e.criadoEm)}</td>
                        <td className="para-do-envio">{e.para}</td>
                        <td className="tipo-do-envio">{nomeDoTipo(e.tipo)}</td>
                        <td className="resultado-do-envio"><SituacaoDoEmail envio={e} /></td>
                        <td className="tentativas-do-envio">{e.tentativas}</td>
                        <td className="acao-do-envio">
                          {e.situacao === 'falhou' && !e.proximaTentativaEm && e.tipo !== 'teste' && (
                            <button className="botao botao-fantasma botao-pequeno" type="button" disabled={ocupado !== null}
                              aria-label={`Reenviar ${nomeDoTipo(e.tipo).toLowerCase()} para ${e.para}`} onClick={() => void reenviar(e)}>
                              {ocupado === e.id ? 'Reenviando…' : 'Reenviar'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {envios.total > envios.tamanho && (
                <div className="paginacao">
                  <button className="botao botao-fantasma" type="button" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</button>
                  <span>Página {pagina} de {totalDePaginas} · {formatar.inteiro(envios.total)} envios</span>
                  <button className="botao botao-fantasma" type="button" disabled={pagina >= totalDePaginas} onClick={() => setPagina(pagina + 1)}>Próxima</button>
                </div>
              )}
            </>
          )}
        </section>
      </Pagina>
    </div>
  );
}
