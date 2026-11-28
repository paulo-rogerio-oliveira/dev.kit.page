import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { PORTA_DA_WEB } from './e2e/ambiente';

// O roteiro das Ondas depende do servidor de demonstração (e2e/servidor-projetos.mjs, com a rota /__demo e o proxy de
// /api) e do dist compilado sem VITE_API_URL: por isso ele é projetos-ondas.e2e.ts, fora do padrão *.spec.ts da suíte
// comum do playwright.config.ts (o CI), como os roteiros de evidências. Rode-o com: npx playwright test -c playwright.projetos.config.ts
export default defineConfig({ ...base, testMatch: 'projetos-ondas.e2e.ts',
  projects: [{ name: 'projetos', testMatch: 'projetos-ondas.e2e.ts' }],
  use: { ...base.use, baseURL: `http://127.0.0.1:${PORTA_DA_WEB}`, channel: 'msedge' },
  reporter: [['list'], ['junit', { outputFile: 'test-results/projetos-junit.xml' }]],
  webServer: [
    { ...base.webServer[0], command: base.webServer[0].command + ' --no-build' },
    { command: 'node e2e/servidor-projetos.mjs', url: `http://127.0.0.1:${PORTA_DA_WEB}`, timeout: 30_000,
      reuseExistingServer: false, env: { DEVKIT_DEMO_PROJETOS: '1' } },
  ],
});
