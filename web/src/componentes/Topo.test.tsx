import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderizar } from '../testes/renderizar';
import { tokenDoDev, tokenDoDevBasico, tokenDoGestor, tokenDoGestorBasico, tokenValido } from '../testes/servidor';

const menuPrincipal = () => within(screen.getByRole('navigation', { name: 'Navegação principal' }));
const localizacao = () => within(screen.getByRole('navigation', { name: 'Localização' }));
const sessaoNoTopo = () => within(screen.getByRole('navigation', { name: 'Sessão' }));
const gruposDoMenu = () => menuPrincipal().getAllByRole('group').map(g => g.getAttribute('aria-labelledby')?.replace('navegacao-grupo-', ''));

describe('Navegação por perfil', () => {
  it.each([
    [tokenValido(), 'Admin', ['gestao', 'trabalho', 'conta'], 'Administração',
      ['Uso do dev.kit', 'Leads', 'Novidades', 'Empresas', 'Usuários', 'Planos', 'Pagamentos', 'E-mail', 'Relatos', 'Remote control', 'Projetos', 'Produtos', 'Design', 'Catálogo', 'Documentação', 'Minha conta'],
      ['Uso', 'Uso da empresa', 'Usuários da empresa', 'Catálogo da empresa', 'Repositórios e convenções', 'Board']],
    [tokenDoGestor(), 'Gestor', ['gestao', 'trabalho', 'conta'], 'Empresa',
      ['Uso da empresa', 'Usuários da empresa', 'Catálogo da empresa', 'Repositórios e convenções', 'Relatos', 'Remote control', 'Catálogo', 'Documentação', 'Minha conta'],
      ['Uso', 'Uso do dev.kit', 'Leads', 'Novidades', 'Empresas', 'Usuários', 'Planos', 'Pagamentos', 'E-mail', 'Board']],
    [tokenDoDev(), 'Usuário', ['trabalho', 'conta'], null,
      ['Remote control', 'Projetos', 'Produtos', 'Design', 'Documentação', 'Minha conta'],
      ['Uso', 'Uso da empresa', 'Uso do dev.kit', 'Leads', 'Novidades', 'Empresas', 'Usuários', 'Planos', 'Pagamentos', 'E-mail', 'Usuários da empresa', 'Catálogo da empresa', 'Relatos',
        'Catálogo', 'Repositórios e convenções', 'Board']],
  ] as const)('mostra o perfil %#, os grupos na ordem do perfil e só os destinos permitidos', (sessao, perfil, ordem, gestao, presentes, ausentes) => {
    renderizar('/conta', sessao);
    expect(sessaoNoTopo().getByText(perfil)).toHaveClass('perfil-selo');
    expect(gruposDoMenu()).toEqual(ordem);
    if (gestao) expect(menuPrincipal().getByRole('group', { name: gestao })).toBeInTheDocument();
    else expect(menuPrincipal().queryByRole('group', { name: 'Empresa' })).not.toBeInTheDocument();
    presentes.forEach(nome => expect(menuPrincipal().getByRole('link', { name: nome })).toBeInTheDocument());
    ausentes.forEach(nome => expect(menuPrincipal().queryByRole('link', { name: nome })).not.toBeInTheDocument());
    expect(menuPrincipal().getByRole('link', { name: 'Minha conta' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText(/Links de administração/)).not.toBeInTheDocument();
  });

  it.each([
    [tokenDoDev(), '/conta', 'Minha conta', 'início do usuário', 'Você entra como usuário: o início é a Minha conta.'],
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
    [tokenDoDevBasico(), '/projetos', 'Projetos', '/conta', 'Minha conta'],
    [tokenDoGestor(), '/conta', 'Minha conta', '/dashboard', 'Uso da empresa'],
    [tokenValido(), '/conta', 'Minha conta', '/dashboard', 'Uso do dev.kit'],
  ] as const)('fora do início, a trilha e o voltar partem do início do perfil (%#)', async (sessao, rota, pagina, inicio, nome) => {
    renderizar(rota, sessao);
    expect(localizacao().getByRole('link', { name: nome })).toHaveAttribute('href', inicio);
    expect(localizacao().getByText(pagina)).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: `← ${nome}` })).toHaveAttribute('href', inicio);
  });

  it('oferece localização e fallback determinístico em URL direta', () => {
    renderizar('/design/7/checkout/v2', tokenDoDev());
    expect(localizacao().getByText('Versão')).toHaveAttribute('aria-current', 'page');
    expect(localizacao().getByRole('link', { name: 'Minha conta' })).toHaveAttribute('href', '/conta');
    expect(screen.getByRole('link', { name: '← Design' })).toHaveAttribute('href', '/design');
  });

  it.each([
    [tokenDoDevBasico(), '/projetos?retorno=%2F%2Fexterno.test', '← Minha conta', '/conta'],
    [tokenDoDevBasico(), '/projetos?retorno=%2Fusuarios', '← Minha conta', '/conta'],
    [tokenDoGestor(), '/conta?retorno=%2Fempresas', '← Uso da empresa', '/dashboard'],
  ] as const)('um retorno inválido ou proibido na query (%#) não vira voltar: cai no início do perfil', (sessao, rota, nome, inicio) => {
    renderizar(rota, sessao);
    expect(screen.getByRole('link', { name: nome })).toHaveAttribute('href', inicio);
  });
  it('um retorno válido continua sendo o voltar', () => {
    renderizar('/design?retorno=%2Fprojetos%3Fnivel%3Dusuario', tokenDoDevBasico());
    expect(screen.getByRole('link', { name: '← Projetos' })).toHaveAttribute('href', '/projetos?nivel=usuario');
  });

  it('login e empresa longos truncam no próprio nome, com o texto inteiro no title, e o selo e o Sair continuam', () => {
    const login = 'colaboradora.com.um.login.muito.longo.para.o.topo@empresa-de-demonstracao.example';
    const empresa = 'Empresa de Demonstração com Razão Social Extremamente Longa Ltda';
    renderizar('/conta', { ...tokenDoGestor(), login, empresa });
    const nome = sessaoNoTopo().getByTitle(`${login} · ${empresa}`);
    expect(nome).toHaveClass('usuario-nome');
    expect(nome.parentElement).toHaveClass('usuario');
    expect(nome.nextElementSibling).toHaveTextContent('Gestor');
    expect(sessaoNoTopo().getByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });

  it('Escape fecha o menu e devolve o foco ao acionador', async () => {
    renderizar('/conta', tokenDoDev());
    const botao = screen.getByRole('button', { name: '☰ Menu' });
    await userEvent.click(botao);
    expect(botao).toHaveAttribute('aria-expanded', 'true');
    expect(botao).toHaveAccessibleName('Fechar');
    expect(menuPrincipal().getByRole('link', { name: 'Projetos' })).toHaveFocus();
    expect(menuPrincipal().getByRole('button', { name: 'Sair' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(botao).toHaveAttribute('aria-expanded', 'false');
    expect(botao).toHaveFocus();
  });

  it.each([
    [tokenDoDev(), '/usuarios', 'Minha conta'],
    [tokenDoDev(), '/dashboard', 'Minha conta'],
    [tokenDoDev(), '/planos', 'Minha conta'],
    [tokenDoDevBasico(), '/planos', 'Minha conta'],
    [tokenDoDev(), '/catalogo', 'Minha conta'],
    [tokenDoDev(), '/empresa/conhecimento', 'Minha conta'],
    [tokenDoGestor(), '/empresas', 'Uso da empresa'],
    [tokenDoGestor(), '/planos', 'Uso da empresa'],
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

describe('Plano no topo e no menu (projeto sync)', () => {
  it.each([
    [tokenDoDevBasico(), 'Básico'],
    [tokenDoDev(), 'Pro'],
    [tokenDoGestorBasico(), 'Básico'],
  ] as const)('o selo do plano fica ao lado do perfil (%#)', (sessao, plano) => {
    renderizar('/conta', sessao);
    const selo = sessaoNoTopo().getByTitle(`Plano ${plano}`);
    expect(selo).toHaveClass('plano-selo');
    expect(selo).toHaveTextContent(`Plano ${plano}`);
    expect(selo.previousElementSibling).toHaveClass('perfil-selo');
  });
  it('NEGATIVO: o admin não tem selo de plano (acessa tudo)', () => {
    renderizar('/dashboard', tokenValido());
    expect(sessaoNoTopo().queryByTitle(/^Plano /)).not.toBeInTheDocument();
  });
  it('no Básico, Projetos, Design e Remote control ficam no menu marcados PRO; no Pro, sem a marca', () => {
    const { unmount } = renderizar('/conta', tokenDoDevBasico());
    for (const nome of ['Remote control', 'Projetos', 'Produtos', 'Design']) {
      const link = menuPrincipal().getByRole('link', { name: `${nome} (plano Pro)` });
      expect(within(link).getByText('PRO')).toBeInTheDocument();
    }
    expect(menuPrincipal().getByRole('link', { name: 'Minha conta' })).not.toHaveTextContent('PRO');
    unmount();
    sessionStorage.clear();
    renderizar('/conta', tokenDoDev());
    expect(menuPrincipal().queryByText('PRO')).not.toBeInTheDocument();
    expect(menuPrincipal().getByRole('link', { name: 'Remote control' })).toHaveAttribute('href', '/remote-control');
  });
});
