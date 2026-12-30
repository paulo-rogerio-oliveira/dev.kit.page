// Demonstração isolada (boards-estados, item 5): o dist real do site e DTOs de teste em memória, para recapturar a página
// do projeto e o Board. Nenhuma credencial, nenhuma escrita externa: o pedido à máquina para aqui, "na fila".
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const porta = Number(process.env.DEVKIT_DEMO_BOARDS_PORTA ?? process.argv[2] ?? 4187);
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
// (repo-e-matriz, item 3) Os estados do "+ Criar repositório" do Novo projeto, contra a proposta nd-board-novo-projeto v6: o painel
// aberto, o repositório incluído com o selo NOVO, a recusa da máquina de volta ao diálogo e o host antigo (sem o recurso).
const estadosDoRepositorioNovo = ['board-repositorio-novo-painel', 'board-repositorio-novo-incluido', 'board-repositorio-novo-recusado',
  'board-repositorio-novo-host-antigo', 'board-repositorio-novo-erro', 'board-repositorio-novo-sem-donos', 'board-repositorio-novo-concluido',
  // O aguardando: o pedido entra na fila e a máquina ainda não respondeu (o POST devolve na-fila, sem desfecho).
  'board-repositorio-novo-aguardando'];
/** Os estados em que o painel fica aberto na captura (o nome digitado, o erro de validação, o dono digitado). */
const estadosDoPainelAberto = ['board-repositorio-novo-painel', 'board-repositorio-novo-erro', 'board-repositorio-novo-sem-donos'];
/** O pedido concluído da demonstração (nada é criado em lugar nenhum) e o id fixo que a página usa nele. */
let concluidoDaDemo = null;
const idDaDemo = '0b6a1f2e-3c4d-4e5f-8a9b-c0d1e2f3a4b5';
const reciboDaDemo = nome => `Projeto '${nome}' criado (integracao-nfs-e-nacional, branch feature/dev/projeto-integracao-nfs-e-nacional), em rascunho: o plano, a aprovação e o disparo seguem no dev.kit. Repositório criado: https://github.com/paulo-rogerio-oliveira/portal-clientes (privado, com o develop como branch padrão). Já está em Projetos do site.`;
const estados = ['aguardando-disparo', 'aprovar', 'enviado', 'em-execucao', 'manual', 'leitor', 'board', 'board-novo-projeto', ...estadosDoRepositorioNovo];
/**
 * A recusa da máquina ao pedido com o repositório novo (nada é criado em lugar nenhum): a demonstração devolve o comando já no
 * estado final, com o motivo, para a captura não depender do tempo do SSE (o caminho pelo SSE é dos testes web).
 */
const recusaDaDemo = nome => `O projeto '${nome}' não foi criado. paulo-rogerio-oliveira/portal-clientes: Já existe um repositório com esse nome em paulo-rogerio-oliveira. Nenhum repositório foi criado`;
const agora = () => new Date().toISOString();
const disparo = '2026-11-27T19:40:00Z';

const item = (numero, titulo, onda, dependencias, workItemId, tipo = 'User Story') => ({ numero, titulo, descricao: '', fluxo: '14',
  repositorios: [], componentes: ['board'], dependencias, onda, workItemId, situacao: 'planejado', tipo, prioridade: 1, horas: 0,
  branch: '', agente: 'codex', modelo: 'gpt-6.1-sol' });
const plano = [
  item(1, 'Espelho configurável', 1, [], 813), item(5, 'Board web: Aprovar e Disparar', 1, [], 817),
  item(2, 'Separar Aprovar de Disparar', 2, [1], 814),
  item(3, 'Aplicar os estados', 3, [1, 2], 815), item(4, 'Desktop: nível e estados', 3, [1, 2], 816), item(6, 'Corrigir o nível do Bug', 3, [1], 818, 'Bug'),
];

