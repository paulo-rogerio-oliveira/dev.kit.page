import type { AssinaturaDaConta, Conta, TrocaDaForma } from './api/tipos';
import type { VarianteDoSelo } from './componentes/Selo';
import { formatar } from './formatar';
import { diaPorExtenso } from './pagamentos';

/**
 * As regras da assinatura na Minha conta (assinaturas-e-leads, item 7): o que cada situação mostra e o que cada troca faz. O fim
 * do período é um dia UTC, como a API o grava; o "hoje" das cobranças é o de Brasília, como na API.
 */

/** Quantos dias antes do vencimento a API manda o primeiro Pix (Renovacao:DiasDoAviso). */
export const DIAS_DO_AVISO_DO_PIX = 5;

/** Hoje (yyyy-MM-dd) no horário de Brasília. */
export const hojeEmBrasilia = (agora = new Date()) => agora.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

const DIA_MS = 86_400_000;
const emMs = (dia: string) => Date.parse(`${dia}T00:00:00Z`);

/** Quantos dias faltam de `de` até `ate` (yyyy-MM-dd): hoje é 0, amanhã 1, ontem -1. */
export const diasEntre = (de: string, ate: string) => Math.round((emMs(ate) - emMs(de)) / DIA_MS);

const somarDias = (dia: string, dias: number) => new Date(emMs(dia) + dias * DIA_MS).toISOString().slice(0, 10);

/** O dia UTC (yyyy-MM-dd) de um instante da API. */
const diaDe = (iso: string) => new Date(iso).toISOString().slice(0, 10);

/**
 * O que a Minha conta mostra no lugar da assinatura; nulo para o admin e para o usuário de empresa. A exceção é quem está numa empresa
 * e ainda paga uma assinatura própria (`deEmpresa`): o cartão aparece só para ela poder ser cancelada.
 */
export type VisaoDaAssinatura =
  | { tipo: 'assinatura'; assinatura: AssinaturaDaConta; deEmpresa: boolean }
  | { tipo: 'teste'; ate: string }
  | { tipo: 'avulsa'; ate: string };

export function visaoDaAssinatura(conta: Conta): VisaoDaAssinatura | null {
  if (conta.papel === 'admin') return null;
  const deEmpresa = !!conta.empresa && !conta.individual;
  if (conta.assinatura && (!deEmpresa || conta.assinatura.situacao !== 'cancelada')) return { tipo: 'assinatura', assinatura: conta.assinatura, deEmpresa };
  if (deEmpresa) return null;
  if (conta.testeAte) return { tipo: 'teste', ate: conta.testeAte };
  return conta.pagoAte ? { tipo: 'avulsa', ate: conta.pagoAte } : null;
}

/**
 * O momento da assinatura: `renovar` é o Pix a partir do primeiro e-mail de cobrança; `conferindo`, o cartão com o período acabado e
 * sem o resultado da cobrança; `atraso`, o pagamento que não veio, ainda na tolerância.
 */
export type MomentoDaAssinatura = 'em-dia' | 'renovar' | 'conferindo' | 'atraso' | 'vencida' | 'cancelada';

export const periodoAcabou = (a: AssinaturaDaConta, agora = new Date()) => !!a.acessoAte && Date.parse(a.acessoAte) <= agora.getTime();

export function momentoDaAssinatura(a: AssinaturaDaConta, agora = new Date()): MomentoDaAssinatura {
  if (a.situacao !== 'ativa') return a.situacao;
  if (a.forma === 'cartao') return a.urlDaFatura ? 'atraso' : periodoAcabou(a, agora) ? 'conferindo' : 'em-dia';
  if (periodoAcabou(a, agora)) return 'atraso';
  return a.cobrancaEnviadaEm || (a.proximoAvisoEm && a.proximoAvisoEm <= hojeEmBrasilia(agora)) ? 'renovar' : 'em-dia';
}

