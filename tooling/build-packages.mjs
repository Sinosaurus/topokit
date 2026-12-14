import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');

async function loadViteBuild() {
  const candidates = [
    resolve(ROOT_DIR, 'package.json'),
    resolve(ROOT_DIR, 'apps/playground/package.json'),
  ];
  for (const pkgPath of candidates) {
    try {
      const req = createRequire(pkgPath);
      const viteEntry = req.resolve('vite');
      const mod = await import(pathToFileURL(viteEntry).href);
      if (typeof mod.build === 'function') return mod.build;
    } catch {
      // try next workspace package
    }
  }
  throw new Error('[build-packages] Unable to resolve vite from workspace.');
}

const viteBuild = await loadViteBuild();
const TSC_BIN = resolve(ROOT_DIR, 'node_modules/.bin/tsc');

/**
 * 严格按拓扑依赖顺序构建全部可发布子包。
 * @nova-cbb/topo-testing 为内部测试与压测基座（private: true），不纳入对外发包列表。
 */
export const PUBLISHABLE_PACKAGES = [
  { name: '@nova-cbb/topo-core', dir: 'packages/core', dom: false, hasSpecImport: true },
  { name: '@nova-cbb/topo-layout', dir: 'packages/layout', dom: false },
  { name: '@nova-cbb/topo-scene', dir: 'packages/scene', dom: false },
  { name: '@nova-cbb/topo-adapter-kit', dir: 'packages/adapter-kit', dom: false },
  { name: '@nova-cbb/topo-export-png', dir: 'packages/export-png', dom: false },
  { name: '@nova-cbb/topo-export-svg', dir: 'packages/export-svg', dom: false },
  { name: '@nova-cbb/topo-preset-itnet', dir: 'packages/presets/itnet', dom: false },
  { name: '@nova-cbb/topo-plugin-pathfinder', dir: 'packages/plugins/pathfinder', dom: false },
  { name: '@nova-cbb/topo-plugin-legend-filter', dir: 'packages/plugins/legend-filter', dom: false },
  { name: '@nova-cbb/topo-plugin-minimap', dir: 'packages/plugins/minimap', dom: false },
  { name: '@nova-cbb/topo-plugin-ai-layout', dir: 'packages/plugins/ai-layout', dom: false },
  { name: '@nova-cbb/topo-collab-yjs', dir: 'packages/collab-yjs', dom: false },
  { name: '@nova-cbb/topo-vue', dir: 'packages/vue', dom: true },
];

const BUILT_DTS_PATHS = Object.fromEntries(
  PUBLISHABLE_PACKAGES.map(pkg => [pkg.name, [resolve(ROOT_DIR, pkg.dir, 'dist/index.d.ts')]])
);

function isExternalImport(id) {
  if (id.startsWith('node:')) return true;
  if (id === 'vue' || id.startsWith('vue/')) return true;
  if (id === 'yjs' || id.startsWith('yjs/')) return true;
  if (id.startsWith('@nova-cbb/topo-')) return true;
  return false;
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
    throw new Error(`[build-packages] tsc declaration emit failed for ${pkg.name}:\n${stderr}`);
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

async function buildJs(pkg) {
  const pkgAbs = resolve(ROOT_DIR, pkg.dir);
  const distDir = resolve(pkgAbs, 'dist');
  const entry = resolve(pkgAbs, 'src/index.ts');

  await viteBuild({
    root: pkgAbs,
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
      rollupOptions: {
        external: isExternalImport,
        output: {
          chunkFileNames: 'chunks/[name]-[hash].js',
        },
      },
    },
  });
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} kB`;
}

async function main() {
  const t0 = Date.now();
  console.log(`Building ${PUBLISHABLE_PACKAGES.length} publishable packages...\n`);
  console.log(
    `${'Package'.padEnd(28)} ${'ESM JS'.padStart(12)} ${'Gzip'.padStart(12)} ${'Entry .d.ts'.padStart(12)}`
  );
  console.log('-'.repeat(68));

  for (const pkg of PUBLISHABLE_PACKAGES) {
    const pkgAbs = resolve(ROOT_DIR, pkg.dir);
    const distDir = resolve(pkgAbs, 'dist');
    rmSync(distDir, { recursive: true, force: true });

    await buildJs(pkg);
    emitDeclarations(pkg);

    const jsPath = resolve(distDir, 'index.js');
    const dtsPath = resolve(distDir, 'index.d.ts');
    const jsBuf = readFileSync(jsPath);
    const gzBytes = gzipSync(jsBuf).length;
    const dtsBytes = statSync(dtsPath).size;

    console.log(
      `${pkg.name.padEnd(28)} ${formatKb(jsBuf.length).padStart(12)} ${formatKb(gzBytes).padStart(12)} ${formatKb(dtsBytes).padStart(12)}`
    );
  }

  console.log('-'.repeat(68));
  console.log(`[PASS] Built ${PUBLISHABLE_PACKAGES.length} packages in ${((Date.now() - t0) / 1000).toFixed(2)}s.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
