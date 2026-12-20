import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: {
    port: 5173,
    // Listen on IPv4 so the studio (http://localhost:5173) and its preview origin (http://127.0.0.1:5173)
    // are both reachable: two origins, the same way production uses a separate preview host.
    host: '127.0.0.1',
    proxy: {
      '/api': { target: `http://localhost:${process.env.API_PORT || 8787}`, changeOrigin: false },
      '^/s/': { target: `http://localhost:${process.env.API_PORT || 8787}`, changeOrigin: false },
    },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2500,
  },
});
