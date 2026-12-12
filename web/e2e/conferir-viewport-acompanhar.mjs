// (visual · item 4) Evidência complementar ao devcli design no celular: o viewport REAL no Edge (Playwright), sem cortar a imagem. O Edge
// headless do capturador impõe largura mínima à janela em --window-size=390, e a imagem sai recortada de um layout mais largo.
// Uso: node e2e/conferir-viewport-acompanhar.mjs <acompanhar|vazio|todos> [largura] [altura] [--saida pasta]. Exige o dist (npm run build).
// Falha se a página estourar a largura; a imagem vai para a pasta de saída (padrão: capturas-entrega/viewport-web da pasta da task).
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const estado = process.argv[2] ?? 'acompanhar';
const largura = Number(process.argv[3] ?? 390);
const altura = Number(process.argv[4] ?? 844);
const opcao = nome => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] : undefined; };
if (!['acompanhar', 'vazio', 'todos'].includes(estado) || ![390, 1456].includes(largura))
  throw new Error('Informe o estado acompanhar, vazio ou todos e a largura 390 ou 1456.');
process.env.DEVKIT_DEMO_ACOMPANHAR_PORTA = '4187';
const { servidor } = await import('./servidor-acompanhar.mjs');
if (!servidor.listening) await once(servidor, 'listening');
const clone = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
const pasta = resolve(opcao('--saida') ?? resolve(clone, '../capturas-entrega/viewport-web'));
const navegador = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const pagina = await navegador.newPage({ viewport: { width: largura, height: altura } });
  await pagina.goto(`http://127.0.0.1:4187/__acompanhar?estado=${estado}`);
  const painel = pagina.getByRole('complementary', { name: 'Board' });
  if (estado === 'todos') await painel.getByRole('button', { name: /^Acompanhar / }).first().waitFor();
  else await painel.getByText(/o Acompanhar escolheu o projeto aqui/).waitFor();
  const medidas = await pagina.evaluate(() => ({ viewport: innerWidth, documento: document.documentElement.scrollWidth,
    foco: document.activeElement?.id ?? '', projeto: new URL(location.href).searchParams.get('projeto') ?? '' }));
  if (medidas.viewport !== largura || medidas.documento > largura) throw new Error(`Estouro horizontal: ${JSON.stringify(medidas)}`);
  await mkdir(pasta, { recursive: true });
  const arquivo = resolve(pasta, `board-acompanhar-${estado}-${largura}-${sha.slice(0, 8)}.png`);
  await pagina.screenshot({ path: arquivo });
  process.stdout.write(JSON.stringify({ sha, estado, largura, altura, medidas, arquivo,
    origem: 'Board real (dist) com dados fictícios; viewport Playwright no Edge; complementar ao devcli design' }) + '\n');
} finally { await navegador.close(); servidor.closeAllConnections(); await new Promise(pronto => servidor.close(pronto)); }
