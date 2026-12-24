// Somente teste local (pagamento-asaas, item 2): serve o dist real e responde /api com uma API FALSA do checkout pelo Asaas —
// o contrato de docs/pagamentos-asaas.md (configuração, checkout Pix/boleto/cartão, situação da compra e o admin Pagamentos).
// Nenhuma chamada sai para o Asaas: a "fatura hospedada" do cartão é uma página daqui (/__asaas/fatura/{codigo}), e o
// pagamento (o efeito do webhook) é o "Simular pagamento" do admin ou o controle /__asaas/situacao do roteiro.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { resolve, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../dist');
const porta = Number(process.env.DEVKIT_E2E_PAGAMENTOS_PORT ?? 4197);
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };

const PRECOS = [
  { plano: 'basico', periodicidade: 'mensal', valor: 39 }, { plano: 'basico', periodicidade: 'anual', valor: 390 },
  { plano: 'pro', periodicidade: 'mensal', valor: 79 }, { plano: 'pro', periodicidade: 'anual', valor: 790 },
].map((p) => ({ ...p, moeda: 'BRL', alteradoEm: '2026-12-18T12:00:00Z' }));
const URLS = { sandbox: 'https://api-sandbox.asaas.com/v3', producao: 'https://api.asaas.com/v3', simulado: 'https://api-sandbox.asaas.com/v3' };

// O estado do cenário: o modo do gateway, as compras (da mais nova), as chaves Pix e os corpos recebidos (sem segredo nenhum).
let modo = 'sandbox';
let compras = [];
let chaves = [{ id: 'chave-1', chave: '7f3c1a52-9d4e-4b8a-a1f0-3e2b6c9d8a11', tipo: 'EVP', situacao: 'ACTIVE', criadaEm: '2026-12-10T10:00:00Z' }];
let escritas = [];

// ----- Um PNG de QR "de mentira" (módulos pretos e brancos), feito aqui: o e2e não depende de pacote de QR. -----
const tabelaCrc = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = tabelaCrc[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function bloco(tipo, dados) {
  const tamanho = Buffer.alloc(4); tamanho.writeUInt32BE(dados.length);
  const corpo = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(corpo));
  return Buffer.concat([tamanho, corpo, crc]);
}
function qrDeMentira(semente) {
  const modulos = 29, escala = 8, lado = modulos * escala;
  let s = [...semente].reduce((t, c) => (t * 31 + c.charCodeAt(0)) >>> 0, 7);
  const aleatorio = () => ((s = (s * 1103515245 + 12345) >>> 0) >>> 16) & 1;
  const grade = Array.from({ length: modulos }, () => Array.from({ length: modulos }, aleatorio));
  const localizador = (x0, y0) => { for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) grade[y0 + y][x0 + x] = x === 0 || y === 0 || x === 6 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4) ? 1 : 0; };
  localizador(0, 0); localizador(modulos - 7, 0); localizador(0, modulos - 7);
  const linhas = [];
  for (let y = 0; y < lado; y++) {
    const linha = Buffer.alloc(1 + lado);
    for (let x = 0; x < lado; x++) linha[1 + x] = grade[Math.floor(y / escala)][Math.floor(x / escala)] ? 0 : 255;
    linhas.push(linha);
  }
  const cabecalho = Buffer.alloc(13); cabecalho.writeUInt32BE(lado, 0); cabecalho.writeUInt32BE(lado, 4); cabecalho[8] = 8; cabecalho[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bloco('IHDR', cabecalho),
    bloco('IDAT', deflateSync(Buffer.concat(linhas))), bloco('IEND', Buffer.alloc(0))]).toString('base64');
}

const json = (res, status, corpo) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(corpo)); };
const problema = (res, status, detail, codigo) => json(res, status, { status, detail, ...(codigo ? { codigo } : {}) });
const lerCorpo = async (req) => { let texto = ''; for await (const parte of req) texto += parte; return texto ? JSON.parse(texto) : null; };
const admin = (req) => req.headers.authorization === 'Bearer token-admin-e2e';
const vencimento = () => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

function ambiente() {
  return {
    gateway: 'asaas', modo, baseUrl: URLS[modo], chaveConfigurada: modo !== 'simulado', webhookConfigurado: modo !== 'simulado',
    formas: ['pix', 'boleto', 'cartao'], diasDeVencimento: 3, rotaDoWebhook: '/api/pagamentos/asaas/webhook',
  };
}

