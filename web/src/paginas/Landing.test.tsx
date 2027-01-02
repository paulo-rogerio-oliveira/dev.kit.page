import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import {
  BOARD_WEB, CATALOGO, COMO_AJUDA, COMPARATIVO, CONCEITOS, CONTEXTO, FABRICA, MODOS, MOTIVOS, O_QUE_RECEBE, PASSOS, PLANOS, PLATAFORMA, PRODUTOS_COMPARADOS,
  RECURSOS, SECOES, VIDEO_DO_HERO,
} from '../conteudo/landing';
import { podeAbrir } from '../navegacao';
import { entregues, navegador, observadores } from '../testes/navegador';
import { renderizar } from '../testes/renderizar';
import { API, downloads, escritas, precosDosPlanos, servidor, tokenDoDev, tokenDoDevBasico, tokenDoGestor, tokenValido } from '../testes/servidor';

/** As rotas públicas a que a landing leva, e as que pedem login (o rótulo do link diz isso). As duas listas são do App. */
const ROTAS_PUBLICAS = ['/', '/login', '/catalogo', '/comprar'];
const ROTAS_COM_LOGIN = ['/remote-control'];
/** O teste grátis é um BOTÃO desde o new-direction (item 8): o zip exige o login, e um link direto não levaria o token. */
const dialogo = () => screen.getByRole('dialog', { name: 'Baixar o dev.kit' });

const hero = () => screen.getByRole('region', { name: 'Autonomia de agente, controle de desenvolvedor.' });
const cabecalho = () => screen.getByRole('navigation', { name: 'Seções' });
const chamadaFinal = () => screen.getByRole('region', { name: 'Comece com uma pergunta ao Orquestrador. Termine com o projeto entregue.' });

