import type { ItemDaNovidade, Novidade, SituacaoDaNovidade, TipoDoItemDaNovidade } from './api/tipos';
import type { VarianteDoSelo } from './componentes/Selo';

/** (termos, item 4) Os nomes, as cores e a ordem das novidades por versão. A situação vem da API, calculada pela publicação. */

export const TIPOS_DO_ITEM: readonly { valor: TipoDoItemDaNovidade; rotulo: string }[] = [
  { valor: 'novo', rotulo: 'Novo' },
  { valor: 'melhoria', rotulo: 'Melhoria' },
  { valor: 'correcao', rotulo: 'Correção' },
];

/** O rótulo e a cor de cada situação; a que já ficou para trás não leva o ponto. */
export const SITUACOES_DA_NOVIDADE: Record<SituacaoDaNovidade, { rotulo: string; variante: VarianteDoSelo; ponto: boolean }> = {
  'vai-sair': { rotulo: 'Vai sair', variante: 'aviso', ponto: true },
  'em-producao': { rotulo: 'Em produção', variante: 'sucesso', ponto: true },
  'ja-saiu': { rotulo: 'Já saiu', variante: 'neutro', ponto: false },
};

/** Os tetos da API (NovidadesV1). */
export const LIMITES_DA_NOVIDADE = { versao: 11, titulo: 120, previsao: 60, item: 300, itens: 50 } as const;

/** Da versão mais nova para a mais velha, como NÚMERO: a 9.10 vem antes da 9.9. */
export function porVersao(a: Pick<Novidade, 'versao'>, b: Pick<Novidade, 'versao'>): number {
  const [maiorA, menorA = 0] = a.versao.split('.').map(Number);
  const [maiorB, menorB = 0] = b.versao.split('.').map(Number);
  return maiorB - maiorA || menorB - menorA;
}

export const quantosItens = (itens: readonly ItemDaNovidade[]) => (itens.length === 1 ? '1 item' : `${itens.length} itens`);

const CAMPOS: Record<string, string> = { versao: 'Versão', titulo: 'Título', previsao: 'Previsão', itens: 'O que muda' };

/** O nome do campo na tela, no lugar do nome do contrato com que a API começa a recusa ("itens[2]: escreva o que muda."). */
export const comOCampoDaTela = (texto: string) => texto.replace(/^(\w+)(?:\[(\d+)\])?:/, (inteiro, campo: string, item?: string) =>
  (item ? `Item ${item}:` : CAMPOS[campo] ? `${CAMPOS[campo]}:` : inteiro));
