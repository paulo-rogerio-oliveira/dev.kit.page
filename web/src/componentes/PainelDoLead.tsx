import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mensagemDaFalha } from '../api/cliente';
import type { Lead, SituacaoDoLead } from '../api/tipos';
import { formatar, SEM_VALOR } from '../formatar';
import { CAMINHO_ATE_A_COMPRA, SITUACOES_DO_LEAD } from '../leads';

/** O teto da anotação na API (LeadEditadoV1). */
export const TAMANHO_MAXIMO_DA_ANOTACAO = 2000;

/** O que cada aceite cobre: nenhum dos dois autoriza contato de marketing. */
const ACEITES: Record<string, string> = {
  teste: 'Aceitou receber o link e os avisos do teste',
  demonstracao: 'Aceitou o uso dos dados para o contato sobre a demonstração',
};

/**
 * O detalhe do lead ao lado da lista (assinaturas-e-leads, item 8): o caminho até a compra com a data de cada etapa, a situação e a
 * anotação do contato, os aceites dados e a exclusão. O foco vai para o nome quando o lead abre.
 */
export function PainelDoLead({ token, id, aoFechar, aoGravar, aoExcluir, aoFalhar }: {
  token: string;
  id: number;
  aoFechar: () => void;
  aoGravar: (lead: Lead) => void;
  aoExcluir: (lead: Lead) => void;
  /** Verdadeiro quando quem compõe já tratou a falha (a sessão vencida); senão, o painel mostra a mensagem. */
  aoFalhar: (falha: unknown) => boolean;
}) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [situacao, setSituacao] = useState<SituacaoDoLead>('novo');
  const [anotacao, setAnotacao] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const titulo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let atual = true;
    setErro('');
    api.lead(token, id).then((lido) => {
      if (!atual) return;
      setLead(lido); setSituacao(lido.situacao); setAnotacao(lido.anotacao);
    }).catch((falha) => {
      if (atual && !aoFalhar(falha)) setErro(mensagemDaFalha(falha));
    });
    return () => { atual = false; };
  }, [token, id, tentativa, aoFalhar]);

  useEffect(() => {
    if (lead) titulo.current?.focus();
  }, [lead?.id]);

  async function executar(acao: () => Promise<void>) {
    setErro(''); setOcupado(true);
    try {
      await acao();
    } catch (falha) {
      if (!aoFalhar(falha)) setErro(mensagemDaFalha(falha));
    } finally {
      setOcupado(false);
    }
  }

  function gravar(evento: FormEvent) {
    evento.preventDefault();
    if (!lead) return;
    void executar(async () => {
      const gravado = await api.alterarLead(token, lead.id, { situacao, anotacao: anotacao.trim() });
      setLead(gravado); setSituacao(gravado.situacao); setAnotacao(gravado.anotacao);
      aoGravar(gravado);
    });
  }

  function excluir() {
    if (!lead) return;
    if (!window.confirm(`Excluir o lead de ${lead.nome || lead.email} (${lead.email})? A conta, as compras e o pedido de demonstração continuam. Não há como desfazer.`)) return;
    void executar(async () => {
      await api.excluirLead(token, lead.id);
      aoExcluir(lead);
    });
  }

  const procedencia = lead?.origem
    ? [lead.origem, lead.campanha && `campanha ${lead.campanha}`].filter(Boolean).join(', ')
    : 'origem sem registro';

  return (
    <aside className="cartao painel-lateral painel-do-lead" aria-label="Detalhe do lead">
      <button className="botao-icone fechar-painel" type="button" aria-label="Fechar o detalhe do lead" onClick={aoFechar}>×</button>
      {!lead ? (
        erro ? (
          <>
            <p className="erro" role="alert">{erro}</p>
            <button className="botao botao-fantasma" type="button" onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button>
          </>
        ) : <p className="carregando" role="status">Carregando o lead…</p>
      ) : (
        <>
          <header>
            <h2 ref={titulo} tabIndex={-1}>{lead.nome || lead.email}</h2>
            <p><a href={`mailto:${lead.email}`}>{lead.email}</a> · {procedencia}{lead.empresa ? ` · ${lead.empresa}` : ''}</p>
          </header>

          <ol className="etapas-do-lead" aria-label="Linha do tempo">
            {lead.etapas.filter((e) => e.em || CAMINHO_ATE_A_COMPRA.includes(e.etapa)).map((e) => (
              <li key={e.etapa} className={e.em ? `etapa-feita etapa-${e.etapa}` : 'etapa-pendente'}>
                <span className="etapa-ponto" aria-hidden="true" />
                <span>{e.titulo}</span>
                {e.em ? <time dateTime={e.em}>{formatar.momento(e.em)}</time> : <span className="etapa-sem-data">{SEM_VALOR}<span className="visualmente-oculto"> ainda não</span></span>}
              </li>
            ))}
          </ol>

          <form className="formulario-lateral" aria-label="Contato com o lead" onSubmit={gravar}>
            <label>
              Situação do contato
              <select value={situacao} onChange={(e) => setSituacao(e.target.value as SituacaoDoLead)}>
                {SITUACOES_DO_LEAD.map((s) => <option key={s.valor} value={s.valor}>{s.rotulo}</option>)}
              </select>
            </label>
            <label>
              Anotação
              <textarea rows={3} value={anotacao} maxLength={TAMANHO_MAXIMO_DA_ANOTACAO} onChange={(e) => setAnotacao(e.target.value)} />
            </label>
            <div className="aceites-do-lead">
              {lead.aceites.length === 0 ? <p>Nenhum aceite registrado.</p> : lead.aceites.map((a) => (
                <p key={a.tipo}>{ACEITES[a.tipo] ?? a.cobre} em {formatar.dataLocal(a.em)}.</p>
              ))}
            </div>
            {erro && <p className="erro" role="alert">{erro}</p>}
            <div className="acoes-do-lead">
              <button className="botao botao-primario" type="submit" disabled={ocupado}>Gravar</button>
              <button className="botao botao-fantasma" type="button" disabled={ocupado} onClick={excluir}>Excluir lead</button>
            </div>
          </form>
        </>
      )}
    </aside>
  );
}
