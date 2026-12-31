import { defineConfig } from '@playwright/test';
import previa from './playwright.previa.config';

/**
 * (new-sync, item 12) A prova do site com as contas bernado e admin (e2e/prova-sync.e2e.ts). Os dois destinos fazem o mesmo caminho:
 * `local` sobe a API e a web deste commit, como a prévia, e cria as contas; `publicado` usa o site no ar e as quatro chaves das
 * Configurações do dev.kit (`devcli segredos --executar`). DEVKIT_PROVA_SYNC_DESTINO escolhe um; vazia ou `ambos`, roda os dois.
 * Sem rastro nem captura automática: eles guardariam o que as telas e as chamadas mostram da conta de verdade.
 */
const destino = (process.env.DEVKIT_PROVA_SYNC_DESTINO ?? '').trim();
const SITE = 'https://black-forest-00e9a2410.4.azurestaticapps.net';

export default defineConfig({
  ...previa,
  testMatch: 'prova-sync.e2e.ts',
  timeout: 120_000,
  reporter: [['list']],
  use: {
    ...previa.use,
    channel: process.env.DEVKIT_E2E_BROWSER_CHANNEL ?? 'msedge',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 20_000,
    screenshot: 'off',
    trace: 'off',
    video: 'off',
  },
  projects: [
    { name: 'local' },
    { name: 'publicado', use: { baseURL: (process.env.DEVKIT_PROVA_SYNC_SITE ?? SITE).replace(/\/$/, '') } },
  ].filter((p) => ['', 'ambos', p.name].includes(destino)),
  webServer: destino === 'publicado' ? undefined : previa.webServer,
});
