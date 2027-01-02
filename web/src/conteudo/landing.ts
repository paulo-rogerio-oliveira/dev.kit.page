// O conteúdo da landing, separado da apresentação: trocar um texto ou a mídia é mexer aqui, e não nos componentes. A
// mensagem, as promessas e onde cada uma mora estão em docs/landing-conteudo.md; o vídeo do hero, em public/midia (gerado
// por `npm run midia` a partir de web/midia/roteiro.mjs).

/**
 * Uma mídia animada: o vídeo em dois formatos (WebM primeiro, MP4 como alternativa), o poster (o primeiro quadro,
 * mostrado antes do vídeo carregar e com prefers-reduced-motion) e a captura estática que entra quando não há vídeo ou
 * ele falha.
 */
export interface Midia {
  video?: { webm: string; mp4: string };
  poster: string;
  captura?: string;
  alt: string;
  largura: number;
  altura: number;
}

/** Um recurso do dev.kit, em cartão (proposta home-recursos v003): o número, o título, o texto e os marcadores. */
export interface Recurso {
  id: string;
  numero: string;
  titulo: string;
  texto: string;
  marcadores: string[];
}

export interface Beneficio {
  titulo: string;
  texto: string;
}

/** Uma etapa nomeada do "como funciona" — do pedido à Pull Request. */
export interface Passo {
  titulo: string;
  texto: string;
}

/** Um produto da tabela comparativa (US #381). O dev.kit é sempre a primeira coluna. */
export type ProdutoComparado = 'devkit' | 'copilot' | 'devin' | 'cursor';

/** O que a página pública do produto mostra sobre o recurso: sim, não ou em parte (com integração ou configuração extra). */
export type Disponibilidade = 'sim' | 'nao' | 'parcial';

/** Uma linha da tabela comparativa: o recurso e o valor de CADA produto (o teste confere que nenhum falta). */
export interface LinhaComparativa {
  recurso: string;
  valores: Record<ProdutoComparado, Disponibilidade>;
}

export interface Integracao {
  nome: string;
  texto: string;
}

export interface PerguntaFrequente {
  pergunta: string;
  resposta: string;
}

/**
 * Um conceito de "trabalhar com agentes" (agente, skill, rule): o que é, como o dev.kit o usa e um EXEMPLO curto,
 * no formato do arquivo em que ele mora — o exemplo é o que torna o conceito concreto.
 */
export interface Conceito {
  id: string;
  titulo: string;
  texto: string;
  marcadores: string[];
  exemplo: { arquivo: string; codigo: string };
}

/** Uma seção da landing: a âncora (id) e o rótulo do menu do topo e do rodapé. */
export interface SecaoDaLanding {
  id: string;
  rotulo: string;
}

/**
 * Um link da landing: `destino` com '#' é uma âncora da própria página; com '/', uma rota do site. O teste de links
 * confere que a âncora existe e que a rota é do site (as que pedem login dizem isso no rótulo).
 */
export interface LinkDaLanding {
  rotulo: string;
  destino: string;
}

/** Um cartão com o link para o detalhe (a seção "Recursos do dev.kit.page" da proposta ajustes-2-landing v1). */
export interface CartaoComLink extends Beneficio {
  link: LinkDaLanding;
}

/** Uma das quatro peças do dev.kit — o app desktop, o serviço, o devcli e o Remote control —, com onde ela roda. */
export interface PecaDoDevKit {
  id: 'desktop' | 'servico' | 'devcli' | 'board-web';
  nome: string;
  onde: string;
  texto: string;
}

/**
 * O que um recurso do Remote control exige, além do que ele faz: o login no site, a fila do controle remoto (criada quando o
 * administrador do dev.kit libera a provisão para a conta) ou o suporte do navegador às notificações.
 */
export type RequisitoDoBoard = 'login' | 'fila' | 'navegador';

/** Um recurso remoto do Remote control, com a rota do site em que ele mora e o requisito, dito na etiqueta do cartão. */
export interface RecursoRemoto {
  titulo: string;
  texto: string;
  requisito: RequisitoDoBoard;
  rota: '/remote-control' | '/projetos' | '/design';
}

/**
 * Uma linha de "Um modo para cada duração de trabalho": a duração (a cor da pílula), o modo (o nome do fluxo básico de
 * hoje), o tipo do fluxo que ele abre (o rótulo de `devcli fluxos --tipos`) e quando usar.
 */
export interface ModoDeUso {
  duracao: 'Curta' | 'Normal' | 'Média' | 'Longa';
  modo: string;
  tipo: string;
  quando: string;
}

/** Um tipo de fluxo da legenda abaixo da régua: o rótulo e como o fluxo desse tipo termina. */
export interface TipoDeFluxo {
  nome: string;
  texto: string;
}

/**
 * As seções, NA ORDEM da página — a landing e o teste usam esta lista. Desde o landing-2 (item 1, as propostas home
 * v010, home-motivos-e-modos v002, home-mobile v008 e home-recursos v003) a página abre pelo argumento novo: o hero com
 * o vídeo de uso → por que uma fábrica → o que você recebe → por que o dev.kit (os 7 motivos) → os modos de uso → como
 * ajuda; depois, as seções preservadas (plataforma, Remote control, como funciona, recursos em cartões, conceitos, fábrica
 * agêntica, catálogo, comparativo, integrações, segurança, empresas, planos, o Fale com a gente e as perguntas) e, por
 * último, a chamada final.
 */
export const SECOES: SecaoDaLanding[] = [
  { id: 'inicio', rotulo: 'Início' },
  { id: 'por-que-fabrica', rotulo: 'Por que uma fábrica' },
  { id: 'o-que-recebe', rotulo: 'O que você recebe' },
  { id: 'beneficios', rotulo: 'Por que o dev.kit' },
  { id: 'modos', rotulo: 'Modos de uso' },
  { id: 'como-ajuda', rotulo: 'Como ajuda' },
  { id: 'plataforma', rotulo: 'Plataforma' },
  { id: 'board-web', rotulo: 'Remote control' },
  { id: 'como-funciona', rotulo: 'Como funciona' },
  { id: 'recursos', rotulo: 'Recursos' },
  { id: 'conceitos', rotulo: 'Conceitos' },
  { id: 'fabrica', rotulo: 'Fábrica agêntica' },
  { id: 'catalogo', rotulo: 'Catálogo' },
  { id: 'comparativo', rotulo: 'Comparativo' },
  { id: 'integracoes', rotulo: 'Integrações' },
  { id: 'seguranca', rotulo: 'Segurança' },
  { id: 'empresas', rotulo: 'Empresas' },
  { id: 'planos', rotulo: 'Planos' },
  { id: 'contato', rotulo: 'Fale com a gente' },
  { id: 'faq', rotulo: 'Perguntas' },
  { id: 'comecar', rotulo: 'Começar' },
];

