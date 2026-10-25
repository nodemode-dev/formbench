import { defineConfig } from 'vite';

const FRONTEND_PORT = 5280;
const BACKEND_PORT = 8280;
const engine = { target: `http://127.0.0.1:${BACKEND_PORT}`, changeOrigin: true };
const engineSocket = { target: `ws://127.0.0.1:${BACKEND_PORT}`, ws: true, changeOrigin: true };
const proxy = { '/ranker/api/events': engineSocket, '/ranker/api': engine, '/ranker/mcp': engine, '/ranker/embed/v1/frame': engine };

export default defineConfig({
  base: process.env.FR_WINDOW_BASE || '/ranker/',
  root: '.',
  publicDir: 'public',
  server: {
    port: FRONTEND_PORT,
    host: false,
    strictPort: true,
    fs: { allow: ['..'] },
    proxy,
  },
  preview: {
    port: FRONTEND_PORT + 1,
    host: false,
    strictPort: true,
    proxy,
  },
  build: {
    outDir: process.env.FR_WINDOW_OUT || 'dist',
    sourcemap: true,
    target: 'es2022',
  },
});
