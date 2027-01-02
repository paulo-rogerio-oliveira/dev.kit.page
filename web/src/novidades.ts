import type { ItemDaNovidade, Novidade, NovidadePublica, SituacaoDaNovidade, TipoDoItemDaNovidade } from './api/tipos';
import type { VarianteDoSelo } from './componentes/Selo';

/** (termos, itens 4 e 5) Os nomes, as cores e a ordem das novidades por versão. A situação vem da API, calculada pela publicação. */

export const TIPOS_DO_ITEM: readonly { valor: TipoDoItemDaNovidade; rotulo: string; variante: VarianteDoSelo }[] = [
  { valor: 'novo', rotulo: 'Novo', variante: 'sucesso' },
  { valor: 'melhoria', rotulo: 'Melhoria', variante: 'info' },
  { valor: 'correcao', rotulo: 'Correção', variante: 'aviso' },
];

/** O rótulo e a cor de cada situação; a que já ficou para trás não leva o ponto. */
export const SITUACOES_DA_NOVIDADE: Record<SituacaoDaNovidade, { rotulo: string; variante: VarianteDoSelo; ponto: boolean }> = {
  'vai-sair': { rotulo: 'Vai sair', variante: 'aviso', ponto: true },
  'em-producao': { rotulo: 'Em produção', variante: 'sucesso', ponto: true },
  'ja-saiu': { rotulo: 'Já saiu', variante: 'neutro', ponto: false },
};

/** Os filtros da página do site, com o texto de quando nenhuma versão cabe nele. O valor vai na URL (?situacao=); o Todas não vai. */
export const FILTROS_DAS_NOVIDADES: readonly { valor: '' | 'vai-sair' | 'ja-saiu'; rotulo: string; vazio: string }[] = [
  { valor: '', rotulo: 'Todas', vazio: 'Nenhuma novidade publicada ainda.' },
  { valor: 'vai-sair', rotulo: 'Vai sair', vazio: 'Nenhuma versão anunciada para sair no momento.' },
  { valor: 'ja-saiu', rotulo: 'Já saiu', vazio: 'Nenhuma das versões publicadas aqui saiu ainda.' },
];

/** As versões do filtro, na ordem da API: o Já saiu inclui a que está em produção. */
export const filtrarNovidades = (novidades: readonly NovidadePublica[], filtro: string) =>
  novidades.filter((n) => !filtro || (n.situacao === 'vai-sair') === (filtro === 'vai-sair'));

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
