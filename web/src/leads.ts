import type { EtapaDoLead, LeadResumo, SituacaoDoLead, TotaisDosLeads } from './api/tipos';
import type { VarianteDoSelo } from './componentes/Selo';

/** (assinaturas-e-leads, item 8) Os nomes, as cores e as contas da tela de leads. Os títulos das etapas de um lead vêm da API. */

export const ETAPAS_DO_LEAD: readonly { valor: EtapaDoLead; rotulo: string }[] = [
  { valor: 'pediu-demonstracao', rotulo: 'Pediu demonstração' },
  { valor: 'pediu-teste', rotulo: 'Pediu o teste' },
  { valor: 'email-falhou', rotulo: 'E-mail falhou' },
  { valor: 'email-enviado', rotulo: 'E-mail enviado' },
  { valor: 'abriu-link', rotulo: 'Abriu o link' },
  { valor: 'baixou', rotulo: 'Baixou' },
  { valor: 'entrou', rotulo: 'Entrou no dev.kit' },
  { valor: 'iniciou-compra', rotulo: 'Iniciou a compra' },
  { valor: 'comprou', rotulo: 'Comprou' },
  { valor: 'cancelou', rotulo: 'Cancelou' },
];

export const VARIANTE_DA_ETAPA: Record<EtapaDoLead, VarianteDoSelo> = {
  'pediu-demonstracao': 'papel', 'pediu-teste': 'neutro', 'email-falhou': 'marca', 'email-enviado': 'neutro', 'abriu-link': 'info',
  baixou: 'info', entrou: 'info', 'iniciou-compra': 'aviso', comprou: 'sucesso', cancelou: 'neutro',
};

/** O caminho até a compra: estas etapas aparecem sempre no detalhe; as outras, só quando aconteceram. */
export const CAMINHO_ATE_A_COMPRA: readonly EtapaDoLead[] = [
  'pediu-teste', 'email-enviado', 'abriu-link', 'baixou', 'entrou', 'iniciou-compra', 'comprou',
];

export const SITUACOES_DO_LEAD: readonly { valor: SituacaoDoLead; rotulo: string; variante: VarianteDoSelo }[] = [
  { valor: 'novo', rotulo: 'Novo', variante: 'neutro' },
  { valor: 'em-contato', rotulo: 'Em contato', variante: 'info' },
  { valor: 'ganho', rotulo: 'Ganho', variante: 'sucesso' },
  { valor: 'perdido', rotulo: 'Perdido', variante: 'aviso' },
];

export const situacaoDoLead = (valor: SituacaoDoLead) =>
  SITUACOES_DO_LEAD.find((s) => s.valor === valor) ?? { valor, rotulo: valor, variante: 'neutro' as VarianteDoSelo };

/** O filtro dos leads sem origem registrada (OrigensDoLeadV1.SemRegistro). */
export const SEM_REGISTRO = 'sem-registro';

/** "google · lancamento"; "sem registro" em quem chegou antes de a origem ser gravada. */
export function origemDoLead({ origem, campanha }: Pick<LeadResumo, 'origem' | 'campanha'>): string {
  if (!origem) return 'sem registro';
  return campanha ? `${origem} · ${campanha}` : origem;
}

export const PERIODOS_DOS_LEADS: readonly { dias: number; rotulo: string }[] = [
  { dias: 7, rotulo: 'Últimos 7 dias' },
  { dias: 30, rotulo: 'Últimos 30 dias' },
  { dias: 90, rotulo: 'Últimos 90 dias' },
  { dias: 0, rotulo: 'Todo o período' },
];

const CARTOES: readonly { etapa: EtapaDoLead; rotulo: string }[] = [
  { etapa: 'pediu-teste', rotulo: 'Pediram o teste' },
  { etapa: 'abriu-link', rotulo: 'Abriram o link' },
  { etapa: 'baixou', rotulo: 'Baixaram' },
  { etapa: 'entrou', rotulo: 'Entraram no dev.kit' },
  { etapa: 'iniciou-compra', rotulo: 'Iniciaram a compra' },
  { etapa: 'comprou', rotulo: 'Compraram' },
];

/**
 * Os totais por etapa e a parte dos pedidos de teste que chegou a cada uma. Quem compra sem pedir o teste também conta: quando a
 * etapa tem mais gente do que os pedidos, a porcentagem não diria nada, e a nota explica o motivo.
 */
export function cartoesDosTotais(totais: TotaisDosLeads | null, periodo: string): { rotulo: string; valor: number | null; nota: string }[] {
  const total = (etapa: EtapaDoLead) => (totais ? totais.etapas.find((e) => e.etapa === etapa)?.total ?? 0 : null);
  const pedidos = total('pediu-teste');
  return CARTOES.map(({ etapa, rotulo }) => {
    const valor = total(etapa);
    if (etapa === 'pediu-teste') return { rotulo, valor, nota: periodo };
    if (valor === null || pedidos === null) return { rotulo, valor, nota: '—' };
    if (valor > pedidos) return { rotulo, valor, nota: 'inclui quem não pediu o teste' };
    return { rotulo, valor, nota: pedidos === 0 ? 'sem pedidos de teste' : `${Math.round((valor / pedidos) * 100)}% dos pedidos` };
  });
}
