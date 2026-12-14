// Demonstração isolada: dist real do Board e DTOs de teste em memória. Nenhuma credencial ou escrita externa.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const porta = Number(process.env.DEVKIT_DEMO_PACOTE_PORTA ?? process.argv[2] ?? 4186);
const cenarios = new Map();
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const agora = () => new Date().toISOString();
const repositorios = ['https://github.com/acme/git.kit', 'https://github.com/acme/dev.kit.page', 'https://github.com/acme/portal-web'];
// Projeção real do host: a API de projetos conserva URL, mas o retrato publica host/caminho.
const nomeNoRetrato = repo => { const url = new URL(repo); return (url.hostname + url.pathname).replace(/\/+$/, '').replace(/\.git$/i, ''); };
const pedidoAtual = 'a'.repeat(32), pedidoAnterior = 'b'.repeat(32);
// (projeto visual, item 1) A skill do pacote de CADA repositório, como o host a resolve: a específica no git.kit, a global no
// dev.kit.page — no estado skill-legado, sem a global, vale ali a escolha antiga do projeto — e a prévia nativa do front.
const ehWeb = i => i === 2;
// (projeto visual, item 7) A prévia LOCAL do front: o dev.kit.page gera o pacote da API e a prévia do front Vite, sem Static Web
// Apps; no "-aberta", o painel já pediu ao app do dev para abri-la (o "Abrir no app do dev"). No previa-destino, a prévia do
// dev.kit.page ficou local pelo destino incompleto (o Configurar aberto); no previa-registro, o destino está configurado e a
// prévia do dev.kit.page ficou com o registro pendente (a retentativa) — as ações da prévia agrupada, como as da prévia sozinha.
// No previa-registro-tentada, a retentativa já foi acionada (o pedido aceito na fila e o botão desabilitado: um pedido remoto
// por vez); no previa-vencida, a prévia agrupada foi publicada no Static Web Apps e o link dela venceu.
const comPrevia = estado => estado.startsWith('previa-');
const previaNoSwa = estado => ['previa-registro', 'previa-registro-tentada', 'previa-vencida'].includes(estado);
const detalheDaPrevia = pasta => `O app serve ${pasta} numa porta local e abre no navegador · sem URL da API de teste, abre com o aviso “API não configurada”`;
const previaDoFront = { produtor: { nome: 'Vite', tipo: 'previa', origem: 'nativo' }, motivo: 'web', formato: 'preview', aplicavel: true, local: true };
const previaDoDevKitPage = estado => estado === 'previa-vencida'
  ? { estado: 'publicado', etapa: 'concluido', detalhe: 'Prévia publicada no Static Web Apps (ambiente fixes-dev-kit-page).', idRemoto: 60,
    link: `http://127.0.0.1:${porta}/resultado-demo/previa-dev-kit-page`, validoAte: new Date(Date.now() - 60_000).toISOString() }
  : previaNoSwa(estado)
  ? { estado: 'registro-pendente', etapa: 'registro', detalhe: 'Publicada no Static Web Apps (ambiente fixes-dev-kit-page); o registro no dev.kit.page ficou pendente.' }
  : { estado: 'local-pronto', etapa: 'local-pronto', detalhe: (estado === 'previa-destino'
    ? 'Destino do Static Web Apps incompleto (app, grupo e assinatura): a prévia ficou local. ' : '') + detalheDaPrevia('web/dist') };
const skillDe = (estado, i) => ehWeb(i) ? null : i === 0 ? { nome: 'empacotar-gitkit', origem: 'especifica' }
  : estado === 'skill-legado' ? { nome: 'pacote-demo', origem: 'legado' } : { nome: 'empacotar-padrao', origem: 'global' };
