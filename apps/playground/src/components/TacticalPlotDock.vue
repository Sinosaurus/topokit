<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import {
  TACTICAL_FACTION_PALETTE,
  type TacticalFaction,
  type TacticalMarkerIcon,
  type TacticalPlotItem,
  type TacticalPlotTool,
} from '@kaiyangjs/plugin-tactical-plot';

const props = defineProps<{
  light: boolean;
  activeTool: TacticalPlotTool;
  faction: TacticalFaction;
  dashed: boolean;
  animated: boolean;
  markerIcon: TacticalMarkerIcon;
  persistToDoc: boolean;
  selectedPlot: TacticalPlotItem | null;
  plotCount: number;
  focusLabelTick: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}>();

const emit = defineEmits<{
  'select-tool': [tool: TacticalPlotTool];
  'set-faction': [faction: TacticalFaction];
  'update:dashed': [val: boolean];
  'update:animated': [val: boolean];
  'update:markerIcon': [val: TacticalMarkerIcon];
  'toggle-persist': [];
  'undo-plot': [];
  'redo-plot': [];
  'update-selected': [updater: (prev: TacticalPlotItem) => TacticalPlotItem];
  'delete-selected': [];
  'load-preset': [];
  'clear-all': [];
  close: [];
}>();

const labelInputRef = ref<HTMLInputElement | null>(null);

watch(
  () => props.focusLabelTick,
  async () => {
    await nextTick();
    labelInputRef.value?.focus();
    labelInputRef.value?.select();
  }
);

const FACTIONS = computed<readonly { id: TacticalFaction; label: string; color: string }[]>(() => [
  { id: 'red', label: props.t('tactical.faction.red'), color: TACTICAL_FACTION_PALETTE.red.primary },
  { id: 'blue', label: props.t('tactical.faction.blue'), color: TACTICAL_FACTION_PALETTE.blue.primary },
  { id: 'amber', label: props.t('tactical.faction.amber'), color: TACTICAL_FACTION_PALETTE.amber.primary },
  { id: 'neutral', label: props.t('tactical.faction.neutral'), color: TACTICAL_FACTION_PALETTE.neutral.primary },
]);

const TOOLS = computed<readonly { id: TacticalPlotTool; label: string; title: string }[]>(() => [
  { id: null, label: props.t('tactical.tool.select'), title: props.t('tactical.tool.selectTitle') },
  {
    id: 'attack-arrow',
    label: props.t('tactical.tool.attack-arrow'),
    title: props.t('tactical.tool.attack-arrowTitle'),
  },
  { id: 'arrow', label: props.t('tactical.tool.arrow'), title: props.t('tactical.tool.arrowTitle') },
  { id: 'ellipse', label: props.t('tactical.tool.ellipse'), title: props.t('tactical.tool.ellipseTitle') },
  { id: 'rect', label: props.t('tactical.tool.rect'), title: props.t('tactical.tool.rectTitle') },
  { id: 'flag', label: props.t('tactical.tool.flag'), title: props.t('tactical.tool.flagTitle') },
  { id: 'marker', label: props.t('tactical.tool.marker'), title: props.t('tactical.tool.markerTitle') },
  { id: 'freehand', label: props.t('tactical.tool.freehand'), title: props.t('tactical.tool.freehandTitle') },
  { id: 'text', label: props.t('tactical.tool.text'), title: props.t('tactical.tool.textTitle') },
]);

const MARKER_ICONS = computed<readonly { id: TacticalMarkerIcon; label: string }[]>(() => [
  { id: 'target', label: props.t('tactical.marker.target') },
  { id: 'shield', label: props.t('tactical.marker.shield') },
  { id: 'breach', label: props.t('tactical.marker.breach') },
  { id: 'hq', label: props.t('tactical.marker.hq') },
]);
</script>

