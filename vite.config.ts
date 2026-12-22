/**
 * TopoKit Monorepo 根目录统一构建配置（基于 Vite 8 + Rolldown + Oxc，完全摆脱 esbuild）
 *
 * 使用说明：
 * 1. 这里配置的 build / plugins / define / oxc 等 Vite 8 选项会自动合并到全部 15 个可发布子包的构建中；
 * 2. 若需针对单个子包定制，可通过 process.env.TOPO_BUILD_PACKAGE 区分，或在对应子包目录下放置 vite.config.ts；
 * 3. 也可通过 CLI 指定其他配置文件：pnpm run build:packages -- --config ./custom.vite.config.ts --mode production
 */
export interface RootBuildEnv {
  command?: 'build' | 'serve';
  mode?: string;
}

export default ({ mode = 'production' }: RootBuildEnv = {}) => {
  const isProd = mode === 'production';

  return {
    define: {
      __TOPO_DEV__: JSON.stringify(!isProd),
    },
    plugins: [],
    build: {
      target: 'es2020',
      sourcemap: true,
      // 库产物默认保留可读性；如需压缩可改为 'oxc'（Vite 8 原生 Oxc 压缩器，无需 esbuild）
      minify: 'oxc',
      rolldownOptions: {
        // 可在此追加自定义 external；构建脚本会自动与内置外部依赖（vue / yjs / node:* / @nova-cbb/topo-*）合并
        external: [] as Array<string | RegExp>,
      },
    },
  };
};
