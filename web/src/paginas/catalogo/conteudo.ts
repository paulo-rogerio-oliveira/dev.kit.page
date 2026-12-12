// O conteúdo de um item editável (US #461) — o MESMO JSON que o dev.kit desktop grava, montado a partir do
// formulário com os mesmos campos e na MESMA ORDEM (a ordem das propriedades é a do arquivo): o `SkillJson` e o
// `TechPlanJson` do git.kit (a Rule; o nome interno segue o antigo Tech Plan) e o envelope `devkit-fluxo` do
// `FlowCatalogFiles`. As mensagens de erro são as do app, com o nome que a tela mostra (Rule), para o admin ver no
// site o que veria no dev.kit.

/** Os campos do formulário da skill (as listas como texto, uma linha por item). */
export interface CamposDaSkill {
  name: string;
  description: string;
  content: string;
  arguments: string;
  repositories: string;
  isCommand: boolean;
  isBackground: boolean;
  isPinned: boolean;
  /**
   * (US #878) "Usar para compilação dos repositórios" — o `CompilacaoDaSkill` do app e o `SkillDoCatalogo` da API, em três
   * estados: `true` marca, `false` DESMARCA (declarado) e ausente é NÃO DECLARADA — a skill guardada sem o campo, que volta
   * sem ele, e a API preserva a marcação do item gravado. Só vale na skill somente comando (`isCommand`).
   */
  isCompilation?: boolean;
  /**
   * (projeto visual, item 1) "Usar para pacote dos repositórios" — o `PacoteDaSkill` do app e a API, com a mesma regra da
   * compilação (três estados; só na somente comando) e EXCLUSIVA com ela: uma marcação por skill.
   */
  isPackage?: boolean;
}

/** Os campos do formulário da Rule. */
export interface CamposDoPlano {
  key: string;
  description: string;
  content: string;
  repository: string;
  onlyWithWorkItem: boolean;
  isRequired: boolean;
  isAgentInstruction: boolean;
  /** (US #687) As stacks da Rule (`dotnet`, `vb6`…): só vão ao arquivo quando existem — o hash das Rules sem stack não muda. */
  stack?: string;
  /** (US #687) O tipo da Rule (`impacto`), com a mesma regra da stack. */
  tipo?: string;
}

export const SKILL_VAZIA: CamposDaSkill = {
  name: '', description: '', content: '', arguments: '', repositories: '', isCommand: false, isBackground: false, isPinned: false,
};

export const PLANO_VAZIO: CamposDoPlano = {
  key: '', description: '', content: '', repository: '', onlyWithWorkItem: false, isRequired: false, isAgentInstruction: false,
};

/** O nome da skill é a pasta dela na máquina: minúsculas, números e hífen. */
export const NOME_DE_SKILL = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Uma lista em linhas (como o app aceita): sem as vazias, sem espaço nas pontas e sem repetição (maiúsculas à parte). */
function linhas(texto: string): string[] {
  const vistas = new Set<string>();
  return texto.split('\n').map((l) => l.trim()).filter((l) => {
    const chave = l.toLowerCase();
    if (!l || vistas.has(chave)) return false;
    vistas.add(chave);
    return true;
  });
}

/** O conteúdo como o app guarda: fim de linha do Unix e sem espaço no fim. */
const texto = (valor: string) => valor.replace(/\r\n/g, '\n').trimEnd();

/**
 * O JSON da skill — o `SkillJson.Export` do git.kit: indentado com dois espaços, os campos na ordem do arquivo. A marcação
 * de compilação (US #878) fecha o arquivo e só vai quando DECLARADA: a skill marcada sai byte a byte como a do app; a não
 * declarada sai como antes da marcação (e a API preserva a do item); o `false` vai na edição que desmarca — no conteúdo
 * canônico da API ele some, e o hash da skill desmarcada não muda.
 */
