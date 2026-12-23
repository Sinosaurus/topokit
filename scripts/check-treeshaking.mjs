/**
 * Tree-shaking 回归门禁脚本：
 * 真实模拟业务方从已构建产物 dist/index.js 仅按需引入单个轻量符号，
 * 使用 Vite 8 (Rolldown + Oxc) 打包并校验输出体积上限，杜绝模块顶层副作用回退。
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';
import { ROOT_DIR } from './workspace-packages.mjs';

const EXTERNAL_DEPS = [
  'vue',
  'yjs',
  '@nova-cbb/topo-core',
  '@nova-cbb/topo-scene',
  '@nova-cbb/topo-canvas',
  '@nova-cbb/topo-layout',
  '@nova-cbb/topo-adapter-kit',
  '@nova-cbb/topo-export-png',
];

const CASES = [
  {
    name: 'core: VIEW_KEY_NONE',
    pkgDist: 'packages/core/dist/index.js',
    code: `import { VIEW_KEY_NONE } from '../packages/core/dist/index.js'; console.log(VIEW_KEY_NONE);`,
    maxBytes: 256,
  },
  {
    name: 'core: EventBus',
    pkgDist: 'packages/core/dist/index.js',
    code: `import { EventBus } from '../packages/core/dist/index.js'; console.log(new EventBus());`,
    maxBytes: 1536,
  },
  {
    name: 'scene: resolveSemanticLodLevel',
    pkgDist: 'packages/scene/dist/index.js',
    code: `import { resolveSemanticLodLevel } from '../packages/scene/dist/index.js'; console.log(resolveSemanticLodLevel(0.5));`,
    maxBytes: 1536,
  },
  {
    name: 'scene: view-projection',
    pkgDist: 'packages/scene/dist/index.js',
    code: `import { projectWorldToScreen, resolveViewProjection } from '../packages/scene/dist/index.js'; console.log(projectWorldToScreen(resolveViewProjection({tx:0,ty:0,zoom:1},800,600,{pitchDeg:30,yawDeg:0}),10,10,0));`,
    maxBytes: 3072,
  },
  {
    name: 'vue: clampZoom',
    pkgDist: 'packages/vue/dist/index.js',
    code: `import { clampZoom } from '../packages/vue/dist/index.js'; console.log(clampZoom(2, { min: 0.1, max: 3 }));`,
    maxBytes: 1024,
  },
  {
    name: 'vue: normalizeMacroConstellationConfig',
    pkgDist: 'packages/vue/dist/index.js',
    code: `import { normalizeMacroConstellationConfig } from '../packages/vue/dist/index.js'; console.log(normalizeMacroConstellationConfig(true));`,
    maxBytes: 2560,
  },
  {
    name: 'vue: projectWorldToScreen (re-export)',
    pkgDist: 'packages/vue/dist/index.js',
    code: `import { projectWorldToScreen } from '../packages/vue/dist/index.js'; console.log(projectWorldToScreen);`,
    maxBytes: 512,
  },
  {
    name: 'tactical-plot: distToSegment',
    pkgDist: 'packages/plugins/tactical-plot/dist/index.js',
    code: `import { distToSegment } from '../packages/plugins/tactical-plot/dist/index.js'; console.log(distToSegment({x:0,y:0},{x:0,y:0},{x:10,y:0}));`,
    maxBytes: 1024,
  },
  {
    name: 'adapter-x6: isX6EdgeMetadata',
    pkgDist: 'packages/adapter-x6/dist/index.js',
    code: `import { isX6EdgeMetadata } from '../packages/adapter-x6/dist/index.js'; console.log(isX6EdgeMetadata({}));`,
    maxBytes: 1024,
  },
];

async function main() {
  const tmpDir = resolve(ROOT_DIR, '.tmp-treeshake-check');
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  const errors = [];
  console.log('Checking ESM tree-shaking budgets...\n');
  console.log(`${'Case'.padEnd(42)} ${'Bundled'.padStart(10)} ${'Budget'.padStart(10)}  Status`);
  console.log('-'.repeat(76));

  try {
    for (const c of CASES) {
      const distAbs = resolve(ROOT_DIR, c.pkgDist);
      if (!existsSync(distAbs)) {
        errors.push(`${c.name}: missing ${c.pkgDist} (run pnpm run build:packages first)`);
        continue;
      }
      const entry = resolve(tmpDir, `${c.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.js`);
      writeFileSync(entry, c.code);
      const res = await build({
        root: ROOT_DIR,
        logLevel: 'silent',
        configFile: false,
        build: {
          write: false,
          minify: true,
          target: 'es2020',
          lib: { entry, formats: ['es'], fileName: () => 'out.js' },
          rolldownOptions: {
            external: EXTERNAL_DEPS,
            treeshake: {
              moduleSideEffects: false,
              propertyReadSideEffects: false,
            },
          },
        },
      });
      const out = Array.isArray(res) ? res[0].output : res.output;
      const js = out.find((item) => item.type === 'chunk');
      const bytes = js ? Buffer.byteLength(js.code, 'utf8') : 0;
      const ok = bytes <= c.maxBytes;
      console.log(
        `${c.name.padEnd(42)} ${(bytes + ' B').padStart(10)} ${(c.maxBytes + ' B').padStart(10)}  ${ok ? 'PASS' : 'FAIL'}`
      );
      if (!ok) {
        errors.push(`${c.name}: bundled ${bytes} B exceeds budget ${c.maxBytes} B (possible side-effect leak)`);
      }
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('-'.repeat(76));
  if (errors.length > 0) {
    console.error('[FAIL] Tree-shaking budget check failed:');
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`[PASS] Tree-shaking check passed (${CASES.length}/${CASES.length} cases within budget).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