/** O menu do topo (proposta home v010): Por que o dev.kit, Modos de uso, Recursos e Planos — o Entrar e o Testar grátis ao lado. */
export const MENU = ['beneficios', 'modos', 'recursos', 'planos'] as const;

/**
 * Os links do rodapé: TODAS as seções que não estão no menu do topo, na ordem da página — nenhuma fica sem caminho (o
 * teste confere). Só o início (a marca leva a ele) e a chamada final (logo acima do rodapé) ficam fora.
 */
export const RODAPE = [
  'por-que-fabrica', 'o-que-recebe', 'como-ajuda', 'plataforma', 'board-web', 'como-funciona', 'conceitos', 'fabrica', 'catalogo',
  'comparativo', 'integracoes', 'seguranca', 'empresas', 'contato', 'faq',
] as const;

/** O rótulo de uma seção (o do menu e o do rodapé). */
export const rotuloDaSecao = (id: string) => SECOES.find((s) => s.id === id)?.rotulo ?? id;

/**
 * O texto das chamadas: o teste grátis é a chamada principal (o download do dev.kit, no topo, no hero e na chamada
 * final). A demonstração saiu dessas três: o pedido fica só no Fale com a gente, para empresas.
 */
export const CHAMADAS = {
  topo: 'Testar grátis',
  testar: 'Testar grátis por 14 dias',
  porQue: { rotulo: 'Por que o dev.kit', destino: '#beneficios' },
  planos: { rotulo: 'Ver os planos', destino: '#planos' },
  faleConosco: { rotulo: 'Fale com a gente', destino: '#contato' },
} satisfies Record<string, string | LinkDaLanding>;

/** O hero (proposta home v010): o rótulo, o título com o destaque na cor da marca, o subtítulo e a nota abaixo dos botões. */
export const HERO = {
  rotulo: 'Fábrica de software agêntica · .NET e React/Angular',
  titulo: 'Autonomia de agente, controle de desenvolvedor.',
  /** O trecho do título em destaque (a cor da marca). */
  destaque: 'controle de desenvolvedor.',
  texto:
    'O dev.kit é a fábrica de software agêntica para .NET e React/Angular. Ele planeja, implementa, avalia e integra com Claude e Codex, e devolve o controle a você quando precisar.',
  nota: 'App para Windows. Comece com uma pergunta ao Orquestrador.',
};

/**
 * O VÍDEO do hero, no primeiro enquadramento (no lugar da amostra): o uso do dev.kit da criação do projeto à entrega,
 * em tema claro, com dados de demonstração e sem som — a vitrine gravada por web/midia/roteiro.mjs. A legenda e os
 * capítulos ficam na página, abaixo da moldura clara, e nunca por cima do vídeo. Os capítulos são os do roteiro (o
 * vitrine.test.ts confere que são os mesmos, na mesma ordem).
 */
export const VIDEO_DO_HERO = {
  janela: 'dev.kit · um projeto do começo ao fim',
  legenda: 'Do projeto criado ao projeto entregue · cerca de 55 s, sem som',
  capitulos: ['Criar o projeto', 'Plano em ondas', 'Propostas visuais', 'Aprovar e disparar', 'Avaliadores', 'Projeto entregue'],
  pausar: 'Pausar',
  reproduzir: 'Reproduzir',
  midia: {
    video: { webm: '/midia/vitrine.webm', mp4: '/midia/vitrine.mp4' },
    poster: '/midia/vitrine.jpg',
    alt:
      'Demonstração do dev.kit em tema claro: criar o projeto e pedir o plano ao Orquestrador, o plano em ondas, as propostas visuais, aprovar e disparar, os fluxos com os avaliadores e o projeto entregue, terminando na chamada para começar.',
    largura: 1280,
    altura: 720,
  } satisfies Midia,
};

/** Por que uma fábrica (proposta home v010): o pitch e os cartões O que é e Para quem — os textos da definição do projeto. */
export const POR_QUE_FABRICA = {
  rotulo: 'Por que uma fábrica',
  titulo: 'Agentes de IA já escrevem código. O difícil é confiar no resultado sem vigiar cada passo.',
  texto:
    'O dev.kit organiza esse trabalho como uma fábrica. Cada entrega passa por avaliadores com nota mínima, e a regressão roda antes de a entrega entrar no branch. O projeto avança em ondas paralelas, sem supervisão, inclusive numa máquina virtual. Quando os tokens acabam, ele retoma de onde parou. Quando você quer o controle, é só pegar: pelo chat, pela interface ou assumindo a tarefa.',
  cartoes: [
    {
      titulo: 'O que é',
      texto:
        'O dev.kit é um orquestrador de agentes de IA para desenvolvimento de software, inspirado no conceito de fábrica de software agêntica. Você descreve o trabalho, e ele planeja, implementa, avalia e integra. Você decide quanto controle quer manter.',
    },
    {
      titulo: 'Para quem',
      texto:
        'Para desenvolvedores de .NET Framework, .NET e React/Angular que querem a autonomia dos agentes sem abrir mão do controle quando ele importa. O nível de autonomia depende de como a tarefa começa.',
    },
  ] satisfies Beneficio[],
};

/** O que você recebe (proposta home v010): os oito itens da definição do projeto, com o dono de cada um em docs/landing-conteudo.md. */
export const O_QUE_RECEBE = {
  rotulo: 'Entrega',
  titulo: 'O que você recebe',
  itens: [
    'Um projeto planejado e entregue do zero aos 100%.',
    'Artefatos para conferir o trabalho durante o desenvolvimento, sem esperar o fim.',
    'Execução sem supervisão até o projeto terminar, inclusive numa máquina virtual.',
    'Retomada automática de onde parou quando os tokens acabam.',
    'Controle remoto.',
    'Qualquer recurso pode ser controlado pelo chat ou pelo agente. Para quando clicar é mais rápido, há telas, que não gastam tokens.',
    'Um catálogo para a sua pilha, com skills, regras e agentes.',
    'Fluxos de trabalho criados por você.',
  ],
};

