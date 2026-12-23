import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { sourceAliases } from '../../scripts/workspace-packages.mjs';

export default defineConfig({
  base: process.env.PLAYGROUND_BASE || '/',
  plugins: [vue()],
  resolve: {
    alias: sourceAliases({ includePrivate: false }),
  },
  build: {
    target: 'chrome90',
    rolldownOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('/node_modules/vue') || id.includes('/node_modules/@vue/')) {
            return 'vendor-vue';
          }
          if (id.includes('/packages/core/') || id.includes('/packages/scene/') || id.includes('/packages/layout/')) {
            return 'topo-engine';
          }
          if (id.includes('/packages/canvas/')) {
            return 'topo-canvas';
          }
          if (id.includes('/packages/vue/')) {
            return 'topo-vue';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
  },
});
