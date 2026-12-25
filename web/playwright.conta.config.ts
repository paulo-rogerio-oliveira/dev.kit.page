import { defineConfig } from '@playwright/test';

/**
 * (assinaturas-e-leads, item 7) A assinatura na Minha conta, no dist compilado e com a API respondida pelo próprio roteiro
 * (e2e/conta-assinatura.e2e.ts, o contrato de docs/pagamentos-asaas.md): nada chama a API nem o Asaas. Fora do padrão *.spec.ts da
 * suíte comum. As capturas vão para test-results/conta-assinatura/. Rode com:
 * npx playwright test -c playwright.conta.config.ts
 */
const PORTA = Number(process.env.DEVKIT_E2E_CONTA_PORT ?? 4207);

export default defineConfig({
  testDir: './e2e',
  testMatch: 'conta-assinatura.e2e.ts',
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  outputDir: 'test-results/conta-assinatura-falhas',
  reporter: [['list'], ['junit', { outputFile: 'test-results/conta-assinatura-junit.xml' }]],
  use: {
    channel: process.env.DEVKIT_E2E_BROWSER_CHANNEL,
    baseURL: `http://127.0.0.1:${PORTA}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: 'light',
    actionTimeout: 10_000,
  },
  webServer: {
    command: `npx vite build && npx vite preview --host 127.0.0.1 --port ${PORTA} --strictPort`,
    url: `http://127.0.0.1:${PORTA}`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: { VITE_API_URL: '' },
  },
});
