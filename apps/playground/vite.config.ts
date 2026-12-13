import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@topo/core': resolve(__dirname, '../../packages/core/src/index.ts'),
      '@topo/scene': resolve(__dirname, '../../packages/scene/src/index.ts'),
      '@topo/layout': resolve(__dirname, '../../packages/layout/src/index.ts'),
      '@topo/adapter-kit': resolve(__dirname, '../../packages/adapter-kit/src/index.ts'),
      '@topo/preset-itnet': resolve(__dirname, '../../packages/presets/itnet/src/index.ts'),
      '@topo/export-svg': resolve(__dirname, '../../packages/export-svg/src/index.ts'),
      '@topo/export-png': resolve(__dirname, '../../packages/export-png/src/index.ts'),
      '@topo/plugin-pathfinder': resolve(__dirname, '../../packages/plugins/pathfinder/src/index.ts'),
      '@topo/plugin-legend-filter': resolve(__dirname, '../../packages/plugins/legend-filter/src/index.ts'),
      '@topo/plugin-minimap': resolve(__dirname, '../../packages/plugins/minimap/src/index.ts'),
      '@topo/plugin-ai-layout': resolve(__dirname, '../../packages/plugins/ai-layout/src/index.ts'),
      '@topo/collab-yjs': resolve(__dirname, '../../packages/collab-yjs/src/index.ts'),
      '@topo/vue': resolve(__dirname, '../../packages/vue/src/index.ts'),
    },
  },
  build: {
    target: 'chrome90',
  },
  server: {
    host: '127.0.0.1',
  },
});
