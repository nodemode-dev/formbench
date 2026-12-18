import { defineConfig } from 'vite';

const FRONTEND_PORT = 5280;
const BACKEND_PORT = 8280;
const engine = { target: `http://127.0.0.1:${BACKEND_PORT}`, changeOrigin: true };
const engineSocket = { target: `ws://127.0.0.1:${BACKEND_PORT}`, ws: true, changeOrigin: true };
const proxy = { '/bench/api/events': engineSocket, '/bench/api': engine, '/bench/mcp': engine, '/bench/embed/v1/frame': engine };

export default defineConfig({
  base: process.env.FB_WINDOW_BASE || process.env.FR_WINDOW_BASE || '/bench/',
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
    outDir: process.env.FB_WINDOW_OUT || process.env.FR_WINDOW_OUT || 'dist',
    sourcemap: true,
    target: 'es2022',
  },
});
