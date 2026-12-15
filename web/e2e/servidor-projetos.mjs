// Somente demonstração/teste local: serve o dist real e encaminha /api à API com SQLite descartável.
import { createServer, request as proxyRequest } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../dist');
const api = `http://localhost:${process.env.DEVKIT_E2E_API_PORT ?? 5199}`;
const porta = Number(process.env.DEVKIT_E2E_WEB_PORT ?? 4199);
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const falhasDoDetalhe = new Set();
// (visual · item 8, proposta fixes-board-ondas v37) O projeto "visual" da proposta: a onda 1 com o 1 e o 2 integrados e o 5
// rodando, a 2 com o 3 (depende do 2) pronto e a 3 com o 4 (do 2 e do 3); a matriz definida, para a prontidão passar.
// (avaliação visual) No -adiantada, o 3 já roda (a onda 2 adiantada); no -bloqueado, o 4 está sem agente e modelo, e a
// prontidão do site segura o Disparar onda com o motivo.
async function semearVisual(headers, existentes, modelo, estado) {
  const gitkit = [modelo.repositorios[0]];
  const item = (numero, titulo, onda, situacao, dependencias, componentes, repositorios = [], fluxo = 'ref:basico:implementar-tela-de-projeto@4c6f0e5a') =>
    ({ numero, titulo, descricao: 'Dados fictícios da demonstração do Disparar onda N.', fluxo, repositorios, componentes, dependencias, onda,
      workItemId: 0, situacao, agente: 'claude', modelo: 'opus' });
  // (fechamento do item 9) O -manual: sem autonomia e com a onda 1 toda integrada, é a onda 2 que espera o disparo — a ação do
  // topo (boards-estados, item 5) oferece o Disparar onda 2, e o título da onda não repete o botão.
  const manual = estado === 'ondas-disparar-manual';
  const visual = { ...modelo, slug: 'visual', nome: 'visual', branch: 'feature/dev/projeto-visual', paralelismo: 2, autonomia: !manual,
    agente: 'claude', modelo: 'opus', modelos: [{ agente: 'claude', modelo: 'opus' }], fluxoPadrao: '', definicao: 'Disparar uma onda à mão (demonstração).',
    versao: existentes.find(p => p.slug === 'visual')?.versao ?? null, itens: [
      item(1, 'Skill de pacote por repositório', 1, 'integrado', [], ['artefatos-pacote']),
      item(2, 'Com você: filtro e pesquisa consistentes', 1, 'integrado', [], ['com-voce'], gitkit),
      item(5, 'Propostas rápidas', 1, manual ? 'integrado' : 'rodando', [], ['design'], [], 'ref:basico:implementar-item-de-projeto@4c6f0e5a'),
      item(3, 'Cancelar encerra tasks e fluxos', 2, estado === 'ondas-disparar-adiantada' ? 'rodando' : 'planejado', [2], ['projetos-ciclo'], gitkit),
      { ...item(4, 'Acompanhar no desktop, no Board e no devcli', 3, 'planejado', [2, 3], ['acompanhar-projeto']),
        ...(estado === 'ondas-disparar-bloqueado' ? { agente: '', modelo: '' } : {}) },
    ] };
  const escrita = await fetch(`${api}/api/projetos`, { method: 'PUT', headers, body: JSON.stringify(visual) });
  if (!escrita.ok) throw new Error(`Semente do visual recusada: ${escrita.status} ${await escrita.text()}`);
  const componentes = [{ id: 'ondas', nome: 'Plano em ondas', orientacao: '' }];
  const layers = [{ id: 'servico', nome: 'Serviço', orientacao: '' }];
  const documentos = [
    ['mapa', 'visual-demo', { contrato: 1, aplicacao: 'visual-demo', tipo: 'mapa', id: 'visual-demo', projeto: 'visual',
      mapa: { nome: 'dev.kit · demonstração', repositorios: modelo.repositorios, componentes, layers, relacoes: [] } }],
    ['matriz', 'visual', { contrato: 1, aplicacao: 'visual-demo', tipo: 'matriz', id: 'visual', projeto: 'visual', matriz: { revisaoDoMapa: 1, componentes, layers,
      celulas: [{ id: 'ondas-servico', componente: 'ondas', layer: 'servico', obrigacao: 'alterar', aplicavel: true, justificativa: 'Demonstração do Disparar onda N.',
        origem: 'Demonstração', responsaveis: [1, 2, 3, 4, 5].map(n => ({ id: `item-${n}`, item: n })), criterio: 'Conferir a onda pedida.',
        evidenciaEsperada: 'Captura da demonstração.' }] } }],
  ];
  // Idempotente: a demonstração reabre o mesmo cenário, e a gravação repetida na versão 0 é recusada (já definida).
  for (const [tipo, id, documento] of documentos)
    await fetch(`${api}/api/matrix/visual-demo/${tipo}/${id}?aplicar=true`, { method: 'PUT', headers, body: JSON.stringify({ versaoEsperada: 0, documento }) });
}
async function demonstracao(res, url) {
  const estado = url.searchParams.get('estado') ?? 'plano';
  // (boards-estados, item 5) O disparado tem projeto próprio: a API preserva a marca quando o envio seguinte não a traz, e o
  // fixes continua aguardando o disparo nos outros estados.
  const principal = estado === 'sem-itens' ? 'fixes-sem-itens' : estado === 'disparado' ? 'fixes-disparado' : 'fixes';
  let login = await fetch(`${api}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: 'admin', senha: 'senhaNovaE2e2026' }) });
  if (!login.ok) {
    const inicial = await fetch(`${api}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: 'admin', senha: 'senhaInicialE2e2026' }) });
    const sessao = await inicial.json();
    login = await fetch(`${api}/api/auth/trocar-senha`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessao.token}` }, body: JSON.stringify({ senhaAtual: 'senhaInicialE2e2026', novaSenha: 'senhaNovaE2e2026' }) });
  }
  if (!login.ok) throw new Error(`Login da base temporária recusado: ${login.status}`);
  const sessao = await login.json();
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${sessao.token}` };
  const existentes = await (await fetch(`${api}/api/projetos`, { headers })).json();
  const modelo = JSON.parse(await readFile(resolve(aqui, 'projetos-demo.json'), 'utf8'));
  for (const [slug, nome] of [[principal, estado === 'sem-itens' ? 'fixes · plano vazio' : estado === 'disparado' ? 'fixes · disparado' : 'fixes'], ['runners', 'runners'], ['ajustes-2', 'ajustes_2']]) {
    const p = { ...modelo, slug, nome, versao: existentes.find(p => p.slug === slug)?.versao ?? null };
    if (estado === 'sem-itens' && slug === principal) p.itens = [];
    if (estado === 'disparado' && slug === principal) p.disparadoEm = '2026-11-27T19:40:00Z';
    if (estado.startsWith('detalhe-') && slug === 'runners') p.itens = p.itens.map(i => ({ ...i, titulo: 'runners: ' + i.titulo }));
    if (url.searchParams.get('estado') === 'modelos') { p.agente = ''; p.modelo = ''; p.modelos = []; p.itens = p.itens.map(i => ({ ...i, agente: '', modelo: '' })); }
    const escrita = await fetch(`${api}/api/projetos`, { method: 'PUT', headers, body: JSON.stringify(p) });
    if (!escrita.ok) throw new Error(`Semente temporária recusada: ${escrita.status} ${await escrita.text()}`);
  }
  const ondasDoVisual = estado.startsWith('ondas-disparar');
  if (ondasDoVisual) await semearVisual(headers, existentes, modelo, estado);
  const projetos = await (await fetch(`${api}/api/projetos/resumos`, { headers })).json();
  const alvo = projetos.find(p => p.slug === 'runners').id;
  falhasDoDetalhe.delete(alvo);
  const entrada = estado.startsWith('entrada-');
  const destino = ondasDoVisual ? `/projetos?slug=visual&visao=ondas&nivel=usuario&demonstracao=${encodeURIComponent(estado)}`
    : `/projetos?${entrada ? '' : `slug=${principal}&visao=${estado === 'plano' ? 'plano' : 'ondas'}&`}nivel=usuario&extra=contexto&demonstracao=${encodeURIComponent(estado)}&alvo=${alvo}`;
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
  res.end(`<script>sessionStorage.setItem('devkitpage.sessao',${JSON.stringify(JSON.stringify(sessao))});location.replace(${JSON.stringify(destino)});</script>`);
}
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${porta}`);
    if (url.pathname === '/__demo' && process.env.DEVKIT_DEMO_PROJETOS === '1') return await demonstracao(res, url);
    if (url.pathname.startsWith('/api/')) {
      const contexto = new URL(req.headers.referer ?? `http://localhost:${porta}`);
      const estado = contexto.searchParams.get('demonstracao');
      const alvo = Number(contexto.searchParams.get('alvo'));
      if (url.pathname === '/api/projetos/resumos' && estado === 'entrada-unica') {
        // Projeção controlada de uma única opção, com dados reais do mesmo cadastro/API.
        const resposta = await fetch(api + url.pathname, { headers: { Authorization: req.headers.authorization ?? '' } });
        res.writeHead(resposta.status, { 'Content-Type': 'application/json' });
        return res.end(resposta.ok ? JSON.stringify((await resposta.json()).filter(p => p.slug === 'fixes')) : await resposta.text());
      }
      if (['detalhe-erro', 'detalhe-recuperado'].includes(estado) && url.pathname === `/api/projetos/${alvo}` && !falhasDoDetalhe.has(alvo)) {
        falhasDoDetalhe.add(alvo);
        res.writeHead(503, { 'Content-Type': 'application/json' });
        return res.end('{"detail":"Detalhe temporariamente indisponível (proxy isolado)."}');
      }
      if (url.pathname === '/api/projetos/resumos' && ['erro', 'vazio'].includes(estado)) {
        res.writeHead(estado === 'erro' ? 503 : 200, { 'Content-Type': 'application/json' }); return res.end(estado === 'erro' ? '{"detail":"Rede temporariamente indisponível (demonstração isolada)."}' : '[]');
      }
      if (url.pathname === '/api/projetos/resumos' && estado === 'carregando') await new Promise(r => setTimeout(r, 15_000));
      // (visual · item 8) A máquina e a fila fictícias do Disparar onda N: a lista com a máquina da proposta, e o pedido aceito
      // "na-fila" sem host de verdade — o que o host faz com ele (as recusas, o recibo) é coberto no git.kit.
      if (estado?.startsWith('ondas-disparar') && url.pathname === '/api/remoto/maquinas') {
        res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('[{"maquinaId":"desktop-paulo","nome":"DESKTOP-PAULO"}]');
      }
      if (estado?.startsWith('ondas-disparar') && url.pathname.startsWith('/api/remoto/comandos')) {
        let corpo = ''; for await (const parte of req) corpo += parte;
        const id = req.method === 'POST' ? JSON.parse(corpo || '{}').id : url.pathname.split('/').pop();
        res.writeHead(req.method === 'POST' ? 202 : 200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ id, estado: 'na-fila', erro: '' }));
      }
      const proxy = proxyRequest(new URL(req.url, api), { method: req.method, headers: req.headers }, resposta => {
        res.writeHead(resposta.statusCode, resposta.headers); resposta.pipe(res);
      });
      proxy.on('error', e => { if (!res.headersSent) res.writeHead(502); res.end(e.message); }); req.pipe(proxy); return;
    }
    let arquivo = resolve(raiz, '.' + decodeURIComponent(url.pathname));
    if (!arquivo.startsWith(raiz + '/') && !arquivo.startsWith(raiz + '\\') && arquivo !== raiz) { res.writeHead(403); return res.end(); }
    if (!extname(arquivo) || !(await stat(arquivo).catch(() => null))?.isFile()) arquivo = resolve(raiz, 'index.html');
    let bytes = await readFile(arquivo);
    const estado = url.searchParams.get('demonstracao');
    if (arquivo.endsWith('index.html') && process.env.DEVKIT_DEMO_PROJETOS === '1' && ['novo-item', 'inclusao-persistida'].includes(estado)) {
      const preparar = `<script>
        const estadoDaInclusao=${JSON.stringify(estado)};
        const observerDaInclusao=new MutationObserver(async()=>{
          const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='+ Item');if(!b)return;
          observerDaInclusao.disconnect();b.click();if(estadoDaInclusao==='novo-item')return;
          await new Promise(r=>setTimeout(r,50));
          const campos=document.querySelectorAll('dialog input');
          for(const [campo,valor] of [[campos[0],'Desktop: Ondas e modal'],[campos[2],'web/novo-item']]){
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(campo,valor);campo.dispatchEvent(new Event('input',{bubbles:true}));
          }
          const modelo=document.querySelectorAll('dialog select')[1];
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(modelo,'codex\\ngpt-6.1-sol');modelo.dispatchEvent(new Event('change',{bubbles:true}));
          await new Promise(r=>setTimeout(r,0));document.querySelector('dialog form').requestSubmit();
        });observerDaInclusao.observe(document.body,{childList:true,subtree:true});
      </script>`;
      bytes = Buffer.from(bytes.toString().replace('</body>', preparar + '</body>'));
    }
    if (arquivo.endsWith('index.html') && process.env.DEVKIT_DEMO_PROJETOS === '1' && (estado?.startsWith('detalhe-') || estado === 'sem-resultados')) {
      const preparar = `<script>
        const estadoDaCaptura=${JSON.stringify(estado)}, alvoDaCaptura=${JSON.stringify(url.searchParams.get('alvo'))};
        if(estadoDaCaptura==='detalhe-carregando'){
          const fetchReal=window.fetch.bind(window);let reter=true,liberar;
          window.fetch=(...args)=>fetchReal(...args).then(async resposta=>{
            if(reter && new URL(String(args[0]),location.href).pathname==='/api/projetos/'+alvoDaCaptura){
              await resposta.clone().arrayBuffer();await new Promise(r=>liberar=r);
            }return resposta;
          });
          document.addEventListener('click',e=>{if(e.target.closest('button')?.textContent.includes('Atualizar')){reter=false;liberar?.();}},true);
        }
        let mudou=false;
        const observerDaCaptura=new MutationObserver(()=>{
          if(!mudou && document.querySelector('[aria-label="Editar item 4"]')){
            mudou=true;
            const campo=document.querySelector(estadoDaCaptura==='sem-resultados'?'[aria-label="Buscar item"]':'[aria-label="Projeto ativo"]');
            const tipo=estadoDaCaptura==='sem-resultados'?HTMLInputElement:HTMLSelectElement;
            Object.getOwnPropertyDescriptor(tipo.prototype,'value').set.call(campo,estadoDaCaptura==='sem-resultados'?'Busca sem correspondência':alvoDaCaptura);
            campo.dispatchEvent(new Event(estadoDaCaptura==='sem-resultados'?'input':'change',{bubbles:true}));
          }
          if(estadoDaCaptura==='detalhe-recuperado'){
            const reler=[...document.querySelectorAll('button')].find(b=>b.textContent==='Reler projeto');
            if(reler){observerDaCaptura.disconnect();reler.click();}
          }
        });observerDaCaptura.observe(document.body,{childList:true,subtree:true});
      </script>`;
      bytes = Buffer.from(bytes.toString().replace('</body>', preparar + '</body>'));
    }
    if (arquivo.endsWith('index.html') && process.env.DEVKIT_DEMO_PROJETOS === '1' && ['ondas-disparar-pedido', 'ondas-disparar-enviado'].includes(estado)) {
      // (visual · item 8) A captura com o pedido aberto: o clique no Disparar onda 2 assim que a prontidão o habilita. No -enviado,
      // o Enviar pedido também, assim que a lista de máquinas o habilita: o cartão fecha e o estado do pedido aparece na aba.
      const preparar = `<script>
        const enviarDaOnda=${JSON.stringify(estado === 'ondas-disparar-enviado')};let abertoDaOnda=false;
        const observerDaOnda=new MutationObserver(()=>{
          if(!abertoDaOnda){
            const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='Disparar onda 2'&&!b.disabled);if(!b)return;
            abertoDaOnda=true;b.click();if(!enviarDaOnda)observerDaOnda.disconnect();return;
          }
          const e=[...document.querySelectorAll('button')].find(b=>b.textContent==='Enviar pedido'&&!b.disabled);if(!e)return;
          observerDaOnda.disconnect();e.click();
        });observerDaOnda.observe(document.body,{childList:true,subtree:true,attributes:true});
      </script>`;
      bytes = Buffer.from(bytes.toString().replace('</body>', preparar + '</body>'));
    }
    if (arquivo.endsWith('index.html') && process.env.DEVKIT_DEMO_PROJETOS === '1' && ['modal', 'conflito', 'salvo'].includes(estado)) {
      const preparar = `<script>
        const estado=${JSON.stringify(estado)};
        const observer=new MutationObserver(async()=>{
          const b=document.querySelector('[aria-label="Editar item 4"]'); if(!b)return;
          observer.disconnect(); b.click(); if(estado==='modal')return;
          await new Promise(r=>setTimeout(r,50));
          const headers={'Content-Type':'application/json',Authorization:'Bearer '+JSON.parse(sessionStorage.getItem('devkitpage.sessao')).token};
          const resumos=await(await fetch('/api/projetos/resumos',{headers})).json();
          const id=resumos.find(p=>p.slug==='fixes').id;
          const atual=await(await fetch('/api/projetos/'+id,{headers})).json();
          if(estado==='conflito'){
            const i=atual.itens.find(i=>i.numero===5);
            await fetch('/api/projetos/'+id+'/itens/5',{method:'PUT',headers,body:JSON.stringify({versaoEsperada:atual.versao,titulo:'Edição de outro cliente',descricao:i.descricao,fluxo:i.fluxo,agente:i.agente,modelo:i.modelo,dependencias:i.dependencias,componentes:i.componentes,prioridade:i.prioridade})});
          }
          const campo=document.querySelector('dialog input');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(campo,estado==='salvo'?'Edição persistida na API':'Rascunho preservado');
          campo.dispatchEvent(new Event('input',{bubbles:true}));
          await new Promise(r=>setTimeout(r,0)); document.querySelector('dialog form').requestSubmit();
        });observer.observe(document.body,{childList:true,subtree:true});
      </script>`;
      bytes = Buffer.from(bytes.toString().replace('</body>', preparar + '</body>'));
    }
    res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(bytes);
  } catch (e) { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end(e.message); }
}).listen(porta, '127.0.0.1', () => process.stdout.write(`Demonstração local: http://127.0.0.1:${porta}\n`));
