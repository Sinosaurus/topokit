<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type TopoDocument,
  type Vec2,
  type ViewportState,
} from '@nova-cbb/topo-core';
import { DEFAULT_LOD_THRESHOLDS, TopoView } from '@nova-cbb/topo-vue';
import { itNetPack } from '@nova-cbb/topo-preset-itnet';

const { topoTheme } = useDemoTheme();

function buildConstellationDoc(): { doc: TopoDocument; alertIds: string[] } {
  const clusters = [
    { id: 'mc-g0', label: '华东 BGP 出口', cx: 0, cy: 0, count: 48, color: '#6366F1' },
    { id: 'mc-g1', label: '核心路由群', cx: 1950, cy: -160, count: 52, color: '#0284C7' },
    { id: 'mc-g2', label: '支付核心区', cx: 3850, cy: 80, count: 56, color: '#059669' },
    { id: 'mc-g3', label: 'API 聚合入口', cx: 360, cy: 1650, count: 44, color: '#0D9488' },
    { id: 'mc-g4', label: '分布式主库群', cx: 2100, cy: 1580, count: 54, color: '#7C3AED' },
    { id: 'mc-g5', label: '异地灾备区', cx: 3900, cy: 1720, count: 46, color: '#2563EB' },
  ];
  const groups: GroupRecord[] = [];
  const nodes: NodeRecord[] = [];
  const edges: EdgeRecord[] = [];
  const positions: Record<string, Vec2> = {};
  const overrides: TopoDocument['styles']['overrides'] = {};
  const hubs: string[] = [];
  const memberIds: string[][] = [];
  const alertIds: string[] = [];
  let eSeq = 1;

  clusters.forEach((c, cIdx) => {
    groups.push({
      id: c.id,
      parentId: null,
      label: c.label,
      type: 'default-group',
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
      zIndex: cIdx + 1,
    });
    overrides[c.id] = { stroke: { literal: c.color } };

    const cols = 8;
    const ids: string[] = [];
    for (let i = 0; i < c.count; i++) {
      const id = `mc-n-${cIdx}-${i}`;
      ids.push(id);
      const isHub = i === 0;
      const isCrit = !isHub && i === 3 && (cIdx === 0 || cIdx === 2 || cIdx === 4);
      const isWarn = !isHub && !isCrit && i === 7 && cIdx % 2 === 1;
      if (isCrit) alertIds.push(id);

      const row = Math.floor((i - 1) / cols);
      const col = (i - 1) % cols;
      positions[id] = isHub ? [c.cx, c.cy - 220] : [c.cx - ((cols - 1) * 195) / 2 + col * 195, c.cy - 90 + row * 105];

      nodes.push({
        id,
        type: 'device-card',
        label: isCrit
          ? `${c.label}·故障-${i}`
          : isWarn
            ? `${c.label}·告警-${i}`
            : isHub
              ? `${c.label}·核心`
              : `N-${cIdx + 1}-${i}`,
        groupId: c.id,
        attrs: {
          deviceType: isHub ? 'router' : i % 3 === 0 ? 'switch' : 'server',
          status: isCrit ? 'down' : isWarn ? 'degraded' : 'up',
          severity: isCrit ? 'critical' : isWarn ? 'warning' : 'normal',
          alarmCount: isCrit ? 2 : 0,
          isHub,
          mgmtIp: `10.${10 + cIdx}.0.${i + 1}`,
        },
      });
      if (!isHub) {
        edges.push({
          id: `mc-e-${eSeq++}`,
          type: 'physical-link',
          source: ids[0]!,
          target: id,
          directed: false,
          attrs: {},
        });
      }
    }
    hubs.push(ids[0]!);
    memberIds.push(ids);
  });

  const pairs = [
    [0, 1],
    [1, 2],
    [0, 3],
    [1, 4],
    [2, 5],
    [3, 4],
    [4, 5],
    [0, 4],
    [2, 4],
  ];
  for (const [a, b] of pairs) {
    edges.push({
      id: `mc-e-${eSeq++}`,
      type: 'physical-link',
      source: hubs[a!]!,
      target: hubs[b!]!,
      directed: true,
      attrs: {},
    });
    for (let k = 1; k <= 5; k++) {
      edges.push({
        id: `mc-e-${eSeq++}`,
        type: 'logical-link',
        source: memberIds[a!]![k * 3]!,
        target: memberIds[b!]![k * 2 + 1]!,
        directed: false,
        attrs: {},
      });
    }
  }

  return {
    alertIds,
    doc: {
      protocolVersion: TOPO_PROTOCOL_VERSION,
      id: 'doc-macro-demo',
      meta: {
        title: '宏观星图演示',
        createdAt: '2026-12-22T00:00:00Z',
        updatedAt: '2026-12-22T00:00:00Z',
        domainPacks: [{ name: itNetPack.name, version: itNetPack.version }],
        revision: 1,
      },
      graph: { attrsPolicy: 'external', nodes, edges },
      groups,
      zoneDimensions: [],
      activeView: VIEW_KEY_NONE,
      views: {
        [VIEW_KEY_NONE]: {
          viewKey: VIEW_KEY_NONE,
          positions,
          pinned: {},
          edgeRoutes: {},
          layoutSpec: {
            root: { algorithm: 'grid' },
            incremental: {
              neighborhoodHops: 1,
              maxDisplacement: 120,
              stability: 0.85,
              fullRelayoutRatio: 0.3,
              compactOnRemove: false,
            },
          },
          layoutSeed: 42,
          settings: {
            crossZoneGroup: 'fragment',
            zoneDropPolicy: 'clamp',
            autoPinOnDrag: false,
            snapToGrid: false,
            gridSize: 10,
            maxParallelEdges: 4,
          },
        },
      },
      styles: {
        classes: [],
        encodings: itNetPack.encodings ? [...itNetPack.encodings] : [],
        classAssignments: {},
        overrides,
      },
      theme: { themeId: 'light', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
    },
  };
}

const built = buildConstellationDoc();
const doc = shallowRef<TopoDocument>(built.doc);
const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const enabled = ref(true);
const lodLevel = ref(0);
const zoom = ref(0.2);
let alertCursor = 0;

function onViewportChange(vp: ViewportState) {
  zoom.value = vp.zoom;
  lodLevel.value = vp.lodLevel;
}

function jumpTier(tier: 'L0' | 'L1' | 'L2' | 'L3') {
  const z = tier === 'L0' ? 0.18 : tier === 'L1' ? 0.42 : tier === 'L2' ? 0.72 : 1.08;
  topoRef.value?.zoomToCenter(z, { animate: true, durationMs: 280 });
}

function focusNextAlert() {
  const id = built.alertIds[alertCursor % built.alertIds.length];
  alertCursor += 1;
  if (!id) return;
  topoRef.value?.exitDrillDown();
  topoRef.value?.focusNode(id, 1.08, { animate: true, durationMs: 360 });
}
</script>

<template>
  <div class="mc-demo">
    <div class="bar">
      <button class="demo-btn" :class="{ active: enabled }" @click="enabled = !enabled">
        {{ enabled ? '宏观星图：开' : '宏观星图：关' }}
      </button>
      <span class="sep">|</span>
      <button v-for="tier in ['L0', 'L1', 'L2', 'L3'] as const" :key="tier" class="demo-btn" @click="jumpTier(tier)">
        {{ tier }}
      </button>
      <button class="demo-btn" @click="focusNextAlert">定位故障</button>
      <button
        class="demo-btn"
        @click="
          topoRef?.exitDrillDown();
          topoRef?.fitView({ animate: true });
        "
      >
        全景
      </button>
      <span class="meta">LOD: <strong>L{{ lodLevel }}</strong> · 缩放: {{ Math.round(zoom * 100) }}%</span>
    </div>
    <div class="stage">
      <TopoView
        ref="topoRef"
        :theme="topoTheme"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :min-zoom="0.05"
        :lod-config="DEFAULT_LOD_THRESHOLDS"
        :macro-constellation="enabled"
        @viewport-change="onViewportChange"
      />
    </div>
  </div>
</template>

<style scoped>
.mc-demo {
  display: flex;
  flex-direction: column;
  height: 480px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.demo-btn {
  padding: 4px 9px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.demo-btn.active {
  border-color: #0284c7;
  background: #0284c7;
  color: #fff;
}
.sep {
  color: var(--tk-demo-muted);
  opacity: 0.4;
}
.meta {
  margin-left: auto;
  font-size: 12px;
  color: var(--tk-demo-muted);
}
.meta strong {
  color: #0284c7;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