async function checkout(req, res, origem) {
  const corpo = await lerCorpo(req);
  escritas.push({ caminho: '/api/pagamentos/checkout', corpo });
  const preco = PRECOS.find((p) => p.plano === corpo.plano && p.periodicidade === (corpo.periodicidade ?? 'mensal'));
  if (!preco) return problema(res, 400, 'Plano ou periodicidade inválidos.');
  if (modo === 'simulado')
    return json(res, 200, { url: `/compra-concluida?simulado=1&plano=${preco.plano}&periodicidade=${preco.periodicidade}`, simulado: true, plano: preco.plano, periodicidade: preco.periodicidade, valor: preco.valor });
  if (!corpo.documento) return problema(res, 400, 'Informe o CPF ou o CNPJ.', 'documento-invalido');
  if (!['pix', 'boleto', 'cartao'].includes(corpo.forma)) return problema(res, 400, 'Escolha a forma de pagamento.', 'forma-desabilitada');
  const codigo = randomBytes(16).toString('hex');
  // (item 3) O formato do id que o sandbox do Asaas devolve de verdade: pay_0_ e 14 caracteres (ex.: pay_0_wrc4s9d5b9iv12).
  const cobranca = `pay_0_${randomBytes(7).toString('hex')}`;
  const url = `${origem}/__asaas/fatura/${codigo}`;
  const pix = corpo.forma === 'pix'
    ? { qrCodeBase64: qrDeMentira(codigo), copiaECola: `00020101021226820014br.gov.bcb.pix2560qrpix-h.asaas.com/${codigo}5204000053039865406${preco.valor.toFixed(2)}5802BR5905ASAAS6009JOINVILLE6304E2E0`, expiraEm: `${vencimento()}T23:59:59-03:00` }
    : null;
  const boleto = corpo.forma === 'boleto'
    ? { linhaDigitavel: `0019000009${codigo.replace(/\D/g, '').padEnd(37, '7').slice(0, 37)}`, url: `${origem}/__asaas/boleto/${codigo}.pdf`, vencimento: vencimento() }
    : null;
  compras.unshift({
    codigo, cobranca, email: corpo.email, nome: corpo.nome ?? '', plano: preco.plano, periodicidade: preco.periodicidade, valor: preco.valor,
    forma: corpo.forma, situacao: 'pendente', criadaEm: new Date().toISOString(), pagaEm: null, url, pix, boleto,
  });
  return json(res, 200, { url, simulado: false, plano: preco.plano, periodicidade: preco.periodicidade, valor: preco.valor, compra: codigo, forma: corpo.forma, pix, boleto });
}

const daTela = (c) => ({
  codigo: c.codigo, situacao: c.situacao, forma: c.forma, plano: c.plano, periodicidade: c.periodicidade, valor: c.valor, criadaEm: c.criadaEm,
  pagaEm: c.pagaEm, vencimento: c.boleto?.vencimento ?? null, urlDaFatura: c.url, pixCopiaECola: c.pix?.copiaECola ?? null, boleto: c.boleto,
});
const doAdmin = (c) => ({
  codigo: c.codigo, email: c.email, nome: c.nome, plano: c.plano, periodicidade: c.periodicidade, valor: c.valor, forma: c.forma,
  situacao: c.situacao, cobranca: c.cobranca, criadaEm: c.criadaEm, pagaEm: c.pagaEm, ativacao: c.situacao === 'paga' ? 'ativada' : null,
});
const pagar = (c) => { c.situacao = 'paga'; c.pagaEm = new Date().toISOString(); };

