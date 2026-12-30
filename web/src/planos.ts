import { useEffect, useState } from 'react';
import { api } from './api/cliente';
import type { Conta, LoginResponse, PeriodicidadeDoPlano, PlanoDoUsuario, PrecoDoPlano, RecursoDoPlano, UsuarioDoPlano } from './api/tipos';
// O ciclo com navegacao.ts é só de funções chamadas depois do carregamento (nenhuma no topo do módulo).
import { papelDaNavegacao } from './navegacao';

/**
 * Os planos Básico e Pro do USUÁRIO no site (projeto sync, item 2). O plano e os recursos vêm do login (item 1 da API); o
 * admin acessa tudo, qualquer que seja o plano. Uma sessão gravada antes dos planos (sem o campo) vale como o Básico — o
 * padrão da API para todo usuário —, e a API confere o plano de novo a cada requisição do Pro (403 com o motivo).
 */
export const NOME_DO_PLANO: Record<PlanoDoUsuario, string> = { basico: 'Básico', pro: 'Pro' };

/** O nome do recurso como o site o mostra (o menu, o cartão do recurso Pro e a Minha conta). */
export const NOME_DO_RECURSO: Record<RecursoDoPlano, string> = {
  'controle-remoto': 'Remote control',
  projetos: 'Projetos',
  design: 'Design',
};

/** O admin acessa tudo: o plano não se aplica a ele (o mesmo papel da navegação). */
export function ehAdminDaSessao(sessao: LoginResponse): boolean {
  return papelDaNavegacao(sessao) === 'admin';
}

/** O plano da sessão; sem o campo (sessão anterior aos planos), o Básico. */
export function planoDaSessao(sessao: LoginResponse): PlanoDoUsuario {
  return sessao.plano === 'pro' ? 'pro' : 'basico';
}

/** A sessão com o plano e os recursos que a API diz agora; a mesma, quando nada mudou ou a API é anterior aos planos. */
export function sessaoComPlano(sessao: LoginResponse, conta: Pick<Conta, 'plano' | 'recursos'>): LoginResponse {
  if (!conta.plano) return sessao;
  const recursos = conta.recursos ?? undefined;
  if (sessao.plano === conta.plano && (!recursos || JSON.stringify(sessao.recursos ?? null) === JSON.stringify(recursos))) return sessao;
  return { ...sessao, plano: conta.plano, ...(recursos ? { recursos } : {}) };
}

/** Se a sessão abre o recurso: o admin sempre; os outros pelos recursos do login (ou, sem eles, pelo plano). */
export function liberaRecurso(sessao: LoginResponse, recurso: RecursoDoPlano): boolean {
  if (ehAdminDaSessao(sessao)) return true;
  if (Array.isArray(sessao.recursos)) return sessao.recursos.includes(recurso);
  return planoDaSessao(sessao) === 'pro';
}

/** O preço gravado de um plano numa periodicidade; nulo quando o admin ainda não o definiu (ou a API não respondeu). */
export function precoDe(precos: readonly PrecoDoPlano[] | null | undefined, plano: PlanoDoUsuario, periodicidade: PeriodicidadeDoPlano): number | null {
  const preco = precos?.find((p) => p.plano === plano && p.periodicidade === periodicidade);
  return preco && Number.isFinite(preco.valor) && preco.valor > 0 ? preco.valor : null;
}

const reaisInteiros = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** O preço curto da chamada ("R$ 79", "R$ 79,90"): sem os centavos quando o valor é inteiro. */
export function precoCurto(valor: number): string {
  return (Number.isInteger(valor) ? reaisInteiros : reais).format(valor).replace(/ /g, ' ');
}

/** O preço com os centavos ("R$ 79,00"), como o admin o grava. */
export function precoCompleto(valor: number): string {
  return reais.format(valor).replace(/ /g, ' ');
}

/** A chamada do Pro: "Pro a partir de R$ 79/mês." — sem o preço gravado, nada (a tela não inventa valor). */
export function chamadaDoPro(precos: readonly PrecoDoPlano[] | null | undefined): string {
  const mensal = precoDe(precos, 'pro', 'mensal');
  return mensal === null ? '' : `Pro a partir de ${precoCurto(mensal)}/mês. `;
}

/**
 * Os preços públicos (GET /api/planos/precos, anônimo): `null` enquanto carrega e `[]` quando a API não respondeu — quem
 * mostra a chamada a mostra sem o valor.
 */
export function usePrecosDosPlanos(token?: string): PrecoDoPlano[] | null {
  const [precos, setPrecos] = useState<PrecoDoPlano[] | null>(null);
  useEffect(() => {
    const controlador = new AbortController();
    api.precosDosPlanos(token, controlador.signal)
      .then((lista) => { if (!controlador.signal.aborted) setPrecos(lista); })
      .catch(() => { if (!controlador.signal.aborted) setPrecos([]); });
    return () => controlador.abort();
  }, [token]);
  return precos;
}

/** (bugs-v9, item 3) Os preços e os planos à venda no site, lidos juntos de /api/planos/precos. */
export interface OfertaDosPlanos {
  /** `null` enquanto carrega; `[]` quando a API não respondeu. */
  precos: PrecoDoPlano[] | null;
  /** Os planos que a landing e o /comprar mostram: todos enquanto carrega ou sem resposta — a API recusa o desligado na compra. */
  aVenda: readonly PlanoDoUsuario[];
}

const TODOS_OS_PLANOS: readonly PlanoDoUsuario[] = ['basico', 'pro'];

/** (bugs-v9, item 3) A oferta pública: a landing e o /comprar mostram só os planos que o admin deixou à venda. */
export function useOfertaDosPlanos(): OfertaDosPlanos {
  const [oferta, setOferta] = useState<OfertaDosPlanos>({ precos: null, aVenda: TODOS_OS_PLANOS });
  useEffect(() => {
    const controlador = new AbortController();
    api.ofertaDosPlanos(controlador.signal)
      .then((lida) => { if (!controlador.signal.aborted) setOferta(lida); })
      .catch(() => { if (!controlador.signal.aborted) setOferta({ precos: [], aVenda: TODOS_OS_PLANOS }); });
    return () => controlador.abort();
  }, []);
  return oferta;
}

/**
 * O Pro comprado antes de o fim do período ser gravado (assinaturas-e-leads, item 8): vale até o admin confirmar o Pro ou mudar o
 * plano. O autor `pagamento` é o da compra; depois da decisão, o autor é o admin.
 */
export const proEsperaDecisao = (u: UsuarioDoPlano) =>
  u.papel !== 'admin' && u.plano === 'pro' && !u.proPagoAte && (u.alteradoPor === null || u.alteradoPor === 'pagamento');
