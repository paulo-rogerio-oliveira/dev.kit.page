import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { LoginResponse } from '../api/tipos';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenDoDev, tokenDoDevBasico, tokenDoGestorBasico, tokenValido } from '../testes/servidor';

/** Todas as requisições que saíram do navegador durante o teste (o caminho, sem a origem da API). */
function gravarRequisicoes() {
  const caminhos: string[] = [];
  const ouvir = ({ request }: { request: Request }) => { caminhos.push(new URL(request.url).pathname); };
  servidor.events.on('request:start', ouvir);
  return { caminhos, parar: () => servidor.events.removeListener('request:start', ouvir) };
}
const DO_PRO = /^\/api\/(remoto|projetos|produtos|design)(\/|$)/;

describe('Recursos do Pro no Básico (projeto sync, item 2)', () => {
  it.each([
    ['/remote-control', 'Remote control', 'O Remote control é do plano Pro'],
    ['/board?aba=chat', 'Remote control', 'O Remote control é do plano Pro'],
    ['/projetos', 'Projetos', 'Os Projetos são do plano Pro'],
    ['/projetos?projeto=7&visao=propostas', 'Projetos', 'Os Projetos são do plano Pro'],
    ['/produtos?produto=3', 'Produtos', 'Os Produtos são do plano Pro'],
    ['/design', 'Design', 'O Design é do plano Pro'],
    ['/design/7/checkout/v2?hash=abc', 'Design', 'O Design é do plano Pro'],
  ])('NEGATIVO: %s no Básico mostra o cartão do recurso Pro sem chamar /api/remoto, /api/projetos, /api/produtos nem /api/design', async (rota, nome, titulo) => {
    const rede = gravarRequisicoes();
    try {
      renderizar(rota, tokenDoDevBasico());

      expect(screen.getByRole('heading', { level: 1, name: nome })).toBeInTheDocument();
      const cartao = screen.getByRole('region', { name: `Pro ${titulo}` });
      expect(within(cartao).getByRole('list', { name: 'Indisponível no plano Básico' })).toBeInTheDocument();
      expect(await within(cartao).findByText('Pro a partir de R$ 79/mês. Para passar ao Pro, fale com o administrador do dev.kit.')).toBeInTheDocument();
      expect(within(cartao).getByRole('link', { name: 'Ver meu plano' })).toHaveAttribute('href', '/conta');
      expect(within(cartao).getByRole('link', { name: 'Baixar o dev.kit' })).toHaveAttribute('href', '/');
      // A trilha parte da Minha conta, o início do usuário.
      expect(within(screen.getByRole('navigation', { name: 'Localização' })).getByRole('link', { name: 'Minha conta' })).toHaveAttribute('href', '/conta');
      expect(rede.caminhos.filter((c) => DO_PRO.test(c))).toEqual([]);
      expect(rede.caminhos).toContain('/api/planos/precos');
    } finally {
      rede.parar();
    }
  });

  it('o Remote control lista o que fica indisponível na ordem da proposta (board-usuario v004)', () => {
    renderizar('/remote-control', tokenDoDevBasico());
    const lista = screen.getByRole('list', { name: 'Indisponível no plano Básico' });
    expect(within(lista).getAllByRole('listitem').map((i) => i.textContent?.replace(/^—/, ''))).toEqual([
      'Conversar com o Orquestrador, decidir e acompanhar as execuções pelo site',
      'Projetos sincronizados: abrir o plano e as ondas aqui e em outra máquina',
      'Design sincronizado: capturas e propostas com o link estável de cada versão',
    ]);
  });

  it('o gestor no Básico também recebe o cartão, sem chamar a API do recurso', () => {
    const rede = gravarRequisicoes();
    try {
      renderizar('/projetos', tokenDoGestorBasico());
      expect(screen.getByRole('region', { name: 'Pro Os Projetos são do plano Pro' })).toBeInTheDocument();
      expect(rede.caminhos.filter((c) => DO_PRO.test(c))).toEqual([]);
    } finally {
      rede.parar();
    }
  });

  it('NEGATIVO: sem resposta da API de preços, o cartão fica sem o valor', async () => {
    let pediu = false;
    servidor.use(http.get(`${API}/api/planos/precos`, () => { pediu = true; return HttpResponse.error(); }));
    renderizar('/design', tokenDoDevBasico());
    await vi.waitFor(() => expect(pediu).toBe(true));
    const cartao = screen.getByRole('region', { name: 'Pro O Design é do plano Pro' });
    expect(await within(cartao).findByText('Para passar ao Pro, fale com o administrador do dev.kit.')).toBeInTheDocument();
    expect(cartao).not.toHaveTextContent(/R\$/);
  });

  it.each([
    ['o usuário no Pro', tokenDoDev()],
    ['o admin (mesmo com o plano Básico gravado)', { ...tokenValido(), plano: 'basico', recursos: undefined } as LoginResponse],
  ])('%s abre as páginas como hoje: Projetos e Design chamam a API e não há cartão do Pro', async (_quem, sessao) => {
    const rede = gravarRequisicoes();
    try {
      const { unmount } = renderizar('/design', sessao);
      expect(await screen.findByRole('heading', { level: 1, name: 'Design' })).toBeInTheDocument();
      await vi.waitFor(() => expect(rede.caminhos.some((c) => c.startsWith('/api/design/'))).toBe(true));
      expect(screen.queryByRole('link', { name: 'Ver meu plano' })).not.toBeInTheDocument();
      unmount();
      renderizar('/remote-control', sessao);
      await vi.waitFor(() => expect(rede.caminhos).toContain('/api/remoto/maquinas'));
      expect(screen.queryByRole('link', { name: 'Ver meu plano' })).not.toBeInTheDocument();
    } finally {
      rede.parar();
    }
  });
});
