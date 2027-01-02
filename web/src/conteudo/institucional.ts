// O conteúdo das páginas institucionais (projeto termos, item 3; propostas termos-de-uso v001 e sobre-nos v005) e do rodapé
// público, separado da apresentação: mudar um texto é mexer aqui. Cada afirmação dos termos foi conferida com o código da API
// (a tabela está em docs/institucional-conteudo.md); mudou o que o site guarda ou o prazo, mude o texto e a data da versão.

import { ROTA_DAS_NOVIDADES, ROTA_DO_SOBRE, ROTA_DOS_TERMOS } from '../navegacao';
import { HERO } from './landing';

/** A seção Privacidade tem link próprio: é a política de privacidade que o cadastro do teste cita. */
export const LINK_DA_PRIVACIDADE = `${ROTA_DOS_TERMOS}#privacidade`;
/** A aba Relatos de Minha conta: pede login e volta para ela depois de entrar. */
const LINK_DO_RELATO = '/conta?aba=relatos';
/** O formulário de contato da landing. */
const LINK_DO_CONTATO = '/#contato';

export interface LinkDoSite {
  rotulo: string;
  destino: string;
}

/** As novidades por versão (termos, item 5), no rodapé e no menu da landing. */
export const LINK_DAS_NOVIDADES: LinkDoSite = { rotulo: 'Novidades', destino: ROTA_DAS_NOVIDADES };

/** Os links do rodapé público, os mesmos na landing e nas páginas institucionais. */
export const LINKS_DO_RODAPE: LinkDoSite[] = [
  { rotulo: 'Início', destino: '/' },
  LINK_DAS_NOVIDADES,
  { rotulo: 'Sobre nós', destino: ROTA_DO_SOBRE },
  { rotulo: 'Termos de uso', destino: ROTA_DOS_TERMOS },
];

/** Um texto corrido, com links no meio quando precisa. */
export type TextoComLinks = (string | LinkDoSite)[];

export interface SecaoDosTermos {
  /** A âncora: vira /termos#id. Trocar uma quebra os links que já saíram. */
  id: string;
  titulo: string;
  paragrafos?: TextoComLinks[];
  /** Os marcadores; `nome` é o começo em negrito. */
  itens?: { nome?: string; texto: string }[];
}

export const TERMOS = {
  rotulo: 'Institucional',
  titulo: 'Termos de uso',
  subtitulo: 'As regras para usar o dev.kit e o site, em linguagem direta.',
  /** Muda junto com qualquer mudança no texto (a seção 8 promete isso). */
  versao: '30/12/2026',
  indice: 'Nesta página',
  secoes: [
    {
      id: 'servico',
      titulo: 'O serviço',
      paragrafos: [[
        'O dev.kit é um aplicativo para Windows que planeja, implementa e avalia software com agentes de IA. O site guarda a sua conta, o seu plano e o que você sincroniza.',
      ]],
    },
    {
      id: 'conta-e-teste',
      titulo: 'Conta e teste grátis',
      paragrafos: [['O teste dura 14 dias e começa com um cadastro. O acesso é pessoal: não compartilhe a sua senha.']],
    },
    {
      id: 'planos-e-pagamento',
      titulo: 'Planos e pagamento',
      itens: [
        { texto: 'O preço e o período aparecem antes do pagamento, feito pelo Asaas.' },
        { texto: 'No cartão, a renovação é automática. No Pix, a cobrança chega por e-mail.' },
        { texto: 'Você cancela em Minha conta, e o acesso continua até o fim do período pago.' },
      ],
    },
    {
      id: 'agentes-de-ia',
      titulo: 'Agentes de IA',
      paragrafos: [[
        'Os agentes podem errar. Você revisa e decide o que entra no seu código, e usa as suas próprias contas dos provedores de IA.',
      ]],
    },
    {
      id: 'codigo-e-dados',
      titulo: 'Seu código e seus dados',
      paragrafos: [[
        'O código continua seu. Ele fica na sua máquina e nos repositórios que você escolhe, e o agente envia ao seu provedor de IA o que precisa ler para trabalhar. O site guarda o que você sincroniza ou envia: projetos, design, produtos, o Remote control, os relatos e o uso.',
      ]],
    },
    {
      id: 'privacidade',
      titulo: 'Privacidade',
      paragrafos: [['Tratamos os seus dados conforme a LGPD, para prestar o serviço e falar com você sobre ele.']],
      itens: [
        { nome: 'Conta:', texto: 'nome, e-mail, empresa e o site ou a campanha que trouxe você.' },
        {
          nome: 'Compra:',
          texto: 'CPF ou CNPJ, telefone e, no cartão, o CEP e o número do endereço, usados na cobrança pelo Asaas. O endereço não fica guardado, e o número do cartão não passa pelo dev.kit: guardamos só a bandeira e os quatro últimos dígitos.',
        },
        {
          nome: 'Prazos:',
          texto: 'os registros detalhados de uso saem em 180 dias, e as conversas do Remote control, em 30. O contato sem atividade sai em 365 dias.',
        },
        { nome: 'Seus direitos:', texto: 'ver, corrigir ou pedir a exclusão dos seus dados pelo contato abaixo.' },
      ],
    },
    {
      id: 'uso-aceitavel',
      titulo: 'Uso aceitável',
      paragrafos: [['Não use o dev.kit para violar a lei, acessar sistemas sem autorização ou revender o acesso.']],
    },
    {
      id: 'mudancas',
      titulo: 'Mudanças nos termos',
      paragrafos: [['Quando os termos mudarem, a data no alto desta página muda junto.']],
    },
    {
      id: 'contato',
      titulo: 'Contato',
      paragrafos: [[
        'Envie um relato em ', { rotulo: 'Minha conta', destino: LINK_DO_RELATO }, ' ou use o ', { rotulo: 'Fale com a gente', destino: LINK_DO_CONTATO }, '.',
      ]],
    },
  ] satisfies SecaoDosTermos[] as SecaoDosTermos[],
};

