// Somente teste local (termos, item 4): a lista de releases do GitHub, FALSA e em memória, para a API de verdade ler pela
// Atualizacao__UrlDaApi. DEVKIT_E2E_RELEASES troca a lista inicial (v8=2026-12-15T18:00:00Z,v7=…).
// O roteiro publica uma versão em POST /__publicar?tag=v9 e tira o GitHub do ar em POST /__fora-do-ar.
import { createServer } from 'node:http';

const porta = Number(process.env.DEVKIT_E2E_RELEASES_PORT ?? 4198);
let foraDoAr = false;
const iniciais = process.env.DEVKIT_E2E_RELEASES ?? 'v8=2026-12-15T18:00:00Z,v7=2026-12-01T18:00:00Z';
let releases = iniciais.split(',').map((r) => r.split('=')).map(([tag, em], i) => release(tag, em, i));

function release(tag, em, id) {
  return { tag_name: tag, name: `dev.kit ${tag}`, draft: false, prerelease: false, published_at: em, body: 'Demonstração',
    assets: [{ id: 100 + id, name: `dev.kit-${tag}.zip`, size: 1024, digest: `sha256:${'ab'.repeat(32)}` }] };
}

createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${porta}`);
  const json = (corpo, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(corpo)); };
  if (req.method === 'POST' && url.pathname === '/__publicar') {
    releases = [release(url.searchParams.get('tag'), new Date().toISOString(), releases.length), ...releases];
    return json({ ok: true });
  }
  if (req.method === 'POST' && url.pathname === '/__fora-do-ar') { foraDoAr = true; return json({ ok: true }); }
  if (url.pathname === '/__pronto') return json({ ok: true });
  if (foraDoAr) return json({ message: 'fora do ar' }, 503);
  return url.pathname.endsWith('/releases') ? json(releases) : json({ message: 'Not Found' }, 404);
}).listen(porta, '127.0.0.1');
