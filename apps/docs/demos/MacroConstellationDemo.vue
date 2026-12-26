<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  VIEW_KEY_NONE,
  type EdgeRecord,
  type ElementId,
  type GroupRecord,
  type NodeRecord,
  type TopoDocument,
  type Vec2,
  type ViewportState,
} from '@kaiyangjs/core';
import { DEFAULT_LOD_THRESHOLDS, TopoView, type DrillDownExternalMode, type DrillDownOptions } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale } = useDemoTheme();

function buildConstellationDoc(): { doc: TopoDocument; alertIds: string[] } {
  // 分组节点数量跨度极大（8 节点极小高外联簇 ~ 220 节点超大高内联簇），并内置热点高连线节点
  const clusters = [
    { id: 'mc-g0', label: 'AWS API Gateway', cx: 0, cy: 0, count: 8, color: '#0D9488', hotspots: 0 },
    { id: 'mc-g1', label: 'AWS us-east-1 VPC', cx: 2650, cy: -160, count: 96, color: '#0284C7', hotspots: 2 },
    { id: 'mc-g2', label: 'AWS EKS 支付集群', cx: 5600, cy: 60, count: 220, color: '#059669', hotspots: 3 },
    { id: 'mc-g3', label: 'AWS us-west-2 Transit GW', cx: 360, cy: 2300, count: 22, color: '#6366F1', hotspots: 0 },
    { id: 'mc-g4', label: 'AWS Aurora 主库群', cx: 2800, cy: 2350, count: 140, color: '#7C3AED', hotspots: 2 },
    { id: 'mc-g5', label: 'AWS ap-southeast-1 灾备', cx: 5650, cy: 2400, count: 38, color: '#2563EB', hotspots: 0 },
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

    const memberCount = Math.max(1, c.count - 1);
    const cellW = 195;
    const cellH = 105;
    const idealCols = Math.sqrt(memberCount * (cellH / cellW));
    const loCols = Math.max(1, Math.min(memberCount, Math.floor(idealCols)));
    const hiCols = Math.max(1, Math.min(memberCount, Math.ceil(idealCols)));
    const loRatio = Math.max(
      (loCols * cellW) / (Math.ceil(memberCount / loCols) * cellH),
      (Math.ceil(memberCount / loCols) * cellH) / (loCols * cellW)
    );
    const hiRatio = Math.max(
      (hiCols * cellW) / (Math.ceil(memberCount / hiCols) * cellH),
      (Math.ceil(memberCount / hiCols) * cellH) / (hiCols * cellW)
    );
    const cols = hiRatio <= loRatio + 1e-6 ? hiCols : loCols;
    const ids: string[] = [];
    for (let i = 0; i < c.count; i++) {
      const id = `mc-n-${cIdx}-${i}`;
      ids.push(id);
      const isHub = i === 0;
      const isHotspot = !isHub && c.hotspots > 0 && i <= c.hotspots;
      const isCrit = !isHub && !isHotspot && i === Math.min(3, c.count - 1) && (cIdx === 0 || cIdx === 2 || cIdx === 4);
      const isWarn = !isHub && !isCrit && !isHotspot && i === Math.min(6, c.count - 1) && cIdx % 2 === 1;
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
              : isHotspot
                ? `${c.label}·热点汇聚-${i}`
                : `N-${cIdx + 1}-${i}`,
        groupId: c.id,
        attrs: {
          deviceType: isHub || isHotspot ? 'router' : i % 3 === 0 ? 'switch' : 'server',
          status: isCrit ? 'down' : isWarn ? 'degraded' : 'up',
          severity: isCrit ? 'critical' : isWarn ? 'warning' : 'normal',
          alarmCount: isCrit ? 2 : 0,
          isHub: isHub || isHotspot,
          mgmtIp: `10.${10 + cIdx}.0.${i + 1}`,
        },
      });
      if (!isHub) {
        const mIdx = i - 1;
        const parentIdx = mIdx < cols ? 0 : 1 + (mIdx % cols);
        edges.push({
          id: `mc-e-${eSeq++}`,
          type: 'physical-link',
          source: ids[parentIdx]!,
          target: id,
          directed: false,
          attrs: {},
        });
      }
    }

    // 大簇内热点节点高扇出连线（每热点 35~48 条）
    if (c.hotspots > 0 && ids.length > 20) {
      const fanout = Math.min(48, Math.floor(ids.length * 0.25));
      for (let h = 1; h <= c.hotspots; h++) {
        const hotId = ids[h]!;
        const step = Math.max(2, Math.floor((ids.length - c.hotspots - 2) / fanout));
        for (let k = 0; k < fanout; k++) {
          const targetIdx = c.hotspots + 1 + ((k * step + h * 3) % (ids.length - c.hotspots - 1));
          const targetId = ids[targetIdx];
          if (!targetId || targetId === hotId) continue;
          edges.push({
            id: `mc-e-${eSeq++}`,
            type: k % 3 === 0 ? 'physical-link' : 'logical-link',
            source: hotId,
            target: targetId,
            directed: false,
            attrs: {},
          });
        }
      }
    }

    hubs.push(ids[0]!);
    memberIds.push(ids);
  });

  // 常规跨簇链路 + 极小簇 mc-g0（8 节点）对外扇出 40 条跨簇连线
  const pairs: Array<[number, number, number]> = [
    [0, 1, 8],
    [0, 2, 8],
    [0, 3, 8],
    [0, 4, 8],
    [0, 5, 8],
    [1, 2, 6],
    [1, 4, 6],
    [2, 5, 5],
    [3, 4, 5],
    [4, 5, 5],
    [2, 4, 6],
  ];
  for (const [a, b, count] of pairs) {
    edges.push({
      id: `mc-e-${eSeq++}`,
      type: 'physical-link',
      source: hubs[a]!,
      target: hubs[b]!,
      directed: true,
      attrs: {},
    });
    const listA = memberIds[a]!;
    const listB = memberIds[b]!;
    for (let k = 1; k <= count; k++) {
      edges.push({
        id: `mc-e-${eSeq++}`,
        type: 'logical-link',
        source: listA[k % listA.length]!,
        target: listB[(k * 3) % listB.length]!,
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
        title: '宏观星图演示（大小簇下钻对比）',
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
const drillDownGroupId = ref<ElementId | null>(null);
const drillDownOptions = ref<DrillDownOptions>({
  externalMode: 'aggregate',
  maxStubsPerSide: 4,
  denseEdgeThreshold: 80,
  denseEdgeMinAlpha: 0.22,
  intraEdgeBundleStrength: 0,
  fitExcludeExternalStubs: true,
});
let alertCursor = 0;

function onViewportChange(vp: ViewportState) {
  zoom.value = vp.zoom;
  lodLevel.value = vp.lodLevel;
}

function jumpTier(tier: 'L0' | 'L1' | 'L2' | 'L3') {
  const z = tier === 'L0' ? 0.14 : tier === 'L1' ? 0.42 : tier === 'L2' ? 0.72 : 1.08;
  topoRef.value?.zoomToCenter(z, { animate: true, durationMs: 280 });
}

function focusNextAlert() {
  const id = built.alertIds[alertCursor % built.alertIds.length];
  alertCursor += 1;
  if (!id) return;
  topoRef.value?.exitDrillDown();
  topoRef.value?.focusNode(id, 1.08, { animate: true, durationMs: 360 });
}

function setExternalMode(mode: DrillDownExternalMode) {
  drillDownOptions.value = { ...drillDownOptions.value, externalMode: mode };
}

function setBundleStrength(strength: number) {
  drillDownOptions.value = { ...drillDownOptions.value, intraEdgeBundleStrength: strength };
}

function toggleDenseFade() {
  const cur = drillDownOptions.value.denseEdgeThreshold ?? 80;
  drillDownOptions.value = { ...drillDownOptions.value, denseEdgeThreshold: cur > 0 ? 0 : 80 };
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
      <span class="sep">|</span>
      <button
        class="demo-btn"
        :class="{ active: drillDownGroupId === 'mc-g0' }"
        @click="topoRef?.drillDownGroup('mc-g0')"
      >
        下钻小簇(8点·高外联)
      </button>
      <button
        class="demo-btn"
        :class="{ active: drillDownGroupId === 'mc-g2' }"
        @click="topoRef?.drillDownGroup('mc-g2')"
      >
        下钻大簇(220点·热点)
      </button>
      <span class="meta">LOD: <strong>L{{ lodLevel }}</strong> · 缩放: {{ Math.round(zoom * 100) }}%</span>
    </div>
    <div v-if="drillDownGroupId" class="bar sub-bar">
      <span class="sub-label">外部跨界边：</span>
      <button
        v-for="m in ['aggregate', 'hidden', 'direct'] as DrillDownExternalMode[]"
        :key="m"
        class="demo-btn"
        :class="{ active: (drillDownOptions.externalMode ?? 'aggregate') === m }"
        @click="setExternalMode(m)"
      >
        {{ m === 'aggregate' ? '聚合主干(默认)' : m === 'hidden' ? '完全隐藏' : '原始直连(对比)' }}
      </button>
      <span class="sep">|</span>
      <span class="sub-label">组内边捆绑：</span>
      <button
        v-for="s in [0, 0.45, 0.7]"
        :key="s"
        class="demo-btn"
        :class="{ active: Math.abs((drillDownOptions.intraEdgeBundleStrength ?? 0) - s) < 0.01 }"
        @click="setBundleStrength(s)"
      >
        {{ s === 0 ? '关' : s === 0.45 ? '中(0.45)' : '强(0.7)' }}
      </button>
      <span class="sep">|</span>
      <button
        class="demo-btn"
        :class="{ active: (drillDownOptions.denseEdgeThreshold ?? 80) > 0 }"
        @click="toggleDenseFade"
      >
        高密淡化：{{ (drillDownOptions.denseEdgeThreshold ?? 80) > 0 ? '开' : '关' }}
      </button>
    </div>
    <div class="stage">
      <TopoView
        ref="topoRef"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :min-zoom="0.04"
        :lod-config="DEFAULT_LOD_THRESHOLDS"
        :macro-constellation="enabled"
        v-model:drill-down-group-id="drillDownGroupId"
        :drill-down-options="drillDownOptions"
        @viewport-change="onViewportChange"
      />
    </div>
  </div>
</template>

<style scoped>
.mc-demo {
  display: flex;
  flex-direction: column;
  height: 520px;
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
.sub-bar {
  border-top: 1px solid var(--tk-demo-border);
  padding: 6px 12px;
}
.sub-label {
  font-size: 12px;
  color: var(--tk-demo-muted);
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
