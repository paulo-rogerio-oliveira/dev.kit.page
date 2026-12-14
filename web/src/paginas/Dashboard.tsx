import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ErroDaApi } from '../api/cliente';
import type { ColaboradorResumo, EventoDoLog, Filtro, Harness, MaquinaResumo, Pagina, QualidadeResposta, UtilidadeResposta } from '../api/tipos';
import { salvarArquivo } from '../arquivos';
import { ExcecoesNaoClassificadas } from '../componentes/ExcecoesNaoClassificadas';
import { CartoesDoFluxo } from '../componentes/CartoesDoFluxo';
import { BarrasHorizontais, Kpi } from '../componentes/Graficos';
import { PainelDeUtilidade } from '../componentes/PainelDeUtilidade';
import { PedidosDeDemonstracao } from '../componentes/PedidosDeDemonstracao';
import { RoiPorWorkItem } from '../componentes/RoiPorWorkItem';
import { Topo } from '../componentes/Topo';
import { formatar, ultimosDias } from '../formatar';
import { papelDa, useSessao } from '../sessao';

/** Os períodos oferecidos no filtro. */
export const PERIODOS = [7, 30, 90] as const;

/** Os harnesses do filtro (o provedor cognitivo que rodou o turno), na ordem da tela — o Codex entrou na versão 5. */
export const HARNESSES: { valor: Harness; rotulo: string }[] = [
  { valor: 'claude', rotulo: 'Claude' },
  { valor: 'kiro', rotulo: 'Kiro CLI' },
  { valor: 'glm', rotulo: 'GLM' },
  { valor: 'codex', rotulo: 'Codex' },
];

/** Os tipos do recorte do log — as falhas primeiro, que é para elas que o recorte existe. */
export const TIPOS_DO_LOG = [
  'TurnoFalhou', 'ExcecaoNaoClassificada', 'TurnoExecutado', 'SessaoIniciada', 'FluxoExecutado', 'FerramentaAcionada', 'ComandoDelegado',
  'ArquivoAlterado', 'ObjetivoAvaliado', 'ObjetivoCumprido', 'ObjetivoRecusado', 'RoiCalculado', 'EntregaAvaliada', 'EntregaPronta',
  'RevisaoHumana', 'TokensConsumidos', 'CustoEstimado', 'AgenteTrocado', 'ComandoNegado', 'ImpasseDetectado', 'ImpasseResolvido', 'ArbitroAgiu',
  // US #687: os eventos do painel de utilidade.
  'SituacaoDaTask', 'PerguntaAoDev', 'FechamentoDaEntrega', 'AmostraDaMaquina', 'SugestaoDeImpacto', 'DesfechoDoTurno',
  // US #866: o tempo de vida das etapas e do fluxo (o valor é a duração em ms).
  'EtapaConcluida', 'FluxoConcluido',
] as const;

interface Dados {
  utilidade: UtilidadeResposta;
  qualidade: QualidadeResposta;
  eventos: Pagina<EventoDoLog>;
}

/** Uma opção do filtro: a máquina (admin) ou o colaborador (gestor) — o valor é o id interno da máquina. */
interface OpcaoDoFiltro {
  id: number;
  rotulo: string;
}

/**
 * O dashboard de uso por máquina: filtros (máquina e período) numa linha acima de tudo; o painel de UTILIDADE (US #687,
 * proposta admin-dashboard v008) — a saúde de agora, o resultado do período, os turnos por dia pelo desfecho e onde as
 * tasks travam —; os KPIs de QUALIDADE, as falhas por causa, o ROI por work item (US #387), as exceções não classificadas
 * com o trace e a reação (US #381), o log paginado (a ação de cada cartão da saúde o recorta) e os pedidos de
 * demonstração da landing (fora do filtro: não são telemetria). Um 401 da API (token vencido) encerra a sessão e volta
 * ao login.
 */
