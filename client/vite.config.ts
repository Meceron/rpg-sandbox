import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev (docker compose) the API/WS server runs in another container: set API_TARGET=http://server:3001
const target = process.env.API_TARGET ?? 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target, changeOrigin: true },
      '/ws': { target, ws: true, changeOrigin: true },
    },
  },
});