/** Por que o dev.kit (proposta home-motivos-e-modos v002): os sete motivos da definição, numerados 01–07. */
export const MOTIVOS = {
  rotulo: 'Diferenciais',
  titulo: 'Por que o dev.kit',
  itens: [
    { titulo: 'Autonomia na medida certa.', texto: 'De 0% a 100%, conforme o trabalho começa: uma pergunta, uma tarefa, um fluxo ou um projeto.' },
    {
      titulo: 'Qualidade com portões.',
      texto:
        'Nada entra no branch só porque o agente disse que terminou. Nos fluxos e projetos, avaliadores dão nota e cobram evidências, e a regressão roda antes da integração.',
    },
    { titulo: 'Você também é um harness.', texto: 'A tarefa passa entre Claude, Codex e você e continua de onde parou, mesmo com 0 tokens.' },
    { titulo: 'Não para quando os tokens acabam.', texto: 'A execução retoma sozinha.' },
    {
      titulo: 'Você vê antes de estar pronto.',
      texto: 'Há propostas visuais antes de implementar telas, e pacotes e previews para conferir durante o desenvolvimento.',
    },
    {
      titulo: 'Feito para a sua pilha.',
      texto: 'Skills, regras e agentes para .NET Framework, .NET e React/Angular, e fluxos próprios quando o catálogo não bastar.',
    },
    { titulo: 'Do seu jeito.', texto: 'Chat, app desktop, Remote control no navegador e linha de comando (devcli). O Azure Boards é opcional.' },
  ] satisfies Beneficio[],
};

/**
 * Um modo para cada duração de trabalho (proposta home-motivos-e-modos v5, projeto ajuste-fluxos item 1): a tabela com o
 * tipo de fluxo que cada modo abre — os nomes e os tipos dos fluxos básicos de hoje (`devcli fluxos --json` e
 * `--tipos --json`, conferidos em 01/01/2027) —, a régua de autonomia e a legenda dos cinco tipos abaixo dela.
 */
export const MODOS = {
  rotulo: 'Modos de uso',
  titulo: 'Um modo para cada duração de trabalho',
  subtitulo:
    'O nível de autonomia depende de como a tarefa começa: de uma pergunta ao Orquestrador a um projeto inteiro. Cada modo abre um fluxo do catálogo, e o tipo do fluxo diz como ele termina.',
  colunas: ['Duração', 'Modo', 'Tipo de fluxo', 'Quando usar'],
  linhas: [
    { duracao: 'Curta', modo: 'Orquestrador', tipo: 'Chat, sem fluxo', quando: 'Tirar dúvidas, pesquisar e planejar pelo chat.' },
    {
      duracao: 'Normal', modo: 'Tarefa conduzida', tipo: 'Entrega independente',
      quando: 'Você sabe o que precisa mudar e quer conduzir: cada comando passa por você, e commit ou push só quando você pedir.',
    },
    {
      duracao: 'Normal', modo: 'Tarefa simples', tipo: 'Simples',
      quando: 'Você sabe o que precisa mudar e só quer o resultado: o agente executa com autonomia, sem nota nem fechamento.',
    },
    { duracao: 'Média', modo: 'Tela com aprovação', tipo: 'Especializado (design)', quando: 'É uma tela, e você quer aprovar a proposta visual antes do código.' },
    {
      duracao: 'Média', modo: 'Tarefa avaliada', tipo: 'Entrega independente',
      quando: 'Uma implementação que precisa de nota: o avaliador confere a entrega, e a Pull Request abre no objetivo cumprido.',
    },
    {
      duracao: 'Média', modo: 'Tela avaliada', tipo: 'Entrega independente',
      quando: 'Uma tela do começo ao fim, sem parar: a proposta, o código e o visual passam por avaliadores.',
    },
    {
      duracao: 'Longa', modo: 'Projetos', tipo: 'Item de projeto e Finalização de projeto',
      quando: 'Trabalho grande e ainda sem forma definida: itens em ondas, cada um com o seu fluxo, e um fechamento único, com uma Pull Request por repositório.',
    },
  ] satisfies ModoDeUso[],
  regua: { de: '0% de autonomia', ate: '100% de autonomia' },
  /** A legenda abaixo da régua: os cinco tipos dos fluxos básicos, na lista com o rótulo acessível `rotulo`. */
  tipos: {
    rotulo: 'Os tipos de fluxo',
    itens: [
      { nome: 'Simples', texto: 'executa e termina, sem nota.' },
      { nome: 'Entrega independente', texto: 'uma entrega fora de projeto, no branch da task.' },
      { nome: 'Especializado', texto: 'tem um portão seu no caminho: a aprovação da proposta.' },
      { nome: 'Item de projeto', texto: 'integra no branch do projeto.' },
      { nome: 'Finalização de projeto', texto: 'fecha o projeto uma única vez.' },
    ] satisfies TipoDeFluxo[],
  },
};

/** Como ajuda (proposta home-motivos-e-modos v002): o texto e os cartões Harnesses suportados e dev.kit e backlog. */
export const COMO_AJUDA = {
  rotulo: 'Harnesses e backlog',
  titulo: 'Como ajuda',
  texto:
    'O dev.kit já vem com um catálogo de fluxos e skills adaptados à pilha .NET e React/Angular. Eles executam projetos com controle humano e autonomia agêntica na medida que você escolher, de 0% a 100%.',
  cartoes: [
    {
      titulo: 'Harnesses suportados',
      etiquetas: ['Codex', 'Claude', 'Você'],
      texto:
        'Codex, Claude e o próprio desenvolvedor. Para o dev.kit, você também é um harness, ou seja, alguém que executa a tarefa. Uma tarefa iniciada por um agente pode ser concluída por você, mesmo com 0 tokens disponíveis.',
    },
    {
      titulo: 'dev.kit e backlog',
      etiquetas: ['Azure Boards opcional'],
      texto:
        'Você não precisa de um gerenciador de backlog para usar o dev.kit. Se o seu time usa Azure Boards, a integração é forte: work items, sprints, lançamento de horas e o projeto espelhado no board.',
    },
  ],
};

/**
 * "Recursos do devkit.chat" (proposta ajustes-2-landing v1; o site se chama devkit.chat desde o ajuste-fluxos, e
 * dev.kit.page é só o nome do repositório): os três cartões com o link para o detalhe e, embaixo, as
 * quatro peças do dev.kit — o app desktop, o serviço do Windows, o devcli e o Remote control. Cada promessa tem dono no
 * produto: as rotas e as permissões estão em docs/landing-conteudo.md ("Promessas e onde elas moram").
 */
