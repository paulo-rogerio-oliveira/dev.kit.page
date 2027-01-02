import type { LoginResponse, Papel, RecursoDoPlano } from './api/tipos';
import { liberaRecurso } from './planos';

/** (projeto sync) A rota do Remote control — o Board do site renomeado; o Board do app desktop não muda de nome. */
export const ROTA_DO_REMOTE_CONTROL = '/remote-control';
/** O caminho antigo do Board do site: os links, as notificações e o app instalado continuam chegando por ele. */
export const ROTA_ANTIGA_DO_BOARD = '/board';
/** (new-direction, item 6) A aba Documentação: o índice por tópico e o conteúdo, só com login. */
export const ROTA_DA_DOCUMENTACAO = '/documentacao';
/** (termos, item 3) As páginas institucionais, públicas: abrem com e sem login. */
export const ROTA_DOS_TERMOS = '/termos';
export const ROTA_DO_SOBRE = '/sobre';
/** (termos, item 5) O que cada versão traz: pública, com e sem login. */
export const ROTA_DAS_NOVIDADES = '/novidades';

/**
 * Destinos e acesso compartilhados pelo menu, pelas rotas e pelo retorno do login. `grupo` é a seção do menu:
 * `gestao` vira Administração para o admin e Empresa para o gestor; `nomes` troca o rótulo por papel; `recurso` é o
 * recurso do plano Pro (projeto sync): no Básico o destino continua no menu, marcado PRO, e abre o cartão do recurso Pro.
 * `foraDoMenu` tira o destino do menu do papel, que continua podendo abri-lo.
 * O Catálogo e Repositórios e convenções não são do usuário (projeto sync): ficam para o gestor e o admin.
 */
export const destinos = [
  { caminho: ROTA_DO_REMOTE_CONTROL, nome: 'Remote control', grupo: 'trabalho', recurso: 'controle-remoto' },
  { caminho: '/projetos', nome: 'Projetos', grupo: 'trabalho', recurso: 'projetos' },
  // (new-sync, item 11) Os produtos do usuário e as Rules deles: cada perfil vê só os próprios.
  { caminho: '/produtos', nome: 'Produtos', grupo: 'trabalho', recurso: 'projetos' },
  { caminho: '/design', nome: 'Design', grupo: 'trabalho', recurso: 'design' },
  { caminho: '/catalogo', nome: 'Catálogo', papeis: ['admin', 'gestor'], grupo: 'trabalho' },
  // (new-direction, item 6) A documentação do produto por tópico: todo perfil e plano logado, nunca anônima (GET /api/docs).
  { caminho: ROTA_DA_DOCUMENTACAO, nome: 'Documentação', grupo: 'trabalho' },
  // (termos, item 5) A página pública das novidades. As Novidades do menu do admin são o cadastro, que leva a ela pelo Ver no site.
  { caminho: ROTA_DAS_NOVIDADES, nome: 'Novidades', grupo: 'trabalho', foraDoMenu: ['admin'] },
  { caminho: '/dashboard', nome: 'Uso', nomes: { admin: 'Uso do dev.kit', gestor: 'Uso da empresa' }, papeis: ['admin', 'gestor'], grupo: 'gestao' },
  // (assinaturas-e-leads, item 8) Os leads e a situação do e-mail: só do admin.
  { caminho: '/leads', nome: 'Leads', papeis: ['admin'], grupo: 'gestao' },
  // (termos, item 4) O que cada versão traz: só o admin escreve.
  { caminho: '/novidades/gerenciar', nome: 'Novidades', papeis: ['admin'], grupo: 'gestao' },
  { caminho: '/empresas', nome: 'Empresas', papeis: ['admin'], grupo: 'gestao' },
  { caminho: '/usuarios', nome: 'Usuários', papeis: ['admin'], grupo: 'gestao' },
  { caminho: '/planos', nome: 'Planos', papeis: ['admin'], grupo: 'gestao' },
  { caminho: '/pagamentos', nome: 'Pagamentos', papeis: ['admin'], grupo: 'gestao' },
  { caminho: '/email', nome: 'E-mail', papeis: ['admin'], grupo: 'gestao' },
  { caminho: '/empresa/usuarios', nome: 'Usuários da empresa', papeis: ['gestor'], grupo: 'gestao' },
  { caminho: '/empresa/catalogo', nome: 'Catálogo da empresa', papeis: ['gestor'], grupo: 'gestao' },
  { caminho: '/empresa/conhecimento', nome: 'Repositórios e convenções', papeis: ['gestor'], grupo: 'gestao' },
  { caminho: '/relatos', nome: 'Relatos', papeis: ['admin', 'gestor'], grupo: 'gestao' },
  { caminho: '/conta', nome: 'Minha conta', grupo: 'conta' },
] as const;

