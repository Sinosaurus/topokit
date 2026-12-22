import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { listPublishablePackages, ROOT_DIR } from './workspace-packages.mjs';

const VITE_CONFIG_CANDIDATES = [
  'vite.config.ts',
  'vite.config.mts',
  'vite.config.js',
  'vite.config.mjs',
];

function findPnpmVite8Entry() {
  const pnpmDir = resolve(ROOT_DIR, 'node_modules/.pnpm');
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

async function loadViteApi() {
  const candidates = [
    resolve(ROOT_DIR, 'package.json'),
    resolve(ROOT_DIR, 'apps/docs/package.json'),
    resolve(ROOT_DIR, 'apps/playground/package.json'),
  ];

  // 优先解析已安装的 Vite 8（Rolldown + Oxc，彻底摆脱 esbuild）
  const resolved = [];
  for (const pkgPath of candidates) {
    try {
      const req = createRequire(pkgPath);
      const vitePkgPath = req.resolve('vite/package.json');
      const viteVer = JSON.parse(readFileSync(vitePkgPath, 'utf8')).version ?? '0.0.0';
      const viteEntry = req.resolve('vite');
      resolved.push({ entry: viteEntry, version: viteVer });
    } catch {
      // try next workspace package
    }
  }

  const pnpmVite8 = findPnpmVite8Entry();
  if (pnpmVite8) resolved.push(pnpmVite8);

  resolved.sort((a, b) => Number(b.version.split('.')[0]) - Number(a.version.split('.')[0]));

  for (const item of resolved) {
    try {
      const mod = await import(pathToFileURL(item.entry).href);
      if (typeof mod.build === 'function' && typeof mod.loadConfigFromFile === 'function') {
        return {
          viteBuild: mod.build,
          loadConfigFromFile: mod.loadConfigFromFile,
          mergeConfig: mod.mergeConfig,
          viteVersion: item.version,
          isVite8: Number(item.version.split('.')[0]) >= 8,
        };
      }
    } catch {
      // try next resolved entry
    }
  }
  throw new Error('[build-packages] Unable to resolve vite from workspace.');
}

const { viteBuild, loadConfigFromFile, mergeConfig, viteVersion, isVite8 } = await loadViteApi();
const TSC_BIN = resolve(ROOT_DIR, 'node_modules/.bin/tsc');

/**
 * 严格按拓扑依赖顺序构建全部可发布子包（由 tooling/workspace-packages.mjs 自动发现与拓扑排序）。
 * @nova-cbb/topo-testing 为内部测试与压测基座（private: true），不纳入对外发包列表。
 */
export const PUBLISHABLE_PACKAGES = listPublishablePackages();

const BUILT_DTS_PATHS = Object.fromEntries(
  PUBLISHABLE_PACKAGES.map(pkg => [pkg.name, [resolve(ROOT_DIR, pkg.dir, 'dist/index.d.ts')]])
);

function parseCliArgs(argv) {
  let configPath = process.env.TOPO_VITE_CONFIG || '';
  let mode = process.env.NODE_ENV || 'production';
  let filter = '';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--config' || arg === '-c') {
      configPath = argv[++i] ?? '';
    } else if (arg.startsWith('--config=')) {
      configPath = arg.slice('--config='.length);
    } else if (arg === '--mode' || arg === '-m') {
      mode = argv[++i] ?? mode;
    } else if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length);
    } else if (arg === '--filter' || arg === '-f') {
      filter = argv[++i] ?? '';
    } else if (arg.startsWith('--filter=')) {
      filter = arg.slice('--filter='.length);
    }
  }
  return { configPath, mode, filter };
}

