# 07. 高清分块 PNG / SVG 导出与双屏协同

**适用场景**：既要让团队成员在浏览器中多人实时协同编辑同一张拓扑图，又要支持把编辑好的拓扑图一键导出为可二次编辑的矢量 SVG 或 2x 高清打印级 PNG。

## 核心知识点

- `exportDocumentToSvg(doc, theme, opts)`：零 DOM 矢量 SVG 导出，保留四层语义分组与防 XSS 转义。
- `topoRef.exportFullGraphPng({ scale: 2 })`：分块流式高清 PNG 导出，避免大图 OOM。
- `InMemoryCollabHub` + `attachCollabToEngine(...)`：在单页面中零后端启动双屏实时协同演示（生产环境只需替换 `transport` 为 WebSocket 实现）。

## 完整代码

```vue
<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import type { TopoEngineInstance } from '@topo/core';
import { InMemoryCollabHub, attachCollabToEngine, type YjsCollabAdapter } from '@topo/collab-yjs';
import { TopoView } from '@topo/vue';
import { createItNetDemoDocument, itNetPack } from '@topo/preset-itnet';

const leftTopoRef = ref<InstanceType<typeof TopoView> | null>(null);
const leftEngine = shallowRef<TopoEngineInstance | null>(null);
const rightEngine = shallowRef<TopoEngineInstance | null>(null);

const docA = createItNetDemoDocument();
const docB = createItNetDemoDocument();

// 同一页面内模拟两个协同客户端接入同一房间
const hub = new InMemoryCollabHub();
let collabA: YjsCollabAdapter | null = null;
let collabB: YjsCollabAdapter | null = null;
const exportTip = ref('');

function onLeftReady(engine: TopoEngineInstance) {
  leftEngine.value = engine;
  collabA = attachCollabToEngine(engine, {
    clientId: 'peer-alice',
    displayName: 'Alice (左屏)',
    role: 'editor',
    transport: hub.connect('demo-room', 'peer-alice'),
  });
}

function onRightReady(engine: TopoEngineInstance) {
  rightEngine.value = engine;
  collabB = attachCollabToEngine(engine, {
    clientId: 'peer-bob',
    displayName: 'Bob (右屏)',
    role: 'editor',
    transport: hub.connect('demo-room', 'peer-bob'),
  });
}

// 按需懒加载 SVG 导出器，不增加首屏体积
async function handleExportSvg() {
  const engine = leftEngine.value;
  if (!engine) return;
  const { exportDocumentToSvg } = await import('@topo/export-svg');
  const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), {
    padding: 48,
    collapsedGroups: engine.groups.getCollapsedIds(),
    watermark: 'TopoKit Vector Export',
  });
  triggerDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), 'topology.svg');
  exportTip.value = `SVG 导出成功（${(svg.length / 1024).toFixed(1)} KB）`;
}

// 导出 2x 高清分块流式 PNG
async function handleExportPng() {
  const res = await leftTopoRef.value?.exportFullGraphPng({
    scale: 2,
    padding: 48,
    watermark: 'TopoKit 2x PNG',
  });
  if (!res) return;
  triggerDownload(new Blob([res.png], { type: 'image/png' }), 'topology-2x.png');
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
  collabA?.dispose();
  collabB?.dispose();
});
</script>

<template>
  <div class="collab-export-demo">
    <div class="bar">
      <button @click="handleExportSvg">导出矢量 SVG</button>
      <button @click="handleExportPng">导出 2x 高清 PNG</button>
      <span class="tip">{{ exportTip || '在任意一侧拖动节点或修改分组，另一侧将实时同步' }}</span>
    </div>

    <div class="split-grid">
      <div class="pane">
        <div class="pane-title">客户端 A · Alice (Editor)</div>
        <div class="pane-canvas">
          <TopoView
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
.collab-export-demo { display: flex; flex-direction: column; height: 600px; }
.bar { display: flex; gap: 10px; align-items: center; padding: 8px; }
.tip { font-size: 12px; color: #94a3b8; }
.split-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; flex: 1; min-height: 0; }
.pane { display: flex; flex-direction: column; border: 1px solid #1e293b; border-radius: 8px; overflow: hidden; }
.pane-title { padding: 6px 10px; font-size: 12px; font-weight: 600; background: #0f172a; color: #e2e8f0; }
.pane-canvas { flex: 1; min-height: 0; }
</style>
```
