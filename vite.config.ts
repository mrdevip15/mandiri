import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const backend = 'http://127.0.0.1:' + (env.PORT ?? '3000');

  return {
    root: 'web',
    plugins: [react()],
    build: { outDir: '../dist', emptyOutDir: true },
    server: {
      strictPort: true,
      fs: { allow: [resolve('web'), resolve('node_modules'), resolve('shared')] },
      proxy: { '/api': backend, '/mcp': backend },
    },
  };
});
