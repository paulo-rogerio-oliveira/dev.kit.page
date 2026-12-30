import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import type { ProdutoDoUsuario, ProjetoComProduto, RuleDoProduto } from '../api/produtos';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenDoDev, tokenDoGestor, tokenValido } from '../testes/servidor';

const ONTEM = new Date(Date.now() - 24 * 3_600_000).toISOString();
const rule = (id: number, descricao: string, mais: Partial<RuleDoProduto> = {}): RuleDoProduto => ({
  id, chave: descricao.toLowerCase().replaceAll(' ', '-'), descricao, conteudo: `Texto de ${descricao}`, stack: '', repositorio: '', obrigatoria: false,
  somenteComWorkItem: false, instrucaoDoAgente: false, versao: 1, alteradaEm: ONTEM, ativa: true, ...mais,
});

/** A API dos produtos em memória, com a regra que a tela depende: a versão lida decide o conflito, e a resposta é o gravado. */
function comApi(produtos: ProdutoDoUsuario[], usos: Record<number, ProjetoComProduto[]> = {}) {
  const gravacoes: { metodo: string; caminho: string; corpo: Record<string, unknown> | null }[] = [];
  const achar = (id: unknown) => produtos.find((p) => p.id === Number(id) && !p.excluidoEm);
  const recusa = (status: number, detail: string, mais = {}) => HttpResponse.json({ detail, ...mais }, { status });
  const anotar = async (request: Request) => {
    const url = new URL(request.url);
    const corpo = request.method === 'DELETE' ? null : await request.json() as Record<string, unknown>;
    gravacoes.push({ metodo: request.method, caminho: url.pathname + url.search, corpo });
    return corpo ?? {};
  };
  const agora = () => new Date().toISOString();
  servidor.use(
    http.get(`${API}/api/produtos`, () => HttpResponse.json(produtos.filter((p) => !p.excluidoEm)
      .map((p) => ({ ...p, rules: p.rules.filter((r) => !r.excluidaEm).map((r) => ({ ...r, conteudo: null })) })))),
    http.get(`${API}/api/produtos/projetos`, () => HttpResponse.json(produtos.map((p) => ({ produto: p.id, projetos: usos[p.id] ?? [] })))),
    http.get(`${API}/api/produtos/:id/projetos`, ({ params }) => HttpResponse.json(usos[Number(params.id)] ?? [])),
    http.get(`${API}/api/produtos/:id`, ({ params }) => { const p = achar(params.id); return p ? HttpResponse.json(p) : recusa(404, 'Produto não encontrado.'); }),
    http.post(`${API}/api/produtos`, async ({ request }) => {
      const corpo = await anotar(request);
      const criado = { id: 90 + produtos.length, nome: String(corpo.nome).trim(), descricao: String(corpo.descricao), versao: 1, alteradoEm: agora(), rules: [] };
      produtos.push(criado);
      return HttpResponse.json(criado, { status: 201 });
    }),
    http.put(`${API}/api/produtos/:id`, async ({ request, params }) => {
      const corpo = await anotar(request);
      const p = achar(params.id);
      if (!p) return recusa(404, 'Produto não encontrado.');
      if (p.versao !== corpo.versao) return recusa(409, `O produto mudou (v${p.versao}): releia e envie de novo.`, { atual: p });
      const repetido = produtos.find((x) => x !== p && x.nome.toLowerCase() === String(corpo.nome).toLowerCase());
      if (repetido) return recusa(409, `Você já tem o produto ${corpo.nome}: altere o que existe.`, { atual: repetido });
      Object.assign(p, { nome: corpo.nome, descricao: corpo.descricao, versao: p.versao + 1, alteradoEm: agora() });
      // Como na API: a gravação responde na visão da máquina, com a inativa marcada como excluída.
      return HttpResponse.json({ ...p, rules: p.rules.map((r) => (r.ativa ? r : { ...r, conteudo: null, excluidaEm: r.alteradaEm })) });
    }),
    http.delete(`${API}/api/produtos/:id`, async ({ request, params }) => {
      await anotar(request);
      const p = achar(params.id)!;
      const projetos = usos[p.id] ?? [];
      if (projetos.length && !request.url.includes('confirmar=true')) return recusa(409, 'Em uso.', { codigo: 'produto-em-uso', projetos });
      p.excluidoEm = agora();
      return HttpResponse.json({ produto: p, projetos });
    }),
    http.post(`${API}/api/produtos/:id/rules`, async ({ request, params }) => {
      const corpo = await anotar(request);
      const criada = rule(500, String(corpo.descricao), { ...corpo, versao: 1, alteradaEm: agora() });
      achar(params.id)!.rules.push(criada);
      return HttpResponse.json(criada, { status: 201 });
    }),
    http.put(`${API}/api/produtos/:id/rules/:rule`, async ({ request, params }) => {
      const { versao, ...corpo } = await anotar(request);
      const r = achar(params.id)?.rules.find((x) => x.id === Number(params.rule) && !x.excluidaEm);
      if (!r) return recusa(404, 'Rule não encontrada neste produto.');
      if (r.versao !== versao) return recusa(409, `A Rule mudou (v${r.versao}): releia e envie de novo.`, { atual: r });
      Object.assign(r, corpo, { versao: r.versao + 1, alteradaEm: agora() });
      return HttpResponse.json(r);
    }),
    http.delete(`${API}/api/produtos/:id/rules/:rule`, async ({ request, params }) => {
      await anotar(request);
      const r = achar(params.id)!.rules.find((x) => x.id === Number(params.rule))!;
      r.excluidaEm = agora();
      return HttpResponse.json(r);
    }),
  );
  return { produtos, gravacoes };
}

