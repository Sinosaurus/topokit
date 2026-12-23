import { copyFileSync, existsSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listPublishablePackages, ROOT_DIR as REPO_ROOT } from '../../../scripts/workspace-packages.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = resolve(__dirname, '..');
const OUT_DIR = resolve(DOCS_DIR, 'public/repl-libs');

/**
 * 全部可发布 @nova-cbb/topo-* 工作区包的源码入口映射（由 scripts/workspace-packages.mjs 自动派生）。
 * 通过单次多入口 ESM 构建输出到 public/repl-libs/*.js，
 * 让 @vue/repl 在线调试沙盒共享同一份公共 chunk（避免 Symbol / 单例重复实例化）并保持零外网依赖。
 */
export const REPL_PACKAGES = listPublishablePackages().map(p => ({
  pkg: p.name,
  file: p.name.replace('@nova-cbb/', ''),
  entry: p.entry,
}));

function findPnpmVite8Entry() {
  const pnpmDir = resolve(REPO_ROOT, 'node_modules/.pnpm');
  if (!existsSync(pnpmDir)) return null;
  const entries = readdirSync(pnpmDir).filter(d => d.startsWith('vite@8.'));
  entries.sort().reverse();
  for (const dir of entries) {
    const pkgJson = resolve(pnpmDir, dir, 'node_modules/vite/package.json');
    const esmEntry = resolve(pnpmDir, dir, 'node_modules/vite/dist/node/index.js');
    if (existsSync(pkgJson) && existsSync(esmEntry)) {
      const ver = JSON.parse(readFileSync(pkgJson, 'utf8')).version ?? '8.x';
      return { entry: esmEntry, version: ver };
    }
  }
  return null;
}

async function loadViteBuild() {
  const candidates = [
    resolve(REPO_ROOT, 'package.json'),
    resolve(DOCS_DIR, 'package.json'),
  ];
  const resolved = [];
  for (const pkgPath of candidates) {
    try {
      const req = createRequire(pkgPath);
      const vitePkgPath = req.resolve('vite/package.json');
      const version = JSON.parse(readFileSync(vitePkgPath, 'utf8')).version ?? '0.0.0';
      resolved.push({ entry: req.resolve('vite'), version });
    } catch {
      // try next
    }
  }
  const pnpmVite8 = findPnpmVite8Entry();
  if (pnpmVite8) resolved.push(pnpmVite8);
  resolved.sort((a, b) => Number(b.version.split('.')[0]) - Number(a.version.split('.')[0]));

  for (const item of resolved) {
    try {
      const mod = await import(pathToFileURL(item.entry).href);
      if (typeof mod.build === 'function') {
        return {
          viteBuild: mod.build,
          isVite8: Number(item.version.split('.')[0]) >= 8,
        };
      }
    } catch {
      // try next
    }
  }
  throw new Error('[build-repl-libs] Unable to resolve vite from workspace.');
}

async function main() {
  const t0 = Date.now();
  const { viteBuild, isVite8 } = await loadViteBuild();
  const bundlerKey = isVite8 ? 'rolldownOptions' : 'rollupOptions';

  rmSync(OUT_DIR, { recursive: true, force: true });

  const input = Object.fromEntries(REPL_PACKAGES.map(item => [item.file, item.entry]));
  const alias = Object.fromEntries(REPL_PACKAGES.map(item => [item.pkg, item.entry]));

  await viteBuild({
    root: DOCS_DIR,
    publicDir: false,
    configFile: false,
    logLevel: 'warn',
    resolve: { alias },
    build: {
      outDir: OUT_DIR,
      emptyOutDir: true,
      target: 'es2020',
      minify: true,
      sourcemap: false,
      [bundlerKey]: {
        input,
        external: (id) => id === 'vue' || id.startsWith('vue/'),
        preserveEntrySignatures: 'strict',
        output: {
          format: 'es',
          entryFileNames: '[name].js',
          chunkFileNames: 'chunks/[name]-[hash].js',
        },
      },
    },
  });

  // 复制 es-module-shims.wasm.js 到 public/repl-libs/，避免 dev 模式下被 Vite optimizeDeps 误打包导致 ?url 失效
  const novaPkgPath = resolve(DOCS_DIR, 'node_modules/vitepress-theme-nova/package.json');
  if (existsSync(novaPkgPath)) {
    const realNovaDir = dirname(realpathSync(novaPkgPath));
    const shimsSrc = resolve(realNovaDir, '../es-module-shims/dist/es-module-shims.wasm.js');
    if (existsSync(shimsSrc)) {
      copyFileSync(shimsSrc, resolve(OUT_DIR, 'es-module-shims.wasm.js'));
    }
  }

  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(`[build-repl-libs] Built ${REPL_PACKAGES.length} ESM bundles into public/repl-libs/ in ${elapsed}s.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
