import { defineConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * O e2e da prévia local (projeto previa-completa, item 1): a API do MESMO commit sobe como o manifesto .devkit/previa.json
 * manda — modo demonstração, SQLite numa pasta temporária, 127.0.0.1 —, e o site compilado com VITE_API_URL vazia fala com a
 * mesma origem: o vite preview encaminha /api para a API (o que o servidor da prévia do dev.kit faz). Nada de produção.
 */
const raiz = fileURLToPath(new URL('..', import.meta.url));
const manifesto = JSON.parse(readFileSync(join(raiz, '.devkit', 'previa.json'), 'utf8')) as {
  api: { projeto: string; saude: string; ambiente: Record<string, string> };
  front: { ambiente: Record<string, string> };
};

export const PORTA_DA_API_DA_PREVIA = Number(process.env.DEVKIT_PREVIA_API_PORT ?? 5299);
export const PORTA_DA_WEB_DA_PREVIA = Number(process.env.DEVKIT_PREVIA_WEB_PORT ?? 4299);
// A mesma pasta no processo principal e nos workers (que relêem esta configuração): a variável passa adiante.
process.env.DEVKIT_PREVIA_PASTA ??= join(tmpdir(), `devkitpage-previa-${process.pid}-${Date.now()}`).replaceAll('\\', '/');
const pasta = process.env.DEVKIT_PREVIA_PASTA;

const preencher = (valor: string) => valor.replaceAll('{porta}', String(PORTA_DA_API_DA_PREVIA)).replaceAll('{pasta}', pasta);
const ambienteDaApi = Object.fromEntries(Object.entries(manifesto.api.ambiente).map(([chave, valor]) => [chave, preencher(valor)]));

export default defineConfig({
  testDir: './e2e',
  testMatch: 'previa.e2e.ts',
  timeout: 120_000,
  workers: 1,
  reporter: [['list'], ['junit', { outputFile: 'test-results/previa-junit.xml' }]],
  use: {
    channel: process.env.DEVKIT_E2E_BROWSER_CHANNEL,
    baseURL: `http://127.0.0.1:${PORTA_DA_WEB_DA_PREVIA}`,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `dotnet run --project ${JSON.stringify(join(raiz, manifesto.api.projeto))} --no-launch-profile`,
      url: `http://127.0.0.1:${PORTA_DA_API_DA_PREVIA}${manifesto.api.saude}`,
      timeout: 300_000,
      reuseExistingServer: false,
      env: ambienteDaApi,
    },
    {
      command: `npx vite build && npx vite preview --host 127.0.0.1 --port ${PORTA_DA_WEB_DA_PREVIA} --strictPort`,
      url: `http://127.0.0.1:${PORTA_DA_WEB_DA_PREVIA}`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: { ...manifesto.front.ambiente, DEVKIT_PREVIA_API: `http://127.0.0.1:${PORTA_DA_API_DA_PREVIA}` },
    },
  ],
});
