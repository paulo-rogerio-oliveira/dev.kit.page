import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { ultimosDias, formatar } from '../formatar';
import { cartoesDosTotais } from '../leads';
import { renderizar } from '../testes/renderizar';
import { API, escritas, leadDaAna, leadsDoAdmin, servidor, tokenDoDev, tokenDoGestor, tokenValido, totaisDosLeads } from '../testes/servidor';

const lista = () => within(screen.getByRole('region', { name: 'Lista de leads' }));
const totais = () => within(screen.getByRole('region', { name: 'Totais por etapa' }));
const cartao = (rotulo: string) => totais().getByText(rotulo).closest('.kpi');

/** Guarda as consultas da lista e dos totais. */
function consultas() {
  const feitas: { rota: string; consulta: Record<string, string> }[] = [];
  const anotar = (request: Request) => {
    const url = new URL(request.url);
    feitas.push({ rota: url.pathname.replace('/api/admin/leads', '') || '/', consulta: Object.fromEntries(url.searchParams) });
  };
  servidor.use(
    http.get(`${API}/api/admin/leads`, ({ request }) => { anotar(request); return HttpResponse.json({ itens: leadsDoAdmin(), total: 3, numeroDaPagina: 1, tamanho: 20 }); }),
    http.get(`${API}/api/admin/leads/totais`, ({ request }) => { anotar(request); return HttpResponse.json(totaisDosLeads()); }),
  );
  return { feitas, ultima: (rota: string) => feitas.filter((f) => f.rota === rota).at(-1)?.consulta };
}

