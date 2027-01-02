import { defineConfig } from '@playwright/test';
import base from './playwright.recaptura-novidades.config';

/**
 * (termos, item 5) A recaptura da página pública das novidades, na API e no GitHub falso da recaptura do cadastro, com as datas das
 * propostas fixadas (novidades v001 e novidades-mobile v001).
 */
const [releases, ...demais] = base.webServer as { command: string; url: string; env?: Record<string, string> }[];

export default defineConfig({
  ...base,
  testMatch: 'recaptura-novidades-site.e2e.ts',
  webServer: [{ ...releases, env: { DEVKIT_E2E_RELEASES: 'v8=2026-12-20T18:00:00Z,v7=2026-12-05T18:00:00Z' } }, ...demais],
});
