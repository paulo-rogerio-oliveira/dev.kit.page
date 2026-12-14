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
  // As da VITRINE, em TEMA CLARO: capturas do projeto de design do git.kit com dados de demonstração e sem
  // caminho de usuário (a chat-task v001 trazia um; a v006 é a mais recente sem dado pessoal).
  projeto: { arquivo: 'tela-projeto-claro.png', largura: 1936, altura: 1048 }, // projeto-impactos-desenho v007: o projeto, com Propostas visuais e Impactos
  matriz: { arquivo: 'tela-matriz-claro.png', largura: 1936, altura: 1048 }, // matrix-task-grade v009: a matriz de impacto, com "Preencher com Orquestrador"
  fluxos: { arquivo: 'tela-fluxos-claro.png', largura: 1696, altura: 899 }, // fluxos-aba v009: os avaliadores e os portões
  task: { arquivo: 'tela-task-claro.png', largura: 900, altura: 1016 }, // chat-task v006
  fechamento: { arquivo: 'tela-fechamento-claro.png', largura: 1200, altura: 850 }, // fechamento-reaproveitado v001
  projetos: { arquivo: 'tela-projetos-claro.png', largura: 380, altura: 925 }, // executando-projetos v001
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
 * A VITRINE em TEMA CLARO: o tour do dev.kit em quatro capítulos, na ordem do roteiro da landing — o Orquestrador no
 * projeto (as propostas visuais, os impactos e o disparo) e a matriz de impacto que ele preenche, os Fluxos com as
 * estações, os avaliadores e os portões, o ajuste de um requisito na conversa da task e a conclusão do projeto. Gravada
 * à parte (`npm run midia -- vitrine`) num palco claro; a home ainda não a usa — o landing.test.ts separa as mídias da
 * home (MIDIAS) dela. Como as da home, não tem legenda por cima do vídeo; o quadro final é composto (o "cartão"), porque
 * nenhuma captura em tema claro mostra um projeto concluído.
 */
export const VITRINE = {
  nome: 'vitrine',
  fundo: 'claro',
  slides: [
    capitulo('Orquestrador', tela('projeto', 6, [
      { em: 0, destaque: [24, 46, 850, 78], zoom: 1.35 }, // o projeto no Orquestrador: aprovado, aguardando o disparo
      { em: 3, destaque: [18, 136, 548, 38], zoom: 2 }, // o plano, as propostas visuais e os impactos do projeto
    ])),
    capitulo('Orquestrador', tela('matriz', 6, [
      { em: 0, destaque: [1684, 158, 230, 48], zoom: 2.3 }, // a matriz de impacto: preencher com o Orquestrador
      { em: 3, destaque: [26, 316, 534, 284], zoom: 1.5 }, // componentes × aplicações, com as obrigações de cada célula
    ])),
    capitulo('Acessar os fluxos', tela('fluxos', 9, [
      { em: 0, destaque: [396, 278, 1256, 256], zoom: 1.15 }, // o fluxo inteiro: as estações, os avaliadores e os portões
      { em: 3, destaque: [458, 278, 790, 252], zoom: 1.3 }, // os avaliadores do planejamento e da implementação devolvem a nota
      { em: 6, destaque: [786, 372, 866, 196], zoom: 1.3 }, // ao cumprir o objetivo, o trabalho segue ao fechamento
    ])),
    capitulo('Ajustar um requisito', tela('task', 9, [
      { em: 0, destaque: [46, 802, 794, 146], zoom: 1.5 }, // o desenvolvedor ajusta o requisito na conversa
      { em: 3, destaque: [44, 370, 526, 340], zoom: 1.45 }, // e acompanha a resposta: o agente corrigiu e mostra a tela
      { em: 6, destaque: [252, 110, 590, 242], zoom: 1.4 }, // com a evidência: o print, o log e o csv dos testes
    ])),
    capitulo('Conclusão do projeto', tela('fechamento', 6, [
      { em: 0, destaque: [14, 36, 1040, 46], zoom: 1.2 }, // o fechamento do item no projeto
      { em: 3, destaque: [330, 192, 540, 60], zoom: 2 }, // entrega avaliada: objetivo cumprido com as notas dos avaliadores
    ])),
    capitulo('Conclusão do projeto', tela('projetos', 4, [
      { em: 0, destaque: [14, 166, 352, 378], zoom: 2 }, // a onda integrada no branch do projeto
    ])),
    // O quadro final, composto na identidade do tema claro (o roteiro prevê compor: não há captura de projeto concluído).
    capitulo('Conclusão do projeto', { tipo: 'cartao', duracao: 4, titulo: 'Projeto concluído', itens: [
      'Entrega avaliada com a nota mínima de cada avaliador',
      'Itens integrados no branch do projeto',
      'A Pull Request do projeto aguarda a sua revisão',
    ] }),
  ],
};