const rotuloCurto = { especifica: 'específica', global: 'global', legado: 'legado' };
// Onde o filtro da escolha antiga (pacote-demo) aceita o repositório: o git.kit, como na proposta v70; no skill-legado, também
// o dev.kit.page, onde ela vale de fato por não haver global.
const legadoAceitoEm = (estado, i) => estado === 'skill-legado' ? !ehWeb(i) : i === 0;
// O que o host manda por repositório: o produtor (nome, tipo e origem), o motivo, o formato e onde o legado é aceito — nunca o
// comando da skill.
const previsaoDe = (estado, i) => {
  const skill = skillDe(estado, i);
  const base = skill ? { produtor: { nome: skill.nome, tipo: 'skill', origem: skill.origem }, motivo: `skill ${skill.nome} (${rotuloCurto[skill.origem]}): comando direto`, formato: 'pacote' }
    : comPrevia(estado) ? { ...previaDoFront, motivo: '.', local: !previaNoSwa(estado) }
    : { produtor: { nome: '', tipo: 'previa', origem: 'nativo' }, motivo: 'Front Vite', formato: 'preview' };
  return { ...base, legadoAceito: legadoAceitoEm(estado, i) };
};
// A previsão de cada repositório como o host a manda: com a API e o front (o dev.kit.page), o pacote e a prévia do front.
const previsoesDe = (estado, i) => [previsaoDe(estado, i),
  ...(comPrevia(estado) && i === 1 ? [{ ...previaDoFront, local: !previaNoSwa(estado), legadoAceito: false }] : [])];
