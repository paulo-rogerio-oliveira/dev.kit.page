// Prepara somente o ambiente local de UMA captura devcli do "Baixar o dev.kit" (new-direction, item 8); não agrega builds,
// testes nem outras capturas. Uso: node e2e/capturar-baixar.mjs <sem-login|cadastro|confirmacao> [--aplicar] [--branch <b>]
import { spawn, execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const estado = process.argv[2] ?? 'sem-login';
const aplicar = process.argv.includes('--aplicar');
const opcao = nome => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] : undefined; };
// A tela de cada estado no projeto de design, ao lado da proposta fixada no planejamento.
const telas = { 'sem-login': ['nd-baixar-cadastro', 'sem-login'], cadastro: ['nd-baixar-cadastro', 'cadastro'], entrar: ['nd-baixar-cadastro', 'entrar'],
  confirmacao: ['nd-baixar-confirmacao', 'confirmacao'] };
if (!telas[estado]) throw new Error('Informe o estado: sem-login, cadastro, entrar ou confirmacao.');
process.env.DEVKIT_DEMO_BAIXAR_PORTA = '4187';
const { servidor } = await import('./servidor-baixar.mjs');
if (!servidor.listening) await once(servidor, 'listening');
const clone = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
const branch = opcao('--branch') ?? execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
const [tela, nomeDoEstado] = telas[estado];
try {
  const argumentos = ['design', '--projeto', 'github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b',
    '--capturar', '--tela', tela, '--estado', nomeDoEstado,
    '--url', `http://127.0.0.1:4187/__baixar?estado=${estado}`, '--largura', '1440', '--altura', '900', '--tema', 'light',
    '--branch', branch, '--commit', sha,
    '--descricao', `new-direction item 8 · recaptura real do SHA ${sha} (landing, estado ${estado}); última versão e cadastro fictícios (servidor-baixar.mjs).`, '--json'];
  if (aplicar) argumentos.push('--aplicar');
  const filho = spawn('C:/dk/devcli.exe', argumentos, { cwd: resolve(clone, '..'), stdio: 'inherit', windowsHide: true });
  const codigo = await new Promise((pronto, falhou) => { filho.once('error', falhou); filho.once('exit', pronto); });
  process.exitCode = codigo ?? 1;
} finally { servidor.closeAllConnections(); await new Promise(pronto => servidor.close(pronto)); }
