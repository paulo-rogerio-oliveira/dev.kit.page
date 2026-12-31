import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * (bugs-v9, item 3) A RECAPTURA real da Venda no site, ao lado da proposta fixada (admin-planos v005): o mesmo ambiente do
 * playwright.config.ts (a API de verdade com SQLite temporário e a web compilada), com dados de demonstração criados pela API. Só o
 * roteiro `recaptura-venda.e2e.ts` roda aqui. SEM trace, vídeo nem relatório HTML: o roteiro digita senhas de demonstração.
 */
export default defineConfig({
  ...base,
  projects: undefined,
  testMatch: 'recaptura-venda.e2e.ts',
  timeout: 600_000,
  reporter: [['list']],
  use: { ...base.use, screenshot: 'off', trace: 'off', video: 'off', actionTimeout: 30_000 },
});
