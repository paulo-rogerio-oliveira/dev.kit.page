// O ROTEIRO do vídeo da landing (US #283; landing-2, item 1) — o mesmo de docs/landing-conteudo.md. O vídeo é uma
// sequência de quadros ("slides"): uma TELA do dev.kit (as capturas claras de public/capturas, com dados de
// DEMONSTRAÇÃO) com os passos destacados. As coordenadas dos destaques são em pixels da captura.
//
// Desde o landing-2 a home tem UM vídeo só, no primeiro enquadramento (a VITRINE, abaixo): as mídias dos recursos
// (o GIF do Orquestrador e os vídeos agente, codex, design, fluxos, replicacao e board) saíram da página, do roteiro e
// de public/. O vídeo não tem legenda por cima: a legenda e os capítulos são os da página (VIDEO_DO_HERO em
// src/conteudo/landing.ts).

/**
 * As capturas da VITRINE, em TEMA CLARO: as do projeto de design do git.kit com dados de demonstração e sem caminho de
 * usuário, e a chamada da landing compilada. A janela principal (1920×1080) cabe inteira no vídeo com zoom 1. A tela do
 * plano e os dois diálogos vêm das capturas de contexto do modal (o véu tirado e cada recorte de diálogo composto sobre
 * o seu contexto, por midia/reconstruir-capturas.mjs).
 */
export const TELAS = {
  principal: { arquivo: 'tela-principal-claro.png', largura: 1920, altura: 1080 }, // visual-board-principal v001: o board com o chat do Orquestrador e o painel "Com você"
  novoProjeto: { arquivo: 'tela-novo-projeto-claro.png', largura: 1936, altura: 1048 }, // projetos-criacao v018: o formulário Novo projeto, de cima
  pedirPlano: { arquivo: 'tela-pedir-plano-claro.png', largura: 1936, altura: 1048 }, // boards-estados-novo-light v011: o fim do formulário, com "Pedir o plano ao Orquestrador"
  propostas: { arquivo: 'tela-propostas-claro.png', largura: 1280, altura: 1100 }, // chat-orquestrador v004: o painel Design com as propostas gravadas pelo Orquestrador
  plano: { arquivo: 'tela-plano-claro.png', largura: 1936, altura: 1048 }, // plano-aprovar-contexto-light v006 sem o véu: o plano em três ondas, aguardando aprovação
  aprovar: { arquivo: 'tela-aprovar-claro.png', largura: 1936, altura: 1048 }, // o contexto v006 com o diálogo aprovar-light v009
  disparo: { arquivo: 'tela-disparo-claro.png', largura: 1936, altura: 1048 }, // boards-estados-plano-light v011: aprovado, aguardando o disparo
  disparar: { arquivo: 'tela-disparar-claro.png', largura: 1936, altura: 1048 }, // disparar-contexto-light v006 com o diálogo disparar-light v007
  execucao: { arquivo: 'tela-execucao-claro.png', largura: 1936, altura: 1048 }, // boards-estados-plano-execucao-light v008: em execução, com as ondas rodando
  fluxos: { arquivo: 'tela-fluxos-claro.png', largura: 1696, altura: 899 }, // fluxos-aba v009: o fluxo em andamento, com os dois avaliadores
  chamada: { arquivo: 'tela-chamada-claro.png', largura: 1280, altura: 720 }, // a chamada final (#comecar) da landing compilada, recapturada no landing-2
};

const tela = (nome, duracao, passos) => ({ tipo: 'tela', tela: TELAS[nome], duracao, passos });

/** Um quadro da vitrine: o slide e o capítulo do roteiro a que ele pertence (os mesmos capítulos da página). */
const capitulo = (nome, slide) => ({ ...slide, capitulo: nome });

/**
 * A VITRINE em TEMA CLARO, o vídeo do hero: o uso do dev.kit num projeto, da criação à entrega, em seis capítulos —
 * criar o projeto e pedir o plano ao Orquestrador, o plano em ondas, as propostas visuais (e o Orquestrador iterando no
 * chat), aprovar e disparar (até as ondas rodando), os avaliadores do fluxo e o projeto entregue, terminando na
 * chamada da landing. Cerca de 55 s, sem som e sem legenda por cima. Cada tela entra no enquadramento mais aberto antes
 * de aproximar o que importa; com quase um minuto, usa um -crf maior que o padrão para caber no orçamento.
 */
