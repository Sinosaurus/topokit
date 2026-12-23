import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');

const WARN_THRESHOLD = 800;
const HARD_LIMIT = 1000;

/**
 * 存量历史大文件基线（只减不增：重构拆分后逐步下调或移除）。
 * 任何不在基线内的新文件超过 HARD_LIMIT（1000 行）将直接阻断 CI。
 */
const LEGACY_CEILINGS = {};

function scanDir(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'dist' || entry.name === 'node_modules' || entry.name === '__tests__') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) scanDir(full, out);
    else if ((entry.name.endsWith('.ts') || entry.name.endsWith('.vue')) && !entry.name.endsWith('.spec.ts')) {
      const lines = readFileSync(full, 'utf8').split('\n').length;
      out.push({ file: relative(ROOT_DIR, full), lines });
    }
  }
  return out;
}

const files = [...scanDir(resolve(ROOT_DIR, 'packages')), ...scanDir(resolve(ROOT_DIR, 'apps'))];
files.sort((a, b) => b.lines - a.lines);

const violations = [];
const warnings = [];

for (const { file, lines } of files) {
  const ceiling = LEGACY_CEILINGS[file];
  if (ceiling !== undefined) {
    if (lines > ceiling) {
      violations.push(
        `${file}: ${lines} lines exceeds legacy ceiling (${ceiling}). Please extract modules instead of growing it.`
      );
    } else if (lines > HARD_LIMIT) {
      warnings.push(`${file}: ${lines} lines (legacy ceiling ${ceiling}, target <= ${HARD_LIMIT})`);
    }
  } else if (lines > HARD_LIMIT) {
    violations.push(`${file}: ${lines} lines exceeds maintainability limit (${HARD_LIMIT} lines).`);
  } else if (lines > WARN_THRESHOLD) {
    warnings.push(`${file}: ${lines} lines (approaching ${HARD_LIMIT}-line limit)`);
  }
}

if (warnings.length > 0) {
  console.log('[WARN] Large source files watchlist:');
  for (const w of warnings) console.log(`  - ${w}`);
}

if (violations.length > 0) {
  console.error('[FAIL] File-size maintainability gate failed:');
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`[PASS] File-size maintainability gate passed (checked ${files.length} source files).`);
