// Recaptura das telas do CI e do modelo (funcionamento-workflow, item 7) sobre o dist real e os dados de servidor-ci.mjs.
// Antes: npm run build (o playwright test deixa no dist a API dele, e a demonstração ficaria sem dados).
//   node e2e/capturar-ci.mjs <pasta> [estado]   todos os estados (ou um) em 1440 e 390 px, claro e escuro, medindo contraste, largura e teclado
//   node e2e/capturar-ci.mjs --design <branch>  o estado com dados no projeto de design (devcli design --capturar), com o SHA do HEAD
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { estados, subir, telas } from './servidor-ci.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const porta = Number(process.env.DEVKIT_DEMO_CI_PORTA ?? 4193);
const raiz = `http://127.0.0.1:${porta}`;
const variacoes = [1440, 390].flatMap(largura => ['light', 'dark'].map(tema => ({ largura, tema })));
const demo = await subir(porta);

/** Texto abaixo do contraste AA, sobre os fundos sólidos compostos. */
const medirContraste = () => {
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = cor => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = cor; ctx.fillRect(0, 0, 1, 1); const n = ctx.getImageData(0, 0, 1, 1).data; return [n[0], n[1], n[2], n[3] / 255]; };
  const sobre = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3]));
  const luz = c => c.map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4).reduce((s, n, i) => s + n * [.2126, .7152, .0722][i], 0);
  const falhas = [];
  for (const el of document.querySelectorAll('body *')) {
    const texto = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (!texto || !el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
    const pais = []; for (let p = el; p; p = p.parentElement) pais.unshift(getComputedStyle(p));
    // O botão desabilitado (opacidade) e o gradiente não têm medida exata, nem exigência de contraste.
    if (pais.some(p => p.backgroundImage !== 'none' || Number(p.opacity) !== 1)) continue;
    const fundo = pais.reduce((f, p) => sobre(rgba(p.backgroundColor), f), [255, 255, 255]);
    const [a, b] = [luz(sobre(rgba(getComputedStyle(el).color), fundo)), luz(fundo)].sort((x, y) => y - x);
    if ((a + .05) / (b + .05) < 4.49) falhas.push(`${texto.slice(0, 50)} ${((a + .05) / (b + .05)).toFixed(2)}`);
  }
  return falhas;
};

