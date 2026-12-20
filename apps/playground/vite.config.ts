import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { sourceAliases } from '../../tooling/workspace-packages.mjs';

export default defineConfig({
  base: process.env.PLAYGROUND_BASE || '/',
  plugins: [vue()],
  resolve: {
    alias: sourceAliases({ includePrivate: false }),
  },
  build: {
    target: 'chrome90',
  },
  server: {
    host: '127.0.0.1',
  },
});
