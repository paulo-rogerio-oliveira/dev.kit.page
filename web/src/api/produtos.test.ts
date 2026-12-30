import { produtosOferecidos, quandoVale, resumoDoProduto, ultimaGravacao, type ProdutoDoUsuario } from './produtos';

const rule = { stack: '', repositorio: '', somenteComWorkItem: false, instrucaoDoAgente: false };

describe('Produtos: os textos da lista (new-sync, item 11)', () => {
  it.each([
    [0, 0, 'sem Rules'], [0, 2, 'sem Rules · 2 projetos'], [1, 1, '1 Rule · 1 projeto'], [4, 2, '4 Rules · 2 projetos'], [4, 0, '4 Rules · nenhum projeto'],
    // Sem conseguir ler os projetos, a lista não diz que ninguém usa.
    [4, null, '4 Rules'],
  ])('%i Rules e %s projetos: "%s"', (rules, projetos, texto) => expect(resumoDoProduto(rules, projetos)).toBe(texto));

  it.each([
    [{}, 'Vale em todas as tasks do produto'],
    [{ stack: 'angular' }, 'Vale nas tasks com angular'],
    [{ repositorio: 'https://github.com/acme/portal.git' }, 'Vale no repositório portal'],
    [{ stack: 'dotnet', repositorio: 'portal-api', somenteComWorkItem: true }, 'Vale nas tasks com dotnet, no repositório portal-api, só com work item'],
    [{ instrucaoDoAgente: true, stack: 'dotnet' }, 'Perfil do agente, escolhido na execução'],
  ])('quando vale %j: "%s"', (campos, texto) => expect(quandoVale({ ...rule, ...campos })).toBe(texto));
});

it('a última gravação é a mais nova entre o produto e as Rules', () => {
  const produto = { alteradoEm: '2026-12-27T10:00:00Z', rules: [{ alteradaEm: '2026-12-27T09:00:00+00:00' }, { alteradaEm: '2026-12-27T11:30:00.5+00:00' }] };
  expect(ultimaGravacao(produto as ProdutoDoUsuario)).toBe('2026-12-27T11:30:00.5+00:00');
});

it('os produtos da máquina vêm primeiro e o mesmo nome não se repete', () => {
  const doSite = [{ nome: ' portal ', rules: [] }, { nome: 'Cobrança', rules: [{ ativa: true }, { ativa: false }] }] as unknown as ProdutoDoUsuario[];
  expect(produtosOferecidos([{ nome: 'Portal' }], doSite)).toEqual([
    { nome: 'Portal', rules: 0, soNoSite: false }, { nome: 'Cobrança', rules: 1, soNoSite: true },
  ]);
});
