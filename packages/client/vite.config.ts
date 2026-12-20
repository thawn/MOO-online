import { defineConfig, loadEnv } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_TARGET || 'http://127.0.0.1:3000';

  return {
    plugins: [svelte()],
    cacheDir: process.env.MOOO_VITE_CACHE_DIR,
    server: {
      host: '127.0.0.1',
      port: Number(env.VITE_PORT) || 5173,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    resolve: {
      alias: {
        '@mooo/shared': new URL('../shared/src/index.ts', import.meta.url).pathname,
      },
    },
  };
});
