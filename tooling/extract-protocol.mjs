// 从阶段 2 文档提取所有 ```typescript 代码块，生成 spec/topo-protocol.ts
import { readFileSync, writeFileSync } from 'node:fs';
const doc = readFileSync(new URL('../docs/02-阶段2-SDD规范层与TDD测试契约.md', import.meta.url), 'utf8');
const blocks = [...doc.matchAll(/```typescript\n([\s\S]*?)```/g)].map(m => m[1]);
writeFileSync(new URL('../spec/topo-protocol.ts', import.meta.url), blocks.join('\n'));
console.log(`extracted ${blocks.length} blocks`);
