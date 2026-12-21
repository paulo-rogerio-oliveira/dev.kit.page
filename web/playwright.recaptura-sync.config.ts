import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * (projeto sync, item 2) A RECAPTURA real das telas do item, ao lado das propostas fixadas (navegacao-usuario v006,
 * board-usuario v004 e admin-planos v003): o mesmo ambiente do playwright.config.ts (a API de verdade com SQLite temporário e a
 * web compilada), com dados de demonstração criados pela API. Só o roteiro `recaptura-sync.e2e.ts` roda aqui.
 * SEM trace, vídeo nem relatório HTML: o roteiro digita senhas de demonstração.
 */
export default defineConfig({
  ...base,
  projects: undefined,
  testMatch: 'recaptura-sync.e2e.ts',
  timeout: 600_000,
  reporter: [['list']],
  use: { ...base.use, screenshot: 'off', trace: 'off', video: 'off', actionTimeout: 30_000 },
});
