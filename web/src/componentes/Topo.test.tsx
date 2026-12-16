import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderizar } from '../testes/renderizar';
import { tokenDoDev, tokenDoGestor, tokenValido } from '../testes/servidor';

const menuPrincipal = () => within(screen.getByRole('navigation', { name: 'Navegação principal' }));
const localizacao = () => within(screen.getByRole('navigation', { name: 'Localização' }));
const gruposDoMenu = () => menuPrincipal().getAllByRole('group').map(g => g.getAttribute('aria-labelledby')?.replace('navegacao-grupo-', ''));

describe('Navegação por perfil', () => {
  it.each([
    [tokenValido(), 'Admin', ['gestao', 'trabalho', 'conta'], 'Administração',
      ['Uso do dev.kit', 'Empresas', 'Usuários', 'Relatos', 'Board', 'Projetos', 'Design', 'Catálogo', 'Minha conta'],
      ['Uso', 'Uso da empresa', 'Usuários da empresa', 'Catálogo da empresa', 'Repositórios e convenções']],
    [tokenDoGestor(), 'Gestor', ['gestao', 'trabalho', 'conta'], 'Empresa',
      ['Uso da empresa', 'Usuários da empresa', 'Catálogo da empresa', 'Repositórios e convenções', 'Relatos', 'Board', 'Minha conta'],
      ['Uso', 'Uso do dev.kit', 'Empresas', 'Usuários']],
    [tokenDoDev(), 'Usuário', ['trabalho', 'gestao', 'conta'], 'Empresa',
      ['Board', 'Projetos', 'Design', 'Catálogo', 'Repositórios e convenções', 'Minha conta'],
      ['Uso', 'Uso da empresa', 'Uso do dev.kit', 'Empresas', 'Usuários', 'Usuários da empresa', 'Catálogo da empresa', 'Relatos']],
  ] as const)('mostra o perfil %#, os grupos na ordem do perfil e só os destinos permitidos', (sessao, perfil, ordem, gestao, presentes, ausentes) => {
    renderizar('/conta', sessao);
    expect(within(screen.getByRole('navigation', { name: 'Sessão' })).getByText(perfil)).toHaveClass('perfil-selo');
    expect(gruposDoMenu()).toEqual(ordem);
    expect(menuPrincipal().getByRole('group', { name: gestao })).toBeInTheDocument();
    presentes.forEach(nome => expect(menuPrincipal().getByRole('link', { name: nome })).toBeInTheDocument());
    ausentes.forEach(nome => expect(menuPrincipal().queryByRole('link', { name: nome })).not.toBeInTheDocument());
    expect(menuPrincipal().getByRole('link', { name: 'Minha conta' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText(/Links de administração/)).not.toBeInTheDocument();
  });

  it.each([
    [tokenDoDev(), '/board', 'Board', 'início do usuário', 'Você entra como usuário: o início é o Board.'],
    [tokenDoGestor(), '/dashboard', 'Uso da empresa', 'início do gestor', 'Você entra como gestor: o início é o Uso da empresa.'],
    [tokenValido(), '/dashboard', 'Uso do dev.kit', 'início do admin', 'Você entra como admin: o início é o Uso do dev.kit.'],
  ] as const)('na página de início de %#, a trilha é só a página, com a marca do início e sem o voltar', async (sessao, inicio, nome, marca, frase) => {
    renderizar(inicio, sessao);
    expect(localizacao().getByText(nome)).toHaveAttribute('aria-current', 'page');
    expect(localizacao().getByText(marca)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^← / })).not.toBeInTheDocument();
    expect(screen.getByText(frase)).toBeInTheDocument();
    expect(document.querySelector('.topo .marca')).toHaveAttribute('href', inicio);
  });

  it.each([
    [tokenDoDev(), '/board', 'Board'],
    [tokenDoGestor(), '/dashboard', 'Uso da empresa'],
    [tokenValido(), '/dashboard', 'Uso do dev.kit'],
  ] as const)('fora do início, a trilha e o voltar partem do início do perfil (%#)', (sessao, inicio, nome) => {
    renderizar('/conta', sessao);
    expect(localizacao().getByRole('link', { name: nome })).toHaveAttribute('href', inicio);
    expect(localizacao().getByText('Minha conta')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: `← ${nome}` })).toHaveAttribute('href', inicio);
  });

  it('oferece localização e fallback determinístico em URL direta', () => {
    renderizar('/design/7/checkout/v2', tokenDoDev());
    expect(localizacao().getByText('Versão')).toHaveAttribute('aria-current', 'page');
    expect(localizacao().getByRole('link', { name: 'Board' })).toHaveAttribute('href', '/board');
    expect(screen.getByRole('link', { name: '← Design' })).toHaveAttribute('href', '/design');
  });

  it.each([
    [tokenDoDev(), '/conta?retorno=%2F%2Fexterno.test', '← Board', '/board'],
    [tokenDoDev(), '/conta?retorno=%2Fusuarios', '← Board', '/board'],
    [tokenDoGestor(), '/conta?retorno=%2Fempresas', '← Uso da empresa', '/dashboard'],
  ] as const)('um retorno inválido ou proibido na query (%#) não vira voltar: cai no início do perfil', (sessao, rota, nome, inicio) => {
    renderizar(rota, sessao);
    expect(screen.getByRole('link', { name: nome })).toHaveAttribute('href', inicio);
  });
  it('um retorno válido continua sendo o voltar', () => {
    renderizar('/conta?retorno=%2Fprojetos%3Fnivel%3Dusuario', tokenDoDev());
    expect(screen.getByRole('link', { name: '← Projetos' })).toHaveAttribute('href', '/projetos?nivel=usuario');
  });

  it('login e empresa longos truncam no próprio nome, com o texto inteiro no title, e o selo e o Sair continuam', () => {
    const login = 'colaboradora.com.um.login.muito.longo.para.o.topo@empresa-de-demonstracao.example';
    const empresa = 'Empresa de Demonstração com Razão Social Extremamente Longa Ltda';
    renderizar('/conta', { ...tokenDoGestor(), login, empresa });
    const sessao = within(screen.getByRole('navigation', { name: 'Sessão' }));
    const nome = sessao.getByTitle(`${login} · ${empresa}`);
    expect(nome).toHaveClass('usuario-nome');
    expect(nome.parentElement).toHaveClass('usuario');
    expect(nome.nextElementSibling).toHaveTextContent('Gestor');
    expect(sessao.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });

  it('Escape fecha o menu e devolve o foco ao acionador', async () => {
    renderizar('/conta', tokenDoDev());
    const botao = screen.getByRole('button', { name: '☰ Menu' });
    await userEvent.click(botao);
    expect(botao).toHaveAttribute('aria-expanded', 'true');
    expect(botao).toHaveAccessibleName('Fechar');
    expect(menuPrincipal().getByRole('link', { name: 'Board' })).toHaveFocus();
    expect(menuPrincipal().getByRole('button', { name: 'Sair' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(botao).toHaveAttribute('aria-expanded', 'false');
    expect(botao).toHaveFocus();
  });

  it.each([
    [tokenDoDev(), '/usuarios', 'Board'],
    [tokenDoDev(), '/dashboard', 'Board'],
    [tokenDoGestor(), '/empresas', 'Uso da empresa'],
    [tokenValido(), '/empresa/conhecimento', 'Uso do dev.kit'],
  ] as const)('acesso negado (%#) leva ao início do perfil com o aviso', async (sessao, rota, inicio) => {
    renderizar(rota, sessao);
    expect(await screen.findByText(/Acesso negado à seção solicitada/)).toBeInTheDocument();
    expect(localizacao().getByText(inicio)).toHaveAttribute('aria-current', 'page');
  });

  it('selecionar a própria seção no menu recolhe e leva o foco ao conteúdo', async () => {
    renderizar('/conta', tokenDoDev());
    await userEvent.click(screen.getByRole('button', { name: '☰ Menu' }));
    await userEvent.click(menuPrincipal().getByRole('link', { name: 'Minha conta' }));
    expect(screen.getByRole('button', { name: '☰ Menu' })).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  });
});
