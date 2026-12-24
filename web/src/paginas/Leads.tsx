import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ErroDaApi, mensagemDaFalha } from '../api/cliente';
import type { EtapaDoLead, FiltroDeLeads, LeadResumo, Pagina as PaginaDaApi, SituacaoDoLead, TotaisDosLeads } from '../api/tipos';
import { salvarArquivo } from '../arquivos';
import { Pagina } from '../componentes/Pagina';
import { PainelDoLead } from '../componentes/PainelDoLead';
import { Selo } from '../componentes/Selo';
import { Topo } from '../componentes/Topo';
import { formatar, ultimosDias } from '../formatar';
import {
  cartoesDosTotais, ETAPAS_DO_LEAD, origemDoLead, PERIODOS_DOS_LEADS, SEM_REGISTRO, SITUACOES_DO_LEAD, situacaoDoLead, VARIANTE_DA_ETAPA,
} from '../leads';
import { useSessao } from '../sessao';
import './Leads.css';

/** Quantos leads por página. */
export const LEADS_POR_PAGINA = 20;

interface Recorte { etapa: EtapaDoLead | ''; situacao: SituacaoDoLead | ''; origem: string; dias: number }
const RECORTE_INICIAL: Recorte = { etapa: '', situacao: '', origem: '', dias: 30 };

function filtroDo({ dias, ...escolhas }: Recorte): FiltroDeLeads {
  return { ...escolhas, ...(dias > 0 ? ultimosDias(dias) : { de: '', ate: '' }) };
}

/**
 * Os leads (assinaturas-e-leads, item 8, /leads, só do admin): quem se interessou pelo dev.kit e até onde chegou. Os totais por
 * etapa, a lista com os filtros, o detalhe ao lado (também por `?lead=<id>`, o link do pedido de demonstração), a exportação do
 * recorte em CSV e a exclusão. O período é o do primeiro contato, nos totais e na lista.
 */
