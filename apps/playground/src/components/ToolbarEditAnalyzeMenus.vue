<script setup lang="ts">
import type { ElementId } from '@kaiyang/core';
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
          ><UiIcon :name="hiddenElementsCount > 0 ? 'eye-off' : 'eye'" /><span>节点 / 分组显隐管理</span></span
        >
        <span class="menu-hint">{{ hiddenElementsCount > 0 ? `${hiddenElementsCount} 隐藏` : '面板' }}</span>
      </button>
      <div class="menu-divider"></div>
      <div class="menu-section">剪贴板 · 对齐分布 · 旋转与端口</div>
      <div class="menu-pills">
        <button
          type="button"
          :disabled="selectedNodeIds.length === 0"
          @click="
            emit('copy-selection');
            emit('close-menus');
          "
        >
          复制 ⌘C
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length === 0 || isReadonly"
          @click="
            emit('cut-selection');
            emit('close-menus');
          "
        >
          剪切 ⌘X
        </button>
        <button
          type="button"
          :disabled="isReadonly"
          @click="
            emit('paste-clipboard');
            emit('close-menus');
          "
        >
          粘贴 ⌘V
        </button>
      </div>
      <div class="menu-pills">
        <button type="button" :disabled="selectedNodeIds.length < 2 || isReadonly" @click="emit('align-nodes', 'left')">
          左对齐
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length < 2 || isReadonly"
          @click="emit('align-nodes', 'center-x')"
        >
          水平居中
        </button>
        <button type="button" :disabled="selectedNodeIds.length < 2 || isReadonly" @click="emit('align-nodes', 'top')">
          顶对齐
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length < 3 || isReadonly"
          @click="emit('distribute-nodes', 'horizontal')"
        >
          水平等距
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length < 3 || isReadonly"
          @click="emit('distribute-nodes', 'vertical')"
        >
          垂直等距
        </button>
      </div>
      <div class="menu-pills">
        <button
          type="button"
          :disabled="selectedNodeIds.length === 0 || isReadonly"
          @click="emit('rotate-nodes', 15, true)"
        >
          旋转 +15°
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length === 0 || isReadonly"
          @click="emit('rotate-nodes', 0, false)"
        >
          角度归零
        </button>
        <button
          type="button"
          :disabled="selectedNodeIds.length !== 1 || isReadonly"
          @click="
            emit('toggle-node-ports');
            emit('close-menus');
          "
        >
          切换 2/4 端口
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
        <span class="menu-label" style="white-space: nowrap">全局线宽</span>
        <input
          :value="edgeWidthScale"
          type="range"
          min="0.4"
          max="3.0"
          step="0.1"
          style="flex: 1; accent-color: #38bdf8; cursor: pointer"
          title="按比例调节全图连线与箭头粗细"
          @input="emit('update:edgeWidthScale', Number(($event.target as HTMLInputElement).value))"
        />
        <button
          type="button"
          style="min-width: 40px; padding: 2px 6px; font-size: 11px"
          title="点击恢复默认 1.0x"
          @click="emit('update:edgeWidthScale', 1)"
        >
          {{ edgeWidthScale.toFixed(1) }}x
        </button>
      </div>
      <div class="menu-row" style="gap: 8px; padding-top: 4px">
        <span class="menu-label" style="white-space: nowrap">平行线间距</span>
        <input
          :value="parallelGap"
          type="range"
          min="10"
          max="64"
          step="2"
          style="flex: 1; accent-color: #38bdf8; cursor: pointer"
          title="调节同对节点多条平行连线的法向间距 (parallelGap)"
          @input="emit('update:parallelGap', Number(($event.target as HTMLInputElement).value))"
        />
        <button
          type="button"
          style="min-width: 40px; padding: 2px 6px; font-size: 11px"
          title="点击恢复默认 28px"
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
            parallelReflowActive ? '停止多线回流动画' : '多线并行箭头回流'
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
      <div class="menu-section">企业级微内核与实时监控</div>
      <button
        type="button"
        class="menu-item"
        @click="
          emit('open-command-palette');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="sliders" /><span>命令面板 (插件总线)</span></span>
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
            liveTelemetryActive ? '停止实时遥测 (2Hz)' : '模拟高频实时遥测 (2Hz)'
          }}</span></span
        >
        <span class="menu-hint">{{ liveTelemetryActive ? `v${liveTelemetryVersion}` : '零历史' }}</span>
      </button>
      <button
        type="button"
        class="menu-item"
        @click="
          emit('capture-diff-baseline');
          emit('close-menus');
        "
      >
        <span class="ic-label"><UiIcon name="pin" /><span>记录拓扑基线快照</span></span>
        <span class="menu-hint">{{ hasDiffBaseline ? '已记录' : 'Diff' }}</span>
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
            diffActive ? '清除拓扑 Diff 叠层' : '对比拓扑 Diff 差异'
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