export function montarSkill(c: CamposDaSkill): string {
  return JSON.stringify({
    name: c.name.trim(),
    description: c.description.trim(),
    content: texto(c.content),
    arguments: linhas(c.arguments),
    repositories: linhas(c.repositories),
    isCommand: c.isCommand,
    isBackground: c.isBackground,
    isPinned: c.isPinned,
    ...(c.isCompilation === undefined ? {} : { isCompilation: c.isCompilation }),
    ...(c.isPackage === undefined ? {} : { isPackage: c.isPackage }),
  }, null, 2);
}

/** A recusa da skill marcada que não é somente comando — o texto do `CompilacaoDaSkill.SoSomenteComando` do app e da API. */
export function soSomenteComando(nome: string): string {
  return `A skill "${nome}" está marcada como de compilação (campo "isCompilation"), mas não é somente comando: `
    + 'a compilação roda no host, sem agente. Marque "somente comando" ou desmarque a compilação.';
}

/** (projeto visual, item 1) A recusa da skill de pacote que não é somente comando — o `PacoteDaSkill.SoSomenteComando` do app e da API. */
export function soSomenteComandoNoPacote(nome: string): string {
  return `A skill "${nome}" está marcada como a do pacote (campo "isPackage"), mas não é somente comando: `
    + 'o Gerar pacote roda o comando no executor, sem agente. Marque "somente comando" ou desmarque o pacote.';
}

/** (projeto visual, item 1) A recusa das duas marcações na mesma skill — o `PacoteDaSkill.ExclusivaComACompilacao` do app e da API. */
export function exclusivaComACompilacao(nome: string): string {
  return `A skill "${nome}" está marcada para a compilação e para o pacote (campos "isCompilation" e "isPackage"): `
    + 'uma marcação por skill. Desmarque uma das duas.';
}

/** (projeto visual, item 1) A recusa de marcar o pacote na skill que já é a de compilação — o `PacoteDaSkill.JaEDeCompilacao` do app. */
export function jaEDeCompilacao(nome: string): string {
  return `A skill "${nome}" já está marcada para a compilação: uma marcação por skill — desmarque a compilação antes de marcá-la para o pacote.`;
}

/** (projeto visual, item 1) O outro sentido da exclusividade — o `PacoteDaSkill.JaEDePacote` do app. */
export function jaEDePacote(nome: string): string {
  return `A skill "${nome}" já está marcada para o pacote: uma marcação por skill — desmarque o pacote antes de marcá-la para a compilação.`;
}

/** Os erros da skill antes de mandar à API — os textos do `SkillJson.Read`, e o do nome que vira pasta. */
export function validarSkill(c: CamposDaSkill): string[] {
  const erros: string[] = [];
  const nome = c.name.trim();
  if (!nome) erros.push('A skill está sem nome (campo "name").');
  else if (!NOME_DE_SKILL.test(nome)) erros.push(`O nome "${nome}" tem de usar só minúsculas, números e hífen (é a pasta da skill na máquina).`);
  if (!c.content.trim()) erros.push(`A skill "${nome}" veio sem conteúdo (campo "content").`);
  if (c.isCompilation === true && !c.isCommand) erros.push(soSomenteComando(nome));
  if (c.isPackage === true && !c.isCommand) erros.push(soSomenteComandoNoPacote(nome));
  if (c.isPackage === true && c.isCompilation === true) erros.push(exclusivaComACompilacao(nome));
  return erros;
}

/** Uma skill do catálogo marcada para o pacote: o nome e os repositórios dela (vazio = global) — o que a lista da API diz. */
export interface SkillDePacoteDoCatalogo { nome: string; repositorios: string[] }

/** O nome do repositório, como o app compara (`AgentWorkspace.ExtractRepositoryName`): o último segmento, sem `.git`. */
export function nomeDoRepositorio(repositorio: string): string {
  return repositorio.trim().replace(/[/\\]+$/, '').replace(/\.git$/i, '').split(/[/\\:]/).filter(Boolean).at(-1) ?? '';
}

