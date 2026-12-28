// Demonstração isolada (funcionamento-workflow, item 7): o dist real do site e DTOs em memória, para recapturar as três telas do
// CI e do modelo em cada estado. Nenhuma credencial nem escrita externa: o pedido à máquina para aqui, "na fila".
// Uso: node e2e/servidor-ci.mjs [porta] · /__demo?tela=empresa-conhecimento&estado=com-dados
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
export const telas = { 'empresa-conhecimento': '/empresa/conhecimento', 'projeto-ci': '/projetos?projeto=31&nivel=usuario', 'board-novo-projeto': '/board' };
export const estados = ['com-dados', 'vazio', 'carregando', 'erro', 'sem-leitura', 'maquina-antiga', 'maquina-sem-modelos', 'api-anterior'];

const agora = () => new Date().toISOString();
const lidaEm = '2026-12-25T19:40:00Z';
const url = nome => `https://github.com/acme/${nome}`;
const catalogo = [['portal-api', 'API de pedidos em ASP.NET Core', 'Ana Souza'], ['portal-web', 'Portal do cliente em Angular: login, pedidos e segunda via.', 'Ana Souza'],
  ['portal-docs', 'Manuais do portal', 'Gestor Acme'], ['portal-legado', 'ERP antigo em VB6', 'Ana Souza'], ['portal-mobile', 'Aplicativo do cliente', 'Gestor Acme']]
  .map(([nome, descricao, autor]) => ({ origem: url(nome), descricao, autor, atualizadoEm: lidaEm }));
const cis = [
  { repositorio: 'github.com/acme/portal-api', origem: 'arquivo', workflows: ['CI'], regressaoCompleta: 'CI completo', leitura: { lidaEm, mudancas: [] } },
  { repositorio: 'github.com/acme/portal-web', origem: 'automatico', workflows: ['Testes', 'Build'], leitura: { lidaEm, mudancas: [] } },
  { repositorio: 'github.com/acme/portal-docs', origem: 'sem-ci', workflows: [], leitura: { lidaEm, mudancas: [] } },
  { repositorio: 'github.com/acme/portal-mobile', origem: 'ajuste', workflows: ['Android'], leitura: { lidaEm, mudancas: [] }, ajuste: { autor: 'Ana Souza', ajustadoEm: lidaEm } },
];
const ciDoProjeto = [
  { repositorio: 'github.com/acme/portal-api', origem: 'arquivo', workflows: ['CI'], regressaoCompleta: 'CI completo', lidaEm },
  { repositorio: 'github.com/acme/portal-web', origem: 'automatico', workflows: ['Testes do portal', 'Build'], lidaEm,
    mudancas: [{ tipo: 'renomeado', workflow: 'Testes do portal', anterior: 'Testes' }] },
  { repositorio: 'github.com/acme/portal-docs', origem: 'sem-ci', workflows: [], lidaEm },
];
const semLeitura = ciDoProjeto.map(({ repositorio }) => ({ repositorio, origem: 'sem-leitura' }));

function projeto(estado) {
  const itens = Array.from({ length: 7 }, (_, i) => ({ numero: i + 1, titulo: `Item ${i + 1}`, descricao: '', fluxo: '14', repositorios: [], componentes: [],
    dependencias: [], onda: Math.min(3, 1 + Math.floor(i / 2)), workItemId: 0, situacao: i < 5 ? 'integrado' : 'rodando', tipo: '', prioridade: 1, horas: 0, branch: '' }));
  const ci = { 'com-dados': ciDoProjeto, 'sem-leitura': semLeitura, vazio: [] }[estado];
  return { id: 31, slug: 'portal-de-pedidos', nome: 'Portal de pedidos', nivel: 'usuario', time: '', repositorios: ['portal-api', 'portal-web', 'portal-docs'].map(url),
    branch: 'feature/dev/projeto-portal-de-pedidos', baseDoBranch: 'develop', semanaConvertida: false, anexos: [], autonomia: true, paralelismo: 3,
    definicao: 'Permitir filtrar e exportar os pedidos.', destinoDaPr: 'develop', situacao: 'aprovado', versao: 6, autor: 'Ana Souza', atualizadoEm: lidaEm,
    podeApagar: true, papel: 'dono', featureId: 0, epicId: 0, iteracao: '', board: 'nao', fluxoPadrao: '14', agente: 'claude', modelo: 'opus',
    modelos: [{ agente: 'claude', modelo: 'opus' }], disparadoEm: '2026-12-24T12:00:00Z', itens, skillDoPacote: '', skillsDoPacote: [],
    ...(ci ? { ciDosRepositorios: ci } : {}) };
}
const resumo = estado => { const { itens, ciDosRepositorios, ...p } = projeto(estado); return { ...p, totalDeItens: 7, itensConcluidos: 5, itensEmExecucao: 2,
  itensComPergunta: 0, itensFalhos: 0, progresso: 71, temPendencias: false }; };