export const VITRINE = {
  nome: 'vitrine',
  fundo: 'claro',
  // Com 33 o mp4 ficava a menos de 1 KB do teto de 1,5 MiB: o 34 deixa folga para a próxima regravação.
  crf: { mp4: 34, webm: 50 },
  slides: [
    capitulo('Criar o projeto', tela('principal', 3.5, [
      { em: 0, destaque: [410, 100, 1140, 46], zoom: 1 }, // a janela inteira: o Orquestrador no centro, os projetos no painel lateral
    ])),
    capitulo('Criar o projeto', tela('novoProjeto', 4.5, [
      { em: 0, destaque: [30, 130, 1820, 70], zoom: 1 }, // o formulário Novo projeto, com o repositório e o branch próprio
      { em: 2.5, destaque: [338, 206, 765, 64], zoom: 1.6 }, // o nome do projeto
    ])),
    capitulo('Criar o projeto', tela('pedirPlano', 4.5, [
      { em: 0, destaque: [30, 975, 1864, 50], zoom: 1 }, // a autonomia: o Orquestrador dispara as ondas
      { em: 2.5, destaque: [1694, 986, 194, 31], zoom: 2 }, // pedir o plano ao Orquestrador
    ])),
    capitulo('Plano em ondas', tela('plano', 5, [
      { em: 0, destaque: [48, 196, 1840, 90], zoom: 1 }, // o plano: 5 itens em 3 ondas, até 2 em paralelo
      { em: 2.5, destaque: [48, 368, 1820, 630], zoom: 1.1 }, // as ondas 1, 2 e 3, cada item com o fluxo e o agente
    ])),
    capitulo('Propostas visuais', tela('propostas', 4.5, [
      { em: 0, destaque: [20, 66, 1240, 190], zoom: 1.2 }, // a galeria do Design, com as telas enviadas ao Orquestrador
      { em: 2.5, destaque: [440, 398, 372, 252], zoom: 1.8 }, // as propostas gravadas: versões novas, com o painel Design
    ])),
    capitulo('Propostas visuais', tela('principal', 4.5, [
      { em: 0, destaque: [556, 170, 740, 210], zoom: 1.9 }, // o pedido no chat e a resposta do Orquestrador
      { em: 2.5, destaque: [556, 728, 840, 280], zoom: 1.9 }, // o agente trabalhando, com o contexto da mensagem
    ])),
    capitulo('Aprovar e disparar', tela('aprovar', 3, [
      { em: 0, destaque: [696, 383, 544, 281], zoom: 2 }, // a confirmação: aprovar o plano; nada é disparado ainda
    ])),
    capitulo('Aprovar e disparar', tela('disparo', 4.5, [
      { em: 0, destaque: [30, 62, 1864, 62], zoom: 1 }, // aprovado, aguardando o disparo
      { em: 2.5, destaque: [1574, 62, 137, 48], zoom: 2 }, // disparar o projeto
    ])),
    capitulo('Aprovar e disparar', tela('disparar', 3, [
      { em: 0, destaque: [696, 369, 544, 310], zoom: 2 }, // a onda 1 começa agora; as seguintes o Orquestrador abre sozinho
    ])),
    capitulo('Aprovar e disparar', tela('execucao', 4.5, [
      { em: 0, destaque: [48, 296, 668, 30], zoom: 1 }, // em execução: 2 itens rodando, 3 planejados
      { em: 2.5, destaque: [48, 368, 598, 560], zoom: 1.4 }, // a onda 1, com os itens rodando
    ])),
    capitulo('Avaliadores', tela('fluxos', 5.5, [
      { em: 0, destaque: [26, 240, 322, 100], zoom: 1 }, // o fluxo em execução: 3 rodando agora
      { em: 2.5, destaque: [464, 284, 778, 240], zoom: 1.4 }, // o avaliador do planejamento e o da implementação, que devolvem a nota
    ])),
    capitulo('Projeto entregue', tela('principal', 4.5, [
      { em: 0, destaque: [1570, 104, 322, 680], zoom: 1.5 }, // o painel lateral: um projeto rodando, outro terminado
      { em: 2.5, destaque: [1574, 540, 318, 132], zoom: 2.2 }, // deploy-azure v2: 9 de 9 itens, com a PR aberta e verde
    ])),
    capitulo('Projeto entregue', tela('chamada', 4, [
      { em: 0, destaque: [40, 344, 1200, 213], zoom: 1 }, // a chamada nova: comece com uma pergunta ao Orquestrador, termine com o projeto entregue
      { em: 2, destaque: [770, 418, 428, 64], zoom: 1.6 }, // testar grátis por 14 dias e ver os planos
    ])),
  ],
};
