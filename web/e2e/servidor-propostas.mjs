// (visual · item 11) Demonstração isolada da aba PROPOSTAS VISUAIS em painel e imagem (a recaptura da proposta
// projetos-abas-propostas v5): o dist real do Board e DTOs fictícios em memória — o projeto "visual" da proposta com os itens 4, 7, 8
// e 9 e as propostas fixadas DE VERDADE (os mesmos projeto/tela/versão do plano; o hash, do manifesto do Design). As imagens são as
// propostas reais, lidas do cache do Design desta máquina (DEVKIT_DEMO_DESIGN, padrão C:\ProjetosGIT\design): nada é gravado e
// nenhuma credencial entra — a sessão é a da demonstração. Com DEVKIT_DEMO_PROPOSTAS_RECUSA=1, o estado da recusa (abaixo); com
// DEVKIT_DEMO_PROPOSTAS_VAZIO=1, o vazio: os mesmos itens sem nenhuma proposta fixada; com DEVKIT_DEMO_PROPOSTAS_CARREGANDO=1, a
// primeira conferência segurada (o "Conferindo as propostas fixadas…" no painel e no container).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../dist');
const design = resolve(process.env.DEVKIT_DEMO_DESIGN ?? 'C:/ProjetosGIT/design');
const porta = Number(process.env.DEVKIT_DEMO_PROPOSTAS_PORTA ?? process.argv[2] ?? 4189);
// O estado da recusa (DEVKIT_DEMO_PROPOSTAS_RECUSA=1): a fixes-board-ondas v37, a que a demonstração seleciona, fixada com um hash que
// não é o da versão — a conferência de sempre a recusa, e o aviso fica no lugar da imagem.
const recusa = process.env.DEVKIT_DEMO_PROPOSTAS_RECUSA === '1';
const vazio = process.env.DEVKIT_DEMO_PROPOSTAS_VAZIO === '1';
// A conferência segurada (DEVKIT_DEMO_PROPOSTAS_CARREGANDO=1): a identidade de cada projeto de design (o SHA-256 da chave, no navegador)
// nunca termina, e a aba fica na primeira conferência. Sem pedido pendente: o relógio virtual do Edge headless segue e a captura sai.
const carregando = process.env.DEVKIT_DEMO_PROPOSTAS_CARREGANDO === '1';
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const agora = () => new Date().toISOString();
const ha = minutos => new Date(Date.now() - minutos * 60_000).toISOString();
// Os dois projetos de design da proposta, como o plano do projeto os fixa (a identidade portátil do dev.kit) e o id numérico do site.
const projetosDeDesign = [
  { id: 3, chave: 'github.com/paulo-rogerio-oliveira/git.kit', repositorio: 'https://github.com/paulo-rogerio-oliveira/git.kit', identidade: 'github-com-paulo-rogerio-oliveira-git-kit-55a8ebea5417f232', pasta: 'github-com-paulo-rogerio-oliveira-git-kit-55a8ebea5417f232' },
  { id: 4, chave: 'github.com/paulo-rogerio-oliveira/dev.kit.page', repositorio: 'https://github.com/paulo-rogerio-oliveira/dev.kit.page', identidade: 'github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b', pasta: 'github-com-paulo-rogerio-oliveira-dev-kit-page-1ac8edc17aa0853b' },
];
// As propostas fixadas de cada item (projeto, tela, versão): as da proposta, que são as do plano do projeto "visual".
const gitkit = projetosDeDesign[0].identidade, page = projetosDeDesign[1].identidade;
const propostas = {
  4: [[gitkit, 'visual-com-voce-acompanhar', 1], [gitkit, 'visual-fluxos-execucao', 3], [page, 'visual-board-acompanhar', 1]],
  7: [[gitkit, 'visual-projetos-pacote', 9], [page, 'artefato-geracao-board', 79]],
  8: [[gitkit, 'visual-projetos-ondas', 3], [gitkit, 'visual-projetos-disparar-onda-modal', 1], [page, 'fixes-board-ondas', 37]],
  9: [[gitkit, 'projeto-impactos-desenho', 9], [gitkit, 'matrix-task-grade', 11], [page, 'projetos-impactos-desenho', 18], [page, 'projetos-abas-impactos', 17]],
};
// O manifesto de cada projeto de design do cache local: as versões fixadas (o hash e o arquivo de cada uma) e o projeto no formato do site.
const versoesDoDesign = new Map();
const telasPorProjeto = new Map();
async function lerDesign() {
  for (const p of projetosDeDesign) {
    const manifesto = JSON.parse(await readFile(join(design, p.pasta, 'manifesto.json'), 'utf8'));
    const telas = manifesto.screens.map(t => ({ id: t.id, nome: t.name, estado: t.state, versoes: t.versions.map(v => {
      const link = `/api/design/${p.id}/${t.id}/v${v.number}`;
      const dto = { numero: v.number, tipo: v.kind, base: v.baseVersion, tema: v.theme, largura: v.width, altura: v.height, origem: v.origin.type, alvo: v.origin.target,
        branch: v.branch, commit: v.commit, descricao: v.description, autor: 'paulo.rogerio', autorTipo: 'usuario', runner: v.runner, criadaEm: v.createdAt,
        sha256: v.sha256, bytes: 0, link, podeApagar: false };
      versoesDoDesign.set(`${p.identidade}/${t.id}/v${v.number}`, { sha256: v.sha256, arquivo: join(design, p.pasta, v.file), dto });
      return dto;
    }) }));
    telasPorProjeto.set(p.identidade, { id: p.id, identidade: p.identidade, repositorio: p.repositorio, chave: p.chave, nivel: 'usuario', time: '', dono: 'paulo.rogerio', atualizadoEm: agora(), telas, papel: 'dono' });
  }
}
function json(res, dados, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(dados)); }
// O projeto "visual" da proposta e o seu resumo, montados depois do manifesto (o hash de cada referência vem de lá).
function montarProjeto() {
  const item = (numero, titulo, situacao, onda, design) => ({ numero, titulo, descricao: 'Dados fictícios da demonstração da aba Propostas visuais.', fluxo: '',
    repositorios: [], componentes: [], dependencias: [], onda, workItemId: 0, situacao, tipo: 'requisito', prioridade: 0, horas: 0, branch: '',
    agente: 'claude', modelo: 'opus', ...(design && !vazio ? { design } : {}) });
  const referencia = ([identidade, tela, versao]) => ({ projeto: identidade, tela, versao,
    hash: recusa && tela === 'fixes-board-ondas' ? '0'.repeat(64) : versoesDoDesign.get(`${identidade}/${tela}/v${versao}`)?.sha256 ?? '' });
  const atualizadoEm = agora();
  const projeto = {
    id: 1, slug: 'visual', nome: 'visual', nivel: 'usuario', time: '',
    repositorios: ['https://github.com/paulo-rogerio-oliveira/git.kit', 'https://github.com/paulo-rogerio-oliveira/dev.kit.page', 'https://github.com/paulo-rogerio-oliveira/dev.kit.catalogo'],
    branch: 'feature/dev/projeto-visual', baseDoBranch: 'develop', semanaConvertida: false,
    definicao: 'Hoje a skill de pacote está no projeto e isso dificulta o uso, pois faz mais sentido se ela fosse por repositório.\nAs propostas visuais estão lentas pra carregar. Ajustar.',
    anexos: [], autonomia: true, paralelismo: 2, destinoDaPr: 'develop', situacao: 'aprovado', versao: 1, autor: 'paulo.rogerio', atualizadoEm,
    podeApagar: false, featureId: 0, epicId: 0, iteracao: '', board: 'nao', disparadoEm: ha(48), agente: 'claude', modelo: 'opus', modelos: [{ agente: 'claude', modelo: 'opus' }],
    // Os quatro itens com propostas (integrados, como a proposta) e o 10, rodando, sem tela.
    itens: [
      item(4, 'Acompanhar o projeto', 'integrado', 4, { alteraTela: true, revisao: 1, propostas: propostas[4].map(referencia) }),
      item(5, 'Propostas rápidas no desktop e no Board', 'integrado', 1),
      item(7, 'Preview do front no Gerar pacote', 'integrado', 3, { alteraTela: true, revisao: 1, propostas: propostas[7].map(referencia) }),
      item(8, 'Disparar uma onda à mão', 'integrado', 2, { alteraTela: true, revisao: 1, propostas: propostas[8].map(referencia) }),
      item(9, 'Desenho da matriz como planejamento', 'integrado', 5, { alteraTela: true, revisao: 1, propostas: propostas[9].map(referencia) }),
      item(10, 'Skills do catálogo: preview do front, disparar onda à mão e planejar pelo desenho da matriz', 'rodando', 5),
    ],
  };
  const resumo = { id: 1, slug: 'visual', nome: 'visual', nivel: 'usuario', time: '', situacao: 'aprovado', versao: 1, atualizadoEm, papel: 'dono',
    totalDeItens: projeto.itens.length, itensConcluidos: 5, itensEmExecucao: 1, itensComPergunta: 0, itensFalhos: 0, progresso: 83, temPendencias: false, disparadoEm: projeto.disparadoEm };
  return { projeto, resumo };
}
let projeto, resumo;
export const servidor = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${porta}`);
    if (url.pathname === '/__propostas') {
      const sessao = { token: 'token-exclusivo-demonstracao', expiraEm: new Date(Date.now() + 86400_000).toISOString(), deveTrocarSenha: false,
        login: 'paulo.rogerio', ehAdmin: false, papel: 'dev', empresa: null };
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<script>sessionStorage.setItem('devkitpage.sessao',${JSON.stringify(JSON.stringify(sessao))});location.replace('/projetos?slug=visual&visao=propostas');</script>`);
    }
    if (url.pathname === '/__espera') {
      await new Promise(pronto => setTimeout(pronto, 100));
      res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end();
    }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/projetos/resumos') return json(res, [resumo]);
      if (url.pathname === '/api/projetos/1') return json(res, projeto);
      if (url.pathname === '/api/projetos/1/acessos') return json(res, { recurso: 'projeto', projeto: 1, nome: 'visual', papel: 'dono',
        dono: { id: 1, login: 'paulo.rogerio', nome: 'Paulo Rogério' }, acessos: [], candidatos: [] });
      if (url.pathname.startsWith('/api/projetos/1/prontidao')) return json(res, { pendencia: null });
      if (url.pathname === '/api/design/propostas' && req.method === 'POST') {
        let corpo = ''; for await (const parte of req) corpo += parte;
        const { referencias } = JSON.parse(corpo || '{}');
        const pedidos = new Set((referencias ?? []).map(r => `${r.projeto}|${r.tela}|${r.versao}`));
        // Como a rota de verdade: só as telas e as versões pedidas; a conferência (tipo e hash) fica com quem pediu.
        return json(res, [...telasPorProjeto.values()].map(p => ({ ...p, telas: p.telas
          .map(t => ({ ...t, versoes: t.versoes.filter(v => pedidos.has(`${p.identidade}|${t.id}|${v.numero}`)) }))
          .filter(t => t.versoes.length > 0) })).filter(p => p.telas.length > 0));
      }
      const imagem = url.pathname.match(/^\/api\/design\/(\d+)\/([^/]+)\/v(\d+)$/);
      if (imagem) {
        const projetoDoDesign = projetosDeDesign.find(p => p.id === Number(imagem[1]));
        const versao = versoesDoDesign.get(`${projetoDoDesign?.identidade}/${imagem[2]}/v${imagem[3]}`);
        if (!versao || !(await stat(versao.arquivo).catch(() => null))) return json(res, { detail: 'Versão fora da demonstração.' }, 404);
        const bytes = await readFile(versao.arquivo);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }); return res.end(bytes);
      }
      if (req.method !== 'GET') return json(res, { detail: 'Demonstração isolada: nada é gravado.' }, 409);
      return json(res, []);
    }
    let arquivo = resolve(raiz, '.' + decodeURIComponent(url.pathname));
    if (arquivo !== raiz && !arquivo.startsWith(raiz + '/') && !arquivo.startsWith(raiz + '\\')) { res.writeHead(403); return res.end(); }
    if (!extname(arquivo) || !(await stat(arquivo).catch(() => null))?.isFile()) arquivo = resolve(raiz, 'index.html');
    let bytes = await readFile(arquivo);
    // Como a proposta: o item 8 aberto e a fixes-board-ondas v37 selecionada. A aba abre com a conferência em curso, o item 4 aberto e a
    // primeira proposta dele selecionada: espera os selos de conferência (a lista chegou) para então fechar o 4, abrir o 8 e clicar a linha.
    if (arquivo.endsWith('index.html') && carregando)
      bytes = Buffer.from(bytes.toString().replace('</body>', '<script>crypto.subtle.digest=()=>new Promise(()=>{});</script></body>'));
    else if (arquivo.endsWith('index.html')) bytes = Buffer.from(bytes.toString().replace('</body>', `<script>
      (async()=>{
        const esperar=async tem=>{for(let n=0;n<400&&!tem();n++)await new Promise(r=>setTimeout(r,50));return tem();};
        const cabecalho=t=>[...document.querySelectorAll('.propostas-item-cabecalho')].find(c=>c.textContent.includes(t));
        // No vazio não há o que selecionar: a aba já mostra só o container.
        if(!await esperar(()=>document.querySelector('.propostas-selo.conferida')||document.querySelector('.propostas-corpo.sem-painel')))return;
        if(document.querySelector('.propostas-corpo.sem-painel'))return;
        cabecalho('4 · Acompanhar')?.click();
        cabecalho('8 · Disparar')?.click();
        const linha=()=>[...document.querySelectorAll('button.propostas-linha')].find(b=>b.textContent.includes('fixes-board-ondas'));
        if(!await esperar(linha))return;
        linha().click();
        // A captura do devcli fotografa quando acaba o tempo virtual do Edge headless, que corre sem esperar as miniaturas (baixadas
        // quando o observador as vê): um pedido pendente segura o relógio virtual até a imagem e as miniaturas da lista aberta chegarem.
        const pronto=()=>!document.querySelector('.propostas-corpo .design-imagem-carregando')
          &&[...document.querySelectorAll('.propostas-corpo img')].every(i=>i.complete&&i.naturalWidth>0);
        for(let n=0;n<60&&!pronto();n++)await fetch('/__espera',{cache:'no-store'});
      })();
    </script></body>`));
    res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(bytes);
  } catch (e) { if (!res.headersSent) res.writeHead(500); res.end(String(e)); }
}).listen(porta, '127.0.0.1', async () => {
  await lerDesign();
  ({ projeto, resumo } = montarProjeto());
  process.stdout.write(`Board real com dados isolados: http://127.0.0.1:${porta}/__propostas\n`);
});
