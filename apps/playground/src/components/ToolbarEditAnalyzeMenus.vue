<script setup lang="ts">
import type { ElementId } from '@kaiyangjs/core';
import UiIcon from '../UiIcon.vue';
import type { ToolbarMenuId, UiEdgeStyle } from '../types';

defineProps<{
  openMenu: ToolbarMenuId | null;
  isReadonly: boolean;
  selectedIds: readonly ElementId[];
  selectedNodeIds: readonly ElementId[];
  selectedEdgeIds: readonly ElementId[];
  canDetachSelection: boolean;
  hiddenElementsCount: number;
  edgeAnchorMode: 'edge' | 'center';
  edgeWidthScale: number;
  parallelGap: number;
  parallelReflowActive: boolean;
  hasFlowAnim: boolean;
  analysisHighlightSize: number;
  liveTelemetryActive: boolean;
  liveTelemetryVersion: number;
  hasDiffBaseline: boolean;
  diffActive: boolean;
  diffSummaryText: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}>();

const emit = defineEmits<{
  'toggle-menu': [id: ToolbarMenuId];
  'close-menus': [];
  'inject-alarm': [];
  'create-group': [];
  'detach-group': [];
  'toggle-all-groups': [collapse: boolean];
  'toggle-visibility': [];
  'apply-edge-style': [style: UiEdgeStyle];
  'toggle-edge-anchor': [];
  'update:edgeWidthScale': [val: number];
  'update:parallelGap': [val: number];
  'copy-selection': [];
  'cut-selection': [];
  'paste-clipboard': [];
  'align-nodes': [type: 'left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y'];
  'distribute-nodes': [axis: 'horizontal' | 'vertical'];
  'rotate-nodes': [deg: number, relative: boolean];
  'toggle-node-ports': [];
  'toggle-parallel-reflow': [];
  'start-flow': [];
  'stop-flow': [];
  'run-nhop': [];
  'run-shortest-path': [];
  'clear-highlight': [];
  'open-command-palette': [];
  'toggle-live-telemetry': [];
  'capture-diff-baseline': [];
  'toggle-diff-compare': [];
  'open-collab': [];
  'open-bench': [];
}>();
</script>

