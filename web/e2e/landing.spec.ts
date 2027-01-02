import { expect, test, type Page } from '@playwright/test';
import { garantirSenhaDefinitiva } from './admin';
import { NOVA_SENHA } from './ambiente';

/** As seções da landing, na ordem da lista SECOES de conteudo/landing.ts (landing-2, item 1). */
const ORDEM = [
  'inicio', 'por-que-fabrica', 'o-que-recebe', 'beneficios', 'modos', 'como-ajuda', 'plataforma', 'board-web', 'como-funciona', 'recursos',
  'conceitos', 'fabrica', 'catalogo', 'comparativo', 'integracoes', 'seguranca', 'empresas', 'planos', 'contato', 'faq', 'comecar',
];
const TITULO = 'Autonomia de agente, controle de desenvolvedor.';

/** O retângulo de um elemento na viewport (para conferir o primeiro enquadramento). */
const caixa = async (page: Page, seletor: string) => (await page.locator(seletor).first().boundingBox())!;

/**
 * O primeiro enquadramento do landing-2 (propostas home v010 e home-mobile v008): a 1440×900, o vídeo inteiro e o
 * Pausar dentro da tela; a 390×844, o vídeo logo depois do subtítulo e antes dos botões, ainda dentro da tela. Sem
 * transbordo lateral, com o vídeo tocando (sem menos movimento) e o Pausar funcionando.
 */
test('o primeiro enquadramento com o vídeo a 1440×900 e a 390×844, e o Pausar/Reproduzir', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITULO);
  const video = page.locator('#inicio video');
  await expect(video).toHaveCount(1);
  await expect(page.locator('main video')).toHaveCount(1);
  for (const seletor of ['#inicio .video-do-hero .janela', '#inicio .botao-do-video', '#inicio .capitulos-do-video']) {
    const r = await caixa(page, seletor);
    expect(r.y + r.height, seletor).toBeLessThanOrEqual(900);
    expect(r.x + r.width, seletor).toBeLessThanOrEqual(1440);
  }
  await expect(page.locator('#inicio video source[type="video/webm"]')).toHaveAttribute('src', '/midia/vitrine.webm');
  await page.getByRole('button', { name: 'Pausar' }).click();
  await expect(page.getByRole('button', { name: 'Reproduzir' })).toBeVisible();
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.getByRole('button', { name: 'Reproduzir' }).click();
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const subtitulo = await caixa(page, '#inicio .hero-subtitulo');
  const moldura = await caixa(page, '#inicio .video-do-hero .janela');
  const botao = await caixa(page, '#inicio .hero-acoes .cta');
  expect(moldura.y).toBeGreaterThanOrEqual(subtitulo.y + subtitulo.height);
  expect(botao.y).toBeGreaterThanOrEqual(moldura.y + moldura.height);
  expect(moldura.y + moldura.height).toBeLessThanOrEqual(844);
  expect(botao.y + botao.height).toBeLessThanOrEqual(844);
  // A legenda com o Pausar também cabe nos 844 px; a nota e os capítulos não ficam no hero do celular (home-mobile v008).
  const pausar = await caixa(page, '#inicio .botao-do-video');
  expect(pausar.y + pausar.height).toBeLessThanOrEqual(844);
  expect(pausar.y + pausar.height).toBeLessThanOrEqual(botao.y);
  await expect(page.locator('#inicio .hero-nota')).toBeHidden();
  await expect(page.locator('#inicio .capitulos-do-video')).toBeHidden();
});

/**
 * A landing do landing-2 no navegador: o topo com o menu novo, o Testar grátis no lugar do Pedir demonstração, as seções
 * novas e os links dos cartões chegando ao destino, em desktop (1440×1000) e no celular, com o menu pelo botão.
 */
