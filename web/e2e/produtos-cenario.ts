import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { definirPlano, garantirSenhaDefinitiva } from './admin';
import { API, NOVA_SENHA } from './ambiente';

/** O cabeçalho de quem entrou, para falar com a API como o dev.kit da máquina fala. */
export type Cabecalho = { Authorization: string };

export async function comoAdmin(request: APIRequestContext): Promise<Cabecalho> {
  await garantirSenhaDefinitiva(request);
  const { token } = await (await request.post(`${API}/api/auth/login`, { data: { login: 'admin', senha: NOVA_SENHA } })).json() as { token: string };
  return { Authorization: `Bearer ${token}` };
}

/** Uma conta de demonstração com a senha definitiva, no plano pedido. */
export async function novaConta(request: APIRequestContext, admin: Cabecalho, login: string, nome: string, plano: 'basico' | 'pro'): Promise<Cabecalho> {
  const criada = await request.post(`${API}/api/usuarios`, { headers: admin, data: { login, nome, papel: 'dev', empresaId: null } });
  expect(criada.ok(), await criada.text()).toBeTruthy();
  const { senhaTemporaria } = await criada.json() as { senhaTemporaria: string };
  if (plano === 'pro') await definirPlano(request, login);
  const { token } = await (await request.post(`${API}/api/auth/login`, { data: { login, senha: senhaTemporaria } })).json() as { token: string };
  const troca = await request.post(`${API}/api/auth/trocar-senha`, { headers: { Authorization: `Bearer ${token}` }, data: { senhaAtual: senhaTemporaria, novaSenha: NOVA_SENHA } });
  expect(troca.ok(), await troca.text()).toBeTruthy();
  return { Authorization: `Bearer ${(await troca.json() as { token: string }).token}` };
}

export async function entrar(page: Page, login: string) {
  await page.goto('/login');
  await page.getByLabel('Login', { exact: true }).fill(login);
  await page.getByLabel('Senha', { exact: true }).fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL(/\/conta$/);
}

export interface ProdutoGravado { id: number; nome: string; versao: number; excluidoEm: string | null; rules: RuleGravada[] }
export interface RuleGravada { id: number; chave: string; descricao: string; conteudo: string | null; versao: number; excluidaEm: string | null }

async function enviar<T>(request: APIRequestContext, quem: Cabecalho, metodo: 'post' | 'put', caminho: string, data: object): Promise<T> {
  const r = await request[metodo](`${API}/api/produtos${caminho}`, { headers: quem, data });
  expect(r.ok(), await r.text()).toBeTruthy();
  return await r.json() as T;
}

/** As chamadas que o dev.kit faz ao sincronizar (ProdutosDoUsuarioClient do git.kit), sem os campos que só o site conhece. */
export const maquina = (request: APIRequestContext, quem: Cabecalho) => ({
  listar: async () => await (await request.get(`${API}/api/produtos?excluidos=true`, { headers: quem })).json() as ProdutoGravado[],
  obter: async (id: number) => await (await request.get(`${API}/api/produtos/${id}`, { headers: quem })).json() as ProdutoGravado,
  criarProduto: (nome: string, descricao = '') => enviar<ProdutoGravado>(request, quem, 'post', '', { nome, descricao }),
  criarRule: (produto: number, descricao: string, conteudo: string, mais: object = {}) =>
    enviar<RuleGravada>(request, quem, 'post', `/${produto}/rules`, { descricao, conteudo, ...mais }),
  alterarRule: (produto: number, rule: RuleGravada, conteudo: string) =>
    enviar<RuleGravada>(request, quem, 'put', `/${produto}/rules/${rule.id}`, { descricao: rule.descricao, conteudo, versao: rule.versao }),
});

export async function gravarProjeto(request: APIRequestContext, quem: Cabecalho, slug: string, nome: string, produtos: string[], descricaoDoItem = '') {
  const r = await request.put(`${API}/api/projetos`, { headers: quem, data: {
    slug, nome, nivel: 'usuario', time: '', repositorios: ['https://github.com/acme/portal'], branch: `feature/dev/projeto-${slug}`, semanaConvertida: false,
    definicao: 'Projeto de demonstração.', anexos: [], autonomia: true, paralelismo: 1, destinoDaPr: 'main', situacao: 'aguardando', versao: null, produtos,
    itens: [{ numero: 1, titulo: 'Tela de pedidos', descricao: descricaoDoItem, fluxo: 'Tela', repositorios: [], componentes: ['Web'], dependencias: [], onda: 1, workItemId: 0,
      situacao: 'planejado', branch: `feature/dev/projeto-${slug}-item-1` }],
  } });
  expect(r.ok(), await r.text()).toBeTruthy();
}

/** A página inteira cabe na largura da tela. */
export async function semRolagemLateral(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}