async function capturarEstados(pasta, so) {
  mkdirSync(pasta, { recursive: true });
  const navegador = await chromium.launch({ channel: process.env.DEVKIT_E2E_BROWSER_CHANNEL ?? 'msedge' });
  const problemas = [];
  const casos = Object.keys(telas).flatMap(tela => estados.filter(e => !so || e === so).flatMap(estado => variacoes.map(v => ({ tela, estado, ...v }))));
  const um = async ({ tela, estado, largura, tema }) => {
    const nome = `${tela}-${estado}-${largura}-${tema}`;
    const contexto = await navegador.newContext({ viewport: { width: largura, height: largura === 390 ? 844 : 960 }, colorScheme: tema, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
    try {
      const page = await contexto.newPage();
      page.on('pageerror', e => problemas.push(`${nome}: ${e.message}`));
      await page.goto(`${raiz}/__demo?tela=${tela}&estado=${estado}`);
      await page.waitForURL(u => !u.pathname.startsWith('/__'));
      if (tela === 'board-novo-projeto' || (tela === 'empresa-conhecimento' && !['vazio', 'carregando'].includes(estado))) await page.waitForSelector('html[data-demo=pronta]', { state: 'attached' });
      await page.waitForTimeout(700);
      const { documento, falhas } = { documento: await page.evaluate(() => document.documentElement.scrollWidth), falhas: await page.evaluate(medirContraste) };
      if (documento > largura) problemas.push(`${nome}: a página mede ${documento} px`);
      if (falhas.length) problemas.push(`${nome}: contraste ${falhas.join(' | ')}`);
      // O diálogo rola por dentro: a janela cresce até caber nele, para a imagem mostrar o formulário inteiro.
      if (tela === 'board-novo-projeto') {
        const altura = await page.evaluate(() => document.querySelector('[role=dialog]')?.scrollHeight ?? 0);
        if (!altura) problemas.push(`${nome}: o formulário não abriu`);
        await page.setViewportSize({ width: largura, height: Math.max(900, altura + 80) });
        await page.waitForTimeout(150);
      }
      await page.screenshot({ path: resolve(pasta, `${nome}.png`), fullPage: tela !== 'board-novo-projeto' });
    } finally { await contexto.close(); }
  };
  await Promise.all(Array.from({ length: 6 }, async () => { for (let c; (c = casos.shift());) await um(c).catch(e => problemas.push(`${c.tela}-${c.estado}-${c.largura}-${c.tema}: ${e.message.split('\n')[0]}`)); }));

  // O formulário do começo ao fim só pelo teclado, e o corpo que o site enviou.
  const page = await (await navegador.newContext({ viewport: { width: 1440, height: 960 } })).newPage();
  await page.goto(`${raiz}/__demo?tela=board-novo-projeto&estado=com-dados`);
  await page.waitForSelector('html[data-demo=pronta]', { state: 'attached' });
  const campo = page.getByLabel('Modelo do projeto');
  await page.getByLabel('Nome').focus();
  for (let i = 0; i < 12 && !(await campo.evaluate(e => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  if (await campo.evaluate(e => getComputedStyle(e).outlineStyle === 'none' && getComputedStyle(e).boxShadow === 'none')) problemas.push('teclado: o foco do modelo não aparece');
  await page.keyboard.press('ArrowDown');
  const botao = page.getByRole('button', { name: 'Criar no dev.kit' });
  for (let i = 0; i < 12 && !(await botao.evaluate(e => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const enviado = demo.pedidos.filter(p => p.corpo?.tipo === 'projeto').map(p => JSON.parse(p.corpo.texto));
  console.log('teclado, corpo enviado:', JSON.stringify(enviado));
  if (enviado.length !== 1 || enviado[0].modelo !== 'claude:sonnet') problemas.push('teclado: o pedido não levou o modelo escolhido');
  if (demo.pedidos.some(p => p.caminho.includes('/ci'))) problemas.push('o site escreveu no CI');
  await navegador.close();
  console.log(problemas.length ? `PROBLEMAS\n${problemas.join('\n')}` : 'Contraste AA, largura e teclado conferidos em todas as telas, estados, larguras e temas: sem problemas.');
  process.exitCode = problemas.length ? 1 : 0;
}

async function capturarNoDesign(branch) {
  const clone = resolve(aqui, '../..');
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
  const alturas = { 'empresa-conhecimento': [960, 1500], 'projeto-ci': [1240, 1900], 'board-novo-projeto': [900, 1000] };
  for (const tela of Object.keys(telas)) for (const { largura, tema } of variacoes) {
    const altura = alturas[tela][largura === 390 ? 1 : 0];
    const alvo = `tela=${tela}&estado=com-dados`;
    const codigo = await new Promise((pronto, falhou) => spawn('devcli', ['design', '--projeto', 'github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b', '--capturar',
      '--tela', tela, '--estado', `com-dados-${largura}`, '--url', largura === 390 ? `${raiz}/__moldura?${alvo}&largura=390&altura=${altura}` : `${raiz}/__demo?${alvo}`,
      '--largura', String(largura), '--altura', String(altura), '--tema', tema, '--branch', branch, '--commit', sha,
      '--descricao', `Recaptura real do SHA ${sha} (funcionamento-workflow, item 7): com dados, ${largura} px, preferência ${tema}; dist real e dados isolados em memória.${tema === 'dark' ? ' O site só tem o tema claro.' : ''}`,
      '--aplicar', '--json'], { cwd: resolve(clone, '..'), stdio: 'inherit', windowsHide: true }).once('error', falhou).once('exit', pronto));
    if (codigo) process.exitCode = codigo;
  }
}

try {
  const [modo, valor] = process.argv.slice(2);
  if (modo === '--design') await capturarNoDesign(valor); else await capturarEstados(resolve(modo ?? 'test-results/ci'), valor);
} finally { await demo.fechar(); }
