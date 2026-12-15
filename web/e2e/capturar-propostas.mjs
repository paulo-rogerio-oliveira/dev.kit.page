// (visual · item 11) Prepara somente o ambiente local de UMA captura devcli da aba Propostas visuais em painel e imagem (a recaptura da
// proposta projetos-abas-propostas v5); não agrega builds, testes ou capturas.
// Uso: node e2e/capturar-propostas.mjs [largura] [altura] [--aplicar] [--branch b] [--recusa|--vazio|--carregando]. Exige o dist (npm run
// build) e o cache do Design desta máquina (DEVKIT_DEMO_DESIGN), de onde vêm as propostas reais que o plano fixa. O site é só claro. Com
// --recusa, a proposta selecionada é fixada com um hash que não é o da versão: o estado "Proposta não conferida". Com --vazio, nenhum item
// fixa proposta: sem o painel, o container diz isso. Com --carregando, a primeira conferência segurada: "Conferindo as propostas fixadas…"
// no painel e no container, nada selecionado.
import { spawn, execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const largura = Number(process.argv[2] ?? 1440);
const altura = Number(process.argv[3] ?? 1100);
const aplicar = process.argv.includes('--aplicar');
const recusa = process.argv.includes('--recusa');
const vazio = process.argv.includes('--vazio');
const carregando = process.argv.includes('--carregando');
const opcao = nome => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] : undefined; };
process.env.DEVKIT_DEMO_PROPOSTAS_PORTA = '4189';
process.env.DEVKIT_DEMO_PROPOSTAS_RECUSA = recusa ? '1' : '';
process.env.DEVKIT_DEMO_PROPOSTAS_VAZIO = vazio ? '1' : '';
process.env.DEVKIT_DEMO_PROPOSTAS_CARREGANDO = carregando ? '1' : '';
const { servidor } = await import('./servidor-propostas.mjs');
if (!servidor.listening) await once(servidor, 'listening');
const clone = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
const branch = opcao('--branch') ?? execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: clone, encoding: 'utf8', windowsHide: true }).trim();
try {
  const descricao = recusa
    ? `Recaptura (projeto visual, item 11): a aba Propostas visuais com a proposta selecionada recusada — a fixes-board-ondas v37 fixada com um hash que não é o da versão: o selo '✗ não conferida' na linha e o aviso 'Proposta não conferida' no lugar da imagem, sem link na legenda. Board real do SHA ${sha}, ${largura}px, tema claro (o site é só claro); dados fictícios, as demais imagens são as propostas reais do cache do Design.`
    : vazio
      ? `Recaptura (projeto visual, item 11): a aba Propostas visuais sem proposta fixada no plano — sem o painel, o container ocupa a aba e diz 'Nenhuma proposta fixada no planejamento.'. Board real do SHA ${sha}, ${largura}px, tema claro (o site é só claro); dados fictícios.`
      : carregando
        ? `Recaptura (projeto visual, item 11): a aba Propostas visuais na primeira conferência (segurada na demonstração) — 'Conferindo as propostas fixadas…' no painel, com os itens fechados e os selos '…', e no container, sem legenda nem imagem: nada selecionado ainda. Board real do SHA ${sha}, ${largura}px, tema claro (o site é só claro); dados fictícios.`
        : `Recaptura (projeto visual, item 11): a aba Propostas visuais em painel e imagem — os itens 4, 7, 8 e 9 com as propostas fixadas, o item 8 aberto e a fixes-board-ondas v37 selecionada no container. Board real do SHA ${sha}, ${largura}px, tema claro (o site é só claro); dados fictícios, as imagens são as propostas reais do cache do Design.`;
  const argumentos = ['design', '--projeto', 'github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b',
    '--capturar', '--tela', 'projetos-abas-propostas', '--estado', `item-11-${recusa ? 'recusa-' : vazio ? 'vazio-' : carregando ? 'carregando-' : ''}${largura}`,
    '--url', 'http://127.0.0.1:4189/__propostas', '--largura', String(largura), '--altura', String(altura),
    '--tema', 'light', '--branch', branch, '--commit', sha, '--descricao', descricao, '--json'];
  if (aplicar) argumentos.push('--aplicar');
  const filho = spawn('C:/dk/devcli.exe', argumentos, { cwd: resolve(clone, '..'), stdio: 'inherit', windowsHide: true });
  const codigo = await new Promise((pronto, falhou) => { filho.once('error', falhou); filho.once('exit', pronto); });
  process.exitCode = codigo ?? 1;
} finally { servidor.closeAllConnections(); await new Promise(pronto => servidor.close(pronto)); }
