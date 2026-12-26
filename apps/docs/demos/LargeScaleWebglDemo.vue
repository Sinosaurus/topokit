<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  type EdgeRecord,
  type NodeRecord,
  type TopoDocument,
  type TopoEngineInstance,
  type Vec2,
  type ViewportState,
} from '@kaiyangjs/core';
import { TopoView, type ActiveRenderBackend, type RendererPreference } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale } = useDemoTheme();

function generateScaleDoc(nodeCount: number): TopoDocument {
  const cols = Math.ceil(Math.sqrt(nodeCount * 1.4));
  const nodes: NodeRecord[] = [];
  const edges: EdgeRecord[] = [];
  const positions: Record<string, Vec2> = {};
  const deviceTypes = ['router', 'firewall', 'switch', 'server'] as const;
  const statuses = ['up', 'up', 'up', 'degraded', 'down'] as const;

  for (let i = 0; i < nodeCount; i++) {
    const id = `n-${i}`;
    const col = i % cols;
    const row = Math.floor(i / cols);
    nodes.push({
      id,
      type: 'device-card',
      label: `Node-${String(i + 1).padStart(4, '0')}`,
      groupId: null,
      attrs: {
        deviceType: deviceTypes[i % deviceTypes.length]!,
        mgmtIp: `10.${Math.floor(i / 254)}.${i % 254}.1`,
        status: statuses[i % statuses.length]!,
        metrics: { cpu: (i * 17) % 100 },
        alarmCount: i % 11 === 0 ? 2 : 0,
      },
    });
    positions[id] = [col * 220, row * 110];
    if (col > 0) {
      edges.push({
        id: `eh-${i}`,
        type: 'physical-link',
        source: `n-${i - 1}`,
        target: id,
        directed: false,
        attrs: {},
      });
    }
    if (row > 0 && i % 2 === 0) {
      edges.push({
        id: `ev-${i}`,
        type: 'logical-link',
        source: `n-${i - cols}`,
        target: id,
        directed: true,
        attrs: {},
      });
    }
  }

  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: `doc-scale-${nodeCount}`,
    meta: {
      title: `${nodeCount} 节点性能演示`,
      createdAt: '2026-12-13T00:00:00Z',
      updatedAt: '2026-12-13T00:00:00Z',
      domainPacks: [{ name: itNetPack.name, version: itNetPack.version }],
      revision: 1,
    },
    graph: { attrsPolicy: 'external', nodes, edges },
    groups: [],
    zoneDimensions: [],
    activeView: '__none__',
    views: {
      __none__: {
        viewKey: '__none__',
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
      overrides: {},
    },
    theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const doc = shallowRef<TopoDocument>(generateScaleDoc(500));
const currentCount = ref(500);
const rendererPref = ref<RendererPreference>('auto');
const activeBackend = ref<ActiveRenderBackend>('canvas2d');
const lodLevel = ref(3);
const zoom = ref(1);
const loadMs = ref(0);

function switchScale(count: number) {
  const t0 = performance.now();
  currentCount.value = count;
  doc.value = generateScaleDoc(count);
  loadMs.value = Math.round(performance.now() - t0);
  window.setTimeout(() => topoRef.value?.fitView(), 30);
}

function switchRenderer(pref: RendererPreference) {
  rendererPref.value = pref;
  topoRef.value?.setRenderer(pref);
}

function onViewportChange(vp: ViewportState) {
  zoom.value = vp.zoom;
  lodLevel.value = vp.lodLevel;
}
</script>

<template>
  <div class="scale-demo">
    <div class="bar">
      <button
        v-for="cnt in [500, 2000, 5000]"
        :key="cnt"
        class="demo-btn"
        :class="{ active: currentCount === cnt }"
        @click="switchScale(cnt)"
      >
        {{ cnt }} 节点
      </button>
      <span class="sep">|</span>
      <button
        v-for="r in ['auto', 'webgl2', 'canvas2d'] as const"
        :key="r"
        class="demo-btn"
        :class="{ active: rendererPref === r }"
        @click="switchRenderer(r)"
      >
        {{ r }}
      </button>
      <span class="metrics">
        后端: <strong>{{ activeBackend }}</strong> · LOD: <strong>L{{ lodLevel }}</strong> · 缩放:
        {{ Math.round(zoom * 100) }}%
        <template v-if="loadMs > 0"> · 生成: {{ loadMs }}ms</template>
      </span>
    </div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        ref="topoRef"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :renderer="rendererPref"
        :readonly="true"
        @ready="(e) => (engineRef = e)"
        @backend-change="(b) => (activeBackend = b.kind)"
        @viewport-change="onViewportChange"
      />
    </div>
  </div>
</template>

<style scoped>
.scale-demo {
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
  border-color: #38bdf8;
  background: #0284c7;
  color: var(--tk-demo-accent-text);
}
.sep {
  color: #334155;
}
.metrics {
  margin-left: auto;
  font-size: 12px;
  color: var(--tk-demo-muted);
}
.metrics strong {
  color: #38bdf8;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