/** O projeto do estado pedido: o mesmo plano, em cada ponto da vida dele. */
function projetoDo(estado) {
  const base = { id: 21, slug: 'boards-estados', nome: 'Projetos em qualquer nível do Boards', nivel: 'usuario', time: '',
    repositorios: ['https://github.com/paulo-rogerio-oliveira/git.kit', 'https://github.com/paulo-rogerio-oliveira/dev.kit.page'],
    branch: 'feature/dev/projeto-boards-estados', baseDoBranch: 'develop', semanaConvertida: false, anexos: [], autonomia: true, paralelismo: 2,
    definicao: 'Projetos em qualquer nível do Azure Boards, com Aprovar e Disparar separados e o ciclo de estados.', destinoDaPr: 'develop',
    situacao: 'aprovado', versao: 6, autor: 'Demonstração', atualizadoEm: agora(), podeApagar: true, papel: 'dono', featureId: 812, epicId: 0,
    iteracao: '', board: 'criar', fluxoPadrao: '14', agente: 'codex', modelo: 'gpt-6.1-sol', modelos: [{ agente: 'codex', modelo: 'gpt-6.1-sol' }],
    nivelNoBoard: 'feature', estadosNoBoard: { pai: { inicial: '', execucao: '', finalizacao: '' }, itens: { inicial: '', execucao: '', finalizacao: 'Resolved' } },
    disparadoEm: null, itens: plano, skillDoPacote: '', skillsDoPacote: [] };
  if (['aprovar', 'enviado'].includes(estado)) return { ...base, situacao: 'aguardando', featureId: 0, itens: plano.map(i => ({ ...i, workItemId: 0 })) };
  if (estado === 'em-execucao') return { ...base, disparadoEm: disparo, itens: plano.map(i => i.onda === 1 ? { ...i, situacao: 'rodando' } : i) };
  if (estado === 'manual') return { ...base, autonomia: false, disparadoEm: disparo, itens: plano.map(i => i.onda === 1 ? { ...i, situacao: 'integrado' } : i) };
  if (estado === 'leitor') return { ...base, papel: 'leitor' };
  return base;
}

function resumos(estado) {
  const p = projetoDo(estado);
  const resumo = (r, extra = {}) => ({ ...r, totalDeItens: r.itens.length, itensConcluidos: r.itens.filter(i => i.situacao === 'integrado').length,
    itensEmExecucao: r.itens.filter(i => i.situacao === 'rodando').length, itensComPergunta: 0, itensFalhos: 0, progresso: 0, temPendencias: false, ...extra });
  const outro = (id, slug, nome, situacao, extra = {}) => resumo({ ...p, id, slug, nome, situacao, itens: plano }, extra);
  return [resumo(p), outro(22, 'fixes', 'fixes', 'aprovado', { disparadoEm: '2026-11-25T12:00:00Z', itensConcluidos: 5 }),
    outro(23, 'runners', 'runners', 'aguardando'), outro(24, 'ajustes-2', 'ajustes_2', 'concluido', { itensConcluidos: 6 }),
    outro(25, 'artefato', 'artefato', 'rascunho')].map(({ itens, ...r }) => r);
}

const maquina = { maquinaId: 'desktop-paulo', nome: 'DESKTOP-PAULO', versaoDevKit: '211', origem: 'servico', appAberto: true,
  estadoDoAgente: 'ativo', turnoEmAndamento: false, conectada: true, ultimoHeartbeatEm: agora(), retratoGeradoEm: agora(), vinculada: true };
