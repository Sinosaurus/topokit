// 从阶段 2 文档提取所有 ```typescript 代码块，生成或校验 spec/topo-protocol.ts
import { readFileSync, writeFileSync } from 'node:fs';

const docUrl = new URL('../docs/02-阶段2-SDD规范层与TDD测试契约.md', import.meta.url);
const targetUrl = new URL('../spec/topo-protocol.ts', import.meta.url);

const doc = readFileSync(docUrl, 'utf8');
const blocks = [...doc.matchAll(/```typescript\n([\s\S]*?)```/g)].map((m) => m[1]);
const generated = blocks.join('\n');

if (process.argv.includes('--check')) {
  const current = readFileSync(targetUrl, 'utf8');
  if (current !== generated) {
    console.error(
      '[FAIL] SDD protocol drift detected: spec/topo-protocol.ts differs from docs/02-阶段2-SDD规范层与TDD测试契约.md.\n' +
        '       Update docs/02-阶段2-SDD规范层与TDD测试契约.md first, then run "pnpm run protocol:extract".'
    );
    process.exit(1);
  }
  console.log(`[PASS] SDD protocol in sync (${blocks.length} blocks).`);
} else {
  writeFileSync(targetUrl, generated);
  console.log(`extracted ${blocks.length} blocks`);
}