/**
 * (projeto visual, item 1) A RESOLUÇÃO no repositório que o editor mostra embaixo da marcação de pacote — a regra do
 * `ResolucaoDoPacote` do app (a específica do repositório antes da global; duas no mesmo nível disputam) contra as outras skills
 * de pacote do MESMO catálogo. Vazia com a marcação desligada.
 */
export function resolucaoNoRepositorio(c: CamposDaSkill, outras: SkillDePacoteDoCatalogo[]): string {
  return trechosDaResolucao(c, outras).map((t) => t.texto).join('');
}

/** Um trecho da resolução: o texto e, nos nomes (repositório ou skill), a marca para a tela os mostrar em fonte de código. */
export interface TrechoDaResolucao { texto: string; nome?: boolean }

/** A resolução no repositório em trechos — o mesmo texto de `resolucaoNoRepositorio`, com os nomes separados. */
export function trechosDaResolucao(c: CamposDaSkill, outras: SkillDePacoteDoCatalogo[]): TrechoDaResolucao[] {
  if (c.isPackage !== true) return [];
  const nome = c.name.trim().toLowerCase();
  const repositorios = linhas(c.repositories).map(nomeDoRepositorio);
  const globais = outras.filter((s) => s.nome.toLowerCase() !== nome && s.repositorios.length === 0).map((s) => s.nome).sort();
  const concorrentes = concorrentesDoPacote(c, outras);
  const lista = (nomes: string[]): TrechoDaResolucao[] =>
    nomes.flatMap((n, i) => (i === 0 ? [{ texto: n, nome: true }] : [{ texto: ', ' }, { texto: n, nome: true }]));
  const trechos: TrechoDaResolucao[] = repositorios.length === 0
    ? [{ texto: 'Resolução: esta skill (global) vale em todo repositório sem skill específica marcada — a prévia de um front segue nativa' }]
    : [{ texto: 'Resolução em ' }, ...lista(repositorios), { texto: ': esta skill (específica do repositório)' },
      ...(globais.length > 0 ? [{ texto: ' · substitui ' }, ...lista(globais), { texto: ' (global)' }] : [])];
  if (concorrentes.length > 0) trechos.push({ texto: ' · disputa com ' }, ...lista(concorrentes));
  trechos.push({ texto: `. ${regraDaDisputa(repositorios.length === 0)}` });
  return trechos;
}

/**
 * (projeto visual, item 1, propostas skill-editor-board v9 e visual-skill-editor v3) A regra da disputa no salvar — o
 * `PacoteDaSkill.RegraDaDisputa` do app: duas específicas no mesmo repositório (ou duas globais) são recusadas ao salvar.
 */
export function regraDaDisputa(global: boolean): string {
  return global ? 'Duas globais são recusadas ao salvar.' : 'Duas específicas no mesmo repositório são recusadas ao salvar.';
}

/**
 * (projeto visual, item 1) As OUTRAS skills de pacote do catálogo que disputariam o mesmo nível desta se ela ficar marcada
 * — a regra do `PacoteDaSkill.Concorrentes` do app: a global com as globais; a específica com as que citam um repositório dela.
 */
export function concorrentesDoPacote(c: CamposDaSkill, outras: SkillDePacoteDoCatalogo[]): string[] {
  if (c.isPackage !== true) return [];
  const nome = c.name.trim().toLowerCase();
  const demais = outras.filter((s) => s.nome.toLowerCase() !== nome);
  const repositorios = linhas(c.repositories);
  if (repositorios.length === 0) return demais.filter((s) => s.repositorios.length === 0).map((s) => s.nome).sort();
  const meus = new Set(repositorios.map((r) => nomeDoRepositorio(r).toLowerCase()));
  return demais.filter((s) => s.repositorios.some((r) => meus.has(nomeDoRepositorio(r).toLowerCase()))).map((s) => s.nome).sort();
}

