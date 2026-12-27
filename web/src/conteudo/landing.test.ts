import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BOARD_WEB, CABECALHOS, CATALOGO, CHAMADAS, COMO_AJUDA, COMPARATIVO, CONCEITOS, CONTEXTO, EMPRESAS, FABRICA, HERO, INTEGRACOES, MENU, MODOS, MOTIVOS,
  O_QUE_RECEBE, PASSOS, PERGUNTAS, PLANOS, PLANOS_DO_USUARIO, PLATAFORMA, POR_QUE_FABRICA, PRODUTOS_COMPARADOS, RECURSOS, RODAPE, ROTULO_DA_DISPONIBILIDADE, rotuloDaSecao,
  SECOES, SEGURANCA, VIDEO_DO_HERO,
} from './landing';
import { VITRINE } from '../../midia/roteiro.mjs';

// Relativo a este arquivo (src/conteudo), e não à pasta de onde o Vitest foi chamado.
const WEB = join(__dirname, '..', '..');
const PUBLICO = join(WEB, 'public');
const arquivo = (url: string) => join(PUBLICO, ...url.split('/').filter(Boolean));

/** Todo o conteúdo da página, para as recusas: o que a landing não pode dizer. */
const CONTEUDO = [
  HERO, CHAMADAS, VIDEO_DO_HERO, POR_QUE_FABRICA, O_QUE_RECEBE, MOTIVOS, MODOS, COMO_AJUDA, PLATAFORMA, BOARD_WEB, CABECALHOS, PASSOS, RECURSOS, CONCEITOS,
  FABRICA, CATALOGO, CONTEXTO, COMPARATIVO, INTEGRACOES, SEGURANCA, EMPRESAS, PLANOS, PERGUNTAS,
];

/** Os textos soltos (as folhas string) de um conteúdo, para conferir frase a frase. */
function textos(valor: unknown): string[] {
  if (typeof valor === 'string') return [valor];
  if (Array.isArray(valor)) return valor.flatMap(textos);
  if (valor && typeof valor === 'object') return Object.values(valor).flatMap(textos);
  return [];
}

/** As meta tags de web/index.html, pelo nome ou pela propriedade. */
const INDEX = readFileSync(join(WEB, 'index.html'), 'utf8');
const meta = (chave: string) => INDEX.match(new RegExp(`<meta (?:name|property)="${chave}" content="([^"]*)"`))?.[1];