/** "Vence em 5 dias", "Vence amanhã", "Vence hoje". */
function venceEm(acessoAte: string, agora: Date) {
  const dias = diasEntre(hojeEmBrasilia(agora), diaDe(acessoAte));
  return dias <= 0 ? 'Vence hoje' : dias === 1 ? 'Vence amanhã' : `Vence em ${dias} dias`;
}

export function seloDaAssinatura(a: AssinaturaDaConta, agora = new Date()): { texto: string; variante: VarianteDoSelo } {
  switch (momentoDaAssinatura(a, agora)) {
    case 'renovar': return { texto: a.acessoAte ? venceEm(a.acessoAte, agora) : 'A vencer', variante: 'aviso' };
    case 'conferindo': return { texto: 'Aguardando a cobrança', variante: 'aviso' };
    case 'atraso': return { texto: 'Em atraso', variante: 'aviso' };
    case 'vencida': return { texto: 'Vencida', variante: 'marca' };
    case 'cancelada': return { texto: 'Cancelada', variante: 'neutro' };
    default: return { texto: 'Ativa', variante: 'sucesso' };
  }
}

/** As datas do cartão, na ordem: o rótulo e o dia. */
export function datasDaAssinatura(a: AssinaturaDaConta, agora = new Date()): [string, string][] {
  const ate = formatar.data(a.acessoAte);
  const emailDoPix: [string, string][] = a.cobrancaEnviadaEm
    ? [['Cobrança enviada por e-mail em', diaPorExtenso(hojeEmBrasilia(new Date(a.cobrancaEnviadaEm)))!]]
    : a.proximoAvisoEm ? [['Cobrança por e-mail em', diaPorExtenso(a.proximoAvisoEm)!]] : [];
  if (a.situacao === 'cancelada')
    return [[periodoAcabou(a, agora) ? 'O acesso terminou em' : 'Acesso até', ate], ...(a.canceladaEm ? [['Cancelada em', formatar.dataLocal(a.canceladaEm)] as [string, string]] : [])];
  if (a.situacao === 'vencida' || periodoAcabou(a, agora)) return [['Período pago até', ate], ...(a.forma === 'pix' ? emailDoPix : [])];
  if (a.forma === 'pix') return [['Acesso até', ate], ...emailDoPix];
  return [['Próxima cobrança', diaPorExtenso(a.proximaCobranca) ?? ate], ['Acesso garantido até', ate]];
}

/** "Cartão de crédito · final 8829" ou "Pix". */
export const nomeDaForma = (a: AssinaturaDaConta) =>
  a.forma === 'pix' ? 'Pix' : `Cartão de crédito${a.finalDoCartao ? ` · final ${a.finalDoCartao}` : ''}`;

/** "o cartão de crédito final 8829" ou "o Pix", no meio da frase. */
export const formaNaFrase = (a: AssinaturaDaConta) =>
  a.forma === 'pix' ? 'o Pix' : `o cartão de crédito${a.finalDoCartao ? ` final ${a.finalDoCartao}` : ''}`;

/** Por que o cartão novo é cobrado hoje: o período pago já acabou ou acaba hoje. */
export const fimDoPeriodoPago = (a: AssinaturaDaConta, agora = new Date()) => (periodoAcabou(a, agora) ? 'O período pago acabou' : 'O período pago termina hoje');

/** O dia da primeira cobrança no cartão novo, como na API: o fim do período pago ou, com ele acabado (ou acabando hoje), hoje. */
export function primeiraCobrancaNoCartao(a: AssinaturaDaConta, agora = new Date()): { dia: string; hoje: boolean } {
  const hoje = hojeEmBrasilia(agora);
  const fim = a.acessoAte ? diaDe(a.acessoAte) : hoje;
  return fim > hoje ? { dia: diaPorExtenso(fim)!, hoje: false } : { dia: diaPorExtenso(hoje)!, hoje: true };
}

/** O valor sem quebra entre o "R$" e o número. */
const semQuebra = (valor: string) => valor.replace(/ /g, '\u00a0');

