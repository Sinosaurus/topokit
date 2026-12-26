<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';

export interface CommandPaletteItem {
  id: string;
  label: string;
  source: 'plugin' | 'workbench';
  shortcut?: string;
  hint?: string;
}

const props = defineProps<{
  visible: boolean;
  light: boolean;
  items: readonly CommandPaletteItem[];
  placeholder?: string;
  emptyText?: string;
}>();

const emit = defineEmits<{
  (e: 'execute', id: string): void;
  (e: 'close'): void;
}>();

const query = ref('');
const activeIndex = ref(0);
const inputRef = ref<HTMLInputElement | null>(null);

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return props.items;
  return props.items.filter(
    (it) =>
      it.label.toLowerCase().includes(q) ||
      it.id.toLowerCase().includes(q) ||
      (it.hint?.toLowerCase().includes(q) ?? false)
  );
});

watch(
  () => props.visible,
  (vis) => {
    if (vis) {
      query.value = '';
      activeIndex.value = 0;
      void nextTick(() => inputRef.value?.focus());
    }
  },
  { immediate: true }
);

watch(filtered, (list) => {
  if (activeIndex.value >= list.length) activeIndex.value = Math.max(0, list.length - 1);
});

function onKeydown(ev: KeyboardEvent) {
  if (ev.key === 'Escape') {
    ev.preventDefault();
    emit('close');
  } else if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    if (filtered.value.length > 0) activeIndex.value = (activeIndex.value + 1) % filtered.value.length;
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    if (filtered.value.length > 0) {
      activeIndex.value = (activeIndex.value - 1 + filtered.value.length) % filtered.value.length;
    }
  } else if (ev.key === 'Enter') {
    ev.preventDefault();
    const target = filtered.value[activeIndex.value];
    if (target) {
      emit('execute', target.id);
      emit('close');
    }
  }
}

function run(id: string) {
  emit('execute', id);
  emit('close');
}
</script>

<template>
  <div v-if="visible" class="cmd-mask" @click.self="emit('close')">
    <div class="cmd-card" :class="{ 'is-light': light }" @keydown="onKeydown">
      <div class="cmd-input-row">
        <span class="cmd-icon">⌘</span>
        <input
          ref="inputRef"
          v-model="query"
          type="text"
          class="cmd-input"
          :placeholder="placeholder || 'Search commands… (↑↓ / Enter / Esc)'"
        />
      </div>
      <div class="cmd-list">
        <button
          v-for="(item, idx) in filtered"
          :key="item.id"
          type="button"
          class="cmd-row"
          :class="{ active: idx === activeIndex }"
          @mouseenter="activeIndex = idx"
          @click="run(item.id)"
        >
          <div class="cmd-row-main">
            <span class="cmd-badge" :class="item.source">{{ item.source === 'plugin' ? 'PLUGIN' : 'APP' }}</span>
            <span class="cmd-label">{{ item.label }}</span>
            <span class="cmd-id">{{ item.id }}</span>
          </div>
          <span v-if="item.shortcut || item.hint" class="cmd-meta">{{ item.shortcut ?? item.hint }}</span>
        </button>
        <div v-if="filtered.length === 0" class="cmd-empty">{{ emptyText || 'No matching commands' }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cmd-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(2, 6, 23, 0.56);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
}
.cmd-card {
  width: min(560px, 92vw);
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.98);
  border: 1px solid rgba(56, 189, 248, 0.35);
  box-shadow: 0 22px 50px rgba(0, 0, 0, 0.55);
  color: #e2e8f0;
  overflow: hidden;
}
.cmd-card.is-light {
  background: #ffffff;
  border-color: rgba(148, 163, 184, 0.5);
  color: #0f172a;
}
.cmd-input-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
}
.cmd-icon {
  font-size: 14px;
  color: #38bdf8;
  font-weight: 700;
}
.cmd-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: inherit;
  font-size: 13.5px;
}
.cmd-list {
  max-height: 340px;
  overflow-y: auto;
  padding: 6px;
}
.cmd-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  text-align: left;
  font-size: 12.5px;
}
.cmd-row.active {
  background: rgba(56, 189, 248, 0.16);
}
.cmd-row-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cmd-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  flex-shrink: 0;
}
.cmd-badge.plugin {
  background: rgba(16, 185, 129, 0.2);
  color: #34d399;
}
.cmd-badge.workbench {
  background: rgba(56, 189, 248, 0.2);
  color: #38bdf8;
}
.cmd-label {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cmd-id {
  font-size: 11px;
  opacity: 0.52;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.cmd-meta {
  font-size: 11px;
  opacity: 0.65;
  flex-shrink: 0;
}
.cmd-empty {
  padding: 20px;
  text-align: center;
  font-size: 12.5px;
  opacity: 0.6;
}
</style>
