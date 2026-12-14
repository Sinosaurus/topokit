<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@nova-cbb/topo-core';
import { TopoView } from '@nova-cbb/topo-vue';
import { createItNetDemoDocument, itNetPack } from '@nova-cbb/topo-preset-itnet';

const doc = createItNetDemoDocument();
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const theme = ref<'ops-dark' | 'light'>('ops-dark');
const zoneDimension = ref<string | null>('securityDomain');

function handleReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
}
</script>

<template>
  <div class="topo-stage">
    <div class="toolbar">
      <button class="tool-btn" @click="theme = theme === 'ops-dark' ? 'light' : 'ops-dark'">
        切换主题（当前：{{ theme }}）
      </button>
      <button class="tool-btn primary" @click="zoneDimension = zoneDimension ? null : 'securityDomain'">
        {{ zoneDimension ? '切回自由视图' : '按安全域分区' }}
      </button>
      <span class="selection-info">已选中：{{ selectedIds.join(', ') || '无' }}</span>
    </div>

    <div class="canvas-box">
      <TopoView
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :theme="theme"
        :zone-dimension="zoneDimension"
        v-model:selection="selectedIds"
        @ready="handleReady"
      >
        <template #tooltip="{ target }">
          <div class="topo-tip">{{ target.kind }} · {{ target.id }}</div>
        </template>
      </TopoView>
    </div>
  </div>
</template>

<style scoped>
.topo-stage {
  display: flex;
  flex-direction: column;
  height: 460px;
  border: 1px solid #1e293b;
  border-radius: 8px;
  overflow: hidden;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  background: #0f172a;
  color: #e2e8f0;
  font-size: 12px;
}
.tool-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid #334155;
  background: #1e293b;
  color: #f8fafc;
  cursor: pointer;
  font-size: 12px;
}
.tool-btn.primary {
  border-color: #2563eb;
  background: #1d4ed8;
}
.selection-info {
  margin-left: auto;
  color: #93c5fd;
  font-family: ui-monospace, monospace;
}
.canvas-box {
  flex: 1;
  min-height: 0;
}
.topo-tip {
  padding: 6px 10px;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.92);
  color: #f8fafc;
  font-size: 12px;
}
</style>