const itemNoRetrato = (numero, situacao, onda) => ({ numero, titulo: `Item ${numero}`, situacao, onda });
const retrato = () => ({ maquina: { ...maquina, ultimoHeartbeatEm: agora() }, recebidoEm: agora(), retrato: { contrato: 1, maquinaId: maquina.maquinaId,
  geradoEm: agora(), pendencias: [], fluxos: [{ id: 'exec-fixes-7', nome: 'Item 7 · fixes', etapa: 'Implementação', situacao: 'rodando', projeto: 'fixes', item: 7, agente: 'codex' }],
  projetos: [
    { slug: 'boards-estados', nome: 'Projetos em qualquer nível do Boards', situacao: 'aprovado', ondaAtual: 1, podeGerarArtefato: true,
      disparadoEm: null, itens: plano.map(i => itemNoRetrato(i.numero, 'planejado', i.onda)) },
    // (r3) A marca de disparo no retrato, sem item iniciado nem execução: o card mostra o projeto em execução.
    { slug: 'controle-v5', nome: 'controle-v5', situacao: 'aprovado', ondaAtual: 1, podeGerarArtefato: true, disparadoEm: disparo,
      itens: [itemNoRetrato(1, 'planejado', 1), itemNoRetrato(2, 'planejado', 2)] },
    { slug: 'fixes', nome: 'fixes', situacao: 'aprovado', ondaAtual: 3, podeGerarArtefato: true,
      itens: [itemNoRetrato(1, 'integrado', 1), itemNoRetrato(2, 'integrado', 2), itemNoRetrato(7, 'rodando', 3), itemNoRetrato(8, 'planejado', 4)] },
    { slug: 'runners', nome: 'runners', situacao: 'aguardando', ondaAtual: 0, podeGerarArtefato: true, itens: [itemNoRetrato(1, 'planejado', 1)] },
  ] } });

function json(res, dados, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(dados)); }
async function corpo(req) { let texto = ''; for await (const parte of req) texto += parte; return texto ? JSON.parse(texto) : null; }