function cenario(estado) {
  if (cenarios.has(estado)) return cenarios.get(estado);
  const projeto = { id: 11, slug: 'fixes', nome: 'fixes', nivel: 'usuario', time: '', repositorios, branch: 'feature/dev/projeto-fixes',
    semanaConvertida: false, definicao: 'Pacote do projeto integrado.', anexos: [], autonomia: true, paralelismo: 3, destinoDaPr: 'develop',
    situacao: 'aprovado', versao: 7, autor: 'Demonstração', atualizadoEm: agora(), itens: [], podeApagar: false, featureId: 0, epicId: 0,
    iteracao: '', board: 'nao', papel: estado === 'leitor' ? 'leitor' : 'editor', skillDoPacote: 'pacote-demo',
    skillsDoPacote: [{ nome: 'pacote-demo', tipo: 'somente-comando' }, { nome: 'pacote-com-parametros', tipo: 'com-parametros' }] };
  const resultado = (i, antigo = false) => {
    const web = ehWeb(i);
    const skill = skillDe(estado, i);
    const ciclo = antigo ? 'publicado' : estado === 'gerando' ? 'agente-pendente' : estado === 'falhou' ? 'falhou'
      : comPrevia(estado) && web ? (previaNoSwa(estado) ? 'publicado' : 'local-pronto')
      : estado === 'local' ? 'local-pronto' : web ? 'nao-aplicavel' : 'publicado';
    return { id: (antigo ? 1 : 7) + i, projetoId: 11, tipo: web ? 'preview' : 'pacote', repositorio: repositorios[i],
      sha: (web ? '7' : i ? '9' : '8').repeat(40), situacao: ciclo === 'falhou' ? 'falhou' : ciclo === 'agente-pendente' ? 'gerando' : 'pronto',
      link: ciclo === 'publicado' ? `http://127.0.0.1:${porta}/resultado-demo/${web ? 'previa' : 'pacote.zip'}` : '',
      validoAte: ciclo === 'publicado' ? new Date(Date.now() + (estado === 'vencido' && !antigo ? -60000 : 23 * 3600_000)).toISOString() : null,
      hash: web ? '' : 'a'.repeat(64), tamanho: web ? 0 : i ? 12_800_000 : 43_200_000, ambiente: web ? 'fixes' : '',
      detalhe: antigo ? 'Resultado anterior da demonstração.' : ciclo === 'agente-pendente' ? 'Agente resolvendo os parâmetros da skill.'
        : ciclo === 'falhou' ? 'SDK necessário ausente no host. Instale a capacidade indicada pelo serviço antes de gerar novamente.'
          : ciclo === 'local-pronto' && comPrevia(estado) ? detalheDaPrevia('dist')
          : ciclo === 'local-pronto' ? 'Resultado local preservado. O registro remoto ainda não foi concluído.'
          : ciclo === 'publicado' && web && comPrevia(estado) ? 'Prévia publicada no Static Web Apps (ambiente fixes).'
            : web ? 'Destino da prévia não configurado. Informe o Static Web App da prévia do projeto. Nada foi compilado nem publicado neste repositório.'
              : `Gerado pela skill ${skill.nome}: aplicativo, agendador, CLI e sandbox.`,
      criadoEm: new Date(Date.now() - (antigo ? 86400_000 : 12 * 60000)).toISOString(),
      idRemoto: ciclo === 'publicado' ? (antigo ? 41 : 51) + i : 0, estado: ciclo,
      produtor: previsaoDe(estado, i).produtor,
      ciclo: { estado: ciclo, etapa: 'demonstracao', branch: projeto.branch, pedidoId: antigo ? pedidoAnterior : pedidoAtual },
    };
  };
  const pedidos = [false, true].map(antigo => ({ id: antigo ? pedidoAnterior : pedidoAtual, projetoId: 11,
    criadoEm: resultado(0, antigo).criadoEm, estado: antigo ? 'publicado' : estado === 'gerando' ? 'em-andamento' : estado === 'falhou' ? 'falhou'
      : estado === 'local' ? 'local-pronto' : estado === 'vencido' ? 'expirado' : 'publicado', resultados: repositorios.map((_, i) => resultado(i, antigo)) }));
  // (projeto visual, item 7) O dev.kit.page tem a API e o front: o pedido atual leva o pacote dele e, no mesmo pedido, a prévia
  // local do front (sem link: o endereço local não sai da máquina do dev).
  if (comPrevia(estado)) {
    const pacote = pedidos[0].resultados[1];
    const previa = previaDoDevKitPage(estado);
    pedidos[0].resultados.splice(2, 0, { ...pacote, id: 10, tipo: 'preview', link: previa.link ?? '', validoAte: previa.validoAte ?? null, hash: '',
      tamanho: 0, ambiente: previaNoSwa(estado) ? 'fixes-dev-kit-page' : '', detalhe: previa.detalhe, idRemoto: previa.idRemoto ?? 0,
      estado: previa.estado, situacao: 'pronto', produtor: previaDoFront.produtor, ciclo: { ...pacote.ciclo, estado: previa.estado, etapa: previa.etapa } });
    if (previa.estado === 'registro-pendente') pedidos[0].estado = 'publicacao-pendente';
  }
  if (estado === 'anteriores') {
    pedidos[1].estado = 'em-andamento';
    pedidos[1].resultados[0].estado = 'agente-pendente';
    pedidos[1].resultados[0].ciclo.estado = 'agente-pendente';
    pedidos[1].resultados[0].detalhe = 'Agente resolvendo os parâmetros da skill.';
    pedidos[1].resultados[0].link = '';
  }
  const comando = { id: 'c-demo', maquinaId: 'demo', tipo: 'projeto', texto: JSON.stringify({ acao: 'artefato', projeto: 'fixes' }),
    dispositivo: 'desktop', estado: 'concluido', criadoEm: pedidos[0].criadoEm, expiraEm: new Date(Date.now() + 3600_000).toISOString(),
    entregueEm: agora(), concluidoEm: agora(), erro: '' };
  // A conferência como o host a responde: o Produtor é o nome da skill ou, sem skill, o formato; a Origem diz de onde ela vem.
  // (projeto visual, item 7) Com a API e o front no mesmo repositório, as duas origens; a prévia diz a tecnologia e se fica local.
  const origens = { tipo: 'origens-artefato', projeto: 'fixes', resultados: repositorios.flatMap((r, i) => previsoesDe(estado, i).map(p => ({
    Repositorio: r, Sha: (ehWeb(i) ? '7' : i ? '9' : '8').repeat(40), Formato: p.formato, Aplicavel: true,
    Produtor: p.produtor.nome || p.formato, Origem: p.produtor.origem, Motivo: p.motivo, LegadoAceito: p.legadoAceito,
    ...(p.formato === 'preview' && p.produtor.nome ? { Tecnologia: p.produtor.nome, PreviaLocal: p.local === true } : {}) }))) };
  const comandos = [comando, { ...comando, id: 'c-anterior', criadoEm: pedidos[1].criadoEm },
    { ...comando, id: 'c-previsao', texto: JSON.stringify({ acao: 'artefato', projeto: 'fixes', conferir: true }) }];
  const respostas = [pedidoAtual, pedidoAnterior].map((id, i) => ({ id: `r-${i}`, comandoId: comandos[i].id, maquinaId: 'demo', tipo: 'concluido',
    texto: `Pedido ${id}: publicado. Resultado por repositório.`, geradaEm: agora(), recebidaEm: agora() }));
  respostas.push({ ...respostas[0], id: 'r-previsao', comandoId: 'c-previsao', texto: JSON.stringify(origens) });
  const dados = { projeto, pedidos, origens, comandos, respostas, eventos: [], leiturasDosLinks: 0 };
  cenarios.set(estado, dados);
  return dados;
}
function json(res, dados, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(dados)); }
export const servidor = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${porta}`);
    const contexto = new URL(req.headers.referer ?? url, url);
    const estado = url.searchParams.get('estado') ?? contexto.searchParams.get('demoPacote') ?? 'gerado';
    const dados = cenario(estado);
    const maquina = { maquinaId: 'demo', nome: 'Máquina de demonstração', versaoDevKit: '156', origem: 'servico', appAberto: true,
      estadoDoAgente: 'ativo', turnoEmAndamento: false, conectada: true, ultimoHeartbeatEm: agora(), retratoGeradoEm: agora(), vinculada: true };
    if (url.pathname === '/__pacote') {
      const sessao = { token: 'token-exclusivo-demonstracao', expiraEm: new Date(Date.now() + 86400_000).toISOString(), deveTrocarSenha: false,
        login: 'demo@example.test', ehAdmin: false, papel: 'dev', empresa: 'Demonstração' };
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<script>sessionStorage.setItem('devkitpage.sessao',${JSON.stringify(JSON.stringify(sessao))});location.replace('/board?aba=board&demoPacote=${encodeURIComponent(estado)}');</script>`);
    }
    // Controle exclusivo do ambiente temporário: o navegador aciona depois a ação real de atualizar links.
    if (url.pathname === '/__controle/renovar' && req.method === 'POST') {
      const origem = dados.pedidos[0].resultados.map(r => ({ id: r.id, sha: r.sha }));
      for (const r of dados.pedidos[0].resultados.filter(r => r.estado === 'publicado'))
        r.validoAte = new Date(Date.now() + 23 * 3600_000).toISOString();
      dados.pedidos[0].estado = 'publicado';
      return json(res, origem);
    }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/remoto/maquinas') return json(res, [maquina]);
      if (url.pathname.endsWith('/retrato')) return json(res, { maquina, recebidoEm: agora(), retrato: { contrato: 1, maquinaId: 'demo', geradoEm: agora(), pendencias: [], fluxos: [],
        projetos: [{ ...dados.projeto, repositorios: dados.projeto.repositorios.map(nomeNoRetrato), ondaAtual: 3, itens: [], podeGerarArtefato: estado !== 'leitor',
          previsaoDoPacote: dados.projeto.repositorios.flatMap((repo, i) => previsoesDe(estado, i).map(p => ({ repositorio: nomeNoRetrato(repo), ...p, aplicavel: true }))),
          artefatos: dados.pedidos.flatMap(p => p.resultados).map(r => ({ id: r.id, tipo: r.tipo,
          repositorio: nomeNoRetrato(r.repositorio), sha: r.sha, estado: r.estado, etapa: r.ciclo.etapa, detalhe: r.detalhe, idRemoto: r.idRemoto, criadoEm: r.criadoEm,
          pedidoId: r.ciclo.pedidoId, branch: r.ciclo.branch, produtor: r.produtor })) }] } });
      if (url.pathname.endsWith('/decisoes')) return json(res, []);
      if (url.pathname.endsWith('/catalogo')) return json(res, { maquinaId: 'demo', recebidoEm: agora(), catalogo: { contrato: 1, maquinaId: 'demo', geradoEm: agora(),
        comandoId: null, workItems: [], repositorios: [], fluxos: [], projetos: [], designs: [], agentes: [], membros: [] } });
      if (url.pathname.endsWith('/conversa')) return json(res, { comandos: dados.comandos, respostas: dados.respostas, falas: [], ultimoEvento: 0 });
      if (url.pathname.endsWith('/eventos')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const cursor = Number(req.headers['last-event-id'] ?? 0);
        return res.end(dados.eventos.filter(e => e.id > cursor).map(e => `data: ${JSON.stringify(e)}\n\n`).join('') || 'event: ping\ndata: \n\n');
      }
      if (url.pathname === '/api/projetos/resumos') return json(res, [{ ...dados.projeto, totalDeItens: 7, itensConcluidos: 3 }]);
      if (url.pathname === '/api/projetos/11') return json(res, dados.projeto);
      if (url.pathname.endsWith('/artefatos/pedidos')) return json(res, dados.pedidos);
      if (url.pathname.includes('/artefatos/pedidos/')) return json(res, dados.pedidos.find(p => p.id === url.pathname.split('/').at(-1)), 200);
      if (url.pathname.endsWith('/artefatos')) {
        return json(res, dados.pedidos.flatMap(p => p.resultados).filter(r => r.estado === 'publicado').map(r => ({
          ...r, id: r.idRemoto, expiraEm: r.validoAte, autor: 'Demonstração' })));
      }
      if (url.pathname.endsWith('/skill-do-pacote') && req.method === 'PUT') {
        let texto = ''; for await (const parte of req) texto += parte;
        const edicao = JSON.parse(texto);
        if (edicao.versaoEsperada !== dados.projeto.versao) return json(res, { detail: 'O projeto mudou. Releia antes de salvar.' }, 409);
        dados.projeto.skillDoPacote = edicao.skillDoPacote; dados.projeto.versao++;
        return json(res, dados.projeto);
      }
      if (url.pathname === '/api/remoto/comandos' && req.method === 'POST') {
        let texto = ''; for await (const parte of req) texto += parte;
        const corpo = JSON.parse(texto), opcoes = JSON.parse(corpo.texto || '{}');
        // No previa-registro-tentada, a retentativa fica aceita na fila, ainda sem resultado: a captura mostra o pedido em curso.
        if (opcoes.retomar && estado !== 'previa-registro-tentada') {
          const r = dados.pedidos[0].resultados.find(r => r.id === opcoes.retomar);
          if (r) { r.estado = 'publicado'; r.ciclo.estado = 'publicado'; r.idRemoto = 51; r.link = `http://127.0.0.1:${porta}/resultado-demo/pacote.zip`;
            r.validoAte = new Date(Date.now() + 23 * 3600_000).toISOString(); r.detalhe = 'Retomada concluída no mesmo ID pelo cenário isolado.'; }
        }
        const comando = { ...dados.comandos[0], ...corpo, estado: 'concluido', criadoEm: agora() };
        const previsaoAtual = dados.origens;
        // (projeto visual, item 7) O "Abrir no app do dev": o host abre a prévia local e responde sem o endereço local.
        const previa = opcoes.acao === 'abrir-previa' ? dados.pedidos[0].resultados.find(r => r.id === opcoes.artefato) : undefined;
        const resposta = { ...dados.respostas[0], id: `r-${corpo.id}`, comandoId: corpo.id,
          texto: opcoes.conferir ? JSON.stringify(previsaoAtual)
            : previa ? `Prévia local do artefato nº ${previa.id} (front ${previa.produtor.nome}) de ${nomeNoRetrato(previa.repositorio)} aberta no navegador desta máquina: o app a serve numa porta local, e o endereço local não sai da máquina.`
              : `Pedido ${pedidoAtual}: em-andamento. Demonstração isolada.` };
        dados.comandos.push(comando); dados.respostas.push(resposta);
        for (const par of [{ tipo: 'comando', comando, resposta: null }, { tipo: 'resposta', comando: null, resposta }])
          dados.eventos.push({ id: dados.eventos.length + 1, maquinaId: 'demo', em: agora(), ...par });
        return json(res, { ...comando, estado: 'na-fila' }, 202);
      }
      if (url.pathname.endsWith('/push')) return json(res, { disponivel: false, chavePublica: null });
      return json(res, []);
    }
    if (url.pathname.startsWith('/resultado-demo/')) { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('Resultado fictício da demonstração, sem pacote publicado.'); }
    let arquivo = resolve(raiz, '.' + decodeURIComponent(url.pathname));
    if (arquivo !== raiz && !arquivo.startsWith(raiz + '/') && !arquivo.startsWith(raiz + '\\')) { res.writeHead(403); return res.end(); }
    if (!extname(arquivo) || !(await stat(arquivo).catch(() => null))?.isFile()) arquivo = resolve(raiz, 'index.html');
    let bytes = await readFile(arquivo);
    // (projeto visual, item 7) No previa-local-aberta, o painel aciona o "Abrir no app do dev" da prévia do dev.kit.page assim
    // que ele fica habilitado: a captura mostra o pedido aceito pela fila.
    const demo = url.searchParams.get('demoPacote') ?? estado;
    const abrirAPrevia = demo === 'previa-local-aberta';
    // No previa-destino, o Configurar da prévia agrupada é acionado: a captura mostra a orientação do destino, como na prévia sozinha.
    const abrirODestino = demo === 'previa-destino';
    // No previa-registro-tentada, a retentativa da prévia agrupada é acionada assim que fica habilitada: a captura mostra o pedido
    // aceito na fila e o botão desabilitado (um pedido remoto por vez).
    const tentarRegistro = demo === 'previa-registro-tentada';
    if (arquivo.endsWith('index.html')) bytes = Buffer.from(bytes.toString().replace('</body>', `<script>
      const abrirPacote=new MutationObserver(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='Ver pacote do projeto');
      if(b){abrirPacote.disconnect();b.click();}});abrirPacote.observe(document.body,{childList:true,subtree:true});
      if(${abrirAPrevia}){const abrirPrevia=new MutationObserver(()=>{const b=document.querySelector('[aria-label="Prévia do front de dev.kit.page"] button');
      if(b&&!b.disabled){abrirPrevia.disconnect();b.click();}});abrirPrevia.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});}
      if(${abrirODestino}){const abrirDestino=new MutationObserver(()=>{const b=[...document.querySelectorAll('[aria-label="Prévia do front de dev.kit.page"] button')].find(b=>b.textContent==='Configurar');
      if(b){abrirDestino.disconnect();b.click();}});abrirDestino.observe(document.body,{childList:true,subtree:true});}
      if(${tentarRegistro}){const tentar=new MutationObserver(()=>{const b=[...document.querySelectorAll('[aria-label="Prévia do front de dev.kit.page"] button')].find(b=>b.textContent==='Tentar registro novamente');
      if(b&&!b.disabled){tentar.disconnect();b.click();}});tentar.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});}
    </script></body>`));
    res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(bytes);
  } catch (e) { if (!res.headersSent) res.writeHead(500); res.end(String(e)); }
}).listen(porta, '127.0.0.1', () => process.stdout.write(`Board real com dados isolados: http://127.0.0.1:${porta}/__pacote?estado=gerado\n`));
