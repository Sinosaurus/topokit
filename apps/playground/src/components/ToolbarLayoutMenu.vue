<script setup lang="ts">
import type { ElementId, LayoutAlgorithmName } from '@nova-cbb/topo-core';
import UiIcon from '../UiIcon.vue';
import { LAYOUT_OPTIONS, type ToolbarMenuId } from '../types';

defineProps<{
  openMenu: ToolbarMenuId | null;
  isReadonly: boolean;
  selectedLayout: LayoutAlgorithmName;
  selectedNodeIds: readonly ElementId[];
  zoneDim: string | null;
  t: (key: string, params?: Record<string, string | number>) => string;
}>();

const emit = defineEmits<{
  'toggle-menu': [id: ToolbarMenuId];
  'close-menus': [];
  'update:selectedLayout': [val: LayoutAlgorithmName];
  'run-layout': [algo: LayoutAlgorithmName];
  'run-selection-layout': [algo: LayoutAlgorithmName];
  'run-incremental-layout': [];
  'demo-incremental-add': [];
  'simulate-ai-layout': [];
  'update:zoneDim': [val: string | null];
}>();
</script>

<template>
  <div class="menu-wrap">
    <button
      type="button"
      class="menu-trigger"
      :class="{ active: openMenu === 'layout' }"
      @click="emit('toggle-menu', 'layout')"
    >
      <UiIcon name="layout" :size="13" /><span>{{ t('menu.layout') }}</span>
      <span v-if="selectedNodeIds.length >= 2" class="menu-badge">{{
        t('menu.selectedBadge', { n: selectedNodeIds.length })
      }}</span>▾
    </button>
    <div v-if="openMenu === 'layout'" class="menu-panel menu-panel-wide">
      <div class="menu-section">{{ t('menu.layoutAlgo') }}</div>
      <div class="menu-row">
        <select
          :value="selectedLayout"
          :disabled="isReadonly"
          class="menu-select"
          @change="emit('update:selectedLayout', ($event.target as HTMLSelectElement).value as LayoutAlgorithmName)"
        >
          <option v-for="opt in LAYOUT_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
        <button
          type="button"
          class="accent"
          :disabled="isReadonly"
          @click="
            emit('run-layout', selectedLayout);
            emit('close-menus');
          "
        >
          {{ t('menu.layoutRunAll') }}
        </button>
      </div>
      <div class="menu-section">{{ t('menu.layoutLocal') }}</div>
      <button
        type="button"
        class="menu-item"
        :disabled="isReadonly || selectedNodeIds.length < 2"
        @click="
          emit('run-selection-layout', selectedLayout);
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="square" /><span>{{ t('menu.layoutSubgraph') }}</span></span>
        <span class="menu-hint">{{
          selectedNodeIds.length >= 2
            ? t('menu.layoutSubgraphHint', { n: selectedNodeIds.length })
            : t('menu.layoutSubgraphNeed')
        }}</span>
      </button>
      <button
        type="button"
        class="menu-item"
        :disabled="isReadonly"
        @click="
          emit('run-incremental-layout');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="sparkle" /><span>{{ t('menu.layoutIncremental') }}</span></span>
        <span class="menu-hint">{{
          selectedNodeIds.length
            ? t('menu.layoutIncrementalSel', { n: selectedNodeIds.length })
            : t('menu.layoutIncrementalAuto')
        }}</span>
      </button>
      <button
        type="button"
        class="menu-item accent-item"
        :disabled="isReadonly"
        @click="
          emit('demo-incremental-add');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="plus" /><span>{{ t('menu.layoutDemoAdd') }}</span></span>
        <span class="menu-hint">{{ t('menu.layoutDemoAddHint') }}</span>
      </button>
      <div class="menu-divider"></div>
      <div class="menu-section">{{ t('menu.layoutAiSection') }}</div>
      <button
        type="button"
        class="menu-item"
        :disabled="isReadonly"
        @click="
          emit('simulate-ai-layout');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="cpu" /><span>{{ t('menu.layoutAiDemo') }}</span></span>
        <span class="menu-hint">{{ t('menu.layoutAiHint') }}</span>
      </button>
      <div class="menu-row">
        <span class="menu-label">{{ t('menu.zoneDim') }}</span>
        <select
          class="menu-select"
          :value="zoneDim ?? ''"
          @change="
            emit('update:zoneDim', ($event.target as HTMLSelectElement).value || null);
            emit('close-menus');
          "
        >
          <option value="">{{ t('zone.none') }}</option>
          <option value="securityDomain">{{ t('zone.securityDomain') }}</option>
          <option value="subnet">{{ t('zone.subnet') }}</option>
          <option value="deviceType">{{ t('zone.deviceType') }}</option>
        </select>
      </div>
    </div>
  </div>
</template>