export const PLATAFORMA = {
  rotulo: 'Recursos do devkit.chat',
  titulo: 'O projeto continua com você, onde estiver.',
  cartoes: [
    {
      titulo: 'Projetos e Remote control',
      texto: 'Acompanhe o plano, os itens e as pendências. Ações remotas respeitam seus acessos.',
      link: { rotulo: 'Conhecer os recursos', destino: '#board-web' },
    },
    {
      titulo: 'Design e avaliação',
      texto: 'Propostas versionadas no planejamento; a entrega é comparada com a referência escolhida.',
      link: { rotulo: 'Como funciona o Design', destino: '#recurso-design' },
    },
    {
      titulo: 'Catálogo e contexto',
      texto: 'Skills, Rules e fluxos compartilhados para manter o conhecimento da equipe perto do código.',
      link: { rotulo: 'Explorar o catálogo', destino: '/catalogo' },
    },
  ] satisfies CartaoComLink[],
  pecas: {
    titulo: 'Desktop, serviço, devcli e Remote control',
    texto: 'Quatro peças com a mesma conta: o trabalho roda na sua máquina, e você acompanha de onde estiver.',
    itens: [
      {
        id: 'desktop',
        nome: 'App desktop',
        onde: 'No Windows',
        texto: 'Onde as tasks rodam: o agente sobre a task, o Board com o Orquestrador, os projetos em ondas, os fluxos com avaliadores, o Design, o cherry-pick e as horas.',
      },
      {
        id: 'servico',
        nome: 'Serviço do Windows',
        onde: 'Em segundo plano',
        texto: 'Roda os agendamentos no horário e mantém a máquina ligada ao Remote control, também com o app fechado. Com a fila do controle remoto liberada, é por ele que o Remote control liga e reinicia o dev.kit.',
      },
      {
        id: 'devcli',
        nome: 'devcli',
        onde: 'No terminal',
        texto: 'A linha de comando do dev.kit: o agente e você operam projetos, horas, catálogo e o próprio dev.kit com as mesmas credenciais e permissões da tela. O que grava simula antes.',
      },
      {
        id: 'board-web',
        nome: 'Remote control',
        onde: 'No navegador e no celular',
        texto: 'O devkit.chat com login: o que as suas máquinas publicam, as decisões com as evidências, os projetos, o Design e, com a fila liberada, a conversa remota.',
      },
    ] satisfies PecaDoDevKit[],
  },
};

/**
 * O Remote control — o Board do site renomeado no projeto sync — (dev.kit.page com login): os recursos remotos que existem hoje, cada um com a rota do site e o que ele
 * exige — dito na etiqueta, sem prometer o que depende de liberação ou do navegador. Aprovar o plano e disparar um
 * projeto viram pedido à máquina, pela fila do controle remoto, e o dev.kit repete os portões antes de executar.
 */
export const BOARD_WEB = {
  rotulo: 'Remote control',
  titulo: 'Projetos, decisões e conversa no navegador',
  subtitulo: 'Com login, o devkit.chat mostra o que as suas máquinas publicam e leva de volta só o que você decide.',
  recursos: [
    {
      titulo: 'O retrato de cada máquina',
      texto: 'Os projetos com o andamento por onda, as execuções do dia e o que precisa de você, enviados pela máquina mesmo com o app fechado.',
      requisito: 'login',
      rota: '/remote-control',
    },
    {
      titulo: 'Decisões com as evidências',
      texto: 'Responda à pergunta de uma task e aprove a entrega revisando o snapshot: notas por avaliador, testes, regressão e capturas. Sem o snapshot, a aprovação fica no dev.kit.',
      requisito: 'login',
      rota: '/remote-control',
    },
    {
      titulo: 'Projetos em ondas',
      texto: 'O plano por onda, os impactos por item, as propostas visuais, as entregas e o histórico. O Sincronizar do dev.kit de outra máquina recupera o projeto.',
      requisito: 'login',
      rota: '/projetos',
    },
    {
      titulo: 'Design compartilhado',
      texto: 'Capturas e propostas por repositório, comparadas lado a lado, uma a uma ou sobrepostas, com o link estável de cada versão para citar na PR.',
      requisito: 'login',
      rota: '/design',
    },
    {
      titulo: 'Conversa remota',
      texto: 'Fale com o Orquestrador e com o agente de uma task, peça um projeto ou um design novo e gere o artefato de um projeto: o pacote .NET ou o preview da página, nunca produção.',
      requisito: 'fila',
      rota: '/remote-control',
    },
    {
      titulo: 'Ligar e reiniciar o dev.kit',
      texto: 'Pelo serviço do Windows, com o aviso antes de reiniciar quando há um turno em andamento.',
      requisito: 'fila',
      rota: '/remote-control',
    },
    {
      titulo: 'Avisos no dispositivo',
      texto: 'Uma notificação quando há pergunta ou aprovação pendente, sem o conteúdo da decisão; o toque abre o Remote control com login.',
      requisito: 'navegador',
      rota: '/remote-control',
    },
  ] satisfies RecursoRemoto[],
  /** O texto da etiqueta de cada requisito. */
  requisitos: {
    login: 'Com login, no Pro',
    fila: 'Com a fila liberada',
    navegador: 'Depende do navegador',
  } satisfies Record<RequisitoDoBoard, string>,
  condicoes: {
    titulo: 'O que é preciso',
    itens: [
      'O plano Pro: o Remote control, os Projetos e o Design no site são do Pro; no Básico, o dev.kit trabalha só na sua máquina.',
      'Entrar no devkit.chat com a mesma conta do dev.kit, logado na máquina que você quer acompanhar.',
      'A conversa e os comandos remotos passam pela fila do controle remoto, criada quando o administrador do dev.kit libera a provisão para a sua conta.',
      'Os avisos dependem do navegador e do sistema (no iPhone, o site adicionado à Tela de Início); sem eles, o Remote control continua mostrando o estado atual.',
      'Aprovar o plano e disparar um projeto viram pedido à máquina, pela fila do controle remoto: o dev.kit repete os portões antes de executar.',
    ],
  },
  /** As chamadas da seção: o Remote control pede login (o Entrar diz isso), e a conta vem de um dos planos. */
  ctas: {
    entrar: { rotulo: 'Entrar no Remote control', destino: '/remote-control' },
    planos: { rotulo: 'Ver os planos', destino: '#planos' },
  } satisfies Record<string, LinkDaLanding>,
};

/** O cabeçalho de "Como funciona", de "Recursos", do contato e da chamada final. */
export const CABECALHOS = {
  comoFunciona: {
    rotulo: 'Como funciona',
    titulo: 'Do pedido à Pull Request, em sete etapas',
    subtitulo: 'O agente faz o trabalho repetitivo, o Orquestrador acompanha e destrava. A decisão final é sua.',
  },
  recursos: {
    rotulo: 'Recursos',
    titulo: 'Cada recurso em detalhe',
    subtitulo: 'O vídeo do topo mostra um projeto inteiro; aqui está o que cada parte do dev.kit faz.',
  },
  contato: {
    rotulo: 'Para empresas',
    titulo: 'Fale com a gente',
    subtitulo: 'Conte quem é o seu time e o que vocês querem ver do dev.kit. Falamos com você pelo e-mail informado.',
  },
  ctaFinal: {
    titulo: 'Comece com uma pergunta ao Orquestrador. Termine com o projeto entregue.',
    /** O trecho do título em destaque (a cor da marca). */
    destaque: 'Termine com o projeto entregue.',
  },
  rodape: 'desenvolvido por Paulo Rogério',
};

