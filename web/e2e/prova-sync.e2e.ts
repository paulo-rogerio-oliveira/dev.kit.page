import { expect, test, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * (new-sync, item 12) Cada conta entra no site e vê só os seus projetos e produtos. As contas são bernado e admin: na API local, criadas aqui
 * com senha sorteada; no site publicado, as das quatro chaves. A prova cria um projeto e um produto por conta, com o prefixo prova-sync e o
 * número desta execução, e apaga os dois no fim, também quando algo falha. Senha, token e resposta da API não vão para log, erro nem captura.
 */
type Nome = 'bernado' | 'admin';
interface Conta { nome: Nome; login: string; senha: string; token: string; page: Page; projeto: number; produto: number; antes: Map<string, string> }
interface Projeto { id: number; slug: string; nome: string; versao: number }
interface Produto { id: number; nome: string; versao: number; excluidoEm: string | null }

const RAIZ = fileURLToPath(new URL('../..', import.meta.url));
const PASTA = join(fileURLToPath(new URL('..', import.meta.url)), 'test-results', 'prova-sync');
const API_PUBLICADA = 'https://devkit-f0dydyh8bwgudaey.centralus-01.azurewebsites.net';
const CHAVES = ['usuario_site_bernado', 'senha_site_bernado', 'usuario_site_admin', 'senha_site_admin'];
const prefixo = `prova-sync-${randomBytes(4).toString('hex')}`;
const PRODUTO = `${prefixo} Portal`;

const contas = {} as Record<Nome, Conta>;
const criados = { projetos: new Set<number>(), produtos: new Set<number>() };
const linhas: string[] = [];
const paginas: Page[] = [];
let api = '';
let local = true;
let temProdutos = false;

function escrever(linha: string) {
  linhas.push(linha);
  console.log(linha);
}

const CASOS = ['Cada conta entra pela tela de login, uma vez', 'Cada conta tem um projeto e um produto da prova',
  ...['bernado', 'admin'].flatMap((nome) => [`A conta ${nome} vê só os seus projetos`, `A conta ${nome} vê só os seus produtos`]),
  'Não sobra projeto nem produto desta execução, e o que já existia continua igual'];

class FalhaDaProva extends Error {}

/**
 * O caso com o desfecho no log. O erro do Playwright cita o que a tela mostrava, e ele grava um retrato da página aberta: aqui ele vira só o
 * lugar da falha, com as páginas já fechadas para o que elas mostravam.
 */
async function caso(nome: string, executar: () => Promise<string>) {
  try {
    escrever(`PROVADO      ${nome} — ${await executar()}`);
  } catch (erro) {
    const motivo = erro instanceof FalhaDaProva ? erro.message : `linha ${/prova-sync\.e2e\.ts:(\d+)/.exec((erro as Error).stack ?? '')?.[1] ?? 'desconhecida'} do roteiro`;
    escrever(`FALHOU       ${nome} — ${motivo}`);
    for (const page of paginas) await page.goto('about:blank').catch(() => undefined);
    throw new FalhaDaProva(`${nome}: ${motivo}`);
  }
}

function naoProvado(nome: string, motivo: string) {
  escrever(`NÃO PROVADO  ${nome} — ${motivo}`);
  test.skip(true, motivo);
}

/** Uma chamada à API com a sessão que o navegador já abriu. O erro leva só o método, a rota e o status. */
async function pedir<T>(token: string, metodo: string, rota: string, corpo?: object, aceita: number[] = []): Promise<{ status: number; dados: T }> {
  const id = Number(/^\/api\/(?:projetos|produtos)\/(\d+)/.exec(rota)?.[1] ?? 0);
  const daProva = rota.startsWith('/api/projetos') ? criados.projetos : criados.produtos;
  if (metodo !== 'GET' && id > 0 && !daProva.has(id)) throw new FalhaDaProva(`a prova não grava no que não criou: ${metodo} ${rota}`);
  let resposta: Response;
  try {
    resposta = await fetch(api + rota, {
      method: metodo,
      headers: { Accept: 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...(corpo && { 'Content-Type': 'application/json' }) },
      body: corpo && JSON.stringify(corpo),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new FalhaDaProva(`${metodo} ${rota}: sem resposta`);
  }
  if (!resposta.ok && !aceita.includes(resposta.status)) throw new FalhaDaProva(`${metodo} ${rota}: ${resposta.status}`);
  const texto = await resposta.text();
  return { status: resposta.status, dados: (resposta.ok && texto ? JSON.parse(texto) : null) as T };
}

/** As contas da API local: a administração vem do manifesto da prévia, e as senhas são sorteadas nesta execução. */
async function criarContas(): Promise<{ nome: Nome; login: string; senha: string }[]> {
  const manifesto = JSON.parse(readFileSync(join(RAIZ, '.devkit', 'previa.json'), 'utf8')) as { contas: { login: string; senha: string; papel: string }[] };
  const { login, senha } = manifesto.contas.find((c) => c.papel === 'admin')!;
  const { token } = (await pedir<{ token: string }>('', 'POST', '/api/auth/login', { login, senha })).dados;
  const prontas = [];
  for (const nome of ['bernado', 'admin'] as const) {
    const conta = { nome, login: `${nome}.prova`, senha: `Pv1!${randomBytes(16).toString('hex')}` };
    const { usuario, senhaTemporaria } = (await pedir<{ usuario: { id: number }; senhaTemporaria: string }>(token, 'POST', '/api/usuarios',
      { login: conta.login, nome, papel: nome === 'admin' ? 'admin' : 'dev', empresaId: null })).dados;
    if (nome !== 'admin') await pedir(token, 'PUT', `/api/usuarios/${usuario.id}/plano`, { plano: 'pro' });
    const primeira = (await pedir<{ token: string }>('', 'POST', '/api/auth/login', { login: conta.login, senha: senhaTemporaria })).dados;
    await pedir(primeira.token, 'POST', '/api/auth/trocar-senha', { senhaAtual: senhaTemporaria, novaSenha: conta.senha });
    prontas.push(conta);
  }
  return prontas;
}

/** Preenche sem o Playwright registrar o valor: o fill o escreveria no erro e no relatório. */
const preencher = (campo: Locator, valor: string) => campo.evaluate((e, v) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, v);
  e.dispatchEvent(new Event('input', { bubbles: true }));
}, valor);

/** O login pela tela, uma vez por conta; o que a prova cria usa essa mesma sessão. */
async function entrar(page: Page, login: string, senha: string): Promise<string> {
  await page.goto('/login');
  await preencher(page.getByLabel('Login', { exact: true }), login);
  await preencher(page.getByLabel('Senha', { exact: true }), senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((url) => url.pathname !== '/login');
  return await page.evaluate(() => (JSON.parse(sessionStorage.getItem('devkitpage.sessao') ?? '{}') as { token?: string }).token ?? '');
}

/** O id e a versão do que a conta já tinha: a prova confere no fim que nada mudou. */
async function retrato(token: string): Promise<Map<string, string>> {
  const projetos = (await pedir<Projeto[]>(token, 'GET', '/api/projetos')).dados.filter((p) => !criados.projetos.has(p.id));
  const produtos = temProdutos ? (await pedir<Produto[]>(token, 'GET', '/api/produtos')).dados.filter((p) => !criados.produtos.has(p.id)) : [];
  return new Map([...projetos.map((p) => [`projeto ${p.id}`, String(p.versao)] as const), ...produtos.map((p) => [`produto ${p.id}`, String(p.versao)] as const)]);
}

/** O que esta execução criou na conta, também quando a resposta da criação se perdeu: o prefixo sorteado só existe nela. */
async function reconhecer(conta: Conta) {
  for (const p of (await pedir<Projeto[]>(conta.token, 'GET', '/api/projetos')).dados.filter((p) => p.slug.startsWith(prefixo))) criados.projetos.add(p.id);
  if (temProdutos)
    for (const p of (await pedir<Produto[]>(conta.token, 'GET', '/api/produtos')).dados.filter((p) => p.nome.startsWith(prefixo))) criados.produtos.add(p.id);
}

async function criar(conta: Conta) {
  const slug = `${prefixo}-${conta.nome}`;
  conta.projeto = (await pedir<Projeto>(conta.token, 'PUT', '/api/projetos', {
    slug, nome: `${prefixo} da ${conta.nome}`, nivel: 'usuario', time: '', repositorios: ['https://github.com/acme/portal'], branch: `feature/dev/projeto-${slug}`,
    semanaConvertida: false, definicao: 'Projeto da prova da sincronização.', anexos: [], autonomia: false, paralelismo: 1, destinoDaPr: 'main', situacao: 'aguardando', versao: null,
    itens: [{ numero: 1, titulo: `Item da ${conta.nome}`, descricao: '', fluxo: '', repositorios: [], componentes: [], dependencias: [], onda: 1, workItemId: 0, situacao: 'planejado', branch: '' }],
  })).dados.id;
  criados.projetos.add(conta.projeto);
  if (!temProdutos) return;
  conta.produto = (await pedir<Produto>(conta.token, 'POST', '/api/produtos', { nome: PRODUTO, descricao: '' })).dados.id;
  criados.produtos.add(conta.produto);
  await pedir(conta.token, 'POST', `/api/produtos/${conta.produto}/rules`, { descricao: `Regra da ${conta.nome}`, conteudo: 'Só para a prova.' });
}

/** Só a lista, com o que não é da prova coberto: a conta de verdade tem outros projetos e produtos. */
async function capturar(lista: Locator, itens: string, arquivo: string) {
  await lista.screenshot({ path: join(PASTA, arquivo), mask: [lista.locator(itens).filter({ hasNotText: prefixo })], maskColor: '#c9ced6' });
}

function versao(): string {
  try {
    if (local) {
      const git = (...args: string[]) => execFileSync('git', args, { cwd: RAIZ, encoding: 'utf8' }).trim();
      return `commit ${git('rev-parse', '--short=12', 'HEAD')}${git('status', '--porcelain', '--', 'api', 'web/src') ? ', com alterações ainda sem commit' : ''}`;
    }
    const ultimo = (workflow: string) => (JSON.parse(execFileSync('gh', ['run', 'list', '--workflow', workflow, '--status', 'success', '--limit', '1', '--json', 'headSha,updatedAt'],
      { cwd: RAIZ, encoding: 'utf8' })) as { headSha: string; updatedAt: string }[]);
    const maisNovo = (lista: { headSha: string; updatedAt: string }[]) => lista.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    const daApi = maisNovo([...ultimo('develop_devkit.yml'), ...ultimo('main_devkit.yml')]);
    const daWeb = maisNovo(ultimo('azure-static-web-apps-black-forest-00e9a2410.yml'));
    return `API no commit ${daApi.headSha.slice(0, 12)} (${daApi.updatedAt}), site no commit ${daWeb.headSha.slice(0, 12)} (${daWeb.updatedAt}), pelo último deploy com sucesso`;
  } catch {
    return 'não informada (o git ou o gh não respondeu)';
  }
}

test.describe.serial('prova-sync no site', () => {
  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(180_000);
    local = info.project.name === 'local';
    const faltam = local ? [] : CHAVES.filter((c) => !process.env[c]?.trim());
    test.skip(faltam.length > 0, `NÃO RODOU, e não conta como prova: faltam ${faltam.join(', ')}`);
    api = local ? `http://127.0.0.1:${process.env.DEVKIT_PREVIA_API_PORT ?? 5299}` : (process.env.DEVKIT_PROVA_SYNC_URL ?? API_PUBLICADA).replace(/\/$/, '');
    mkdirSync(PASTA, { recursive: true });
    escrever(`Prova do site com bernado e admin · ${local ? 'API local' : 'site publicado'} · ${new Date().toISOString()}`);
    escrever(`Versão: ${versao()}`);
    escrever(`Execução ${prefixo}`);
    const credenciais = local ? await criarContas() : [
      { nome: 'bernado' as const, login: process.env.usuario_site_bernado!.trim(), senha: process.env.senha_site_bernado!.trim() },
      { nome: 'admin' as const, login: process.env.usuario_site_admin!.trim(), senha: process.env.senha_site_admin!.trim() },
    ];
    await caso(CASOS[0], async () => {
      for (const c of credenciais) {
        const page = await (await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport })).newPage();
        paginas.push(page);
        const conta: Conta = { ...c, page, token: await entrar(page, c.login, c.senha), projeto: 0, produto: 0, antes: new Map() };
        if (!conta.token) throw new FalhaDaProva(`a conta ${c.nome} não entrou`);
        contas[c.nome] = conta;
      }
      temProdutos = (await pedir(contas.bernado.token, 'GET', '/api/produtos', undefined, [404, 503])).status === 200;
      for (const conta of Object.values(contas)) conta.antes = await retrato(conta.token);
      return 'bernado e admin, cada uma no seu navegador';
    });
    await caso(CASOS[1], async () => {
      for (const conta of Object.values(contas)) await criar(conta);
      return temProdutos ? 'com o mesmo nome de produto nas duas' : 'só o projeto: a API ainda não tem os produtos da conta';
    });
  });

  for (const [nome, outra] of [['bernado', 'admin'], ['admin', 'bernado']] as const) {
    test(`${nome} vê só os seus projetos`, async () => {
      await caso(`A conta ${nome} vê só os seus projetos`, async () => {
        const { page, projeto } = contas[nome];
        await page.goto(`/projetos?projeto=${projeto}`);
        const lista = page.getByRole('complementary', { name: 'Projetos sincronizados' });
        await expect(lista.getByText(`${prefixo} da ${nome}`, { exact: true })).toBeVisible();
        await expect(page.getByRole('article', { name: 'Detalhe do projeto' })).toBeVisible();
        await expect(lista.getByText(`${prefixo} da ${outra}`)).toHaveCount(0);
        await capturar(lista, '.projeto-resumo', `${local ? 'local' : 'publicado'}-projetos-${nome}.png`);
        // Pelo endereço do projeto da outra conta, nada dele aparece.
        await page.goto(`/projetos?projeto=${contas[outra].projeto}`);
        await page.waitForLoadState('networkidle');   // a ausência só vale depois da resposta da API
        await expect(lista.getByText(`${prefixo} da ${nome}`, { exact: true })).toBeVisible();
        await expect(page.getByText(`${prefixo} da ${outra}`)).toHaveCount(0);
        await expect(page.getByText(`Item da ${outra}`)).toHaveCount(0);
        return `o projeto da ${outra} não aparece na lista nem pelo endereço dele`;
      });
    });

    test(`${nome} vê só os seus produtos`, async () => {
      const titulo = `A conta ${nome} vê só os seus produtos`;
      if (!temProdutos) naoProvado(titulo, 'espera a publicação da API: ela ainda não tem os produtos da conta');
      await caso(titulo, async () => {
        const { page, produto } = contas[nome];
        await page.goto(`/produtos?produto=${produto}`);
        const lista = page.getByRole('region', { name: 'Seus produtos' });
        // As duas contas têm um produto com este nome: cada uma vê um só, com a Rule dela.
        await expect(lista.getByRole('button', { name: new RegExp(PRODUTO) })).toHaveCount(1);
        await expect(page.getByText(`Regra da ${nome}`).first()).toBeVisible();
        await expect(page.getByText(`Regra da ${outra}`)).toHaveCount(0);
        await capturar(lista, 'li', `${local ? 'local' : 'publicado'}-produtos-${nome}.png`);
        await page.goto(`/produtos?produto=${contas[outra].produto}`);
        await page.waitForLoadState('networkidle');   // a ausência só vale depois da resposta da API
        await expect(lista).toBeVisible();
        await expect(page.getByText(`Regra da ${outra}`)).toHaveCount(0);
        return `o produto de mesmo nome da ${outra} não se mistura nem abre pelo endereço dele`;
      });
    });
  }

  test.afterAll(async () => {
    if (!contas.bernado) return;
    try {
      await caso(CASOS[CASOS.length - 1], async () => {
        for (const conta of Object.values(contas)) {
          await reconhecer(conta);
          for (const p of (await pedir<Projeto[]>(conta.token, 'GET', '/api/projetos')).dados.filter((p) => criados.projetos.has(p.id)))
            await pedir(conta.token, 'DELETE', `/api/projetos/${p.id}`, undefined, [404]);
          for (const p of temProdutos ? (await pedir<Produto[]>(conta.token, 'GET', '/api/produtos')).dados.filter((p) => criados.produtos.has(p.id)) : [])
            await pedir(conta.token, 'DELETE', `/api/produtos/${p.id}?versao=${p.versao}&confirmar=true`);
        }
        let anteriores = 0;
        for (const conta of Object.values(contas)) {
          const sobras = (await pedir<Projeto[]>(conta.token, 'GET', '/api/projetos')).dados.filter((p) => p.slug.startsWith('prova-sync')).length
            + (temProdutos ? (await pedir<Produto[]>(conta.token, 'GET', '/api/produtos')).dados.filter((p) => !p.excluidoEm && p.nome.startsWith('prova-sync')).length : 0);
          if (sobras > 0) throw new FalhaDaProva(`sobraram ${sobras} na conta ${conta.nome}`);
          const depois = await retrato(conta.token);
          const mudaram = [...conta.antes].filter(([chave, versao]) => depois.get(chave) !== versao).length;
          if (mudaram > 0) throw new FalhaDaProva(`${mudaram} anteriores mudaram na conta ${conta.nome} durante a prova, que não grava neles: repita com a conta parada`);
          anteriores += conta.antes.size;
        }
        return `${criados.projetos.size} projeto(s) e ${criados.produtos.size} produto(s) apagados; ${anteriores} anteriores na mesma versão`;
      });
    } finally {
      for (const nome of CASOS.filter((c) => !linhas.some((l) => l.includes(`  ${c} —`)))) escrever(`NÃO PROVADO  ${nome} — não chegou a rodar`);
      const conta = (inicio: string) => linhas.filter((l) => l.startsWith(inicio)).length;
      escrever(`RESULTADO    ${conta('PROVADO')} provado(s), ${conta('FALHOU')} com falha, ${conta('NÃO PROVADO')} não provado(s)`);
      const texto = linhas.join('\n') + '\n';
      writeFileSync(join(PASTA, `prova-sync-site-${local ? 'local' : 'publicado'}.log`), texto);
      for (const { senha, token } of Object.values(contas)) if (texto.includes(senha) || texto.includes(token)) throw new FalhaDaProva('o log da prova tem credencial');
    }
  });
});
