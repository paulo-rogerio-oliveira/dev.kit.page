import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderizar } from '../testes/renderizar';
import { API, servidor, tokenValido } from '../testes/servidor';
import { destinoDa } from '../sessao';

async function entrar(senha: string) {
  await userEvent.type(screen.getByLabelText('Login'), 'admin');
  await userEvent.type(screen.getByLabelText('Senha'), senha);
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

describe('Login', () => {
  it('a reentrada do dev retorna à matriz do projeto para recuperar o rascunho da aba', () => {
    expect(destinoDa({ ...tokenValido(), papel: 'dev' }, '/projetos?slug=matrix&visao=impactos')).toBe('/projetos?slug=matrix&visao=impactos');
  });
  it('login válido vai ao dashboard', async () => {
    renderizar('/login');

    await entrar('certa');

    expect(await screen.findByRole('heading', { name: 'Saúde agora' })).toBeInTheDocument();
  });

  it('o gestor entra e cai no dashboard da empresa dele (US #381)', async () => {
    renderizar('/login');

    await userEvent.type(screen.getByLabelText('Login'), 'gestor.a');
    await userEvent.type(screen.getByLabelText('Senha'), 'certa');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('heading', { name: 'Saúde agora' })).toBeInTheDocument();
    expect(screen.getByText('gestor.a · Empresa A')).toBeInTheDocument();
    expect(screen.getByLabelText('Colaborador')).toBeInTheDocument();
  });

  it('credencial inválida mostra o erro e fica no login', async () => {
    renderizar('/login');

    await entrar('errada');

    expect(await screen.findByRole('alert')).toHaveTextContent('Login ou senha inválidos.');
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('a troca de senha pendente força a troca antes do dashboard', async () => {
    renderizar('/login');

    await entrar('inicial');

    expect(await screen.findByRole('heading', { name: 'Defina a sua senha' })).toBeInTheDocument();
  });

  it('com a troca pendente, o dashboard redireciona para a troca; trocar leva ao dashboard', async () => {
    renderizar('/dashboard', tokenValido(true));
    expect(screen.getByRole('heading', { name: 'Defina a sua senha' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Senha atual'), 'inicial');
    await userEvent.type(screen.getByLabelText(/^Nova senha/), 'senhaNova2026');
    await userEvent.type(screen.getByLabelText('Confirme a nova senha'), 'senhaNova2026');
    await userEvent.click(screen.getByRole('button', { name: 'Trocar senha' }));

    expect(await screen.findByRole('heading', { name: 'Saúde agora' })).toBeInTheDocument();
  });

  it('o dashboard sem token redireciona ao login', () => {
    renderizar('/dashboard');

    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('token vencido volta ao login dizendo que a sessão expirou', () => {
    renderizar('/dashboard', { ...tokenValido(), expiraEm: new Date(Date.now() - 1000).toISOString() });

    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Sua sessão expirou');
  });

  it('fora do modo demonstração, o login não mostra a prévia nem conta nenhuma', async () => {
    renderizar('/login');

    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    // Dá tempo à resposta de /api/previa (demonstracao: false) chegar antes de conferir a ausência.
    await new Promise((fim) => setTimeout(fim, 50));
    expect(screen.queryByRole('heading', { name: 'Prévia de demonstração' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Entrar como/ })).not.toBeInTheDocument();
  });

  it('uma API sem a rota da prévia (anterior) também não mostra o aviso', async () => {
    servidor.use(http.get(`${API}/api/previa`, () => new HttpResponse(null, { status: 404 })));
    renderizar('/login');

    await new Promise((fim) => setTimeout(fim, 50));
    expect(screen.queryByRole('heading', { name: 'Prévia de demonstração' })).not.toBeInTheDocument();
  });

  it('no modo demonstração, o aviso lista as contas e o botão da conta entra direto no início do perfil', async () => {
    const pedidos: { login: string; senha: string }[] = [];
    servidor.use(
      http.get(`${API}/api/previa`, () => HttpResponse.json({
        demonstracao: true,
        contas: [
          { login: 'admin', senha: 'demo-admin-2026', perfil: 'Admin', papel: 'admin', rotaInicial: '/dashboard', descricao: 'Administra o dev.kit.' },
          { login: 'pro.demo', senha: 'demo-pro-2026', perfil: 'Usuário Pro', papel: 'dev', rotaInicial: '/board', descricao: 'Assinante.' },
        ],
      })),
      http.post(`${API}/api/auth/login`, async ({ request }) => {
        const corpo = (await request.json()) as { login: string; senha: string };
        pedidos.push(corpo);
        return HttpResponse.json(tokenValido());
      }),
    );
    renderizar('/login');

    const aviso = within(await screen.findByRole('region', { name: 'Prévia de demonstração' }));
    expect(aviso.getByText('Usuário Pro')).toBeInTheDocument();
    expect(aviso.getByText('demo-pro-2026')).toBeInTheDocument();
    await userEvent.click(aviso.getByRole('button', { name: 'Entrar como Admin (admin)' }));

    expect(await screen.findByRole('heading', { name: 'Saúde agora' })).toBeInTheDocument();
    expect(pedidos).toEqual([{ login: 'admin', senha: 'demo-admin-2026' }]);
  });

  it('um 401 da API no meio do uso encerra a sessão e volta ao login', async () => {
    servidor.use(http.get(`${API}/api/dashboard/utilidade`, () => new HttpResponse(null, { status: 401 })));

    renderizar('/dashboard', tokenValido());

    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.getByText('Sua sessão expirou. Entre de novo.')).toBeInTheDocument();
  });
});