<template>
  <div class="tactical-dock" :class="{ 'is-light': light }" role="toolbar" :aria-label="t('tactical.toolbarAria')">
    <div class="dock-row">
      <span class="dock-title">{{ t('tactical.title') }}</span>

      <div class="faction-group" role="group" :aria-label="t('tactical.factionAria')">
        <button
          v-for="f in FACTIONS"
          :key="f.id"
          type="button"
          class="faction-pill"
          :class="{ active: faction === f.id }"
          :style="faction === f.id ? { borderColor: f.color, background: `${f.color}22` } : undefined"
          @click="emit('set-faction', f.id)"
        >
          <span class="faction-dot" :style="{ background: f.color }"></span>
          <span>{{ f.label }}</span>
        </button>
      </div>

      <span class="dock-sep"></span>

      <div class="tool-group" role="group" :aria-label="t('tactical.toolAria')">
        <button
          v-for="tool in TOOLS"
          :key="tool.id ?? 'select'"
          type="button"
          class="tool-btn"
          :class="{ active: activeTool === tool.id }"
          :title="tool.title"
          @click="emit('select-tool', tool.id)"
        >
          <svg
            v-if="tool.id === null"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path d="M5 3l14 9-6 1.5L9.5 20 5 3z" />
          </svg>
          <svg
            v-else-if="tool.id === 'attack-arrow'"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path d="M4 19C7 10 13 8 19 6" />
            <path d="M14 4l6 2-3 5" />
          </svg>
          <svg
            v-else-if="tool.id === 'arrow'"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path d="M5 19L19 5M12 5h7v7" />
          </svg>
          <svg
            v-else-if="tool.id === 'ellipse'"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <ellipse cx="12" cy="12" rx="9" ry="6" stroke-dasharray="3 2" />
          </svg>
          <svg
            v-else-if="tool.id === 'rect'"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <rect x="4" y="6" width="16" height="12" rx="2" stroke-dasharray="3 2" />
          </svg>
          <svg
            v-else-if="tool.id === 'flag'"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path d="M5 21V4m0 0h12l-2.5 4.5L17 13H5" />
          </svg>
          <svg
            v-else-if="tool.id === 'marker'"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle cx="12" cy="12" r="8" />
            <circle cx="12" cy="12" r="2.5" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
          </svg>
          <svg
            v-else-if="tool.id === 'freehand'"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path d="M3 17c3-8 6 4 9-4s5 2 9-6" />
          </svg>
          <svg v-else width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M4 7V5h16v2M12 5v14M9 19h6" />
          </svg>
          <span>{{ tool.label }}</span>
        </button>
      </div>

      <span class="dock-sep"></span>

      <div class="style-toggles">
        <button
          type="button"
          class="mini-btn"
          :class="{ active: dashed }"
          :title="t('tactical.dashedTitle')"
          @click="emit('update:dashed', !dashed)"
        >
          {{ t('tactical.dashed') }}
        </button>
        <button
          type="button"
          class="mini-btn"
          :class="{ active: animated }"
          :title="t('tactical.animatedTitle')"
          @click="emit('update:animated', !animated)"
        >
          {{ t('tactical.animated') }}
        </button>
        <template v-if="activeTool === 'marker'">
          <select
            class="mini-select"
            :value="markerIcon"
            :title="t('tactical.markerSelectTitle')"
            @change="emit('update:markerIcon', ($event.target as HTMLSelectElement).value as TacticalMarkerIcon)"
          >
            <option v-for="m in MARKER_ICONS" :key="m.id" :value="m.id">{{ m.label }}</option>
          </select>
        </template>
      </div>

      <span class="dock-sep"></span>

      <div class="action-group">
        <button
          type="button"
          class="mini-btn"
          :class="{ active: persistToDoc }"
          :title="persistToDoc ? t('tactical.persistOnTitle') : t('tactical.persistOffTitle')"
          @click="emit('toggle-persist')"
        >
          {{ persistToDoc ? t('tactical.persistOn') : t('tactical.persist') }}
        </button>
        <button type="button" class="mini-btn" :title="t('tactical.undoTitle')" @click="emit('undo-plot')">↶</button>
        <button type="button" class="mini-btn" :title="t('tactical.redoTitle')" @click="emit('redo-plot')">↷</button>
        <button type="button" class="mini-btn accent" :title="t('tactical.presetTitle')" @click="emit('load-preset')">
          {{ t('tactical.preset') }}
        </button>
        <button
          type="button"
          class="mini-btn warn"
          :disabled="plotCount === 0"
          :title="t('tactical.clearTitle')"
          @click="emit('clear-all')"
        >
          {{ t('tactical.clear', { n: plotCount }) }}
        </button>
        <button type="button" class="mini-btn" :title="t('tactical.closeTitle')" @click="emit('close')">✕</button>
      </div>
    </div>

    <div v-if="selectedPlot" class="dock-row dock-edit-row">
      <span class="edit-tag">{{ t('tactical.selectedTag') }}</span>
      <input
        ref="labelInputRef"
        type="text"
        class="label-input"
        :value="selectedPlot.label ?? ''"
        :placeholder="t('tactical.labelPlaceholder')"
        @input="emit('update-selected', (prev) => ({ ...prev, label: ($event.target as HTMLInputElement).value }))"
      />
      <div class="faction-group">
        <button
          v-for="f in FACTIONS"
          :key="f.id"
          type="button"
          class="faction-dot-btn"
          :class="{ active: selectedPlot.faction === f.id }"
          :title="t('tactical.switchFactionTitle', { label: f.label })"
          @click="emit('update-selected', (prev) => ({ ...prev, faction: f.id }))"
        >
          <span class="faction-dot" :style="{ background: f.color }"></span>
        </button>
      </div>
      <select
        v-if="selectedPlot.kind === 'marker'"
        class="mini-select"
        :value="selectedPlot.style?.markerIcon ?? 'target'"
        @change="
          emit('update-selected', (prev) => ({
            ...prev,
            style: { ...prev.style, markerIcon: ($event.target as HTMLSelectElement).value as TacticalMarkerIcon },
          }))
        "
      >
        <option v-for="m in MARKER_ICONS" :key="m.id" :value="m.id">{{ m.label }}</option>
      </select>
      <div
        v-if="selectedPlot.kind === 'flag' || selectedPlot.kind === 'marker' || selectedPlot.kind === 'text'"
        class="scale-control"
        :title="t('tactical.scaleTitle')"
      >
        <button
          type="button"
          class="mini-btn scale-step"
          :title="t('lod.zoomOut')"
          @click="
            emit('update-selected', (prev) => ({
              ...prev,
              style: {
                ...prev.style,
                scale: Math.max(0.4, Math.round(((prev.style?.scale ?? 1) - 0.2) * 100) / 100),
              },
            }))
          "
        >
          -
        </button>
        <input
          type="range"
          class="scale-slider"
          min="0.4"
          max="4"
          step="0.1"
          :value="selectedPlot.style?.scale ?? 1"
          @input="
            emit('update-selected', (prev) => ({
              ...prev,
              style: {
                ...prev.style,
                scale: Number(($event.target as HTMLInputElement).value),
              },
            }))
          "
        />
        <button
          type="button"
          class="mini-btn scale-step"
          :title="t('lod.zoomIn')"
          @click="
            emit('update-selected', (prev) => ({
              ...prev,
              style: {
                ...prev.style,
                scale: Math.min(4, Math.round(((prev.style?.scale ?? 1) + 0.2) * 100) / 100),
              },
            }))
          "
        >
          +
        </button>
        <button
          type="button"
          class="mini-btn scale-readout"
          :title="t('tactical.scaleResetTitle')"
          @click="emit('update-selected', (prev) => ({ ...prev, style: { ...prev.style, scale: 1 } }))"
        >
          {{ (selectedPlot.style?.scale ?? 1).toFixed(1) }}x
        </button>
      </div>
      <button
        type="button"
        class="mini-btn"
        :class="{ active: Boolean(selectedPlot.style?.dashed) }"
        @click="emit('update-selected', (prev) => ({ ...prev, style: { ...prev.style, dashed: !prev.style?.dashed } }))"
      >
        {{ t('tactical.dashed') }}
      </button>
      <button
        type="button"
        class="mini-btn"
        :class="{ active: Boolean(selectedPlot.style?.animated) }"
        @click="
          emit('update-selected', (prev) => ({ ...prev, style: { ...prev.style, animated: !prev.style?.animated } }))
        "
      >
        {{ t('tactical.animated') }}
      </button>
      <button
        type="button"
        class="mini-btn"
        :class="{ active: Boolean(selectedPlot.locked) }"
        :title="selectedPlot.locked ? t('tactical.unlockTitle') : t('tactical.lockTitle')"
        @click="emit('update-selected', (prev) => ({ ...prev, locked: !prev.locked }))"
      >
        {{ selectedPlot.locked ? t('tactical.locked') : t('tactical.lock') }}
      </button>
      <button type="button" class="mini-btn warn" :title="t('tactical.deleteTitle')" @click="emit('delete-selected')">
        {{ t('tactical.delete') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.tactical-dock {
  position: absolute;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 28;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.25);
  box-shadow: 0 8px 28px rgba(2, 6, 23, 0.45);
  backdrop-filter: blur(10px);
  color: #e2e8f0;
  font-size: 12px;
  max-width: calc(100% - 24px);
  overflow-x: auto;
}

.tactical-dock.is-light {
  background: rgba(255, 255, 255, 0.94);
  border-color: rgba(148, 163, 184, 0.4);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
  color: #1e293b;
}

.dock-row {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.dock-edit-row {
  padding-top: 5px;
  border-top: 1px solid rgba(148, 163, 184, 0.18);
}

.dock-title {
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.02em;
  color: #f87171;
  padding-right: 2px;
}

.is-light .dock-title {
  color: #dc2626;
}

.dock-sep {
  width: 1px;
  height: 18px;
  background: rgba(148, 163, 184, 0.24);
  flex-shrink: 0;
}

.faction-group,
.tool-group,
.style-toggles,
.action-group {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.faction-pill,
.tool-btn,
.mini-btn,
.faction-dot-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  font-size: 11.5px;
  cursor: pointer;
  transition:
    background 0.14s ease,
    border-color 0.14s ease;
}

.faction-pill:hover,
.tool-btn:hover,
.mini-btn:hover,
.faction-dot-btn:hover {
  background: rgba(148, 163, 184, 0.14);
}

.tool-btn.active,
.mini-btn.active {
  background: rgba(56, 189, 248, 0.2);
  border-color: rgba(56, 189, 248, 0.55);
  color: #38bdf8;
  font-weight: 600;
}

.is-light .tool-btn.active,
.is-light .mini-btn.active {
  background: rgba(2, 132, 199, 0.12);
  border-color: rgba(2, 132, 199, 0.5);
  color: #0284c7;
}

.mini-btn.accent {
  background: rgba(239, 68, 68, 0.16);
  border-color: rgba(239, 68, 68, 0.45);
  color: #fca5a5;
  font-weight: 600;
}

.is-light .mini-btn.accent {
  color: #dc2626;
}

.mini-btn.warn {
  color: #fb7185;
}

.mini-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.faction-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  display: inline-block;
}

.faction-dot-btn {
  padding: 0 5px;
}

.faction-dot-btn.active {
  border-color: rgba(148, 163, 184, 0.6);
  background: rgba(148, 163, 184, 0.18);
}

.edit-tag {
  font-size: 11px;
  font-weight: 600;
  color: #38bdf8;
}

.label-input,
.mini-select {
  height: 24px;
  padding: 0 7px;
  border-radius: 5px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(15, 23, 42, 0.55);
  color: inherit;
  font-size: 11.5px;
  outline: none;
}

.is-light .label-input,
.is-light .mini-select {
  background: #f8fafc;
}

.label-input {
  width: 170px;
}

.label-input:focus {
  border-color: #38bdf8;
}

.scale-control {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 4px;
  border-radius: 6px;
  background: rgba(148, 163, 184, 0.1);
}

.scale-step {
  padding: 0 5px;
  min-width: 20px;
  justify-content: center;
  font-weight: 700;
}

.scale-slider {
  width: 68px;
  accent-color: #38bdf8;
  cursor: pointer;
}

.scale-readout {
  padding: 0 4px;
  font-variant-numeric: tabular-nums;
  min-width: 34px;
  justify-content: center;
}
</style>
