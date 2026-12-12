// (visual · item 4) Prepara somente o ambiente local de UMA captura devcli do Acompanhar; não agrega builds, testes ou capturas.
// Uso: node e2e/capturar-acompanhar.mjs <acompanhar|vazio|todos> [largura] [altura] [--aplicar] [--branch b]. Exige o dist (npm run build).
// Só em 1456 px: em 390 o Edge headless do capturador impõe largura mínima à janela e recorta a imagem — no celular, a evidência é a do
// e2e/conferir-viewport-acompanhar.mjs (o viewport real, com a medida do estouro).
import { spawn, execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const estado = process.argv[2] ?? 'acompanhar';
const largura = Number(process.argv[3] ?? 1456);
const altura = Number(process.argv[4] ?? 1100);
const aplicar = process.argv.includes('--aplicar');
const opcao = nome => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] : undefined; };
if (!['acompanhar', 'vazio', 'todos'].includes(estado) || largura !== 1456)
  throw new Error('Informe o estado acompanhar, vazio ou todos e a largura 1456 (no celular, use e2e/conferir-viewport-acompanhar.mjs).');
process.env.DEVKIT_DEMO_ACOMPANHAR_PORTA = '4187';
const { servidor } = await import('./servidor-acompanhar.mjs');
if (!servidor.listening) await once(servidor, 'listening');
const clone = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
const branch = opcao('--branch') ?? execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
const descricao = { acompanhar: 'o Acompanhar do controle-remoto v2: o projeto no select, a faixa Acompanhando e o Executando filtrado à vista',
  vazio: 'o Acompanhar do deploy-azure v2, sem execução: o projeto no select com 0 e o vazio próprio', todos: 'o Board sem acompanhamento: o Acompanhar nos cartões' }[estado];
try {
  const argumentos = ['design', '--projeto', 'github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b',
    '--capturar', '--tela', 'visual-board-acompanhar', '--estado', `${estado}-${largura}`,
    '--url', `http://127.0.0.1:4187/__acompanhar?estado=${estado}`, '--largura', String(largura), '--altura', String(altura),
    '--tema', 'light', '--branch', branch, '--commit', sha,
    '--descricao', `Recaptura (projeto visual, item 4): ${descricao}. Board real do SHA ${sha}, ${largura}px, tema claro (o site é só claro); dados fictícios.`, '--json'];
  if (aplicar) argumentos.push('--aplicar');
  const filho = spawn('C:/dk/devcli.exe', argumentos, { cwd: resolve(clone, '..'), stdio: 'inherit', windowsHide: true });
  const codigo = await new Promise((pronto, falhou) => { filho.once('error', falhou); filho.once('exit', pronto); });
  process.exitCode = codigo ?? 1;
} finally { servidor.closeAllConnections(); await new Promise(pronto => servidor.close(pronto)); }
