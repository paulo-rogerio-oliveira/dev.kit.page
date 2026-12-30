/**
 * (new-sync, item 11) Os produtos do usuário e as Rules deles (Contracts/V1/ProdutosV1.cs). Cada um só alcança os próprios; o
 * catálogo da empresa é outro cadastro. O nome que o dev.kit mostra da Rule é a `descricao`; a `chave` é fixa e nasce dela.
 */
export interface RuleDoProduto {
  id: number; chave: string; descricao: string;
  /** Nulo na lista; inteiro no detalhe e na resposta de quem grava. */
  conteudo: string | null;
  stack: string; repositorio: string; obrigatoria: boolean; somenteComWorkItem: boolean; instrucaoDoAgente: boolean;
  versao: number; alteradaEm: string; excluidaEm?: string | null;
  /** Falso na Rule guardada só no site: a máquina a retira ao sincronizar. */
  ativa: boolean;
}

export interface ProdutoDoUsuario {
  id: number; nome: string; descricao: string; versao: number; alteradoEm: string; excluidoEm?: string | null; rules: RuleDoProduto[];
}

export interface EnvioDoProduto { nome: string; descricao: string; versao?: number }
export interface EnvioDaRule {
  descricao: string; conteudo: string; versao?: number; stack: string; repositorio: string;
  obrigatoria: boolean; somenteComWorkItem: boolean; instrucaoDoAgente: boolean; ativa: boolean;
}
export interface ProjetoComProduto { id: number; slug: string; nome: string }
export interface UsoDoProduto { produto: number; projetos: ProjetoComProduto[] }

/** O `codigo` do 409 de excluir um produto que projetos usam; o corpo traz os `projetos`. */
export const CODIGO_EM_USO = 'produto-em-uso';

/** Os limites do contrato: o do nome é o `RegrasDosCatalogos.ProdutoValido`; os outros, o `ProdutosV1`. */
export const LIMITES_DO_PRODUTO = { nome: 80, descricao: 500, nomeDaRule: 200, stack: 200, repositorio: 300 } as const;

/** O nome para comparar, como a API e o dev.kit comparam: sem espaço nas pontas e sem diferença de caixa. */
export const nomeNormalizado = (nome: string) => nome.trim().toLowerCase();

const quantas = (n: number, uma: string, varias: string) => `${n} ${n === 1 ? uma : varias}`;

/** "4 Rules · 2 projetos". Sem saber os projetos (`null`), só as Rules: o resumo não diz que ninguém usa. */
export function resumoDoProduto(rules: number, projetos: number | null): string {
  const partes = [rules === 0 ? 'sem Rules' : quantas(rules, 'Rule', 'Rules')];
  if (projetos) partes.push(quantas(projetos, 'projeto', 'projetos'));
  else if (projetos === 0 && rules > 0) partes.push('nenhum projeto');
  return partes.join(' · ');
}

/** Quando a Rule vale, em uma frase, pelas condições que o dev.kit confere: a stack, o repositório e o work item. */
export function quandoVale(rule: Pick<RuleDoProduto, 'stack' | 'repositorio' | 'somenteComWorkItem' | 'instrucaoDoAgente'>): string {
  if (rule.instrucaoDoAgente) return 'Perfil do agente, escolhido na execução';
  const repositorio = rule.repositorio.replace(/\.git$/i, '').split(/[/\\:]/).filter(Boolean).at(-1);
  const onde = [rule.stack && `nas tasks com ${rule.stack}`, repositorio && `no repositório ${repositorio}`].filter(Boolean).join(', ');
  return `Vale ${onde || 'em todas as tasks do produto'}${rule.somenteComWorkItem ? ', só com work item' : ''}`;
}

/** A última gravação do cadastro: a do produto ou a de uma Rule dele. */
export function ultimaGravacao(produto: ProdutoDoUsuario): string {
  return [produto.alteradoEm, ...produto.rules.map((r) => r.alteradaEm)].reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
}

/** Um produto que o Novo projeto oferece. */
export interface ProdutoOferecido { nome: string; rules: number; soNoSite: boolean }

/** Os produtos da máquina e, depois, os que só o site tem; o mesmo nome aparece uma vez, com a contagem da máquina. */
export function produtosOferecidos(daMaquina: readonly { nome: string; rules?: number }[], doSite: readonly ProdutoDoUsuario[]): ProdutoOferecido[] {
  const naMaquina = new Set(daMaquina.map((p) => nomeNormalizado(p.nome)));
  return [
    ...daMaquina.map((p) => ({ nome: p.nome, rules: p.rules ?? 0, soNoSite: false })),
    ...doSite.filter((p) => !naMaquina.has(nomeNormalizado(p.nome)))
      .map((p) => ({ nome: p.nome, rules: p.rules.filter((r) => r.ativa).length, soNoSite: true })),
  ];
}
