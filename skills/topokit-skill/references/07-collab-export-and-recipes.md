# 07. 多人协同、SVG/PNG 导出与生产级综合示例（TopoKit 3.0.0）

## 1. CRDT 多人实时协同（`@nova-cbb/topo-collab-yjs`）

远端增量自动标记 `origin: 'remote'`，不会污染本地用户的撤销栈。

```ts
import { InMemoryCollabHub, YjsCollabAdapter, attachCollabToEngine } from '@nova-cbb/topo-collab-yjs';

const hub = new InMemoryCollabHub();
const adapter = new YjsCollabAdapter({
  clientId: 'peer-alice',
  user: { id: 'alice', name: 'Alice', color: '#38bdf8' },
  transport: hub.createTransport('peer-alice'), // 生产环境可替换为 WebSocket CollabTransport
  role: 'editor',               // 'owner' | 'editor' | 'viewer'
  conflictPolicy: 'soft-lock',  // 'lww' | 'soft-lock'
});

const detach = attachCollabToEngine(engine, adapter);
await adapter.connect(engine.serialize());

const unsubPresence = adapter.presence.onChange(peers => console.log('在线成员:', peers));

// 组件卸载时释放资源
unsubPresence.dispose();
detach();
adapter.dispose();
```

## 2. 矢量 SVG 导出（`@nova-cbb/topo-export-svg`）

零 DOM 依赖（支持 Node.js 服务端与浏览器），四层语义 `<g>`、`<defs>` 符号复用与防 XSS 转义：

```ts
import { exportDocumentToSvg } from '@nova-cbb/topo-export-svg';

const svgString = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), {
  padding: 40,
  collapsedGroups: engine.groups.getCollapsedIds(),
  watermark: 'TopoKit 内部拓扑',
});
```

## 3. 流式高清 PNG 导出（`@nova-cbb/topo-export-png` & `<TopoView>`）

在 Vue 3 中推荐直接调用 `topoRef.value?.exportFullGraphPng(opts)`，采用水平条带 + 列切片流式编码导出整张拓扑图，避免万级大图 OOM：

```ts
const res = await topoRef.value?.exportFullGraphPng({
  scale: 2,                 // 1x / 2x Retina / 4x 印刷级
  padding: 48,
  watermark: 'TopoKit',
  bandHeight: 512,
  maxTileWidth: 4096,
  maxTotalPixels: 67108864, // 64MP 超限时自动钳位 effectiveScale
});
if (res) {
  const url = URL.createObjectURL(new Blob([res.png as BlobPart], { type: 'image/png' }));
  // 触发下载后调用 URL.revokeObjectURL(url)
}
```

## 4. Vue 3 端到端生产级综合示例

集成：IT 运维领域包、类地图缩放层级范围、2D/2.5D 视图切换、连线动画序号标签 + 一键清空、删除二次确认、高频实时遥测（不污染撤销栈）与插槽工具栏。

```vue
<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import { TopoView, type EdgeAnimationConfig, type ViewMode } from '@nova-cbb/topo-vue';
import type { TopoEngineInstance } from '@nova-cbb/topo-core';
import { createItNetDemoDocument, itNetPack } from '@nova-cbb/topo-preset-itnet';

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const doc = ref(createItNetDemoDocument());
const viewMode = ref<ViewMode>('2d');
const edgeAnimations = ref<Record<string, EdgeAnimationConfig>>({
  'e-wan-fw': { effect: 'comet', order: 1, color: '#38bdf8' },
  'e-fw-sw1': { effect: 'dash-dot', orderLabel: { text: '02', shape: 'pill', position: 0.5 } },
});

const engineOptions = { domainPacks: [itNetPack] };
let timer: ReturnType<typeof setInterval> | null = null;

function onReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
  // 高频遥测旁路通道（不进入撤销栈，不递增文档 revision）
  timer = setInterval(() => {
    engine.liveMetrics.patch({
      nodes: { 'srv-k8s-01': { cpu: Math.round(40 + Math.random() * 50) } },
    });
  }, 1000);
}

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});
</script>

<template>
  <div style="width: 100%; height: 680px">
    <TopoView
      ref="topoRef"
      v-model:view-mode="viewMode"
      v-model:edge-animations="edgeAnimations"
      :document="doc"
      :engine-options="engineOptions"
      theme="light"
      :min-zoom="0.3"
      :max-zoom="2.5"
      :initial-zoom-range="[0.6, 1.2]"
      :confirm-delete="true"
      :connectable="true"
      @ready="onReady"
    >
      <template #toolbar>
        <div style="display: flex; gap: 8px">
          <button @click="viewMode = viewMode === '2d' ? '2.5d' : '2d'">切换 2D/2.5D</button>
          <button @click="topoRef?.fitView({ animate: true })">适应画布</button>
          <button @click="topoRef?.clearAnimatedEdges()">清空动画线</button>
        </div>
      </template>
    </TopoView>
  </div>
</template>
```
