import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/@xterm/')) return 'terminal';
          if (id.includes('/node_modules/react')) return 'react';
        }
      }
    }
  },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': { target: 'http://127.0.0.1:4178', changeOrigin: true },
      '/ws': { target: 'ws://127.0.0.1:4178', ws: true, changeOrigin: true }
    }
  }
});