test('a landing do landing-2 em desktop e celular, com os links chegando ao destino', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Seções' });
  await expect(menu.getByRole('listitem')).toHaveText(['Por que o dev.kit', 'Modos de uso', 'Recursos', 'Planos']);
  await expect(menu).not.toContainText('demonstração');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITULO);
  await expect(page.locator('#beneficios .motivos > li')).toHaveCount(7);
  // (ajuste-fluxos, item 1) Os modos com os fluxos de hoje: sete linhas, quatro colunas e a legenda dos cinco tipos.
  await expect(page.locator('#modos table tbody tr')).toHaveCount(7);
  await expect(page.locator('#modos table thead th')).toHaveText(['Duração', 'Modo', 'Tipo de fluxo', 'Quando usar']);
  await expect(page.getByRole('list', { name: 'Os tipos de fluxo' }).getByRole('listitem')).toHaveCount(5);
  await expect(page.locator('#plataforma .secao-rotulo')).toHaveText('Recursos do devkit.chat');
  await expect(page.locator('main')).not.toContainText('dev.kit.page');
  await expect(page.locator('#recursos li[id^="recurso-"]')).toHaveCount(7);
  const plataforma = page.locator('#plataforma');
  await expect(plataforma.locator('h3')).toContainText(['Projetos e Remote control', 'Design e avaliação', 'Catálogo e contexto']);
  await page.locator('#inicio').getByRole('link', { name: 'Por que o dev.kit' }).click();
  await expect(page).toHaveURL(/#beneficios$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Por que o dev.kit' })).toBeInViewport();

  // Cada link dos cartões chega a um destino que existe: as duas âncoras da página e a vitrine pública do catálogo.
  await plataforma.getByRole('link', { name: 'Conhecer os recursos' }).click();
  await expect(page).toHaveURL(/#board-web$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Projetos, decisões e conversa no navegador' })).toBeInViewport();
  await plataforma.getByRole('link', { name: 'Como funciona o Design' }).click();
  await expect(page).toHaveURL(/#recurso-design$/);
  await expect(page.locator('#titulo-recurso-design')).toBeInViewport();
  await plataforma.getByRole('link', { name: 'Explorar o catálogo' }).click();
  await expect(page).toHaveURL(/\/catalogo$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Catálogo do dev.kit');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITULO);
  // O Remote control (o Board do site renomeado) pede login: o Entrar dele cai no login, sem prometer o recurso sem a conta.
  await page.locator('#board-web').getByRole('link', { name: 'Entrar no Remote control' }).click();
  await expect(page).toHaveURL(/\/login$/);

  // O celular: o menu abre pelo botão, e a página cabe na largura.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // (ajuste-fluxos, item 1) No celular cada modo é uma linha empilhada: o tipo abaixo do modo, e nada passa da largura.
  const linhasDosModos = await page.locator('#modos table tbody tr').evaluateAll((linhas) => linhas.map((linha) => {
    const caixaDe = (el: Element) => el.getBoundingClientRect();
    const modo = caixaDe(linha.querySelector('th')!);
    const tipo = caixaDe(linha.querySelector('td.tipo-do-fluxo')!);
    return { modoFim: modo.bottom, tipoTopo: tipo.top, direita: Math.max(...[...linha.children].map((c) => caixaDe(c).right)) };
  }));
  expect(linhasDosModos).toHaveLength(7);
  for (const l of linhasDosModos) {
    expect(l.tipoTopo).toBeGreaterThanOrEqual(l.modoFim - 1);
    expect(l.direita).toBeLessThanOrEqual(390);
  }
  await page.getByRole('button', { name: 'Abrir o menu' }).click();
  await expect(menu.getByRole('link', { name: 'Planos' })).toBeVisible();
  await menu.getByRole('link', { name: 'Planos' }).click();
  await expect(page).toHaveURL(/#planos$/);
});

/** A home inteira nas quatro combinações da entrega: desktop e celular, com a preferência clara e a escura do sistema. */
test('a home do landing-2 em desktop e celular, nas preferências clara e escura, só com o vídeo do hero', async ({ page }) => {
  for (const [tela, largura, altura] of [['desktop', 1440, 900], ['celular', 390, 844]] as const) {
    for (const tema of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: largura, height: altura });
      await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' });
      await page.goto('/');
      // Os sete recursos em cartões, sem mídia; com menos movimento, o vídeo do hero é o pôster parado.
      await expect(page.locator('#recursos li[id^="recurso-"]')).toHaveCount(7);
      await expect(page.locator('#recursos video, #recursos img, #recursos .janela')).toHaveCount(0);
      await expect(page.locator('#inicio img[src="/midia/vitrine.jpg"]')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
      await page.screenshot({ path: `test-results/capturas/16-home-${tela}-${tema === 'light' ? 'claro' : 'escuro'}.png`, fullPage: true });
    }
  }
});

test('landing → seções da proposta → Fale com a gente → o admin vê e exclui no dashboard', async ({ page, request }) => {
  const nome = `Visitante E2E ${Date.now()}`;

  // 1. A landing de venda, na ordem do landing-2.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITULO);
  await expect(page.locator('main > section')).toHaveCount(ORDEM.length);
  expect(await page.locator('main > section').evaluateAll((secoes) => secoes.map((s) => s.id))).toEqual(ORDEM);
  await expect(page.locator('#inicio')).toContainText('Fábrica de software agêntica · .NET e React/Angular');
  await expect(page.locator('#como-funciona ol > li')).toHaveCount(7);
  await expect(page.locator('#como-funciona video')).toHaveCount(0);
  // NEGATIVO: a demonstração saiu do topo, do hero e da chamada final.
  for (const parte of ['header.topo', '#inicio', '#comecar']) await expect(page.locator(parte)).not.toContainText(/demonstração/i);
  await expect(page.locator('body')).not.toContainText(/dashboard/i);
  // A API do e2e não tem REPO_KEY: o Testar grátis fica desabilitado e o hero diz por quê, sem quebrar a página.
  await expect(page.locator('#inicio')).toContainText('Download indisponível no momento.');
  await expect(page.locator('#inicio').getByRole('button', { name: 'Testar grátis por 14 dias' })).toBeDisabled();
  await page.screenshot({ path: 'test-results/capturas/10-landing.png', fullPage: true });

  // 1b. (US #381) O rodapé chega ao comparativo e às empresas.
  await page.getByRole('navigation', { name: 'Rodapé' }).getByRole('link', { name: 'Comparativo' }).click();
  await expect(page).toHaveURL(/#comparativo$/);
  await expect(page.locator('#comparativo table')).toBeVisible();
  await page.locator('#comparativo').screenshot({ path: 'test-results/capturas/13-comparativo.png' });
  await page.getByRole('navigation', { name: 'Rodapé' }).getByRole('link', { name: 'Empresas' }).click();
  await expect(page).toHaveURL(/#empresas$/);
  await page.locator('#empresas').screenshot({ path: 'test-results/capturas/14-para-empresas.png' });
  await page.locator('#como-funciona').screenshot({ path: 'test-results/capturas/15-como-funciona.png' });
  await page.locator('#recursos').screenshot({ path: 'test-results/capturas/17-recursos.png' });

  // 1c. Os conceitos (agente, skill e rule, cada um com o exemplo) e a fábrica agêntica com o time agêntico — pelo rodapé
  // desde a proposta ajustes-2-landing v1, que deixou o topo com quatro itens.
  await page.getByRole('navigation', { name: 'Rodapé' }).getByRole('link', { name: 'Conceitos' }).click();
  await expect(page).toHaveURL(/#conceitos$/);
  await expect(page.locator('#conceitos article')).toHaveCount(3);
  await expect(page.locator('#conceito-skill pre')).toContainText('name: compilar-angular');
  await page.locator('#conceitos').screenshot({ path: 'test-results/capturas/18-conceitos.png' });
  await page.getByRole('navigation', { name: 'Rodapé' }).getByRole('link', { name: 'Fábrica agêntica' }).click();
  await expect(page).toHaveURL(/#fabrica$/);
  await expect(page.getByRole('list', { name: 'Estações da fábrica' }).getByRole('listitem')).toHaveCount(6);
  await page.locator('#fabrica').screenshot({ path: 'test-results/capturas/19-fabrica-agentica.png' });
  await page.goto('/');

  // 2. O plano para empresas leva ao Fale com a gente, e o formulário (o mesmo) valida antes de enviar.
  await page.locator('#planos').getByRole('link', { name: 'Fale com a gente' }).click();
  await expect(page).toHaveURL(/#contato$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Fale com a gente' })).toBeInViewport();
  const formulario = page.getByRole('form', { name: 'Pedido de demonstração' });
  await formulario.getByRole('button', { name: 'Quero uma demonstração' }).click();
  await expect(formulario.getByText('Informe o seu nome.')).toBeVisible();

  // 3. O pedido válido grava pela API pública.
  await formulario.getByLabel('Nome', { exact: true }).fill(nome);
  await formulario.getByLabel('E-mail', { exact: true }).fill('visitante.e2e@empresa.com.br');
  await formulario.getByLabel(/^Empresa/).fill('Empresa E2E');
  await formulario.getByLabel(/O que você quer ver/).fill('Quero ver o fluxo com avaliadores.');
  await formulario.getByRole('checkbox').check();
  await formulario.getByRole('button', { name: 'Quero uma demonstração' }).click();
  await expect(page.getByRole('heading', { name: 'Pedido recebido!' })).toBeVisible();
  await page.locator('#contato').screenshot({ path: 'test-results/capturas/11-pedido-enviado.png' });

  // 4. Logado como admin, o pedido aparece no dashboard e é excluído (eliminação a pedido do titular).
  await garantirSenhaDefinitiva(request);
  await page.getByRole('link', { name: 'Entrar' }).first().click();
  await page.getByLabel('Login').fill('admin');
  await page.getByLabel('Senha').fill(NOVA_SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  const pedidos = page.getByRole('region', { name: 'Pedidos de demonstração', exact: true });
  await expect(pedidos.getByText(nome)).toBeVisible();
  await expect(pedidos.getByRole('link', { name: 'visitante.e2e@empresa.com.br' })).toBeVisible();
  await pedidos.screenshot({ path: 'test-results/capturas/12-pedidos-no-dashboard.png' });

  page.once('dialog', (dialogo) => void dialogo.accept());
  await pedidos.getByRole('button', { name: `Excluir o pedido de ${nome}` }).click();
  await expect(pedidos.getByText(nome)).toHaveCount(0);
});
