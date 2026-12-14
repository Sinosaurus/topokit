// FF-03: 内核业务无关性扫描（Core / Scene / Layout 源码禁止硬编码具体业务领域词汇）
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;

// 禁用业务领域词汇（注意：不禁用 JS 关键字 switch，而是检测设备类复合词与业务缩写）
const BANNED_DOMAIN_TERMS = [
  /\bvlan\b/i,
  /\bsubnet\b/i,
  /\brouter\b/i,
  /\bfirewall\b/i,
  /\bcmdb\b/i,
  /\bmgmtIp\b/i,
  /\bdeviceType\b/i,
  /\bsecZone\b/i,
  /\bnetworkDevice\b/i,
  /\bswitchDevice\b/i,
  /\bipAddress\b/i,
];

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
for (const pkg of ['core', 'scene', 'layout']) {
  const srcDir = join(ROOT, 'packages', pkg, 'src');
  for (const file of walkTs(srcDir)) {
    const code = readFileSync(file, 'utf8');
    // 剔除注释，仅检查代码标识符与字符串字面量
    const stripped = code.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const rel = relative(ROOT, file);
    for (const pattern of BANNED_DOMAIN_TERMS) {
      const m = stripped.match(pattern);
      if (m) {
        violations.push(`[FF-03] ${rel}: domain-specific term "${m[0]}" leaked into @nova-cbb/topo-${pkg}`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Domain-agnostic fitness check FAILED:\n' + violations.join('\n'));
  process.exit(1);
}
console.log('[PASS] FF-03 domain-agnostic check passed.');
