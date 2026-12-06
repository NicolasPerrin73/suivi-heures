import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'DEV_');
  const target = env.DEV_API_TARGET || 'http://127.0.0.1:3000';
  return {
    root: 'client',
    envDir: process.cwd(),
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target, changeOrigin: true, timeout: 10000 } },
    },
    build: { outDir: resolve(process.cwd(), 'dist/public'), emptyOutDir: true },
  };
});