/**
 * A parte CONCEITUAL de trabalhar com agentes: o agente, a skill e a rule, cada um com um exemplo no formato em
 * que ele vive no dev.kit, e um exemplo de ponta a ponta de como os três se juntam numa task.
 */
export const CONCEITOS = {
  rotulo: 'Conceitos',
  titulo: 'Trabalhar com agentes: agente, skill e rule',
  subtitulo: 'Três peças simples. O agente faz; a skill ensina como; a rule diz o que nunca muda.',
  itens: [
    {
      id: 'agente',
      titulo: 'Agente',
      texto:
        'Um modelo de IA com ferramentas — ler e editar arquivos, rodar comandos, consultar o projeto — que trabalha em turnos sobre um pedido. Ele não adivinha o contexto: recebe o pedido, o planejamento técnico e as Rules do time.',
      marcadores: [
        'Recebe um pedido claro: a tarefa e o planejamento técnico',
        'Age e verifica: implementa, compila e testa antes de dizer que terminou',
        'Chama você só quando precisa: decisão, permissão ou aprovação',
      ],
      exemplo: {
        arquivo: 'pedido.md',
        codigo: [
          'Exportar o ROI em CSV',
          '',
          'Planejamento técnico:',
          '- rota GET /api/roi/exportar?formato=csv',
          '- reaproveitar ExportacaoCsv',
          '- teste de API cobrindo o filtro por máquina',
        ].join('\n'),
      },
    },
    {
      id: 'skill',
      titulo: 'Skill',
      texto:
        'Um procedimento reutilizável, escrito uma vez e usado por qualquer agente: o nome, quando usar e os passos. É como o time ensina "do nosso jeito" — compilar, testar, abrir o bug, lançar as horas.',
      marcadores: [
        'Um arquivo SKILL.md por procedimento, com a descrição que diz quando usar',
        'O agente escolhe a skill pelo assunto, ou o fluxo a manda rodar num roteiro',
        'Versionada no catálogo: a correção chega a todas as máquinas',
      ],
      exemplo: {
        arquivo: 'skills/compilar-angular/SKILL.md',
        codigo: [
          '---',
          'name: compilar-angular',
          'description: Compilar o projeto Angular após alterar arquivos .ts/.html/.scss',
          '---',
          '1. Rode `npx ng build` no projeto alterado.',
          '2. Erro de tipo: corrija e compile de novo.',
          '3. Relate o comando e o resultado.',
        ].join('\n'),
      },
    },
    {
      id: 'rule',
      titulo: 'Rule',
      texto:
        'Os padrões e os limites do time, que entram no prompt e valem em TODO turno, qualquer que seja o pedido. Onde a skill diz como fazer, a rule diz o limite: o que não se faz, o que sempre se relata, como tratar o encoding.',
      marcadores: [
        'Entram no arquivo de regras do branch (o CLAUDE.md, no Claude) e em toda conversa',
        'As Rules do catálogo somam os padrões do time: arquitetura, nomes, testes, o que entregar',
        'O árbitro confere cada resposta contra elas e cobra o que faltou',
      ],
      exemplo: {
        arquivo: 'CLAUDE.md',
        codigo: [
          '## Idioma e fluxo',
          '- NÃO faça commit nem push: o dev.kit cuida disso após a aprovação do desenvolvedor.',
          '',
          '## Encoding dos arquivos',
          '- Preserve o encoding original do arquivo (UTF-8 ou Windows-1252), sem converter.',
        ].join('\n'),
      },
    },
  ] satisfies Conceito[],
  /** Um exemplo de ponta a ponta: as três peças numa task real. */
  exemplo: {
    titulo: 'Um exemplo, de ponta a ponta',
    passos: [
      { titulo: 'O pedido', texto: 'A tarefa chega com o planejamento técnico: exportar o ROI em CSV.' },
      { titulo: 'As rules', texto: 'Entram no primeiro turno: sem commit, encoding preservado, arquivos relatados.' },
      { titulo: 'As skills', texto: 'O agente implementa e roda compilar-projeto e testar-dotnet, do jeito do time.' },
      { titulo: 'A entrega', texto: 'O avaliador dá a nota; com a mínima, a Pull Request abre para você revisar.' },
    ] satisfies Passo[],
  },
};

/**
 * A FÁBRICA AGÊNTICA e o TIME AGÊNTICO: como os agentes se organizam além de uma task — em estações de uma linha
 * de produção (os fluxos com gatilhos, avaliadores e árbitro) e, com as pessoas, em papéis de um mesmo time.
 */
export const FABRICA = {
  rotulo: 'Fábrica agêntica',
  titulo: 'Da fábrica agêntica ao time agêntico',
  subtitulo: 'Agentes organizados como uma linha de produção — e pessoas e agentes no mesmo time, cada um no seu papel.',
  fabrica: {
    titulo: 'Fábrica agêntica',
    texto:
      'Uma linha de produção de software em que cada estação é um agente com um papel, uma entrada e um critério de aceite. O trabalho passa de estação em estação por gatilhos, e só segue com a nota mínima. No dev.kit, a fábrica é um fluxo salvo: roda pelo chat do Orquestrador, por agendamento ou por gatilho.',
    estacoes: [
      { titulo: 'Planejar', texto: 'Um agente lê o pedido e escreve o planejamento técnico.' },
      { titulo: 'Implementar', texto: 'Outro agente executa o plano com as rules e as skills do time.' },
      { titulo: 'Verificar', texto: 'Compila e testa o que mudou, no menor escopo que cobre a alteração.' },
      { titulo: 'Avaliar', texto: 'Avaliadores dão nota de 0 a 100; abaixo da mínima, o trabalho volta.' },
      { titulo: 'Arbitrar', texto: 'O árbitro cobra a regra quebrada, destrava o impasse e escala a você.' },
      { titulo: 'Entregar', texto: 'Commit, push e Pull Request — para a pessoa revisar e aprovar.' },
    ] satisfies Passo[],
    marcadores: [
      'Medida de ponta a ponta: falhas por causa, notas, impasses e custo por objetivo',
      'A mesma task em mais de um agente, e fica a execução de maior nota',
      'Cada estação é trocável: outro agente, outro harness, outra skill',
    ],
  },
  time: {
    titulo: 'Time agêntico',
    texto:
      'Pessoas e agentes no mesmo time, com papéis claros: o agente executa e se verifica, a pessoa define o pedido e decide o que entra. Ninguém revisa sozinho o próprio trabalho.',
    papeis: [
      { titulo: 'Desenvolvedor', texto: 'Escreve o pedido e o plano, responde quando é chamado, assume a tarefa quando quer e aprova a entrega.' },
      { titulo: 'Agente executor', texto: 'Implementa, compila e testa na task, e relata o que mudou.' },
      { titulo: 'Agente avaliador', texto: 'Dá a nota com um critério escrito. Não altera o código que avalia.' },
      { titulo: 'Árbitro', texto: 'Confere as rules a cada resposta e cobra a correção antes de seguir.' },
      { titulo: 'Agentes entre tasks', texto: 'Pedem e respondem uns aos outros pela fila de mensagens do dev.kit.' },
      { titulo: 'Gestor', texto: 'Acompanha uso, qualidade e custo do time — com o consentimento de cada pessoa.' },
    ] satisfies Beneficio[],
  },
};

