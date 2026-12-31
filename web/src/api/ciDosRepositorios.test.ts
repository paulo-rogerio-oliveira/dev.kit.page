import { chaveDoRepositorio, ondeRodaASuite, origemDoCi, textoDasMudancas, textoDoCi } from './ciDosRepositorios';

describe('CI dos repositórios (funcionamento-workflow, item 7)', () => {
  it.each(['https://github.com/acme/portal', 'https://github.com/Acme/Portal.git', 'git@github.com:acme/portal.git', 'ssh://git@github.com/acme/portal/',
    'https://usuario@github.com/acme/portal', ' github.com/acme/portal '])('%s é a mesma linha da API', caminho => {
    expect(chaveDoRepositorio(caminho)).toBe('github.com/acme/portal');
  });

  it('sem leitura e sem CI são estados diferentes', () => {
    for (const ci of [null, undefined, { origem: 'sem-leitura' as const, workflows: [] }]) {
      expect(textoDoCi(ci)).toBe('Ainda sem leitura');
      expect(ondeRodaASuite(ci)).toBe('O dev.kit ainda não leu o CI deste repositório.');
    }
    expect(textoDoCi({ origem: 'sem-ci', workflows: [] })).toBe('Sem CI');
    // O ajuste e o arquivo que dizem "sem CI" conservam a origem deles.
    expect(textoDoCi({ origem: 'ajuste', workflows: [] })).toBe('Sem CI');
    expect(origemDoCi({ origem: 'ajuste', workflows: [] }).rotulo).toBe('Ajustado');
  });

  it('as mudanças em frases curtas', () => {
    expect(textoDasMudancas([{ tipo: 'renomeado', workflow: 'Testes do portal', anterior: 'Testes' }, { tipo: 'removido', workflow: 'Lint' }, { tipo: 'novo', workflow: 'Build' }]))
      .toBe('Testes virou Testes do portal, Lint saiu, Build é novo');
    expect(textoDasMudancas(null)).toBe('');
  });
});
