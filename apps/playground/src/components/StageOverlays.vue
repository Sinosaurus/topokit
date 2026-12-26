<script setup lang="ts">
import type { ElementId, TelemetrySnapshot } from '@kaiyangjs/core';
import type { MinimapProjection } from '@kaiyangjs/plugin-minimap';
import type { DrillDownOptions } from '@kaiyangjs/vue';
import UiIcon from '../UiIcon.vue';

export interface LegendDisplayItem {
  key: string;
  label: string;
  count: number;
  tokenOrColor: string;
}

export interface InspectorDetail {
  kind: string;
  title: string;
  rows: Array<[string, string]>;
}

export type LodTierId = 'L0' | 'L1' | 'L2' | 'L3' | 'L3+';

defineProps<{
  light: boolean;
  macroConstellation: boolean;
  drillDownGroupId: ElementId | null;
  drillDownOptions: DrillDownOptions;
  activeLodTier: LodTierId;
  groupCount: number;
  macroAlertCount: number;
  liveTelemetryActive: boolean;
  liveTelemetryVersion: number;
  diffActive: boolean;
  diffSummaryText: string;
  hiddenElementsCount: number;
  isReadonly: boolean;
  legendTitle: string;
  legendItems: LegendDisplayItem[];
  disabledLegendKeys: Set<string>;
  getLegendSwatchColor: (tokenOrColor: string) => string;
  currentZoom: number;
  showLodJumpers: boolean;
  showMinimap: boolean;
  minimapProj: (MinimapProjection & { nodesPath?: string }) | null;
  minimapW: number;
  minimapH: number;
  selectedIds: readonly ElementId[];
  showInspector: boolean;
  selectedPrimaryDetail: InspectorDetail | null;
  activeBackend: string;
  statsSummary: { nodes: number; edges: number; groups: number };
  telemetrySnap: TelemetrySnapshot | null;
  hudAria: string;
  zoomOutTitle: string;
  resetZoomTitle: string;
  zoomInTitle: string;
  inspectorRuntimeLabel: string;
  inspectorBackendLabel: string;
  inspectorCountsLabel: string;
  inspectorFrameMsLabel: string;
  inspectorHitMsLabel: string;
  inspectorHelpLinkLabel: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}>();

const emit = defineEmits<{
  'focus-macro-alert': [];
  'reset-macro': [];
  'exit-macro': [];
  'drill-quick': [kind: 'tiny' | 'mega'];
  'update-drill-options': [patch: Partial<DrillDownOptions>];
  'stop-live-telemetry': [];
  'clear-diff': [];
  'open-visibility': [];
  'show-all-hidden': [];
  'toggle-legend': [key: string];
  'step-zoom': [factor: number];
  'reset-zoom': [];
  'toggle-lod-jumpers': [];
  'jump-lod-tier': [tier: LodTierId];
  'toggle-minimap': [];
  'close-inspector': [];
  'open-help': [];
  'minimap-down': [e: PointerEvent];
  'minimap-move': [e: PointerEvent];
  'minimap-up': [e: PointerEvent];
}>();

const LOD_TIERS: readonly LodTierId[] = ['L0', 'L1', 'L2', 'L3', 'L3+'];
</script>

