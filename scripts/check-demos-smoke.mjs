import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT_DIR } from './workspace-packages.mjs';

const DEMOS_DIR = resolve(ROOT_DIR, 'apps/docs/demos');

const DEMO_CONTRACTS = [
  {
    file: 'EdgeConnectDemo.vue',
    mustContain: [':connectable="true"', ':interaction-mode=', '@edge-create=', 'EdgeCreatePayload'],
  },
  {
    file: 'PortsReconnectDemo.vue',
    mustContain: ['ports:', 'edge.reconnect'],
  },
  {
    file: 'DeleteConfirmDemo.vue',
    mustContain: ['confirm-delete'],
  },
];

const violations = [];
for (const contract of DEMO_CONTRACTS) {
  const fullPath = resolve(DEMOS_DIR, contract.file);
  if (!existsSync(fullPath)) {
    violations.push(`Missing demo file: apps/docs/demos/${contract.file}`);
    continue;
  }
  const src = readFileSync(fullPath, 'utf8');
  for (const token of contract.mustContain) {
    if (!src.includes(token)) {
      violations.push(`${contract.file} is missing required contract token: ${token}`);
    }
  }
}

if (violations.length > 0) {
  console.error('[FAIL] Docs demo contract check failed:');
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`[PASS] Docs demo contract check passed (${DEMO_CONTRACTS.length} core demos).`);
