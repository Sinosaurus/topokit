// FF-01 & FF-02: 检查依赖方向、零框架/DOM依赖、@nova-cbb/topo-layout 仅 type-only 引用 @nova-cbb/topo-core
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const FORBIDDEN_PACKAGES = ['vue', 'react', 'react-dom', 'pixi.js'];
const FORBIDDEN_DOM_GLOBALS = /\b(window|document|HTMLElement|HTMLCanvasElement|CanvasRenderingContext2D)\b/;

function walkTs(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules' || entry === 'dist') continue;
      out.push(...walkTs(full));
    } else if (entry.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

const violations = [];

for (const pkg of ['core', 'scene', 'layout', 'canvas']) {
  const srcDir = join(ROOT, 'packages', pkg, 'src');
  for (const file of walkTs(srcDir)) {
    const code = readFileSync(file, 'utf8');
    const rel = relative(ROOT, file);

    // FF-01: 禁止框架与渲染库依赖
    const importMatches = [...code.matchAll(/import\s+(type\s+)?[\s\S]*?\s+from\s+['"]([^'"]+)['"]/g)];
    for (const m of importMatches) {
      const isTypeOnly = Boolean(m[1]);
      const target = m[2];
      if (FORBIDDEN_PACKAGES.some((fp) => target === fp || target.startsWith(`${fp}/`))) {
        violations.push(`[FF-01] ${rel}: forbidden import "${target}"`);
      }
      // FF-02: @nova-cbb/topo-layout 对 @nova-cbb/topo-core 只允许 import type
      if (pkg === 'layout' && target === '@nova-cbb/topo-core' && !isTypeOnly) {
        violations.push(
          `[FF-02] ${rel}: @nova-cbb/topo-layout must use "import type" when importing @nova-cbb/topo-core`
        );
      }
    }

    // FF-01: core 与 layout 禁止使用 DOM 全局对象
    if (pkg === 'core' || pkg === 'layout') {
      const stripped = code.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const domHit = stripped.match(FORBIDDEN_DOM_GLOBALS);
      if (domHit) {
        violations.push(`[FF-01] ${rel}: forbidden DOM global "${domHit[0]}" in ${pkg}`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Dependency fitness check FAILED:\n' + violations.join('\n'));
  process.exit(1);
}
console.log('[PASS] FF-01 & FF-02 dependency & zero-DOM check passed.');