export const servidor = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${porta}`);
    const contexto = new URL(req.headers.referer ?? url, url);
    const pedido = url.searchParams.get('estado') ?? url.searchParams.get('demoBoards') ?? contexto.searchParams.get('demoBoards') ?? 'aguardando-disparo';
    const estado = estados.includes(pedido) ? pedido : 'aguardando-disparo';
    // O capturador headless pode impor largura mínima à janela: a moldura põe a página real num iframe do tamanho exato,
    // sem escala, para a imagem de 390 ser o layout de 390 de verdade.
    if (url.pathname === '/__moldura') {
      const largura = Number(url.searchParams.get('largura') ?? 390), altura = Number(url.searchParams.get('altura') ?? 980);
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<!doctype html><html><body style="margin:0;background:#fff"><iframe title="Site real" src="/__boards?estado=${encodeURIComponent(estado)}"
        style="display:block;border:0;width:${largura}px;height:${altura}px"></iframe></body></html>`);
    }
    if (url.pathname === '/__boards') {
      const sessao = { token: 'token-exclusivo-demonstracao', expiraEm: new Date(Date.now() + 86400_000).toISOString(), deveTrocarSenha: false,
        login: 'admin', ehAdmin: true, papel: 'admin', empresa: null };
      const destino = estado.startsWith('board') ? `/board?aba=board&demoBoards=${encodeURIComponent(estado)}`
        : `/projetos?slug=boards-estados&visao=ondas&nivel=usuario&demoBoards=${encodeURIComponent(estado)}`;
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<script>sessionStorage.setItem('devkitpage.sessao',${JSON.stringify(JSON.stringify(sessao))});location.replace(${JSON.stringify(destino)});</script>`);
    }
    if (url.pathname.startsWith('/api/')) {
      const projeto = projetoDo(estado);
      if (url.pathname === '/api/projetos/resumos') return json(res, resumos(estado));
      if (/^\/api\/projetos\/\d+$/.test(url.pathname)) {
        const id = Number(url.pathname.split('/').at(-1));
        const resumo = resumos(estado).find(r => r.id === id);
        return id === projeto.id ? json(res, projeto) : resumo ? json(res, { ...projeto, ...resumo, itens: plano }) : json(res, { detail: 'Projeto não encontrado.' }, 404);
      }
      if (url.pathname.endsWith('/prontidao-disparo')) return json(res, { acao: url.searchParams.get('acao') ?? 'disparar', pendencia: null });
      if (url.pathname.endsWith('/acessos')) return json(res, { recurso: 'projeto', projeto: projeto.id, nome: projeto.nome, papel: projeto.papel,
        dono: { id: 1, login: 'admin', nome: '' }, acessos: [], candidatos: [] });
      if (url.pathname === '/api/remoto/maquinas') return json(res, [{ ...maquina, ultimoHeartbeatEm: agora() }]);
      if (url.pathname === '/api/remoto/comandos' && req.method === 'POST') {
        const novo = await corpo(req);
        const aceito = { ...novo, maquinaId: maquina.maquinaId, estado: 'na-fila', criadoEm: agora(), expiraEm: new Date(Date.now() + 900_000).toISOString(),
          entregueEm: null, concluidoEm: null, erro: '' };
        if (estado === 'board-repositorio-novo-recusado' && novo?.tipo === 'projeto')
          return json(res, { ...aceito, estado: 'recusado', concluidoEm: agora(), erro: recusaDaDemo(JSON.parse(novo.texto).nome) }, 202);
        if (estado === 'board-repositorio-novo-concluido' && novo?.tipo === 'projeto') {
          concluidoDaDemo = { ...aceito, estado: 'concluido', concluidoEm: agora() };
          return json(res, concluidoDaDemo, 202);
        }
        return json(res, aceito, 202);
      }
      if (url.pathname === '/api/projetos/recursos') return json(res, { recursos: estadosDoRepositorioNovo.includes(estado)
        ? ['ciclo-humano-item-v1', 'repositorio-novo-no-projeto-v1'] : ['ciclo-humano-item-v1'] });
      if (url.pathname.startsWith('/api/remoto/comandos/')) return json(res, { id: url.pathname.split('/').at(-1), maquinaId: maquina.maquinaId,
        tipo: 'projeto', texto: '', dispositivo: 'navegador', estado: 'na-fila', criadoEm: agora(), expiraEm: agora(), entregueEm: null, concluidoEm: null, erro: '' });
      // (repo-e-matriz, item 3) No concluído, um projeto só no retrato: o Desfecho da criação, abaixo dos projetos, fica à vista.
      if (url.pathname.endsWith('/retrato')) {
        const foto = retrato();
        return json(res, estado === 'board-repositorio-novo-concluido' ? { ...foto, retrato: { ...foto.retrato, projetos: foto.retrato.projetos.slice(0, 1) } } : foto);
      }
      if (url.pathname.endsWith('/decisoes')) return json(res, []);
      // (new-direction, item 10) No estado "board", o catálogo traz repositórios e os produtos das Rules: o "+ Novo projeto"
      // do Board mostra o seletor de produtos para a recaptura.
      if (url.pathname.endsWith('/catalogo')) return json(res, { maquinaId: maquina.maquinaId, recebidoEm: agora(), catalogo: { contrato: 1, maquinaId: maquina.maquinaId,
        geradoEm: agora(), comandoId: null, workItems: [], fluxos: [], projetos: [], designs: [], agentes: [], membros: [],
        repositorios: estado.startsWith('board') ? [{ nome: 'git.kit', branchPadrao: 'develop' }, { nome: 'dev.kit.page', branchPadrao: 'develop' },
          { nome: 'uau-fiscal-nfse-nacional-reforma-tributaria', branchPadrao: 'main' }] : [],
        produtos: estado.startsWith('board') ? [{ nome: 'UAU 2.0 — Fiscal e NFS-e Nacional (Reforma Tributária)', rules: 3 },
          { nome: 'UAU 2.0 — Financeiro e Contas a Pagar', rules: 1 }, { nome: 'dev.kit', rules: 4 }] : [],
        // (repo-e-matriz, item 3) A máquina que cria repositório anuncia o recurso e os donos do gh; a do host antigo, não.
        // O sem-donos é a máquina cujo gh não tem login: o recurso vai, os donos não.
        ...(estadosDoRepositorioNovo.includes(estado) && estado !== 'board-repositorio-novo-host-antigo'
          ? { recursos: ['repositorio-novo-no-projeto-v1'],
            ...(estado === 'board-repositorio-novo-sem-donos' ? {} : { donos: ['paulo-rogerio-oliveira', 'acme-demonstracao'] }) } : {}) } });
      // (repo-e-matriz, item 3) No concluído, a conversa já traz o recibo da máquina ao pedido de id fixo da demonstração: o comando
      // concluído que o POST devolve o encontra na hora, sem depender do intervalo do SSE na captura.
      if (url.pathname.endsWith('/conversa')) return json(res, { comandos: [], falas: [], ultimoEvento: 0,
        respostas: estado === 'board-repositorio-novo-concluido' ? [{ id: `r-${idDaDemo}`, maquinaId: maquina.maquinaId, comandoId: idDaDemo, tipo: 'concluido',
          texto: reciboDaDemo('Integração NFS-e Nacional da Reforma Tributária (cTribNac, cNBS, IBS e CBS) no UAU 2.0'), geradaEm: agora(), recebidaEm: agora() }] : [] });
      if (url.pathname.endsWith('/eventos')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        // (repo-e-matriz, item 3) O recibo da máquina ao pedido concluído, como a API o publica; o cursor do site não o repete.
        return res.end('event: ping\ndata: \n\n');
      }
      if (url.pathname.endsWith('/push')) return json(res, { disponivel: false, chavePublica: null });
      return json(res, []);
    }
    let arquivo = resolve(raiz, '.' + decodeURIComponent(url.pathname));
    if (arquivo !== raiz && !arquivo.startsWith(raiz + '/') && !arquivo.startsWith(raiz + '\\')) { res.writeHead(403); return res.end(); }
    if (!extname(arquivo) || !(await stat(arquivo).catch(() => null))?.isFile()) arquivo = resolve(raiz, 'index.html');
    let bytes = await readFile(arquivo);
    // Aprovar e enviado abrem o pedido pela ação real da tela; o enviado escolhe a máquina e envia, como o dev faria.
    if (arquivo.endsWith('index.html') && ['aprovar', 'enviado'].includes(estado)) bytes = Buffer.from(bytes.toString().replace('</body>', `<script>
      const estadoDaDemo=${JSON.stringify(estado)};let fase=0;
      const acao=new MutationObserver(()=>{
        const aprovar=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().endsWith('Aprovar plano'));
        if(fase===0&&aprovar&&!aprovar.disabled){fase=1;aprovar.click();if(estadoDaDemo==='aprovar')acao.disconnect();return;}
        const enviar=[...document.querySelectorAll('button')].find(b=>b.textContent==='Enviar pedido');
        if(fase===1&&enviar&&!enviar.disabled){fase=2;acao.disconnect();enviar.click();}
      });acao.observe(document.body,{childList:true,subtree:true,attributes:true});
    </script></body>`));
    // (new-direction, item 10) O "+ Novo projeto" do Board aberto pela ação real da tela, com o nome, o repositório e dois
    // produtos marcados como o dev faria: a recaptura do seletor "Produtos (da máquina e do site)" contra a proposta v2.
    if (arquivo.endsWith('index.html') && estado === 'board-novo-projeto') bytes = Buffer.from(bytes.toString().replace('</body>', `<script>
      const nomeDaDemo='Integração NFS-e Nacional da Reforma Tributária (cTribNac, cNBS, IBS e CBS) no UAU 2.0';
      const marcar=t=>{const c=[...document.querySelectorAll('[role=dialog] label')].find(l=>l.textContent.includes(t))?.querySelector('input');if(c&&!c.checked)c.click();};
      let aberto=false,voltas=0;
      const passo=setInterval(()=>{
        if(++voltas>60){clearInterval(passo);return;}
        const novo=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='+ Novo projeto');
        if(!aberto){if(novo){aberto=true;novo.click();}return;}
        const nome=document.querySelector('[role=dialog] input[type=text]');
        if(!nome||!document.querySelector('[role=dialog] input[type=checkbox]'))return;
        if(nome.value!==nomeDaDemo){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(nome,nomeDaDemo);nome.dispatchEvent(new Event('input',{bubbles:true}));}
        marcar('uau-fiscal');marcar('Fiscal e NFS-e Nacional');marcar('dev.kit ·');
      },250);
    </script></body>`));
    // (repo-e-matriz, item 3) O mesmo Novo projeto, e o "+ Criar repositório" pela ação real: o painel aberto com o nome; incluído
    // (o selo NOVO na lista); incluído e enviado, com a recusa da máquina de volta ao diálogo; e o host antigo, sem o link.
    if (arquivo.endsWith('index.html') && estadosDoRepositorioNovo.includes(estado)) bytes = Buffer.from(bytes.toString().replace('</body>', `<script>
      const estadoDaDemo=${JSON.stringify(estado)};
      let idArmado=false;
      if(estadoDaDemo==='board-repositorio-novo-concluido'){const original=crypto.randomUUID.bind(crypto);
        crypto.randomUUID=()=>{if(idArmado){idArmado=false;return ${JSON.stringify(idDaDemo)};}return original();};}
      const nomeDaDemo='Integração NFS-e Nacional da Reforma Tributária (cTribNac, cNBS, IBS e CBS) no UAU 2.0';
      const digitar=(campo,valor)=>{if(campo.value!==valor){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(campo,valor);campo.dispatchEvent(new Event('input',{bubbles:true}));}};
      const marcar=t=>{const c=[...document.querySelectorAll('[role=dialog] label')].find(l=>l.textContent.includes(t))?.querySelector('input');if(c&&!c.checked)c.click();};
      const botao=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t);
      let fase=0,voltas=0;
      const passo=setInterval(()=>{
        if(++voltas>120){clearInterval(passo);return;}
        if(fase===0){const novo=botao('+ Novo projeto');if(novo){fase=1;novo.click();}return;}
        const nome=document.querySelector('[role=dialog] input[type=text]');
        if(!nome||!document.querySelector('[role=dialog] input[type=checkbox]'))return;
        if(fase===1){digitar(nome,nomeDaDemo);marcar('uau-fiscal');marcar('Fiscal e NFS-e Nacional');marcar('dev.kit ·');
          if(estadoDaDemo==='board-repositorio-novo-host-antigo'){if(document.querySelector('[role=note]'))clearInterval(passo);return;}
          const link=botao('+ Criar repositório');if(link){fase=2;link.click();}return;}
        const painel=document.querySelector('#br-criar-repositorio');
        if(fase===2&&painel){const campos=painel.querySelectorAll('input[type=text]');
          digitar(campos[0],estadoDaDemo==='board-repositorio-novo-erro'?'portal clientes':'portal-clientes');
          if(estadoDaDemo==='board-repositorio-novo-sem-donos'&&campos[1])digitar(campos[1],'nova-org-demonstracao');
          fase=3;return;}
        if(fase===3){if(${JSON.stringify(estadosDoPainelAberto)}.includes(estadoDaDemo)){clearInterval(passo);return;}
          const incluir=botao('Incluir no projeto');if(incluir&&!incluir.disabled){incluir.click();fase=4;}return;}
        if(fase===4){if(estadoDaDemo==='board-repositorio-novo-incluido'){clearInterval(passo);return;}
          const criar=botao('Criar no dev.kit');if(criar&&!criar.disabled){idArmado=estadoDaDemo==='board-repositorio-novo-concluido';criar.click();fase=5;if(estadoDaDemo!=='board-repositorio-novo-concluido')clearInterval(passo);}return;}
        // O concluído: o diálogo fechou; o desfecho com o recibo fica no painel, abaixo dos projetos, e a demonstração rola até ele.
        const desfecho=document.querySelector('[aria-label="Desfecho da criação"]');
        if(fase===5&&desfecho&&desfecho.textContent.includes('Repositório criado')){desfecho.scrollIntoView({block:'center'});clearInterval(passo);}
      },250);
    </script></body>`));
    res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(bytes);
  } catch (e) { if (!res.headersSent) res.writeHead(500); res.end(String(e)); }
}).listen(porta, '127.0.0.1', () => process.stdout.write(`Site real com dados isolados: http://127.0.0.1:${porta}/__boards?estado=aguardando-disparo\n`));
