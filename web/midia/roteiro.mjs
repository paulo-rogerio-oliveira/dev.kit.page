// O ROTEIRO das mídias da landing (US #283) — o mesmo de docs/landing-conteudo.md. Cada mídia é uma
// sequência de quadros ("slides"): uma TELA do dev.kit (as capturas de public/capturas, geradas pelo
// modo --screenshots do git.kit com dados de DEMONSTRAÇÃO) com os passos destacados. As coordenadas dos
// destaques são em pixels da captura.
//
// Desde a US #467 (a proposta da home) são só as QUATRO mídias dos recursos, e SEM legenda sobreposta: a
// legenda de cada uma é a do recurso em src/conteudo/landing.ts, que a página mostra abaixo da moldura de
// janela. O vídeo fica só com a tela do app, o destaque e o cursor — o que a proposta chama de "captura
// atual do app em tamanho maior, sem a legenda por cima".

/** As capturas e a área útil de cada uma (sem a margem branca que o gerador deixa). */
export const TELAS = {
  agente: { arquivo: 'tela-agente.png', largura: 884, altura: 660 },
  atividades: { arquivo: 'tela-atividades.png', largura: 1024, altura: 680 },
  cherryPick: { arquivo: 'tela-cherry-pick.png', largura: 955, altura: 680 },
  // A face do Board com o "Precisa de você" e o card de Horas (a tela-board-precisa-de-voce do gerador de capturas).
  board: { arquivo: 'tela-board.png', largura: 1024, altura: 720 },
  // A versão 5 (as capturas escuras do projeto de design do git.kit @ feature/dev/semana4, dados de demonstração):
  // a pré-execução com o seletor do agente (executar-com-agente v001) e o painel Design do Orquestrador
  // (orquestrador-design v001). O Orquestrador em si usa o GIF das Novidades, pronto.
  codex: { arquivo: 'tela-codex.png', largura: 1902, altura: 1038 },
  design: { arquivo: 'tela-design.png', largura: 1262, altura: 1058 },
  // As da VITRINE, em TEMA CLARO: capturas do projeto de design do git.kit com dados de demonstração e sem caminho de
  // usuário. A janela principal (1920×1080) cabe inteira no vídeo com zoom 1. As do projeto no layout atual são as do
  // "Projetos em qualquer nível do Boards": a tela do plano e os dois diálogos vêm das capturas de contexto do modal
  // (o véu do diálogo tirado da primeira, e cada recorte de diálogo composto sobre o seu contexto).
  principal: { arquivo: 'tela-principal-claro.png', largura: 1920, altura: 1080 }, // visual-board-principal v001: o board expandido, com o chat do Orquestrador e o painel "Com você"
  novoProjeto: { arquivo: 'tela-novo-projeto-claro.png', largura: 1936, altura: 1048 }, // projetos-criacao v018: o formulário Novo projeto, de cima
  pedirPlano: { arquivo: 'tela-pedir-plano-claro.png', largura: 1936, altura: 1048 }, // boards-estados-novo-light v011: o fim do formulário, com "Pedir o plano ao Orquestrador"
  propostas: { arquivo: 'tela-propostas-claro.png', largura: 1280, altura: 1100 }, // chat-orquestrador v004: o painel Design com as propostas gravadas pelo Orquestrador
  plano: { arquivo: 'tela-plano-claro.png', largura: 1936, altura: 1048 }, // plano-aprovar-contexto-light v006 sem o véu: o plano aguardando aprovação
  aprovar: { arquivo: 'tela-aprovar-claro.png', largura: 1936, altura: 1048 }, // o contexto v006 com o diálogo aprovar-light v009
  disparo: { arquivo: 'tela-disparo-claro.png', largura: 1936, altura: 1048 }, // boards-estados-plano-light v011: aprovado, aguardando o disparo
  disparar: { arquivo: 'tela-disparar-claro.png', largura: 1936, altura: 1048 }, // disparar-contexto-light v006 com o diálogo disparar-light v007
  execucao: { arquivo: 'tela-execucao-claro.png', largura: 1936, altura: 1048 }, // boards-estados-plano-execucao-light v008: em execução, com as ondas rodando
  fluxos: { arquivo: 'tela-fluxos-claro.png', largura: 1696, altura: 899 }, // fluxos-aba v009: o fluxo em andamento, com as execuções
  chamada: { arquivo: 'tela-chamada-claro.png', largura: 1280, altura: 720 }, // a seção de chamada (#comecar) da landing compilada
};

