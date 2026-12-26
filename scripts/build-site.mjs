/**
 * 一体化站点构建脚本（支持 GitHub Pages 与内网任意子路径部署）：
 * 同时构建 apps/docs 与 apps/playground，并合并输出至 site-dist/（演练场挂载在 <SITE_BASE>playground/）。
 *
 * 用法示例：
 *   pnpm run site:build                                    # 默认根路径 /（文档 /，演练场 /playground/）
 *   SITE_BASE=/kaiyangjs/ pnpm run site:build                # 子路径部署（文档 /kaiyangjs/，演练场 /kaiyangjs/playground/）
 *   SITE_BASE=/topo/ OUT_DIR=dist-site pnpm run site:build # 自定义输出目录
 */
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT_DIR } from './workspace-packages.mjs';

function normalizeBase(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === '/') return '/';
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`;
}

const siteBase = normalizeBase(process.env.SITE_BASE || process.env.DOCS_BASE || '/');
const docsBase = siteBase;
const playgroundBase = normalizeBase(process.env.PLAYGROUND_BASE || `${siteBase}playground/`);
const outDir = resolve(ROOT_DIR, process.env.OUT_DIR || 'site-dist');
const playgroundUrlEnv = (process.env.PLAYGROUND_URL || '').trim();

console.log(`[build-site] DOCS_BASE=${docsBase}`);
console.log(`[build-site] PLAYGROUND_BASE=${playgroundBase}`);
if (playgroundUrlEnv) console.log(`[build-site] PLAYGROUND_URL=${playgroundUrlEnv}`);
console.log(`[build-site] OUT_DIR=${outDir}`);

execSync('pnpm run docs:build', {
  cwd: ROOT_DIR,
  stdio: 'inherit',
  env: {
    ...process.env,
    DOCS_BASE: docsBase,
    ...(playgroundUrlEnv ? { PLAYGROUND_URL: playgroundUrlEnv } : {}),
  },
});

execSync('pnpm run playground:build', {
  cwd: ROOT_DIR,
  stdio: 'inherit',
  env: {
    ...process.env,
    PLAYGROUND_BASE: playgroundBase,
  },
});

rmSync(outDir, { recursive: true, force: true });
mkdirSync(resolve(outDir, 'playground'), { recursive: true });
cpSync(resolve(ROOT_DIR, 'apps/docs/.vitepress/dist'), outDir, { recursive: true });
cpSync(resolve(ROOT_DIR, 'apps/playground/dist'), resolve(outDir, 'playground'), { recursive: true });
writeFileSync(resolve(outDir, '.nojekyll'), '');

console.log(`[PASS] Unified site bundle ready at ${outDir}`);