export function Leads() {
  const { sessao, sair } = useSessao();
  const token = sessao!.token;
  const [parametros, setParametros] = useSearchParams();
  const aberto = Number(parametros.get('lead')) > 0 ? Number(parametros.get('lead')) : null;
  const [recorte, setRecorte] = useState<Recorte>(RECORTE_INICIAL);
  const [pagina, setPagina] = useState(1);
  const [versao, setVersao] = useState(0);
  const [lista, setLista] = useState<PaginaDaApi<LeadResumo> | null>(null);
  const [totais, setTotais] = useState<TotaisDosLeads | null>(null);
  const [erro, setErro] = useState('');
  const [erroDosTotais, setErroDosTotais] = useState('');
  const [erroAoExportar, setErroAoExportar] = useState('');
  const [aviso, setAviso] = useState('');
  const [exportando, setExportando] = useState(false);
  const corpoDaLista = useRef<HTMLElement>(null);

  /** A sessão vencida volta ao login; as outras falhas ficam com quem pediu. */
  const venceu = useCallback((falha: unknown) => {
    if (!(falha instanceof ErroDaApi) || falha.status !== 401) return false;
    sair('expirou');
    return true;
  }, [sair]);

  // A resposta de um recorte que já mudou é descartada: a lista mostra sempre o que os filtros dizem.
  useEffect(() => {
    let atual = true;
    api.leads(token, filtroDo(recorte), pagina, LEADS_POR_PAGINA)
      .then((lida) => { if (atual) { setLista(lida); setErro(''); } })
      .catch((falha) => { if (atual && !venceu(falha)) { setLista(null); setErro(mensagemDaFalha(falha)); } });
    return () => { atual = false; };
  }, [token, recorte, pagina, versao, venceu]);

  const { situacao, origem, dias } = recorte;
  useEffect(() => {
    let atual = true;
    api.totaisDosLeads(token, filtroDo({ etapa: '', situacao, origem, dias }))
      .then((lidos) => { if (atual) { setTotais(lidos); setErroDosTotais(''); } })
      .catch((falha) => { if (atual && !venceu(falha)) { setTotais(null); setErroDosTotais(mensagemDaFalha(falha)); } });
    return () => { atual = false; };
  }, [token, situacao, origem, dias, versao, venceu]);

  function abrir(id: number | null) {
    setAviso('');
    setParametros((antes) => {
      const novos = new URLSearchParams(antes);
      if (id === null) novos.delete('lead'); else novos.set('lead', String(id));
      return novos;
    }, { replace: true });
  }

  function fechar() {
    const botao = corpoDaLista.current?.querySelector<HTMLElement>(`[data-lead="${aberto}"]`);
    abrir(null);
    (botao ?? corpoDaLista.current)?.focus();
  }

  function filtrar(mudanca: Partial<Recorte>) {
    setPagina(1); setAviso(''); setErro('');
    setRecorte((antes) => ({ ...antes, ...mudanca }));
  }

  async function exportar() {
    setExportando(true); setErroAoExportar('');
    try {
      salvarArquivo(await api.exportarLeads(token, filtroDo(recorte)));
    } catch (falha) {
      if (!venceu(falha)) {
        setErroAoExportar(falha instanceof ErroDaApi && falha.status === 429
          ? 'Muitas exportações seguidas. Espere um minuto e tente de novo.' : mensagemDaFalha(falha));
      }
    } finally {
      setExportando(false);
    }
  }

  const periodo = PERIODOS_DOS_LEADS.find((p) => p.dias === dias)!.rotulo.toLowerCase();
  const filtrando = Boolean(recorte.etapa || situacao || origem);
  const totalDePaginas = lista ? Math.max(1, Math.ceil(lista.total / lista.tamanho)) : 1;
  const origens = origem && origem !== SEM_REGISTRO && !totais?.origens.includes(origem) ? [origem, ...(totais?.origens ?? [])] : totais?.origens ?? [];

  return (
    <div className="pagina">
      <Topo secao="leads" />
      <Pagina
        rotulo="Administração"
        titulo="Leads"
        subtitulo="Quem se interessou pelo dev.kit e até onde chegou."
        acao={(
          <button className="botao botao-fantasma" type="button" disabled={exportando || !lista || lista.total === 0} onClick={() => void exportar()}>
            {exportando ? 'Exportando…' : 'Exportar CSV'}
          </button>
        )}
      >
        {/* A falha dos dois é uma só na tela: a da lista, com o "Tentar de novo", que busca os totais também. */}
        {erroDosTotais && !erro && <p className="erro" role="alert">Os totais não carregaram. {erroDosTotais}</p>}
        {erroAoExportar && <p className="erro" role="alert">{erroAoExportar}</p>}
        {aviso && <p className="aviso sucesso aviso-dos-leads" role="status">{aviso}</p>}

        <section aria-label="Totais por etapa">
          <dl className="kpis kpis-resultado totais-dos-leads">
            {cartoesDosTotais(totais, periodo).map((c) => (
              <div className="kpi" key={c.rotulo}>
                <dt className="kpi-rotulo">{c.rotulo}</dt>
                <dd className="kpi-valor">{formatar.inteiro(c.valor)}</dd>
                <dd className="kpi-nota">{c.nota}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className={aberto === null ? 'sem-lateral' : 'com-lateral leads-com-detalhe'}>
          <section className="cartao cartao-de-tabela" aria-label="Lista de leads" ref={corpoDaLista} tabIndex={-1}>
            <div className="barra-de-filtros filtros-dos-leads" role="search" aria-label="Filtrar os leads">
              <select aria-label="Filtrar por etapa" value={recorte.etapa} onChange={(e) => filtrar({ etapa: e.target.value as EtapaDoLead | '' })}>
                <option value="">Todas as etapas</option>
                {ETAPAS_DO_LEAD.map((e) => <option key={e.valor} value={e.valor}>{e.rotulo}</option>)}
              </select>
              <select aria-label="Filtrar por situação do contato" value={situacao} onChange={(e) => filtrar({ situacao: e.target.value as SituacaoDoLead | '' })}>
                <option value="">Todas as situações</option>
                {SITUACOES_DO_LEAD.map((s) => <option key={s.valor} value={s.valor}>{s.rotulo}</option>)}
              </select>
              <select aria-label="Filtrar por origem" value={origem} onChange={(e) => filtrar({ origem: e.target.value })}>
                <option value="">Todas as origens</option>
                {origens.map((o) => <option key={o} value={o}>{o}</option>)}
                <option value={SEM_REGISTRO}>Sem registro</option>
              </select>
              <select aria-label="Filtrar por período" value={dias} onChange={(e) => filtrar({ dias: Number(e.target.value) })}>
                {PERIODOS_DOS_LEADS.map((p) => <option key={p.dias} value={p.dias}>{p.rotulo}</option>)}
              </select>
            </div>

            {erro ? (
              <div className="vazio-com-acao">
                <p className="erro" role="alert">{erro}</p>
                <button className="botao botao-fantasma botao-pequeno" type="button" onClick={() => { setErro(''); setVersao((n) => n + 1); }}>Tentar de novo</button>
              </div>
            ) : !lista ? (
              <p className="carregando" role="status">Carregando os leads…</p>
            ) : lista.total === 0 ? (
              filtrando || dias > 0 ? (
                <div className="vazio-com-acao">
                  <p className="vazio">{filtrando ? 'Nenhum lead com estes filtros.' : `Nenhum lead nos ${periodo}.`}</p>
                  <button className="botao botao-fantasma botao-pequeno" type="button" onClick={() => filtrar(filtrando ? RECORTE_INICIAL : { dias: 0 })}>
                    {filtrando ? 'Limpar filtros' : 'Ver todo o período'}
                  </button>
                </div>
              ) : <p className="vazio">Nenhum lead ainda. Quem pedir o teste ou uma demonstração, ou iniciar uma compra, aparece aqui.</p>
            ) : (
              <>
                <div className="tabela-rolavel-simples">
                  <table className="tabela tabela-do-cartao tabela-dos-leads">
                    <thead><tr><th>Lead</th><th>Etapa</th><th>Origem</th><th>Contato</th></tr></thead>
                    <tbody>
                      {lista.itens.map((l) => {
                        const contato = situacaoDoLead(l.situacao);
                        return (
                          // O clique na linha inteira é atalho do mouse; pelo teclado, o botão com o nome faz o mesmo.
                          <tr key={l.id} className={l.id === aberto ? 'linha-selecionada' : undefined} onClick={() => abrir(l.id)}>
                            <td className="celula-do-lead">
                              <span className="nome-e-login">
                                <button className="nome-do-lead" type="button" data-lead={l.id} aria-label={`Ver o lead de ${l.nome || l.email}`} aria-expanded={l.id === aberto}>
                                  {l.nome || l.email}
                                </button>
                                <small>{l.email}</small>
                                <small className="resumo-no-celular">{origemDoLead(l)} · {contato.rotulo} · {formatar.momento(l.etapaEm)}</small>
                              </span>
                            </td>
                            <td className="etapa-na-lista">
                              <Selo variante={VARIANTE_DA_ETAPA[l.etapa] ?? 'neutro'} ponto>{l.etapaTitulo}</Selo>
                              <small>{formatar.momento(l.etapaEm)}</small>
                            </td>
                            <td className="origem-na-lista">{origemDoLead(l)}</td>
                            <td><Selo variante={contato.variante}>{contato.rotulo}</Selo></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {lista.total > lista.tamanho && (
                  <div className="paginacao">
                    <button className="botao botao-fantasma" type="button" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</button>
                    <span>Página {pagina} de {totalDePaginas} · {formatar.inteiro(lista.total)} leads</span>
                    <button className="botao botao-fantasma" type="button" disabled={pagina >= totalDePaginas} onClick={() => setPagina(pagina + 1)}>Próxima</button>
                  </div>
                )}
              </>
            )}
          </section>

          {aberto !== null && (
            <PainelDoLead
              key={aberto}
              token={token}
              id={aberto}
              aoFechar={fechar}
              aoGravar={(lead) => { setAviso(`Contato com ${lead.nome || lead.email} gravado.`); setVersao((n) => n + 1); }}
              aoExcluir={(lead) => {
                fechar();
                setAviso(`Lead de ${lead.nome || lead.email} excluído.`);
                // O último de uma página que não é a primeira: volta uma página.
                if (lista?.itens.length === 1 && pagina > 1) setPagina(pagina - 1);
                setVersao((n) => n + 1);
              }}
              aoFalhar={venceu}
            />
          )}
        </div>
      </Pagina>
    </div>
  );
}
