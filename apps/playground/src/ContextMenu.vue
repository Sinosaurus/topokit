<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import type { BuiltinLocaleId } from '@kaiyang/core';
import { createPlaygroundI18n } from './i18n';
import UiIcon, { type UiIconName } from './UiIcon.vue';
import type { ContextMenuState } from './types';

export type { ContextMenuGroupOption, ContextMenuKind, ContextMenuState } from './types';

function resolvePluginIcon(id: string, explicit?: UiIconName): UiIconName {
  if (explicit) return explicit;
  if (id.includes('Alarm') || id.includes('live')) return 'zap';
  if (id.includes('NHop') || id.includes('path')) return 'compass';
  if (id.includes('Baseline') || id.includes('diff')) return 'diff';
  return 'sparkle';
}

export interface ContextMenuActionPayload {
  action: string;
  value?: string | number;
}

const props = defineProps<{
  state: ContextMenuState;
  light: boolean;
  locale?: BuiltinLocaleId;
}>();

const ctxI18n = createPlaygroundI18n(props.locale ?? 'zh-CN');
watch(
  () => props.locale,
  (next) => {
    if (next) ctxI18n.setLocale(next);
  }
);
function t(key: string): string {
  void props.locale;
  return ctxI18n.t(key);
}

const emit = defineEmits<{
  (e: 'action', payload: ContextMenuActionPayload): void;
  (e: 'close'): void;
  (e: 'reopen', ev: MouseEvent): void;
}>();

const NODE_FILL_SWATCHES = [
  { label: '默认深蓝', value: '#172134' },
  { label: '青蓝', value: '#0c4a6e' },
  { label: '翡翠绿', value: '#064e3b' },
  { label: '琥珀金', value: '#78350f' },
  { label: '告警红', value: '#7f1d1d' },
  { label: '紫罗兰', value: '#4c1d95' },
  { label: '浅灰白', value: '#f8fafc' },
];

const STROKE_SWATCHES = [
  { label: '天蓝', value: '#38bdf8' },
  { label: '翡翠', value: '#34d399' },
  { label: '琥珀', value: '#fbbf24' },
  { label: '玫瑰红', value: '#f43f5e' },
  { label: '紫色', value: '#a78bfa' },
  { label: '青灰', value: '#94a3b8' },
  { label: '橙色', value: '#fb923c' },
];

const GROUP_THEME_SWATCHES = [
  { label: '天蓝', fill: 'rgba(56, 189, 248, 0.12)', stroke: '#38bdf8' },
  { label: '翡翠', fill: 'rgba(52, 211, 153, 0.12)', stroke: '#34d399' },
  { label: '琥珀', fill: 'rgba(251, 191, 36, 0.13)', stroke: '#fbbf24' },
  { label: '玫瑰', fill: 'rgba(244, 63, 94, 0.12)', stroke: '#f43f5e' },
  { label: '紫罗兰', fill: 'rgba(167, 139, 250, 0.13)', stroke: '#a78bfa' },
  { label: '中性灰', fill: 'rgba(148, 163, 184, 0.10)', stroke: '#64748b' },
];

const enabledPluginItems = computed(() => (props.state.pluginItems ?? []).filter((item) => !item.disabled));

const hasNativeActions = computed(() => {
  if (props.state.kind === 'edge') return !props.state.readonly;
  return true;
});

const hasAnyAction = computed(() => hasNativeActions.value || enabledPluginItems.value.length > 0);

const menuStyle = computed(() => {
  const estW = 248;
  const pluginCount = enabledPluginItems.value.length;
  const pluginExtra = pluginCount * 30 + (pluginCount ? 34 : 0);
  const baseH = props.state.readonly
    ? props.state.kind === 'edge'
      ? 48
      : 120
    : props.state.kind === 'node'
      ? 520
      : props.state.kind === 'edge'
        ? 470
        : props.state.kind === 'group'
          ? 410
          : 320;
  const rawH = baseH + pluginExtra;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const maxH = Math.max(180, vh - 20);
  const estH = Math.min(rawH, maxH);
  const left = Math.max(8, Math.min(props.state.clientX, vw - estW - 8));
  const top = Math.max(10, Math.min(props.state.clientY, vh - estH - 10));
  return {
    left: `${left}px`,
    top: `${top}px`,
    maxHeight: `${maxH}px`,
  };
});