const tela = (nome, duracao, passos) => ({ tipo: 'tela', tela: TELAS[nome], duracao, passos });

/**
 * As mídias: nome do arquivo (public/midia/NOME.mp4|webm|jpg) e os slides. O poster é o quadro do
 * instante zero — por isso todo slide inicial já começa com o primeiro destaque visível. Cada passo
 * diz, em comentário, o que a câmera mostra.
 */
export const MIDIAS = [
  {
    nome: 'agente',
    slides: [tela('agente', 12, [
      { em: 0, destaque: [508, 138, 250, 42], zoom: 1.5 }, // o pedido de comando: permitir sempre ou executar uma vez
      { em: 4, destaque: [45, 410, 512, 44], zoom: 1.5 }, // a suíte verde
      { em: 8, destaque: [24, 252, 730, 62], zoom: 1.4 }, // o commit com Ab#1234 para aprovar
    ])],
  },
  {
    nome: 'codex',
    slides: [tela('codex', 12, [
      { em: 0, destaque: [105, 785, 650, 55], zoom: 1.7 }, // o modelo da task: o agente que roda (Claude Code ou Codex)
      { em: 4, destaque: [1466, 188, 388, 24], zoom: 2 }, // o modelo no resumo da pré-execução
      { em: 8, destaque: [1467, 321, 386, 40], zoom: 2 }, // executar com o agente escolhido
    ])],
  },
  {
    nome: 'design',
    slides: [tela('design', 12, [
      { em: 0, destaque: [12, 236, 294, 145], zoom: 1.3 }, // as telas do projeto: captura real e proposta
      { em: 4, destaque: [336, 296, 296, 110], zoom: 1.6 }, // a galeria: a captura e a proposta lado a lado
      { em: 8, destaque: [235, 598, 760, 56], zoom: 1.35 }, // o agente gravou as propostas pedidas no chat
    ])],
  },
  {
    nome: 'fluxos',
    slides: [tela('atividades', 12, [
      { em: 0, destaque: [78, 63, 682, 30], zoom: 1 }, // as tasks do fluxo, cada uma no seu estado
      { em: 4, destaque: [72, 114, 936, 72], zoom: 1.35 }, // o turno em andamento
      { em: 8, destaque: [72, 198, 936, 178], zoom: 1.35 }, // aguardando você: aprovar e seguir para o push
    ])],
  },
  {
    nome: 'replicacao',
    slides: [tela('cherryPick', 12, [
      { em: 0, destaque: [12, 136, 935, 94], zoom: 1.25 }, // os branches de origem e destino
      { em: 4, destaque: [20, 375, 925, 70], zoom: 1.45 }, // os commits marcados
      { em: 8, destaque: [757, 638, 198, 34], zoom: 1.6 }, // replicar numa cópia temporária
    ])],
  },
  {
    nome: 'board',
    slides: [tela('board', 12, [
      { em: 0, destaque: [606, 493, 400, 141], zoom: 1.5 }, // as horas de hoje, lançadas
      { em: 4, destaque: [719, 509, 238, 30], zoom: 1.8 }, // hoje, ontem, semanal e mensal
      { em: 8, destaque: [70, 70, 520, 258], zoom: 1.25 }, // os work items trabalhados
    ])],
  },
];

/** Um quadro da vitrine: o slide e o capítulo do roteiro a que ele pertence. */
const capitulo = (nome, slide) => ({ ...slide, capitulo: nome });

/**
 * A VITRINE em TEMA CLARO: o caminho de um projeto no dev.kit, da tela principal inteira até a chamada da landing —
 * iniciar um projeto pela interface e pedir o plano ao Orquestrador, as propostas visuais que ele grava no Design, a
 * iteração no chat, o plano aprovado e disparado, os fluxos básicos rodando os itens, o projeto finalizado no painel
 * lateral e, por fim, a chamada. Gravada à parte (`npm run midia -- vitrine`) num palco claro; a home ainda não a usa —
 * o landing.test.ts separa as mídias da home (MIDIAS) dela. Como as da home, não tem legenda por cima do vídeo. Cada
 * tela entra inteira (zoom 1) antes de aproximar o que importa; com quase um minuto, usa um -crf maior que o das mídias
 * da home para caber no orçamento.
 */
