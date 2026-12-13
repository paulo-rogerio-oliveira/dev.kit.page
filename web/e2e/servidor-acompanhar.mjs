// (visual · item 4) Demonstração isolada do ACOMPANHAR: o dist real do Board e DTOs fictícios em memória (o retrato da proposta
// visual-board-acompanhar v1). Nenhuma credencial ou escrita externa: a sessão é a da demonstração, e as escritas respondem sem efeito.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const porta = Number(process.env.DEVKIT_DEMO_ACOMPANHAR_PORTA ?? process.argv[2] ?? 4187);
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const agora = () => new Date().toISOString();
const ha = minutos => new Date(Date.now() - minutos * 60_000).toISOString();
const item = (numero, titulo, situacao, onda) => ({ numero, titulo, situacao, onda });
const maquina = () => ({ maquinaId: 'demo', nome: 'Máquina de demonstração', versaoDevKit: '8', origem: 'servico', appAberto: true,
  estadoDoAgente: 'ativo', turnoEmAndamento: false, conectada: true, ultimoHeartbeatEm: agora(), retratoGeradoEm: agora(), vinculada: true });
// Os dois projetos da proposta: o controle-remoto v2 na onda 2 (o item 3 perguntando, o 4 andando) e o deploy-azure v2 em fechamento.
const projetos = [
  { slug: 'controle-remoto-v2', nome: 'controle-remoto v2', situacao: 'aprovado', ondaAtual: 2, repositorios: ['github.com/acme/app'],
    branch: 'feature/dev/projeto-controle-remoto-v2', podeGerarArtefato: true, artefatos: [], itens: [
      item(1, 'Pareamento do aparelho', 'integrado', 1), item(2, 'Fila de comandos', 'integrado', 1), item(3, 'Tela de comandos remotos', 'pergunta', 2),
      item(4, 'Contrato do comando remoto no serviço', 'rodando', 2), item(5, 'Atalhos do controle', 'planejado', 3)] },
  { slug: 'deploy-azure-v2', nome: 'deploy-azure v2', situacao: 'fechando', ondaAtual: 3, repositorios: ['github.com/acme/app'],
    branch: 'feature/dev/projeto-deploy-azure-v2', podeGerarArtefato: false, artefatos: [],
    itens: [1, 2, 3].map(n => item(n, `Etapa de publicação ${n}`, 'integrado', n)) },
];
const fluxos = () => [
  { id: 'exec-item-3', nome: 'Item 3 · Tela de comandos remotos', etapa: 'pergunta: "manter o atalho no topo da tela?"', situacao: 'decidir',
    projeto: 'controle-remoto-v2', item: 3, agente: 'claude · opus', desdeEm: ha(6) },
  { id: 'exec-item-4', nome: 'Item 4 · Contrato do comando remoto no serviço', etapa: 'em andamento', situacao: 'executando',
    projeto: 'controle-remoto-v2', item: 4, agente: 'claude · opus', desdeEm: ha(21) },
  { id: 'exec-avulsa', nome: 'Exportar relatório de horas', etapa: 'Implementação', situacao: 'executando', agente: 'claude', desdeEm: ha(9) },
];
// Os estados da recaptura: o Acompanhar do controle-remoto v2, o do deploy-azure v2 (sem execução: o vazio próprio) e o Board sem ele.
const destinos = { acompanhar: '/board?aba=board&projeto=controle-remoto-v2', vazio: '/board?aba=board&projeto=deploy-azure-v2', todos: '/board?aba=board' };
function json(res, dados, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(dados)); }
export const servidor = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${porta}`);
    if (url.pathname === '/__acompanhar') {
      const destino = destinos[url.searchParams.get('estado') ?? 'acompanhar'] ?? destinos.acompanhar;
      const sessao = { token: 'token-exclusivo-demonstracao', expiraEm: new Date(Date.now() + 86400_000).toISOString(), deveTrocarSenha: false,
        login: 'demo@example.test', ehAdmin: false, papel: 'dev', empresa: 'Demonstração' };
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<script>sessionStorage.setItem('devkitpage.sessao',${JSON.stringify(JSON.stringify(sessao))});location.replace(${JSON.stringify(destino)});</script>`);
    }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/remoto/maquinas') return json(res, [maquina()]);
      if (url.pathname.endsWith('/retrato')) return json(res, { maquina: maquina(), recebidoEm: agora(),
        retrato: { contrato: 1, maquinaId: 'demo', geradoEm: agora(), pendencias: [], projetos, fluxos: fluxos() } });
      if (url.pathname.endsWith('/catalogo')) return json(res, { maquinaId: 'demo', recebidoEm: agora(), catalogo: { contrato: 1, maquinaId: 'demo', geradoEm: agora(),
        comandoId: null, workItems: [], repositorios: [], fluxos: [], projetos: [], designs: [], agentes: [], membros: [] } });
      if (url.pathname.endsWith('/conversa')) return json(res, { comandos: [], respostas: [], falas: [], ultimoEvento: 0 });
      if (url.pathname.endsWith('/eventos')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); return res.end('event: ping\ndata: \n\n'); }
      if (url.pathname.endsWith('/push')) return json(res, { disponivel: false, chavePublica: null });
      if (req.method !== 'GET') return json(res, { detail: 'Demonstração isolada: nada é gravado.' }, 409);
      return json(res, []);
    }
    let arquivo = resolve(raiz, '.' + decodeURIComponent(url.pathname));
    if (arquivo !== raiz && !arquivo.startsWith(raiz + '/') && !arquivo.startsWith(raiz + '\\')) { res.writeHead(403); return res.end(); }
    if (!extname(arquivo) || !(await stat(arquivo).catch(() => null))?.isFile()) arquivo = resolve(raiz, 'index.html');
    let bytes = await readFile(arquivo);
    // Como na proposta, os dois cartões à vista: o Mostrar concluídos traz o deploy-azure v2 (em fechamento).
    if (arquivo.endsWith('index.html')) bytes = Buffer.from(bytes.toString().replace('</body>', `<script>
      const concluidos=new MutationObserver(()=>{const c=[...document.querySelectorAll('label.br-interruptor input')][0];
      if(c){concluidos.disconnect();if(!c.checked)c.click();}});concluidos.observe(document.body,{childList:true,subtree:true});
    </script></body>`));
    res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(bytes);
  } catch (e) { if (!res.headersSent) res.writeHead(500); res.end(String(e)); }
}).listen(porta, '127.0.0.1', () => process.stdout.write(`Board real com dados isolados: http://127.0.0.1:${porta}/__acompanhar?estado=acompanhar\n`));