const maquina = () => ({ maquinaId: 'pc-da-ana', nome: 'PC da Ana', versaoDevKit: '628', origem: 'servico', appAberto: true, estadoDoAgente: 'ativo',
  turnoEmAndamento: false, conectada: true, ultimoHeartbeatEm: agora(), retratoGeradoEm: agora(), vinculada: true });

const PARADO = Symbol('a resposta que não chega: o estado carregando');
const FALHA = [{ title: 'Falha', detail: 'O serviço está fora do ar. Tente de novo em instantes.' }, 500];

/** A resposta da rota no estado pedido: os dados, `[dados, status]` ou PARADO. */
function responder(tela, estado, caminho) {
  const [aqui, carregando, erro, anterior] = [t => tela === t, estado === 'carregando', estado === 'erro', estado === 'api-anterior'];
  const naoTem = [{ title: 'Not Found' }, 404];
  if (caminho === '/api/repositorios/ci') return anterior ? naoTem : erro ? FALHA : carregando ? PARADO : ['sem-leitura', 'maquina-antiga', 'maquina-sem-modelos'].includes(estado) ? [] : cis;
  if (caminho === '/api/empresa/repositorios') return estado === 'vazio' ? [] : catalogo.slice(0, 4);
  if (caminho === '/api/projetos/recursos') return anterior ? naoTem : erro ? FALHA : carregando ? PARADO : { recursos: ['ciclo-humano-item-v1', 'modelo-no-novo-projeto-v1'] };
  if (caminho === '/api/projetos/resumos') return [resumo(estado)];
  if (/^\/api\/projetos\/\d+$/.test(caminho)) return aqui('projeto-ci') && carregando ? PARADO : aqui('projeto-ci') && erro ? FALHA : projeto(estado);
  if (caminho.endsWith('/prontidao-disparo')) return { acao: 'disparar', pendencia: null };
  if (caminho.endsWith('/acessos')) return { recurso: 'projeto', projeto: 31, nome: 'Portal de pedidos', papel: 'dono', dono: { id: 1, login: 'ana.souza', nome: 'Ana Souza' }, acessos: [], candidatos: [] };
  if (caminho === '/api/remoto/maquinas') return [maquina()];
  if (caminho.endsWith('/retrato')) return { maquina: maquina(), recebidoEm: agora(), retrato: { contrato: 1, maquinaId: 'pc-da-ana', geradoEm: agora(), pendencias: [], fluxos: [], projetos: [] } };
  if (caminho.endsWith('/catalogo')) return { maquinaId: 'pc-da-ana', recebidoEm: lidaEm, catalogo: { contrato: 1, maquinaId: 'pc-da-ana', geradoEm: lidaEm, comandoId: null,
    workItems: [], fluxos: [], projetos: [], designs: [], membros: [], repositorios: catalogo.map(r => ({ nome: r.origem.replace('https://', '') })),
    produtos: [{ nome: 'Portal', rules: 4 }],
    // A antiga envia os modelos e não conhece o campo; a outra o conhece e não enviou nenhum.
    ...(estado === 'maquina-antiga' ? {} : { recursos: ['modelo-no-novo-projeto-v1'] }),
    ...(estado === 'maquina-sem-modelos' ? {} : { agentes: ['claude', 'claude:opus', 'claude:sonnet', 'codex', 'codex:gpt-6.1-sol'] }) } };
  if (caminho.endsWith('/conversa')) return { comandos: [], respostas: [], falas: [], ultimoEvento: 0 };
  if (caminho.endsWith('/push')) return { disponivel: false, chavePublica: null };
  return [];
}

/** O que o dev faria na tela, pelas ações reais dela: abrir o "Editar" ou o "+ Novo projeto" preenchido. */
function roteiro(tela, estado) {
  if (tela === 'empresa-conhecimento' && estado !== 'vazio') return `const b=document.querySelector('[aria-label="Editar https://github.com/acme/portal-web"]');if(b){b.click();return true;}`;
  if (tela !== 'board-novo-projeto') return '';
  const cheio = estado !== 'vazio';
  return `const d=document.querySelector('[role=dialog]');
    if(!d){[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='+ Novo projeto')?.click();return;}
    if(!d.querySelector('input[type=checkbox]'))return;
    const por=(e,v)=>{if(!e||e.value===v)return;Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,v);e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));};
    const marcar=t=>{const c=[...d.querySelectorAll('label')].find(l=>l.textContent.includes(t))?.querySelector('input');if(c&&!c.checked)c.click();};
    if(${cheio}){por(d.querySelector('input[type=text]'),'Portal de pedidos');['portal-api','portal-web','portal-docs','Portal ·'].forEach(marcar);
      por(d.querySelector('textarea'),'Permitir filtrar e exportar os pedidos.');}
    const s=d.querySelector('[aria-describedby=br-modelo-dica]');
    if(${estado === 'com-dados'}){if(!s)return;por(s,'claude:opus');}
    d.scrollTop=0;document.activeElement?.blur();return ${!['com-dados', 'vazio'].includes(estado)}||!!s;`;
}