export type GrupoDoMenu = (typeof destinos)[number]['grupo'];

/** O perfil que o topo mostra: o papel dev é o Usuário. */
export const PERFIS: Record<Papel, { rotulo: string; grupos: readonly GrupoDoMenu[]; inicio: string; ordem?: readonly string[] }> = {
  // A ordem do Trabalho do usuário é a da proposta navegacao-usuario v006: Projetos, Design e Remote control; os Produtos entram
  // depois dos Projetos (proposta produtos v001), e a Documentação vem por último (proposta nd-documentacao v2).
  dev: { rotulo: 'Usuário', grupos: ['trabalho', 'gestao', 'conta'], inicio: '/conta', ordem: ['/projetos', '/produtos', '/design', ROTA_DO_REMOTE_CONTROL, ROTA_DA_DOCUMENTACAO] },
  gestor: { rotulo: 'Gestor', grupos: ['gestao', 'trabalho', 'conta'], inicio: '/dashboard' },
  admin: { rotulo: 'Admin', grupos: ['gestao', 'trabalho', 'conta'], inicio: '/dashboard' },
};

export function papelDaNavegacao(sessao: LoginResponse): Papel {
  return sessao.papel ?? (sessao.ehAdmin ? 'admin' : 'gestor');
}
/** O início do perfil: o usuário na Minha conta (projeto sync); o gestor e o admin no Uso (/dashboard). */
export function inicioDaSessao(sessao: LoginResponse): string {
  return (PERFIS[papelDaNavegacao(sessao)] ?? PERFIS.dev).inicio;
}
/** O recurso do plano Pro de um caminho (o Remote control, os Projetos e o Design, inclusive a versão); nulo nos outros. */
export function recursoDoCaminho(caminho: string): RecursoDoPlano | null {
  const destino = destinoDoCaminho(caminho);
  return destino && 'recurso' in destino ? destino.recurso : null;
}
/** Se o destino é do Pro e a sessão está no Básico: o menu o marca PRO, e a rota abre o cartão do recurso Pro. */
export function exigePro(sessao: LoginResponse, caminho: string): boolean {
  const recurso = recursoDoCaminho(caminho);
  return recurso !== null && !liberaRecurso(sessao, recurso);
}
export function perfilDaSessao(sessao: LoginResponse) {
  const papel = papelDaNavegacao(sessao);
  return { papel, ...(PERFIS[papel] ?? PERFIS.dev) };
}
/** O rótulo do destino para o papel da sessão (o Uso vira Uso da empresa ou Uso do dev.kit). */
export function nomeDoDestino(sessao: LoginResponse, caminho: string): string | undefined {
  const destino = destinoDoCaminho(caminho);
  if (!destino) return undefined;
  const nomes = 'nomes' in destino ? destino.nomes as Partial<Record<Papel, string>> : undefined;
  return nomes?.[papelDaNavegacao(sessao)] ?? destino.nome;
}
export function tituloDoGrupo(sessao: LoginResponse, grupo: GrupoDoMenu): string {
  if (grupo === 'trabalho') return 'Trabalho';
  if (grupo === 'conta') return 'Conta';
  return papelDaNavegacao(sessao) === 'admin' ? 'Administração' : 'Empresa';
}
/** Se o destino entra no menu do papel (foraDoMenu). */
const noMenu = (destino: (typeof destinos)[number], papel: Papel) => !('foraDoMenu' in destino) || !(destino.foraDoMenu as readonly Papel[]).includes(papel);
/** O menu agrupado na ordem do perfil, só com os destinos que a sessão pode abrir (podeAbrir) e que são do menu dela. */
export function menuDaSessao(sessao: LoginResponse) {
  const { papel, grupos, ordem = [] } = perfilDaSessao(sessao);
  // A ordem própria do perfil vem primeiro; os demais destinos seguem a ordem da lista.
  const posicao = (caminho: string) => (ordem.includes(caminho) ? ordem.indexOf(caminho) : ordem.length);
  const ordenados = [...destinos].sort((a, b) => posicao(a.caminho) - posicao(b.caminho));
  return grupos.map(grupo => ({
    grupo,
    titulo: tituloDoGrupo(sessao, grupo),
    destinos: ordenados.filter(d => d.grupo === grupo && noMenu(d, papel) && podeAbrir(sessao, d.caminho))
      .map(d => ({ caminho: d.caminho, nome: nomeDoDestino(sessao, d.caminho)!, pro: exigePro(sessao, d.caminho) })),
  })).filter(g => g.destinos.length > 0);
}
/** O destino de um caminho; o /board antigo é o Remote control (o redirecionamento conserva a query e o hash). */
export function destinoDoCaminho(caminho: string) {
  const atual = caminho === ROTA_ANTIGA_DO_BOARD ? ROTA_DO_REMOTE_CONTROL : caminho;
  return destinos.find(d => d.caminho === atual || (d.caminho === '/design' && /^\/design\/[^/]+\/[^/]+\/v?\d+$/i.test(atual)));
}
export function podeAbrir(sessao: LoginResponse, caminho: string): boolean {
  const destino = destinoDoCaminho(caminho);
  if (destino) return !('papeis' in destino) || (destino.papeis as readonly string[]).includes(papelDaNavegacao(sessao));
  return ['/', '/aderir', '/definir-senha', '/comprar', '/compra-concluida', '/baixar', '/renovar', ROTA_DOS_TERMOS, ROTA_DO_SOBRE, '/catalogo-base'].includes(caminho);
}