/**
 * O fluxo em SETE ETAPAS NOMEADAS (US #405, a proposta visual): o que o agente faz em cada uma, do pedido à Pull
 * Request — com ou sem work item. Os avaliadores, os gatilhos e o teto de rodadas são contados no recurso "Fluxos".
 */
export const PASSOS: Passo[] = [
  { titulo: 'Clona', texto: 'Os repositórios da tarefa, no branch certo.' },
  { titulo: 'Implementa', texto: 'Com o harness que você escolher, as Rules e as skills do seu time.' },
  { titulo: 'Compila', texto: 'Com o compilador do projeto.' },
  { titulo: 'Testa', texto: 'Roda os testes antes de seguir.' },
  { titulo: 'Avalia', texto: 'Avaliadores dão nota de 0 a 100; abaixo da mínima, refaz.' },
  { titulo: 'Commit e push', texto: 'Só o que é da task, com o work item na mensagem quando houver.' },
  { titulo: 'Pull Request', texto: 'Você revisa e aprova: o Orquestrador só traz o que precisa de você.' },
];

/**
 * Os recursos da home em CARTÕES (proposta home-recursos v003): o número, o título, o texto e os marcadores — sem
 * moldura, sem mídia, sem abas e sem o selo "novo". O vídeo do hero mostra o projeto inteiro.
 */
export const RECURSOS: Recurso[] = [
  {
    id: 'orquestrador',
    numero: '01',
    titulo: 'O Orquestrador acompanha todas as tasks',
    texto:
      'O chat no centro do Board vê todos os processos e agentes. Ele responde e destrava as perguntas deles com o que o pedido já diz, abre execuções e fluxos quando você pede e só repassa a você o que precisa de você.',
    marcadores: [
      'Responde pela fila o que o pedido.md já responde, sem parar a task',
      'Os pedidos de comando (Executar, Permitir sempre, Cancelar) aparecem ali mesmo',
      'Abre a execução ou o fluxo que você pede no chat',
    ],
  },
  {
    id: 'agente',
    numero: '02',
    titulo: 'O agente sobre a sua task',
    texto:
      'Peça no chat do Orquestrador ou pelo devcli: com um work item (US ou Bug) ou só com o seu pedido, nos repositórios que você indicar. O agente trabalha turno a turno até o commit, o push e a Pull Request.',
    marcadores: [
      'Clona cada repositório lado a lado e cria o branch',
      'Grava as regras, as skills e o conhecimento comum na pasta da task',
      'Roda com Claude ou Codex, e você pode assumir a tarefa',
    ],
  },
  {
    id: 'harness',
    numero: '03',
    titulo: 'Você escolhe o harness de cada papel',
    texto:
      'O dev.kit não prende o time a um modelo: escolha o harness e o modelo de cada papel — o agente que implementa, o avaliador que dá a nota e o Orquestrador.',
    marcadores: [
      'Escolhido no chat para a execução inteira, no projeto e em cada agente do fluxo',
      'O dev.kit monta as regras do ambiente de cada harness: shell, sandbox e skills',
    ],
  },
  {
    id: 'design',
    numero: '04',
    titulo: 'Design: da captura real à proposta e à avaliação',
    texto:
      'Capture as telas reais da web e do desktop, peça a mudança no chat do Orquestrador e receba a proposta visual como versão nova, lado a lado com a original.',
    marcadores: [
      'Capturas reais versionadas por repositório e branch',
      'Propostas fixadas no plano do projeto',
      'A recaptura é comparada com a proposta na avaliação',
    ],
  },
  {
    id: 'fluxos',
    numero: '05',
    titulo: 'Fluxos com avaliadores, gatilhos e objetivo',
    texto:
      'Oito fluxos prontos em cinco tipos, da Tarefa simples ao Fechamento do projeto. Precisa de outro? Encadeie agentes num fluxo seu. Exporte e importe fluxos para levá-los a outro time.',
    marcadores: [
      'Gatilhos ligam as etapas',
      'O objetivo só é aceito com a nota mínima de cada avaliador',
      'Um teto de rodadas para o fluxo em impasse e chama você',
    ],
  },
  {
    id: 'replicacao',
    numero: '06',
    titulo: 'Cherry-pick e replicação de branch',
    texto: 'Replique commits entre branches numa cópia temporária, sem trocar o branch do seu projeto.',
    marcadores: ['Por cherry-pick ou por integração de diff', 'Conflito que o git não resolve abre no TortoiseGitMerge'],
  },
  {
    id: 'horas',
    numero: '07',
    titulo: 'Horas lançadas sozinhas',
    texto:
      'Com o Azure Boards, as horas do dia vão para os work items trabalhados, rateadas pelos turnos do agente e divididas entre as tasks filhas.',
    marcadores: ['Rateio por turnos do agente', 'Divisão entre as tasks filhas'],
  },
];

export const INTEGRACOES: Integracao[] = [
  { nome: 'Azure DevOps', texto: 'Opcional: Boards (work items, sprints, lançamento de horas e o projeto espelhado), Repos e Pipelines.' },
  { nome: 'GitHub', texto: 'Clone, push e Pull Request pelo gh, e o GitHub Actions de cada commit.' },
  { nome: 'Harnesses', texto: 'Codex e Claude, com as regras do ambiente de cada um — e você, que também executa a tarefa.' },
  { nome: 'Azure', texto: 'Skills prontas criam e publicam no App Service e no Static Web Apps, em teste; produção só com a sua aprovação.' },
  { nome: 'MCP', texto: 'O devcli como servidor MCP no Claude Code, no VS Code (Copilot) e no Cursor.' },
  { nome: 'TortoiseGit', texto: 'Diffs e o merge de conflitos arquivo por arquivo.' },
  { nome: 'Serviço do Windows', texto: 'O agendador que roda as tasks no horário e mantém a máquina ligada ao Remote control, também com o app fechado.' },
];