function json(res, dados, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(dados)); }

/** Sobe a demonstração na porta e devolve o servidor já ouvindo; `pedidos` guarda o que o site mandou escrever. */
export async function subir(porta) {
  const pedidos = [];
  const servidor = createServer(async (req, res) => {
    try {
      const pedido = new URL(req.url, `http://127.0.0.1:${porta}`);
      const [daTela, doEstado] = (/democi=([\w-]+)\.([\w-]+)/.exec(req.headers.cookie ?? '') ?? []).slice(1);
      const tela = pedido.searchParams.get('tela') ?? daTela, estado = pedido.searchParams.get('estado') ?? doEstado;
      // O capturador headless impõe largura mínima à janela: a moldura põe a página real num iframe do tamanho exato, sem escala.
      if (pedido.pathname === '/__moldura') {
        const [largura, altura] = ['largura', 'altura'].map(l => Number(pedido.searchParams.get(l)));
        res.writeHead(200, { 'Content-Type': 'text/html' });
        return res.end(`<!doctype html><body style="margin:0;background:#fff"><iframe title="Site real" src="/__demo?tela=${encodeURIComponent(tela)}&estado=${encodeURIComponent(estado)}" style="display:block;border:0;width:${largura}px;height:${altura}px"></iframe>`);
      }
      if (pedido.pathname === '/__demo') {
        if (!telas[tela] || !estados.includes(estado)) { res.writeHead(400); return res.end('Tela ou estado desconhecido.'); }
        const gestor = tela === 'empresa-conhecimento';
        const sessao = { token: 'token-exclusivo-demonstracao', expiraEm: new Date(Date.now() + 86400_000).toISOString(), deveTrocarSenha: false, ehAdmin: false,
          login: gestor ? 'gestor.acme' : 'ana.souza', papel: gestor ? 'gestor' : 'dev', empresa: 'Acme', plano: 'pro', recursos: ['controle-remoto', 'projetos', 'design'] };
        res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': `democi=${tela}.${estado}; Path=/` });
        return res.end(`<script>sessionStorage.setItem('devkitpage.sessao',${JSON.stringify(JSON.stringify(sessao))});location.replace(${JSON.stringify(telas[tela])});</script>`);
      }
      if (pedido.pathname.startsWith('/api/')) {
        if (req.method !== 'GET') {
          let texto = ''; for await (const parte of req) texto += parte;
          const corpo = texto ? JSON.parse(texto) : null;
          pedidos.push({ metodo: req.method, caminho: pedido.pathname, corpo });
          return json(res, { ...corpo, estado: 'na-fila', criadoEm: agora(), expiraEm: new Date(Date.now() + 900_000).toISOString(), entregueEm: null, concluidoEm: null, erro: '' }, 202);
        }
        if (pedido.pathname.endsWith('/eventos')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); return res.end('event: ping\ndata: \n\n'); }
        const dados = responder(tela, estado, pedido.pathname);
        if (dados === PARADO) return;
        return Array.isArray(dados) && dados.length === 2 && typeof dados[1] === 'number' ? json(res, ...dados) : json(res, dados);
      }
      let arquivo = resolve(raiz, '.' + decodeURIComponent(pedido.pathname));
      if (arquivo !== raiz && !arquivo.startsWith(raiz + '/') && !arquivo.startsWith(raiz + '\\')) { res.writeHead(403); return res.end(); }
      if (!extname(arquivo) || !(await stat(arquivo).catch(() => null))?.isFile()) arquivo = resolve(raiz, 'index.html');
      let bytes = await readFile(arquivo);
      const passos = arquivo.endsWith('index.html') && roteiro(tela, estado);
      if (passos) bytes = Buffer.from(bytes.toString().replace('</body>', `<script>{const passo=()=>{${passos}};let voltas=0;
        const relogio=setInterval(()=>{const feito=passo();if(feito||++voltas>250){clearInterval(relogio);if(feito)document.documentElement.dataset.demo='pronta';}},100);}</script></body>`));
      res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(bytes);
    } catch (e) { if (!res.headersSent) res.writeHead(500); res.end(String(e)); }
  });
  await new Promise((pronto, falhou) => { servidor.once('error', falhou); servidor.listen(porta, '127.0.0.1', pronto); });
  return { servidor, pedidos, fechar: () => { servidor.closeAllConnections(); return new Promise(pronto => servidor.close(pronto)); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const porta = Number(process.argv[2] ?? 4193);
  await subir(porta);
  process.stdout.write(`Site real com dados isolados: http://127.0.0.1:${porta}/__demo?tela=empresa-conhecimento&estado=com-dados\n`);
}