<template>
  <div class="menu-wrap">
    <button
      type="button"
      class="menu-trigger"
      :class="{ active: openMenu === 'edit' }"
      @click="emit('toggle-menu', 'edit')"
    >
      <UiIcon name="edit" :size="13" /><span>{{ t('menu.edit') }}</span>
    </button>
    <div v-if="openMenu === 'edit'" class="menu-panel menu-panel-wide">
      <div class="menu-section">{{ t('menu.editNodes') }}</div>
      <button
        type="button"
        class="menu-item accent-item"
        :disabled="isReadonly"
        @click="
          emit('inject-alarm');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="zap" /><span>{{ t('menu.injectAlarm') }}</span></span>
        <span class="menu-hint">{{ t('menu.injectAlarmHint') }}</span>
      </button>
      <div class="menu-pills">
        <button
          type="button"
          :disabled="selectedIds.length === 0 || isReadonly"
          @click="
            emit('create-group');
            emit('close-menus');
          "
        >
          {{ t('menu.createGroup', { n: selectedIds.length }) }}
        </button>
        <button
          type="button"
          :disabled="!canDetachSelection"
          @click="
            emit('detach-group');
            emit('close-menus');
          "
        >
          {{ t('menu.detachGroup') }}
        </button>
        <button
          type="button"
          @click="
            emit('toggle-all-groups', true);
            emit('close-menus');
          "
        >
          {{ t('menu.collapseAll') }}
        </button>
        <button
          type="button"
          @click="
            emit('toggle-all-groups', false);
            emit('close-menus');
          "
        >
          {{ t('menu.expandAll') }}
        </button>
      </div>
      <button
        type="button"
        class="menu-item"
        @click="
          emit('toggle-visibility');
          emit('close-menus');
        "
      >
        <span class="ic-label"
          ><UiIcon :name="hiddenElementsCount > 0 ? 'eye-off' : 'eye'" /><span>{{
            t('menu.visibilityManage')
          }}</span></span
        >
        <span class="menu-hint">{{
          hiddenElementsCount > 0 ? t('menu.visibilityHidden', { n: hiddenElementsCount }) : t('menu.visibilityPanel')
        }}</span>
      </button>
      <div class="menu-divider"></div>
      <div class="menu-section">{{ t('menu.clipboardSection') }}</div>
      <div class="menu-pills">
        <button
          type="button"
          :disabled="selectedNodeIds.length === 0"
          @click="
            emit('copy-selection');
            emit('close-menus');
          "
        >
          {{ t('menu.copy') }}
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length === 0 || isReadonly"
          @click="
            emit('cut-selection');
            emit('close-menus');
          "
        >
          {{ t('menu.cut') }}
        </button>
        <button
          type="button"
          :disabled="isReadonly"
          @click="
            emit('paste-clipboard');
            emit('close-menus');
          "
        >
          {{ t('menu.paste') }}
        </button>
      </div>
      <div class="menu-pills">
        <button type="button" :disabled="selectedNodeIds.length < 2 || isReadonly" @click="emit('align-nodes', 'left')">
          {{ t('menu.alignLeft') }}
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length < 2 || isReadonly"
          @click="emit('align-nodes', 'center-x')"
        >
          {{ t('menu.alignCenterX') }}
        </button>
        <button type="button" :disabled="selectedNodeIds.length < 2 || isReadonly" @click="emit('align-nodes', 'top')">
          {{ t('menu.alignTop') }}
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length < 3 || isReadonly"
          @click="emit('distribute-nodes', 'horizontal')"
        >
          {{ t('menu.distH') }}
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length < 3 || isReadonly"
          @click="emit('distribute-nodes', 'vertical')"
        >
          {{ t('menu.distV') }}
        </button>
      </div>
      <div class="menu-pills">
        <button
          type="button"
          :disabled="selectedNodeIds.length === 0 || isReadonly"
          @click="emit('rotate-nodes', 15, true)"
        >
          {{ t('menu.rotatePlus15') }}
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length === 0 || isReadonly"
          @click="emit('rotate-nodes', 0, false)"
        >
          {{ t('menu.rotateReset') }}
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length !== 1 || isReadonly"
          @click="
            emit('toggle-node-ports');
            emit('close-menus');
          "
        >
          {{ t('menu.togglePorts') }}
        </button>
      </div>
      <div class="menu-divider"></div>
      <div class="menu-section">
        {{ selectedEdgeIds.length ? t('menu.edgeStyleSel', { n: selectedEdgeIds.length }) : t('menu.edgeStyleAll') }}
      </div>
      <div class="menu-pills">
        <button
          type="button"
          :disabled="isReadonly"
          @click="
            emit('apply-edge-style', 'auto-curve');
            emit('close-menus');
          "
        >
          {{ t('edge.curve') }}
        </button>
        <button
          type="button"
          :disabled="isReadonly"
          @click="
            emit('apply-edge-style', 'straight');
            emit('close-menus');
          "
        >
          {{ t('edge.straight') }}
        </button>
        <button
          type="button"
          :disabled="isReadonly"
          @click="
            emit('apply-edge-style', 'orthogonal');
            emit('close-menus');
          "
        >
          {{ t('edge.orthogonal') }}
        </button>
        <button
          type="button"
          :disabled="isReadonly"
          @click="
            emit('apply-edge-style', 'sharp-polyline');
            emit('close-menus');
          "
        >
          {{ t('edge.sharp') }}
        </button>
      </div>
      <button type="button" class="menu-item" @click="emit('toggle-edge-anchor')">
        <span class="ic-label"><UiIcon name="target" /><span>{{ t('menu.edgeAnchor') }}</span></span>
        <span class="menu-hint">{{ edgeAnchorMode === 'edge' ? t('edge.anchorEdge') : t('edge.anchorCenter') }}</span>
      </button>
      <div class="menu-row" style="gap: 8px; padding-top: 4px">
        <span class="menu-label" style="white-space: nowrap">{{ t('menu.edgeWidthScale') }}</span>
        <input
          :value="edgeWidthScale"
          type="range"
          min="0.4"
          max="3.0"
          step="0.1"
          style="flex: 1; accent-color: #38bdf8; cursor: pointer"
          :title="t('menu.edgeWidthScaleTitle')"
          @input="emit('update:edgeWidthScale', Number(($event.target as HTMLInputElement).value))"
        />
        <button
          type="button"
          style="min-width: 40px; padding: 2px 6px; font-size: 11px"
          :title="t('menu.edgeWidthResetTitle')"
          @click="emit('update:edgeWidthScale', 1)"
        >
          {{ edgeWidthScale.toFixed(1) }}x
        </button>
      </div>
      <div class="menu-row" style="gap: 8px; padding-top: 4px">
        <span class="menu-label" style="white-space: nowrap">{{ t('menu.parallelGap') }}</span>
        <input
          :value="parallelGap"
          type="range"
          min="10"
          max="64"
          step="2"
          style="flex: 1; accent-color: #38bdf8; cursor: pointer"
          :title="t('menu.parallelGapTitle')"
          @input="emit('update:parallelGap', Number(($event.target as HTMLInputElement).value))"
        />
        <button
          type="button"
          style="min-width: 40px; padding: 2px 6px; font-size: 11px"
          :title="t('menu.parallelGapResetTitle')"
          @click="emit('update:parallelGap', 28)"
        >
          {{ parallelGap }}px
        </button>
      </div>
    </div>
  </div>

  <div class="menu-wrap">
    <button
      type="button"
      class="menu-trigger"
      :class="{ active: openMenu === 'analyze', accent: hasFlowAnim || analysisHighlightSize > 0 }"
      @click="emit('toggle-menu', 'analyze')"
    >
      <UiIcon name="activity" :size="13" /><span>{{ t('menu.analyze') }}</span>
    </button>
    <div v-if="openMenu === 'analyze'" class="menu-panel">
      <div class="menu-section">{{ t('menu.analyzeFlow') }}</div>
      <button
        v-if="!hasFlowAnim"
        type="button"
        class="menu-item accent-item"
        @click="
          emit('start-flow');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="play" /><span>{{ t('menu.startFlow') }}</span></span>
        <span class="menu-hint">{{ t('menu.startFlowHint') }}</span>
      </button>
      <button
        v-else
        type="button"
        class="menu-item warn-item"
        @click="
          emit('stop-flow');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="stop" /><span>{{ t('menu.stopFlow') }}</span></span>
      </button>
      <button
        type="button"
        class="menu-item"
        :class="{ 'accent-item': parallelReflowActive }"
        @click="
          emit('toggle-parallel-reflow');
          emit('close-menus');
        "
      >
        <span class="ic-label"
          ><UiIcon :name="parallelReflowActive ? 'stop' : 'play'" /><span>{{
            parallelReflowActive ? t('menu.parallelReflowStop') : t('menu.parallelReflowStart')
          }}</span></span
        >
        <span class="menu-hint">ping-pong</span>
      </button>
      <button
        type="button"
        class="menu-item"
        :disabled="selectedNodeIds.length === 0"
        @click="
          emit('run-nhop');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="search" /><span>{{ t('menu.nhop') }}</span></span>
        <span class="menu-hint">{{ t('menu.nhopHint') }}</span>
      </button>
      <button
        type="button"
        class="menu-item"
        :disabled="selectedNodeIds.length < 2"
        @click="
          emit('run-shortest-path');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="route" /><span>{{ t('menu.shortestPath') }}</span></span>
        <span class="menu-hint">{{ t('menu.shortestPathHint') }}</span>
      </button>
      <button
        v-if="analysisHighlightSize > 0"
        type="button"
        class="menu-item warn-item"
        @click="
          emit('clear-highlight');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="x" /><span>{{ t('menu.clearHighlight') }}</span></span>
      </button>
      <div class="menu-divider"></div>
      <div class="menu-section">{{ t('menu.microkernelSection') }}</div>
      <button
        type="button"
        class="menu-item"
        @click="
          emit('open-command-palette');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="sliders" /><span>{{ t('menu.cmdPalette') }}</span></span>
        <span class="menu-hint">⌘K</span>
      </button>
      <button
        type="button"
        class="menu-item"
        :class="{ 'accent-item': liveTelemetryActive }"
        @click="
          emit('toggle-live-telemetry');
          emit('close-menus');
        "
      >
        <span class="ic-label"
          ><UiIcon :name="liveTelemetryActive ? 'stop' : 'zap'" /><span>{{
            liveTelemetryActive ? t('menu.liveTelemetryStop') : t('menu.liveTelemetryStart')
          }}</span></span
        >
        <span class="menu-hint">{{
          liveTelemetryActive ? `v${liveTelemetryVersion}` : t('menu.liveTelemetryHint')
        }}</span>
      </button>
      <button
        type="button"
        class="menu-item"
        @click="
          emit('capture-diff-baseline');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="pin" /><span>{{ t('menu.diffBaseline') }}</span></span>
        <span class="menu-hint">{{ hasDiffBaseline ? t('menu.diffRecorded') : 'Diff' }}</span>
      </button>
      <button
        type="button"
        class="menu-item"
        :class="{ 'warn-item': diffActive }"
        :disabled="!hasDiffBaseline"
        @click="
          emit('toggle-diff-compare');
          emit('close-menus');
        "
      >
        <span class="ic-label"
          ><UiIcon :name="diffActive ? 'x' : 'diff'" /><span>{{
            diffActive ? t('menu.diffCompareStop') : t('menu.diffCompareStart')
          }}</span></span
        >
        <span class="menu-hint">{{ diffSummaryText || '+/~/-' }}</span>
      </button>
      <div class="menu-divider"></div>
      <div class="menu-section">{{ t('menu.advancedDemo') }}</div>
      <button
        type="button"
        class="menu-item"
        @click="
          emit('open-collab');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="users" /><span>{{ t('menu.collab') }}</span></span>
        <span class="menu-hint">CRDT</span>
      </button>
      <button
        type="button"
        class="menu-item"
        @click="
          emit('open-bench');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="activity" /><span>{{ t('menu.bench') }}</span></span>
        <span class="menu-hint">{{ t('menu.benchHint') }}</span>
      </button>
    </div>
  </div>
</template>
