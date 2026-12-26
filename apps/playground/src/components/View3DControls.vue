<script setup lang="ts">
import { DEFAULT_VIEW_3D_CONFIG, type View3DConfig } from '@kaiyangjs/vue';

const props = defineProps<{
  config: View3DConfig;
  light?: boolean;
  offsetLeft?: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}>();

const emit = defineEmits<{
  (e: 'update:config', next: View3DConfig): void;
  (e: 'exit-25d'): void;
  (e: 'close'): void;
}>();

function patch(partial: Partial<View3DConfig>) {
  emit('update:config', { ...props.config, ...partial, mode: '2.5d' });
}

function applyPreset(pitch: number, yaw: number) {
  patch({ pitch, yaw });
}

function resetDefaults() {
  emit('update:config', { ...DEFAULT_VIEW_3D_CONFIG, mode: '2.5d' });
}
</script>

<template>
  <div
    class="v3d-card"
    :class="light ? 'is-light' : 'is-dark'"
    :style="offsetLeft !== undefined ? { left: `${offsetLeft}px` } : undefined"
  >
    <div class="v3d-head">
      <strong>{{ t('v3d.title') }}</strong>
      <div class="v3d-head-actions">
        <button type="button" class="v3d-mini-btn" :title="t('v3d.exit2dTitle')" @click="emit('exit-25d')">
          {{ t('v3d.exit2d') }}
        </button>
        <button type="button" class="v3d-close" :title="t('v3d.closeTitle')" @click="emit('close')">✕</button>
      </div>
    </div>

    <div class="v3d-presets">
      <button type="button" @click="applyPreset(46, -22)">{{ t('v3d.presetIso') }}</button>
      <button type="button" @click="applyPreset(34, 0)">{{ t('v3d.presetTop') }}</button>
      <button type="button" @click="applyPreset(48, 24)">{{ t('v3d.presetRight') }}</button>
      <button type="button" @click="resetDefaults">{{ t('v3d.presetReset') }}</button>
    </div>

    <label class="v3d-row">
      <span>{{ t('v3d.pitch') }}</span>
      <input
        type="range"
        min="10"
        max="64"
        step="1"
        :value="config.pitch"
        @input="patch({ pitch: Number(($event.target as HTMLInputElement).value) })"
      />
      <code>{{ Math.round(config.pitch) }}°</code>
    </label>

    <label class="v3d-row">
      <span>{{ t('v3d.yaw') }}</span>
      <input
        type="range"
        min="-55"
        max="55"
        step="1"
        :value="config.yaw"
        @input="patch({ yaw: Number(($event.target as HTMLInputElement).value) })"
      />
      <code>{{ Math.round(config.yaw) }}°</code>
    </label>

    <label class="v3d-row">
      <span>{{ t('v3d.elevation') }}</span>
      <input
        type="range"
        min="0"
        max="36"
        step="1"
        :value="config.nodeElevation"
        @input="patch({ nodeElevation: Number(($event.target as HTMLInputElement).value) })"
      />
      <code>{{ Math.round(config.nodeElevation) }}</code>
    </label>

    <label class="v3d-row">
      <span>{{ t('v3d.arcLift') }}</span>
      <input
        type="range"
        min="0"
        max="120"
        step="2"
        :value="config.arcLift"
        @input="patch({ arcLift: Number(($event.target as HTMLInputElement).value) })"
      />
      <code>{{ Math.round(config.arcLift) }}</code>
    </label>

    <label class="v3d-check">
      <input
        type="checkbox"
        :checked="config.billboardNodes"
        @change="patch({ billboardNodes: ($event.target as HTMLInputElement).checked })"
      />
      <span>{{ t('v3d.billboard') }}</span>
    </label>
  </div>
</template>

<style scoped>
.v3d-card {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 18;
  width: 248px;
  padding: 10px 12px;
  border-radius: 10px;
  backdrop-filter: blur(12px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
  box-shadow: 0 10px 28px rgba(2, 6, 23, 0.36);
}
.v3d-card.is-dark {
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(56, 189, 248, 0.32);
  color: #e2e8f0;
}
.v3d-card.is-light {
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid rgba(15, 23, 42, 0.14);
  color: #0f172a;
}
.v3d-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.v3d-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.v3d-mini-btn,
.v3d-close,
.v3d-presets button {
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(56, 189, 248, 0.12);
  color: inherit;
  border-radius: 6px;
  padding: 2px 7px;
  font-size: 11px;
  cursor: pointer;
}
.v3d-presets {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}
.v3d-presets button {
  padding: 3px 4px;
  background: rgba(148, 163, 184, 0.12);
}
.v3d-presets button:hover,
.v3d-mini-btn:hover {
  border-color: #38bdf8;
}
.v3d-row {
  display: grid;
  grid-template-columns: 56px 1fr 34px;
  align-items: center;
  gap: 6px;
}
.v3d-row input[type='range'] {
  width: 100%;
  accent-color: #38bdf8;
  cursor: pointer;
}
.v3d-row code {
  text-align: right;
  font-size: 11px;
  opacity: 0.85;
}
.v3d-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  cursor: pointer;
  padding-top: 2px;
}
</style>