<template>
  <div
    v-if="macroConstellation || drillDownGroupId || liveTelemetryActive || diffActive || hiddenElementsCount > 0"
    class="mode-pills-bar"
    :class="{ 'is-light': light }"
  >
    <span v-if="macroConstellation" class="mode-pill">
      <UiIcon name="sparkle" :size="12" /> {{ t('stage.macroLabel', { tier: activeLodTier, groups: groupCount })
      }}{{ macroAlertCount > 0 ? t('stage.macroAlerts', { n: macroAlertCount }) : '' }}
      <button
        type="button"
        class="mode-pill-x"
        :title="t('stage.tinyClusterTitle')"
        @click="emit('drill-quick', 'tiny')"
      >
        {{ t('stage.tinyCluster') }}
      </button>
      <button
        type="button"
        class="mode-pill-x"
        :title="t('stage.megaClusterTitle')"
        @click="emit('drill-quick', 'mega')"
      >
        {{ t('stage.megaCluster') }}
      </button>
      <button v-if="macroAlertCount > 0" type="button" class="mode-pill-x" @click="emit('focus-macro-alert')">
        {{ t('stage.focusAlert') }}
      </button>
      <button type="button" class="mode-pill-x" @click="emit('reset-macro')">{{ t('stage.overview') }}</button>
      <button type="button" class="mode-pill-x" @click="emit('exit-macro')">{{ t('stage.exit') }}</button>
    </span>
    <span v-if="drillDownGroupId" class="mode-pill drill">
      <span>{{ t('stage.external') }}</span>
      <button
        type="button"
        class="mode-pill-x"
        :class="{ active: (drillDownOptions.externalMode ?? 'aggregate') === 'aggregate' }"
        :title="t('stage.extAggregateTitle')"
        @click="emit('update-drill-options', { externalMode: 'aggregate' })"
      >
        {{ t('stage.extAggregate') }}
      </button>
      <button
        type="button"
        class="mode-pill-x"
        :class="{ active: drillDownOptions.externalMode === 'hidden' }"
        :title="t('stage.extHiddenTitle')"
        @click="emit('update-drill-options', { externalMode: 'hidden' })"
      >
        {{ t('stage.extHidden') }}
      </button>
      <button
        type="button"
        class="mode-pill-x"
        :class="{ active: drillDownOptions.externalMode === 'direct' }"
        :title="t('stage.extDirectTitle')"
        @click="emit('update-drill-options', { externalMode: 'direct' })"
      >
        {{ t('stage.extDirect') }}
      </button>
      <span class="mode-pill-sep"></span>
      <span>{{ t('stage.bundle') }}</span>
      <button
        type="button"
        class="mode-pill-x"
        :class="{ active: (drillDownOptions.intraEdgeBundleStrength ?? 0) === 0 }"
        @click="emit('update-drill-options', { intraEdgeBundleStrength: 0 })"
      >
        {{ t('stage.off') }}
      </button>
      <button
        type="button"
        class="mode-pill-x"
        :class="{ active: (drillDownOptions.intraEdgeBundleStrength ?? 0) === 0.45 }"
        @click="emit('update-drill-options', { intraEdgeBundleStrength: 0.45 })"
      >
        {{ t('stage.mid') }}
      </button>
      <button
        type="button"
        class="mode-pill-x"
        :class="{ active: (drillDownOptions.intraEdgeBundleStrength ?? 0) === 0.7 }"
        @click="emit('update-drill-options', { intraEdgeBundleStrength: 0.7 })"
      >
        {{ t('stage.strong') }}
      </button>
      <span class="mode-pill-sep"></span>
      <button
        type="button"
        class="mode-pill-x"
        :class="{ active: (drillDownOptions.denseEdgeThreshold ?? 80) > 0 }"
        :title="t('stage.denseDenoiseTitle')"
        @click="
          emit('update-drill-options', {
            denseEdgeThreshold: (drillDownOptions.denseEdgeThreshold ?? 80) > 0 ? 0 : 80,
          })
        "
      >
        {{
          t('stage.denseDenoise', {
            state: (drillDownOptions.denseEdgeThreshold ?? 80) > 0 ? t('stage.on') : t('stage.off'),
          })
        }}
      </button>
    </span>
    <span v-if="liveTelemetryActive" class="mode-pill live">
      <UiIcon name="zap" :size="12" /> {{ t('stage.liveTelemetry', { v: liveTelemetryVersion }) }}
      <button type="button" class="mode-pill-x" @click="emit('stop-live-telemetry')">{{ t('stage.stop') }}</button>
    </span>
    <span v-if="diffActive" class="mode-pill diff">
      <UiIcon name="diff" :size="12" /> {{ t('stage.diffCompare', { text: diffSummaryText }) }}
      <button type="button" class="mode-pill-x" @click="emit('clear-diff')">{{ t('stage.exit') }}</button>
    </span>
    <span v-if="hiddenElementsCount > 0" class="mode-pill">
      <UiIcon name="eye-off" :size="12" /> {{ t('stage.hiddenCount', { n: hiddenElementsCount }) }}
      <button type="button" class="mode-pill-x" @click="emit('open-visibility')">{{ t('stage.manage') }}</button>
      <button v-if="!isReadonly" type="button" class="mode-pill-x" @click="emit('show-all-hidden')">
        {{ t('stage.showAll') }}
      </button>
    </span>
  </div>

  <div class="legend-bar" :class="{ 'is-light': light }">
    <span class="legend-title">{{ legendTitle }}</span>
    <button
      v-for="item in legendItems"
      :key="item.key"
      type="button"
      class="legend-chip"
      :class="{ 'is-off': disabledLegendKeys.has(item.key) }"
      @click="emit('toggle-legend', item.key)"
    >
      <span class="legend-swatch" :style="{ background: getLegendSwatchColor(item.tokenOrColor) }"></span>
      <span>{{ item.label }}</span><strong>{{ item.count }}</strong>
    </button>
  </div>

  <div
    class="lod-hud"
    :class="{ 'above-minimap': showMinimap && minimapProj, 'is-light': light }"
    role="region"
    :aria-label="hudAria"
  >
    <button type="button" class="lod-btn" :title="zoomOutTitle" @click="emit('step-zoom', 1 / 1.25)">−</button>
    <button type="button" class="lod-zoom-readout" :title="resetZoomTitle" @click="emit('reset-zoom')">
      {{ Math.round(currentZoom * 100) }}%
    </button>
    <button type="button" class="lod-btn" :title="zoomInTitle" @click="emit('step-zoom', 1.25)">+</button>
    <div class="lod-sep"></div>
    <button
      type="button"
      class="lod-pill"
      :data-tier="activeLodTier"
      :title="t('lod.toggleJumpers')"
      @click="emit('toggle-lod-jumpers')"
    >
      {{ activeLodTier }} ▾
    </button>
    <template v-if="showLodJumpers">
      <button
        v-for="tier in LOD_TIERS"
        :key="tier"
        type="button"
        class="lod-tier-btn"
        :class="{ active: activeLodTier === tier }"
        @click="emit('jump-lod-tier', tier)"
      >
        {{ tier }}
      </button>
    </template>
    <div class="lod-sep"></div>
    <button
      type="button"
      class="lod-btn"
      :title="showMinimap ? t('lod.hideMinimap') : t('lod.showMinimap')"
      @click="emit('toggle-minimap')"
    >
      <UiIcon name="map" :size="13" />
    </button>
  </div>

  <aside v-if="showInspector" class="inspector" :class="{ 'is-light': light }">
    <div v-if="selectedPrimaryDetail" class="panel-section">
      <h4>
        <span>{{ selectedPrimaryDetail.kind }}: {{ selectedPrimaryDetail.title }}</span>
        <button type="button" class="inspector-close" @click="emit('close-inspector')">✕</button>
      </h4>
      <div v-for="[k, v] in selectedPrimaryDetail.rows" :key="k" class="kv-row">
        <span>{{ k }}</span><code>{{ v }}</code>
      </div>
    </div>
    <div class="panel-section">
      <h4>
        <span>{{ inspectorRuntimeLabel }}</span>
        <button v-if="!selectedPrimaryDetail" type="button" class="inspector-close" @click="emit('close-inspector')">
          ✕
        </button>
      </h4>
      <div class="kv-row"><span>{{ inspectorBackendLabel }}</span><code>{{ activeBackend.toUpperCase() }}</code></div>
      <div class="kv-row">
        <span>{{ inspectorCountsLabel }}</span
        ><code>{{ statsSummary.nodes }} / {{ statsSummary.edges }} / {{ statsSummary.groups }}</code>
      </div>
      <div v-if="telemetrySnap" class="kv-row">
        <span>{{ inspectorFrameMsLabel }}</span>
        <code
          >{{ telemetrySnap.metrics.frameMs.p50.toFixed(1) }} /
          {{ telemetrySnap.metrics.frameMs.p95.toFixed(1) }} ms</code
        >
      </div>
      <div v-if="telemetrySnap" class="kv-row">
        <span>{{ inspectorHitMsLabel }}</span>
        <code>{{ telemetrySnap.metrics.hitTestMs.p95.toFixed(2) }} ms</code>
      </div>
      <div class="kv-row">
        <span>{{ t('inspector.shortcuts') }}</span
        ><a href="#" @click.prevent="emit('open-help')">{{ inspectorHelpLinkLabel }}</a>
      </div>
    </div>
  </aside>

  <div
    v-if="showMinimap && minimapProj"
    class="minimap-card"
    :class="{ 'is-light': light }"
    :style="{ width: `${minimapW}px`, height: `${minimapH}px` }"
    @pointerdown="emit('minimap-down', $event)"
    @pointermove="emit('minimap-move', $event)"
    @pointerup="emit('minimap-up', $event)"
  >
    <svg :width="minimapW" :height="minimapH">
      <rect
        v-for="z in minimapProj.zones"
        :key="z.key"
        :x="z.rect.x"
        :y="z.rect.y"
        :width="z.rect.width"
        :height="z.rect.height"
        fill="rgba(56, 189, 248, 0.08)"
        stroke="rgba(148, 163, 184, 0.35)"
        stroke-width="1"
      />
      <path v-if="minimapProj.nodesPath" :d="minimapProj.nodesPath" fill="#94A3B8" />
      <template v-if="selectedIds.length > 0">
        <rect
          v-for="n in minimapProj.nodes.filter((item) => selectedIds.includes(item.id))"
          :key="n.id"
          :x="n.rect.x"
          :y="n.rect.y"
          :width="n.rect.width"
          :height="n.rect.height"
          rx="1.5"
          fill="#38BDF8"
        />
      </template>
      <rect
        :x="minimapProj.viewportRect.x"
        :y="minimapProj.viewportRect.y"
        :width="minimapProj.viewportRect.width"
        :height="minimapProj.viewportRect.height"
        fill="rgba(244, 63, 94, 0.12)"
        stroke="#F43F5E"
        stroke-width="1.4"
      />
    </svg>
    <span class="minimap-tag">{{ t('lod.minimapTag') }}</span>
  </div>
