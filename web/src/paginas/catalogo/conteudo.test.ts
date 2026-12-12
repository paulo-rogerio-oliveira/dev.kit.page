import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fluxoDeExemplo } from '../../testes/servidor';
import {
  avisoDeConcorrentesDoPacote, concorrentesDoPacote, disputaRecusada, exclusivaComACompilacao, lerFluxo, lerPlano, lerSkill, lerSkillMarkdown, montarPlano, montarSkill,
  regraDaDisputa,
  nomeDoRepositorio, PLANO_VAZIO, resolucaoNoRepositorio, SKILL_VAZIA, skillMarkdown, soSomenteComando, soSomenteComandoNoPacote, tamanhoEmBytes,
  tamanhoLegivel, textoDoFluxo, trechosDaResolucao, validarPlano, validarSkill,
} from './conteudo';

/**
 * (US #878) A fixture de paridade da skill de compilação: o JSON canônico que o `ExportarSkill` da API e o `SkillJson.Export`
 * do git.kit escrevem byte a byte (o mesmo arquivo, com o mesmo hash, nos dois repositórios — ver o LEIA-ME dela). O texto
 * canônico é em LF; o checkout do Windows (text=auto) pode trazê-lo em CRLF.
 */
const SKILL_DE_COMPILACAO = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),
  '../../../../api/tests/DevKitPage.Core.Tests/Fixtures/skill-de-compilacao/compilar-produto.json'), 'utf8').replace(/\r\n/g, '\n');

/** (projeto visual, item 1) A fixture de paridade da skill de PACOTE: o mesmo arquivo, com o mesmo hash, no git.kit e na API. */
const SKILL_DE_PACOTE = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),
  '../../../../api/tests/DevKitPage.Core.Tests/Fixtures/skill-de-pacote/empacotar-produto.json'), 'utf8').replace(/\r\n/g, '\n');