describe('Landing (landing-2, item 1)', () => {
  it('abre sem login com as seções na ordem das propostas: o hero, o argumento novo, as preservadas e a chamada final', () => {
    const { container } = renderizar('/');

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Autonomia de agente, controle de desenvolvedor.');
    const ordem = [...container.querySelectorAll('main > section')].map((s) => s.id);
    expect(ordem).toEqual(SECOES.map((s) => s.id));
    expect(ordem.slice(0, 6)).toEqual(['inicio', 'por-que-fabrica', 'o-que-recebe', 'beneficios', 'modos', 'como-ajuda']);
    expect(ordem.at(-1)).toBe('comecar');
  });

  it('o cabeçalho: Por que o dev.kit, Modos de uso, Recursos e Planos, com Entrar e Testar grátis — sem Pedir demonstração', async () => {
    renderizar('/');

    expect(within(cabecalho()).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Por que o dev.kit', 'Modos de uso', 'Recursos', 'Planos']);
    for (const [nome, href] of [['Por que o dev.kit', '#beneficios'], ['Modos de uso', '#modos'], ['Recursos', '#recursos'], ['Planos', '#planos']])
      expect(within(cabecalho()).getByRole('link', { name: nome })).toHaveAttribute('href', href);
    expect(within(cabecalho()).getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
    const testar = await within(cabecalho()).findByRole('button', { name: 'Testar grátis' });
    await waitFor(() => expect(testar).toBeEnabled());
    expect(testar).toHaveClass('botao-primario');
    expect(cabecalho()).not.toHaveTextContent(/demonstração/i);
  });

  it('o hero: o rótulo, o título com o destaque, o subtítulo, Testar grátis por 14 dias (o download), Por que o dev.kit e a nota — sem demonstração', async () => {
    renderizar('/');

    expect(hero().querySelector('.secao-rotulo')).toHaveTextContent('Fábrica de software agêntica · .NET e React/Angular');
    expect(hero().querySelector('h1 .destaque')).toHaveTextContent(/^controle de desenvolvedor\.$/);
    expect(hero()).toHaveTextContent('Ele planeja, implementa, avalia e integra com Claude e Codex, e devolve o controle a você quando precisar.');
    const testar = await within(hero()).findByRole('button', { name: 'Testar grátis por 14 dias' });
    await waitFor(() => expect(testar).toBeEnabled());
    expect(testar).toHaveClass('botao-primario');
    expect(testar).toHaveTextContent('Testar grátis por 14 dias →');
    expect(within(hero()).getByRole('link', { name: 'Por que o dev.kit' })).toHaveAttribute('href', '#beneficios');
    expect(hero()).toHaveTextContent('App para Windows. Comece com uma pergunta ao Orquestrador.');
    // NEGATIVO: nem a chamada de demonstração nem a amostra antiga.
    expect(hero()).not.toHaveTextContent(/demonstração/i);
    expect(within(hero()).queryByRole('complementary')).toBeNull();
  });

  it('o vídeo do hero: a moldura clara, a legenda abaixo dele, o botão Pausar e os seis capítulos em texto', () => {
    renderizar('/');

    const figura = hero().querySelector('figure.video-do-hero')!;
    const moldura = figura.querySelector('.janela')!;
    expect(moldura).not.toHaveClass('janela-escura');
    expect(moldura.querySelector('.janela-barra')).toHaveTextContent(VIDEO_DO_HERO.janela);
    const video = moldura.querySelector('video')!;
    expect(video).toHaveAttribute('poster', '/midia/vitrine.jpg');
    expect(video).toHaveAccessibleName(VIDEO_DO_HERO.midia.alt);
    expect(video.muted).toBe(true);
    expect(video).toHaveAttribute('loop');
    // A legenda é da página (figcaption), e não por cima do vídeo.
    expect(figura.querySelector('figcaption')).toHaveTextContent('Do projeto criado ao projeto entregue · cerca de 55 s, sem som');
    expect(within(figura as HTMLElement).getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
    const capitulos = within(hero()).getByRole('list', { name: 'Capítulos do vídeo' });
    expect(within(capitulos).getAllByRole('listitem').map((c) => c.textContent)).toEqual(VIDEO_DO_HERO.capitulos.map((c, i) => `${i + 1}${c}`));
  });

  it('o Pausar pausa o loop e vira Reproduzir; o Reproduzir o retoma', async () => {
    renderizar('/');
    const usuario = userEvent.setup();
    const video = hero().querySelector('video')!;
    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    vi.mocked(HTMLMediaElement.prototype.play).mockClear();

    await usuario.click(within(hero()).getByRole('button', { name: 'Pausar' }));
    expect(video.pause).toHaveBeenCalled();
    expect(video).not.toHaveAttribute('autoplay');
    const reproduzir = within(hero()).getByRole('button', { name: 'Reproduzir' });

    await usuario.click(reproduzir);
    expect(video.play).toHaveBeenCalled();
    expect(within(hero()).getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
  });

  it('com menos movimento fica o pôster parado, sem vídeo e sem o botão; o vídeo só carrega as fontes quando chega à tela', () => {
    navegador.menosMovimento = true;
    const { unmount } = renderizar('/');
    expect(hero().querySelector('video')).toBeNull();
    expect(within(hero()).getByRole('img', { name: VIDEO_DO_HERO.midia.alt })).toHaveAttribute('src', '/midia/vitrine.jpg');
    expect(within(hero()).queryByRole('button', { name: /Pausar|Reproduzir/ })).toBeNull();
    unmount();

    navegador.menosMovimento = false;
    navegador.visivelNaHora = false;
    renderizar('/');
    expect(hero().querySelectorAll('source')).toHaveLength(0);
    act(() => observadores.at(-1)!.entrar());
    expect([...hero().querySelectorAll('source')].map((s) => s.getAttribute('src'))).toEqual(['/midia/vitrine.webm', '/midia/vitrine.mp4']);
  });

  it('a página tem UM vídeo só, o do hero: nenhuma mídia nos recursos, nenhum GIF', () => {
    const { container } = renderizar('/');

    expect(container.querySelectorAll('main video')).toHaveLength(1);
    expect(hero().querySelectorAll('video')).toHaveLength(1);
    expect(container.querySelector('img[src$=".gif"]')).toBeNull();
    expect(screen.getByRole('region', { name: 'Cada recurso em detalhe' }).querySelector('video, img, .janela')).toBeNull();
  });

  it('por que uma fábrica: o pitch e os cartões O que é e Para quem', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: 'Agentes de IA já escrevem código. O difícil é confiar no resultado sem vigiar cada passo.' });
    expect(secao.querySelector('.secao-rotulo')).toHaveTextContent('Por que uma fábrica');
    expect(secao).toHaveTextContent('O dev.kit organiza esse trabalho como uma fábrica.');
    expect(within(secao).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['O que é', 'Para quem']);
  });

  it('o que você recebe: os oito itens da definição', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: 'O que você recebe' });
    expect(within(secao).getAllByRole('listitem').map((l) => l.textContent)).toEqual(O_QUE_RECEBE.itens);
  });

  it('por que o dev.kit: os sete motivos numerados, no lugar dos três cartões', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: 'Por que o dev.kit' });
    expect(secao).toHaveAttribute('id', 'beneficios');
    expect(within(secao).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(MOTIVOS.itens.map((m) => m.titulo));
    expect([...secao.querySelectorAll('.motivo-numero')].map((n) => n.textContent)).toEqual(['01', '02', '03', '04', '05', '06', '07']);
  });

  it('os modos de uso (ajuste-fluxos, item 1): a tabela com as quatro colunas, o tipo de cada modo, a régua e a legenda dos cinco tipos', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: 'Um modo para cada duração de trabalho' });
    const tabela = within(secao).getByRole('table');
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Duração', 'Modo', 'Tipo de fluxo', 'Quando usar']);
    expect(within(tabela).getAllByRole('rowheader').map((c) => c.textContent)).toEqual([
      'Orquestrador', 'Tarefa conduzida', 'Tarefa simples', 'Tela com aprovação', 'Tarefa avaliada', 'Tela avaliada', 'Projetos',
    ]);
    // Cada linha: a duração, o modo, o tipo (a 3ª coluna, na ordem do DOM — no celular ele fica abaixo do modo) e quando usar.
    const linhas = within(tabela).getAllByRole('row').slice(1);
    expect(linhas.map((l) => within(l).getAllByRole('cell').length)).toEqual(MODOS.linhas.map(() => 3));
    expect(linhas.map((l) => [...l.children].map((c) => c.textContent))).toEqual(MODOS.linhas.map((m) => [m.duracao, m.modo, m.tipo, m.quando]));
    expect([...tabela.querySelectorAll('td.tipo-do-fluxo')].map((c) => c.textContent)).toEqual(MODOS.linhas.map((l) => l.tipo));
    expect(secao).toHaveTextContent('Cada modo abre um fluxo do catálogo, e o tipo do fluxo diz como ele termina.');
    expect(secao.querySelector('.regua-de-autonomia')).toHaveTextContent('0% de autonomia100% de autonomia');
    // A legenda dos tipos vem logo abaixo da régua, numa lista com rótulo acessível.
    const legenda = within(secao).getByRole('list', { name: 'Os tipos de fluxo' });
    expect(secao.querySelector('.regua-de-autonomia')!.nextElementSibling).toBe(legenda);
    expect(within(legenda).getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      'Simples: executa e termina, sem nota.',
      'Entrega independente: uma entrega fora de projeto, no branch da task.',
      'Especializado: tem um portão seu no caminho: a aprovação da proposta.',
      'Item de projeto: integra no branch do projeto.',
      'Finalização de projeto: fecha o projeto uma única vez.',
    ]);
  });

  it('como ajuda: o texto e os cartões Harnesses suportados (Codex, Claude e você) e dev.kit e backlog (Azure Boards opcional)', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: 'Como ajuda' });
    expect(secao).toHaveTextContent(COMO_AJUDA.texto);
    const harnesses = within(secao).getByRole('article', { name: 'Harnesses suportados' });
    expect(within(within(harnesses).getByRole('list')).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Codex', 'Claude', 'Você']);
    const backlog = within(secao).getByRole('article', { name: 'dev.kit e backlog' });
    expect(backlog).toHaveTextContent('Azure Boards opcional');
  });

  it('os recursos em cartões (home-recursos v003): número, título, texto e marcadores, sem abas nem selo novo', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: 'Cada recurso em detalhe' });
    expect(secao).toHaveTextContent('O vídeo do topo mostra um projeto inteiro; aqui está o que cada parte do dev.kit faz.');
    expect(within(secao).queryByRole('navigation')).toBeNull();
    expect(secao.querySelector('.recurso-novo')).toBeNull();
    for (const recurso of RECURSOS) {
      const cartao = within(secao).getByRole('listitem', { name: recurso.titulo });
      expect(cartao).toHaveAttribute('id', `recurso-${recurso.id}`);
      expect(cartao.querySelector('.recurso-numero')).toHaveTextContent(recurso.numero);
      expect(within(cartao).getAllByRole('listitem').map((l) => l.textContent)).toEqual(recurso.marcadores);
    }
  });

  it('a chamada final: Testar grátis por 14 dias (o download) e Ver os planos — sem demonstração', async () => {
    renderizar('/');

    expect(chamadaFinal().querySelector('h2 .destaque')).toHaveTextContent(/^Termine com o projeto entregue\.$/);
    const testar = await within(chamadaFinal()).findByRole('button', { name: 'Testar grátis por 14 dias' });
    await waitFor(() => expect(testar).toBeEnabled());
    expect(within(chamadaFinal()).getByRole('link', { name: 'Ver os planos' })).toHaveAttribute('href', '#planos');
    expect(chamadaFinal()).not.toHaveTextContent(/demonstração/i);
  });

  it('o Fale com a gente, para empresas: o mesmo formulário, alcançado pelo plano para empresas, pela seção Empresas e pelo rodapé', () => {
    const { container } = renderizar('/');

    const contato = screen.getByRole('region', { name: 'Fale com a gente' });
    expect(contato).toHaveAttribute('id', 'contato');
    expect(contato.querySelector('.secao-rotulo')).toHaveTextContent('Para empresas');
    expect(within(contato).getByRole('form', { name: 'Pedido de demonstração' })).toBeInTheDocument();
    const planoEmpresas = screen.getByRole('listitem', { name: 'Empresas' });
    expect(within(planoEmpresas).getByRole('link', { name: 'Fale com a gente' })).toHaveAttribute('href', '#contato');
    expect(within(screen.getByRole('region', { name: 'Para empresas' })).getByRole('link', { name: 'Fale com a gente' })).toHaveAttribute('href', '#contato');
    const rodape = within(container.querySelector('footer')!).getByRole('navigation', { name: 'Rodapé' });
    expect(within(rodape).getByRole('link', { name: 'Fale com a gente' })).toHaveAttribute('href', '#contato');
  });

  it('NEGATIVO: nenhuma chamada de demonstração fora do Fale com a gente, nenhuma frase do argumento antigo', () => {
    const { container } = renderizar('/');

    const contato = container.querySelector('#contato')!;
    const foraDoContato = [...container.querySelectorAll('header, main > section, footer')].filter((s) => s !== contato);
    for (const parte of foraDoContato) expect(parte, parte.id || parte.tagName).not.toHaveTextContent(/demonstração/i);
    for (const antiga of ['Planeje, acompanhe e entregue', 'agentes de código', 'Do work item à Pull Request', 'Veja o dev.kit numa task do seu time', 'Kiro', 'Kimi', 'GLM'])
      expect(container, antiga).not.toHaveTextContent(antiga);
  });

  it('NEGATIVO (ajuste-fluxos): a página renderizada não diz dev.kit.page, os nomes antigos dos fluxos, a tarefa avulsa, a pré-execução nem o "roda pelo Board"', () => {
    const { container } = renderizar('/');

    for (const antiga of [/dev\.kit\.page/, /Fluxo simples/i, /tarefa avulsa/i, /pré-execução/i, /roda pelo Board/i, /Executar com (o )?agente/i])
      expect(container, String(antiga)).not.toHaveTextContent(antiga);
    expect(document.title).not.toContain('dev.kit.page');
    expect(within(screen.getByRole('region', { name: BOARD_WEB.titulo })).getByText(BOARD_WEB.subtitulo)).toHaveTextContent('o devkit.chat mostra');
  });

  it('todo link da landing leva a uma âncora que existe ou a uma rota do site; nenhum leva ao zip (que exige o login)', async () => {
    const { container } = renderizar('/');
    // O download só habilita depois da versão: esperando por ele, o teste confere a página já completa.
    await waitFor(() => expect(within(hero()).getByRole('button', { name: 'Testar grátis por 14 dias' })).toBeEnabled());

    const links = [...container.querySelectorAll<HTMLAnchorElement>('a[href]')];
    // Menos links que antes do landing-2: as abas 01–07 dos recursos saíram com as mídias.
    expect(links.length).toBeGreaterThan(30);
    const externos: string[] = [];
    for (const link of links) {
      const href = link.getAttribute('href')!;
      if (href.startsWith('#')) expect(document.getElementById(href.slice(1)), `${link.textContent} → ${href}`).not.toBeNull();
      else if (href.startsWith('/')) expect([...ROTAS_PUBLICAS, ...ROTAS_COM_LOGIN], `${link.textContent} → ${href}`).toContain(href);
      else externos.push(href);
      if (ROTAS_COM_LOGIN.includes(href)) expect(link).toHaveTextContent(/^Entrar/);
    }
    // NEGATIVO (new-direction, item 8): nenhum link anônimo para o zip — o endereço sem o token receberia 401.
    expect(externos).toEqual([]);
    expect(container.querySelector('a[href*="/api/versoes/"]')).toBeNull();
    // O pular para o conteúdo usa a âncora do site: o FocoDaRota dá ao <main> o id conteudo-principal.
    expect(screen.getByRole('link', { name: 'Pular para o conteúdo' })).toHaveAttribute('href', '#conteudo-principal');
    expect(container.querySelector('main')).toHaveAttribute('id', 'conteudo-principal');
  });

  it('o rodapé leva a toda seção fora do menu e ao login, e não explica o dashboard', () => {
    const { container } = renderizar('/');

    const rodape = within(container.querySelector('footer')!).getByRole('navigation', { name: 'Rodapé' });
    expect(within(rodape).getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Por que uma fábrica', 'O que você recebe', 'Como ajuda', 'Plataforma', 'Remote control', 'Como funciona', 'Conceitos', 'Fábrica agêntica', 'Catálogo',
      'Comparativo', 'Integrações', 'Segurança', 'Empresas', 'Fale com a gente', 'Perguntas', 'Entrar',
    ]);
    expect(container.querySelector('footer')).toHaveTextContent('desenvolvido por Paulo Rogério');
    expect(container).not.toHaveTextContent(/dashboard/i);
  });

  it('na tela estreita o menu abre pelo botão e fecha ao escolher a seção', async () => {
    renderizar('/');
    const usuario = userEvent.setup();

    const botao = screen.getByRole('button', { name: 'Abrir o menu' });
    expect(botao).toHaveAttribute('aria-expanded', 'false');
    await usuario.click(botao);
    expect(screen.getByRole('button', { name: 'Fechar o menu' })).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('menu-da-landing')).toHaveClass('menu-aberto');
    await usuario.click(within(cabecalho()).getByRole('link', { name: 'Modos de uso' }));
    expect(screen.getByRole('button', { name: 'Abrir o menu' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('os recursos do devkit.chat: os três cartões com o link da proposta e as quatro peças', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: 'O projeto continua com você, onde estiver.' });
    expect(secao.querySelector('.secao-rotulo')).toHaveTextContent('Recursos do devkit.chat');
    for (const cartao of PLATAFORMA.cartoes) {
      const item = within(secao).getByRole('heading', { level: 3, name: cartao.titulo }).closest('li')!;
      expect(within(item).getByRole('link', { name: cartao.link.rotulo })).toHaveAttribute('href', cartao.link.destino);
    }
    const pecas = within(secao).getByRole('list', { name: 'Desktop, serviço, devcli e Remote control' });
    expect(within(pecas).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['App desktop', 'Serviço do Windows', 'devcli', 'Remote control']);
  });

  it('o Remote control (o Board do site renomeado) mostra a etiqueta do que cada recurso exige, as condições e as chamadas Entrar e Ver os planos', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: BOARD_WEB.titulo });
    const cartoes = within(within(secao).getByRole('list', { name: 'Recursos do Remote control' })).getAllByRole('listitem');
    expect(cartoes.map((c) => [c.querySelector('h3')!.textContent, c.querySelector('.requisito')!.textContent])).toEqual(
      BOARD_WEB.recursos.map((r) => [r.titulo, BOARD_WEB.requisitos[r.requisito]]),
    );
    expect(within(secao).getByRole('link', { name: 'Entrar no Remote control' })).toHaveAttribute('href', '/remote-control');
    expect(within(secao).getByRole('link', { name: 'Ver os planos' })).toHaveAttribute('href', '#planos');
  });

  it('o Entrar no Remote control, sem sessão, cai no login: a landing não promete o Remote control sem a conta', async () => {
    renderizar('/');
    await userEvent.click(within(screen.getByRole('region', { name: BOARD_WEB.titulo })).getByRole('link', { name: 'Entrar no Remote control' }));
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('o Explorar o catálogo leva à vitrine pública do catálogo, sem login', async () => {
    renderizar('/');
    await userEvent.click(screen.getByRole('link', { name: 'Explorar o catálogo' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Catálogo do dev.kit' })).toBeInTheDocument();
  });

  it('os recursos do Remote control moram em rotas que todo papel logado abre (o plano decide o conteúdo), e Repositórios e convenções é do gestor', () => {
    for (const sessao of [tokenDoDev(), tokenDoGestor(), tokenValido()])
      for (const { rota, titulo } of BOARD_WEB.recursos) expect(podeAbrir(sessao, rota), `${sessao.papel} → ${titulo} (${rota})`).toBe(true);
    expect(podeAbrir(tokenDoDev(), '/empresa/conhecimento')).toBe(false);
    expect(podeAbrir(tokenDoGestor(), '/empresa/conhecimento')).toBe(true);
    expect(podeAbrir(tokenValido(), '/empresa/conhecimento')).toBe(false);
  });

  it('o como funciona vai do pedido à Pull Request, em sete etapas, sem vídeo', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: 'Do pedido à Pull Request, em sete etapas' });
    const etapas = within(secao).getAllByRole('listitem');
    expect(etapas.map((e) => e.querySelector('h3')!.textContent)).toEqual(PASSOS.map((p) => p.titulo));
    expect(secao.querySelector('video, img')).toBeNull();
  });

  it('a tabela comparativa tem a legenda, os cabeçalhos dos produtos e uma linha por recurso', () => {
    renderizar('/');

    const tabela = within(screen.getByRole('region', { name: 'dev.kit e as alternativas' })).getByRole('table');
    expect(within(tabela).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Recurso', ...PRODUTOS_COMPARADOS.map((p) => p.nome)]);
    expect(within(tabela).getAllByRole('rowheader').map((c) => c.textContent)).toEqual(COMPARATIVO.map((l) => l.recurso));
  });

  it('os conceitos explicam agente, skill e rule, cada um com o exemplo no formato do arquivo', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: CONCEITOS.titulo });
    for (const conceito of CONCEITOS.itens) {
      const artigo = within(secao).getByRole('article', { name: conceito.titulo });
      expect(within(artigo).getByRole('figure').querySelector('pre code')!.textContent).toBe(conceito.exemplo.codigo);
    }
  });

  it('a fábrica agêntica tem as estações em ordem e o time agêntico os papéis', () => {
    renderizar('/');

    const secao = screen.getByRole('region', { name: FABRICA.titulo });
    const estacoes = within(within(secao).getByRole('article', { name: 'Fábrica agêntica' })).getByRole('list', { name: 'Estações da fábrica' });
    expect(within(estacoes).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Planejar', 'Implementar', 'Verificar', 'Avaliar', 'Arbitrar', 'Entregar']);
  });

  it('a seção Catálogo e contexto explica a atualização sozinha, o contexto do time e leva à vitrine', () => {
    renderizar('/');

    const catalogo = screen.getByRole('region', { name: CATALOGO.titulo });
    const contexto = within(catalogo).getByRole('list', { name: CONTEXTO.titulo });
    expect(within(contexto).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(CONTEXTO.itens.map((i) => i.titulo));
    expect(within(catalogo).getByRole('link', { name: 'Ver o catálogo completo' })).toHaveAttribute('href', '/catalogo');
  });

  it('a seção Planos tem o teste grátis, a assinatura individual e o plano para empresas', () => {
    renderizar('/');

    const planos = screen.getByRole('region', { name: 'Planos' });
    expect(within(planos).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(PLANOS.map((p) => p.nome));
    expect(within(planos).getByRole('link', { name: 'Assinar o individual' })).toHaveAttribute('href', '/comprar');
  });

  it('(projeto sync) a seção Planos mostra o Básico e o Pro com os preços lidos de /api/planos/precos', async () => {
    renderizar('/');

    const precos = within(screen.getByRole('region', { name: 'Planos' })).getByLabelText('Planos da assinatura individual');
    expect(await within(precos).findByText('R$ 79/mês ou R$ 790/ano')).toBeInTheDocument();
    expect(within(precos).getByText('R$ 39/mês ou R$ 390/ano')).toBeInTheDocument();
    expect(within(precos).getByText('Básico')).toBeInTheDocument();
    expect(within(precos).getByText('Pro')).toBeInTheDocument();
  });

  it('(bugs-v9, item 3) o plano que o admin tirou da venda some da seção Planos; o outro fica com o preço', async () => {
    servidor.use(http.get(`${API}/api/planos/precos`, () => HttpResponse.json({ precos: precosDosPlanos, aVenda: ['basico'] })));
    renderizar('/');

    const precos = within(screen.getByRole('region', { name: 'Planos' })).getByLabelText('Planos da assinatura individual');
    expect(await within(precos).findByText('R$ 39/mês ou R$ 390/ano')).toBeInTheDocument();
    await vi.waitFor(() => expect(within(precos).queryByText('Pro')).not.toBeInTheDocument());
    expect(within(precos).queryByText('Projetos e Design sincronizados e o Remote control.')).not.toBeInTheDocument();
    expect(precos).not.toHaveTextContent('R$ 79');
    expect(within(precos).getByText('Básico')).toBeInTheDocument();
  });

  it('(projeto sync) NEGATIVO: sem resposta da API de preços, a seção mostra os planos sem valor — nenhum preço inventado', async () => {
    let pediu = false;
    servidor.use(http.get(`${API}/api/planos/precos`, () => { pediu = true; return HttpResponse.error(); }));
    renderizar('/');

    const precos = within(screen.getByRole('region', { name: 'Planos' })).getByLabelText('Planos da assinatura individual');
    await vi.waitFor(() => expect(pediu).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(within(precos).getByText('Pro')).toBeInTheDocument();
    expect(within(precos).getByText('Projetos e Design sincronizados e o Remote control.')).toBeInTheDocument();
    expect(precos).not.toHaveTextContent(/R\$/);
  });

  it('o FAQ responde sobre o teste grátis, o Azure Boards opcional, os harnesses e os dados do contato', () => {
    renderizar('/');

    const faq = screen.getByRole('region', { name: 'Perguntas frequentes' });
    for (const pergunta of [
      'Como funciona o teste grátis?', 'Preciso usar o Azure Boards?', 'Quais harnesses ele usa?', 'O que acontece com os dados do contato?',
      'O que eu faço pelo Remote control, longe da máquina?',
    ])
      expect(within(faq).getByText(pergunta)).toBeInTheDocument();
  });

  it('o link de entrar leva ao login', async () => {
    renderizar('/');
    await userEvent.click(screen.getAllByRole('link', { name: 'Entrar' })[0]);
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });
});

describe('o teste grátis é o download do dev.kit com LOGIN (new-direction, item 8; reverte o download anônimo da US #425)', () => {
  const nosPlanos = () => screen.getByRole('group', { name: 'Download do dev.kit: Testar grátis por 14 dias' });
  const pronto = async (nome: string | RegExp = 'Testar grátis por 14 dias') => {
    const botao = await within(hero()).findByRole('button', { name: nome });
    await waitFor(() => expect(botao).toBeEnabled());
    return botao;
  };

  it('nos planos, o Testar grátis traz a versão, a data, o tamanho e o cadastro curto — sem o endereço anônimo para copiar', async () => {
    renderizar('/');

    await waitFor(() => expect(within(nosPlanos()).getByRole('button', { name: 'Testar grátis por 14 dias' })).toBeEnabled());
    expect(nosPlanos()).toHaveTextContent('versão 136 · 09/10/2026 · 50,0 MB · 14 dias grátis · com um cadastro curto');
    expect(nosPlanos()).not.toHaveTextContent(/sem login/i);
    expect(nosPlanos().querySelector('code')).toBeNull();
  });

  it('NEGATIVO: sem login, o Testar grátis NÃO baixa — abre o Baixar o dev.kit no Criar cadastro, e nenhum pedido vai ao zip', async () => {
    renderizar('/');

    await userEvent.click(await pronto());

    expect(dialogo()).toHaveTextContent('O app de teste é protegido: faça um cadastro curto e enviamos o link de download para o seu e-mail.');
    expect(within(dialogo()).getByRole('tab', { name: 'Criar cadastro' })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialogo()).getByRole('tab', { name: 'Já tenho conta · Entrar' })).toHaveAttribute('aria-selected', 'false');
    expect(within(dialogo()).getByLabelText('Nome')).toHaveFocus();
    expect(within(dialogo()).getByLabelText('E-mail')).toBeInTheDocument();
    expect(within(dialogo()).getByRole('checkbox', { name: /Concordo em receber o link e os avisos do teste\. Os dados seguem a política de privacidade \(LGPD\)\./ })).not.toBeChecked();
    expect(dialogo()).toHaveTextContent('14 dias grátis · Windows · o link vale por 24 h');
    expect(downloads).toEqual([]);
    expect(entregues.arquivos).toEqual([]);
  });

  it('o cadastro envia nome, e-mail e o aceite e mostra a confirmação com o e-mail inteiro, o Reenviar com espera e o Trocar o e-mail', async () => {
    const longo = 'maria.fernanda.albuquerque.de.souza@construtora-exemplo-de-obras.com.br';
    renderizar('/');
    await userEvent.click(await pronto());

    await userEvent.type(within(dialogo()).getByLabelText('Nome'), 'Maria Fernanda Albuquerque de Souza');
    await userEvent.type(within(dialogo()).getByLabelText('E-mail'), longo);
    await userEvent.click(within(dialogo()).getByRole('checkbox'));
    await userEvent.click(within(dialogo()).getByRole('button', { name: 'Enviar o link de download' }));

    const confirmacao = await screen.findByRole('dialog', { name: 'Confira o seu e-mail' });
    expect(escritas).toContainEqual({ metodo: 'POST', caminho: '/api/conta/cadastro', corpo: { nome: 'Maria Fernanda Albuquerque de Souza', email: longo, aceite: true, origem: {} } });
    expect(within(confirmacao).getByRole('status')).toHaveTextContent(`O link de download vai para ${longo}`);
    // NEGATIVO: a resposta do cadastro é a mesma quando o envio falha, então a tela não afirma que o e-mail já saiu.
    expect(confirmacao).not.toHaveTextContent(/enviamos/i);
    expect(confirmacao).toHaveTextContent('Abra o e-mail no computador em que vai usar o dev.kit: o link baixa o app de teste e vale por 24 h. Não chegou? Confira o spam.');
    expect(within(confirmacao).getByRole('button', { name: /^Reenviar em 1:00|^Reenviar em 0:5\d/ })).toBeDisabled();

    await userEvent.click(within(confirmacao).getByRole('button', { name: 'Trocar o e-mail' }));
    expect(within(dialogo()).getByLabelText('E-mail')).toHaveValue(longo);
    expect(within(dialogo()).getByRole('tab', { name: 'Criar cadastro' })).toHaveAttribute('aria-selected', 'true');
    expect(downloads).toEqual([]);
  });

  it('a recusa do cadastro (o limite por IP) aparece no diálogo, sem ir à confirmação', async () => {
    renderizar('/');
    await userEvent.click(await pronto());

    await userEvent.type(within(dialogo()).getByLabelText('Nome'), 'Ana');
    await userEvent.type(within(dialogo()).getByLabelText('E-mail'), 'recusado@x.com');
    await userEvent.click(within(dialogo()).getByRole('checkbox'));
    await userEvent.click(within(dialogo()).getByRole('button', { name: 'Enviar o link de download' }));

    expect(await within(dialogo()).findByRole('alert')).toHaveTextContent('Muitos pedidos deste endereço. Tente de novo em um minuto.');
    expect(screen.queryByRole('dialog', { name: 'Confira o seu e-mail' })).toBeNull();
  });

  it('o Já tenho conta · Entrar faz o login de sempre e baixa com o token da sessão', async () => {
    renderizar('/');
    await userEvent.click(await pronto());

    await userEvent.click(within(dialogo()).getByRole('tab', { name: 'Já tenho conta · Entrar' }));
    await userEvent.type(within(dialogo()).getByLabelText('E-mail ou login'), 'ana.dev');
    await userEvent.type(within(dialogo()).getByLabelText('Senha'), 'certa');
    await userEvent.click(within(dialogo()).getByRole('button', { name: 'Entrar e baixar' }));

    await waitFor(() => expect(entregues.arquivos.map((a) => a.nome)).toEqual(['devkit-136.zip']));
    expect(downloads).toEqual([`Bearer ${tokenDoDev().token}`]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('o Esc e o × fecham o diálogo sem baixar', async () => {
    renderizar('/');
    await userEvent.click(await pronto());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.click(within(cabecalho()).getByRole('button', { name: 'Testar grátis' }));
    await userEvent.click(within(dialogo()).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(downloads).toEqual([]);
  });

  it('logado, o topo, o hero, os planos e a chamada final baixam DIRETO, com o token da sessão — sem diálogo', async () => {
    renderizar('/', tokenDoDev());

    const botoes = await screen.findAllByRole('button', { name: /^Testar grátis/ });
    expect(botoes).toHaveLength(4);
    await waitFor(() => expect(botoes[1]).toBeEnabled());
    await userEvent.click(botoes[1]);

    await waitFor(() => expect(entregues.arquivos.map((a) => a.nome)).toEqual(['devkit-136.zip']));
    expect(downloads).toEqual([`Bearer ${tokenDoDev().token}`]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nosPlanos()).not.toHaveTextContent('cadastro curto');
  });

  it('conta de teste logada: os quatro botões enviam o link para o e-mail dela, e nenhum baixa direto', async () => {
    renderizar('/', tokenDoDevBasico());

    const botoes = await screen.findAllByRole('button', { name: /^Enviar o link/ });
    expect(botoes).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /^Testar grátis/ })).toBeNull();
    expect(screen.getByRole('group', { name: /^Download do dev\.kit/ })).toHaveTextContent('o link vai para o e-mail da sua conta');
    await waitFor(() => expect(botoes[1]).toBeEnabled());
    await userEvent.click(botoes[1]);

    const confirmacao = await screen.findByRole('dialog', { name: 'Enviamos o link' });
    expect(within(confirmacao).getByRole('status')).toHaveTextContent('Enviamos o link de download para bia@demo.com. Ele vale 24 horas.');
    expect(within(confirmacao).getByRole('button', { name: /^Reenviar em (1:00|0:5\d)/ })).toBeDisabled();
    expect(escritas).toEqual([{ metodo: 'POST', caminho: '/api/versoes/link', corpo: `Bearer ${tokenDoDevBasico().token}` }]);
    expect(downloads).toEqual([]);

    // O foco volta ao botão que pediu.
    await userEvent.click(within(confirmacao).getAllByRole('button', { name: 'Fechar' })[1]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(botoes[1]).toHaveFocus();
  });

  it('conta de teste com o envio que falhou: a tela diz que o e-mail não saiu, e não afirma o envio', async () => {
    const mensagem = 'O e-mail para bia@demo.com não saiu agora. Vamos tentar de novo em instantes.';
    servidor.use(http.post(`${API}/api/versoes/link`, () => HttpResponse.json({ mensagem, enviado: false }, { status: 202 })));
    renderizar('/', tokenDoDevBasico());

    await userEvent.click(await pronto('Enviar o link para o meu e-mail'));

    const confirmacao = await screen.findByRole('dialog', { name: 'O e-mail ainda não saiu' });
    expect(within(confirmacao).getByRole('status')).toHaveTextContent(mensagem);
    expect(confirmacao).not.toHaveTextContent(/enviamos/i);
  });

  it('conta de teste sem e-mail (409): a recusa da API aparece, sem confirmação', async () => {
    servidor.use(http.post(`${API}/api/versoes/link`, () => HttpResponse.json({ detail: 'A sua conta não tem e-mail para receber o link.' }, { status: 409 })));
    renderizar('/', tokenDoDevBasico());

    await userEvent.click(await pronto('Enviar o link para o meu e-mail'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível enviar o link de download: A sua conta não tem e-mail para receber o link.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('o Entrar com a conta de teste também envia o link, sem tentar o zip', async () => {
    renderizar('/?baixar=1');
    await userEvent.type(await within(dialogo()).findByLabelText('E-mail ou login'), 'bia.demo');
    await userEvent.type(within(dialogo()).getByLabelText('Senha'), 'certa');
    await userEvent.click(within(dialogo()).getByRole('button', { name: 'Entrar e baixar' }));

    expect(await screen.findByRole('dialog', { name: 'Enviamos o link' })).toBeInTheDocument();
    expect(downloads).toEqual([]);
  });

  it('assinante do Básico e usuário de empresa (os dois com empresa no login) baixam direto', async () => {
    renderizar('/', { ...tokenDoDevBasico(), empresa: 'Bia' });

    await userEvent.click(await pronto());

    await waitFor(() => expect(entregues.arquivos.map((a) => a.nome)).toEqual(['devkit-136.zip']));
    expect(escritas).toEqual([]);
  });

  it('a API recusou o download direto (403 teste-pelo-email): vale a regra dela, e o botão passa a enviar o link', async () => {
    servidor.use(http.get(`${API}/api/versoes/:versao/download`, () => HttpResponse.json({ detail: 'O teste é baixado pelo link.', codigo: 'teste-pelo-email' }, { status: 403 })));
    renderizar('/', tokenDoDev());

    await userEvent.click(await pronto());

    expect(await screen.findByRole('dialog', { name: 'Enviamos o link' })).toBeInTheDocument();
    expect(within(hero()).getByRole('button', { name: /^Enviar o link para o meu e-mail/ })).toBeInTheDocument();
    expect(entregues.arquivos).toEqual([]);
  });

  it('teclado: o Tab circula dentro do diálogo, o Shift+Tab volta, e o Esc devolve o foco ao botão que o abriu', async () => {
    renderizar('/');
    const botao = await pronto();
    botao.focus();
    await userEvent.keyboard('{Enter}');

    const fechar = within(dialogo()).getByRole('button', { name: 'Fechar' });
    const enviar = within(dialogo()).getByRole('button', { name: 'Enviar o link de download' });
    expect(within(dialogo()).getByLabelText('Nome')).toHaveFocus();
    enviar.focus();
    await userEvent.tab();
    expect(fechar).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(enviar).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(botao).toHaveFocus();
  });

  it('a página do link inválido (/?baixar=cadastro) abre o diálogo no Criar cadastro', () => {
    renderizar('/?baixar=cadastro');
    expect(within(dialogo()).getByRole('tab', { name: 'Criar cadastro' })).toHaveAttribute('aria-selected', 'true');
  });

  it('a sessão vencida no download (401) encerra a sessão e abre o Entrar com o aviso', async () => {
    servidor.use(http.get(`${API}/api/versoes/:versao/download`, () => new HttpResponse(null, { status: 401 })));
    renderizar('/', tokenDoDev());

    await userEvent.click(await pronto());

    expect(await within(dialogo()).findByRole('status')).toHaveTextContent('A sua sessão venceu: entre de novo para baixar.');
    expect(within(dialogo()).getByRole('tab', { name: 'Já tenho conta · Entrar' })).toHaveAttribute('aria-selected', 'true');
    expect(entregues.arquivos).toEqual([]);
  });

  it('o link do e-mail (/?baixar=1) abre o diálogo no Entrar para quem não está logado', async () => {
    renderizar('/?baixar=1');

    expect(await screen.findByRole('dialog', { name: 'Baixar o dev.kit' })).toBeInTheDocument();
    expect(within(dialogo()).getByRole('tab', { name: 'Já tenho conta · Entrar' })).toHaveAttribute('aria-selected', 'true');
  });

  it('com a atualização indisponível (503), nenhum Testar grátis vira link e a nota do hero diz por quê', async () => {
    servidor.use(http.get(`${API}/api/versoes/ultima`, () => HttpResponse.json({ detail: 'indisponível' }, { status: 503 })));

    renderizar('/');

    expect(await within(hero()).findByText('Download indisponível no momento.')).toBeInTheDocument();
    expect(within(hero()).getByRole('button', { name: 'Testar grátis por 14 dias' })).toBeDisabled();
    expect(within(cabecalho()).getByRole('button', { name: 'Testar grátis' })).toBeDisabled();
    expect(within(chamadaFinal()).getByRole('button', { name: 'Testar grátis por 14 dias' })).toBeDisabled();
    expect(within(nosPlanos()).getByRole('button', { name: 'Testar grátis por 14 dias' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: /^Testar grátis/ })).toBeNull();
  });
});
