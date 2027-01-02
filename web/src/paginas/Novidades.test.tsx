import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderizar } from '../testes/renderizar';
import { API, novidadesDoSite, servidor, tokenDoDev, tokenDoGestor, tokenValido } from '../testes/servidor';

const rolarPara = vi.fn();
beforeEach(() => { rolarPara.mockReset(); vi.stubGlobal('scrollTo', rolarPara); });
afterEach(() => { vi.unstubAllGlobals(); });

const responder = (novidades: unknown) => servidor.use(http.get(`${API}/api/novidades`, () => HttpResponse.json(novidades as object)));
const versoes = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const filtro = (nome: string) => within(screen.getByRole('group', { name: 'Filtrar as versões' })).getByRole('button', { name: nome });
const cartao = (nome: string) => within(screen.getByRole('heading', { level: 2, name: nome }).closest('li')!);

describe('Novidades no site (termos, item 5)', { timeout: 30_000 }, () => {
  it.each([
    ['sem login', undefined], ['o usuário', tokenDoDev()], ['o gestor', tokenDoGestor()], ['o admin', tokenValido()],
  ])('abre: %s, pela rota pública e sem o token', async (_quem, sessao) => {
    let autorizacao: string | null = 'não pediu';
    servidor.use(http.get(`${API}/api/novidades`, ({ request }) => { autorizacao = request.headers.get('Authorization'); return HttpResponse.json(novidadesDoSite()); }));
    renderizar('/novidades', sessao);

    expect(await screen.findByRole('heading', { level: 2, name: /^Versão 8/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Novidades' })).toBeInTheDocument();
    expect(autorizacao).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Rodapé' })).toBeInTheDocument();
    if (!sessao) expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
    else expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeInTheDocument();
  });

  it('um cartão por versão, na ordem da API, com a situação lida no título, a data ou a previsão e os itens', async () => {
    renderizar('/novidades');
    // O nome acessível do título traz a situação: ela não depende da cor do selo.
    expect(await screen.findByRole('heading', { level: 2, name: 'Versão 9 Vai sair' })).toBeInTheDocument();
    expect(versoes()).toEqual(['Versão 9 Vai sair', 'Versão 8 Em produção', 'Versão 7 Já saiu']);

    const nove = cartao('Versão 9 Vai sair');
    expect(nove.getByText('Previsão: janeiro de 2027')).toBeInTheDocument();
    expect(nove.getByRole('heading', { level: 3, name: 'Mais perto de quem usa' })).toBeInTheDocument();
    expect(nove.getAllByRole('listitem').map((i) => i.textContent)).toEqual(['Novo Relatos na sua conta.', 'Melhoria Design por usuário do Pro.', 'Correção A digitação não trava mais.']);
    expect(cartao('Versão 8 Em produção').getByText('Saiu em 15/12/2026')).toBeInTheDocument();
    expect(cartao('Versão 7 Já saiu').getByText('Saiu em 01/12/2026')).toBeInTheDocument();
  });

  it('a situação é a da API, mesmo com outra data; sem previsão, a que vai sair não mostra data', async () => {
    const [nove, oito] = novidadesDoSite();
    responder([{ ...nove, previsao: null }, { ...oito, situacao: 'ja-saiu' }]);
    renderizar('/novidades');
    expect(await screen.findByRole('heading', { level: 2, name: 'Versão 8 Já saiu' })).toBeInTheDocument();
    expect(cartao('Versão 9 Vai sair').queryByText(/Previsão|Saiu em/)).not.toBeInTheDocument();
  });

  it('o filtro: o Já saiu inclui a em produção, e escolher não tira o foco dele nem rola a página', async () => {
    renderizar('/novidades');
    await screen.findByRole('heading', { level: 2, name: /^Versão 9/ });
    expect(filtro('Todas')).toHaveAttribute('aria-pressed', 'true');
    rolarPara.mockClear();

    await userEvent.click(filtro('Já saiu'));
    expect(versoes()).toEqual(['Versão 8 Em produção', 'Versão 7 Já saiu']);
    expect(filtro('Já saiu')).toHaveAttribute('aria-pressed', 'true');
    expect(filtro('Já saiu')).toHaveFocus();
    await userEvent.click(filtro('Vai sair'));
    expect(versoes()).toEqual(['Versão 9 Vai sair']);
    expect(rolarPara).not.toHaveBeenCalled();

    // O link do rodapé volta à página inteira, no começo dela: o filtro estava na URL.
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Rodapé' })).getByRole('link', { name: 'Novidades' }));
    expect(versoes()).toHaveLength(3);
    expect(rolarPara).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it.each([
    ['?situacao=vai-sair', 'Vai sair', 1], ['?situacao=ja-saiu', 'Já saiu', 2], ['?situacao=outra', 'Todas', 3],
  ])('o filtro vem da URL: %s', async (consulta, nome, quantas) => {
    renderizar(`/novidades${consulta}`);
    await screen.findAllByRole('heading', { level: 2 });
    expect(filtro(nome)).toHaveAttribute('aria-pressed', 'true');
    expect(versoes()).toHaveLength(quantas);
  });

  it('o filtro sem resultado tem texto próprio, e o Todas traz as versões de volta', async () => {
    responder(novidadesDoSite().slice(1));
    renderizar('/novidades?situacao=vai-sair');
    expect(await screen.findByText('Nenhuma versão anunciada para sair no momento.')).toHaveAttribute('role', 'status');
    expect(versoes()).toEqual([]);
    await userEvent.click(filtro('Todas'));
    expect(versoes()).toHaveLength(2);
  });

  it('o Já saiu sem resultado também tem o texto dele', async () => {
    responder(novidadesDoSite().slice(0, 1));
    renderizar('/novidades?situacao=ja-saiu');
    expect(await screen.findByText('Nenhuma das versões publicadas aqui saiu ainda.')).toBeInTheDocument();
  });

  it('sem novidade cadastrada, diz isso, sem filtro, e leva aos recursos', async () => {
    responder([]);
    renderizar('/novidades?situacao=ja-saiu');
    expect(await screen.findByText(/^Nenhuma novidade publicada ainda\./)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Filtrar as versões' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'conheça os recursos do dev.kit' })).toHaveAttribute('href', '/#recursos');
  });

  it('com erro da API, avisa e o Tentar de novo traz a lista', async () => {
    servidor.use(http.get(`${API}/api/novidades`, () => HttpResponse.json({ detail: 'As novidades estão fora do ar.' }, { status: 503 }), { once: true }));
    renderizar('/novidades');
    expect(await screen.findByRole('alert')).toHaveTextContent('As novidades estão fora do ar.');
    expect(screen.getByRole('navigation', { name: 'Rodapé' })).toBeInTheDocument();
    screen.getByRole('button', { name: 'Tentar de novo' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 2, name: /^Versão 9/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // O botão sumiu: o teclado continua do título, e o próximo Tab chega ao filtro.
    expect(screen.getByRole('heading', { level: 1, name: 'Novidades' })).toHaveFocus();
    await userEvent.tab();
    expect(filtro('Todas')).toHaveFocus();
  });
});