export const SEGURANCA: Beneficio[] = [
  {
    titulo: 'O agente nunca vê o token',
    texto: 'As credenciais do board e do GitHub ficam no dev.kit; o agente fala com eles pelo devcli, que aplica as mesmas regras da tela.',
  },
  {
    titulo: 'Gravar é explícito',
    texto: 'Todo comando que grava simula por padrão. Apagar o que não tem volta só com pedido explícito.',
  },
  {
    titulo: 'Seu código fica com você',
    texto: 'O agente trabalha em clones na sua máquina, no branch da task. O código-fonte só sai pelo push do branch, quando a regra do fluxo permite.',
  },
  {
    titulo: 'O Remote control recebe só o retrato',
    texto: 'Projetos, execuções e pendências, sem código: a API recusa o envio com token, e-mail, CPF, CNPJ ou telefone em qualquer texto, e a máquina de uma conta não aparece para nenhuma outra, nem para o administrador.',
  },
  {
    titulo: 'Decisões auditadas',
    texto: 'O texto do chat nunca aprova. A aprovação pelo Remote control vale para o snapshot revisado, por cinco minutos, e fica registrada com quem, quando e de qual dispositivo.',
  },
  {
    titulo: 'Telemetria anônima, que você desliga',
    texto:
      'O envio de uso vem ligado e se desliga em Configurações → Telemetria de uso. É identificado por um GUID da máquina, sem caminhos, código, prompts nem nomes de cliente — inclusive o trace de um erro, que sai sem caminhos, e-mails nem URLs. Ao aderir a uma empresa, o nome que você informar é compartilhado com o gestor dela, e só com o seu consentimento.',
  },
];

/** Os produtos da tabela comparativa, na ordem das colunas. As fontes e a data estão em docs/landing-conteudo.md. */
export const PRODUTOS_COMPARADOS: { id: ProdutoComparado; nome: string }[] = [
  { id: 'devkit', nome: 'dev.kit' },
  { id: 'copilot', nome: 'Copilot coding agent + Azure Boards' },
  { id: 'devin', nome: 'Devin' },
  { id: 'cursor', nome: 'Cursor' },
];

/**
 * A tabela comparativa (US #381): os recursos que pesam para quem trabalha no Azure DevOps. Só o que a
 * página pública de cada produto mostra, sem preço — revisada a cada versão da landing.
 */
export const COMPARATIVO: LinhaComparativa[] = [
  { recurso: 'Azure Repos, sem precisar do código no GitHub', valores: { devkit: 'sim', copilot: 'nao', devin: 'parcial', cursor: 'sim' } },
  { recurso: 'Work item do Azure Boards como ponto de partida, quando o time usa', valores: { devkit: 'sim', copilot: 'sim', devin: 'parcial', cursor: 'nao' } },
  { recurso: 'Avaliadores que dão nota ao trabalho', valores: { devkit: 'sim', copilot: 'nao', devin: 'nao', cursor: 'nao' } },
  { recurso: 'Nota mínima por avaliador para aceitar o objetivo', valores: { devkit: 'sim', copilot: 'nao', devin: 'nao', cursor: 'nao' } },
  { recurso: 'Gatilhos entre agentes num fluxo salvo', valores: { devkit: 'sim', copilot: 'nao', devin: 'parcial', cursor: 'nao' } },
  { recurso: 'Agendamento na sua máquina (cron, serviço do Windows)', valores: { devkit: 'sim', copilot: 'nao', devin: 'nao', cursor: 'nao' } },
  { recurso: 'Horas lançadas no work item', valores: { devkit: 'sim', copilot: 'nao', devin: 'nao', cursor: 'nao' } },
  { recurso: 'Cherry-pick e replicação de branch numa cópia temporária', valores: { devkit: 'sim', copilot: 'nao', devin: 'nao', cursor: 'nao' } },
  { recurso: 'Depurador que o agente usa sem tela', valores: { devkit: 'sim', copilot: 'nao', devin: 'nao', cursor: 'nao' } },
  { recurso: 'Roda na sua máquina, com o seu código', valores: { devkit: 'sim', copilot: 'nao', devin: 'nao', cursor: 'sim' } },
];

/** O texto de cada valor da tabela. */
export const ROTULO_DA_DISPONIBILIDADE: Record<Disponibilidade, string> = {
  sim: 'Sim',
  nao: 'Não',
  parcial: 'Em parte',
};

/**
 * "Para empresas" (US #381): a venda empresarial — o gestor vê e exporta o uso do time, e o colaborador decide o que
 * compartilha. O contato é o Fale com a gente (o mesmo formulário, POST /api/demonstracoes).
 */
export const EMPRESAS = {
  titulo: 'Para empresas',
  subtitulo: 'O uso do agente no time inteiro, com o consentimento de cada pessoa.',
  itens: [
    {
      titulo: 'O gestor acompanha o time',
      texto: 'Sessões, turnos, falhas, notas dos avaliadores e objetivos de cada colaborador que aderiu — só da sua empresa, nunca de outra.',
    },
    {
      titulo: 'Consentimento do colaborador',
      texto: 'Cada pessoa adere no próprio dev.kit, com o código da empresa e o aceite de um aviso claro do que o gestor passa a ver. Sem o aceite, a máquina segue anônima.',
    },
    {
      titulo: 'Exportação auditada',
      texto: 'Os dados saem em CSV ou JSON, por período e por colaborador, e cada exportação fica registrada: quem, quando e o quê.',
    },
    {
      titulo: 'Assentos e adesão simples',
      texto: 'O plano define os assentos; o código de adesão entra em Configurações, sem instalar nada além do dev.kit.',
    },
  ] satisfies Beneficio[],
};

/**
 * A seção "Catálogo" (US #425): o catálogo básico versionado, que chega sozinho às máquinas, e o catálogo da
 * empresa. A lista completa, por tecnologia, é a página pública /catalogo.
 */
export const CATALOGO = {
  titulo: 'Catálogo de skills, Rules e fluxos',
  subtitulo: 'O dev.kit chega com o catálogo básico, e ele se atualiza sozinho.',
  itens: [
    {
      titulo: 'Atualiza sozinho',
      texto: 'Uma skill corrigida chega a todas as máquinas: o dev.kit confere o catálogo ao abrir e uma vez por dia. O que você editou fica do seu jeito, com o aviso de versão nova.',
    },
    {
      titulo: 'O catálogo da sua empresa',
      texto: 'Publique as skills, as Rules e os fluxos do time; cada pessoa assina o que usa, e assinar um fluxo traz as skills e as Rules dele.',
    },
    {
      titulo: 'Versionado e revisado',
      texto: 'Cada item tem versão e hash. O que muda no catálogo básico passa pela revisão do repositório antes de ser publicado.',
    },
  ] satisfies Beneficio[],
};

