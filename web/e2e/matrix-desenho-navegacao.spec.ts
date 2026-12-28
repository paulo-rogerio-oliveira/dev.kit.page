import { expect, test, type Locator, type Page } from '@playwright/test';
import { prepararDesenho } from './matrix-desenho-cenario';

/**
 * (repo-e-matriz · item 5, proposta matriz-desenho v3) O desenho do Board na API real, com dados fictícios: a roda amplia no ponteiro,
 * arrastar o fundo move a área e a porta de impacto liga um cartão a outro pela confirmação Ligar, que grava a relação no mapa.
 * As capturas vão para a pasta de saída do runner (--output), de onde entram na entrega da task.
 */
const DESENHO = '/projetos?slug=chat-recursos&visao=impactos';
const entrar = (page: Page, sessao: unknown) => page.addInitScript(s => sessionStorage.setItem('devkitpage.sessao', JSON.stringify(s)), sessao);
const cartao = (page: Page, nome: string) => page.locator('.mx-desenho-area').getByRole('article', { name: `Impacto ${nome}`, exact: true });
const centro = async (l: Locator) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const rolagem = (page: Page) => page.locator('.mx-desenho-area').evaluate(el => ({ x: el.scrollLeft, y: el.scrollTop }));
/** Um ponto do FUNDO do quadro (sem cartão, rótulo, controle ou confirmação por cima), achado na própria página. */
const fundo = (page: Page) => page.locator('.mx-desenho-area').evaluate(area => {
  const r = area.getBoundingClientRect();
  for (let y = r.top + 40; y < r.bottom - 80; y += 30)
    for (let x = r.right - 40; x > r.left + 40; x -= 30) {
      const el = document.elementFromPoint(x, y);
      if (el && area.contains(el) && !el.closest('.mx-cartao,.mx-desenho-rodape,.mx-seta-rotulo,button,.mx-ligar')) return { x, y };
    }
  throw new Error('Sem fundo livre no quadro.');
});
/** A barra do desenho no topo da janela: a captura mostra a barra, o quadro inteiro e os controles. */
const capturar = async (page: Page, caminho: string) => {
  await page.locator('.mx-desenho-barra').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 12));
  await page.screenshot({ path: caminho });
};

async function abrir(page: Page, request: Parameters<typeof prepararDesenho>[0]) {
  const c = await prepararDesenho(request);
  await entrar(page, c.sessao);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(DESENHO);
  // O primeiro cenário depois da subida da API e da web pode demorar a montar o desenho na máquina carregada: a espera inicial é maior.
  await expect(cartao(page, 'Chat da task')).toHaveCSS('left', '16px', { timeout: 30_000 });
  await expect(page.locator('.mx-desenho-setas path[data-relacao]')).toHaveCount(3);
  await page.locator('.mx-desenho-barra').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 12));
  return c;
}

test('antes: o desenho do Board como está (zoom só por botões, sem porta de impacto)', async ({ page, request }, info) => {
  await abrir(page, request);
  await capturar(page, info.outputPath('antes-desenho-1440.png'));
});