const projeto = (id: number, nome: string) => ({ id, slug: nome.toLowerCase(), nome });
const portal = (): ProdutoDoUsuario => ({
  id: 3, nome: 'Portal', descricao: 'Site de pedidos', versao: 4, alteradoEm: ONTEM,
  rules: [
    rule(31, 'Contrato da API', { stack: 'dotnet', versao: 2 }), rule(32, 'Migração antiga', { ativa: false }),
    rule(33, 'Já excluída', { excluidaEm: ONTEM, conteudo: null }),
  ],
});
const cobranca = (): ProdutoDoUsuario => ({ id: 5, nome: 'API de cobrança', descricao: '', versao: 1, alteradoEm: ONTEM, rules: [] });

const lista = async () => within(await screen.findByRole('region', { name: 'Seus produtos' }));
const detalhe = async (nome: string) => within(await screen.findByRole('region', { name: nome }));
const abrirRule = async (nome: string) => userEvent.click(await screen.findByRole('button', { name: `Editar a Rule ${nome}` }));

describe('Produtos: a lista e os estados (new-sync, item 11)', () => {
  it('lista os produtos com as Rules e os projetos, abre o do endereço e não mostra a Rule excluída', async () => {
    comApi([portal(), cobranca()], { 3: [projeto(1, 'Pedidos'), projeto(2, 'Entregas')] });
    renderizar('/produtos?produto=3', tokenDoDev());
    const itens = await lista();
    await waitFor(() => expect(itens.getByRole('button', { name: /Portal/ })).toHaveTextContent('Portal2 Rules · 2 projetos'));
    expect(itens.getByRole('button', { name: /API de cobrança/ })).toHaveTextContent('sem Rules');
    expect(itens.getByRole('button', { name: /Portal/ })).toHaveAttribute('aria-current', 'true');
    const cadastro = await detalhe('Portal');
    expect(cadastro.getByLabelText('Nome')).toHaveValue('Portal');
    expect(cadastro.getByText('Vale nas tasks com dotnet')).toBeInTheDocument();
    const linhas = cadastro.getAllByRole('listitem');
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toHaveTextContent('Contrato da API');
    expect(linhas[0]).toHaveTextContent('Ativa');
    expect(linhas[1]).toHaveTextContent('Inativa');
    // Salvo ontem: o selo leva a data, e não finge que foi agora.
    expect(cadastro.getByText(/^Salvo em \d\d\/\d\d/)).toBeInTheDocument();
  });

  it('NEGATIVO: carregando e com a API fora, a tela não diz que não há produtos; tentar de novo lê', async () => {
    let fora = true;
    servidor.use(
      http.get(`${API}/api/produtos/projetos`, () => HttpResponse.json([])),
      http.get(`${API}/api/produtos`, async () => { await delay(30); return fora ? HttpResponse.json({ detail: 'O banco não respondeu.' }, { status: 503 }) : HttpResponse.json([]); }),
    );
    renderizar('/produtos', tokenDoDev());
    expect(await screen.findByText('Carregando os seus produtos…')).toBeInTheDocument();
    expect(screen.queryByText('Nenhum produto ainda')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Novo produto' })).toBeDisabled();
    expect(await screen.findByRole('alert')).toHaveTextContent('O banco não respondeu.');
    expect(screen.queryByText('Nenhum produto ainda')).not.toBeInTheDocument();
    fora = false;
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { name: 'Nenhum produto ainda' })).toBeInTheDocument();
  });

  it('sem conseguir ler os projetos, a lista só conta as Rules', async () => {
    comApi([portal()]);
    servidor.use(http.get(`${API}/api/produtos/projetos`, () => HttpResponse.json({}, { status: 500 })));
    renderizar('/produtos', tokenDoDev());
    expect(await (await lista()).findByRole('button', { name: /Portal/ })).toHaveTextContent(/2 Rules$/);
  });

  it('a API recusa o acesso: diz o motivo, sem lista nem criação', async () => {
    servidor.use(
      http.get(`${API}/api/produtos/projetos`, () => HttpResponse.json({}, { status: 403 })),
      http.get(`${API}/api/produtos`, () => HttpResponse.json({ detail: 'Os Projetos são do plano Pro.', codigo: 'plano-basico' }, { status: 403 })),
    );
    renderizar('/produtos', tokenDoDev());
    expect(await screen.findByRole('heading', { name: 'Você não tem acesso aos Produtos' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Os Projetos são do plano Pro.');
    expect(screen.queryByRole('button', { name: /Novo produto/ })).not.toBeInTheDocument();
  });

  it.each([['o gestor', tokenDoGestor()], ['o admin', tokenValido()]])('%s abre os próprios produtos, sem ler o catálogo da empresa', async (_quem, sessao) => {
    comApi([portal()]);
    const caminhos: string[] = [];
    const ouvir = ({ request }: { request: Request }) => { caminhos.push(new URL(request.url).pathname); };
    servidor.events.on('request:start', ouvir);
    try {
      renderizar('/produtos', sessao);
      await detalhe('Portal');
      expect(caminhos.filter((c) => /catalogo|empresas/.test(c))).toEqual([]);
    } finally { servidor.events.removeListener('request:start', ouvir); }
  });
});

describe('Produtos: gravar', () => {
  it('cria o produto e só então libera as Rules', async () => {
    const { gravacoes } = comApi([]);
    renderizar('/produtos', tokenDoDev());
    await screen.findByRole('heading', { name: 'Nenhum produto ainda' });
    await userEvent.click(screen.getByRole('button', { name: '+ Novo produto' }));
    const novo = await detalhe('Novo produto');
    expect(novo.queryByRole('button', { name: '+ Nova Rule' })).not.toBeInTheDocument();
    await userEvent.click(novo.getByRole('button', { name: 'Criar produto' }));
    expect(novo.getByRole('alert')).toHaveTextContent('Informe o nome do produto.');
    expect(gravacoes).toEqual([]);
    await userEvent.type(novo.getByLabelText('Nome'), 'Aplicativo móvel');
    await userEvent.type(novo.getByLabelText('Descrição'), 'Em Kotlin{Enter}e Swift');
    await userEvent.click(novo.getByRole('button', { name: 'Criar produto' }));

    const criado = await detalhe('Aplicativo móvel');
    expect(gravacoes).toEqual([{ metodo: 'POST', caminho: '/api/produtos', corpo: { nome: 'Aplicativo móvel', descricao: 'Em Kotlin e Swift' } }]);
    expect(criado.getByRole('heading', { name: 'Aplicativo móvel' })).toHaveFocus();
    expect(criado.getByRole('button', { name: '+ Nova Rule' })).toBeEnabled();
    expect((await lista()).getByRole('button', { name: /Aplicativo móvel/ })).toHaveAttribute('aria-current', 'true');
  });

  it('cancelar o primeiro produto volta ao estado vazio, também depois de descartar o que foi escrito', async () => {
    const { gravacoes } = comApi([]);
    renderizar('/produtos', tokenDoDev());
    await screen.findByRole('heading', { name: 'Nenhum produto ainda' });
    await userEvent.click(screen.getByRole('button', { name: '+ Novo produto' }));
    await userEvent.click((await detalhe('Novo produto')).getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('heading', { name: 'Nenhum produto ainda' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Novo produto' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Novo produto' })).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: '+ Novo produto' }));
    const cadastro = await detalhe('Novo produto');
    await userEvent.type(cadastro.getByLabelText('Nome'), 'Portal');
    await userEvent.click(cadastro.getByRole('button', { name: 'Cancelar' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Sair sem salvar?' })).getByRole('button', { name: 'Descartar e sair' }));
    expect(await screen.findByRole('heading', { name: 'Nenhum produto ainda' })).toBeInTheDocument();
    expect(gravacoes).toEqual([]);
  });

  it('cancelar com outros produtos volta ao que estava aberto', async () => {
    comApi([cobranca(), portal()]);
    renderizar('/produtos?produto=3', tokenDoDev());
    await detalhe('Portal');
    await userEvent.click(screen.getByRole('button', { name: '+ Novo produto' }));
    await userEvent.click((await detalhe('Novo produto')).getByRole('button', { name: 'Cancelar' }));
    expect((await detalhe('Portal')).getByLabelText('Nome')).toHaveValue('Portal');
  });

  it('o Salvar do topo com a Rule recusada diz que o produto foi salvo e a Rule não', async () => {
    const { gravacoes } = comApi([portal()]);
    renderizar('/produtos', tokenDoDev());
    await abrirRule('Contrato da API');
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Descrição'), ' novos');
    await userEvent.type(cadastro.getByLabelText('Texto'), ' Mais.');
    servidor.use(http.put(`${API}/api/produtos/3/rules/:rule`, () => HttpResponse.json({ detail: 'O banco não respondeu.' }, { status: 503 }), { once: true }));
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    expect(await cadastro.findByRole('alert')).toHaveTextContent('O produto foi salvo, mas a Rule não. O banco não respondeu.');
    expect(cadastro.getByText('Alteração não salva')).toBeInTheDocument();
    // De novo, só a Rule vai.
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    expect(await cadastro.findByText(/^Salvo às/)).toBeInTheDocument();
    expect(gravacoes.map((g) => g.caminho.split('/').length)).toEqual([4, 6]);
  });

  it('"Salvo" só aparece depois da resposta, e a falha conserva o que foi escrito', async () => {
    comApi([portal()]);
    renderizar('/produtos', tokenDoDev());
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Descrição'), ' novos');
    expect(cadastro.getByText('Alteração não salva')).toBeInTheDocument();
    let responder = () => {};
    servidor.use(http.put(`${API}/api/produtos/3`, async () => {
      await new Promise<void>((ok) => { responder = ok; });
      return HttpResponse.json({ detail: 'O banco não respondeu.' }, { status: 503 });
    }, { once: true }));
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    expect(await cadastro.findByText('Salvando…')).toBeInTheDocument();
    expect(cadastro.queryByText(/^Salvo/)).not.toBeInTheDocument();
    await waitFor(() => { responder(); expect(cadastro.getByRole('alert')).toHaveTextContent('Não foi salvo. O banco não respondeu.'); });
    expect(cadastro.queryByText(/^Salvo/)).not.toBeInTheDocument();
    expect(cadastro.getByLabelText('Descrição')).toHaveValue('Site de pedidos novos');

    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    expect(await cadastro.findByText(/^Salvo às \d\d:\d\d$/)).toBeInTheDocument();
    // A resposta marca a inativa como excluída para a máquina; na tela ela continua.
    expect(cadastro.getByText('Migração antiga')).toBeInTheDocument();
  });

  it('a Rule longa, com acento e código, vai inteira e volta igual', async () => {
    const texto = `# Padrão das telas\n\n\`\`\`ts\nconst ação = (x: string) => \`\${x} <b>&amp;</b>\`; // "aspas" e 'apóstrofo'\n\tif (a && b) { return "ç ã é 漢字 🚀"; }\n\`\`\`\n${'Linha com até 100 colunas, sem cortar nada no meio do caminho. '.repeat(900)}fim`;
    const { gravacoes, produtos } = comApi([{ ...portal(), rules: [rule(31, 'Contrato da API', { conteudo: texto })] }]);
    renderizar('/produtos', tokenDoDev());
    await abrirRule('Contrato da API');
    const cadastro = await detalhe('Portal');
    expect(cadastro.getByLabelText('Nome da Rule')).toHaveFocus();
    expect(cadastro.getByLabelText('Texto')).toHaveValue(texto);
    await userEvent.type(cadastro.getByLabelText('Stack (vazia: todas)'), 'angular');
    await userEvent.click(cadastro.getByRole('checkbox', { name: 'Ativa' }));
    expect(cadastro.getByText('Inativa: fica guardada aqui e sai das suas máquinas ao sincronizar.')).toBeInTheDocument();
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar Rule' }));

    // O foco volta ao Editar da linha, já com a condição e a situação novas.
    await waitFor(() => expect(cadastro.getByRole('button', { name: 'Editar a Rule Contrato da API' })).toHaveFocus());
    expect(cadastro.getByRole('listitem')).toHaveTextContent('Vale nas tasks com angularInativa');
    expect(gravacoes).toHaveLength(1);
    expect(gravacoes[0].corpo).toEqual({ descricao: 'Contrato da API', conteudo: texto, stack: 'angular', repositorio: '', obrigatoria: false,
      somenteComWorkItem: false, instrucaoDoAgente: false, ativa: false, versao: 1 });
    expect(produtos[0].rules[0].conteudo).toBe(texto);
  });

  it('a Rule nova exige nome e texto, e o Salvar do topo grava o produto e a Rule aberta', async () => {
    const { gravacoes } = comApi([portal()]);
    renderizar('/produtos', tokenDoDev());
    const cadastro = await detalhe('Portal');
    await userEvent.click(cadastro.getByRole('button', { name: '+ Nova Rule' }));
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar Rule' }));
    expect(cadastro.getAllByRole('listitem').map((i) => i.textContent)).toEqual(['Informe o nome da Rule.', 'Informe o texto da Rule.']);
    await userEvent.type(cadastro.getByLabelText('Nome da Rule'), 'Mensagens ao cliente');
    await userEvent.type(cadastro.getByLabelText('Texto'), 'Sem jargão.');
    await userEvent.type(cadastro.getByLabelText('Nome'), ' novo');
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    const renomeado = await detalhe('Portal novo');
    expect(await renomeado.findByText('Mensagens ao cliente')).toBeInTheDocument();
    expect(gravacoes.map((g) => `${g.metodo} ${g.caminho}`)).toEqual(['PUT /api/produtos/3', 'POST /api/produtos/3/rules']);
    expect(renomeado.getByText(/^Salvo às/)).toBeInTheDocument();
  });

  it('renomear o produto usado avisa que os projetos o citam pelo nome', async () => {
    comApi([portal()], { 3: [projeto(1, 'Pedidos')] });
    renderizar('/produtos', tokenDoDev());
    await waitFor(async () => expect((await lista()).getByRole('button', { name: /Portal/ })).toHaveTextContent('1 projeto'));
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Nome'), ' 2');
    expect(cadastro.getByText(/1 projeto cita este produto pelo nome atual/)).toBeInTheDocument();
  });

  it('nome repetido é erro, e não conflito; a recusa da API usa o nome do campo da tela', async () => {
    comApi([portal(), cobranca()]);
    renderizar('/produtos?produto=3', tokenDoDev());
    const cadastro = await detalhe('Portal');
    await userEvent.clear(cadastro.getByLabelText('Nome'));
    await userEvent.type(cadastro.getByLabelText('Nome'), 'API de cobrança');
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    expect(await cadastro.findByRole('alert')).toHaveTextContent('Você já tem o produto API de cobrança');
    expect(cadastro.queryByRole('button', { name: 'Ficar com a minha' })).not.toBeInTheDocument();
    servidor.use(http.put(`${API}/api/produtos/3`, () => HttpResponse.json({ detail: 'descricao: tem senha, token ou chave.' }, { status: 400 })));
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(cadastro.getByRole('alert')).toHaveTextContent('Não foi salvo. Descrição: tem senha, token ou chave.'));
  });
});

describe('Produtos: o conflito com a versão de uma máquina', () => {
  async function emConflito() {
    const api = comApi([portal()]);
    renderizar('/produtos', tokenDoDev());
    await abrirRule('Contrato da API');
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Texto'), ' meu');
    // O dev.kit envia a versão dele enquanto a pessoa edita.
    Object.assign(api.produtos[0].rules[0], { conteudo: 'Texto da máquina', versao: 7 });
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar Rule' }));
    expect(await cadastro.findByRole('heading', { name: 'Esta Rule mudou em outra máquina' })).toHaveFocus();
    expect(cadastro.getByLabelText('Texto, a sua')).toHaveTextContent('Texto de Contrato da API meu');
    expect(cadastro.getByLabelText('Texto, a gravada')).toHaveTextContent('Texto da máquina');
    // Só o que difere, e nada gravado antes da escolha.
    expect(cadastro.getAllByRole('term')).toHaveLength(1);
    expect(api.produtos[0].rules[0].conteudo).toBe('Texto da máquina');
    expect(cadastro.queryByText(/^Salvo/)).not.toBeInTheDocument();
    return { ...api, cadastro };
  }

  it('ficar com a minha regrava sobre a versão nova', async () => {
    const { cadastro, produtos, gravacoes } = await emConflito();
    await userEvent.click(cadastro.getByRole('button', { name: 'Ficar com a minha' }));
    expect(await cadastro.findByText(/^Salvo às/)).toBeInTheDocument();
    expect(gravacoes.at(-1)!.corpo!.versao).toBe(7);
    expect(produtos[0].rules[0].conteudo).toBe('Texto de Contrato da API meu');
  });

  it('ficar com a gravada não grava nada e mostra a da máquina', async () => {
    const { cadastro, produtos, gravacoes } = await emConflito();
    await userEvent.click(cadastro.getByRole('button', { name: 'Ficar com a gravada' }));
    expect(cadastro.getByText('Ficou a versão gravada.')).toBeInTheDocument();
    expect(gravacoes).toHaveLength(1);
    expect(produtos[0].rules[0].versao).toBe(7);
    await abrirRule('Contrato da API');
    expect(cadastro.getByLabelText('Texto')).toHaveValue('Texto da máquina');
  });

  it('com o produto já salvo pelo Salvar do topo, o conflito da Rule diz isso, também quando se repete', async () => {
    const produto = portal();
    const contrato = produto.rules.find((r) => r.descricao === 'Contrato da API')!;
    comApi([produto]);
    renderizar('/produtos', tokenDoDev());
    await abrirRule('Contrato da API');
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Descrição'), ' novos');
    await userEvent.type(cadastro.getByLabelText('Texto'), ' Mais.');
    contrato.versao += 1;
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    expect(await cadastro.findByText(/O produto foi salvo; a sua Rule, ainda não: escolha/)).toBeInTheDocument();
    expect(cadastro.queryByText(/Nada seu foi salvo/)).not.toBeInTheDocument();
    expect(produto.descricao).toBe('Site de pedidos novos');

    contrato.versao += 1;
    await userEvent.click(cadastro.getByRole('button', { name: 'Ficar com a minha' }));
    await waitFor(() => expect(cadastro.getByRole('button', { name: 'Ficar com a minha' })).toBeEnabled());
    expect(cadastro.getByText(/O produto foi salvo; a sua Rule, ainda não: escolha/)).toBeInTheDocument();
    await userEvent.click(cadastro.getByRole('button', { name: 'Ficar com a minha' }));
    expect(await cadastro.findByText(/^Salvo às/)).toBeInTheDocument();
    expect(contrato.conteudo).toMatch(/ Mais\.$/);
  });

  it('NEGATIVO: o produto mudado de novo durante o conflito da Rule, e recusado, não aparece como salvo', async () => {
    const produto = portal();
    comApi([produto]);
    renderizar('/produtos', tokenDoDev());
    await abrirRule('Contrato da API');
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Descrição'), ' novos');
    await userEvent.type(cadastro.getByLabelText('Texto'), ' Mais.');
    produto.rules.find((r) => r.descricao === 'Contrato da API')!.versao += 1;
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    await cadastro.findByText(/O produto foi salvo; a sua Rule, ainda não: escolha/);

    await userEvent.type(cadastro.getByLabelText('Descrição'), ' e usados');
    servidor.use(http.put(`${API}/api/produtos/3`, () => HttpResponse.json({ detail: 'O banco não respondeu.' }, { status: 503 }), { once: true }));
    await userEvent.click(cadastro.getByRole('button', { name: 'Ficar com a minha' }));
    expect(await cadastro.findByRole('alert')).toHaveTextContent(/^Não foi salvo\. O banco não respondeu\.$/);
    expect(produto.descricao).toBe('Site de pedidos novos');
    expect(cadastro.getByLabelText('Descrição')).toHaveValue('Site de pedidos novos e usados');
  });

  it('no produto, mostra a descrição das duas e deixa escolher', async () => {
    const { produtos } = comApi([portal()]);
    renderizar('/produtos', tokenDoDev());
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Descrição'), ' daqui');
    Object.assign(produtos[0], { descricao: 'Da máquina', versao: 9 });
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    expect(await cadastro.findByRole('heading', { name: 'Este produto mudou em outra máquina' })).toBeInTheDocument();
    expect(cadastro.getByLabelText('Descrição, a gravada')).toHaveTextContent('Da máquina');
    await userEvent.click(cadastro.getByRole('button', { name: 'Ficar com a gravada' }));
    expect(cadastro.getByLabelText('Descrição')).toHaveValue('Da máquina');
    expect(produtos[0].versao).toBe(9);
  });

  it('a Rule excluída na máquina não some com o texto escrito', async () => {
    const { produtos } = comApi([portal()]);
    renderizar('/produtos', tokenDoDev());
    await abrirRule('Contrato da API');
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Texto'), ' meu');
    produtos[0].rules[0].excluidaEm = ONTEM;
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar Rule' }));
    expect(await cadastro.findByRole('alert')).toHaveTextContent('Rule não encontrada neste produto. Pode ter sido excluído em outra máquina. O que você escreveu continua aqui.');
    expect(cadastro.getByLabelText('Texto')).toHaveValue('Texto de Contrato da API meu');
  });
});

describe('Produtos: excluir', () => {
  it('diz quais projetos usam o produto antes de confirmar', async () => {
    const { gravacoes } = comApi([portal(), cobranca()], { 3: [projeto(1, 'Pedidos'), projeto(2, 'Entregas')] });
    renderizar('/produtos?produto=3', tokenDoDev());
    await userEvent.click((await detalhe('Portal')).getByRole('button', { name: 'Excluir' }));
    const dialogo = within(screen.getByRole('dialog', { name: 'Excluir Portal?' }));
    expect(await dialogo.findByText('2 projetos usam este produto e continuam, sem as Rules dele:')).toBeInTheDocument();
    expect(dialogo.getAllByRole('listitem').map((i) => i.textContent)).toEqual(['Pedidos', 'Entregas']);
    await userEvent.click(dialogo.getByRole('button', { name: 'Cancelar' }));
    expect(gravacoes).toEqual([]);

    await userEvent.click((await detalhe('Portal')).getByRole('button', { name: 'Excluir' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir produto' }));
    await waitFor(() => expect(screen.getByText('Produto Portal excluído.')).toHaveFocus());
    expect(gravacoes).toEqual([{ metodo: 'DELETE', caminho: '/api/produtos/3?versao=4&confirmar=true', corpo: null }]);
    expect((await lista()).queryByRole('button', { name: /Portal/ })).not.toBeInTheDocument();
    await detalhe('API de cobrança');
  });

  it('NEGATIVO: sem ler os projetos, não exclui; e o projeto que entrou depois volta a perguntar', async () => {
    const usos: Record<number, ProjetoComProduto[]> = {};
    const { gravacoes } = comApi([portal()], usos);
    servidor.use(http.get(`${API}/api/produtos/3/projetos`, () => HttpResponse.json({ detail: 'Fora do ar.' }, { status: 503 }), { once: true }));
    renderizar('/produtos', tokenDoDev());
    await userEvent.click((await detalhe('Portal')).getByRole('button', { name: 'Excluir' }));
    const dialogo = within(screen.getByRole('dialog', { name: 'Excluir Portal?' }));
    expect(await dialogo.findByRole('alert')).toHaveTextContent('Não foi possível ver quais projetos usam este produto. Fora do ar.');
    expect(dialogo.getByRole('button', { name: 'Excluir produto' })).toBeDisabled();
    await userEvent.click(dialogo.getByRole('button', { name: 'Tentar de novo' }));
    expect(await dialogo.findByText('Nenhum projeto usa este produto.')).toBeInTheDocument();

    usos[3] = [projeto(8, 'Recém-criado')];
    await userEvent.click(dialogo.getByRole('button', { name: 'Excluir produto' }));
    expect(await dialogo.findByText('Recém-criado')).toBeInTheDocument();
    expect(gravacoes.at(-1)!.caminho).toBe('/api/produtos/3?versao=4&confirmar=false');
    await userEvent.click(dialogo.getByRole('button', { name: 'Excluir produto' }));
    expect(await screen.findByRole('heading', { name: 'Nenhum produto ainda' })).toBeInTheDocument();
  });

  it('exclui a Rule depois de confirmar', async () => {
    const { gravacoes } = comApi([portal()]);
    renderizar('/produtos', tokenDoDev());
    await abrirRule('Migração antiga');
    await userEvent.click(screen.getByRole('button', { name: 'Excluir Rule' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Excluir a Rule Migração antiga?' })).getByRole('button', { name: 'Excluir Rule' }));
    expect(await screen.findByText('Rule Migração antiga excluída.')).toBeInTheDocument();
    expect(gravacoes).toEqual([{ metodo: 'DELETE', caminho: '/api/produtos/3/rules/32?versao=1', corpo: null }]);
    expect(screen.queryByRole('button', { name: 'Editar a Rule Migração antiga' })).not.toBeInTheDocument();
  });
});

describe('Produtos: sair com alteração não salva', () => {
  async function comAlteracao() {
    comApi([portal(), cobranca()]);
    renderizar('/produtos?produto=3', tokenDoDev());
    const cadastro = await detalhe('Portal');
    await userEvent.type(cadastro.getByLabelText('Descrição'), ' daqui');
    return cadastro;
  }
  const aviso = () => screen.findByRole('dialog', { name: 'Sair sem salvar?' });

  it('trocar de produto pergunta; continuar conserva, descartar troca', async () => {
    const cadastro = await comAlteracao();
    const outro = (await lista()).getByRole('button', { name: /API de cobrança/ });
    await userEvent.click(outro);
    await userEvent.click(within(await aviso()).getByRole('button', { name: 'Continuar editando' }));
    expect(outro).toHaveFocus();
    expect(cadastro.getByLabelText('Descrição')).toHaveValue('Site de pedidos daqui');
    await userEvent.click(outro);
    await userEvent.click(within(await aviso()).getByRole('button', { name: 'Descartar e sair' }));
    await detalhe('API de cobrança');
    // Nada pendente: a troca de volta não pergunta, e o descartado não volta.
    await userEvent.click((await lista()).getByRole('button', { name: /Portal/ }));
    expect((await detalhe('Portal')).getByLabelText('Descrição')).toHaveValue('Site de pedidos');
  });

  it('o link do menu e o Sair perguntam antes', async () => {
    await comAlteracao();
    const link = within(screen.getByRole('navigation', { name: 'Navegação principal' })).getByRole('link', { name: 'Documentação' });
    await userEvent.click(link);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Produtos');
    await userEvent.click(screen.getAllByRole('button', { name: 'Sair' })[0]);
    await userEvent.click(within(await aviso()).getByRole('button', { name: 'Descartar e sair' }));
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Produtos' })).not.toBeInTheDocument());
  });

  it('fechar ou recarregar a aba só avisa com alteração pendente', async () => {
    const fechar = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    const cadastro = await comAlteracao();
    expect(fechar()).toBe(true);
    await userEvent.click(cadastro.getByRole('button', { name: 'Salvar' }));
    await cadastro.findByText(/^Salvo às/);
    // O selo aparece antes de o efeito retirar o aviso do navegador.
    await waitFor(() => expect(fechar()).toBe(false));
  });

  it('cancelar a Rule alterada pergunta e conserva o que mudou no produto', async () => {
    const cadastro = await comAlteracao();
    await abrirRule('Contrato da API');
    await userEvent.type(cadastro.getByLabelText('Texto'), ' meu');
    await userEvent.click(cadastro.getByRole('button', { name: 'Cancelar' }));
    await userEvent.click(within(await aviso()).getByRole('button', { name: 'Descartar e sair' }));
    expect(cadastro.queryByLabelText('Texto')).not.toBeInTheDocument();
    expect(cadastro.getByLabelText('Descrição')).toHaveValue('Site de pedidos daqui');
  });
});
