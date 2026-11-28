import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev (docker compose) the API/WS server runs in another container: set API_TARGET=http://server:3001
const target = process.env.API_TARGET ?? 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  // the dice engine loads its physics worker through import.meta.url: pre-bundling would move it
  optimizeDeps: { exclude: ['@3d-dice/dice-box'] },
  server: {
    port: 5173,
    // Docker Desktop on Windows does not forward file-change events through bind mounts -> poll instead.
    watch: { usePolling: process.env.CHOKIDAR_USEPOLLING === 'true', interval: 300 },
    proxy: {
      '/api': { target, changeOrigin: true },
      '/ws': { target, ws: true, changeOrigin: true },
    },
  },
});