test('depois: roda com zoom no ponteiro, arraste do fundo e a porta de impacto com a confirmação Ligar', async ({ page, request }, info) => {
  await abrir(page, request);
  const area = page.locator('.mx-desenho-area');
  // Os controles ficam sobre o quadro, com a dica de navegação.
  await expect(page.getByText('Arraste o fundo para mover · roda: zoom no ponteiro')).toBeVisible();
  await capturar(page, info.outputPath('depois-1-desenho-1440.png'));

  // A roda sobre o fundo: o ponto do desenho sob o ponteiro fica no lugar.
  const ponteiro = await fundo(page);
  await page.mouse.move(ponteiro.x, ponteiro.y);
  await page.mouse.wheel(0, 100); await page.mouse.wheel(0, 100); await page.mouse.wheel(0, 100);
  await expect(page.getByRole('status', { name: 'Zoom' })).toHaveText('70%');
  await page.mouse.wheel(0, -100);
  await expect(page.getByRole('status', { name: 'Zoom' })).toHaveText('80%');
  await capturar(page, info.outputPath('depois-2-zoom-roda-80.png'));

  // Arrastar o fundo move a área (a rolagem do quadro), sem mover cartão nem gravar nada.
  await page.getByRole('button', { name: 'Aumentar o zoom' }).click(); await page.getByRole('button', { name: 'Aumentar o zoom' }).click();
  await page.getByRole('button', { name: 'Aumentar o zoom' }).click(); await page.getByRole('button', { name: 'Aumentar o zoom' }).click();
  await expect(page.getByRole('status', { name: 'Zoom' })).toHaveText('120%');
  await area.evaluate(el => el.scrollTo(0, 0));
  const antes = await rolagem(page), daqui = await fundo(page);
  await page.mouse.move(daqui.x, daqui.y);
  await page.mouse.down();
  await page.mouse.move(daqui.x - 80, daqui.y - 60, { steps: 6 });
  await page.mouse.up();
  const depois = await rolagem(page);
  expect(depois.x - antes.x).toBeGreaterThan(40);
  expect(depois.y - antes.y).toBeGreaterThan(30);
  await expect(page.getByRole('button', { name: 'Revisar e salvar', exact: true })).toBeDisabled();
  await capturar(page, info.outputPath('depois-3-arraste-do-fundo-120.png'));
  await page.getByRole('button', { name: '⛶ Ajustar' }).click();

  // A porta de impacto: arrastar de Campos até Mensagens desenha a seta tracejada e destaca o alvo.
  const campos = cartao(page, 'Campos e transição do work item'), mensagens = cartao(page, 'Mensagens do Orquestrador às tasks');
  const porta = campos.getByRole('button', { name: /^Porta de impacto de Campos e transição do work item/ });
  const inicio = await centro(porta), fim = await centro(mensagens);
  await page.mouse.move(inicio.x, inicio.y);
  await page.mouse.down();
  await page.mouse.move(fim.x, fim.y, { steps: 12 });
  await expect(mensagens).toHaveClass(/mx-alvo-da-ligacao/);
  await expect(page.locator('.mx-desenho-setas path.mx-ligacao')).toHaveCount(1);
  await capturar(page, info.outputPath('depois-4-arrastando-a-seta.png'));
  await page.mouse.up();
  const ligar = page.getByRole('dialog', { name: 'Ligar impacto' });
  await expect(ligar).toContainText('Campos e transição do work item impacta Mensagens do Orquestrador às tasks. A seta grava a relação no mapa.');
  // A confirmação abre sem cobrir a origem nem o alvo (e com eles a seta tracejada).
  const sobrepoe = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const caixaDoLigar = (await ligar.boundingBox())!;
  expect(sobrepoe(caixaDoLigar, (await campos.boundingBox())!)).toBe(false);
  expect(sobrepoe(caixaDoLigar, (await mensagens.boundingBox())!)).toBe(false);
  // Cancelar e Ligar juntos à direita, como na proposta; a origem não fica selecionada durante o vínculo.
  const cancelar = (await ligar.getByRole('button', { name: 'Cancelar' }).boundingBox())!, botaoLigar = (await ligar.getByRole('button', { name: 'Ligar', exact: true }).boundingBox())!;
  expect(botaoLigar.x - (cancelar.x + cancelar.width)).toBeLessThan(16);
  expect(cancelar.x - caixaDoLigar.x).toBeGreaterThan(caixaDoLigar.width / 3);
  await expect(campos).not.toHaveClass(/mx-selecionado/);
  await ligar.getByLabel('Motivo (opcional)').fill('a fila leva o anexo lido');
  await capturar(page, info.outputPath('depois-5-confirmacao-ligar.png'));
  await ligar.getByRole('button', { name: 'Ligar', exact: true }).click();
  await expect(page.locator('.mx-desenho-setas path[data-relacao]')).toHaveCount(4);
  await expect(page.getByText(/^Relação Campos e transição do work item → Mensagens do Orquestrador às tasks gravada no mapa r2\./)).toBeVisible();
  await expect(page.getByText(/^dev\.kit · mapa r2 · /)).toBeVisible();
  await capturar(page, info.outputPath('depois-6-seta-gravada.png'));

  // Cancelar desiste sem gravar: a seta tracejada some e o desenho fica como estava.
  const contratos = cartao(page, 'Contratos e sincronização de projetos');
  const de = await centro(contratos.getByRole('button', { name: /^Porta de impacto de Contratos/ })), ate = await centro(campos);
  await page.mouse.move(de.x, de.y); await page.mouse.down(); await page.mouse.move(ate.x, ate.y, { steps: 8 }); await page.mouse.up();
  await ligar.getByRole('button', { name: 'Cancelar' }).click();
  await expect(ligar).toHaveCount(0);
  await expect(page.locator('.mx-desenho-setas path.mx-ligacao')).toHaveCount(0);
  await expect(page.locator('.mx-desenho-setas path[data-relacao]')).toHaveCount(4);
});

test('depois: o leitor navega (roda e arraste do fundo), mas a porta de impacto fica desligada', async ({ page, request, browser }, info) => {
  const c = await prepararDesenho(request);
  const contexto = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const leitor = await contexto.newPage();
  await entrar(leitor, c.leitor);
  await leitor.goto(DESENHO);
  await expect(cartao(leitor, 'Chat da task')).toHaveCSS('left', '16px');
  await expect(cartao(leitor, 'Chat da task').getByRole('button', { name: /^Porta de impacto de Chat da task/ })).toBeDisabled();
  await leitor.locator('.mx-desenho-barra').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 12));
  const caixa = await fundo(leitor);
  await leitor.mouse.move(caixa.x, caixa.y);
  await leitor.mouse.wheel(0, -100);
  await expect(leitor.getByRole('status', { name: 'Zoom' })).toHaveText('110%');
  await capturar(leitor, info.outputPath('depois-7-leitor-1440.png'));
  await contexto.close();
  void page;
});