function trigger(action: string, value?: string | number) {
  emit('action', { action, value });
  emit('close');
}

function onGlobalKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.state.visible) {
    e.preventDefault();
    e.stopPropagation();
    emit('close');
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeyDown, true);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeyDown, true);
});
</script>

<template>
  <div
    v-if="state.visible && hasAnyAction"
    class="ctx-backdrop"
    @pointerdown.self="emit('close')"
    @contextmenu.prevent="emit('reopen', $event)"
  >
    <div class="ctx-menu" :class="{ 'is-light': light }" :style="menuStyle" @contextmenu.prevent>
      <!-- 标题头 -->
      <div class="ctx-header">
        <span class="ctx-badge">
          {{
            state.kind === 'node'
              ? state.selectedNodeCount > 1
                ? `${t('ctx.node')} (${state.selectedNodeCount})`
                : t('ctx.node')
              : state.kind === 'edge'
                ? t('ctx.edge')
                : state.kind === 'group'
                  ? t('ctx.group')
                  : t('ctx.canvas')
          }}
        </span>
        <strong class="ctx-title">{{ state.targetLabel }}</strong>
      </div>

      <!-- 1. 节点右键菜单（仅保留当前可用操作） -->
      <template v-if="state.kind === 'node'">
        <template v-if="!state.readonly">
          <div class="ctx-section-label">快捷样式</div>
          <div class="swatch-row" title="填充色">
            <span class="swatch-tag">填充</span>
            <button
              v-for="sw in NODE_FILL_SWATCHES"
              :key="sw.value"
              type="button"
              class="swatch-dot"
              :title="sw.label"
              :style="{ background: sw.value }"
              @click="trigger('node.fill', sw.value)"
            ></button>
          </div>
          <div class="swatch-row" title="边框色">
            <span class="swatch-tag">边框</span>
            <button
              v-for="sw in STROKE_SWATCHES"
              :key="sw.value"
              type="button"
              class="swatch-dot"
              :title="sw.label"
              :style="{ background: sw.value }"
              @click="trigger('node.stroke', sw.value)"
            ></button>
          </div>
          <div class="pill-row">
            <span class="swatch-tag">线宽</span>
            <button type="button" class="mini-pill" @click="trigger('node.strokeWidth', 1.5)">细</button>
            <button type="button" class="mini-pill" @click="trigger('node.strokeWidth', 2.6)">中</button>
            <button type="button" class="mini-pill" @click="trigger('node.strokeWidth', 4)">粗</button>
          </div>

          <div class="ctx-divider"></div>

          <button type="button" class="ctx-item" @click="trigger('node.rename')">
            <span class="ctx-item-main"><UiIcon name="edit" /><span>{{ t('ctx.renameNode') }}</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('node.togglePin')">
            <span class="ctx-item-main"
              ><UiIcon :name="state.isPinned ? 'unlock' : 'pin'" /><span>{{
                state.isPinned ? t('ctx.unpinNode') : t('ctx.pinNode')
              }}</span></span
            >
          </button>
          <button type="button" class="ctx-item" @click="trigger('node.duplicate')">
            <span class="ctx-item-main"><UiIcon name="copy" /><span>{{ t('ctx.duplicateNode') }}</span></span>
          </button>
        </template>

        <button type="button" class="ctx-item" @click="trigger('node.nhop')">
          <span class="ctx-item-main"><UiIcon name="search" /><span>{{ t('ctx.nhop') }}</span></span>
        </button>

        <template v-if="!state.readonly">
          <button type="button" class="ctx-item" @click="trigger('node.toggleFlowHighlight')">
            <span class="ctx-item-main"
              ><UiIcon name="sparkle" /><span>{{
                state.isFlowHighlighted ? t('ctx.flowOff') : t('ctx.flowOn')
              }}</span></span
            >
          </button>
          <button type="button" class="ctx-item" @click="trigger('node.toggleFixedLod')">
            <span class="ctx-item-main"
              ><UiIcon :name="state.isFixedLod ? 'unlock' : 'lock'" /><span>{{
                state.isFixedLod ? t('ctx.fixedLodOff') : t('ctx.fixedLodOn')
              }}</span></span
            >
          </button>
        </template>

        <button type="button" class="ctx-item" @click="trigger('node.startFlow')">
          <span class="ctx-item-main"><UiIcon name="play" /><span>{{ t('ctx.startFlow') }}</span></span>
        </button>

        <!-- 多选对齐与分布（仅编辑态且多选 ≥2 节点时显示） -->
        <template v-if="!state.readonly && state.selectedNodeCount >= 2">
          <div class="ctx-divider"></div>
          <div class="ctx-section-label">对齐与分布 (PPT)</div>
          <div class="align-grid">
            <button type="button" class="mini-pill" title="左对齐" @click="trigger('node.align', 'left')">⫷ 左</button>
            <button type="button" class="mini-pill" title="水平居中" @click="trigger('node.align', 'center-x')">
              ⫶ 居中
            </button>
            <button type="button" class="mini-pill" title="右对齐" @click="trigger('node.align', 'right')">⫸ 右</button>
            <button type="button" class="mini-pill" title="顶对齐" @click="trigger('node.align', 'top')">⊤ 顶</button>
            <button type="button" class="mini-pill" title="垂直居中" @click="trigger('node.align', 'center-y')">
              ⋯ 居中
            </button>
            <button type="button" class="mini-pill" title="底对齐" @click="trigger('node.align', 'bottom')">
              ⊥ 底
            </button>
          </div>
          <div v-if="state.selectedNodeCount >= 3" class="pill-row">
            <button type="button" class="mini-pill flex-1" @click="trigger('node.distribute', 'h')">⇔ 水平等距</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('node.distribute', 'v')">⇕ 垂直等距</button>
          </div>
          <div class="ctx-section-label">框选局部布局</div>
          <div class="pill-row wrap">
            <button type="button" class="mini-pill flex-1" @click="trigger('node.subLayout', 'dagre')">分层</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('node.subLayout', 'grid')">网格</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('node.subLayout', 'circular')">环形</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('node.incrementalLayout')">增量</button>
          </div>
        </template>

        <template v-if="!state.readonly">
          <div class="ctx-divider"></div>
          <div class="ctx-section-label">分组管理</div>
          <button v-if="state.hasGroup" type="button" class="ctx-item" @click="trigger('node.detachGroup')">
            <span class="ctx-item-main"><UiIcon name="folder-minus" /><span>{{ t('ctx.detachGroup') }}</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('node.createGroup')">
            <span class="ctx-item-main"><UiIcon name="folder-plus" /><span>{{ t('ctx.createGroup') }}</span></span>
          </button>
          <div v-if="state.availableGroups.length > 0" class="ctx-submenu-wrap">
            <div class="ctx-item has-sub">
              <span class="ctx-item-main"><UiIcon name="folder" /><span>{{ t('ctx.moveToGroup') }}</span></span>
              <span class="sub-arrow">▸</span>
            </div>
            <div class="ctx-submenu" :class="{ 'is-light': light }">
              <button
                v-for="g in state.availableGroups"
                :key="g.id"
                type="button"
                class="ctx-item"
                @click="trigger('node.moveToGroup', g.id)"
              >
                <span>{{ g.label }}</span>
              </button>
            </div>
          </div>

          <div class="ctx-section-label">图层层级</div>
          <div class="pill-row wrap">
            <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'front')">置顶</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'forward')">上一级</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'backward')">
              下一级
            </button>
            <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'back')">置底</button>
          </div>
          <div class="ctx-divider"></div>
          <button type="button" class="ctx-item" @click="trigger('node.resetSize')">
            <span class="ctx-item-main"><UiIcon name="fit" /><span>{{ t('ctx.resetSize') }}</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('style.reset')">
            <span class="ctx-item-main"><UiIcon name="reset" /><span>{{ t('ctx.resetStyle') }}</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('node.hide')">
            <span class="ctx-item-main"
              ><UiIcon name="eye-off" /><span>{{
                state.selectedNodeCount > 1 ? `隐藏选中节点 (${state.selectedNodeCount})` : '隐藏节点'
              }}</span></span
            >
          </button>
          <button type="button" class="ctx-item danger" @click="trigger('node.delete')">
            <span class="ctx-item-main"><UiIcon name="trash" /><span>{{ t('ctx.deleteNode') }}</span></span>
          </button>
        </template>
      </template>

      <!-- 2. 连线右键菜单（仅编辑态显示连线编辑项） -->
      <template v-else-if="state.kind === 'edge' && !state.readonly">
        <div class="ctx-section-label">路由线型</div>
        <div class="pill-row wrap">
          <button
            type="button"
            class="mini-pill"
            :class="{ active: state.edgeMode === 'auto-curve' }"
            @click="trigger('edge.mode', 'auto-curve')"
          >
            曲线
          </button>
          <button
            type="button"
            class="mini-pill"
            :class="{ active: state.edgeMode === 'straight' }"
            @click="trigger('edge.mode', 'straight')"
          >
            直线
          </button>
          <button
            type="button"
            class="mini-pill"
            :class="{ active: state.edgeMode === 'orthogonal' }"
            @click="trigger('edge.mode', 'orthogonal')"
          >
            90°正交
          </button>
          <button
            type="button"
            class="mini-pill"
            :class="{ active: state.edgeMode === 'sharp-polyline' }"
            @click="trigger('edge.mode', 'sharp-polyline')"
          >
            硬折线
          </button>
        </div>

        <div class="ctx-section-label">颜色 / 粗细 / 虚线 / 箭头</div>
        <div class="swatch-row">
          <span class="swatch-tag">颜色</span>
          <button
            v-for="sw in STROKE_SWATCHES"
            :key="sw.value"
            type="button"
            class="swatch-dot"
            :title="sw.label"
            :style="{ background: sw.value }"
            @click="trigger('edge.color', sw.value)"
          ></button>
        </div>
        <div class="pill-row wrap">
          <span class="swatch-tag">粗细</span>
          <button type="button" class="mini-pill" title="0.6px" @click="trigger('edge.width', 0.6)">极细</button>
          <button type="button" class="mini-pill" title="1.0px" @click="trigger('edge.width', 1)">细</button>
          <button type="button" class="mini-pill" title="1.5px" @click="trigger('edge.width', 1.5)">标准</button>
          <button type="button" class="mini-pill" title="2.4px" @click="trigger('edge.width', 2.4)">中</button>
          <button type="button" class="mini-pill" title="3.6px" @click="trigger('edge.width', 3.6)">粗</button>
        </div>
        <div class="pill-row">
          <span class="swatch-tag">线样</span>
          <button type="button" class="mini-pill" @click="trigger('edge.dash', '')">实线</button>
          <button type="button" class="mini-pill" @click="trigger('edge.dash', '8 5')">虚线</button>
          <button type="button" class="mini-pill" @click="trigger('edge.dash', '2 4')">点线</button>
        </div>
        <div class="pill-row">
          <span class="swatch-tag">箭头</span>
          <button type="button" class="mini-pill" @click="trigger('edge.arrow', 'single')">单向 →</button>
          <button type="button" class="mini-pill" @click="trigger('edge.arrow', 'both')">双向 ↔</button>
          <button type="button" class="mini-pill" @click="trigger('edge.arrow', 'none')">无</button>
        </div>
        <div class="pill-row">
          <span class="swatch-tag">端点</span>
          <button
            type="button"
            class="mini-pill flex-1"
            :class="{ active: state.edgeAnchorMode === 'edge' }"
            @click="trigger('edge.anchorMode', 'edge')"
          >
            边缘出发
          </button>
          <button
            type="button"
            class="mini-pill flex-1"
            :class="{ active: state.edgeAnchorMode === 'center' }"
            @click="trigger('edge.anchorMode', 'center')"
          >
            中心出发
          </button>
        </div>

        <div class="ctx-divider"></div>
        <button type="button" class="ctx-item" @click="trigger('edge.toggleFlowHighlight')">
          <span class="ctx-item-main"
            ><UiIcon name="sparkle" /><span>{{
              state.isFlowHighlighted ? '取消特殊加粗流转线' : '设为特殊加粗流转线'
            }}</span></span
          >
        </button>
        <button type="button" class="ctx-item" @click="trigger('edge.rename')">
          <span class="ctx-item-main"><UiIcon name="edit" /><span>修改链路标签…</span></span>
        </button>
        <button type="button" class="ctx-item" @click="trigger('edge.addBend')">
          <span class="ctx-item-main"><UiIcon name="plus" /><span>在此处添加拐点</span></span>
        </button>
        <button type="button" class="ctx-item" @click="trigger('edge.resetRoute')">
          <span class="ctx-item-main"><UiIcon name="reset" /><span>重置连线路径与端点</span></span>
        </button>
        <button type="button" class="ctx-item" @click="trigger('style.reset')">
          <span class="ctx-item-main"><UiIcon name="palette" /><span>重置连线样式</span></span>
        </button>
        <div class="ctx-section-label">图层层级</div>
        <div class="pill-row wrap">
          <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'front')">置顶</button>
          <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'forward')">上一级</button>
          <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'backward')">下一级</button>
          <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'back')">置底</button>
        </div>
        <div class="ctx-divider"></div>
        <button type="button" class="ctx-item danger" @click="trigger('edge.delete')">
          <span class="ctx-item-main"><UiIcon name="trash" /><span>{{ t('ctx.deleteEdge') }}</span></span>
        </button>
      </template>

      <!-- 3. 分组右键菜单 -->
      <template v-else-if="state.kind === 'group'">
        <template v-if="!state.readonly">
          <div class="ctx-section-label">分组主题配色</div>
          <div class="swatch-row">
            <span class="swatch-tag">配色</span>
            <button
              v-for="sw in GROUP_THEME_SWATCHES"
              :key="sw.stroke"
              type="button"
              class="swatch-dot"
              :title="sw.label"
              :style="{ background: sw.stroke }"
              @click="trigger('group.theme', `${sw.fill}|${sw.stroke}`)"
            ></button>
          </div>

          <div class="ctx-divider"></div>
          <button type="button" class="ctx-item" @click="trigger('group.rename')">
            <span class="ctx-item-main"><UiIcon name="edit" /><span>{{ t('ctx.renameGroup') }}</span></span>
          </button>
        </template>

        <button type="button" class="ctx-item" @click="trigger('group.drillDown')">
          <span class="ctx-item-main"><UiIcon name="search" /><span>进入分组下钻视图</span></span>
        </button>
        <button type="button" class="ctx-item" @click="trigger('group.toggleCollapse')">
          <span class="ctx-item-main"
            ><UiIcon :name="state.isGroupCollapsed ? 'folder-plus' : 'folder-minus'" /><span>{{
              state.isGroupCollapsed ? t('ctx.expandGroup') : t('ctx.collapseGroup')
            }}</span></span
          >
        </button>

        <template v-if="!state.readonly">
          <div class="ctx-section-label">图层层级</div>
          <div class="pill-row wrap">
            <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'front')">置顶</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'forward')">上一级</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'backward')">
              下一级
            </button>
            <button type="button" class="mini-pill flex-1" @click="trigger('element.zOrder', 'back')">置底</button>
          </div>
          <template v-if="!state.isGroupCollapsed">
            <div class="ctx-section-label">包围盒成员绑定</div>
            <div class="pill-row wrap">
              <button
                type="button"
                class="mini-pill flex-1"
                title="将当前包围盒内的节点绑定到该分组"
                @click="trigger('group.bindByBounds', 'bind')"
              >
                按包围盒绑定
              </button>
              <button
                type="button"
                class="mini-pill flex-1"
                title="按包围盒同步成员（盒内绑定、盒外解绑）"
                @click="trigger('group.bindByBounds', 'sync')"
              >
                同步包围盒
              </button>
              <button
                type="button"
                class="mini-pill flex-1"
                title="解绑该分组内的全部成员"
                @click="trigger('group.unbindAll')"
              >
                解绑全部
              </button>
            </div>
          </template>
          <div class="ctx-section-label">组内自动排版</div>
          <div class="pill-row">
            <button type="button" class="mini-pill flex-1" @click="trigger('group.layout', 'dagre')">分层</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('group.layout', 'grid')">网格</button>
            <button type="button" class="mini-pill flex-1" @click="trigger('group.layout', 'circular')">环形</button>
          </div>

          <div class="ctx-divider"></div>
          <button v-if="state.hasParentGroup" type="button" class="ctx-item" @click="trigger('group.detachParent')">
            <span class="ctx-item-main"><UiIcon name="folder-minus" /><span>移出父分组</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('group.resetSize')">
            <span class="ctx-item-main"><UiIcon name="fit" /><span>{{ t('ctx.resetSize') }}</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('style.reset')">
            <span class="ctx-item-main"><UiIcon name="reset" /><span>重置分组样式</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('group.hide')">
            <span class="ctx-item-main"><UiIcon name="eye-off" /><span>隐藏分组</span></span>
          </button>
          <button type="button" class="ctx-item danger" @click="trigger('group.dissolve')">
            <span class="ctx-item-main"><UiIcon name="ungroup" /><span>解散分组（保留成员）</span></span>
          </button>
        </template>
      </template>

      <!-- 4. 画布空白处右键菜单 -->
      <template v-else-if="state.kind === 'canvas'">
        <template v-if="!state.readonly">
          <button type="button" class="ctx-item" @click="trigger('canvas.addNode')">
            <span class="ctx-item-main"><UiIcon name="plus" /><span>{{ t('ctx.addNodeHere') }}</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('canvas.addGroup')">
            <span class="ctx-item-main"><UiIcon name="folder-plus" /><span>{{ t('ctx.addGroupHere') }}</span></span>
          </button>
          <button type="button" class="ctx-item" @click="trigger('canvas.incrementalLayout')">
            <span class="ctx-item-main"><UiIcon name="sparkle" /><span>{{ t('menu.layoutIncremental') }}</span></span>
          </button>
        </template>

        <button type="button" class="ctx-item" @click="trigger('canvas.selectAll')">
          <span class="ctx-item-main"
            ><UiIcon name="check" /><span>{{
              props.locale === 'en-US' ? 'Select All Visible Nodes' : '全选可见节点'
            }}</span></span
          >
        </button>
        <button type="button" class="ctx-item" @click="trigger('canvas.fitView')">
          <span class="ctx-item-main"><UiIcon name="fit" /><span>{{ t('ctx.fitView') }}</span></span>
        </button>
        <button
          v-if="!state.readonly && state.hiddenCount > 0"
          type="button"
          class="ctx-item"
          @click="trigger('canvas.showAllHidden')"
        >
          <span class="ctx-item-main"
            ><UiIcon name="eye" /><span>显示全部隐藏元素 ({{ state.hiddenCount }})</span></span
          >
        </button>

        <template v-if="!state.readonly && (state.canUndo || state.canRedo)">
          <div class="ctx-divider"></div>
          <button v-if="state.canUndo" type="button" class="ctx-item" @click="trigger('canvas.undo')">
            <span class="ctx-item-main"><UiIcon name="undo" /><span>{{ t('ctx.undo') }}</span></span>
            <span class="ctx-kbd">⌘Z</span>
          </button>
          <button v-if="state.canRedo" type="button" class="ctx-item" @click="trigger('canvas.redo')">
            <span class="ctx-item-main"><UiIcon name="redo" /><span>{{ t('ctx.redo') }}</span></span>
            <span class="ctx-kbd">⇧⌘Z</span>
          </button>
        </template>

        <template v-if="!state.readonly">
          <div class="ctx-divider"></div>
          <button type="button" class="ctx-item" @click="trigger('canvas.toggleGridSnap')">
            <span class="ctx-item-main"
              ><UiIcon :name="state.snapToGrid ? 'check' : 'square'" /><span>{{
                state.snapToGrid ? '网格吸附：已开启' : '网格吸附：已关闭'
              }}</span></span
            >
          </button>
        </template>
      </template>

      <!-- 微内核插件动态注入菜单项（仅显示当前可用项） -->
      <template v-if="enabledPluginItems.length > 0">
        <div v-if="hasNativeActions" class="ctx-divider"></div>
        <div class="ctx-section-label">插件扩展</div>
        <button
          v-for="pItem in enabledPluginItems"
          :key="pItem.id"
          type="button"
          class="ctx-item"
          @click="trigger('plugin.menu', pItem.id)"
        >
          <span class="ctx-item-main"
            ><UiIcon :name="resolvePluginIcon(pItem.id, pItem.icon)" /><span>{{ pItem.label }}</span></span
          >
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ctx-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
}
.ctx-menu {
  position: fixed;
  width: 248px;
  padding: 6px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.96);
  border: 1px solid rgba(56, 189, 248, 0.35);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5);
  color: #e2e8f0;
  font-size: 12px;
  backdrop-filter: blur(10px);
  user-select: none;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.ctx-menu.is-light {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(148, 163, 184, 0.45);
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.16);
  color: #0f172a;
}
.ctx-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px 6px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
  margin-bottom: 4px;
}
.ctx-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(56, 189, 248, 0.18);
  color: #38bdf8;
  font-size: 10.5px;
  font-weight: 600;
}
.is-light .ctx-badge {
  background: rgba(2, 132, 199, 0.12);
  color: #0284c7;
}
.ctx-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}
.ctx-section-label {
  padding: 4px 6px 2px;
  font-size: 10.5px;
  opacity: 0.65;
  font-weight: 600;
}
.ctx-divider {
  height: 1px;
  margin: 5px 4px;
  background: rgba(148, 163, 184, 0.2);
}
.ctx-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.ctx-item-main {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.ctx-item-main :deep(.ui-icon) {
  opacity: 0.8;
}
.ctx-item:hover {
  background: rgba(56, 189, 248, 0.18);
}
.ctx-item:hover .ctx-item-main :deep(.ui-icon) {
  opacity: 1;
}
.is-light .ctx-item:hover {
  background: rgba(2, 132, 199, 0.1);
}
.ctx-item.danger {
  color: #f87171;
}
.is-light .ctx-item.danger {
  color: #dc2626;
}
.ctx-kbd {
  font-size: 10.5px;
  opacity: 0.55;
}
.swatch-row,
.pill-row {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 6px;
}
.pill-row.wrap {
  flex-wrap: wrap;
}
.swatch-tag {
  width: 28px;
  flex-shrink: 0;
  font-size: 10.5px;
  opacity: 0.72;
}
.swatch-dot {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  padding: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.35);
  cursor: pointer;
  transition: transform 0.1s ease;
}
.is-light .swatch-dot {
  border-color: rgba(15, 23, 42, 0.25);
}
.swatch-dot:hover {
  transform: scale(1.18);
}
.mini-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 22px;
  padding: 0 7px;
  border-radius: 5px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(30, 41, 59, 0.75);
  color: inherit;
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}
.is-light .mini-pill {
  background: #f8fafc;
}
.mini-pill:hover {
  border-color: #38bdf8;
  color: #38bdf8;
}
.mini-pill.active {
  border-color: #38bdf8;
  background: rgba(56, 189, 248, 0.2);
  color: #38bdf8;
  font-weight: 600;
}
.mini-pill.flex-1 {
  flex: 1;
}
.align-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 3px 6px;
}
.ctx-submenu-wrap {
  position: relative;
}
.ctx-submenu {
  display: none;
  position: absolute;
  left: 100%;
  top: -4px;
  margin-left: 4px;
  min-width: 168px;
  max-height: 240px;
  overflow-y: auto;
  padding: 5px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.98);
  border: 1px solid rgba(56, 189, 248, 0.35);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
}
.ctx-submenu.is-light {
  background: #ffffff;
  border-color: rgba(148, 163, 184, 0.45);
}
.ctx-submenu-wrap:hover .ctx-submenu {
  display: block;
}
.sub-arrow {
  opacity: 0.65;
}
</style>
