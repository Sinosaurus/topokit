<script setup lang="ts">
import { useDemoTheme } from './_theme-helper';
import { ref, shallowRef } from 'vue';
import {
  TOPO_PROTOCOL_VERSION,
  type ElementId,
  type PluginContextMenuContribution,
  type PluginValidationIssue,
  type TopoDocument,
  type TopoEngineInstance,
  type TopoPluginDefinition,
} from '@kaiyangjs/core';
import { TopoView } from '@kaiyangjs/vue';

const { topoTheme, topoLocale } = useDemoTheme();

const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const highlightedIds = shallowRef<ReadonlySet<ElementId> | undefined>(undefined);
const issues = ref<PluginValidationIssue[]>([]);
const logs = ref<string[]>(['插件已就绪：已注入自定义图标、P0 光环绘制层、命令、校验器与右键菜单项']);
const menuState = ref<{
  x: number;
  y: number;
  targetId?: ElementId;
  items: PluginContextMenuContribution[];
} | null>(null);

function appendLog(msg: string) {
  logs.value = [msg, ...logs.value].slice(0, 4);
}

// 1. 定义一个完整覆盖 6 大扩展点的自定义微内核插件
const slaAuditPlugin: TopoPluginDefinition<void, { getP0Nodes(): ElementId[] }> = {
  name: 'demo:sla-audit-plugin',
  version: '1.0.0',
  enforce: 'normal',
  setup(ctx) {
    // 扩展点 A：注册自定义矢量图标
    ctx.icons.register({
      name: 'k8s-pod',
      viewBox: 24,
      svgPath: 'M12 2L20.5 7v10L12 22L3.5 17V7L12 2ZM12 7v10M7.5 9.5L16.5 14.5M16.5 9.5L7.5 14.5',
    });

    // 扩展点 B：注册自定义节点模板
    ctx.templates.registerNode({
      type: 'sla-service',
      size: { width: 184, height: 64 },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 8,
          fill: { token: 'color.node.surface' },
          stroke: { token: 'color.node.border' },
          strokeWidth: 1.5,
        },
        {
          kind: 'icon',
          id: 'ico',
          box: { x: 10, y: 12, w: 22, h: 22 },
          icon: 'k8s-pod',
          tint: { token: 'color.accent' },
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 40, y: 10, w: -10, h: 16 },
          text: { bind: 'label', fallback: 'Service' },
          font: { token: 'font.node.title' },
          color: { token: 'color.text.primary' },
          maxLines: 1,
          overflow: 'ellipsis',
        },
        {
          kind: 'text',
          id: 'sub',
          box: { x: 40, y: 30, w: -10, h: 14 },
          text: { bind: 'attrs.slaTier', fallback: 'P2' },
          font: { token: 'font.node.caption' },
          color: { token: 'color.text.secondary' },
          maxLines: 1,
          overflow: 'ellipsis',
        },
      ],
    });

    // 扩展点 C：注入自定义 Canvas 绘制层（为 P0 核心节点绘制外围 SLA 徽章与光环）
    ctx.renderLayers.register({
      id: 'demo:p0-halo-layer',
      stage: 'afterNodes',
      order: 10,
      render(rawCtx, frame) {
        const c = rawCtx as CanvasRenderingContext2D;
        const eng = ctx.getEngine<TopoEngineInstance>();
        if (!eng) return;
        const curDoc = eng.getDocument();
        const positions = frame.nodePositions ?? curDoc.views[curDoc.activeView]?.positions ?? {};
        for (const n of curDoc.graph.nodes) {
          if (n.attrs.slaTier !== 'P0') continue;
          if (frame.excludeNodeIds?.has(n.id)) continue;
          if (frame.onlyNodeIds && !frame.onlyNodeIds.has(n.id)) continue;
          const pos = positions[n.id];
          if (!pos) continue;
          const [cx, cy] = pos;
          c.save();
          c.strokeStyle = 'rgba(245, 158, 11, 0.75)';
          c.lineWidth = 1.6;
          c.setLineDash([5, 3]);
          c.strokeRect(cx - 98, cy - 38, 196, 76);
          c.fillStyle = '#f59e0b';
          c.fillRect(cx - 96, cy - 46, 52, 16);
          c.fillStyle = '#0f172a';
          c.font = '700 10px system-ui, sans-serif';
          c.fillText('SLA · P0', cx - 91, cy - 35);
          c.restore();
        }
      },
    });

    // 扩展点 D：注册插件命令
    ctx.commands.register<void, ElementId[]>({
      id: 'audit.highlightP0',
      label: '高亮全部 P0 核心节点',
      handler: () => {
        const eng = ctx.getEngine<TopoEngineInstance>();
        if (!eng) return [];
        const p0Ids = eng
          .getDocument()
          .graph.nodes.filter((n) => n.attrs.slaTier === 'P0')
          .map((n) => n.id);
        highlightedIds.value = new Set(p0Ids);
        appendLog(`执行插件命令 audit.highlightP0：命中 ${p0Ids.join(', ')}`);
        return p0Ids;
      },
    });

    // 扩展点 E：注册业务规范校验器（检测 P0 节点是否具备 >=2 条冗余连线）
    ctx.validators.register('p0-redundancy-check', (doc) => {
      const result: PluginValidationIssue[] = [];
      for (const n of doc.graph.nodes) {
        if (n.attrs.slaTier !== 'P0') continue;
        const degree = doc.graph.edges.filter((e) => e.source === n.id || e.target === n.id).length;
        if (degree < 2) {
          result.push({
            code: 'SLA_SINGLE_LINK',
            elementId: n.id,
            severity: 'warning',
            message: `P0 核心节点「${n.label}」仅有 ${degree} 条链路，存在单点风险`,
          });
        }
      }
      return result;
    });

    // 扩展点 F：向右键菜单注入节点上下文操作
    ctx.contextMenu.register({
      id: 'audit.promote-p0',
      target: 'node',
      label: '设为 P0 核心等级（插件扩展）',
      order: 1,
      run(menuCtx) {
        const eng = ctx.getEngine<TopoEngineInstance>();
        if (!eng || !menuCtx.targetId) return;
        const curNode = eng.state.getNode(menuCtx.targetId);
        if (!curNode) return;
        eng.transaction(`plugin:set-p0:${menuCtx.targetId}`, (apply) => {
          apply({
            op: 'node.update',
            id: menuCtx.targetId!,
            patch: { attrs: { ...curNode.attrs, slaTier: 'P0' } },
          });
        });
        appendLog(`右键插件菜单：已将 ${curNode.label} 提升为 P0 核心节点`);
      },
    });

    return {
      getP0Nodes: () =>
        ctx
          .getEngine<TopoEngineInstance>()
          ?.getDocument()
          .graph.nodes.filter((n) => n.attrs.slaTier === 'P0')
          .map((n) => n.id) ?? [],
    };
  },
};

