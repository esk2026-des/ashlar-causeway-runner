import { defineConfig } from 'vite';

// Theatre.js Studio is AGPL-3.0, so public builds leave it out unless STUDIO=1 is set.
export default defineConfig(({ command }) => ({
  define: { __STUDIO__: JSON.stringify(command === 'serve' || process.env.STUDIO === '1') },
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
}));
