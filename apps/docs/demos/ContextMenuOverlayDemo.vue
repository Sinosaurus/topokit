<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { ElementId, HitTarget, Point, TopoEngineInstance, ViewportState } from '@kaiyangjs/core';
import { computeMinimapProjection, minimapPointToCamera } from '@kaiyangjs/plugin-minimap';
import { TopoView } from '@kaiyangjs/vue';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

const { isDark, topoTheme, topoLocale, localizeDoc } = useDemoTheme();

const doc = localizeDoc(createItNetDemoDocument());
const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const canUndo = ref(false);
const canRedo = ref(false);
const viewport = ref<ViewportState>({ x: 0, y: 0, zoom: 1, lodLevel: 3 });
const docVersion = ref(0);
let seq = 1;

interface MenuAction {
  label: string;
  danger?: boolean;
  run: () => void;
}

const contextMenu = ref<{ x: number; y: number; title: string; actions: MenuAction[] } | null>(null);

const MINIMAP_W = 168;
const MINIMAP_H = 104;
const demoRootRef = ref<HTMLElement | null>(null);
const canvasSize = ref({ width: 760, height: 480 });
let resizeObserver: ResizeObserver | null = null;

onMounted(() => {
  const el = demoRootRef.value;
  if (!el) return;
  const updateSize = () => {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      canvasSize.value = { width: Math.round(rect.width), height: Math.round(rect.height) };
    }
  };
  updateSize();
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(el);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});

const minimapProj = computed(() => {
  void docVersion.value;
  const engine = engineRef.value;
  if (!engine) return null;
  const cur = engine.getDocument();
  const pos = cur.views[cur.activeView]?.positions ?? {};
  return computeMinimapProjection({
    minimapWidth: MINIMAP_W,
    minimapHeight: MINIMAP_H,
    canvasWidth: canvasSize.value.width,
    canvasHeight: canvasSize.value.height,
    camera: { tx: viewport.value.x, ty: viewport.value.y, zoom: viewport.value.zoom },
    nodes: cur.graph.nodes.map((n) => ({
      id: n.id,
      x: pos[n.id]?.[0] ?? 0,
      y: pos[n.id]?.[1] ?? 0,
    })),
  });
});

function onMinimapClick(e: MouseEvent) {
  const proj = minimapProj.value;
  if (!proj) return;
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const nextCam = minimapPointToCamera(
    { x: e.clientX - rect.left, y: e.clientY - rect.top },
    proj,
    canvasSize.value.width,
    canvasSize.value.height,
    viewport.value.zoom
  );
  topoRef.value?.setCamera(nextCam);
}

// 根据右键命中的对象类型，仅保留当前上下文支持的操作项
function onContextMenu(payload: { target: HitTarget; world: Point; screen: Point }) {
  const engine = engineRef.value;
  if (!engine) return;
  const { target, world, screen } = payload;

  if (target.kind === 'node' && target.id) {
    const node = engine.state.getNode(target.id);
    if (!node) return;
    const isPinned = Boolean(engine.getDocument().views[engine.state.activeView]?.pinned[target.id]);
    contextMenu.value = {
      x: screen.x,
      y: screen.y,
      title: `节点 · ${node.label ?? node.id}`,
      actions: [
        { label: '聚焦居中', run: () => topoRef.value?.focusNode(target.id!, 1.15) },
        {
          label: isPinned ? '取消钉住' : '硬钉位置 (Hard Pin)',
          run: () =>
            engine.execute('node.pin', {
              ids: [target.id!],
              pin: isPinned ? null : { kind: 'hard', source: 'user' },
            }),
        },
        {
          label: '删除节点（级联删边）',
          danger: true,
          run: () =>
            engine.execute('graph.applyPatch', {
              removeNodes: [target.id!],
              attrsMerge: 'shallow-merge',
              cascade: 'remove-edges',
            }),
        },
      ],
    };
    return;
  }

  if ((target.kind === 'edge' || target.kind === 'edge-label') && target.id) {
    contextMenu.value = {
      x: screen.x,
      y: screen.y,
      title: `连线 · ${target.id}`,
      actions: [
        {
          label: '设为 90° 正交折线',
          run: () =>
            engine.execute('edge.setRoute', { edgeId: target.id!, route: { mode: 'orthogonal', cornerRadius: 6 } }),
        },
        {
          label: '设为直线',
          run: () => engine.execute('edge.setRoute', { edgeId: target.id!, route: { mode: 'straight' } }),
        },
        {
          label: '恢复自动曲线',
          run: () => engine.execute('edge.setRoute', { edgeId: target.id!, route: { mode: 'auto-curve' } }),
        },
      ],
    };
    return;
  }

  if ((target.kind === 'group' || target.kind === 'group-header') && target.id) {
    const phase = engine.groups.getPhase(target.id).phase;
    contextMenu.value = {
      x: screen.x,
      y: screen.y,
      title: `分组 · ${engine.state.getGroup(target.id)?.label ?? target.id}`,
      actions: [
        {
          label: phase === 'collapsed' ? '展开分组' : '折叠分组',
          run: () =>
            engine.execute('group.toggle', {
              groupId: target.id!,
              state: phase === 'collapsed' ? 'expanded' : 'collapsed',
            }),
        },
        {
          label: '解散分组（保留成员）',
          danger: true,
          run: () => engine.execute('group.dissolve', { groupId: target.id!, keepChildren: true }),
        },
      ],
    };
    return;
  }

  // 空白画布右键
  contextMenu.value = {
    x: screen.x,
    y: screen.y,
    title: '画布操作',
    actions: [
      {
        label: '在此处新建服务器节点',
        run: () => {
          const id = `srv-ctx-${seq++}`;
          engine.transaction(`create:${id}`, (apply) => {
            apply({
              op: 'node.add',
              node: {
                id,
                type: 'device-card',
                label: `新建节点-${seq - 1}`,
                groupId: null,
                attrs: { deviceType: 'server', mgmtIp: `10.99.0.${seq}`, status: 'up', metrics: { cpu: 20 } },
              },
            });
            apply({
              op: 'position.set',
              view: engine.state.activeView,
              id,
              value: [Math.round(world.x), Math.round(world.y)],
            });
          });
        },
      },
      { label: '全局适配居中', run: () => topoRef.value?.fitView() },
    ],
  };
}