const doc: TopoDocument = {
  protocolVersion: TOPO_PROTOCOL_VERSION,
  id: 'doc-plugin-dev',
  meta: {
    title: '微内核插件开发演示',
    createdAt: '2026-12-13T00:00:00Z',
    updatedAt: '2026-12-13T00:00:00Z',
    domainPacks: [],
    revision: 1,
  },
  graph: {
    attrsPolicy: 'collab',
    nodes: [
      { id: 'gateway', type: 'sla-service', label: '统一流量网关', groupId: null, attrs: { slaTier: 'P0' } },
      { id: 'order', type: 'sla-service', label: '订单交易服务', groupId: null, attrs: { slaTier: 'P0' } },
      { id: 'pay-db', type: 'sla-service', label: '清结算主库', groupId: null, attrs: { slaTier: 'P0' } },
      { id: 'notify', type: 'sla-service', label: '异步通知服务', groupId: null, attrs: { slaTier: 'P2' } },
    ],
    edges: [
      { id: 'e1', type: 'default-edge', source: 'gateway', target: 'order', directed: true, label: 'gRPC', attrs: {} },
      {
        id: 'e2',
        type: 'default-edge',
        source: 'order',
        target: 'pay-db',
        directed: true,
        label: 'TLS-SQL',
        attrs: {},
      },
      { id: 'e3', type: 'default-edge', source: 'order', target: 'notify', directed: true, label: 'MQ', attrs: {} },
    ],
  },
  groups: [],
  zoneDimensions: [],
  activeView: '__none__',
  views: {
    __none__: {
      viewKey: '__none__',
      positions: {
        gateway: [170, 180],
        order: [430, 180],
        'pay-db': [700, 120],
        notify: [700, 260],
      },
      pinned: {},
      edgeRoutes: {},
      layoutSpec: {
        root: { algorithm: 'dagre' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 120,
          stability: 0.85,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      layoutSeed: 42,
      settings: {
        crossZoneGroup: 'fragment',
        zoneDropPolicy: 'clamp',
        autoPinOnDrag: true,
        snapToGrid: true,
        gridSize: 10,
        maxParallelEdges: 6,
      },
    },
  },
  styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
  theme: { themeId: 'dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
};

function runPluginHighlightCommand() {
  engineRef.value?.plugins.executeCommand('audit.highlightP0');
}

function runPluginValidators() {
  const engine = engineRef.value;
  if (!engine) return;
  const list = engine.plugins.runValidators(engine.getDocument());
  issues.value = list;
  const badIds = list.map((i) => i.elementId).filter((id): id is ElementId => Boolean(id));
  highlightedIds.value = badIds.length > 0 ? new Set(badIds) : undefined;
  appendLog(`运行校验器：发现 ${list.length} 项单点风险告警`);
}

function clearHighlight() {
  highlightedIds.value = undefined;
  issues.value = [];
}

function onContextMenu(payload: { target: { kind: string; id: ElementId | null }; screen: { x: number; y: number } }) {
  const engine = engineRef.value;
  if (!engine || payload.target.kind !== 'node' || !payload.target.id) {
    menuState.value = null;
    return;
  }
  const items = engine.plugins.getContextMenuItems({
    kind: 'node',
    targetId: payload.target.id,
    selectedNodeIds: selectedIds.value,
    selectedEdgeIds: [],
  });
  if (items.length === 0) {
    menuState.value = null;
    return;
  }
  menuState.value = { x: payload.screen.x, y: payload.screen.y, targetId: payload.target.id, items };
}

function triggerPluginMenu(item: PluginContextMenuContribution) {
  if (!menuState.value) return;
  item.run({
    kind: 'node',
    targetId: menuState.value.targetId,
    selectedNodeIds: selectedIds.value,
    selectedEdgeIds: [],
  });
  menuState.value = null;
}
</script>

<template>
  <div class="plugin-demo" @click="menuState = null">
    <div class="bar">
      <button class="demo-btn accent" @click="runPluginHighlightCommand">执行插件命令：高亮 P0 节点</button>
      <button class="demo-btn" @click="runPluginValidators">运行插件校验器（检查冗余链路）</button>
      <button v-if="highlightedIds" class="demo-btn" @click="clearHighlight">清除高亮</button>
      <span class="hint">提示：右键任意节点可唤出插件注入的菜单项</span>
    </div>
    <div class="stage">
      <TopoView
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ plugins: [slaAuditPlugin] }"
        :highlighted-ids="highlightedIds"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
        @contextmenu="onContextMenu"
      />
      <div v-if="menuState" class="ctx-menu" :style="{ left: `${menuState.x}px`, top: `${menuState.y}px` }" @click.stop>
        <button v-for="item in menuState.items" :key="item.id" class="ctx-item" @click="triggerPluginMenu(item)">
          {{ item.label }}
        </button>
      </div>
    </div>
    <div class="console">
      <div v-if="issues.length" class="issue-list">
        <div v-for="it in issues" :key="`${it.code}-${it.elementId}`" class="issue-row">
          [{{ it.code }}] {{ it.message }}
        </div>
      </div>
      <div v-for="(line, i) in logs" :key="i" class="log-row">{{ line }}</div>
    </div>
  </div>
</template>

<style scoped>
.plugin-demo {
  display: flex;
  flex-direction: column;
  height: 520px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.demo-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.demo-btn.accent {
  border-color: #f59e0b;
  background: #b45309;
  color: var(--tk-demo-accent-text);
}
.hint {
  font-size: 11px;
  color: var(--tk-demo-muted);
  margin-left: auto;
}
.stage {
  position: relative;
  flex: 1;
  min-height: 0;
}
.ctx-menu {
  position: absolute;
  z-index: 30;
  min-width: 180px;
  padding: 4px;
  border-radius: 6px;
  background: var(--tk-demo-bar-bg);
  border: 1px solid var(--tk-demo-btn-border);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
}
.ctx-item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 6px 10px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--tk-demo-text);
  font-size: 12px;
  cursor: pointer;
}
.ctx-item:hover {
  background: var(--tk-demo-btn-bg);
  color: #38bdf8;
}
.console {
  padding: 6px 12px;
  background: var(--tk-demo-bar-bg);
  border-top: 1px solid var(--tk-demo-border);
  font-size: 11px;
  line-height: 1.5;
  max-height: 92px;
  overflow-y: auto;
}
.issue-row {
  color: #fbbf24;
}
.log-row {
  color: var(--tk-demo-muted);
}
</style>