describe('Conteúdo dos itens do catálogo (US #461) — o formato do dev.kit', () => {
  it('monta a skill como o SkillJson: os campos na ordem do arquivo, indentado com dois espaços', () => {
    const json = montarSkill({
      ...SKILL_VAZIA, name: ' compilar-uau ', description: 'Compila o UAU', content: '# Compilar\r\nRode o build.\n\n',
      arguments: 'branch\n\nBranch\nmodo', repositories: 'uau\n', isCommand: true,
    });

    expect(Object.keys(JSON.parse(json))).toEqual(['name', 'description', 'content', 'arguments', 'repositories', 'isCommand', 'isBackground', 'isPinned']);
    expect(json).toBe([
      '{',
      '  "name": "compilar-uau",',
      '  "description": "Compila o UAU",',
      '  "content": "# Compilar\\nRode o build.",',
      '  "arguments": [',
      '    "branch",',
      '    "modo"',
      '  ],',
      '  "repositories": [',
      '    "uau"',
      '  ],',
      '  "isCommand": true,',
      '  "isBackground": false,',
      '  "isPinned": false',
      '}',
    ].join('\n'));
  });

  it('valida a skill com as mensagens do app e o nome que vira pasta', () => {
    expect(validarSkill(SKILL_VAZIA)).toContain('A skill está sem nome (campo "name").');
    expect(validarSkill({ ...SKILL_VAZIA, name: 'compilar-uau' })).toEqual(['A skill "compilar-uau" veio sem conteúdo (campo "content").']);
    expect(validarSkill({ ...SKILL_VAZIA, name: 'Compilar UAU', content: 'x' })[0]).toMatch(/só minúsculas, números e hífen/);
    expect(validarSkill({ ...SKILL_VAZIA, name: 'compilar-uau-2', content: 'x' })).toEqual([]);
  });

  it('monta a Rule como o TechPlanJson: a chave abre, as marcações fecham', () => {
    const json = montarPlano({ ...PLANO_VAZIO, key: 'geral', description: 'Regras gerais', content: 'Siga.', isRequired: true });

    expect(Object.keys(JSON.parse(json))).toEqual(['key', 'description', 'content', 'repository', 'onlyWithWorkItem', 'isRequired', 'isAgentInstruction']);
    expect(JSON.parse(json)).toMatchObject({ key: 'geral', isRequired: true, isAgentInstruction: false });
    expect(validarPlano(PLANO_VAZIO)).toContain('A Rule está sem descrição (campo "description").');
    expect(validarPlano({ ...PLANO_VAZIO, description: 'Regras' })).toEqual(['A Rule "Regras" veio sem conteúdo (campo "content").']);
  });

  it('lê de volta o que montou (e o conteúdo guardado como objeto)', () => {
    const campos = { ...SKILL_VAZIA, name: 'a', description: 'b', content: 'c', arguments: 'x\ny', isPinned: true };
    expect(lerSkill(montarSkill(campos))).toEqual(campos);
    expect(lerPlano({ key: 'k', description: 'd', content: 'c', isAgentInstruction: 'true' })).toMatchObject({ key: 'k', isAgentInstruction: true, repository: '' });
    expect(lerSkill('não é json')).toEqual(SKILL_VAZIA);
  });

  // (US #878, item 4) A skill de COMPILAÇÃO marcada passa pelo formulário com o campo: ele lê a marcação e a remonta no fim
  // do arquivo, como o app — a ida e volta desktop ↔ API ↔ Board é o MESMO texto, byte a byte, o da fixture de paridade.
  it('lê a skill marcada como de compilação e a remonta byte a byte como o app e a API', () => {
    const campos = lerSkill(SKILL_DE_COMPILACAO);

    expect(campos).toEqual({
      ...SKILL_VAZIA, name: 'compilar-produto', description: 'Compila o produto pela ferramenta da empresa.',
      content: '"{COMPILADOR}" -branch "{REPO_COMPILACAO}" -build {BUILD}', repositories: 'produto', isCommand: true, isCompilation: true,
    });
    expect(montarSkill(campos)).toBe(SKILL_DE_COMPILACAO);
    expect(Object.keys(JSON.parse(montarSkill(campos)) as object).at(-1)).toBe('isCompilation');
  });

  // (US #878, item 4) O item guardado SEM o campo (o de antes da marcação, ou o desmarcado, que a API grava sem ele) volta
  // sem ele: a edição não declara nada, e a API preserva a marcação do item gravado (CompilacaoDaSkillNaApiTests). O false
  // só vai quando o formulário desmarca — é ele que tira a marcação na API —, e as opções e os repositórios vão iguais.
  it('não declara a marcação que não veio, e o false vai só quando o formulário desmarca', () => {
    const antiga = lerSkill(JSON.stringify({ name: 'compilar-uau', content: 'uau.exe', arguments: ['Debug', 'Release'], repositories: ['gbl-2000'], isCommand: true }));

    expect(antiga).not.toHaveProperty('isCompilation');
    expect(Object.keys(JSON.parse(montarSkill(antiga)) as object)).toEqual(['name', 'description', 'content', 'arguments', 'repositories', 'isCommand', 'isBackground', 'isPinned']);

    const desmarcada = JSON.parse(montarSkill({ ...lerSkill(SKILL_DE_COMPILACAO), isCompilation: false })) as Record<string, unknown>;
    expect(desmarcada).toMatchObject({ isCommand: true, repositories: ['produto'], isCompilation: false });
    expect(lerSkill(JSON.stringify(desmarcada)).isCompilation).toBe(false);
  });

  it('lê a marcação com a tolerância do app (texto e 0/1) e deixa não declarado o que não é booleano', () => {
    expect(lerSkill({ name: 'a', isCompilation: ' True ' }).isCompilation).toBe(true);
    expect(lerSkill({ name: 'a', isCompilation: 1 }).isCompilation).toBe(true);
    expect(lerSkill({ name: 'a', isCompilation: 'false' }).isCompilation).toBe(false);
    expect(lerSkill({ name: 'a', isCompilation: 0 }).isCompilation).toBe(false);
    expect(lerSkill({ name: 'a', isCompilation: null })).not.toHaveProperty('isCompilation');
    expect(lerSkill({ name: 'a', isCompilation: 'sim' })).not.toHaveProperty('isCompilation');
  });

  // (US #878, item 4, negativo) A skill marcada que não é somente comando não vai à API: o erro é o texto do app e da API.
  it('recusa a skill marcada para compilação que não é somente comando, com a mensagem do app', () => {
    const invalida = { ...SKILL_VAZIA, name: 'compilar-uau', content: 'x', isCompilation: true };

    expect(validarSkill(invalida)).toEqual([
      'A skill "compilar-uau" está marcada como de compilação (campo "isCompilation"), mas não é somente comando: '
      + 'a compilação roda no host, sem agente. Marque "somente comando" ou desmarque a compilação.',
    ]);
    expect(soSomenteComando('compilar-uau')).toBe(validarSkill(invalida)[0]);
    expect(validarSkill({ ...invalida, isCommand: true })).toEqual([]);
    expect(validarSkill({ ...invalida, isCompilation: false })).toEqual([]);
  });

  // (projeto visual, item 1) A skill de PACOTE passa pelo formulário como a de compilação: a marcação fecha o arquivo, e a ida
  // e volta desktop ↔ API ↔ Board é o mesmo texto da fixture de paridade.
  it('lê a skill marcada para o pacote e a remonta byte a byte como o app e a API', () => {
    const campos = lerSkill(SKILL_DE_PACOTE);

    expect(campos).toEqual({
      ...SKILL_VAZIA, name: 'empacotar-produto', description: 'Gera o pacote do produto pela ferramenta da empresa.',
      content: 'dotnet publish "{REPO_PACOTE}\\src\\App\\App.csproj" -c {CONFIGURACAO} -o "{SAIDA_DO_PACOTE}"', repositories: 'produto',
      isCommand: true, isPackage: true,
    });
    expect(montarSkill(campos)).toBe(SKILL_DE_PACOTE);
    expect(Object.keys(JSON.parse(montarSkill(campos)) as object).at(-1)).toBe('isPackage');
  });

  it('não declara a marcação de pacote que não veio; o false vai só quando o formulário desmarca; lê com a tolerância do app', () => {
    const antiga = lerSkill(JSON.stringify({ name: 'empacotar', content: 'x', repositories: ['produto'], isCommand: true }));
    expect(antiga).not.toHaveProperty('isPackage');
    expect(montarSkill(antiga)).not.toContain('isPackage');

    const desmarcada = JSON.parse(montarSkill({ ...lerSkill(SKILL_DE_PACOTE), isPackage: false })) as Record<string, unknown>;
    expect(desmarcada).toMatchObject({ isCommand: true, repositories: ['produto'], isPackage: false });
    expect(lerSkill({ name: 'a', isPackage: ' True ' }).isPackage).toBe(true);
    expect(lerSkill({ name: 'a', isPackage: 0 }).isPackage).toBe(false);
    expect(lerSkill({ name: 'a', isPackage: 'sim' })).not.toHaveProperty('isPackage');
  });

  // (projeto visual, item 1, negativos) As recusas do app e da API: a de pacote só na somente comando, e uma marcação por skill.
  it('recusa a skill de pacote que não é somente comando e a que tem as duas marcações, com as mensagens do app', () => {
    const invalida = { ...SKILL_VAZIA, name: 'empacotar', content: 'x', isPackage: true };
    expect(validarSkill(invalida)).toEqual([soSomenteComandoNoPacote('empacotar')]);
    expect(soSomenteComandoNoPacote('empacotar')).toBe('A skill "empacotar" está marcada como a do pacote (campo "isPackage"), mas não é somente comando: '
      + 'o Gerar pacote roda o comando no executor, sem agente. Marque "somente comando" ou desmarque o pacote.');
    expect(validarSkill({ ...invalida, isCommand: true })).toEqual([]);
    expect(validarSkill({ ...invalida, isCommand: true, isCompilation: true })).toEqual([exclusivaComACompilacao('empacotar')]);
    expect(exclusivaComACompilacao('empacotar')).toBe('A skill "empacotar" está marcada para a compilação e para o pacote (campos "isCompilation" e "isPackage"): '
      + 'uma marcação por skill. Desmarque uma das duas.');
    expect(validarSkill({ ...invalida, isCommand: true, isCompilation: false })).toEqual([]);
  });

  // (projeto visual, item 1) A resolução no repositório: a regra do ResolucaoDoPacote do app contra as outras skills de pacote.
  it('resolve no repositório: a específica substitui a global, duas no mesmo nível disputam, e a global segue a prévia nativa', () => {
    const pacote = { ...SKILL_VAZIA, name: 'empacotar-cliente', content: 'x', repositories: 'https://github.com/acme/aplicacao-exemplo.git', isCommand: true, isPackage: true };
    const outras = [
      { nome: 'empacotar-padrao', repositorios: [] },
      { nome: 'empacotar-outra', repositorios: ['git@github.com:acme/Aplicacao-Exemplo.git'] },
      { nome: 'empacotar-web', repositorios: ['web'] },
      { nome: 'EMPACOTAR-CLIENTE', repositorios: ['aplicacao-exemplo'] },
    ];
    expect(nomeDoRepositorio('https://github.com/acme/aplicacao-exemplo.git/')).toBe('aplicacao-exemplo');
    expect(nomeDoRepositorio('C:\\src\\produto')).toBe('produto');
    expect(concorrentesDoPacote(pacote, outras)).toEqual(['empacotar-outra']);
    expect(resolucaoNoRepositorio(pacote, outras)).toBe('Resolução em aplicacao-exemplo: esta skill (específica do repositório) · substitui empacotar-padrao (global) '
      + '· disputa com empacotar-outra. Duas específicas no mesmo repositório são recusadas ao salvar.');
    expect(trechosDaResolucao(pacote, outras).filter((t) => t.nome).map((t) => t.texto)).toEqual(['aplicacao-exemplo', 'empacotar-padrao', 'empacotar-outra']);

    const global = { ...pacote, repositories: '' };
    expect(concorrentesDoPacote(global, outras)).toEqual(['empacotar-padrao']);
    expect(resolucaoNoRepositorio(global, outras)).toBe('Resolução: esta skill (global) vale em todo repositório sem skill específica marcada — '
      + 'a prévia de um front segue nativa · disputa com empacotar-padrao. Duas globais são recusadas ao salvar.');
    expect(avisoDeConcorrentesDoPacote(global, ['empacotar-padrao'])).toBe('Atenção: "empacotar-padrao" também está marcada para o pacote sem repositório (global). '
      + 'Duas globais são recusadas ao salvar. Desmarque uma das duas.');
    expect(avisoDeConcorrentesDoPacote(pacote, ['a', 'b'])).toBe('Atenção: "a", "b" também estão marcadas para o pacote de um repositório desta skill. '
      + 'Duas específicas no mesmo repositório são recusadas ao salvar. Desmarque uma das duas.');
    // A recusa ao salvar — o texto do `PacoteDaSkill.DisputaRecusada` do app.
    expect(disputaRecusada(pacote, ['empacotar-outra'])).toBe('A skill "empacotar-cliente" não pode ficar marcada para o pacote: "empacotar-outra" '
      + 'também está marcada para o pacote de um repositório dela. Duas específicas no mesmo repositório são recusadas ao salvar. Desmarque uma das duas.');
    expect(disputaRecusada(global, ['empacotar-padrao'])).toBe('A skill "empacotar-cliente" não pode ficar marcada para o pacote: "empacotar-padrao" '
      + 'também está marcada como global. Duas globais são recusadas ao salvar. Desmarque uma das duas.');
    expect(regraDaDisputa(false)).toBe('Duas específicas no mesmo repositório são recusadas ao salvar.');

    expect(resolucaoNoRepositorio({ ...pacote, isPackage: false }, outras)).toBe('');
    expect(concorrentesDoPacote({ ...pacote, isPackage: undefined }, outras)).toEqual([]);
  });

  it('confere o envelope do fluxo e monta a prévia dos passos', () => {
    const lido = lerFluxo(JSON.stringify(fluxoDeExemplo));

    expect(lido.erros).toEqual([]);
    expect(lido.nome).toBe('entrega uau');
    expect(lido.passos).toEqual([
      { id: 'task', kind: 'Task', skillName: '' },
      { id: 'e1', kind: 'Step', skillName: 'compilar-uau' },
    ]);
    expect(textoDoFluxo(JSON.stringify(fluxoDeExemplo))).toBe(JSON.stringify(fluxoDeExemplo, null, 2));
  });

  it('recusa o fluxo que não é o envelope devkit-fluxo v1', () => {
    expect(lerFluxo('').erros[0]).toMatch(/Cole o JSON do fluxo/);
    expect(lerFluxo('{ "formato": ').erros[0]).toMatch(/^O JSON do fluxo é inválido/);
    expect(lerFluxo('[]').erros).toEqual(['O JSON não descreve um fluxo (era esperado um objeto).']);

    const erros = lerFluxo(JSON.stringify({ formato: 'outro', versao: 2 })).erros;
    expect(erros).toEqual([
      'O arquivo não é um fluxo do dev.kit (o campo "formato" tem de ser "devkit-fluxo").',
      'A versão 2 do formato não é suportada (o site lê a versão 1).',
      'O fluxo está sem nome (campo "nome").',
      'O fluxo está sem o desenho (campo "desenho" com os "nodes").',
    ]);
  });
});