/** (projeto visual, item 1) O aviso da disputa ao marcar — o `SkillEditorViewModel.AvisoDeConcorrentesDoPacote` do app. */
export function avisoDeConcorrentesDoPacote(c: CamposDaSkill, concorrentes: string[]): string {
  const quem = concorrentes.map((n) => `"${n}"`).join(', ');
  const marcadas = concorrentes.length === 1 ? 'também está marcada' : 'também estão marcadas';
  return linhas(c.repositories).length === 0
    ? `Atenção: ${quem} ${marcadas} para o pacote sem repositório (global). ${regraDaDisputa(true)} Desmarque uma das duas.`
    : `Atenção: ${quem} ${marcadas} para o pacote de um repositório desta skill. ${regraDaDisputa(false)} Desmarque uma das duas.`;
}

/**
 * (projeto visual, item 1) A recusa de salvar a skill de pacote que ficaria no mesmo nível de outra marcada — o
 * `PacoteDaSkill.DisputaRecusada` do app (o mesmo texto no editor do desktop e no devcli).
 */
export function disputaRecusada(c: CamposDaSkill, concorrentes: string[]): string {
  const nome = c.name.trim();
  const quem = concorrentes.map((n) => `"${n}"`).join(', ');
  const marcadas = concorrentes.length === 1 ? 'também está marcada' : 'também estão marcadas';
  return linhas(c.repositories).length === 0
    ? `A skill "${nome}" não pode ficar marcada para o pacote: ${quem} ${marcadas} como global. ${regraDaDisputa(true)} Desmarque uma das duas.`
    : `A skill "${nome}" não pode ficar marcada para o pacote: ${quem} ${marcadas} para o pacote de um repositório dela. `
      + `${regraDaDisputa(false)} Desmarque uma das duas.`;
}

/**
 * O JSON da Rule — o `TechPlanJson.Export`: a chave (a identidade) abre o arquivo, as marcações o fecham, e a stack e o
 * tipo (US #687) vão por último, só quando existem.
 */
