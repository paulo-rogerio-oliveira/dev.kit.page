/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { validarConfiguracaoDePreview } from './configuracaoDePreview';

/**
 * A URL pública do site nas meta tags (canonical, Open Graph): o og:image precisa ser absoluto. Vem
 * de VITE_SITE_URL no build (a variável do Static Web Apps); sem ela, os caminhos do Open Graph ficam
 * relativos e o canonical sai (um canonical relativo é inválido para os buscadores).
 */
function urlDoSite(url: string): Plugin {
  const base = url.replace(/\/$/, '');
  return {
    name: 'url-do-site',
    transformIndexHtml: (html) =>
      (base ? html : html.replace(/\s*<link rel="canonical"[^>]*>/, '')).replaceAll('__URL_DO_SITE__', base),
  };
}

// A base da API vem de VITE_API_URL (ver .env.example); os testes de componente não a usam —
// o MSW responde no lugar dela.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (process.env.DEVKIT_PREVIEW === '1' || mode === 'preview') validarConfiguracaoDePreview(env);
  return {
    plugins: [react(), urlDoSite(env.VITE_SITE_URL ?? '')],
    server: { port: 5173 },
    // A prévia com a API do mesmo commit (projeto previa-completa): o front com VITE_API_URL vazia fala com a MESMA origem, e
    // o vite preview encaminha /api para a API em modo demonstração (DEVKIT_PREVIA_API) — como o servidor da prévia do dev.kit.
    preview: {
      port: 4173,
      proxy: process.env.DEVKIT_PREVIA_API ? { '/api': { target: process.env.DEVKIT_PREVIA_API, changeOrigin: false } } : undefined,
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/testes/setup.ts'],
      env: { VITE_API_URL: 'http://api.test' },
      include: ['src/**/*.test.{ts,tsx}'],
      // O teto por teste acima da espera dos findBy* (5 s, em testes/setup.ts): a suíte inteira em paralelo é mais lenta.
      testTimeout: 20_000,
      reporters: ['default', 'junit'],
      outputFile: { junit: './test-results/vitest-junit.xml' },
    },
  };
});
