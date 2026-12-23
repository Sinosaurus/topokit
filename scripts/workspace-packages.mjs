/**
 * 工作区包清单的唯一来源（Single Source of Truth）。
 *
 * 通过 pnpm-workspace.yaml + 各包 package.json 自动发现 @nova-cbb/topo-* 库包，
 * 供构建 / 发布检查 / vitest / vite / vitepress / REPL 等统一复用，新增包无需再改多处清单。
 * 仅依赖 Node 内置模块，可被 .mjs 脚本与 *.config.ts 直接 import。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PACKAGE_SCOPE = '@nova-cbb/topo-';

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function isDomPackage(dir, pkgJson) {
  if ('vue' in (pkgJson.peerDependencies ?? {})) return true;
  const tsFile = resolve(ROOT_DIR, dir, 'tsconfig.json');
  if (!existsSync(tsFile)) return false;
  const lib = readJson(tsFile).compilerOptions?.lib;
  return Array.isArray(lib) && lib.some((entry) => /^dom(\.|$)/i.test(entry));
}

/** 读取 pnpm-workspace.yaml 中位于 packages/ 下的 glob（仅支持 `dir` 与 `dir/*` 两种形式） */
function libraryDirs() {
  const yaml = readFileSync(resolve(ROOT_DIR, 'pnpm-workspace.yaml'), 'utf8');
  const globs = [...yaml.matchAll(/^\s*-\s*['"]?([^'"\n#]+?)['"]?\s*$/gm)]
    .map((m) => m[1])
    .filter((g) => g.startsWith('packages/'));
  return globs.flatMap((glob) => {
    if (!glob.endsWith('/*')) return [glob];
    const base = glob.slice(0, -2);
    const abs = resolve(ROOT_DIR, base);
    if (!existsSync(abs)) return [];
    return readdirSync(abs, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => `${base}/${d.name}`);
  });
}

/** 按 package.json 中声明的工作区依赖做拓扑排序（同层按包名稳定排序） */
function topoSort(pkgs) {
  const byName = new Map(pkgs.map((p) => [p.name, p]));
  const state = new Map();
  const sorted = [];
  const visit = (p) => {
    const s = state.get(p.name);
    if (s === 2) return;
    if (s === 1) throw new Error(`[workspace-packages] Circular workspace dependency at ${p.name}`);
    state.set(p.name, 1);
    for (const dep of p.workspaceDeps) visit(byName.get(dep));
    state.set(p.name, 2);
    sorted.push(p);
  };
  pkgs.toSorted((a, b) => a.name.localeCompare(b.name)).forEach(visit);
  return sorted;
}

let cache = null;

/**
 * 全部库包（含 private 的 topo-testing），已按依赖拓扑排序。
 * @returns {Array<{ name: string; dir: string; entry: string; private: boolean; dom: boolean; hasSpecImport: boolean; workspaceDeps: string[] }>}
 */
export function listLibraryPackages() {
  if (cache) return cache;
  const raw = [];
  for (const dir of libraryDirs()) {
    const pkgFile = resolve(ROOT_DIR, dir, 'package.json');
    const entry = resolve(ROOT_DIR, dir, 'src/index.ts');
    if (!existsSync(pkgFile) || !existsSync(entry)) continue;
    const json = readJson(pkgFile);
    if (!json.name?.startsWith(PACKAGE_SCOPE)) continue;
    const declared = { ...json.dependencies, ...json.peerDependencies };
    raw.push({
      name: json.name,
      dir,
      entry,
      private: Boolean(json.private),
      // 以 vue 为 peer，或在包级 tsconfig.json 中声明 DOM lib 的包运行在浏览器（DOM）环境
      dom: isDomPackage(dir, json),
      // 入口直接 re-export 仓库根 spec/ 协议定义（目前仅 topo-core）
      hasSpecImport: /from\s+['"](\.\.\/)+spec\//.test(readFileSync(entry, 'utf8')),
      workspaceDeps: Object.keys(declared)
        .filter((d) => d.startsWith(PACKAGE_SCOPE))
        .sort(),
    });
  }
  const names = new Set(raw.map((p) => p.name));
  for (const p of raw) p.workspaceDeps = p.workspaceDeps.filter((d) => names.has(d));
  cache = topoSort(raw);
  return cache;
}

/** 可发布（非 private）的库包，按依赖拓扑排序 */
export function listPublishablePackages() {
  return listLibraryPackages().filter((p) => !p.private);
}

/** 包名 -> 源码入口绝对路径，用于 vitest / vite / vitepress 的 resolve.alias */
export function sourceAliases({ includePrivate = true, includeDom = true } = {}) {
  return Object.fromEntries(
    listLibraryPackages()
      .filter((p) => (includePrivate || !p.private) && (includeDom || !p.dom))
      .map((p) => [p.name, p.entry])
  );
}

/** 包名 -> 在线 REPL bundle URL（/repl-libs/topo-*.js） */
export function replImportMap() {
  return Object.fromEntries(
    listPublishablePackages().map((p) => [p.name, `/repl-libs/${p.name.replace('@nova-cbb/', '')}.js`])
  );
}
