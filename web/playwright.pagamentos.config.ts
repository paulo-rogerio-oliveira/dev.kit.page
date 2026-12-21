import { defineConfig } from '@playwright/test';

/**
 * (pagamento-asaas, item 2) O e2e do checkout pelo Asaas e do admin Pagamentos contra a API FALSA (e2e/servidor-pagamentos.mjs):
 * o dist compilado (a mesma origem, sem VITE_API_URL) servido pelo servidor falso, que responde o contrato de
 * docs/pagamentos-asaas.md sem chamar o Asaas. Fora do padrão *.spec.ts da suíte comum (que sobe a API de verdade), como os
 * roteiros de evidências. As capturas vão para test-results/pagamentos-asaas/. Rode com:
 * npx playwright test -c playwright.pagamentos.config.ts
 */
const PORTA = Number(process.env.DEVKIT_E2E_PAGAMENTOS_PORT ?? 4197);

export default defineConfig({
  testDir: './e2e',
  testMatch: 'pagamentos-asaas.e2e.ts',
  timeout: 180_000,
  workers: 1,
  reporter: [['list'], ['junit', { outputFile: 'test-results/pagamentos-asaas-junit.xml' }]],
  use: {
    channel: process.env.DEVKIT_E2E_BROWSER_CHANNEL,
    baseURL: `http://127.0.0.1:${PORTA}`,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  webServer: {
    command: 'npx vite build && node e2e/servidor-pagamentos.mjs',
    url: `http://127.0.0.1:${PORTA}`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: { VITE_API_URL: '', DEVKIT_E2E_PAGAMENTOS_PORT: String(PORTA) },
  },
});