describe('Admin > Leads (assinaturas-e-leads, item 8)', { timeout: 30_000 }, () => {
  it('fica no menu Administração, com os totais por etapa e a lista dos últimos 30 dias', async () => {
    const { ultima } = consultas();
    renderizar('/leads', tokenValido());

    expect(within(screen.getByRole('group', { name: 'Administração' })).getByRole('link', { name: 'Leads' })).toHaveAttribute('aria-current', 'page');
    const ana = (await lista().findByRole('button', { name: 'Ver o lead de Ana Souza' })).closest('tr')!;
    expect(within(ana).getByText('Iniciou a compra')).toHaveClass('insignia-aviso');
    expect(within(ana).getByText('google · lancamento')).toBeInTheDocument();
    expect(within(ana).getByText('Em contato')).toHaveClass('insignia-info');
    expect(lista().getByText('E-mail falhou', { selector: '.insignia' })).toHaveClass('insignia-marca');
    expect(lista().getByText('sem registro')).toBeInTheDocument();

    await waitFor(() => expect(cartao('Pediram o teste')).toHaveTextContent('48últimos 30 dias'));
    expect(cartao('Abriram o link')).toHaveTextContent('3573% dos pedidos');
    expect(cartao('Compraram')).toHaveTextContent('613% dos pedidos');
    expect(ultima('/')).toEqual({ ...ultimosDias(30), pagina: '1', tamanho: '20' });
    expect(ultima('/totais')).toEqual(ultimosDias(30));
  });

  it('filtra por etapa, situação, origem e período; os totais não levam a etapa', async () => {
    const { ultima } = consultas();
    renderizar('/leads', tokenValido());
    await lista().findByRole('option', { name: 'google' });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por etapa' }), 'baixou');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por situação do contato' }), 'ganho');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por origem' }), 'sem-registro');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por período' }), 'Todo o período');

    await waitFor(() => expect(ultima('/')).toEqual({ etapa: 'baixou', situacao: 'ganho', origem: 'sem-registro', pagina: '1', tamanho: '20' }));
    await waitFor(() => expect(ultima('/totais')).toEqual({ situacao: 'ganho', origem: 'sem-registro' }));
    expect(cartao('Pediram o teste')).toHaveTextContent('todo o período');
  });

  it('abre o detalhe com a linha do tempo e o aceite, e o fechar devolve o foco ao lead', async () => {
    renderizar('/leads', tokenValido());
    await userEvent.click(await lista().findByRole('button', { name: 'Ver o lead de Ana Souza' }));

    const painel = within(await screen.findByRole('complementary', { name: 'Detalhe do lead' }));
    const nome = await painel.findByRole('heading', { name: 'Ana Souza' });
    await waitFor(() => expect(nome).toHaveFocus());
    expect(painel.getByText(/google, campanha lancamento/)).toBeInTheDocument();
    const etapas = within(painel.getByRole('list', { name: 'Linha do tempo' })).getAllByRole('listitem');
    // As sete do caminho até a compra; as que não aconteceram fora dele não aparecem.
    expect(etapas.map((e) => e.children[1].textContent)).toEqual(['Pediu o teste', 'E-mail enviado', 'Abriu o link', 'Baixou', 'Entrou no dev.kit', 'Iniciou a compra', 'Comprou']);
    expect(etapas[0]).toHaveTextContent(formatar.momento('2026-12-20T12:12:00Z'));
    expect(etapas[6]).toHaveClass('etapa-pendente');
    expect(etapas[6]).toHaveTextContent('— ainda não');
    expect(painel.getByText('Aceitou receber o link e os avisos do teste em 20/12/2026.')).toBeInTheDocument();

    await userEvent.click(painel.getByRole('button', { name: 'Fechar o detalhe do lead' }));
    expect(screen.queryByRole('complementary', { name: 'Detalhe do lead' })).not.toBeInTheDocument();
    expect(lista().getByRole('button', { name: 'Ver o lead de Ana Souza' })).toHaveFocus();
  });

  it('abre pelo endereço o lead que não está na lista, e mostra a etapa que só apareceu porque aconteceu', async () => {
    servidor.use(http.get(`${API}/api/admin/leads/77`, () => HttpResponse.json({
      ...leadDaAna(), id: 77, nome: 'Caio Reis', origem: null, campanha: null, aceites: [],
      etapas: leadDaAna().etapas.map((e) => (e.etapa === 'pediu-demonstracao' ? { ...e, em: '2026-12-19T12:00:00Z' } : e)),
    })));
    renderizar('/leads?lead=77', tokenValido());

    const painel = within(await screen.findByRole('complementary', { name: 'Detalhe do lead' }));
    expect(await painel.findByRole('heading', { name: 'Caio Reis' })).toBeInTheDocument();
    expect(painel.getByText('Pediu demonstração')).toBeInTheDocument();
    expect(painel.getByText(/origem sem registro/)).toBeInTheDocument();
    expect(painel.getByText('Nenhum aceite registrado.')).toBeInTheDocument();
  });

  it('grava a situação e a anotação do contato; a recusa da API aparece no painel e mantém o texto', async () => {
    servidor.use(http.put(`${API}/api/admin/leads/1`, async ({ request }) => {
      const corpo = await request.json() as { situacao: 'ganho'; anotacao: string };
      escritas.push({ metodo: 'PUT', caminho: '/api/admin/leads/1', corpo });
      return corpo.anotacao.includes('123.456')
        ? HttpResponse.json({ detail: 'A anotação não pode ter CPF, CNPJ ou token.' }, { status: 400 })
        : HttpResponse.json({ ...leadDaAna(), ...corpo });
    }));
    renderizar('/leads?lead=1', tokenValido());
    const painel = within(await screen.findByRole('complementary', { name: 'Detalhe do lead' }));
    const anotacao = await painel.findByRole('textbox', { name: 'Anotação' });
    const gravar = painel.getByRole('button', { name: 'Gravar' });

    await userEvent.clear(anotacao);
    await userEvent.type(anotacao, 'CPF 123.456.789-09');
    await userEvent.click(gravar);
    expect(await painel.findByRole('alert')).toHaveTextContent('A anotação não pode ter CPF, CNPJ ou token.');
    expect(anotacao).toHaveValue('CPF 123.456.789-09');

    await userEvent.clear(anotacao);
    await userEvent.type(anotacao, 'Fechou.');
    await userEvent.selectOptions(painel.getByRole('combobox', { name: 'Situação do contato' }), 'ganho');
    await userEvent.click(gravar);
    expect(await screen.findByText('Contato com Ana Souza gravado.')).toBeInTheDocument();
    expect(escritas.at(-1)).toEqual({ metodo: 'PUT', caminho: '/api/admin/leads/1', corpo: { situacao: 'ganho', anotacao: 'Fechou.' } });
  });

  it('exclui só com a confirmação, e a lista volta sem o lead', async () => {
    let itens = leadsDoAdmin();
    servidor.use(
      http.get(`${API}/api/admin/leads`, () => HttpResponse.json({ itens, total: itens.length, numeroDaPagina: 1, tamanho: 20 })),
      http.delete(`${API}/api/admin/leads/1`, () => {
        escritas.push({ metodo: 'DELETE', caminho: '/api/admin/leads/1', corpo: null });
        itens = itens.slice(1);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      renderizar('/leads?lead=1', tokenValido());
      const excluir = await screen.findByRole('button', { name: 'Excluir lead' });
      await userEvent.click(excluir);
      expect(confirmar.mock.calls[0][0]).toContain('A conta, as compras e o pedido de demonstração continuam.');
      expect(escritas).toEqual([]);

      await userEvent.click(excluir);
      expect(await screen.findByText('Lead de Ana Souza excluído.')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Detalhe do lead' })).not.toBeInTheDocument());
      await waitFor(() => expect(lista().queryByText('Ana Souza')).not.toBeInTheDocument());
      expect(escritas).toEqual([{ metodo: 'DELETE', caminho: '/api/admin/leads/1', corpo: null }]);
    } finally {
      confirmar.mockRestore();
    }
  });

  it('exporta o recorte da tela em CSV, e o limite de exportações tem um aviso próprio', async () => {
    const pedidas: string[] = [];
    let limite = false;
    servidor.use(http.get(`${API}/api/admin/leads/exportar`, ({ request }) => {
      pedidas.push(new URL(request.url).searchParams.get('etapa') ?? '');
      return limite ? new HttpResponse(null, { status: 429 })
        : new HttpResponse('Nome', { headers: { 'Content-Disposition': 'attachment; filename="leads-2026-12-24.csv"' } });
    }));
    const criar = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:leads');
    const soltar = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      renderizar('/leads', tokenValido());
      await lista().findByText('Ana Souza');
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por etapa' }), 'comprou');
      await userEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
      await waitFor(() => expect(clique).toHaveBeenCalledTimes(1));
      expect((clique.mock.instances[0] as unknown as HTMLAnchorElement).download).toBe('leads-2026-12-24.csv');
      expect(pedidas).toEqual(['comprou']);

      limite = true;
      await userEvent.click(await screen.findByRole('button', { name: 'Exportar CSV' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Muitas exportações seguidas.');
    } finally {
      criar.mockRestore();
      soltar.mockRestore();
      clique.mockRestore();
    }
  });

  it('estados: carregando, vazio do período, vazio do filtro e erro com o tentar de novo', async () => {
    let falhar = true;
    servidor.use(
      http.get(`${API}/api/admin/leads`, () => (falhar ? HttpResponse.json({ detail: 'O banco não respondeu.' }, { status: 500 })
        : HttpResponse.json({ itens: [], total: 0, numeroDaPagina: 1, tamanho: 20 }))),
      http.get(`${API}/api/admin/leads/totais`, () => HttpResponse.json({ total: 0, etapas: [], origens: [] })),
    );
    renderizar('/leads', tokenValido());
    expect(lista().getByRole('status')).toHaveTextContent('Carregando os leads…');
    expect(await lista().findByRole('alert')).toHaveTextContent('O banco não respondeu.');

    falhar = false;
    await userEvent.click(lista().getByRole('button', { name: 'Tentar de novo' }));
    expect(await lista().findByText('Nenhum lead nos últimos 30 dias.')).toBeInTheDocument();
    expect(cartao('Abriram o link')).toHaveTextContent('0sem pedidos de teste');
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeDisabled();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por etapa' }), 'comprou');
    expect(await lista().findByText('Nenhum lead com estes filtros.')).toBeInTheDocument();
    await userEvent.click(lista().getByRole('button', { name: 'Limpar filtros' }));
    await userEvent.click(await lista().findByRole('button', { name: 'Ver todo o período' }));
    expect(await lista().findByText(/Nenhum lead ainda\./)).toBeInTheDocument();
  });

  it('com muitos leads, pagina de 20 em 20 e volta à primeira página ao filtrar', async () => {
    const paginas: string[] = [];
    servidor.use(http.get(`${API}/api/admin/leads`, ({ request }) => {
      const pagina = new URL(request.url).searchParams.get('pagina')!;
      paginas.push(pagina);
      return HttpResponse.json({ itens: leadsDoAdmin().map((l) => ({ ...l, nome: `${l.nome} ${pagina}` })), total: 1234, numeroDaPagina: Number(pagina), tamanho: 20 });
    }));
    renderizar('/leads', tokenValido());
    expect(await lista().findByText('Página 1 de 62 · 1.234 leads')).toBeInTheDocument();
    await userEvent.click(lista().getByRole('button', { name: 'Próxima' }));
    expect(await lista().findByText('Ana Souza 2')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por situação do contato' }), 'novo');
    await waitFor(() => expect(paginas.at(-1)).toBe('1'));
  });

  it('NEGATIVO: a resposta atrasada de um filtro anterior não troca a lista do filtro atual', async () => {
    let soltar = () => {};
    const presa = new Promise<void>((resolver) => { soltar = resolver; });
    servidor.use(http.get(`${API}/api/admin/leads`, async ({ request }) => {
      const etapa = new URL(request.url).searchParams.get('etapa');
      if (!etapa) await presa;
      const [ana, diego] = leadsDoAdmin();
      return HttpResponse.json({ itens: [etapa ? diego : ana], total: 1, numeroDaPagina: 1, tamanho: 20 });
    }));
    renderizar('/leads', tokenValido());
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filtrar por etapa' }), 'email-falhou');
    expect(await lista().findByText('Diego Alves')).toBeInTheDocument();
    soltar();
    await new Promise((r) => setTimeout(r, 50));
    expect(lista().getByText('Diego Alves')).toBeInTheDocument();
    expect(lista().queryByText('Ana Souza')).not.toBeInTheDocument();
  });

  it('a porcentagem só aparece quando diz algo: sem pedidos, ou com mais gente do que pedidos, a nota explica', () => {
    const com = (pedidos: number, compras: number) => cartoesDosTotais({ total: 9, origens: [], etapas: [
      { etapa: 'pediu-teste', titulo: '', total: pedidos }, { etapa: 'comprou', titulo: '', total: compras }] }, 'últimos 7 dias').at(-1)!.nota;
    expect(com(4, 1)).toBe('25% dos pedidos');
    expect(com(0, 0)).toBe('sem pedidos de teste');
    expect(com(1, 3)).toBe('inclui quem não pediu o teste');
    expect(cartoesDosTotais(null, 'últimos 7 dias').map((c) => c.valor)).toEqual([null, null, null, null, null, null]);
  });

  it('a sessão vencida volta ao login', async () => {
    servidor.use(http.get(`${API}/api/admin/leads`, () => new HttpResponse(null, { status: 401 })));
    renderizar('/leads', tokenValido());
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });

  it.each([
    ['o usuário', tokenDoDev(), '/leads'], ['o gestor', tokenDoGestor(), '/leads'],
    ['o usuário', tokenDoDev(), '/email'], ['o gestor', tokenDoGestor(), '/email'],
  ])('NEGATIVO: %s não vê o menu nem abre a rota do admin, sem chamar a API', async (_quem, sessao, rota) => {
    const pedidos: string[] = [];
    const ouvir = ({ request }: { request: Request }) => { pedidos.push(new URL(request.url).pathname); };
    servidor.events.on('request:start', ouvir);
    try {
      renderizar(rota, sessao);
      expect(await screen.findByText(/Acesso negado à seção solicitada/)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Leads' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'E-mail' })).not.toBeInTheDocument();
      expect(pedidos.filter((p) => p.startsWith('/api/admin/'))).toEqual([]);
    } finally {
      servidor.events.removeListener('request:start', ouvir);
    }
  });
});