async function api(req, res, url, origem) {
  const caminho = url.pathname;
  if (req.method === 'GET' && caminho === '/api/planos/precos') return json(res, 200, { precos: PRECOS });
  if (req.method === 'GET' && caminho === '/api/pagamentos/configuracao')
    return json(res, 200, { simulado: modo === 'simulado', formas: ['pix', 'boleto', 'cartao'], exigeDocumento: modo !== 'simulado' });
  if (req.method === 'POST' && caminho === '/api/pagamentos/checkout') return checkout(req, res, origem);
  const daCompra = /^\/api\/pagamentos\/compras\/([0-9a-f]{32})$/.exec(caminho);
  if (req.method === 'GET' && daCompra) {
    const compra = compras.find((c) => c.codigo === daCompra[1]);
    return compra ? json(res, 200, daTela(compra)) : problema(res, 404, 'Compra não encontrada.');
  }
  if (req.method === 'GET' && caminho === '/api/planos/sem-periodo') return json(res, 200, []);
  if (caminho.startsWith('/api/admin/pagamentos')) {
    if (!admin(req)) return problema(res, 401, 'Sem sessão de admin.');
    if (req.method === 'GET' && caminho === '/api/admin/pagamentos') return json(res, 200, ambiente());
    if (caminho === '/api/admin/pagamentos/chaves-pix') {
      if (modo === 'simulado') return problema(res, 503, 'O Asaas não está configurado.', 'gateway-nao-configurado');
      if (req.method === 'GET') return json(res, 200, { chaves });
      if (req.method === 'POST') {
        escritas.push({ caminho, corpo: null });
        const nova = { id: `chave-${chaves.length + 1}`, chave: [8, 4, 4, 4, 12].map((n) => randomBytes(n).toString('hex').slice(0, n)).join('-'), tipo: 'EVP', situacao: 'AWAITING_ACTIVATION', criadaEm: new Date().toISOString() };
        chaves = [nova, ...chaves];
        return json(res, 200, nova);
      }
    }
    if (req.method === 'GET' && caminho === '/api/admin/pagamentos/compras') return json(res, 200, compras.map(doAdmin));
    if (req.method === 'GET' && caminho === '/api/admin/pagamentos/assinaturas') return json(res, 200, []);
    const simular = /^\/api\/admin\/pagamentos\/compras\/([0-9a-f]{32})\/simular$/.exec(caminho);
    if (req.method === 'POST' && simular) {
      escritas.push({ caminho, corpo: null });
      if (modo !== 'sandbox') return problema(res, 409, 'A simulação de pagamento só existe no sandbox.', 'apenas-sandbox');
      const compra = compras.find((c) => c.codigo === simular[1]);
      if (!compra) return problema(res, 404, 'Compra não encontrada.');
      // O Asaas confirma e manda o webhook: aqui, o efeito dele (a compra paga), logo depois da resposta.
      setTimeout(() => pagar(compra), 300);
      return json(res, 200, { compra: compra.codigo, cobranca: compra.cobranca, situacaoNoGateway: 'RECEIVED' });
    }
  }
  return problema(res, 404, `Rota sem resposta na API falsa: ${req.method} ${caminho}`);
}

/** O controle do roteiro: o modo do gateway, a situação de uma compra (o efeito do webhook) e o que chegou. */
async function controle(req, res, url) {
  if (url.pathname === '/__asaas/modo' && req.method === 'POST') { modo = (await lerCorpo(req)).modo; return json(res, 200, { modo }); }
  if (url.pathname === '/__asaas/reiniciar' && req.method === 'POST') { compras = []; escritas = []; chaves = chaves.slice(-1); modo = 'sandbox'; return json(res, 200, {}); }
  if (url.pathname === '/__asaas/situacao' && req.method === 'POST') {
    const { codigo, situacao } = await lerCorpo(req);
    const compra = compras.find((c) => c.codigo === codigo);
    if (!compra) return problema(res, 404, 'Compra não encontrada.');
    if (situacao === 'paga') pagar(compra); else compra.situacao = situacao;
    return json(res, 200, daTela(compra));
  }
  if (url.pathname === '/__asaas/estado') return json(res, 200, { modo, compras: compras.map(doAdmin), escritas });
  const fatura = /^\/__asaas\/fatura\/([0-9a-f]{32})$/.exec(url.pathname);
  if (fatura) {
    // A "página hospedada" do Asaas no cartão: o formulário do cartão é DELA, e não do dev.kit.
    const compra = compras.find((c) => c.codigo === fatura[1]);
    if (req.method === 'POST' && compra) { pagar(compra); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end('<!doctype html><title>Asaas (falso)</title><h1>Pagamento aprovado</h1>'); }
    res.writeHead(compra ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><title>Asaas (falso) · fatura</title><h1>Fatura ${compra ? compra.cobranca : 'desconhecida'}</h1>
      <form method="post"><label>Número do cartão <input name="numero" value="4444 4444 4444 4444"></label><button type="submit">Pagar com cartão</button></form>`);
  }
  if (/^\/__asaas\/boleto\/[0-9a-f]{32}\.pdf$/.test(url.pathname)) { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end('%PDF-1.4\n% boleto falso\n'); }
  return problema(res, 404, 'Controle desconhecido.');
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${porta}`);
    const origem = `http://${req.headers.host ?? `127.0.0.1:${porta}`}`;
    if (url.pathname.startsWith('/api/')) return await api(req, res, url, origem);
    if (url.pathname.startsWith('/__asaas/')) return await controle(req, res, url);
    let arquivo = resolve(raiz, '.' + decodeURIComponent(url.pathname));
    if (!arquivo.startsWith(raiz + '/') && !arquivo.startsWith(raiz + '\\') && arquivo !== raiz) { res.writeHead(403); return res.end(); }
    if (!extname(arquivo) || !(await stat(arquivo).catch(() => null))?.isFile()) arquivo = resolve(raiz, 'index.html');
    res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(await readFile(arquivo));
  } catch (e) {
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(e.message);
  }
}).listen(porta, '127.0.0.1', () => process.stdout.write(`API falsa do Asaas e o site: http://127.0.0.1:${porta}\n`));
