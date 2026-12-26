<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale, localizeDoc } = useDemoTheme();
const doc = localizeDoc(createItNetDemoDocument());
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const theme = ref<'dark' | 'light'>(topoTheme.value);
watch(topoTheme, (next) => {
  theme.value = next;
});
const zoneDimension = ref<string | null>('securityDomain');

function handleReady(engine: TopoEngineInstance) {
  engineRef.value = engine;
}
</script>

<template>
  <div class="topo-stage">
    <div class="toolbar">
      <button class="tool-btn" @click="theme = theme === 'dark' ? 'light' : 'dark'">
        切换主题（当前：{{ theme }}）
      </button>
      <button class="tool-btn primary" @click="zoneDimension = zoneDimension ? null : 'securityDomain'">
        {{ zoneDimension ? '切回自由视图' : '按安全域分区' }}
      </button>
      <span class="selection-info">已选中：{{ selectedIds.join(', ') || '无' }}</span>
    </div>

    <div class="canvas-box">
      <TopoView
        :locale="topoLocale"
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
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
  color: var(--tk-demo-text);
  font-size: 12px;
}
.tool-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.tool-btn.primary {
  border-color: #2563eb;
  background: #1d4ed8;
  color: var(--tk-demo-accent-text);
}
.selection-info {
  margin-left: auto;
  color: var(--vp-c-brand-1);
  font-family: ui-monospace, monospace;
}
.canvas-box {
  flex: 1;
  min-height: 0;
}
.topo-tip {
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--tk-demo-popover-bg);
  color: var(--tk-demo-text);
  font-size: 12px;
}
</style>
