// Prepara somente o ambiente local de UMA captura devcli; não agrega builds, testes ou capturas.
import { spawn, execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const estado = process.argv[2] ?? 'gerado';
const largura = Number(process.argv[3] ?? 1440);
const altura = Number(process.argv[4] ?? 1100);
const aplicar = process.argv.includes('--aplicar');
const opcao = nome => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] : undefined; };
const tema = opcao('--tema') ?? 'light';
// (projeto visual, item 1) skill-legado: a escolha antiga do projeto valendo onde nenhuma skill marcada vale.
// (projeto visual, item 7) previa-local: o pacote da API e a prévia local do front no mesmo repositório; previa-local-aberta: o
// "Abrir no app do dev" já pedido ao app pela fila; previa-destino e previa-registro: as ações da prévia agrupada (o Configurar
// do destino incompleto e a retentativa do registro pendente); previa-registro-tentada: a retentativa acionada (pedido aceito na
// fila, botão desabilitado); previa-vencida: a prévia agrupada com o link do Static Web Apps vencido.
if (!['gerado', 'gerando', 'falhou', 'local', 'vencido', 'leitor', 'anteriores', 'skill-legado', 'previa-local', 'previa-local-aberta',
  'previa-destino', 'previa-registro', 'previa-registro-tentada', 'previa-vencida'].includes(estado)
  || ![390, 1440].includes(largura)
  || !['light', 'dark'].includes(tema))
  throw new Error('Informe um estado da demonstração, a largura 390 ou 1440 e o tema light ou dark.');
process.env.DEVKIT_DEMO_PACOTE_PORTA = '4186';
const { servidor } = await import('./servidor-pacote.mjs');
if (!servidor.listening) await once(servidor, 'listening');
const clone = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
const branch = opcao('--branch') ?? execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
try {
  const argumentos = ['design', '--projeto', 'github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b',
    '--capturar', '--tela', 'artefato-geracao-board', '--estado', `pacote-${estado}-${largura}`,
    '--url', `http://127.0.0.1:4186/__pacote?estado=${estado}`, '--largura', String(largura), '--altura', String(altura),
    '--tema', tema, '--branch', branch, '--commit', sha,
    '--descricao', `Board real do SHA ${sha}; estado ${estado}, largura ${largura}, tema ${tema}; dados isolados.`, '--json'];
  if (aplicar) argumentos.push('--aplicar');
  const filho = spawn('C:/dk/devcli.exe', argumentos, { cwd: resolve(clone, '..'), stdio: 'inherit', windowsHide: true });
  const codigo = await new Promise((pronto, falhou) => { filho.once('error', falhou); filho.once('exit', pronto); });
  process.exitCode = codigo ?? 1;
} finally { servidor.closeAllConnections(); await new Promise(pronto => servidor.close(pronto)); }
