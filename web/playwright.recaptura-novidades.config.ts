import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * (termos, item 4) O cadastro das novidades na API e na web descartáveis da configuração existente, com as releases de um GitHub
 * FALSO (e2e/servidor-releases.mjs): o cenário ponta a ponta e a recaptura ao lado da proposta fixada (admin-novidades v001).
 * SEM trace, vídeo nem relatório HTML: o roteiro digita senhas de demonstração.
 */
const PORTA_DAS_RELEASES = Number(process.env.DEVKIT_E2E_RELEASES_PORT ?? 4198);
const [api, web] = base.webServer as { command: string; url: string; env: Record<string, string> }[];

export default defineConfig({
  ...base,
  projects: undefined,
  testMatch: ['novidades.spec.ts', 'recaptura-novidades.e2e.ts'],
  timeout: 300_000,
  reporter: [['list']],
  use: { ...base.use, channel: process.env.DEVKIT_E2E_BROWSER_CHANNEL ?? 'msedge', screenshot: 'off', trace: 'off', video: 'off', actionTimeout: 15_000 },
  webServer: [
    { command: 'node e2e/servidor-releases.mjs', url: `http://127.0.0.1:${PORTA_DAS_RELEASES}/__pronto`, reuseExistingServer: false },
    // O token é fictício, e a lista fica 1 minuto em memória (o mínimo).
    { ...api, env: { ...api.env, REPO_KEY: 'token-ficticio-do-e2e', Atualizacao__UrlDaApi: `http://127.0.0.1:${PORTA_DAS_RELEASES}/`, Atualizacao__CacheMinutos: '1' } },
    web,
  ],
});
