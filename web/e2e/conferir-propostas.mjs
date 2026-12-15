// (visual · item 11) Evidência complementar ao devcli design: a aba Propostas visuais da demonstração no viewport REAL do Edge (Playwright),
// com a medida do estouro e a conferência de que a linha selecionada e a imagem do container estão à vista antes do quadro.
// Uso: node e2e/conferir-propostas.mjs [largura] [altura] [--saida pasta]. Exige o dist (npm run build). Falha se a página estourar a largura
// ou se a seleção da demonstração não acontecer; a imagem vai para a pasta de saída (padrão: capturas-entrega/viewport-web da pasta da task).
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const largura = Number(process.argv[2] ?? 1440);
const altura = Number(process.argv[3] ?? 1100);
const opcao = nome => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] : undefined; };
process.env.DEVKIT_DEMO_PROPOSTAS_PORTA = '4189';
const { servidor } = await import('./servidor-propostas.mjs');
if (!servidor.listening) await once(servidor, 'listening');
const clone = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
const pasta = resolve(opcao('--saida') ?? resolve(clone, '../capturas-entrega/viewport-web'));
const navegador = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const pagina = await navegador.newPage({ viewport: { width: largura, height: altura } });
  pagina.on('pageerror', e => process.stderr.write(`pageerror: ${e.message}\n`));
  pagina.on('console', m => { if (m.type() === 'error') process.stderr.write(`console: ${m.text()}\n`); });
  await pagina.goto('http://127.0.0.1:4189/__propostas');
  const selecionada = pagina.getByRole('button', { pressed: true, name: /fixes-board-ondas/ });
  try { await selecionada.waitFor({ timeout: 20_000 }); }
  catch (erro) {
    await mkdir(pasta, { recursive: true });
    await pagina.screenshot({ path: resolve(pasta, `board-propostas-FALHOU-${largura}.png`), fullPage: true });
    process.stderr.write((await pagina.evaluate(() => document.body.innerText)).slice(0, 4000) + '\n');
    throw erro;
  }
  await pagina.getByRole('img', { name: 'v037 proposta', exact: false }).first().waitFor({ timeout: 20_000 });
  await pagina.waitForTimeout(800);   // as miniaturas e a imagem do container terminam de chegar
  const medidas = await pagina.evaluate(() => ({ viewport: innerWidth, documento: document.documentElement.scrollWidth,
    cabecalhos: [...document.querySelectorAll('.propostas-item-cabecalho')].map(c => `${c.getAttribute('aria-expanded') === 'true' ? '▾' : '▸'} ${c.textContent}`),
    linhas: [...document.querySelectorAll('button.propostas-linha')].map(b => `${b.getAttribute('aria-pressed') === 'true' ? '■' : '·'} ${b.textContent}`),
    legenda: document.querySelector('.propostas-legenda')?.textContent ?? '',
    imagens: [...document.querySelectorAll('img')].map(i => i.alt).filter(a => a && !a.includes('carregando')) }));
  if (medidas.viewport !== largura || medidas.documento > largura) throw new Error(`Estouro horizontal: ${JSON.stringify(medidas)}`);
  await mkdir(pasta, { recursive: true });
  const arquivo = resolve(pasta, `board-propostas-${largura}-${sha.slice(0, 8)}.png`);
  await pagina.screenshot({ path: arquivo });
  process.stdout.write(JSON.stringify({ sha, largura, altura, medidas, arquivo,
    origem: 'Board real (dist) com dados fictícios e as propostas reais do cache do Design; viewport Playwright no Edge; complementar ao devcli design' }) + '\n');
} finally { await navegador.close(); servidor.closeAllConnections(); await new Promise(pronto => servidor.close(pronto)); }
