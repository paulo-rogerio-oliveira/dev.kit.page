import type { LoginResponse } from './api/tipos';
import { comRetorno, destinoDoCaminho, destinoSeguro, exigePro, inicioDaSessao, listaDeProjetos, menuDaSessao, nomeDoDestino, perfilDaSessao, podeAbrir, recursoDoCaminho, retornoSeguro } from './navegacao';
import { destinoDa } from './sessao';
import { tokenDoDev, tokenDoDevBasico, tokenDoGestor, tokenDoGestorBasico, tokenValido } from './testes/servidor';

describe('Destinos e retorno seguro', () => {
  it.each([tokenValido(), tokenDoGestor(), tokenDoDev()])('mantém a versão e o contexto do Design para $papel', sessao => {
    const origem = '/projetos?nivel=usuario&projeto=7&visao=propostas&filtro=teste#plano';
    const destino = comRetorno('/design/7/login/v2?hash=abc', origem);
    expect(destinoDa(sessao, destino)).toBe(destino);
    expect(retornoSeguro(sessao, origem, '/design/7/login/v2')).toBe(origem);
    expect(destinoDa(sessao, '/design?designTela=login&designModo=uma')).toBe('/design?designTela=login&designModo=uma');
  });
  it.each(['https://externo.test', '//externo.test', '/\\externo.test', '/%2fexterno.test', '/%5cexterno.test', '/%0a/conta', '/x/../conta', '/login', '/trocar-senha', '/desconhecido', '/%ZZ'])('recusa retorno inválido %s', valor => {
    expect(destinoSeguro(tokenDoDev(), valor)).toBeNull();
  });
  it('aplica ACL também ao destino pós-login', () => {
    expect(podeAbrir(tokenDoDev(), '/usuarios')).toBe(false);
    expect(podeAbrir(tokenDoGestor(), '/empresas')).toBe(false);
    expect(podeAbrir(tokenValido(), '/empresa/usuarios')).toBe(false);
    expect(destinoDa(tokenDoGestor(), '/empresas')).toBe('/dashboard');
    expect(destinoDa(tokenDoDev(), '/dashboard')).toBe('/conta');
    expect(destinoDa(tokenValido(), '/empresa/conhecimento')).toBe('/dashboard');
  });
  it.each([tokenValido(), tokenDoGestor(), tokenDoDev(), tokenDoDevBasico()])('(termos, item 3) as páginas institucionais abrem para $papel, sem entrar no menu', sessao => {
    for (const caminho of ['/termos', '/sobre']) {
      expect(podeAbrir(sessao, caminho)).toBe(true);
      expect(destinoDoCaminho(caminho)).toBeUndefined();
    }
    expect(destinoDa(sessao, '/termos#privacidade')).toBe('/termos#privacidade');
  });
  it('leva cada perfil ao seu início — o usuário à Minha conta —, também sem retorno e com retorno inválido', () => {
    expect(inicioDaSessao(tokenDoDev())).toBe('/conta');
    expect(inicioDaSessao(tokenDoDevBasico())).toBe('/conta');
    expect(inicioDaSessao(tokenDoGestor())).toBe('/dashboard');
    expect(inicioDaSessao(tokenValido())).toBe('/dashboard');
    // Sessão gravada antes do papel existir: o admin de então.
    expect(inicioDaSessao({ ...tokenValido(), papel: undefined, ehAdmin: true } as never)).toBe('/dashboard');
    expect(destinoDa(tokenDoDev())).toBe('/conta');
    expect(destinoDa(tokenDoDev(), '//externo.test/board')).toBe('/conta');
    expect(destinoDa({ ...tokenDoDev(), deveTrocarSenha: true }, '/remote-control')).toBe('/trocar-senha');
  });
  it('rotula o Uso por perfil, o Remote control no lugar do Board, e só o mostra a quem pode abrir', () => {
    expect(nomeDoDestino(tokenDoGestor(), '/dashboard')).toBe('Uso da empresa');
    expect(nomeDoDestino(tokenValido(), '/dashboard')).toBe('Uso do dev.kit');
    expect(nomeDoDestino(tokenDoDev(), '/remote-control')).toBe('Remote control');
    expect(nomeDoDestino(tokenDoDev(), '/conta')).toBe('Minha conta');
    expect(nomeDoDestino(tokenDoDev(), '/desconhecido')).toBeUndefined();
    expect(perfilDaSessao(tokenDoDev()).rotulo).toBe('Usuário');
  });
  it('o /board antigo é o Remote control: o login e o retorno continuam aceitando o link antigo', () => {
    const notificacao = `/board?notificacao=${'a'.repeat(32)}`;
    expect(destinoDoCaminho('/board')).toBe(destinoDoCaminho('/remote-control'));
    expect(destinoDa(tokenDoDev(), notificacao)).toBe(notificacao);
    expect(recursoDoCaminho('/board')).toBe('controle-remoto');
  });
  it.each([
    [tokenDoDev(), [['Trabalho', ['Projetos', 'Produtos', 'Design', 'Remote control', 'Documentação', 'Novidades']], ['Conta', ['Minha conta']]]],
    [tokenDoGestor(), [['Empresa', ['Uso da empresa', 'Usuários da empresa', 'Catálogo da empresa', 'Repositórios e convenções', 'Relatos']],
      ['Trabalho', ['Remote control', 'Projetos', 'Produtos', 'Design', 'Catálogo', 'Documentação', 'Novidades']], ['Conta', ['Minha conta']]]],
    [tokenValido(), [['Administração', ['Uso do dev.kit', 'Leads', 'Novidades', 'Empresas', 'Usuários', 'Planos', 'Pagamentos', 'E-mail', 'Relatos']],
      ['Trabalho', ['Remote control', 'Projetos', 'Produtos', 'Design', 'Catálogo', 'Documentação']], ['Conta', ['Minha conta']]]],
  ] as const)('agrupa o menu na ordem do perfil (%#), só com o que podeAbrir autoriza', (sessao, esperado) => {
    const menu = menuDaSessao(sessao);
    expect(menu.map(g => [g.titulo, g.destinos.map(d => d.nome)])).toEqual(esperado);
    menu.flatMap(g => g.destinos).forEach(d => expect(podeAbrir(sessao, d.caminho)).toBe(true));
  });
  it('NEGATIVO: o usuário não tem Catálogo nem Repositórios e convenções, no menu nem na rota; o gestor e o admin continuam', () => {
    for (const sessao of [tokenDoDev(), tokenDoDevBasico()]) {
      const caminhos = menuDaSessao(sessao).flatMap(g => g.destinos.map(d => d.caminho));
      expect(caminhos).not.toContain('/catalogo');
      expect(caminhos).not.toContain('/empresa/conhecimento');
      expect(podeAbrir(sessao, '/catalogo')).toBe(false);
      expect(podeAbrir(sessao, '/empresa/conhecimento')).toBe(false);
    }
    expect(podeAbrir(tokenDoGestor(), '/catalogo')).toBe(true);
    expect(podeAbrir(tokenDoGestor(), '/empresa/conhecimento')).toBe(true);
    expect(podeAbrir(tokenValido(), '/catalogo')).toBe(true);
  });
  it('marca PRO os destinos do Pro só no Básico; no Pro e para o admin, sem a marca', () => {
    const marcados = (sessao: Parameters<typeof menuDaSessao>[0]) => menuDaSessao(sessao).flatMap(g => g.destinos).filter(d => d.pro).map(d => d.nome);
    expect(marcados(tokenDoDevBasico())).toEqual(['Projetos', 'Produtos', 'Design', 'Remote control']);
    expect(marcados(tokenDoGestorBasico())).toEqual(['Remote control', 'Projetos', 'Produtos', 'Design']);
    expect(marcados(tokenDoDev())).toEqual([]);
    expect(marcados(tokenValido())).toEqual([]);
    // O admin acessa tudo, qualquer que seja o plano.
    expect(exigePro({ ...tokenValido(), plano: 'basico', recursos: [] }, '/remote-control')).toBe(false);
    // A versão de design é do Design; a sessão gravada antes dos planos vale como o Básico.
    expect(exigePro(tokenDoDevBasico(), '/design/7/checkout/v2')).toBe(true);
    expect(exigePro({ ...tokenDoDev(), plano: undefined, recursos: undefined }, '/projetos')).toBe(true);
    expect(exigePro(tokenDoDevBasico(), '/conta')).toBe(false);
  });
  it('nega por perfil os destinos de outro perfil (menu e rota), inclusive a aba Planos do admin', () => {
    for (const caminho of ['/usuarios', '/empresas', '/planos', '/dashboard', '/relatos', '/empresa/usuarios', '/empresa/catalogo']) {
      expect(podeAbrir(tokenDoDev(), caminho)).toBe(false);
      expect(podeAbrir(tokenDoDevBasico(), caminho)).toBe(false);
    }
    for (const caminho of ['/empresas', '/usuarios', '/planos']) expect(podeAbrir(tokenDoGestor(), caminho)).toBe(false);
    // (termos, itens 4 e 5) O cadastro das novidades é só do admin; as Novidades dos outros perfis são a página do site.
    const novidadesDoMenu = (sessao: LoginResponse) => menuDaSessao(sessao).flatMap(g => g.destinos).filter(d => d.nome === 'Novidades').map(d => d.caminho);
    for (const sessao of [tokenDoDev(), tokenDoDevBasico(), tokenDoGestor()]) {
      expect(podeAbrir(sessao, '/novidades/gerenciar')).toBe(false);
      expect(podeAbrir(sessao, '/novidades')).toBe(true);
      expect(novidadesDoMenu(sessao)).toEqual(['/novidades']);
    }
    expect(podeAbrir(tokenValido(), '/novidades')).toBe(true);
    expect(novidadesDoMenu(tokenValido())).toEqual(['/novidades/gerenciar']);
    expect(podeAbrir(tokenValido(), '/novidades/gerenciar')).toBe(true);
    for (const caminho of ['/empresa/conhecimento', '/empresa/usuarios', '/empresa/catalogo']) expect(podeAbrir(tokenValido(), caminho)).toBe(false);
    expect(podeAbrir(tokenValido(), '/planos')).toBe(true);
  });
  it('evita ciclos diretos, indiretos e retornos proibidos', () => {
    expect(retornoSeguro(tokenDoDev(), '/design?designModo=uma', '/design')).toBeNull();
    expect(retornoSeguro(tokenDoDev(), comRetorno('/projetos', '/design'), '/design')).toBeNull();
    expect(retornoSeguro(tokenDoDev(), '/usuarios', '/design')).toBeNull();
    const design = comRetorno('/design?designTela=login', '/projetos?projeto=7');
    expect(retornoSeguro(tokenDoDev(), design, '/design/7/login/v2')).toBe(design);
  });
  it('volta à lista conservando filtros e parâmetros adicionais', () => {
    expect(listaDeProjetos(new URLSearchParams('nivel=usuario&projeto=7&visao=propostas&situacao=aprovado&extra=1')))
      .toBe('/projetos?nivel=usuario&situacao=aprovado&extra=1');
  });
});
