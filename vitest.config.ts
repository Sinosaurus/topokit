import { defineConfig } from 'vitest/config';
import { sourceAliases } from './scripts/workspace-packages.mjs';

export default defineConfig({
  resolve: {
    alias: sourceAliases({ includeDom: false }),
  },
  test: {
    // FF-01: Core / Scene / Layout 强制运行在纯 Node 环境（零 DOM / 无 jsdom）
    environment: 'node',
    // 复用 worker 以加速全量单测启动（~2s -> ~1s）
    isolate: false,
    include: [
      'packages/*/src/**/*.spec.ts',
      'packages/presets/*/src/**/*.spec.ts',
      'packages/plugins/*/src/**/*.spec.ts',
      'apps/playground/src/**/*.spec.ts',
    ],
    // 默认 dot 输出，减少日志量（本地排查可加 --reporter=verbose）
    reporters: ['dot'],
  },
});