export function Dashboard() {
  const { sessao, sair } = useSessao();
  const token = sessao!.token;
  const ehAdmin = papelDa(sessao!) === 'admin';
  const [dias, setDias] = useState<number>(30);
  const [maquina, setMaquina] = useState<number | null>(null);
  const filtro = useMemo<Filtro>(() => ({ ...ultimosDias(dias), maquina }), [dias, maquina]);
  // O harness e o recorte do log não mudam os totais (que não têm sessão): valem para o log e as exceções — e o harness, para a adoção.
  const [harness, setHarness] = useState<Harness | null>(null);
  const [tipoDoLog, setTipoDoLog] = useState('');
  const [detalheDoLog, setDetalheDoLog] = useState('');
  const [detalheDigitado, setDetalheDigitado] = useState('');
  const recorte = useMemo(() => ({ tipo: tipoDoLog, detalhe: detalheDoLog, harness }), [tipoDoLog, detalheDoLog, harness]);
  const [pagina, setPagina] = useState(1);
  const [opcoes, setOpcoes] = useState<OpcaoDoFiltro[] | null>(null);
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);

  const tratar = useCallback((falha: unknown) => {
    if (falha instanceof ErroDaApi && falha.status === 401) {
      sair('expirou');
      return;
    }
    setErro(falha instanceof Error ? falha.message : 'Falha ao consultar a API.');
  }, [sair]);

  async function exportar() {
    setAviso('');
    try {
      salvarArquivo(await api.exportar(token, filtro, 'csv'));
      setAviso('Exportação baixada (CSV). O acesso fica registrado na trilha de auditoria.');
    } catch (falha) {
      tratar(falha);
    }
  }

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro('');
    // O filtro e o painel pertencem à mesma tentativa; falhas e respostas antigas não se misturam.
    const carregar: Promise<OpcaoDoFiltro[]> = ehAdmin
      ? api.maquinas(token).then((lista: MaquinaResumo[]) => lista.map((m) => ({ id: m.id, rotulo: `${m.apelido} (${formatar.versaoDoDevKit(m.versaoDevKit)})` })))
      : api.colaboradores(token).then((lista: ColaboradorResumo[]) => lista.map((c) => ({ id: c.maquinaId, rotulo: c.colaborador || c.apelido })));
    Promise.all([carregar, api.utilidade(token, filtro, harness), api.qualidade(token, filtro), api.eventos(token, filtro, pagina, 20, recorte)])
      .then(([lista, utilidade, qualidade, eventos]) => {
        if (!vivo) return;
        setOpcoes(lista);
        setDados({ utilidade, qualidade, eventos });
      })
      .catch((falha) => {
        if (!vivo) return;
        setDados(null);
        tratar(falha);
      })
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [token, ehAdmin, filtro, harness, pagina, recorte, tratar, tentativa]);

  const filtrandoOLog = Boolean(tipoDoLog || detalheDoLog || harness);

  /** A ação de um cartão da saúde: o log de eventos recortado pelo caso, e a tela vai até ele. */
  function filtrarLog(tipo: string, detalhe: string) {
    setPagina(1);
    setTipoDoLog(tipo);
    setDetalheDigitado(detalhe);
    setDetalheDoLog(detalhe);
    document.getElementById('titulo-eventos')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  const u = dados?.utilidade;
  const ql = dados?.qualidade;
  const totalDePaginas = dados ? Math.max(1, Math.ceil(dados.eventos.total / dados.eventos.tamanho)) : 1;

  return (
    <div className="pagina">
      <Topo secao="uso" />

      <main className="painel">
        <div className="cabecalho-do-painel">
        <header className="cabecalho-textos">
          <p className="rotulo-da-pagina">{ehAdmin ? 'Painel do admin' : 'Painel do gestor'}</p>
          <h1>{ehAdmin ? 'Uso do dev.kit' : `Uso da ${sessao!.empresa ?? 'empresa'}`}</h1>
        </header>
        <div className="filtros" role="search">
          <label>
            {ehAdmin ? 'Máquina' : 'Colaborador'}
            <select value={maquina ?? ''} onChange={(e) => { setPagina(1); setMaquina(e.target.value ? Number(e.target.value) : null); }}>
              <option value="">{ehAdmin ? 'Todas as máquinas' : 'Todos os colaboradores'}</option>
              {(opcoes ?? []).map((o) => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
            </select>
          </label>
          <label>
            Período
            <select value={dias} onChange={(e) => { setPagina(1); setDias(Number(e.target.value)); }}>
              {PERIODOS.map((p) => <option key={p} value={p}>Últimos {p} dias</option>)}
            </select>
          </label>
          <label title="O CLI de agente da sessão: filtra a adoção, o log de eventos e as exceções não classificadas.">
            Harness
            <select value={harness ?? ''} onChange={(e) => { setPagina(1); setHarness((e.target.value || null) as Harness | null); }}>
              <option value="">Todos os harnesses</option>
              {HARNESSES.map((h) => <option key={h.valor} value={h.valor}>{h.rotulo}</option>)}
            </select>
          </label>
          <button className="botao botao-fantasma" type="button" onClick={() => void exportar()}>Exportar uso (CSV)</button>
          {carregando && <span className="carregando" role="status">Carregando…</span>}
        </div>
        </div>

        {erro && <div role="alert"><p className="erro">{erro}</p><button className="botao botao-fantasma" type="button" onClick={() => setTentativa((atual) => atual + 1)}>Tentar novamente</button></div>}
        {aviso && <p className="aviso" role="status">{aviso}</p>}

        {!carregando && !erro && opcoes?.length === 0 && (
          <p className="vazio" role="status">
            {ehAdmin
              ? 'Nenhuma máquina enviou telemetria ainda. No dev.kit, confira em Configurações → Telemetria de uso que o envio está ligado, com a URL desta API e o código de registro.'
              : 'Nenhum colaborador aderiu ainda. Entregue ao time o código de adesão da empresa: no dev.kit, Configurações → Telemetria de uso → Código da empresa, com o aceite do aviso de coleta.'}
          </p>
        )}

        {u && ql && (
          <div style={{ display: carregando ? 'none' : 'contents' }}>
            <PainelDeUtilidade dados={u} aoFiltrarLog={filtrarLog} />

            <section aria-labelledby="titulo-qualidade">
              <h2 id="titulo-qualidade">Qualidade de uso</h2>
              <div className="kpis">
                <Kpi rotulo="Taxa de falha de turno" valor={formatar.percentual(ql.taxaDeFalha)} nota={`${ql.turnosComFalha} de ${ql.turnos} turnos`} />
                <Kpi rotulo="Duração média do turno" valor={formatar.segundos(ql.duracaoMediaDoTurnoMs)} />
                <Kpi rotulo="Nota média dos avaliadores" valor={formatar.decimal(ql.notaMedia)} nota={`${ql.avaliacoes} avaliação(ões)`} />
                <Kpi rotulo="Objetivos cumpridos / recusados" valor={`${ql.objetivosCumpridos} / ${ql.objetivosRecusados}`} nota={`razão ${formatar.decimal(ql.razaoCumpridosRecusados)}`} />
                <Kpi rotulo="Turnos por objetivo cumprido" valor={formatar.decimal(ql.turnosPorObjetivoCumprido)} nota="retrabalho" />
              </div>
              <BarrasHorizontais
                titulo="Falhas de turno por causa"
                vazio="Nenhuma falha de turno no período."
                pontos={ql.falhasPorCausa.map((c) => ({ rotulo: c.causa, valor: c.quantidade }))}
              />
              <CartoesDoFluxo impasses={ql.impasses} arbitro={ql.arbitro} />
            </section>

            <RoiPorWorkItem token={token} filtro={filtro} aoFalhar={tratar} />

            <ExcecoesNaoClassificadas token={token} filtro={filtro} harness={harness} podeReagir={ehAdmin} aoFalhar={tratar} />

            <section aria-labelledby="titulo-eventos">
              <h2 id="titulo-eventos">Eventos recentes</h2>
              <form
                className="filtros"
                aria-label="Filtrar o log"
                onSubmit={(e) => { e.preventDefault(); setPagina(1); setDetalheDoLog(detalheDigitado.trim()); }}
              >
                <label>
                  Tipo
                  <select value={tipoDoLog} onChange={(e) => { setPagina(1); setTipoDoLog(e.target.value); }}>
                    <option value="">Todos os tipos</option>
                    {TIPOS_DO_LOG.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                <label>
                  Detalhe
                  <input value={detalheDigitado} onChange={(e) => setDetalheDigitado(e.target.value)} placeholder="ex.: nao-classificada" maxLength={200} />
                </label>
                <button className="botao botao-fantasma" type="submit">Filtrar</button>
              </form>
              {dados.eventos.total === 0 ? (
                <p className="vazio">{filtrandoOLog ? 'Nenhum evento no período com este filtro.' : 'Nenhum evento no período.'}</p>
              ) : (
                <>
                  <div className="tabela-rolavel-simples" role="region" aria-label="Tabela de eventos" tabIndex={0}>
                  <table className="tabela">
                    <thead>
                      <tr><th>Quando</th><th>Máquina</th><th>Tipo</th><th>Detalhe</th><th className="numero">Qtd.</th><th className="numero">Valor</th></tr>
                    </thead>
                    <tbody>
                      {dados.eventos.itens.map((e) => (
                        <tr key={e.eventId}>
                          <td>{formatar.dataHora(e.em)}</td>
                          <td>{e.apelido}</td>
                          <td>{e.tipo}</td>
                          <td>{e.detalhe || '—'}</td>
                          <td className="numero">{e.quantidade}</td>
                          <td className="numero">{e.valor ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                  <div className="paginacao">
                    <button className="botao botao-fantasma" type="button" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</button>
                    <span>Página {pagina} de {totalDePaginas} · {dados.eventos.total} eventos</span>
                    <button className="botao botao-fantasma" type="button" disabled={pagina >= totalDePaginas} onClick={() => setPagina(pagina + 1)}>Próxima</button>
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {/* Contatos de venda da landing: só do admin (a API recusa ao gestor). */}
        {ehAdmin && <PedidosDeDemonstracao token={token} aoFalhar={tratar} />}
      </main>
    </div>
  );
}
