import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

const schemaPath = new URL('../spec/topo-document.schema.json', import.meta.url);
const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
const validate = ajv.compile(schema);

const aiSchemaPath = new URL('../spec/ai-layout-plan.schema.json', import.meta.url);
const aiSchema = JSON.parse(readFileSync(aiSchemaPath, 'utf8'));
const validateAiPlan = ajv.compile(aiSchema);
const sampleAiPlan = {
  dslVersion: '1.0',
  intent: {
    utterance: '按安全域分区并将核心层排在顶部',
    summary: 'Switch to securityDomain zones and layer core nodes top-down',
  },
  scope: { kind: 'all' },
  actions: [
    { op: 'switchDimension', dimensionId: 'securityDomain' },
    { op: 'setLayout', target: { kind: 'root' }, layout: { algorithm: 'elk-layered' } },
    { op: 'pin', selector: { kind: 'ids', ids: ['fw-01', 'core-sw-01'] } },
    { op: 'optimize', goals: ['min-crossings', 'hierarchy-top-down'], budgetMs: 800 },
  ],
  anchors: {
    grid: { cols: 4, rows: 3 },
    placements: [{ selector: { kind: 'ids', ids: ['fw-01'] }, cell: [1, 0], span: [2, 1] }],
  },
};

let failed = 0;
if (!validateAiPlan(sampleAiPlan)) {
  console.error('[FAIL] Schema validation failed for AiLayoutPlan:', validateAiPlan.errors);
  failed++;
} else {
  console.log('[PASS] Schema valid: spec/ai-layout-plan.schema.json');
}

const examplesDir = new URL('../spec/examples', import.meta.url);
const files = readdirSync(examplesDir).filter((f) => f.endsWith('.json'));

for (const file of files) {
  const data = JSON.parse(readFileSync(join(examplesDir.pathname, file), 'utf8'));
  if (!validate(data)) {
    console.error(`[FAIL] Schema validation failed for ${file}:`, validate.errors);
    failed++;
  } else {
    console.log(`[PASS] Schema valid: spec/examples/${file}`);
  }
}

const goldenDir = new URL('../packages/testing/fixtures/v1.0', import.meta.url);
const goldenFiles = readdirSync(goldenDir).filter((f) => f.endsWith('.json'));
for (const file of goldenFiles) {
  const data = JSON.parse(readFileSync(join(goldenDir.pathname, file), 'utf8'));
  if (!validate(data)) {
    console.error(`[FAIL] Schema validation failed for golden fixture ${file}:`, validate.errors);
    failed++;
  } else {
    console.log(`[PASS] Schema valid: packages/testing/fixtures/v1.0/${file}`);
  }
}

if (failed > 0) process.exit(1);

// 额外校验最新协议扩展字段（节点/分组 visible 与扩展 LensBadgeAttachment 锚点）
const baseFixture = JSON.parse(readFileSync(join(goldenDir.pathname, goldenFiles[0]), 'utf8'));
const extendedDoc = structuredClone(baseFixture);
if (extendedDoc.graph?.nodes?.[0]) {
  extendedDoc.graph.nodes[0].visible = false;
  extendedDoc.graph.nodes[0].zIndex = 3;
}
if (extendedDoc.groups?.[0]) {
  extendedDoc.groups[0].visible = false;
  extendedDoc.groups[0].zIndex = 2;
}
const av = extendedDoc.activeView;
if (extendedDoc.views?.[av]?.settings) {
  extendedDoc.views[av].settings.savedLenses = [
    {
      id: 'lens-badge-ext',
      priority: 10,
      nodeRules: [
        {
          when: { op: 'kind', value: 'node' },
          badges: [
            {
              id: 'b1',
              anchor: 'outside-top-right',
              placement: 'outside',
              shape: 'pill',
              text: 'WARN',
              fill: { literal: '#F59E0B' },
            },
          ],
        },
      ],
    },
  ];
}
if (!validate(extendedDoc)) {
  console.error(
    '[FAIL] Schema validation failed for extended protocol fields (visible / savedLenses):',
    validate.errors
  );
  process.exit(1);
}
console.log('[PASS] Schema valid: extended protocol fields (visible / zIndex / LensBadgeAttachment)');