export const SOBRE = {
  rotulo: 'Institucional',
  titulo: 'Sobre nós',
  subtitulo: 'Quem está por trás do dev.kit.',
  pessoa: {
    iniciais: 'PR',
    nome: 'Paulo Rogério Oliveira da Silva',
    papel: 'Criador e desenvolvedor do dev.kit',
    linkedin: {
      rotulo: 'Ver perfil no LinkedIn',
      destino: 'https://www.linkedin.com/in/paulo-rogério-oliveira-da-silva-109409355',
    },
  },
  /** Só o cargo atual e o resumo, nas palavras que o desenvolvedor aprovou: nada de tempo de empresa nem de outros cargos. */
  experiencia: {
    titulo: 'Experiência',
    cargo: 'Senior Software Architect · Senior Sistemas',
    resumo:
      'Mais de 12 anos em software, do sistema legado à arquitetura em nuvem: frameworks internos, APIs, integração com RabbitMQ e Azure Functions.',
  },
  confianca: {
    titulo: 'Por que confiar no dev.kit',
    /** Conferidos em 30/12/2026; a origem de cada um e como medir de novo estão em docs/institucional-conteudo.md. */
    numeros: [
      { valor: '8', texto: 'versões publicadas desde outubro de 2026' },
      { valor: '+11 mil', texto: 'testes automatizados no app e na API' },
      { valor: '+1.800', texto: 'commits no app desde junho de 2026' },
    ],
    argumentos: [
      { nome: 'Feito com o próprio dev.kit.', texto: 'Os projetos do produto são planejados, implementados e avaliados nele.' },
      { nome: 'A decisão é sua.', texto: 'Você aprova o plano e faz o merge.' },
      { nome: 'Seu código continua seu.', texto: 'Ele fica na sua máquina e nos seus repositórios.' },
    ],
  },
  projeto: { titulo: 'O projeto', texto: HERO.texto },
  contato: {
    titulo: 'Fale com quem desenvolve',
    texto: 'Os relatos enviados pela sua conta chegam direto a quem faz o dev.kit. Ainda não tem conta? Use o Fale com a gente.',
    acoes: [
      { rotulo: 'Enviar um relato', destino: LINK_DO_RELATO },
      { rotulo: 'Fale com a gente', destino: LINK_DO_CONTATO },
    ] satisfies LinkDoSite[],
  },
};
