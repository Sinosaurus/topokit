<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale, localizeDoc } = useDemoTheme();

const doc = localizeDoc(createItNetDemoDocument());
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const zoneDimension = ref<string | null>('securityDomain');
const autoCollapse = ref(false);

const dimensions = [
  { id: null, label: '自由视图' },
  { id: 'securityDomain', label: '安全域分区' },
  { id: 'subnet', label: 'IP 网段分区' },
  { id: 'deviceType', label: '设备类型分区' },
] as const;

function toggleAllGroups(collapse: boolean) {
  const engine = engineRef.value;
  if (!engine) return;
  for (const g of engine.getDocument().groups) {
    engine.execute('group.toggle', {
      groupId: g.id,
      state: collapse ? 'collapsed' : 'expanded',
    });
  }
}
</script>

<template>
  <div class="zone-demo">
    <div class="bar">
      <button
        v-for="dim in dimensions"
        :key="String(dim.id)"
        class="demo-btn"
        :class="{ active: zoneDimension === dim.id }"
        @click="zoneDimension = dim.id"
      >
        {{ dim.label }}
      </button>
      <label class="toggle">
        <input v-model="autoCollapse" type="checkbox" />
        缩小时自动折叠
      </label>
      <button class="demo-btn" @click="toggleAllGroups(true)">全部折叠</button>
      <button class="demo-btn" @click="toggleAllGroups(false)">全部展开</button>
    </div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :zone-dimension="zoneDimension"
        :auto-group-collapse-on-zoom="autoCollapse"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
      />
    </div>
  </div>
</template>

<style scoped>
.zone-demo {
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
  color: var(--tk-demo-text);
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
.demo-btn.active {
  border-color: #38bdf8;
  background: #0284c7;
  color: var(--tk-demo-accent-text);
}
.toggle {
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 0 4px;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