describe('conteúdo da landing (landing-2, item 1)', () => {
  it('as seções seguem as propostas: o hero, as seções do argumento novo, as preservadas e a chamada final', () => {
    expect(SECOES.map((s) => s.id)).toEqual([
      'inicio', 'por-que-fabrica', 'o-que-recebe', 'beneficios', 'modos', 'como-ajuda', 'plataforma', 'board-web', 'como-funciona', 'recursos',
      'conceitos', 'fabrica', 'catalogo', 'comparativo', 'integracoes', 'seguranca', 'empresas', 'planos', 'contato', 'faq', 'comecar',
    ]);
    // O topo da proposta home v010: Por que o dev.kit, Modos de uso, Recursos e Planos (o Entrar e o Testar grátis ao lado).
    expect(MENU.map(rotuloDaSecao)).toEqual(['Por que o dev.kit', 'Modos de uso', 'Recursos', 'Planos']);
    // O contato virou o Fale com a gente, para empresas.
    expect(rotuloDaSecao('contato')).toBe('Fale com a gente');
    expect(CABECALHOS.contato).toMatchObject({ rotulo: 'Para empresas', titulo: 'Fale com a gente' });
  });

  it('nenhuma seção fica sem caminho: o que não está no menu está no rodapé, sem repetir, na ordem da página', () => {
    const comLink = new Set<string>([...MENU, ...RODAPE]);
    // Só ficam fora o início (a marca leva a ele) e a chamada final (logo acima do rodapé).
    expect(SECOES.map((s) => s.id).filter((id) => !comLink.has(id))).toEqual(['inicio', 'comecar']);
    expect(comLink.size).toBe(MENU.length + RODAPE.length);
    for (const id of comLink) expect(SECOES.map((s) => s.id)).toContain(id);
    const posicao = (id: string) => SECOES.findIndex((s) => s.id === id);
    expect([...RODAPE].sort((a, b) => posicao(a) - posicao(b))).toEqual([...RODAPE]);
    expect(RODAPE).toContain('contato');
  });

  it('o hero traz o argumento da definição: o rótulo, o título com o destaque, o subtítulo e a nota', () => {
    expect(HERO.rotulo).toBe('Fábrica de software agêntica · .NET e React/Angular');
    expect(HERO.titulo).toBe('Autonomia de agente, controle de desenvolvedor.');
    expect(HERO.titulo.endsWith(HERO.destaque)).toBe(true);
    expect(HERO.destaque).toBe('controle de desenvolvedor.');
    expect(HERO.texto).toBe(
      'O dev.kit é a fábrica de software agêntica para .NET e React/Angular. Ele planeja, implementa, avalia e integra com Claude e Codex, e devolve o controle a você quando precisar.',
    );
    expect(HERO.nota).toBe('App para Windows. Comece com uma pergunta ao Orquestrador.');
    // A chamada principal é o teste grátis; o segundo botão leva ao Por que o dev.kit.
    expect(CHAMADAS).toMatchObject({ topo: 'Testar grátis', testar: 'Testar grátis por 14 dias', porQue: { rotulo: 'Por que o dev.kit', destino: '#beneficios' } });
  });

  it('o vídeo do hero: a moldura, a legenda, o Pausar/Reproduzir, os seis capítulos e a vitrine clara de public/midia', () => {
    expect(VIDEO_DO_HERO.legenda).toBe('Do projeto criado ao projeto entregue · cerca de 55 s, sem som');
    expect(VIDEO_DO_HERO.capitulos).toEqual(['Criar o projeto', 'Plano em ondas', 'Propostas visuais', 'Aprovar e disparar', 'Avaliadores', 'Projeto entregue']);
    expect([VIDEO_DO_HERO.pausar, VIDEO_DO_HERO.reproduzir]).toEqual(['Pausar', 'Reproduzir']);
    expect(VIDEO_DO_HERO.midia).toMatchObject({
      video: { webm: '/midia/vitrine.webm', mp4: '/midia/vitrine.mp4' }, poster: '/midia/vitrine.jpg', largura: 1280, altura: 720,
    });
    expect(VIDEO_DO_HERO.midia.alt.length).toBeGreaterThan(60);
    for (const url of [VIDEO_DO_HERO.midia.poster, VIDEO_DO_HERO.midia.video.webm, VIDEO_DO_HERO.midia.video.mp4]) expect(existsSync(arquivo(url)), url).toBe(true);
  });

  it('a página tem UM vídeo só: public/midia guarda o vídeo do hero e nada mais, e public/capturas só as telas do roteiro', () => {
    expect(readdirSync(join(PUBLICO, 'midia')).sort()).toEqual(['vitrine.jpg', 'vitrine.mp4', 'vitrine.webm']);
    const usadas = new Set(VITRINE.slides.map((s) => s.tela!.arquivo));
    expect(readdirSync(join(PUBLICO, 'capturas')).sort()).toEqual([...usadas].sort());
    // Nenhum GIF e nenhum vídeo dos recursos (o orquestrador.gif e agente, codex, design, fluxos, replicacao, board).
    expect(JSON.stringify(CONTEUDO)).not.toMatch(/\/midia\/(?!vitrine\.)|\.gif\b|\/capturas\//);
  });

  it('por que uma fábrica, o que você recebe, os sete motivos e como ajuda trazem os textos da definição', () => {
    expect(POR_QUE_FABRICA.titulo).toBe('Agentes de IA já escrevem código. O difícil é confiar no resultado sem vigiar cada passo.');
    expect(POR_QUE_FABRICA.texto).toContain('Quando os tokens acabam, ele retoma de onde parou.');
    expect(POR_QUE_FABRICA.cartoes.map((c) => c.titulo)).toEqual(['O que é', 'Para quem']);
    expect(POR_QUE_FABRICA.cartoes[1].texto).toContain('Para desenvolvedores de .NET Framework, .NET e React/Angular');
    expect(O_QUE_RECEBE.titulo).toBe('O que você recebe');
    expect(O_QUE_RECEBE.itens).toHaveLength(8);
    expect(O_QUE_RECEBE.itens).toContain('Execução sem supervisão até o projeto terminar, inclusive numa máquina virtual.');
    expect(MOTIVOS.titulo).toBe('Por que o dev.kit');
    expect(MOTIVOS.itens.map((m) => m.titulo)).toEqual([
      'Autonomia na medida certa.', 'Qualidade com portões.', 'Você também é um harness.', 'Não para quando os tokens acabam.',
      'Você vê antes de estar pronto.', 'Feito para a sua pilha.', 'Do seu jeito.',
    ]);
    expect(COMO_AJUDA.titulo).toBe('Como ajuda');
    expect(COMO_AJUDA.cartoes.map((c) => [c.titulo, c.etiquetas])).toEqual([
      ['Harnesses suportados', ['Codex', 'Claude', 'Você']], ['dev.kit e backlog', ['Azure Boards opcional']],
    ]);
  });

  it('os modos de uso: a tabela Duração, Modo e Quando usar da definição e a régua de 0% a 100%', () => {
    expect(MODOS.titulo).toBe('Um modo para cada duração de trabalho');
    expect(MODOS.colunas).toEqual(['Duração', 'Modo', 'Quando usar']);
    expect(MODOS.linhas.map((l) => [l.duracao, l.modo])).toEqual([
      ['Curta', 'Orquestrador'], ['Normal', 'Fluxo simples com controle'], ['Normal', 'Fluxo simples com autonomia'], ['Média', 'Fluxos'], ['Longa', 'Projetos'],
    ]);
    expect(MODOS.regua).toEqual({ de: '0% de autonomia', ate: '100% de autonomia' });
  });

  it('a chamada final é a da definição, com o teste grátis e os planos', () => {
    expect(CABECALHOS.ctaFinal.titulo).toBe('Comece com uma pergunta ao Orquestrador. Termine com o projeto entregue.');
    expect(CABECALHOS.ctaFinal.titulo.endsWith(CABECALHOS.ctaFinal.destaque)).toBe(true);
    expect(CHAMADAS.planos).toEqual({ rotulo: 'Ver os planos', destino: '#planos' });
  });

  it('NEGATIVO: as frases do argumento antigo e a chamada de demonstração não voltam ao conteúdo', () => {
    const tudo = JSON.stringify(CONTEUDO);
    for (const antiga of [
      'Planeje, acompanhe e entregue', 'agentes de código', 'Seu trabalho, do plano à entrega', 'Do work item à Pull Request', 'Do pedido à entrega',
      'Quero uma demonstração', 'Pedir demonstração', 'Veja o dev.kit numa task do seu time', 'Cada recurso com a sua demonstração', 'Novo na versão 5',
      'pedido de demonstração',
    ]) expect(tudo, antiga).not.toContain(antiga);
  });

  it('NEGATIVO: nenhum harness além de Codex, Claude e o desenvolvedor, e nenhum texto que exija work item ou o Azure Boards', () => {
    const tudo = JSON.stringify(CONTEUDO);
    expect(tudo).not.toMatch(/\b(Kiro|Kimi|GLM)\b/);
    expect(tudo).not.toMatch(/provedor(es)? cognitivo/i);
    expect(tudo).not.toMatch(/do work item|o work item e o planejamento|lê o work item|repositórios do work item/i);
    // O Azure Boards é opcional onde a página o cita como integração.
    expect(COMO_AJUDA.cartoes[1].etiquetas).toContain('Azure Boards opcional');
    expect(INTEGRACOES.find((i) => i.nome === 'Azure DevOps')!.texto).toMatch(/^Opcional/);
    expect(PERGUNTAS.find((p) => p.pergunta === 'Preciso usar o Azure Boards?')!.resposta).toMatch(/^Não\./);
    // Recursos, Integrações e FAQ citam os harnesses Codex, Claude e o desenvolvedor.
    const harnesses = [
      RECURSOS.find((r) => r.id === 'agente')!.marcadores.join(' '),
      INTEGRACOES.find((i) => i.nome === 'Harnesses')!.texto,
      PERGUNTAS.find((p) => p.pergunta === 'Quais harnesses ele usa?')!.resposta,
    ];
    for (const lista of harnesses) {
      expect(lista).toContain('Codex');
      expect(lista).toContain('Claude');
      expect(lista).toMatch(/você/i);
    }
  });

  it('o Fale com a gente é o contato das empresas: o plano para empresas leva a ele, e o FAQ fala dos dados do contato', () => {
    expect(CHAMADAS.faleConosco).toEqual({ rotulo: 'Fale com a gente', destino: '#contato' });
    expect(PERGUNTAS.find((p) => p.pergunta === 'O que acontece com os dados do contato?')!.resposta).toContain('só para o contato');
    // O botão que a Minha conta mostra ao assinante (componentes/Assinatura.tsx).
    expect(PERGUNTAS.find((p) => p.pergunta === 'Como cancelo a assinatura?')!.resposta).toContain('em "Cancelar assinatura"');
    expect(PERGUNTAS.find((p) => p.pergunta === 'Como funciona o plano para empresas?')!.resposta).toMatch(/^Fale com a gente/);
  });

  it('as meta tags de index.html trazem o título e o subtítulo novos, e nenhuma pede demonstração', () => {
    const titulo = INDEX.match(/<title>([^<]*)<\/title>/)![1];
    expect(titulo).toBe('dev.kit — Autonomia de agente, controle de desenvolvedor.');
    for (const chave of ['og:title', 'twitter:title']) expect(meta(chave), chave).toBe(titulo);
    for (const chave of ['description', 'og:description', 'twitter:description']) expect(meta(chave), chave).toBe(HERO.texto);
    expect(meta('og:image')).toBe('__URL_DO_SITE__/compartilhar.jpg');
    expect(INDEX).not.toMatch(/demonstra[çc][ãa]o|agentes de código/i);
  });

  it('os recursos em cartões (home-recursos v003): 01–07, título, texto e marcadores, sem mídia nem moldura', () => {
    expect(CABECALHOS.recursos).toEqual({
      rotulo: 'Recursos', titulo: 'Cada recurso em detalhe', subtitulo: 'O vídeo do topo mostra um projeto inteiro; aqui está o que cada parte do dev.kit faz.',
    });
    expect(RECURSOS.map((r) => r.id)).toEqual(['orquestrador', 'agente', 'harness', 'design', 'fluxos', 'replicacao', 'horas']);
    expect(RECURSOS.map((r) => r.numero)).toEqual(['01', '02', '03', '04', '05', '06', '07']);
    expect(RECURSOS[2].titulo).toBe('Você escolhe o harness de cada papel');
    for (const recurso of RECURSOS) {
      expect(Object.keys(recurso).sort()).toEqual(['id', 'marcadores', 'numero', 'texto', 'titulo']);
      expect(recurso.marcadores.length).toBeGreaterThanOrEqual(2);
    }
    const fluxos = RECURSOS.find((r) => r.id === 'fluxos')!;
    for (const termo of ['Gatilhos', 'teto de rodadas', 'impasse', 'nota mínima', 'Exporte e importe']) expect([fluxos.texto, ...fluxos.marcadores].join(' ')).toContain(termo);
    expect(RECURSOS.find((r) => r.id === 'design')!.marcadores).toContain('A recaptura é comparada com a proposta na avaliação');
    expect(RECURSOS.find((r) => r.id === 'horas')!.texto).toMatch(/^Com o Azure Boards/);
  });

  it('os recursos do dev.kit.page: os três cartões com destinos que existem e as quatro peças', () => {
    expect(PLATAFORMA.cartoes.map((c) => [c.titulo, c.link.rotulo, c.link.destino])).toEqual([
      ['Projetos e Remote control', 'Conhecer os recursos', '#board-web'],
      ['Design e avaliação', 'Como funciona o Design', '#recurso-design'],
      ['Catálogo e contexto', 'Explorar o catálogo', '/catalogo'],
    ]);
    const ancoras = [...SECOES.map((s) => s.id), ...RECURSOS.map((r) => `recurso-${r.id}`)];
    for (const { link } of PLATAFORMA.cartoes) if (link.destino.startsWith('#')) expect(ancoras, link.destino).toContain(link.destino.slice(1));
    expect(PLATAFORMA.pecas.itens.map((p) => [p.id, p.nome])).toEqual([
      ['desktop', 'App desktop'], ['servico', 'Serviço do Windows'], ['devcli', 'devcli'], ['board-web', 'Remote control'],
    ]);
  });

  it('o Remote control (o Board do site renomeado) diz o que cada recurso exige: login no Pro, a fila liberada pelo administrador ou o navegador', () => {
    expect(BOARD_WEB.recursos.map((r) => [r.titulo, r.requisito, r.rota])).toEqual([
      ['O retrato de cada máquina', 'login', '/remote-control'],
      ['Decisões com as evidências', 'login', '/remote-control'],
      ['Projetos em ondas', 'login', '/projetos'],
      ['Design compartilhado', 'login', '/design'],
      ['Conversa remota', 'fila', '/remote-control'],
      ['Ligar e reiniciar o dev.kit', 'fila', '/remote-control'],
      ['Avisos no dispositivo', 'navegador', '/remote-control'],
    ]);
    const condicoes = BOARD_WEB.condicoes.itens.join(' ');
    expect(condicoes).toContain('criada quando o administrador do dev.kit libera a provisão para a sua conta');
    expect(condicoes).toContain('Aprovar o plano e disparar um projeto viram pedido à máquina, pela fila do controle remoto: o dev.kit repete os portões antes de executar.');
    expect(BOARD_WEB.recursos[1].texto).toContain('Sem o snapshot, a aprovação fica no dev.kit.');
    // (projeto sync) O Remote control, os Projetos e o Design do site são do Pro: a seção diz isso antes de prometer.
    expect(BOARD_WEB.rotulo).toBe('Remote control');
    expect(BOARD_WEB.requisitos.login).toBe('Com login, no Pro');
    expect(condicoes).toContain('o Remote control, os Projetos e o Design no site são do Pro');
    expect(BOARD_WEB.ctas.entrar).toEqual({ rotulo: 'Entrar no Remote control', destino: '/remote-control' });
  });

  it('NEGATIVO (projeto sync): nenhum rótulo do Board do site restante — o "Board web" virou Remote control e a rota é /remote-control', () => {
    const tudo = JSON.stringify(CONTEUDO);
    expect(tudo).not.toMatch(/Board web/);
    expect(tudo).not.toMatch(/'\/board'|"\/board"/);
    // O que fica é o Board do app desktop (que não muda de nome) e o Azure Boards.
    expect(PLATAFORMA.pecas.itens.find((p) => p.id === 'desktop')!.texto).toContain('o Board com o Orquestrador');
  });

  it('(projeto sync) os planos Básico e Pro da assinatura individual, sem preço fixo no código', () => {
    expect(PLANOS_DO_USUARIO.map((p) => [p.id, p.nome])).toEqual([['basico', 'Básico'], ['pro', 'Pro']]);
    expect(JSON.stringify(PLANOS_DO_USUARIO)).not.toMatch(/R\$|\d/);
  });

  it('nenhum texto oferece a conversa ou os comandos remotos sem dizer que dependem da fila liberada', () => {
    const remoto = /conversa remota|comandos remotos|\blig(?:a|ar)\b[^.]*\bdev\.kit/i;
    const frases = textos([...CONTEUDO.filter((c) => c !== BOARD_WEB), { ...BOARD_WEB, recursos: [] }]).flatMap((t) => t.split(/(?<=\.)\s/));
    const citam = frases.filter((f) => remoto.test(f));
    expect(citam.length).toBeGreaterThanOrEqual(4);
    for (const frase of citam) expect(frase, frase).toMatch(/\bfila\b/);
    for (const r of BOARD_WEB.recursos) expect(r.requisito === 'fila', r.titulo).toBe(remoto.test(`${r.titulo}. ${r.texto}`));
  });

  it('o contexto diz para quem ele existe: a conta de uma empresa ou da assinatura individual, no site', () => {
    expect(CONTEXTO.texto).toContain('Com a conta de uma empresa ou da assinatura individual');
    expect(CONTEXTO.itens[0].texto).toContain('num tema em conflito vale o seu');
  });

  it('os planos são o teste grátis, o individual e o de empresas, sem preço inventado na página (US #425)', () => {
    expect(PLANOS.map((p) => p.id)).toEqual(['teste', 'individual', 'empresas']);
    expect(PLANOS[0].resumo).toContain('14 dias');
    expect(JSON.stringify(PLANOS)).not.toMatch(/R\$/);
    expect(CATALOGO.itens).toHaveLength(3);
  });

  it('nenhum texto da página explica o dashboard nem fala em métricas (US #381)', () => {
    const tudo = JSON.stringify(CONTEUDO);
    expect(tudo).not.toMatch(/dashboard/i);
    expect(tudo).not.toMatch(/m[ée]tricas?/i);
  });

  it('o código-fonte fica na máquina, e o que sai é o que a pessoa pede: o push, o artefato ou as capturas do Design', () => {
    const codigo = SEGURANCA.find((s) => s.titulo === 'Seu código fica com você')!.texto;
    expect(codigo).toContain('só sai pelo push do branch, quando a regra do fluxo permite');
    expect(PERGUNTAS.find((p) => p.pergunta === 'Onde o código roda?')!.resposta).toContain('um artefato gerado pelo Remote control ou as capturas do Design');
  });

  it('o como funciona vai do pedido à Pull Request, em sete etapas, sem exigir work item', () => {
    expect(CABECALHOS.comoFunciona.titulo).toBe('Do pedido à Pull Request, em sete etapas');
    expect(PASSOS.map((p) => p.titulo)).toEqual(['Clona', 'Implementa', 'Compila', 'Testa', 'Avalia', 'Commit e push', 'Pull Request']);
    expect(PASSOS[0].texto).toBe('Os repositórios da tarefa, no branch certo.');
    expect(PASSOS[5].texto).toContain('quando houver');
  });

  it('toda linha do comparativo tem valor para cada produto, e o dev.kit é a primeira coluna', () => {
    expect(PRODUTOS_COMPARADOS[0]).toEqual({ id: 'devkit', nome: 'dev.kit' });
    for (const linha of COMPARATIVO) {
      for (const produto of PRODUTOS_COMPARADOS) expect(ROTULO_DA_DISPONIBILIDADE[linha.valores[produto.id]], `${linha.recurso} × ${produto.nome}`).toBeTruthy();
      expect(linha.valores.devkit).toBe('sim');
    }
  });

  it('a promessa de privacidade cita o trace sem caminhos e o consentimento da empresa', () => {
    const telemetria = SEGURANCA.find((s) => s.titulo.startsWith('Telemetria'))!.texto;
    expect(telemetria).toContain('trace de um erro, que sai sem caminhos, e-mails nem URLs');
    expect(telemetria).toContain('só com o seu consentimento');
    expect(EMPRESAS.itens.map((i) => i.titulo)).toEqual(expect.arrayContaining(['Consentimento do colaborador', 'Exportação auditada']));
  });

  it('os conceitos usam os nomes do produto: Rules no lugar de Tech Plans', () => {
    expect(JSON.stringify(CONTEUDO)).not.toMatch(/tech ?plans?/i);
    expect(CATALOGO.titulo).toBe('Catálogo de skills, Rules e fluxos');
    expect(CONCEITOS.itens.map((c) => c.id)).toEqual(['agente', 'skill', 'rule']);
  });

  it('os blocos de texto não estão vazios', () => {
    for (const lista of [MOTIVOS.itens, PASSOS, SEGURANCA, CONTEXTO.itens, PLATAFORMA.cartoes, POR_QUE_FABRICA.cartoes, COMO_AJUDA.cartoes]) {
      expect(lista.length).toBeGreaterThanOrEqual(2);
      for (const item of lista) expect(item.titulo && item.texto).toBeTruthy();
    }
    expect(INTEGRACOES.map((i) => i.nome)).toEqual(expect.arrayContaining(['Azure DevOps', 'GitHub', 'Harnesses']));
    for (const p of PERGUNTAS) expect(p.pergunta.endsWith('?') && p.resposta.length > 0).toBe(true);
  });
});
