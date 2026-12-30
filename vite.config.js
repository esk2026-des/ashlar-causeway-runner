import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { open: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2600, // Theatre Studio is large, but it is its own lazy chunk
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'], theatre: ['@theatre/core'] },
      },
    },
  },
  optimizeDeps: { include: ['@theatre/core', '@theatre/studio'] },
});
