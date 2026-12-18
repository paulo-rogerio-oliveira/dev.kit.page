import { comRetorno, destinoSeguro, inicioDaSessao, listaDeProjetos, menuDaSessao, nomeDoDestino, perfilDaSessao, podeAbrir, retornoSeguro } from './navegacao';
import { destinoDa } from './sessao';
import { tokenDoDev, tokenDoGestor, tokenValido } from './testes/servidor';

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
    expect(destinoDa(tokenDoDev(), '/dashboard')).toBe('/board');
    expect(destinoDa(tokenValido(), '/empresa/conhecimento')).toBe('/dashboard');
  });
  it('leva cada perfil ao seu início, também sem retorno e com retorno inválido', () => {
    expect(inicioDaSessao(tokenDoDev())).toBe('/board');
    expect(inicioDaSessao(tokenDoGestor())).toBe('/dashboard');
    expect(inicioDaSessao(tokenValido())).toBe('/dashboard');
    // Sessão gravada antes do papel existir: o admin de então.
    expect(inicioDaSessao({ ...tokenValido(), papel: undefined, ehAdmin: true } as never)).toBe('/dashboard');
    expect(destinoDa(tokenDoDev())).toBe('/board');
    expect(destinoDa(tokenDoDev(), '//externo.test/board')).toBe('/board');
    expect(destinoDa({ ...tokenDoDev(), deveTrocarSenha: true }, '/board')).toBe('/trocar-senha');
  });
  it('rotula o Uso por perfil e só o mostra a quem pode abrir', () => {
    expect(nomeDoDestino(tokenDoGestor(), '/dashboard')).toBe('Uso da empresa');
    expect(nomeDoDestino(tokenValido(), '/dashboard')).toBe('Uso do dev.kit');
    expect(nomeDoDestino(tokenDoDev(), '/board')).toBe('Board');
    expect(nomeDoDestino(tokenDoDev(), '/desconhecido')).toBeUndefined();
    expect(perfilDaSessao(tokenDoDev()).rotulo).toBe('Usuário');
  });
  it.each([
    [tokenDoDev(), [['Trabalho', ['Board', 'Projetos', 'Design', 'Catálogo']], ['Empresa', ['Repositórios e convenções']], ['Conta', ['Minha conta']]]],
    [tokenDoGestor(), [['Empresa', ['Uso da empresa', 'Usuários da empresa', 'Catálogo da empresa', 'Repositórios e convenções', 'Relatos']],
      ['Trabalho', ['Board', 'Projetos', 'Design', 'Catálogo']], ['Conta', ['Minha conta']]]],
    [tokenValido(), [['Administração', ['Uso do dev.kit', 'Empresas', 'Usuários', 'Relatos']],
      ['Trabalho', ['Board', 'Projetos', 'Design', 'Catálogo']], ['Conta', ['Minha conta']]]],
  ] as const)('agrupa o menu na ordem do perfil (%#), só com o que podeAbrir autoriza', (sessao, esperado) => {
    const menu = menuDaSessao(sessao);
    expect(menu.map(g => [g.titulo, g.destinos.map(d => d.nome)])).toEqual(esperado);
    menu.flatMap(g => g.destinos).forEach(d => expect(podeAbrir(sessao, d.caminho)).toBe(true));
  });
  it('nega por perfil os destinos de outro perfil (menu e rota)', () => {
    for (const caminho of ['/usuarios', '/empresas', '/dashboard', '/relatos', '/empresa/usuarios', '/empresa/catalogo']) {
      expect(podeAbrir(tokenDoDev(), caminho)).toBe(false);
    }
    for (const caminho of ['/empresas', '/usuarios']) expect(podeAbrir(tokenDoGestor(), caminho)).toBe(false);
    for (const caminho of ['/empresa/conhecimento', '/empresa/usuarios', '/empresa/catalogo']) expect(podeAbrir(tokenValido(), caminho)).toBe(false);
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
