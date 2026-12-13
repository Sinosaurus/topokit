# 06. N 跳邻域、K 最短路与动态图例过滤

**适用场景**：当某台核心设备触发故障告警时，运维人员需要立刻查看它的 **1~2 跳影响面**、计算从边界路由到目标数据库的 **K 条备用可达路径**，并通过右侧动态图例一键过滤“只看告警设备”或“隐藏逻辑链路”。

## 核心知识点

- `computeNHopNeighborhood(doc, seeds, { maxHops })`：提取 N 跳邻域节点与连线。
- `findKShortestPaths(doc, sourceId, targetId, { k })`：Yen's K 最短无环路径搜索。
- `buildDynamicLegend(doc, { labels })` + `evaluateTopologyFilter(doc, criteria)`：自动从数据编码提取图例项与实时计数，并输出置灰/高亮集合。

## 完整代码

```vue
<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@topo/core';
import {
  computeNHopNeighborhood,
  findKShortestPaths,
  type ShortestPathEntry,
} from '@topo/plugin-pathfinder';
import {
  buildDynamicLegend,
  evaluateTopologyFilter,
  type DynamicLegendItem,
} from '@topo/plugin-legend-filter';
import { TopoView } from '@topo/vue';
import {
  createItNetDemoDocument,
  getItNetLegendLabels,
  itNetPack,
} from '@topo/preset-itnet';

const doc = createItNetDemoDocument();
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const disabledLegendKeys = ref<Set<string>>(new Set());
const keyword = ref('');
const pathHighlights = shallowRef<ReadonlySet<ElementId> | undefined>(undefined);
const pathResultText = ref('');

// 1. 动态图例（自动读取文档 encodings 与 edge types，并带中文标签与实时数量）
const legendItems = computed<DynamicLegendItem[]>(() => {
  const cur = engineRef.value?.getDocument() ?? doc;
  return buildDynamicLegend(cur, { labels: getItNetLegendLabels('zh-CN') });
});

// 2. 联合图例与关键字求值，输出需要置灰的 dimmedIds
const dimmedIds = computed<ReadonlySet<ElementId> | undefined>(() => {
  const cur = engineRef.value?.getDocument() ?? doc;
  if (disabledLegendKeys.value.size === 0 && !keyword.value.trim()) {
    return undefined;
  }
  const res = evaluateTopologyFilter(cur, {
    disabledLegendKeys: disabledLegendKeys.value,
    keyword: keyword.value,
    keepNeighbors: 0,
    unmatchedBehavior: 'dim',
  });
  return new Set([...res.dimmedNodes, ...res.dimmedEdges]);
});

function toggleLegendKey(key: string) {
  const next = new Set(disabledLegendKeys.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  disabledLegendKeys.value = next;
}

// 3. 计算选中节点的 2 跳影响面
function highlightTwoHop() {
  const engine = engineRef.value;
  const seed = selectedIds.value[0];
  if (!engine || !seed) return;
  const nhop = computeNHopNeighborhood(engine.getDocument(), [seed], {
    maxHops: 2,
    direction: 'both',
  });
  pathHighlights.value = new Set([...nhop.nodeIds, ...nhop.edgeIds]);
  pathResultText.value = `2 跳邻域：${nhop.nodeIds.size} 节点 / ${nhop.edgeIds.size} 链路`;
}

// 4. 计算从出口路由到主数据库的 Top-2 最短路径
function highlightShortestPaths() {
  const engine = engineRef.value;
  if (!engine) return;
  const paths: ShortestPathEntry[] = findKShortestPaths(
    engine.getDocument(),
    'rt-wan-01',
    'srv-db-01',
    { k: 2 }
  );
  if (paths.length === 0) {
    pathResultText.value = '未找到可达路径';
    return;
  }
  const best = paths[0]!;
  pathHighlights.value = new Set([...best.nodeIds, ...best.edgeIds]);
  pathResultText.value = `共找到 ${paths.length} 条路径，最优路径经过 ${best.nodeIds.join(' → ')}`;
}

function clearAnalysis() {
  pathHighlights.value = undefined;
  pathResultText.value = '';
}
</script>

<template>
  <div class="analysis-demo">
    <div class="bar">
      <input v-model="keyword" placeholder="搜索节点名或 IP..." />
      <button :disabled="selectedIds.length === 0" @click="highlightTwoHop">
        选中节点 2 跳邻域
      </button>
      <button @click="highlightShortestPaths">路由 → 主库最短路</button>
      <button v-if="pathHighlights" @click="clearAnalysis">清除高亮</button>
      <span class="info">{{ pathResultText }}</span>
    </div>

    <div class="body">
      <div class="stage">
        <TopoView
          :document="doc"
          :engine-options="{ domainPacks: [itNetPack] }"
          :highlighted-ids="pathHighlights"
          :dimmed-ids="dimmedIds"
          v-model:selection="selectedIds"
          @ready="e => (engineRef = e)"
        />
      </div>

      <aside class="legend-panel">
        <h4>动态图例过滤</h4>
        <button
          v-for="item in legendItems"
          :key="item.key"
          class="legend-item"
          :class="{ off: disabledLegendKeys.has(item.key) }"
          @click="toggleLegendKey(item.key)"
        >
          <span>{{ item.label }}</span>
          <span class="count">{{ item.count }}</span>
        </button>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.analysis-demo { display: flex; flex-direction: column; height: 580px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px; }
.info { font-size: 12px; color: #38bdf8; }
.body { display: flex; flex: 1; min-height: 0; }
.stage { flex: 1; min-width: 0; }
.legend-panel { width: 210px; padding: 12px; border-left: 1px solid #1e293b; display: flex; flex-direction: column; gap: 6px; }
.legend-item { display: flex; justify-content: space-between; padding: 6px 8px; border-radius: 6px; font-size: 12px; }
.legend-item.off { opacity: 0.45; text-decoration: line-through; }
.count { font-weight: 600; }
</style>
```