/** Aceita somente rotas conhecidas, sem normalização para outro host ou rota. */
export function caminhoInterno(valor: unknown): string | null {
  if (typeof valor !== 'string' || valor.length > 4096 || !valor.startsWith('/') || valor.startsWith('//')) return null;
  try {
    const decodificado = decodeURIComponent(valor);
    if (/[\\\u0000-\u0020\u007f]/.test(decodificado.split(/[?#]/)[0]) || decodificado.startsWith('//')) return null;
    const url = new URL(valor, 'https://devkit.local');
    if (url.origin !== 'https://devkit.local' || url.pathname !== valor.split(/[?#]/)[0]) return null;
    return url.pathname;
  } catch { return null; }
}
export function destinoSeguro(sessao: LoginResponse, valor: unknown): string | null {
  const caminho = caminhoInterno(valor);
  return caminho && podeAbrir(sessao, caminho) ? valor as string : null;
}

/** Retorno determinístico, sem depender do histórico de outra aba ou site. */
export function retornoSeguro(sessao: LoginResponse, valor: unknown, atual: string): string | null {
  const seguro = destinoSeguro(sessao, valor);
  const caminho = caminhoInterno(seguro);
  if (!seguro || !caminho || caminho === atual || !destinoDoCaminho(caminho)) return null;
  const visitados = new Set([atual]);
  let proximo: string | null = seguro;
  for (let nivel = 0; proximo; nivel++) {
    const rota = caminhoInterno(proximo);
    if (nivel > 2 || !rota || visitados.has(rota) || !destinoSeguro(sessao, proximo)) return null;
    visitados.add(rota);
    proximo = new URL(proximo, 'https://devkit.local').searchParams.get('retorno');
  }
  return seguro;
}
export function comRetorno(destino: string, origem: string): string {
  const url = new URL(destino, 'https://devkit.local');
  url.searchParams.set('retorno', origem);
  return url.pathname + url.search + url.hash;
}
export function listaDeProjetos(consulta: URLSearchParams): string {
  const q = new URLSearchParams(consulta);
  ['projeto', 'slug', 'visao', 'retorno'].forEach(chave => q.delete(chave));
  return `/projetos${q.size ? `?${q}` : ''}`;
}