/** O que acontece ao trocar para o Pix, item a item. `valor` já vem formatado. */
export function aoTrocarParaPix(a: AssinaturaDaConta, valor: string, agora = new Date()): string[] {
  const ate = formatar.data(a.acessoAte);
  const primeiroEmail = a.acessoAte ? somarDias(diaDe(a.acessoAte), -DIAS_DO_AVISO_DO_PIX) : null;
  return [
    'Nada é cobrado agora, e o cartão deixa de ser cobrado.',
    periodoAcabou(a, agora) ? `O período pago terminou em ${ate}.` : `O acesso continua até ${ate}.`,
    a.situacao === 'vencida' ? 'Para voltar a ter acesso, use Renovar agora com Pix, aqui em Minha conta.'
      : primeiroEmail && primeiroEmail > hojeEmBrasilia(agora)
        ? `Em ${diaPorExtenso(primeiroEmail)} enviamos o Pix de ${semQuebra(valor)} por e-mail. Sem o pagamento, a assinatura não renova.`
        : `O Pix de ${semQuebra(valor)} chega por e-mail em instantes. Sem o pagamento, a assinatura não renova.`,
  ];
}

/** O que acontece ao trocar para um cartão (ou para outro), item a item. */
export function aoTrocarParaCartao(a: AssinaturaDaConta, valor: string, agora = new Date()): string[] {
  const { dia, hoje } = primeiraCobrancaNoCartao(a, agora);
  return [
    'Você informa o cartão na página segura do Asaas. Ele não passa pelo dev.kit.',
    hoje ? `${fimDoPeriodoPago(a, agora)}: o cartão novo é cobrado hoje, em ${semQuebra(valor)}.` : `Nada é cobrado agora. A primeira cobrança, de ${semQuebra(valor)}, é em ${dia}.`,
    `Até o Asaas confirmar o cartão novo, ${formaNaFrase(a)} continua valendo.`,
  ];
}

/** Como a troca terminou, com a forma que vale agora; nulo quando não há o que dizer (outra troca a substituiu, ou ela segue aberta). */
export function desfechoDaTroca(situacao: TrocaDaForma['situacao'], atual: AssinaturaDaConta): { texto: string; sucesso: boolean } | null {
  const continua = `${formaNaFrase(atual)} continua valendo.`;
  switch (situacao) {
    case 'concluida': {
      const quando = atual.forma === 'cartao' && atual.proximaCobranca ? ` A próxima cobrança é em ${diaPorExtenso(atual.proximaCobranca)}.` : '';
      return { texto: `Forma de pagamento trocada: agora é ${formaNaFrase(atual)}.${quando}`, sucesso: true };
    }
    case 'expirada': return { texto: `A página do cartão expirou, e nada mudou: ${continua}`, sucesso: false };
    case 'desistida': return { texto: `Você desistiu da troca: ${continua}`, sucesso: false };
    case 'recusada': return { texto: `O cartão novo não passou: ${continua}`, sucesso: false };
    case 'falhou': return { texto: `A troca não foi feita: ${continua}`, sucesso: false };
    default: return null;
  }
}

/** "9 dias restantes", "1 dia restante", "Termina hoje" ou "Encerrado". Contado pelo dia UTC, como a API conta o teste. */
export function restanteDoTeste(ate: string, agora = new Date()): { texto: string; encerrado: boolean } {
  if (Date.parse(ate) <= agora.getTime()) return { texto: 'Encerrado', encerrado: true };
  const dias = diasEntre(diaDe(agora.toISOString()), diaDe(ate));
  return { texto: dias <= 0 ? 'Termina hoje' : dias === 1 ? '1 dia restante' : `${dias} dias restantes`, encerrado: false };
}

/** Leva esta aba à página do cartão no Asaas, que devolve a pessoa a /conta?troca=... */
export function abrirPaginaDoCartao(url: string) {
  window.location.assign(url);
}
