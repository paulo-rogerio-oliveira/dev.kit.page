import type { FormaDeCompra, FormaDePagamento, PeriodicidadeDoPlano, SituacaoDaCompra } from './api/tipos';

/**
 * (pagamento-asaas, item 2) As regras do checkout no site: a máscara e os dígitos verificadores do CPF/CNPJ (as mesmas de
 * RegrasDosPagamentos.Documento na API, inclusive o CNPJ alfanumérico da IN RFB 2.229/2024), o telefone opcional e os
 * nomes das formas e das situações. A API confere tudo de novo: aqui é só para o comprador corrigir antes de enviar.
 */

/** As formas que o site vende. O boleto saiu (assinaturas-e-leads): a API o recusa sempre, mesmo que a configuração o liste. */
export const FORMAS_DE_PAGAMENTO: readonly FormaDeCompra[] = ['pix', 'cartao'];

export const NOME_DA_FORMA: Record<FormaDePagamento, string> = { pix: 'Pix', boleto: 'Boleto', cartao: 'Cartão de crédito' };

export const DESCRICAO_DA_FORMA: Record<FormaDeCompra, string> = {
  pix: 'QR Code agora. Antes de cada vencimento, o Pix da renovação chega por e-mail.',
  cartao: 'Na página segura do Asaas, com cobrança automática. O cartão não passa pelo dev.kit.',
};

/**
 * Como a assinatura renova, antes de pagar: no Pix nada é debitado sozinho; no cartão a cobrança se repete no mesmo cartão
 * (o texto do cartão é o da proposta comprar v3, bugs-v9).
 */
export function comoRenova(forma: FormaDeCompra, periodicidade: PeriodicidadeDoPlano): string {
  const periodo = periodicidade === 'mensal' ? 'mês' : 'ano';
  return forma === 'pix'
    ? `Cinco dias antes, enviamos o Pix do próximo ${periodo} por e-mail. Nada é debitado sozinho.`
    : 'A renovação é automática no mesmo cartão; cancele quando quiser.';
}

/** Até quando vai o acesso de quem paga em `inicio` (dd/mm/aaaa): a conta da API (PeriodoPago.Fim), um mês ou um ano pelo dia UTC, sem passar do fim do mês. */
export function acessoAte(periodicidade: PeriodicidadeDoPlano, inicio = new Date()): string {
  const mes = inicio.getUTCMonth() + (periodicidade === 'mensal' ? 1 : 12);
  const ultimoDia = new Date(Date.UTC(inicio.getUTCFullYear(), mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(inicio.getUTCFullYear(), mes, Math.min(inicio.getUTCDate(), ultimoDia))).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}

export const NOME_DA_SITUACAO: Record<SituacaoDaCompra, string> = {
  pendente: 'Aguardando o pagamento',
  paga: 'Paga',
  vencida: 'Vencida',
  estornada: 'Estornada',
  cancelada: 'Cancelada',
};

/** As situações em que a compra não anda mais sem uma cobrança nova (o "gerar de novo"). */
export const SITUACOES_ENCERRADAS: readonly SituacaoDaCompra[] = ['vencida', 'estornada', 'cancelada'];

/** Só as letras e os dígitos do documento, em maiúsculas (o CNPJ alfanumérico), até 14 posições. */
export function limparDocumento(texto: string): string {
  return texto.replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 14);
}

/**
 * A máscara enquanto digita: até 11 dígitos, a do CPF (000.000.000-00); com 12 ou mais posições, ou com letra, a do CNPJ
 * (00.000.000/0000-00). Os separadores entram só depois do trecho que fecham, para não travar o apagar.
 */
export function mascararDocumento(texto: string): string {
  const limpo = limparDocumento(texto);
  const cnpj = limpo.length > 11 || /[A-Z]/.test(limpo);
  const partes = cnpj ? [2, 3, 3, 4, 2] : [3, 3, 3, 2];
  const separadores = cnpj ? ['.', '.', '/', '-'] : ['.', '.', '-'];
  let saida = '';
  let posicao = 0;
  partes.forEach((tamanho, i) => {
    const trecho = limpo.slice(posicao, posicao + tamanho);
    if (!trecho) return;
    if (i > 0) saida += separadores[i - 1];
    saida += trecho;
    posicao += tamanho;
  });
  return saida;
}

function digitoDoMod11(valores: number[], pesos: number[]): number {
  const soma = valores.reduce((total, v, i) => total + v * pesos[i], 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

function cpfValido(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || new Set(cpf).size === 1) return false;
  const n = [...cpf].map(Number);
  return digitoDoMod11(n.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]) === n[9]
    && digitoDoMod11(n.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === n[10];
}

/** O CNPJ numérico ou alfanumérico: 12 posições [0-9A-Z] (o valor é o código ASCII menos 48) e 2 dígitos verificadores. */
function cnpjValido(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || new Set(cnpj).size === 1) return false;
  const n = [...cnpj].map((c) => c.charCodeAt(0) - 48);
  return digitoDoMod11(n.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === n[12]
    && digitoDoMod11(n.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === n[13];
}

/** Se o texto é um CPF ou um CNPJ válido pelos dígitos verificadores (com ou sem pontuação). */
export function documentoValido(texto: string): boolean {
  const limpo = texto.replace(/[^0-9a-z]/gi, '').toUpperCase();
  return limpo.length === 11 ? cpfValido(limpo) : limpo.length === 14 ? cnpjValido(limpo) : false;
}

/** A máscara do telefone: (11) 98765-4321 com 11 dígitos, (11) 3456-7890 com 10. */
export function mascararTelefone(texto: string): string {
  const d = texto.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  const meio = d.length === 11 ? 5 : 4;
  const resto = d.slice(2);
  return resto.length <= meio ? `(${d.slice(0, 2)}) ${resto}` : `(${d.slice(0, 2)}) ${resto.slice(0, meio)}-${resto.slice(meio)}`;
}

/** O telefone é opcional: vazio vale; senão, 10 ou 11 dígitos (DDD + número), como a API confere. */
export function telefoneValido(texto: string): boolean {
  const d = texto.replace(/\D/g, '');
  return d.length === 0 || d.length === 10 || d.length === 11;
}

/** (bugs-v9) A máscara do CEP enquanto digita: 00000-000, o hífen só depois do quinto dígito. */
export function mascararCep(texto: string): string {
  const d = texto.replace(/\D/g, '').slice(0, 8);
  return d.length <= 5 ? d : `${d.slice(0, 5)}-${d.slice(5)}`;
}

/** O CEP tem os 8 dígitos, como RegrasDosPagamentos.Cep na API. */
export function cepValido(texto: string): boolean {
  return texto.replace(/\D/g, '').length === 8;
}

/** O tamanho máximo do número do endereço (RegrasDosPagamentos.TamanhoMaximoDoNumero na API). */
export const TAMANHO_MAXIMO_DO_NUMERO = 10;

/** "21/12/2026 às 23:59" (horário de Brasília) para a expiração do Pix; nulo sem data legível. */
export function quandoExpira(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return null;
  const dia = data.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const hora = data.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  return `${dia} às ${hora}`;
}

/** O dia yyyy-MM-dd (um vencimento, o fim do acesso) como 21/12/2026. */
export function diaPorExtenso(dia: string | null | undefined): string | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia ?? '');
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : null;
}

/** O intervalo do polling da situação da compra. */
export const INTERVALO_DO_POLLING_MS = 4000;
