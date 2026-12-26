<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import { DEFAULT_VIEW_3D_CONFIG, TopoView, type View3DConfig, type ViewMode } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

const { topoTheme, topoLocale, localizeDoc } = useDemoTheme();
const doc = shallowRef(localizeDoc(createItNetDemoDocument()));
const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const viewMode = ref<ViewMode>('2.5d');
const cfg = ref<View3DConfig>({
  ...DEFAULT_VIEW_3D_CONFIG,
  mode: '2.5d',
});

function toggleMode(next: ViewMode) {
  viewMode.value = next;
  window.setTimeout(() => topoRef.value?.fitView({ animate: true, durationMs: 320 }), 380);
}

function resetAngles() {
  cfg.value = { ...DEFAULT_VIEW_3D_CONFIG, mode: '2.5d' };
  viewMode.value = '2.5d';
  window.setTimeout(() => topoRef.value?.fitView({ animate: true, durationMs: 320 }), 40);
}
</script>

<template>
  <div class="v3d-demo">
    <div class="bar">
      <button class="demo-btn" :class="{ active: viewMode === '2d' }" @click="toggleMode('2d')">2D 平面</button>
      <button class="demo-btn" :class="{ active: viewMode === '2.5d' }" @click="toggleMode('2.5d')">2.5D 立体</button>
      <span class="sep">|</span>
      <label class="slider">
        俯仰 {{ cfg.pitch }}°
        <input v-model.number="cfg.pitch" type="range" min="15" max="65" step="1" :disabled="viewMode !== '2.5d'" />
      </label>
      <label class="slider">
        偏航 {{ cfg.yaw }}°
        <input v-model.number="cfg.yaw" type="range" min="-50" max="50" step="1" :disabled="viewMode !== '2.5d'" />
      </label>
      <label class="slider">
        浮空 {{ cfg.nodeElevation }}px
        <input
          v-model.number="cfg.nodeElevation"
          type="range"
          min="0"
          max="36"
          step="1"
          :disabled="viewMode !== '2.5d'"
        />
      </label>
      <label class="slider">
        飞线 {{ cfg.arcLift }}px
        <input v-model.number="cfg.arcLift" type="range" min="0" max="90" step="2" :disabled="viewMode !== '2.5d'" />
      </label>
      <label class="check">
        <input v-model="cfg.billboardNodes" type="checkbox" :disabled="viewMode !== '2.5d'" />
        立牌锐利
      </label>
      <button class="demo-btn" @click="resetAngles">重置</button>
      <button class="demo-btn" @click="topoRef?.fitView({ animate: true })">居中适配</button>
    </div>
    <div class="stage">
      <TopoView
        ref="topoRef"
        v-model:view-mode="viewMode"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :view3d-config="cfg"
        @ready="() => topoRef?.fitView({ padding: 48 })"
      />
    </div>
  </div>
</template>

<style scoped>
.v3d-demo {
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
.slider {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--tk-demo-muted);
}
.slider input {
  width: 72px;
}
.check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--tk-demo-muted);
  cursor: pointer;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
