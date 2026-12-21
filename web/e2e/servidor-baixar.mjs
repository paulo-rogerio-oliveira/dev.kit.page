// Demonstração isolada do "Baixar o dev.kit" (new-direction, item 8): o dist real da landing e a API FICTÍCIA em memória —
// a última versão, os preços e o cadastro curto. Nenhuma credencial, nenhum e-mail e nenhuma escrita externa.
// /__baixar?estado=sem-login|cadastro|confirmacao abre a landing e, no navegador, faz o que o visitante faria: clica no
// Testar grátis do topo, preenche o cadastro com um e-mail longo e, na confirmação, envia.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const porta = Number(process.env.DEVKIT_DEMO_BAIXAR_PORTA ?? process.argv[2] ?? 4187);
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.webm': 'video/webm', '.mp4': 'video/mp4', '.webmanifest': 'application/manifest+json' };
export const ESTADOS = ['sem-login', 'cadastro', 'entrar', 'confirmacao'];
const NOME = 'Maria Fernanda Albuquerque de Souza';
const EMAIL = 'maria.fernanda.albuquerque.de.souza@construtora-exemplo-de-obras.com.br';
const versao = { versao: 136, tag: 'v136', nome: 'dev.kit 136', publicadaEm: '2026-12-18T18:00:00Z', destaques: ['Demonstração'],
  tamanhoBytes: 52_428_800, sha256: 'ab'.repeat(32), urlDownload: '/api/versoes/136/download', loginObrigatorio: false };
const json = (res, corpo, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(corpo)); };

// O roteiro do visitante, injetado só na página da demonstração (nada disso vai ao produto).
const roteiro = estado => `<script>
(() => {
  const estado = ${JSON.stringify(estado)};
  if (estado === 'sem-login') return;
  const esperar = (achar) => new Promise((pronto) => { const v = () => { const e = achar(); e ? pronto(e) : setTimeout(v, 50); }; v(); });
  const digitar = (campo, valor) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, valor);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  };
  (async () => {
    const testar = await esperar(() => [...document.querySelectorAll('.nav-acoes button.cta')].find((b) => !b.disabled));
    testar.click();
    const dialogo = await esperar(() => document.querySelector('[role=dialog]'));
    if (estado === 'entrar') {
      [...dialogo.querySelectorAll('[role=tab]')][1].click();
      const [login, senha] = await esperar(() => { const c = dialogo.querySelectorAll('input'); return c.length === 2 && dialogo.querySelector('input[type=password]') ? c : null; });
      digitar(login, ${JSON.stringify(EMAIL)});
      digitar(senha, 'senha-de-demonstracao');
      document.activeElement?.blur();
      return;
    }
    const [nome, email] = dialogo.querySelectorAll('input:not([type=checkbox])');
    digitar(nome, ${JSON.stringify(NOME)});
    digitar(email, ${JSON.stringify(EMAIL)});
    const aceite = dialogo.querySelector('input[type=checkbox]');
    if (!aceite.checked) aceite.click();
    if (estado === 'confirmacao') {
      dialogo.querySelector('button[type=submit]').click();
      await esperar(() => document.querySelector('.dialogo-baixar-confirmacao'));
    }
    document.activeElement?.blur();
  })();
})();
</script>`;

export const servidor = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${porta}`);
    if (url.pathname === '/__baixar') {
      const estado = url.searchParams.get('estado') ?? 'sem-login';
      if (!ESTADOS.includes(estado)) return json(res, { detail: `estado desconhecido: ${estado}` }, 400);
      const html = (await readFile(resolve(raiz, 'index.html'))).toString().replace('</body>', `${roteiro(estado)}</body>`);
      // Sem sessão: a página da landing com o histórico em "/" (a rota da landing).
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(html.replace('<head>', `<head><script>sessionStorage.clear();history.replaceState(null,'','/');</script>`));
    }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/versoes/ultima') return json(res, versao);
      if (url.pathname === '/api/planos/precos') return json(res, { precos: [
        { plano: 'basico', periodicidade: 'mensal', valor: 49 }, { plano: 'basico', periodicidade: 'anual', valor: 490 },
        { plano: 'pro', periodicidade: 'mensal', valor: 99 }, { plano: 'pro', periodicidade: 'anual', valor: 990 }] });
      if (url.pathname === '/api/conta/cadastro' && req.method === 'POST')
        return json(res, { mensagem: `Enviamos o link de download para ${EMAIL}. Ele vale 24 horas.` }, 202);
      if (url.pathname.startsWith('/api/versoes/') && url.pathname.endsWith('/download')) return json(res, { title: 'Unauthorized' }, 401);
      return json(res, { detail: 'Fora da demonstração.' }, 404);
    }
    let arquivo = resolve(raiz, `.${decodeURIComponent(url.pathname)}`);
    if (!arquivo.startsWith(raiz) || !extname(arquivo) || !(await stat(arquivo).catch(() => null))?.isFile()) arquivo = resolve(raiz, 'index.html');
    res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream' });
    res.end(await readFile(arquivo));
  } catch (erro) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(String(erro));
  }
}).listen(porta, '127.0.0.1', () => process.stdout.write(`Landing real com a API fictícia: http://127.0.0.1:${porta}/__baixar?estado=sem-login\n`));
