import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const client = fileURLToPath(new URL('.', import.meta.url));
const shared = fileURLToPath(new URL('../shared/', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, client, [
    'FOODSHARE_DEV_API_TARGET',
    'REACT_APP_API_URL',
    'REACT_APP_SOCKET_URL'
  ]);
  const target = env.FOODSHARE_DEV_API_TARGET || 'http://127.0.0.1:5000';
  const proxy = {
    '^/api(?:/|$)': { target },
    '^/uploads(?:/|$)': { target },
    '^/socket[.]io(?:/|$)': { target, ws: true, rewriteWsOrigin: false }
  };

  return {
    plugins: [react()],
    define: {
      __LEGACY_API_URL__: JSON.stringify(mode === 'test' ? '' : env.REACT_APP_API_URL || ''),
      __LEGACY_SOCKET_URL__: JSON.stringify(mode === 'test' ? '' : env.REACT_APP_SOCKET_URL || '')
    },
    server: { port: 3000, strictPort: true, proxy, fs: { allow: [client, shared] } },
    preview: { port: 3000, strictPort: true, proxy },
    build: { outDir: 'build', assetsDir: 'static' },
    test: { environment: 'jsdom', globals: true, setupFiles: ['./src/setupTests.js'] }
  };
});
