<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import UiIcon from '../UiIcon.vue';

const props = defineProps<{
  engine: TopoEngineInstance | null;
  revisionTick: number;
  light: boolean;
  readonly: boolean;
  t: (key: string, params?: Record<string, string | number>) => string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'changed'): void;
}>();

const keyword = ref('');
const onlyHidden = ref(false);
const activeTab = ref<'groups' | 'nodes'>('groups');

const groupItems = computed(() => {
  void props.revisionTick;
  const eng = props.engine;
  if (!eng) return [];
  const doc = eng.getDocument();
  const q = keyword.value.trim().toLowerCase();
  return doc.groups
    .map((g) => {
      const selfHidden = g.visible === false;
      const effectiveVisible = eng.visibility.isGroupVisible(g.id);
      return {
        id: g.id,
        label: g.label || g.id,
        selfHidden,
        effectiveVisible,
        ancestorHidden: !selfHidden && !effectiveVisible,
      };
    })
    .filter((item) => {
      if (onlyHidden.value && item.effectiveVisible) return false;
      if (!q) return true;
      return item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q);
    });
});

const nodeItems = computed(() => {
  void props.revisionTick;
  const eng = props.engine;
  if (!eng) return [];
  const doc = eng.getDocument();
  const q = keyword.value.trim().toLowerCase();
  const list = doc.graph.nodes
    .map((n) => {
      const selfHidden = n.visible === false;
      const effectiveVisible = eng.visibility.isNodeVisible(n.id);
      return {
        id: n.id,
        label: n.label || n.id,
        groupId: n.groupId,
        selfHidden,
        effectiveVisible,
        ancestorHidden: !selfHidden && !effectiveVisible,
      };
    })
    .filter((item) => {
      if (onlyHidden.value && item.effectiveVisible) return false;
      if (!q) return true;
      return item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q);
    });
  return list.slice(0, 200);
});

const hiddenSummary = computed(() => {
  void props.revisionTick;
  const eng = props.engine;
  if (!eng) return { nodes: 0, groups: 0, total: 0 };
  const h = eng.visibility.getHiddenIds();
  return { nodes: h.nodes.length, groups: h.groups.length, total: h.nodes.length + h.groups.length };
});

function toggleVisible(id: ElementId, currentlySelfHidden: boolean) {
  const eng = props.engine;
  if (!eng || props.readonly) return;
  eng.visibility.setVisible([id], currentlySelfHidden);
  emit('changed');
}

function handleShowAll() {
  const eng = props.engine;
  if (!eng || props.readonly) return;
  eng.visibility.showAll();
  emit('changed');
}
</script>

