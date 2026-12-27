import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/** (new-sync, item 11) A aba Produtos: o cenário ponta a ponta e a recaptura, na API e na web descartáveis da configuração existente. */
export default defineConfig({
  ...base,
  projects: undefined,
  testMatch: ['produtos.spec.ts', 'recaptura-produtos.e2e.ts'],
  use: { ...base.use, channel: process.env.DEVKIT_E2E_BROWSER_CHANNEL ?? 'msedge', actionTimeout: 15_000, screenshot: 'off', trace: 'off' },
  reporter: [['list'], ['junit', { outputFile: 'test-results/produtos-junit.xml' }]],
});