export const VITRINE = {
  nome: 'vitrine',
  fundo: 'claro',
  crf: { mp4: 33, webm: 50 },
  slides: [
    capitulo('Tela principal', tela('principal', 3.5, [
      { em: 0, destaque: [410, 100, 1140, 46], zoom: 1 }, // a janela inteira: o Orquestrador no centro, os projetos no painel lateral
    ])),
    capitulo('Iniciar um projeto', tela('novoProjeto', 4.5, [
      { em: 0, destaque: [30, 130, 1820, 70], zoom: 1 }, // o formulário Novo projeto, com o repositório e o branch próprio
      { em: 2.5, destaque: [338, 206, 765, 64], zoom: 1.6 }, // o nome do projeto
    ])),
    capitulo('Iniciar um projeto', tela('pedirPlano', 4.5, [
      { em: 0, destaque: [30, 975, 1864, 50], zoom: 1 }, // a autonomia: o Orquestrador dispara as ondas
      { em: 2.5, destaque: [1694, 986, 194, 31], zoom: 2 }, // pedir o plano ao Orquestrador
    ])),
    capitulo('Propostas visuais', tela('propostas', 4.5, [
      { em: 0, destaque: [20, 66, 1240, 190], zoom: 1.2 }, // a galeria do Design, com as telas enviadas ao Orquestrador
      { em: 2.5, destaque: [440, 398, 372, 252], zoom: 1.8 }, // as propostas gravadas: versões novas, com o painel Design
    ])),
    capitulo('Orquestrador iterando', tela('principal', 4.5, [
      { em: 0, destaque: [556, 170, 740, 210], zoom: 1.9 }, // o pedido no chat e a resposta do Orquestrador
      { em: 2.5, destaque: [556, 728, 840, 280], zoom: 1.9 }, // o agente trabalhando, com o contexto da mensagem
    ])),
    capitulo('Aprovar o projeto', tela('plano', 4.5, [
      { em: 0, destaque: [30, 62, 1864, 62], zoom: 1 }, // o plano do Orquestrador: aguardando a sua aprovação
      { em: 2.5, destaque: [1440, 62, 142, 48], zoom: 2 }, // aprovar o plano
    ])),
    capitulo('Aprovar o projeto', tela('aprovar', 3, [
      { em: 0, destaque: [696, 383, 544, 281], zoom: 2 }, // a confirmação: o plano cria os itens no Azure Boards; nada é disparado ainda
    ])),
    capitulo('Disparar o projeto', tela('disparo', 4.5, [
      { em: 0, destaque: [30, 62, 1864, 62], zoom: 1 }, // aprovado, aguardando o disparo
      { em: 2.5, destaque: [1574, 62, 137, 48], zoom: 2 }, // disparar o projeto
    ])),
    capitulo('Disparar o projeto', tela('disparar', 3, [
      { em: 0, destaque: [696, 369, 544, 310], zoom: 2 }, // a onda 1 começa agora; as seguintes o Orquestrador abre sozinho
    ])),
    capitulo('Fluxos básicos rodando', tela('execucao', 4.5, [
      { em: 0, destaque: [48, 296, 668, 30], zoom: 1 }, // em execução: 2 itens rodando, 3 planejados
      { em: 2.5, destaque: [48, 368, 598, 560], zoom: 1.4 }, // a onda 1, com os itens rodando
    ])),
    capitulo('Fluxos básicos rodando', tela('fluxos', 3, [
      { em: 0, destaque: [26, 240, 322, 100], zoom: 1 }, // o fluxo em execução: 3 rodando agora
    ])),
    capitulo('Projeto finalizado', tela('principal', 4.5, [
      { em: 0, destaque: [1570, 104, 322, 680], zoom: 1.5 }, // o painel lateral: um projeto rodando, outro terminado
      { em: 2.5, destaque: [1574, 540, 318, 132], zoom: 2.2 }, // deploy-azure v2: 9 de 9 itens, com a PR aberta e verde
    ])),
    capitulo('Chamada', tela('chamada', 4.5, [
      { em: 0, destaque: [40, 375, 1200, 172], zoom: 1 }, // a chamada da landing: veja o dev.kit numa task do seu time
      { em: 2.5, destaque: [815, 430, 383, 62], zoom: 1.9 }, // quero uma demonstração
    ])),
  ],
};