<template>
  <aside class="vis-panel" :class="{ 'is-light': light }">
    <div class="vis-head">
      <div class="vis-title">
        <UiIcon name="eye" :size="14" />
        <strong>{{ t('vis.title') }}</strong>
        <span v-if="hiddenSummary.total > 0" class="vis-badge">{{
          t('vis.hiddenBadge', { n: hiddenSummary.total })
        }}</span>
      </div>
      <div class="vis-head-actions">
        <button
          v-if="hiddenSummary.total > 0"
          type="button"
          class="vis-mini-btn accent"
          :disabled="readonly"
          @click="handleShowAll"
        >
          {{ t('vis.showAll') }}
        </button>
        <button type="button" class="vis-close" @click="emit('close')">✕</button>
      </div>
    </div>

    <div class="vis-controls">
      <input v-model="keyword" type="text" class="vis-search" :placeholder="t('vis.searchPlaceholder')" />
      <div class="vis-tabs">
        <button type="button" :class="{ active: activeTab === 'groups' }" @click="activeTab = 'groups'">
          {{ t('vis.tabGroups', { n: groupItems.length }) }}
        </button>
        <button type="button" :class="{ active: activeTab === 'nodes' }" @click="activeTab = 'nodes'">
          {{ t('vis.tabNodes', { n: nodeItems.length }) }}
        </button>
        <label class="vis-only-hidden">
          <input v-model="onlyHidden" type="checkbox" />
          <span>{{ t('vis.onlyHidden') }}</span>
        </label>
      </div>
    </div>

    <div class="vis-list">
      <template v-if="activeTab === 'groups'">
        <div v-if="groupItems.length === 0" class="vis-empty">{{ t('vis.emptyGroups') }}</div>
        <div v-for="item in groupItems" :key="item.id" class="vis-row" :class="{ 'is-hidden': !item.effectiveVisible }">
          <div class="vis-row-info">
            <span class="vis-row-label" :title="item.label">{{ item.label }}</span>
            <span v-if="item.ancestorHidden" class="vis-sub-tag">{{ t('vis.ancestorHidden') }}</span>
          </div>
          <button
            type="button"
            class="vis-eye-btn"
            :disabled="readonly"
            :title="item.selfHidden ? t('vis.showGroup') : t('vis.hideGroup')"
            @click="toggleVisible(item.id, item.selfHidden)"
          >
            <UiIcon :name="item.selfHidden ? 'eye-off' : 'eye'" :size="13" />
          </button>
        </div>
      </template>

      <template v-else>
        <div v-if="nodeItems.length === 0" class="vis-empty">{{ t('vis.emptyNodes') }}</div>
        <div v-for="item in nodeItems" :key="item.id" class="vis-row" :class="{ 'is-hidden': !item.effectiveVisible }">
          <div class="vis-row-info">
            <span class="vis-row-label" :title="`${item.label} (${item.id})`">{{ item.label }}</span>
            <span v-if="item.ancestorHidden" class="vis-sub-tag">{{ t('vis.groupHidden') }}</span>
          </div>
          <button
            type="button"
            class="vis-eye-btn"
            :disabled="readonly"
            :title="item.selfHidden ? t('vis.showNode') : t('vis.hideNode')"
            @click="toggleVisible(item.id, item.selfHidden)"
          >
            <UiIcon :name="item.selfHidden ? 'eye-off' : 'eye'" :size="13" />
          </button>
        </div>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.vis-panel {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 45;
  width: 268px;
  max-height: min(460px, calc(100% - 88px));
  display: flex;
  flex-direction: column;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.94);
  border: 1px solid rgba(56, 189, 248, 0.32);
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.45);
  color: #e2e8f0;
  font-size: 12px;
  backdrop-filter: blur(10px);
}
.vis-panel.is-light {
  background: rgba(255, 255, 255, 0.96);
  border-color: rgba(148, 163, 184, 0.45);
  box-shadow: 0 10px 26px rgba(15, 23, 42, 0.14);
  color: #0f172a;
}
.vis-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
}
.vis-title {
  display: flex;
  align-items: center;
  gap: 6px;
}
.vis-badge {
  padding: 1px 6px;
  border-radius: 99px;
  background: rgba(251, 191, 36, 0.18);
  color: #fbbf24;
  font-size: 10.5px;
}
.is-light .vis-badge {
  background: rgba(217, 119, 6, 0.12);
  color: #b45309;
}
.vis-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.vis-mini-btn {
  height: 22px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid rgba(56, 189, 248, 0.4);
  background: rgba(56, 189, 248, 0.16);
  color: #38bdf8;
  font-size: 11px;
  cursor: pointer;
}
.is-light .vis-mini-btn {
  color: #0284c7;
  background: rgba(2, 132, 199, 0.1);
}
.vis-close {
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.65;
  cursor: pointer;
  padding: 2px 4px;
}
.vis-close:hover {
  opacity: 1;
}
.vis-controls {
  padding: 8px 10px 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
}
.vis-search {
  width: 100%;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(30, 41, 59, 0.7);
  color: inherit;
  font-size: 11.5px;
  box-sizing: border-box;
}
.is-light .vis-search {
  background: #f8fafc;
}
.vis-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
}
.vis-tabs button {
  height: 24px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  opacity: 0.72;
  font-size: 11px;
  cursor: pointer;
}
.vis-tabs button.active {
  opacity: 1;
  border-color: rgba(56, 189, 248, 0.4);
  background: rgba(56, 189, 248, 0.16);
  color: #38bdf8;
  font-weight: 600;
}
.is-light .vis-tabs button.active {
  color: #0284c7;
}
.vis-only-hidden {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  opacity: 0.85;
  cursor: pointer;
}
.vis-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px;
}
.vis-empty {
  padding: 18px 8px;
  text-align: center;
  opacity: 0.55;
  font-size: 11.5px;
}
.vis-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 6px;
}
.vis-row:hover {
  background: rgba(148, 163, 184, 0.12);
}
.vis-row.is-hidden .vis-row-label {
  opacity: 0.48;
  text-decoration: line-through;
}
.vis-row-info {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1;
}
.vis-row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.vis-sub-tag {
  flex-shrink: 0;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.2);
  font-size: 10px;
  opacity: 0.8;
}
.vis-eye-btn {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  opacity: 0.8;
}
.vis-eye-btn:hover {
  background: rgba(56, 189, 248, 0.18);
  color: #38bdf8;
  opacity: 1;
}
.vis-eye-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
</style>
