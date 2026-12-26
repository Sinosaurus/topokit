<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import type { TopoEngineInstance } from '@kaiyangjs/core';
import { InMemoryCollabHub, YjsCollabAdapter, attachCollabToEngine } from '@kaiyangjs/collab-yjs';
import { TopoView } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale, localizeDoc } = useDemoTheme();

const leftTopoRef = ref<InstanceType<typeof TopoView> | null>(null);
const leftEngine = shallowRef<TopoEngineInstance | null>(null);

const docA = localizeDoc(createItNetDemoDocument());
const docB = localizeDoc(createItNetDemoDocument());

const hub = new InMemoryCollabHub();
let collabA: YjsCollabAdapter | null = null;
let collabB: YjsCollabAdapter | null = null;
let detachA: (() => void) | null = null;
let detachB: (() => void) | null = null;
const exportTip = ref('在任意一侧拖动节点或折叠分组，另一侧实时同步');

async function onLeftReady(engine: TopoEngineInstance) {
  leftEngine.value = engine;
  const adapter = new YjsCollabAdapter({
    clientId: 'peer-alice',
    user: { id: 'alice', name: 'Alice (左屏)', color: '#38bdf8' },
    transport: hub.createTransport('peer-alice'),
    role: 'editor',
    conflictPolicy: 'soft-lock',
  });
  collabA = adapter;
  detachA = attachCollabToEngine(engine, adapter);
  await adapter.connect(engine.serialize());
}

async function onRightReady(engine: TopoEngineInstance) {
  const adapter = new YjsCollabAdapter({
    clientId: 'peer-bob',
    user: { id: 'bob', name: 'Bob (右屏)', color: '#a855f7' },
    transport: hub.createTransport('peer-bob'),
    role: 'editor',
    conflictPolicy: 'soft-lock',
  });
  collabB = adapter;
  detachB = attachCollabToEngine(engine, adapter);
  await adapter.connect(engine.serialize());
}

async function handleExportSvg() {
  const engine = leftEngine.value;
  if (!engine) return;
  const { exportDocumentToSvg } = await import('@kaiyangjs/export-svg');
  const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), {
    padding: 48,
    collapsedGroups: engine.groups.getCollapsedIds(),
    watermark: 'Kaiyang Vector Export',
  });
  triggerDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), 'topology.svg');
  exportTip.value = `SVG 导出成功（${(svg.length / 1024).toFixed(1)} KB）`;
}

async function handleExportPng() {
  const res = await leftTopoRef.value?.exportFullGraphPng({
    scale: 2,
    padding: 48,
    watermark: 'Kaiyang 2x PNG',
  });
  if (!res) return;
  triggerDownload(new Blob([res.png as BlobPart], { type: 'image/png' }), 'topology-2x.png');
  exportTip.value = `PNG 导出成功（${res.plan.width}×${res.plan.height}px，${res.tileCount} 分块）`;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

onBeforeUnmount(() => {
  detachA?.();
  detachB?.();
  collabA?.dispose();
  collabB?.dispose();
});
</script>

<template>
  <div class="collab-export-demo">
    <div class="bar">
      <button class="demo-btn" @click="handleExportSvg">导出矢量 SVG</button>
      <button class="demo-btn" @click="handleExportPng">导出 2x 高清 PNG</button>
      <span class="tip">{{ exportTip }}</span>
    </div>
    <div class="split-grid">
      <div class="pane">
        <div class="pane-title">客户端 A · Alice (Editor)</div>
        <div class="pane-canvas">
          <TopoView
            :theme="topoTheme"
            :locale="topoLocale"
            ref="leftTopoRef"
            :document="docA"
            :engine-options="{ domainPacks: [itNetPack] }"
            @ready="onLeftReady"
          />
        </div>
      </div>
      <div class="pane">
        <div class="pane-title">客户端 B · Bob (Editor)</div>
        <div class="pane-canvas">
          <TopoView
            :theme="topoTheme"
            :locale="topoLocale"
            :document="docB"
            :engine-options="{ domainPacks: [itNetPack] }"
            @ready="onRightReady"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.collab-export-demo {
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
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.demo-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.tip {
  font-size: 12px;
  color: var(--tk-demo-muted);
}
.split-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding: 8px;
  background: var(--tk-demo-bar-bg);
  flex: 1;
  min-height: 0;
}
.pane {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--tk-demo-border);
  border-radius: 6px;
  overflow: hidden;
}
.pane-title {
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 600;
  background: var(--tk-demo-bar-bg);
  color: var(--tk-demo-text);
}
.pane-canvas {
  flex: 1;
  min-height: 0;
}
</style>
