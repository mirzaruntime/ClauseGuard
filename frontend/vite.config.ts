import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { loadEnv, type Plugin } from 'vite';

function productionCsp(mode: string): Plugin {
  return {
    name: 'clauseguard-production-csp',
    transformIndexHtml(html) {
      if (mode !== 'production') return html;
      const buildEnv = loadEnv(mode, process.cwd(), 'VITE_');
      const apiBase = buildEnv.VITE_API_BASE_URL ?? '/api';
      const apiOrigin = apiBase.startsWith('/') ? null : new URL(apiBase).origin;
      const connectSources = ["'self'", ...(apiOrigin ? [apiOrigin] : [])].join(' ');
      const policy = [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'self'",
        "script-src 'self'",
        "style-src 'self' https://fonts.googleapis.com",
        // Recharts and several controls calculate dimensions as style attributes.
        "style-src-attr 'unsafe-inline'",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob:",
        `connect-src ${connectSources}`,
      ].join('; ');
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      );
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), productionCsp(mode)],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    host: true,
    port: 5173,
    // The API client defaults to the relative path "/api" (see src/api/client.ts),
    // so in dev that request lands here and gets forwarded to the real backend
    // (default backend PORT=4000). Override with
    // VITE_API_BASE_URL in .env.local to point at a different backend instead.
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  build: {
    sourcemap: false,
  },
}));