describe('O SKILL.md e a Rule com stack do editor de artefato (US #687)', () => {
  it('o SKILL.md vai e volta: o frontmatter com o nome e a descrição, e o corpo', () => {
    const md = skillMarkdown({ name: 'compilar-net-framework', description: 'Compilar .NET Framework (MSBuild)', content: '# Compilar\n\n1. Ache o MSBuild.' });

    expect(md).toBe('---\nname: compilar-net-framework\ndescription: Compilar .NET Framework (MSBuild)\n---\n\n# Compilar\n\n1. Ache o MSBuild.');
    expect(lerSkillMarkdown(md)).toEqual({ name: 'compilar-net-framework', description: 'Compilar .NET Framework (MSBuild)', content: '# Compilar\n\n1. Ache o MSBuild.', erros: [] });
  });

  it('o frontmatter que falta ou não fecha é erro', () => {
    expect(lerSkillMarkdown('# só o corpo').erros).toEqual(['O SKILL.md começa pelo frontmatter (a linha ---).']);
    expect(lerSkillMarkdown('---\nname: x').erros).toEqual(['O frontmatter do SKILL.md não fecha (falta a segunda linha ---).']);
    expect(lerSkillMarkdown('---\nname: x\n---\ncorpo').erros).toEqual(['O frontmatter está sem a "description".']);
  });

  it('a Rule leva a stack e o tipo só quando existem (o hash das outras não muda)', () => {
    const sem = montarPlano({ ...PLANO_VAZIO, key: 'build', description: 'Build', content: 'x' });
    const com = montarPlano({ ...PLANO_VAZIO, key: 'licenca', description: 'Licença', content: 'x', stack: 'DotNet; vb6, dotnet', tipo: 'Impacto' });

    expect(sem).not.toContain('stack');
    expect(JSON.parse(com)).toMatchObject({ stack: 'dotnet, vb6', tipo: 'impacto' });
    expect(Object.keys(JSON.parse(com)).slice(-2)).toEqual(['stack', 'tipo']);
    expect(lerPlano(com)).toMatchObject({ stack: 'dotnet, vb6', tipo: 'impacto' });
  });

  it('o tamanho em UTF-8 e como o rodapé o escreve', () => {
    expect(tamanhoEmBytes('ação')).toBe(6);
    expect(tamanhoLegivel(900)).toBe('900 B');
    expect(tamanhoLegivel(1229)).toBe('1,2 KB');
  });
});
