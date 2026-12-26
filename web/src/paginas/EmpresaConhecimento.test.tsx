import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { renderizar } from '../testes/renderizar';
import type { CiDoRepositorio } from '../api/ciDosRepositorios';
import { API, escritas, repositoriosDaEmpresa, servidor, sugestoesDaEmpresa, tokenDoDev, tokenDoGestor, tokenValido } from '../testes/servidor';

afterEach(() => vi.restoreAllMocks());

describe('CI ao encerrar em Repositórios (funcionamento-workflow, item 7)', () => {
  const repositorio = (nome: string) => ({ ...repositoriosDaEmpresa[0], origem: `https://github.com/acme/${nome}`, descricao: `Sobre ${nome}` });
  const lidaEm = new Date().toISOString();
  const cis: CiDoRepositorio[] = [
    { repositorio: 'github.com/acme/portal-web', origem: 'automatico', workflows: ['Testes', 'Build'], leitura: { lidaEm, mudancas: [] } },
    { repositorio: 'github.com/acme/api', origem: 'ajuste', workflows: ['ci'], leitura: { lidaEm, mudancas: [] }, ajuste: { autor: 'Bia', ajustadoEm: '2026-12-24T12:00:00Z' } },
    { repositorio: 'github.com/acme/app', origem: 'arquivo', workflows: ['ci-completo'], regressaoCompleta: 'regressao', leitura: { lidaEm, mudancas: [] } },
    { repositorio: 'github.com/acme/docs', origem: 'sem-ci', workflows: [], leitura: { lidaEm, mudancas: [] } },
  ];
  const servir = (lista = cis) => servidor.use(
    http.get(`${API}/api/empresa/repositorios`, () => HttpResponse.json(['portal-web', 'api', 'app', 'docs', 'novo'].map(repositorio))),
    http.get(`${API}/api/repositorios/ci`, () => HttpResponse.json(lista)));
  const linhaDe = async (nome: string) => (await screen.findByText(`github.com/acme/${nome}`)).closest('tr')!;

  it('cada repositório mostra o CI e a origem; o que ninguém leu não vira sem CI', async () => {
    servir();
    renderizar('/empresa/conhecimento', tokenDoGestor());
    expect(await linhaDe('portal-web')).toHaveTextContent(/Sobre portal-web.*Testes, BuildAutomático.*Ana Souza/);
    expect(await linhaDe('api')).toHaveTextContent(/ciAjustado/);
    expect(await linhaDe('app')).toHaveTextContent(/ci-completo · job regressaoArquivo do repositório/);
    expect(await linhaDe('docs')).toHaveTextContent(/Sem CIAutomático/);
    const novo = await linhaDe('novo');
    expect(novo).toHaveTextContent('Ainda sem leitura');
    expect(novo).not.toHaveTextContent('Sem CI');
    expect(screen.getAllByRole('columnheader').map(c => c.textContent)).toEqual(['Repositório', 'CI ao encerrar', 'Gravado por', 'Ações']);
  });

  it('o formulário segue com caminho e descrição e diz de onde vem o CI e onde ajustar, sem ação de alterá-lo', { timeout: 15_000 }, async () => {
    servir();
    renderizar('/empresa/conhecimento', tokenDoGestor());
    const onde = 'Para ajustar, use Configurações › Repositórios no dev.kit.';
    const casos: [string, RegExp][] = [
      ['portal-web', /O CI é descoberto pelo dev\.kit no GitHub: Testes e Build, lido hoje às \d\d:\d\d\. Para ajustar, use Configurações › Repositórios no dev\.kit\./],
      ['api', /O CI foi ajustado no dev\.kit por Bia em 24\/12.*: ci\. Para ajustar/],
      ['app', /O CI vem do arquivo do repositório: ci-completo · job regressao.*O arquivo prevalece sobre o ajuste/],
      ['docs', /descoberto pelo dev\.kit no GitHub: Sem CI, lido hoje.*Para ajustar/],
      ['novo', /O CI é descoberto pelo dev\.kit no GitHub\. Para ajustar/],
    ];
    await linhaDe('novo');
    expect(screen.getByText(new RegExp(onde))).toBeInTheDocument();
    for (const [nome, texto] of casos) {
      const editar = screen.getByRole('button', { name: `Editar https://github.com/acme/${nome}` });
      editar.focus();
      await userEvent.keyboard('{Enter}');
      expect(screen.getByRole('heading', { name: `Editar ${nome}` })).toBeInTheDocument();
      expect(screen.getByText(texto)).toBeInTheDocument();
    }
    const formulario = screen.getByRole('form', { name: 'Descrever um repositório' });
    expect(within(formulario).getAllByRole('textbox')).toHaveLength(2);
    expect(within(formulario).queryByRole('combobox')).not.toBeInTheDocument();
    // Nenhum botão da aba fala de CI: só editar e remover a descrição, e gravar o formulário.
    const tabela = screen.getByRole('table');
    expect(within(tabela).getAllByRole('button').every(b => /^(Editar|Remover) https/.test(b.getAttribute('aria-label')!))).toBe(true);
    expect(within(formulario).getAllByRole('button').map(b => b.textContent)).toEqual(['Gravar']);
    expect(escritas).toEqual([]);
  });

  it.each([404, 503])('a API sem o CI (%s) deixa a aba como antes: sem coluna, sem nota e sem erro', async status => {
    servidor.use(http.get(`${API}/api/repositorios/ci`, () => HttpResponse.json({ title: 'x' }, { status })));
    renderizar('/empresa/conhecimento', tokenDoGestor());
    await screen.findByText('https://github.com/acme/vendas-api');
    expect(screen.getAllByRole('columnheader').map(c => c.textContent)).toEqual(['Repositório', 'Descrição', 'Autor', 'Atualizado em', 'Ações']);
    expect(screen.queryByText(/\bCI\b/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('o CI lento não segura o catálogo nem as convenções; quando chega, a coluna entra', async () => {
    let liberar = () => {};
    const espera = new Promise<void>((r) => { liberar = r; });
    servir();
    servidor.use(http.get(`${API}/api/repositorios/ci`, async () => { await espera; return HttpResponse.json(cis); }));
    renderizar('/empresa/conhecimento', tokenDoGestor());
    expect(await screen.findByText('https://github.com/acme/portal-web')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Consultando o CI dos repositórios…');
    expect(screen.queryByRole('columnheader', { name: 'CI ao encerrar' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Convenções' }));
    expect(await screen.findByText('feature/{equipe}/{id}')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Repositórios' }));
    liberar();
    expect(await screen.findByRole('columnheader', { name: 'CI ao encerrar' })).toBeInTheDocument();
    expect(screen.queryByText('Consultando o CI dos repositórios…')).not.toBeInTheDocument();
  });

  it('a falha do CI é dita sem derrubar o catálogo, e tentar novamente traz a coluna', async () => {
    let falhar = true;
    servir();
    servidor.use(http.get(`${API}/api/repositorios/ci`, () => falhar ? HttpResponse.json({ detail: 'Banco fora do ar.' }, { status: 500 }) : HttpResponse.json(cis)));
    renderizar('/empresa/conhecimento', tokenDoGestor());
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível consultar o CI dos repositórios.');
    expect(screen.getByText('https://github.com/acme/portal-web')).toBeInTheDocument();
    falhar = false;
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('columnheader', { name: 'CI ao encerrar' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Repositórios e convenções da empresa (US #491)', () => {
  // Os testes que digitam muito (userEvent, letra a letra) levam o teto do Usuarios.test: no build carregado, 5 s não bastam.
  it('o gestor audita o catálogo de repositórios, corrige uma descrição e remove', { timeout: 15_000 }, async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderizar('/empresa/conhecimento', tokenDoGestor());

    const linha = (await screen.findByText('https://github.com/acme/vendas-api')).closest('tr')!;
    expect(linha).toHaveTextContent(/API de vendas \(\.NET 8\).*Ana Souza/);

    await userEvent.click(within(linha).getByRole('button', { name: 'Editar https://github.com/acme/vendas-api' }));
    const formulario = screen.getByRole('form', { name: 'Descrever um repositório' });
    expect(within(formulario).getByLabelText('Caminho')).toHaveValue('https://github.com/acme/vendas-api');
    const descricao = within(formulario).getByLabelText('Descrição');
    await userEvent.clear(descricao);
    await userEvent.type(descricao, 'API de vendas e pedidos (.NET 8)');
    await userEvent.click(within(formulario).getByRole('button', { name: 'Gravar' }));
    expect(await screen.findByText('https://github.com/acme/vendas-api gravado no catálogo da empresa.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Remover https://github.com/acme/vendas-api' }));

    await waitFor(() => expect(escritas).toEqual([
      { metodo: 'POST', caminho: '/api/empresa/repositorios', corpo: { origem: 'https://github.com/acme/vendas-api', descricao: 'API de vendas e pedidos (.NET 8)' } },
      { metodo: 'DELETE', caminho: '/api/empresa/repositorios?origem=https://github.com/acme/vendas-api', corpo: null },
    ]));
  });

  it('as convenções aparecem em seus níveis, com de quem são, o autor, e o filtro por nível', async () => {
    renderizar('/empresa/conhecimento?aba=convencoes', tokenDoGestor());

    const tabela = (await screen.findByText('feature/{equipe}/{id}')).closest('table')!;
    const [empresa, time, usuario] = within(tabela).getAllByRole('row').slice(1);
    expect(empresa).toHaveTextContent(/Empresa.*branch\.feature.*feature\/\{equipe\}\/\{id\}.*Gestor A/);
    expect(time).toHaveTextContent(/Time.*vendas.*vendas\/\{id\}.*Ana Souza/);
    expect(usuario).toHaveTextContent(/Usuário.*Ana Souza.*branch\.bug.*ana\/bug-\{id\}/);

    await userEvent.click(screen.getByRole('button', { name: /^Time/ }));
    expect(within(screen.getByRole('table')).getAllByRole('row').slice(1)).toHaveLength(1);
  });

  it('o gestor grava a convenção da empresa e a de outro tipo de branch, edita a do time e apaga uma', { timeout: 15_000 }, async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderizar('/empresa/conhecimento?aba=convencoes', tokenDoGestor());

    const formulario = await screen.findByRole('form', { name: 'Gravar uma convenção' });
    expect(within(formulario).getByLabelText('Nível')).toHaveValue('empresa');
    expect(within(formulario).getByLabelText('Convenção')).toHaveValue('branch.feature');
    await userEvent.type(within(formulario).getByLabelText('Valor'), 'dev/{{id}');
    await userEvent.click(within(formulario).getByRole('button', { name: 'Gravar' }));
    expect(await screen.findByText('branch.feature gravada no nível empresa.')).toBeInTheDocument();

    // Um tipo de branch próprio do processo: a convenção é digitada como branch.<tipo do work item>.
    const convencao = within(formulario).getByLabelText('Convenção');
    await userEvent.clear(convencao);
    await userEvent.type(convencao, 'branch.hotfix');
    await userEvent.type(within(formulario).getByLabelText('Valor'), 'hotfix/{{id}');
    await userEvent.click(within(formulario).getByRole('button', { name: 'Gravar' }));
    expect(await screen.findByText('branch.hotfix gravada no nível empresa.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Editar branch.feature (Time)' }));
    expect(within(formulario).getByLabelText('Time')).toHaveValue('vendas');
    expect(within(formulario).getByLabelText('Valor')).toHaveValue('vendas/{id}');

    await userEvent.click(screen.getByRole('button', { name: 'Apagar branch.bug (Usuário)' }));

    await waitFor(() => expect(escritas.map((e) => e.corpo)).toEqual([
      { nivel: 'empresa', chave: 'branch.feature', valor: 'dev/{id}', time: '' },
      { nivel: 'empresa', chave: 'branch.hotfix', valor: 'hotfix/{id}', time: '' },
      { nivel: 'usuario', chave: 'branch.bug', valor: '', time: '' },
    ]));
  });

  it.each(['convencoes', 'repositorios', 'contexto', 'design'])(
    'NEGATIVO (projeto sync): o usuário não abre Repositórios e convenções (aba %s) — volta à Minha conta com o aviso, sem chamar a API da página',
    async (aba) => {
      const pedidos: string[] = [];
      const ouvir = ({ request }: { request: Request }) => { pedidos.push(new URL(request.url).pathname); };
      servidor.events.on('request:start', ouvir);
      try {
        renderizar(`/empresa/conhecimento?aba=${aba}`, tokenDoDev());
        expect(await screen.findByText(/Acesso negado à seção solicitada/)).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1, name: 'Sua conta' })).toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: 'Repositórios' })).not.toBeInTheDocument();
        expect(pedidos.filter((p) => p.startsWith('/api/empresa/repositorios') || p === '/api/empresa/convencoes/todas')).toEqual([]);
      } finally {
        servidor.events.removeListener('request:start', ouvir);
      }
    });

  it('aba Contexto (US #550): o gestor grava o da empresa e o da equipe e só lê o dos usuários', { timeout: 15_000 }, async () => {
    renderizar('/empresa/conhecimento?aba=contexto', tokenDoGestor());

    const empresa = await screen.findByRole('region', { name: 'Empresa' });
    expect(within(empresa).getByText('.NET 10 na API e React 19 na web.')).toBeInTheDocument();
    const equipe = screen.getByRole('region', { name: 'Equipe' });
    expect(within(equipe).getByLabelText('Equipe')).toHaveValue('vendas');
    expect(within(equipe).getByText(/Angular 19 no front\.\s+Testes com Jasmine\./)).toBeInTheDocument();
    const usuarios = screen.getByRole('region', { name: 'Usuários' });
    expect(within(usuarios).getByText('Respostas curtas, com o porquê.')).toBeInTheDocument();
    expect(within(usuarios).queryByRole('button')).not.toBeInTheDocument();

    const doFormulario = within(empresa).getByRole('form', { name: 'Gravar no contexto da empresa' });
    await userEvent.type(within(doFormulario).getByLabelText('Tema'), 'revisao');
    await userEvent.type(within(doFormulario).getByLabelText('Texto'), 'Checklist do time.');
    await userEvent.click(within(doFormulario).getByRole('button', { name: 'Gravar' }));
    expect(await screen.findByText('Tema revisao gravado no contexto.')).toBeInTheDocument();

    // Uma equipe nova é digitada.
    const campo = within(screen.getByRole('region', { name: 'Equipe' })).getByLabelText('Equipe');
    await userEvent.clear(campo);
    await userEvent.type(campo, 'Financeiro');
    const daEquipe = within(screen.getByRole('region', { name: 'Equipe' })).getByRole('form', { name: 'Gravar no contexto da equipe financeiro' });
    await userEvent.type(within(daEquipe).getByLabelText('Tema'), 'stack');
    await userEvent.type(within(daEquipe).getByLabelText('Texto'), 'Power BI.');
    await userEvent.click(within(daEquipe).getByRole('button', { name: 'Gravar' }));

    await waitFor(() => expect(escritas.map((e) => e.corpo)).toEqual([
      { nivel: 'empresa', chave: 'contexto.revisao', valor: 'Checklist do time.', time: '' },
      { nivel: 'time', chave: 'contexto.stack', valor: 'Power BI.', time: 'financeiro' },
    ]));
  });

  it('aba Contexto (US #663): o gestor promove a sugestão do agente com a versão lida, e o 409 aparece como conflito', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderizar('/empresa/conhecimento?aba=contexto', tokenDoGestor());

    const empresa = await screen.findByRole('region', { name: 'Empresa' });
    expect(within(empresa).getByRole('heading', { name: 'Regra (do usuário)' })).toBeInTheDocument();
    expect(within(empresa).getByRole('heading', { name: 'Sugestão (do agente)' })).toBeInTheDocument();
    await userEvent.click(within(empresa).getByRole('button', { name: 'Promover a regra a sugestão testes' }));

    expect(await screen.findByText('Sugestão testes promovida a regra.')).toBeInTheDocument();
    expect(escritas).toContainEqual({ metodo: 'POST', caminho: '/api/empresa/contexto/101/promover', corpo: { versaoEsperada: 1 } });

    // A equipe "vendas" tem a sugestão na versão 2; uma leitura velha (versão 1) recebe o conflito.
    sugestoesDaEmpresa[1].versao = 1;
    try {
      const equipe = screen.getByRole('region', { name: 'Equipe' });
      await userEvent.click(within(equipe).getByRole('button', { name: 'Promover a regra a sugestão stack' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('A sugestão mudou depois que você a leu');
    } finally {
      sugestoesDaEmpresa[1].versao = 2;
    }
  });

  it('aba Contexto (US #663): descartar tira só a sugestão', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderizar('/empresa/conhecimento?aba=contexto', tokenDoGestor());

    const empresa = await screen.findByRole('region', { name: 'Empresa' });
    await userEvent.click(within(empresa).getByRole('button', { name: 'Descartar a sugestão testes' }));

    expect(await screen.findByText('Sugestão testes descartada.')).toBeInTheDocument();
    expect(escritas).toContainEqual({ metodo: 'DELETE', caminho: '/api/empresa/contexto/101', corpo: null });
    expect(escritas.some((e) => e.metodo === 'PUT')).toBe(false);
  });

  it('a aba Convenções não mistura o contexto', async () => {
    renderizar('/empresa/conhecimento?aba=convencoes', tokenDoGestor());

    expect(await screen.findByText('feature/{equipe}/{id}')).toBeInTheDocument();
    expect(screen.queryByText('contexto.stack')).not.toBeInTheDocument();
  });

  it('o admin, que não é de empresa, vai para o dashboard', async () => {
    renderizar('/empresa/conhecimento', tokenValido());
    expect(await screen.findByRole('heading', { name: 'Saúde agora' })).toBeInTheDocument();
  });
});
