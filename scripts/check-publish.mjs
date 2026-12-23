import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { listLibraryPackages, listPublishablePackages, ROOT_DIR } from './workspace-packages.mjs';

const PUBLISHABLE_DIRS = listPublishablePackages().map((p) => p.dir);

function collectFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else out.push(full);
  }
  return out;
}

const errors = [];

// 1. 确认内部测试包标记为 private，且根/应用 tsconfig paths 未遗漏新包
const testingPkg = JSON.parse(readFileSync(resolve(ROOT_DIR, 'packages/testing/package.json'), 'utf8'));
if (!testingPkg.private) {
  errors.push('packages/testing/package.json must set "private": true to avoid accidental publish.');
}

const rootTsPaths = JSON.parse(readFileSync(resolve(ROOT_DIR, 'tsconfig.json'), 'utf8')).compilerOptions?.paths ?? {};
const playgroundTsPaths =
  JSON.parse(readFileSync(resolve(ROOT_DIR, 'apps/playground/tsconfig.json'), 'utf8')).compilerOptions?.paths ?? {};
for (const p of listLibraryPackages()) {
  if (!p.dom && !rootTsPaths[p.name]) {
    errors.push(`tsconfig.json compilerOptions.paths missing "${p.name}" -> ["${p.dir}/src/index.ts"]`);
  }
  if (!p.private && !playgroundTsPaths[p.name]) {
    errors.push(`apps/playground/tsconfig.json compilerOptions.paths missing "${p.name}" -> ["${p.dir}/src/index.ts"]`);
  }
}

// 2. 校验所有对外发布子包的 package.json 与 dist 产物
for (const relDir of PUBLISHABLE_DIRS) {
  const pkgDir = resolve(ROOT_DIR, relDir);
  const pkgJsonPath = resolve(pkgDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  const distDir = resolve(pkgDir, 'dist');

  if (pkg.main !== './dist/index.js') {
    errors.push(`${pkg.name}: "main" must be "./dist/index.js" (got ${pkg.main})`);
  }
  if (pkg.types !== './dist/index.d.ts') {
    errors.push(`${pkg.name}: "types" must be "./dist/index.d.ts" (got ${pkg.types})`);
  }
  if (
    !Array.isArray(pkg.files) ||
    !pkg.files.includes('dist') ||
    !pkg.files.includes('README.md') ||
    !pkg.files.includes('LICENSE')
  ) {
    errors.push(`${pkg.name}: "files" must include "dist", "README.md", and "LICENSE"`);
  }
  if (!pkg.description || typeof pkg.description !== 'string') {
    errors.push(`${pkg.name}: missing "description" in package.json`);
  }
  if (pkg.license !== 'MIT') {
    errors.push(`${pkg.name}: "license" must be "MIT" (got ${pkg.license})`);
  }
  if (!existsSync(resolve(pkgDir, 'README.md'))) {
    errors.push(`${pkg.name}: missing README.md`);
  }
  if (!existsSync(resolve(pkgDir, 'LICENSE'))) {
    errors.push(`${pkg.name}: missing LICENSE`);
  }
  if (pkg.sideEffects !== false) {
    errors.push(`${pkg.name}: "sideEffects" should be false for tree-shaking`);
  }
  const dotExport = pkg.exports?.['.'];
  if (!dotExport || dotExport.import !== './dist/index.js' || dotExport.types !== './dist/index.d.ts') {
    errors.push(`${pkg.name}: "exports['.']" must point to ./dist/index.js and ./dist/index.d.ts`);
  }
  if (pkg.dependencies?.['@nova-cbb/topo-testing']) {
    errors.push(`${pkg.name}: publishable package must not depend on private @nova-cbb/topo-testing`);
  }

  const jsEntry = resolve(distDir, 'index.js');
  const dtsEntry = resolve(distDir, 'index.d.ts');
  if (!existsSync(jsEntry)) errors.push(`${pkg.name}: missing dist/index.js (run pnpm run build:packages)`);
  if (!existsSync(dtsEntry)) errors.push(`${pkg.name}: missing dist/index.d.ts (run pnpm run build:packages)`);

  for (const file of collectFiles(distDir)) {
    if (!file.endsWith('.js') && !file.endsWith('.d.ts')) continue;
    const content = readFileSync(file, 'utf8');
    if (/from\s+['"][^'"]*spec\/topo-protocol/.test(content)) {
      errors.push(`${pkg.name}: leaked monorepo-relative "spec/topo-protocol" import in ${file}`);
    }
    if (/from\s+['"]\.\.\/.*\/src\//.test(content)) {
      errors.push(`${pkg.name}: leaked relative "/src/" import in ${file}`);
    }
  }
}

// 3. 对零依赖核心包 dist/index.js 做真实 Node ESM 加载冒烟测试
const SMOKE_NODE_PKGS = ['packages/core', 'packages/layout'];
for (const relDir of SMOKE_NODE_PKGS) {
  const entryUrl = pathToFileURL(resolve(ROOT_DIR, relDir, 'dist/index.js')).href;
  try {
    const mod = await import(entryUrl);
    if (Object.keys(mod).length === 0) {
      errors.push(`${relDir}: dist/index.js exported 0 symbols`);
    }
  } catch (err) {
    errors.push(`${relDir}: Node ESM import failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (errors.length > 0) {
  console.error('[FAIL] Publish readiness check failed:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`[PASS] Publish readiness check passed for all ${PUBLISHABLE_DIRS.length} packages.`);