/**
 * O CONTEXTO do time (US #491, #550 e #663), na seção do catálogo: o que os agentes recebem em toda task além do pedido.
 * Mora no site — em Minha conta e em Repositórios e convenções — para quem é de uma empresa no dev.kit.page (a
 * assinatura individual é uma empresa de um assento); a conta do teste grátis (o cadastro curto, sem empresa) não tem contexto no site.
 */
export const CONTEXTO = {
  titulo: 'O contexto do time, perto do código',
  texto: 'Com a conta de uma empresa ou da assinatura individual, no site: o que os agentes recebem em toda task além do pedido.',
  itens: [
    {
      titulo: 'Três níveis, o mais específico vale',
      texto: 'Empresa, equipe e você: o contexto entra em toda task, e num tema em conflito vale o seu.',
    },
    {
      titulo: 'Sugestões dos agentes',
      texto: 'O agente registra o que aprendeu como sugestão; a pessoa a promove a regra ou a descarta, no site ou no dev.kit.',
    },
    {
      titulo: 'Repositórios e convenções',
      texto: 'O catálogo dos repositórios da empresa, com o que mora em cada um, e as convenções que o devcli consulta, auditados no site com autor e data.',
    },
  ] satisfies Beneficio[],
};

/** Um plano da seção "Planos" (US #425): o teste grátis, a assinatura individual e o plano para empresas. */
export interface Plano {
  id: 'teste' | 'individual' | 'empresas';
  nome: string;
  resumo: string;
  itens: string[];
}

/** Os planos, na ordem dos cartões. O preço é o do checkout do gateway — a página não o repete. */
export const PLANOS: Plano[] = [
  {
    id: 'teste',
    nome: 'Teste grátis',
    resumo: '14 dias, contados da primeira abertura. Sem cartão: só um cadastro curto, e o link chega no seu e-mail.',
    itens: ['Todos os recursos do dev.kit', 'Catálogo básico atualizado', 'Reinstalar não reinicia o prazo'],
  },
  {
    id: 'individual',
    nome: 'Individual',
    resumo: 'A assinatura para uma pessoa, renovada pelo login.',
    itens: ['Licença de 30 dias que se renova sozinha', 'Catálogo próprio: publique para você', 'Cancele quando quiser'],
  },
  {
    id: 'empresas',
    nome: 'Empresas',
    resumo: 'Assentos por usuário, para o time inteiro.',
    itens: ['Catálogo da empresa', 'Gestor administra os usuários e os assentos', 'Adesão por código e e-mail'],
  },
];

/**
 * (projeto sync) Os planos da assinatura individual: o Básico e o Pro. O preço NÃO mora aqui: a landing e a página Comprar o
 * leem de /api/planos/precos (o que o admin gravou); sem resposta da API, a chamada aparece sem o valor.
 */
export const PLANOS_DO_USUARIO = [
  { id: 'basico', nome: 'Básico', texto: 'O dev.kit na sua máquina.' },
  { id: 'pro', nome: 'Pro', texto: 'Projetos e Design sincronizados e o Remote control.' },
] as const;

export const PERGUNTAS: PerguntaFrequente[] = [
  {
    pergunta: 'Como funciona o teste grátis?',
    resposta:
      'Faça um cadastro curto (nome e e-mail) e enviamos o link de download para o seu e-mail. Os 14 dias contam da primeira abertura e ficam registrados também no servidor, então reinstalar não reinicia o prazo.',
  },
  {
    pergunta: 'Como compro só para mim?',
    resposta:
      'Em Planos, escolha a assinatura individual. Depois do pagamento, chega um e-mail com o link para definir a senha; entre no dev.kit com o seu e-mail e a licença se renova sozinha.',
  },
  {
    pergunta: 'Como cancelo a assinatura?',
    resposta: 'Na sua conta, em "Cancelar assinatura". Não há novas cobranças, e o dev.kit segue funcionando até o fim do período pago.',
  },
  {
    pergunta: 'O que é o catálogo do dev.kit?',
    resposta:
      'As skills, as Rules e os fluxos que o agente usa. O básico vem com o dev.kit e se atualiza sozinho; a sua empresa pode publicar os dela para o time assinar.',
  },
  {
    pergunta: 'Preciso usar o Azure Boards?',
    resposta:
      'Não. Você não precisa de um gerenciador de backlog para usar o dev.kit. Se o seu time usa Azure Boards, o dev.kit lê os work items, as sprints e os campos do processo que vocês já usam, e respeita os campos obrigatórios dele.',
  },
  {
    pergunta: 'Quais harnesses ele usa?',
    resposta:
      'Codex e Claude, escolhidos papel a papel — o agente que implementa, o avaliador e o Orquestrador —, e o próprio desenvolvedor: uma tarefa iniciada por um agente pode ser concluída por você, mesmo com 0 tokens disponíveis. A conta e o plano de cada harness são os seus.',
  },
  {
    pergunta: 'O agente faz commit e push sozinho?',
    resposta:
      'Só quando a regra do fluxo permite e com o trabalho compilando e os testes passando; na Tarefa conduzida, só quando você pede. Nos fluxos avaliados, a Pull Request abre no objetivo cumprido, e revisar e aprovar ficam com você.',
  },
  {
    pergunta: 'Onde o código roda?',
    resposta:
      'Na sua máquina, em clones na pasta da task. O dev.kit não leva o seu código-fonte para servidor nenhum: sai só o que você pede, como o push do branch, um artefato gerado pelo Remote control ou as capturas do Design.',
  },
  {
    pergunta: 'O que eu faço pelo Remote control, longe da máquina?',
    resposta:
      'Com login, acompanha os projetos, as execuções e as pendências, responde às perguntas das tasks e aprova as entregas pelo snapshot. A conversa com o Orquestrador e os comandos remotos dependem da fila do controle remoto, que o administrador do dev.kit libera para a sua conta.',
  },
  {
    pergunta: 'Preciso deixar o dev.kit aberto para o Remote control funcionar?',
    resposta:
      'Não. O serviço do Windows mantém a máquina ligada ao site com o app fechado, e o Remote control liga o dev.kit quando a fila está liberada. Com a máquina desligada, o Remote control mostra o último retrato e avisa que ela está desconectada.',
  },
  {
    pergunta: 'Como funciona o plano para empresas?',
    resposta:
      'Fale com a gente pelo formulário da página. A empresa recebe um código de adesão; cada pessoa adere com o código e o e-mail, define a senha pelo link que chega e ocupa um assento — o gestor administra os usuários e bloqueia quem sair, liberando o assento. O uso só é compartilhado com o gestor com o aceite do aviso de coleta no dev.kit.',
  },
  {
    pergunta: 'O que acontece com os dados do contato?',
    resposta:
      'Usamos o nome e o e-mail que você informa no Fale com a gente só para o contato. O pedido é apagado em até 365 dias, ou antes, quando você pedir.',
  },
];
