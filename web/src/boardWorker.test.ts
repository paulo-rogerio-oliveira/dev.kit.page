import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

function worker(endereco = 'https://site.test/board?aba=chat') {
  const eventos: Record<string, (e: unknown) => void> = {};
  const showNotification = vi.fn(async (_titulo: string, _opcoes: NotificationOptions) => {});
  const openWindow = vi.fn(async () => {});
  const janela = { url: endereco, navigate: vi.fn(async () => {}), focus: vi.fn(async () => {}) };
  const matchAll = vi.fn(async () => [janela]);
  const self = { location: { origin: 'https://site.test' }, registration: { showNotification }, clients: { matchAll, openWindow },
    addEventListener: (nome: string, acao: (e: unknown) => void) => { eventos[nome] = acao; } };
  runInNewContext(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../public/board-sw.js'), 'utf8'), {
    self, URL, Response, fetch: (...args: unknown[]) => (globalThis as unknown as { fetch: (...a: unknown[]) => unknown }).fetch(...args),
  });
  return { eventos, showNotification, openWindow, matchAll, janela };
}

it('push mostra somente texto fixo mesmo que o payload tenha conteúdo sensível e substitui duplicatas pela tag', async () => {
  const w = worker(); const espera = vi.fn(); const id = 'a'.repeat(32);
  for (let n = 0; n < 2; n++) w.eventos.push({ data: { json: () => ({ entregaId: id, titulo: 'Segredo', body: 'token privado', url: 'https://evil.test' }) }, waitUntil: espera });
  await Promise.all(espera.mock.calls.map(c => c[0]));
  expect(w.showNotification).toHaveBeenCalledTimes(2);
  const [titulo, dados] = w.showNotification.mock.calls[0] as unknown as [string, NotificationOptions];
  expect(titulo).toBe('dev.kit · decisão pendente'); expect(dados.body).toBe('Há uma decisão pendente. Abra o dev.kit para conferir.');
  expect(JSON.stringify([titulo, dados])).not.toMatch(/Segredo|token privado|evil/);
  expect(dados.tag).toBe(`devkit-decisao-${id}`); expect(dados.data).toEqual({ entregaId: id });
  expect(w.showNotification.mock.calls[1]).toEqual(w.showNotification.mock.calls[0]);
});

it('push inválido não renderiza texto arbitrário', () => {
  const w = worker();
  w.eventos.push({ data: { json: () => ({ entregaId: '../login' }) }, waitUntil: vi.fn() });
  w.eventos.push({ data: { json: () => { throw new Error('JSON'); } }, waitUntil: vi.fn() });
  expect(w.showNotification).not.toHaveBeenCalled();
});

it('clique abre a decisão no Remote control aberto (também no caminho antigo /board) sem confiar em URL do payload', async () => {
  const w = worker(); const espera = vi.fn(); const close = vi.fn(); const id = 'b'.repeat(32);
  w.eventos.notificationclick({ notification: { data: { entregaId: id, url: 'https://evil.test' }, close }, waitUntil: espera });
  await espera.mock.calls[0][0];
  expect(close).toHaveBeenCalledOnce(); expect(w.janela.navigate).toHaveBeenCalledWith(`https://site.test/remote-control?notificacao=${id}`);
  expect(w.janela.focus).toHaveBeenCalledOnce(); expect(w.openWindow).not.toHaveBeenCalled();
});

it('sem o Remote control aberto, o clique abre uma janela autenticável na mesma origem', async () => {
  const w = worker(); w.matchAll.mockResolvedValue([]); const espera = vi.fn(); const id = 'c'.repeat(32);
  w.eventos.notificationclick({ notification: { data: { entregaId: id }, close: vi.fn() }, waitUntil: espera });
  await espera.mock.calls[0][0]; expect(w.openWindow).toHaveBeenCalledWith(`https://site.test/remote-control?notificacao=${id}`);
});

it('(projeto sync) a janela já no Remote control é a reaproveitada; outra página do site não', async () => {
  const id = 'd'.repeat(32);
  for (const [endereco, reaproveita] of [['https://site.test/remote-control?aba=board', true], ['https://site.test/conta', false]] as const) {
    const w = worker(endereco); const espera = vi.fn();
    w.eventos.notificationclick({ notification: { data: { entregaId: id }, close: vi.fn() }, waitUntil: espera });
    await espera.mock.calls[0][0];
    expect(w.janela.navigate).toHaveBeenCalledTimes(reaproveita ? 1 : 0);
    expect(w.openWindow).toHaveBeenCalledTimes(reaproveita ? 0 : 1);
  }
});

it('(projeto sync) sem rede, o Remote control (e o /board antigo) mostra a página offline com o nome novo', async () => {
  const w = worker(); const fetch = vi.fn(() => Promise.reject(new Error('offline')));
  const g = globalThis as unknown as { fetch: unknown }; const original = g.fetch; g.fetch = fetch;
  try {
    for (const caminho of ['/remote-control', '/board']) {
      let resposta: Promise<Response> | undefined;
      w.eventos.fetch({ request: { mode: 'navigate', url: `https://site.test${caminho}` }, respondWith: (r: Promise<Response>) => { resposta = r; } });
      const html = await (await resposta!).text();
      expect(html).toContain('<h1>Remote control sem conexão</h1>');
      expect(html).toContain('href="/remote-control"');
      expect(html).not.toMatch(/Board sem conexão/);
    }
    let outra = false;
    w.eventos.fetch({ request: { mode: 'navigate', url: 'https://site.test/conta' }, respondWith: () => { outra = true; } });
    expect(outra).toBe(false);
  } finally { g.fetch = original; }
});