</template>

<style scoped>
.legend-bar {
  position: absolute;
  left: 12px;
  bottom: 12px;
  max-width: calc(100vw - 260px);
  overflow-x: auto;
  scrollbar-width: none;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.84);
  border: 1px solid rgba(148, 163, 184, 0.24);
  backdrop-filter: blur(8px);
  font-size: 11px;
  z-index: 15;
}
.legend-bar::-webkit-scrollbar {
  display: none;
}
.legend-bar.is-light {
  background: rgba(255, 255, 255, 0.9);
}
.legend-title {
  opacity: 0.78;
  margin-right: 2px;
}
.legend-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  font-size: 11px;
}
.legend-chip.is-off {
  opacity: 0.36;
  text-decoration: line-through;
}
.legend-swatch {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.inspector {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 282px;
  padding: 11px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.84);
  border: 1px solid rgba(148, 163, 184, 0.24);
  backdrop-filter: blur(8px);
  font-size: 11.5px;
  line-height: 1.52;
  pointer-events: auto;
}
.inspector.is-light {
  background: rgba(255, 255, 255, 0.88);
}
.panel-section + .panel-section {
  margin-top: 9px;
  padding-top: 9px;
  border-top: 1px solid rgba(148, 163, 184, 0.18);
}
.panel-section h4 {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  margin-bottom: 4px;
  color: #38bdf8;
}
.panel-section h4 a {
  color: inherit;
  font-weight: 500;
  font-size: 11px;
}
.inspector.is-light .panel-section h4 {
  color: #0284c7;
}
.panel-section ul {
  padding-left: 15px;
}
.inspector button.inspector-close {
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.65;
  cursor: pointer;
  padding: 0 4px;
}
.inspector button.inspector-close:hover {
  opacity: 1;
}
.kv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 0;
  font-size: 11.5px;
}
.kv-row span {
  opacity: 0.72;
}
.minimap-card {
  position: absolute;
  right: 12px;
  bottom: 12px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.28);
  overflow: hidden;
  cursor: crosshair;
}
.minimap-card.is-light {
  background: rgba(255, 255, 255, 0.9);
}
.minimap-tag {
  position: absolute;
  left: 6px;
  bottom: 4px;
  font-size: 10px;
  opacity: 0.65;
  pointer-events: none;
}
.mode-pills-bar {
  position: absolute;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 22;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  max-width: calc(100% - 32px);
  align-items: center;
  gap: 8px;
}
.mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  backdrop-filter: blur(8px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
}
.mode-pill.drill {
  background: rgba(14, 165, 233, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #38bdf8;
}
.mode-pill.live {
  background: rgba(16, 185, 129, 0.18);
  border: 1px solid rgba(52, 211, 153, 0.48);
  color: #34d399;
}
.mode-pill.diff {
  background: rgba(245, 158, 11, 0.18);
  border: 1px solid rgba(251, 191, 36, 0.5);
  color: #fbbf24;
}
.mode-pills-bar.is-light .mode-pill.drill {
  background: rgba(240, 249, 255, 0.96);
  border-color: rgba(2, 132, 199, 0.35);
  color: #0369a1;
}
.mode-pills-bar.is-light .mode-pill.live {
  background: rgba(236, 253, 245, 0.95);
  color: #047857;
}
.mode-pills-bar.is-light .mode-pill.diff {
  background: rgba(255, 251, 235, 0.95);
  color: #b45309;
}
.mode-pill-sep {
  width: 1px;
  height: 12px;
  background: rgba(148, 163, 184, 0.35);
}
.mode-pill-x {
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 10.5px;
}
.mode-pill-x.active {
  background: #0284c7;
  border-color: #0284c7;
  color: #ffffff;
}
.lod-hud {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.28);
  backdrop-filter: blur(8px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
  color: #e2e8f0;
  font-size: 11.5px;
  transition: bottom 0.15s ease;
}
.lod-hud.above-minimap {
  bottom: 152px;
}
.lod-hud.is-light {
  background: rgba(255, 255, 255, 0.92);
  border-color: rgba(148, 163, 184, 0.4);
  color: #0f172a;
}
.lod-hud button.lod-pill {
  border: none;
  padding: 2px 8px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 11px;
  background: rgba(56, 189, 248, 0.18);
  color: #38bdf8;
  white-space: nowrap;
}
.lod-hud button.lod-pill[data-tier='L0'] {
  background: rgba(245, 158, 11, 0.2);
  color: #f59e0b;
}
.lod-hud button.lod-pill[data-tier='L3+'] {
  background: rgba(16, 185, 129, 0.2);
  color: #10b981;
}
.lod-sep {
  width: 1px;
  height: 14px;
  background: rgba(148, 163, 184, 0.3);
  margin: 0 2px;
}
.lod-hud button.lod-btn,
.lod-hud button.lod-zoom-readout,
.lod-hud button.lod-tier-btn {
  border: none;
  background: transparent;
  color: inherit;
  padding: 2px 6px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 11.5px;
  line-height: 1.4;
}
.lod-hud button.lod-btn:hover,
.lod-hud button.lod-zoom-readout:hover,
.lod-hud button.lod-tier-btn:hover {
  background: rgba(148, 163, 184, 0.2);
}
.lod-hud button.lod-zoom-readout {
  min-width: 44px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.lod-hud button.lod-tier-btn.active {
  background: #0284c7;
  color: #ffffff;
  font-weight: 600;
}
</style>