function findConfigFile(dir, explicitPath) {
  if (explicitPath) {
    const abs = resolve(ROOT_DIR, explicitPath);
    if (!existsSync(abs)) {
      throw new Error(`[build-packages] Specified Vite config file not found: ${abs}`);
    }
    return abs;
  }
  for (const name of VITE_CONFIG_CANDIDATES) {
    const candidate = resolve(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function isExternalImport(id) {
  if (id.startsWith('node:')) return true;
  if (id === 'vue' || id.startsWith('vue/')) return true;
  if (id === 'yjs' || id.startsWith('yjs/')) return true;
  if (id.startsWith('@nova-cbb/topo-')) return true;
  return false;
}

function matchExternalRule(rule, id, parentId, isResolved) {
  if (!rule) return false;
  if (typeof rule === 'function') return Boolean(rule(id, parentId, isResolved));
  if (typeof rule === 'string') return id === rule || id.startsWith(`${rule}/`);
  if (rule instanceof RegExp) return rule.test(id);
  if (Array.isArray(rule)) {
    return rule.some(item => matchExternalRule(item, id, parentId, isResolved));
  }
  return false;
}

function composeExternals(baseFn, ...userExternals) {
  const validRules = userExternals.filter(Boolean);
  if (validRules.length === 0) return baseFn;
  return (id, parentId, isResolved) => {
    if (baseFn(id, parentId, isResolved)) return true;
    return validRules.some(rule => matchExternalRule(rule, id, parentId, isResolved));
  };
}

/** 兼容读取 Vite 8 的 rolldownOptions 与历史 rollupOptions，并提取 external */
function normalizeBundlerOptions(cfg) {
  if (!cfg?.build) {
    return { cleaned: cfg ?? {}, external: undefined };
  }
  const { rolldownOptions, rollupOptions, ...restBuild } = cfg.build;
  const mergedBundler = {
    ...rollupOptions,
    ...rolldownOptions,
  };
  const { external, ...restBundler } = mergedBundler;
  const bundlerKey = isVite8 ? 'rolldownOptions' : 'rollupOptions';
  return {
    cleaned: {
      ...cfg,
      build: {
        ...restBuild,
        ...(Object.keys(restBundler).length > 0 ? { [bundlerKey]: restBundler } : {}),
      },
    },
    external,
  };
}

async function loadUserViteConfig(configFile, mode, configRoot) {
  if (!configFile) return null;
  const loaded = await loadConfigFromFile(
    { command: 'build', mode, isSsrBuild: false, isPreview: false },
    configFile,
    configRoot
  );
  return loaded?.config ?? null;
}

function collectDtsFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectDtsFiles(full, out);
    else if (entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function copyDirSync(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, entry.name);
    const d = join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(s, d);
    } else {
      writeFileSync(d, readFileSync(s));
    }
  }
}

function emitDeclarations(pkg) {
  const pkgAbs = resolve(ROOT_DIR, pkg.dir);
  const distDir = resolve(pkgAbs, 'dist');
  const tmpRoot = resolve(ROOT_DIR, '.tmp-dts-build');
  rmSync(tmpRoot, { recursive: true, force: true });
  mkdirSync(tmpRoot, { recursive: true });

  const tmpTsconfig = resolve(tmpRoot, 'tsconfig.dts.json');
  const tmpOutDir = resolve(tmpRoot, 'out');

  const paths = {};
  for (const [depName, depPaths] of Object.entries(BUILT_DTS_PATHS)) {
    if (depName !== pkg.name) {
      paths[depName] = depPaths;
    }
  }

  const tsconfig = {
    compilerOptions: {
      target: 'ES2020',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      lib: pkg.dom ? ['ES2020', 'DOM', 'DOM.Iterable'] : ['ES2020'],
      strict: true,
      noUncheckedIndexedAccess: true,
      isolatedModules: true,
      skipLibCheck: true,
      declaration: true,
      emitDeclarationOnly: true,
      declarationMap: false,
      outDir: pkg.hasSpecImport ? tmpOutDir : distDir,
      rootDir: pkg.hasSpecImport ? ROOT_DIR : resolve(pkgAbs, 'src'),
      baseUrl: ROOT_DIR,
      paths,
    },
    include: pkg.hasSpecImport
      ? [resolve(ROOT_DIR, 'spec/topo-protocol.ts'), resolve(pkgAbs, 'src/**/*.ts')]
      : [resolve(pkgAbs, 'src/**/*.ts')],
    exclude: [
      resolve(pkgAbs, 'src/**/*.spec.ts'),
      resolve(pkgAbs, 'src/**/__tests__/**'),
    ],
  };

  writeFileSync(tmpTsconfig, JSON.stringify(tsconfig, null, 2));
  try {
    execFileSync(TSC_BIN, ['-p', tmpTsconfig], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
  } catch (err) {
    const stderr = err.stderr?.toString() || err.stdout?.toString() || String(err);
    throw new Error(`[build-packages] tsc declaration emit failed for ${pkg.name}:\n${stderr}`, { cause: err });
  }

  if (pkg.hasSpecImport) {
    const coreDtsSrc = resolve(tmpOutDir, pkg.dir, 'src');
    const protoDtsSrc = resolve(tmpOutDir, 'spec/topo-protocol.d.ts');
    copyDirSync(coreDtsSrc, distDir);
    writeFileSync(resolve(distDir, 'topo-protocol.d.ts'), readFileSync(protoDtsSrc));
    for (const dtsFile of collectDtsFiles(distDir)) {
      const text = readFileSync(dtsFile, 'utf8');
      if (text.includes('spec/topo-protocol')) {
        const fixed = text.replace(/(?:\.\.\/)+spec\/topo-protocol/g, './topo-protocol');
        writeFileSync(dtsFile, fixed);
      }
    }
  }

  rmSync(tmpRoot, { recursive: true, force: true });
}

async function buildJs(pkg, rootConfigFile, mode) {
  const pkgAbs = resolve(ROOT_DIR, pkg.dir);
  const distDir = resolve(pkgAbs, 'dist');
  const entry = resolve(pkgAbs, 'src/index.ts');

  process.env.TOPO_BUILD_PACKAGE = pkg.name;

  // 支持根路径 vite.config.ts + 可选子包级 packages/<pkg>/vite.config.ts 叠加
  const rootUserRaw = await loadUserViteConfig(rootConfigFile, mode, ROOT_DIR);
  const pkgConfigFile = findConfigFile(pkgAbs);
  const pkgUserRaw = await loadUserViteConfig(pkgConfigFile, mode, pkgAbs);

  const rootNorm = normalizeBundlerOptions(rootUserRaw);
  const pkgNorm = normalizeBundlerOptions(pkgUserRaw);
  const bundlerKey = isVite8 ? 'rolldownOptions' : 'rollupOptions';

  const baseConfig = {
    root: pkgAbs,
    mode,
    logLevel: 'silent',
    configFile: false,
    build: {
      outDir: distDir,
      emptyOutDir: true,
      sourcemap: true,
      minify: false,
      target: 'es2020',
      lib: {
        entry,
        formats: ['es'],
        fileName: () => 'index.js',
      },
      [bundlerKey]: {
        // 保留 ESM 模块边界，配合 sideEffects: false 实现跨打包器（Vite/Rollup/Webpack/Rspack/esbuild）精准 tree-shaking
        treeshake: {
          moduleSideEffects: false,
          propertyReadSideEffects: false,
        },
        output: {
          preserveModules: true,
          preserveModulesRoot: pkg.hasSpecImport ? ROOT_DIR : resolve(pkgAbs, 'src'),
          entryFileNames: chunkInfo => {
            const name = chunkInfo.name.replace(/\\/g, '/');
            if (pkg.hasSpecImport && name.endsWith('spec/topo-protocol')) {
              return 'topo-protocol.js';
            }
            const prefix = `${pkg.dir.replace(/\\/g, '/')}/src/`;
            if (pkg.hasSpecImport && name.startsWith(prefix)) {
              return `${name.slice(prefix.length)}.js`;
            }
            return `${name}.js`;
          },
          chunkFileNames: 'chunks/[name]-[hash].js',
        },
      },
    },
  };

  let merged = mergeConfig(baseConfig, rootNorm.cleaned);
  if (pkgUserRaw) {
    merged = mergeConfig(merged, pkgNorm.cleaned);
  }

  // 确保始终保留核心外部依赖规则，并与用户自定义的 external 组合生效
  merged.configFile = false;
  merged.root = pkgAbs;
  merged.build = merged.build ?? {};
  const existingBundler = merged.build[bundlerKey] ?? {};
  merged.build[bundlerKey] = {
    ...existingBundler,
    external: composeExternals(isExternalImport, rootNorm.external, pkgNorm.external),
  };

  await viteBuild(merged);

  // 对直接引用根 spec/topo-protocol.ts 的包（如 topo-core），归一化编译产物中的相对路径
  if (pkg.hasSpecImport) {
    const collectJs = (dir, out = []) => {
      if (!existsSync(dir)) return out;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) collectJs(full, out);
        else if (entry.name.endsWith('.js')) out.push(full);
      }
      return out;
    };
    for (const jsFile of collectJs(distDir)) {
      const content = readFileSync(jsFile, 'utf8');
      if (content.includes('spec/topo-protocol')) {
        writeFileSync(jsFile, content.replace(/(?:\.\.\/)+spec\/topo-protocol\.js/g, './topo-protocol.js'));
      }
    }
  }
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} kB`;
}

async function main() {
  const t0 = Date.now();
  const { configPath, mode, filter } = parseCliArgs(process.argv.slice(2));
  const rootConfigFile = findConfigFile(ROOT_DIR, configPath);

  const targets = filter
    ? PUBLISHABLE_PACKAGES.filter(
        pkg => pkg.name.includes(filter) || pkg.dir.includes(filter)
      )
    : PUBLISHABLE_PACKAGES;

  if (targets.length === 0) {
    throw new Error(`[build-packages] No packages matched filter "${filter}".`);
  }

  const cfgLabel = rootConfigFile ? relative(ROOT_DIR, rootConfigFile) : '(built-in defaults)';
  const engineLabel = isVite8 ? 'Rolldown + Oxc' : 'Rollup';
  console.log(`Using Vite v${viteVersion} (${engineLabel}) | config: ${cfgLabel} (mode: ${mode})`);
  console.log(`Building ${targets.length} publishable package(s)...\n`);
  console.log(
    `${'Package'.padEnd(32)} ${'ESM JS'.padStart(12)} ${'Gzip'.padStart(12)} ${'Entry .d.ts'.padStart(12)}`
  );
  console.log('-'.repeat(72));

  for (const pkg of targets) {
    const pkgAbs = resolve(ROOT_DIR, pkg.dir);
    const distDir = resolve(pkgAbs, 'dist');
    rmSync(distDir, { recursive: true, force: true });

    await buildJs(pkg, rootConfigFile, mode);
    emitDeclarations(pkg);

    const jsPath = resolve(distDir, 'index.js');
    const dtsPath = resolve(distDir, 'index.d.ts');
    const jsBuf = readFileSync(jsPath);
    const gzBytes = gzipSync(jsBuf).length;
    const dtsBytes = statSync(dtsPath).size;

    console.log(
      `${pkg.name.padEnd(32)} ${formatKb(jsBuf.length).padStart(12)} ${formatKb(gzBytes).padStart(12)} ${formatKb(dtsBytes).padStart(12)}`
    );
  }

  delete process.env.TOPO_BUILD_PACKAGE;
  console.log('-'.repeat(72));
  console.log(`[PASS] Built ${targets.length} package(s) in ${((Date.now() - t0) / 1000).toFixed(2)}s.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