function runAction(action: MenuAction) {
  action.run();
  contextMenu.value = null;
}
</script>

<template>
  <div ref="demoRootRef" class="overlay-demo" @click="contextMenu = null">
    <TopoView
      :theme="topoTheme"
      :locale="topoLocale"
      ref="topoRef"
      :document="doc"
      :engine-options="{ domainPacks: [itNetPack] }"
      v-model:selection="selectedIds"
      @ready="(e) => (engineRef = e)"
      @change="() => docVersion++"
      @viewport-change="(vp) => (viewport = vp)"
      @history-change="
        (h) => {
          canUndo = h.canUndo;
          canRedo = h.canRedo;
        }
      "
      @contextmenu="onContextMenu"
    >
      <template #overlay="{ engine }">
        <!-- 左上角自定义悬浮工具栏 -->
        <div class="hud-toolbar" @click.stop>
          <button class="hud-btn" :disabled="!canUndo" @click="engine.history.undo()">撤销</button>
          <button class="hud-btn" :disabled="!canRedo" @click="engine.history.redo()">重做</button>
          <button class="hud-btn" @click="topoRef?.zoomToCenter(1.2)">+</button>
          <button class="hud-btn" @click="topoRef?.zoomToCenter(0.8)">-</button>
          <button class="hud-btn" @click="topoRef?.fitView()">居中</button>
          <span class="hud-zoom">{{ Math.round(viewport.zoom * 100) }}%</span>
        </div>

        <!-- 右下角 @kaiyangjs/plugin-minimap 实时缩略导航 -->
        <div v-if="minimapProj" class="minimap-box" @click.stop="onMinimapClick" title="点击缩略图快速跳转视口">
          <svg :width="MINIMAP_W" :height="MINIMAP_H">
            <rect
              v-for="n in minimapProj.nodes"
              :key="n.id"
              :x="n.rect.x"
              :y="n.rect.y"
              :width="n.rect.width"
              :height="n.rect.height"
              rx="2"
              :fill="isDark ? '#38bdf8' : '#2563eb'"
              :fill-opacity="isDark ? 0.78 : 0.72"
            />
            <rect
              :x="minimapProj.viewportRect.x"
              :y="minimapProj.viewportRect.y"
              :width="minimapProj.viewportRect.width"
              :height="minimapProj.viewportRect.height"
              :fill="isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(29, 78, 216, 0.12)'"
              :stroke="isDark ? '#38bdf8' : '#1d4ed8'"
              stroke-width="1.2"
            />
          </svg>
        </div>

        <!-- 上下文敏感右键菜单 -->
        <div
          v-if="contextMenu"
          class="ctx-menu"
          :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
          @click.stop
        >
          <div class="ctx-title">{{ contextMenu.title }}</div>
          <button
            v-for="act in contextMenu.actions"
            :key="act.label"
            class="ctx-item"
            :class="{ danger: act.danger }"
            @click="runAction(act)"
          >
            {{ act.label }}
          </button>
        </div>
      </template>
    </TopoView>
  </div>
</template>

<style scoped>
.overlay-demo {
  position: relative;
  height: 480px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.hud-toolbar {
  position: absolute;
  top: 12px;
  left: 12px;
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 6px 8px;
  border-radius: 8px;
  background: var(--tk-demo-popover-bg);
  border: 1px solid var(--tk-demo-btn-border);
  pointer-events: auto;
}
.hud-btn {
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  font-size: 12px;
  cursor: pointer;
}
.hud-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.hud-zoom {
  font-size: 11px;
  font-weight: 600;
  color: var(--tk-demo-accent-border);
  min-width: 38px;
  text-align: right;
}
.minimap-box {
  position: absolute;
  right: 12px;
  bottom: 12px;
  border-radius: 6px;
  background: var(--tk-demo-popover-bg);
  border: 1px solid var(--tk-demo-btn-border);
  box-shadow: var(--tk-demo-shadow);
  backdrop-filter: blur(6px);
  overflow: hidden;
  cursor: crosshair;
  pointer-events: auto;
}
.ctx-menu {
  position: absolute;
  z-index: 30;
  min-width: 176px;
  padding: 4px;
  border-radius: 6px;
  background: var(--tk-demo-bar-bg);
  border: 1px solid var(--tk-demo-btn-border);
  box-shadow: var(--tk-demo-shadow);
  pointer-events: auto;
}
.ctx-title {
  padding: 4px 8px;
  font-size: 11px;
  color: var(--tk-demo-muted);
  border-bottom: 1px solid var(--tk-demo-border);
  margin-bottom: 3px;
}
.ctx-item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 6px 8px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--tk-demo-text);
  font-size: 12px;
  cursor: pointer;
}
.ctx-item:hover {
  background: var(--tk-demo-btn-bg);
}
.ctx-item.danger {
  color: #f87171;
}
</style>