export function montarPlano(c: CamposDoPlano): string {
  const stack = (c.stack ?? '').split(/[,;\n]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const tipo = (c.tipo ?? '').trim().toLowerCase();
  return JSON.stringify({
    key: c.key.trim(),
    description: c.description.trim(),
    content: texto(c.content),
    repository: c.repository.trim(),
    onlyWithWorkItem: c.onlyWithWorkItem,
    isRequired: c.isRequired,
    isAgentInstruction: c.isAgentInstruction,
    ...(stack.length > 0 ? { stack: [...new Set(stack)].join(', ') } : {}),
    ...(tipo ? { tipo } : {}),
  }, null, 2);
}

// ----- US #687: o SKILL.md do editor de artefato -----

/** O SKILL.md da skill: o frontmatter com o nome e a descrição, e o conteúdo — o texto que o editor mostra. */
export function skillMarkdown(c: Pick<CamposDaSkill, 'name' | 'description' | 'content'>): string {
  return `---\nname: ${c.name.trim()}\ndescription: ${c.description.trim()}\n---\n\n${c.content.replace(/\r\n/g, '\n')}`;
}

/** O SKILL.md lido: o nome, a descrição e o conteúdo — ou os erros do frontmatter. */
export interface SkillMarkdownLido {
  name: string;
  description: string;
  content: string;
  erros: string[];
}

/** Lê o SKILL.md do editor: o frontmatter (entre as linhas `---`) com `name` e `description`, e o corpo. */
export function lerSkillMarkdown(md: string): SkillMarkdownLido {
  const linhasDoTexto = md.replace(/\r\n/g, '\n').split('\n');
  if (linhasDoTexto[0]?.trim() !== '---') return { name: '', description: '', content: md, erros: ['O SKILL.md começa pelo frontmatter (a linha ---).'] };
  const fim = linhasDoTexto.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (fim < 0) return { name: '', description: '', content: md, erros: ['O frontmatter do SKILL.md não fecha (falta a segunda linha ---).'] };
  const campos = new Map(linhasDoTexto.slice(1, fim).map((l) => {
    const corte = l.indexOf(':');
    return corte < 0 ? ['', ''] as const : [l.slice(0, corte).trim(), l.slice(corte + 1).trim()] as const;
  }));
  const erros: string[] = [];
  const name = campos.get('name') ?? '';
  const description = campos.get('description') ?? '';
  if (!name) erros.push('O frontmatter está sem o "name".');
  if (!description) erros.push('O frontmatter está sem a "description".');
  return { name, description, content: linhasDoTexto.slice(fim + 1).join('\n').replace(/^\n+/, ''), erros };
}

/** O tamanho do texto em UTF-8 — o que a API mede (o teto é 256 KB). */
export function tamanhoEmBytes(conteudo: string): number {
  return new TextEncoder().encode(conteudo).length;
}

/** O tamanho escrito como o rodapé do editor o mostra ("1,2 KB"). */
export function tamanhoLegivel(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB`;
}

/** O teto do conteúdo na API (256 KB). */
export const TAMANHO_MAXIMO_DO_CONTEUDO = 256 * 1024;

/** Os erros da Rule — os textos do `TechPlanJson.Read` (descrição e conteúdo são os obrigatórios). */
export function validarPlano(c: CamposDoPlano): string[] {
  const erros: string[] = [];
  const descricao = c.description.trim();
  if (!descricao) erros.push('A Rule está sem descrição (campo "description").');
  if (!c.content.trim()) erros.push(`A Rule "${descricao}" veio sem conteúdo (campo "content").`);
  return erros;
}

/** Lê o objeto do conteúdo guardado — a API o devolve como texto; uma versão que o devolva como objeto também serve. */
function objeto(conteudo: unknown): Record<string, unknown> {
  if (conteudo && typeof conteudo === 'object') return conteudo as Record<string, unknown>;
  try {
    const lido = JSON.parse(String(conteudo ?? '')) as unknown;
    return lido && typeof lido === 'object' ? lido as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

const campo = (o: Record<string, unknown>, nome: string) => (typeof o[nome] === 'string' ? o[nome] as string : '');
const marca = (o: Record<string, unknown>, nome: string) => o[nome] === true || o[nome] === 'true';
const lista = (o: Record<string, unknown>, nome: string) =>
  (Array.isArray(o[nome]) ? (o[nome] as unknown[]).map(String).join('\n') : campo(o, nome));

/**
 * A marcação de compilação DECLARADA (o `CompilacaoDaSkill.Ler` do app): o booleano, também como texto e como 0/1. O campo
 * ausente, nulo ou com outro valor (que a API nunca grava) fica NÃO DECLARADO: o editor não o manda, e a API preserva a
 * marcação do item.
 */
function compilacao(o: Record<string, unknown>, nome = 'isCompilation'): boolean | undefined {
  const bruto = o[nome];
  const valor = typeof bruto === 'string' ? bruto.trim().toLowerCase() : bruto;
  if (valor === true || valor === 'true' || valor === 1) return true;
  if (valor === false || valor === 'false' || valor === 0) return false;
  return undefined;
}

/** Os campos do formulário a partir da skill guardada (tolerante como o app: o que falta fica vazio). */
export function lerSkill(conteudo: unknown): CamposDaSkill {
  const o = objeto(conteudo);
  const marcacao = compilacao(o);
  // (projeto visual, item 1) A de pacote, pela mesma leitura: a não declarada não volta, e a API preserva a do item.
  const pacote = compilacao(o, 'isPackage');
  return {
    name: campo(o, 'name'), description: campo(o, 'description'), content: campo(o, 'content'),
    arguments: lista(o, 'arguments'), repositories: lista(o, 'repositories'),
    isCommand: marca(o, 'isCommand'), isBackground: marca(o, 'isBackground'), isPinned: marca(o, 'isPinned'),
    ...(marcacao === undefined ? {} : { isCompilation: marcacao }),
    ...(pacote === undefined ? {} : { isPackage: pacote }),
  };
}

/** Os campos do formulário a partir da Rule guardada. */
export function lerPlano(conteudo: unknown): CamposDoPlano {
  const o = objeto(conteudo);
  return {
    key: campo(o, 'key'), description: campo(o, 'description'), content: campo(o, 'content'), repository: campo(o, 'repository'),
    onlyWithWorkItem: marca(o, 'onlyWithWorkItem'), isRequired: marca(o, 'isRequired'), isAgentInstruction: marca(o, 'isAgentInstruction'),
    stack: campo(o, 'stack'), tipo: campo(o, 'tipo'),
  };
}

/** O texto do fluxo para o editor: o JSON guardado, indentado (o objeto que vier, como texto). */
export function textoDoFluxo(conteudo: unknown): string {
  if (conteudo && typeof conteudo === 'object') return JSON.stringify(conteudo, null, 2);
  const bruto = String(conteudo ?? '');
  try {
    return JSON.stringify(JSON.parse(bruto), null, 2);
  } catch {
    return bruto;
  }
}

/** Um passo da prévia do fluxo: o nó do desenho, o tipo dele e a skill que ele roda. */
export interface PassoDoFluxo {
  id: string;
  kind: string;
  skillName: string;
}

/** O fluxo lido do texto: o nome, a descrição e os passos — ou os erros que impedem salvar. */
export interface FluxoLido {
  nome: string;
  descricao: string;
  passos: PassoDoFluxo[];
  /** As Rules embutidas (`planos[]`): chegam à máquina junto com o fluxo. */
  planos: number;
  erros: string[];
}

/**
 * Confere o envelope `devkit-fluxo` (o que `devcli fluxos --exportar` grava): JSON válido, o `formato`, a `versao` 1,
 * o `nome` e o `desenho` com os nós. A validação completa (as referências, o desenho que o dev.kit lê) é da API;
 * esta é a que dá para fazer antes de mandar, e a que monta a prévia.
 */
export function lerFluxo(texto: string): FluxoLido {
  const vazio: FluxoLido = { nome: '', descricao: '', passos: [], planos: 0, erros: [] };
  if (!texto.trim()) return { ...vazio, erros: ['Cole o JSON do fluxo ou carregue o arquivo exportado pelo dev.kit.'] };

  let lido: unknown;
  try {
    lido = JSON.parse(texto);
  } catch (falha) {
    return { ...vazio, erros: [`O JSON do fluxo é inválido: ${falha instanceof Error ? falha.message : String(falha)}`] };
  }
  if (!lido || typeof lido !== 'object' || Array.isArray(lido)) return { ...vazio, erros: ['O JSON não descreve um fluxo (era esperado um objeto).'] };

  const o = lido as Record<string, unknown>;
  const erros: string[] = [];
  if (o.formato !== 'devkit-fluxo') erros.push('O arquivo não é um fluxo do dev.kit (o campo "formato" tem de ser "devkit-fluxo").');
  if (o.versao !== 1) erros.push(`A versão ${String(o.versao ?? '(ausente)')} do formato não é suportada (o site lê a versão 1).`);
  const nome = campo(o, 'nome').trim();
  if (!nome) erros.push('O fluxo está sem nome (campo "nome").');

  const desenho = o.desenho && typeof o.desenho === 'object' ? o.desenho as Record<string, unknown> : null;
  const nos = desenho && Array.isArray(desenho.nodes) ? desenho.nodes as Record<string, unknown>[] : null;
  if (!nos) erros.push('O fluxo está sem o desenho (campo "desenho" com os "nodes").');

  const passos = (nos ?? []).filter((n) => n && typeof n === 'object').map((n) => ({
    id: campo(n, 'id'), kind: campo(n, 'kind'), skillName: campo(n, 'skillName'),
  }));
  return { nome, descricao: campo(o, 'descricao'), passos, planos: Array.isArray(o.planos) ? o.planos.length : 0, erros };
}
