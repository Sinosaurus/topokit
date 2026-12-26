<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView, type EdgeCreatePayload } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-group-advanced',
  title: '分组标题排版、包围盒绑定与分组连线',
  groups: [
    {
      id: 'grp-left-v',
      parentId: null,
      label: '左侧竖排核心交换域自动换行',
      type: 'default-group',
      attrs: {
        titleStyle: { position: 'left', writingMode: 'vertical-lr', wrap: true, fontSize: 12 },
        badges: [
          {
            id: 'g-adv-ha',
            text: '核心域',
            anchor: 'top-left',
            placement: 'outside',
            margin: 2,
            shape: 'pill',
            fill: '#0284C7',
            stroke: '#38BDF8',
            strokeWidth: 1.2,
            fontSize: 10,
            paddingX: 7,
          },
        ],
      },
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
    {
      id: 'grp-right-v',
      parentId: null,
      label: '右侧竖排应用服务区',
      type: 'default-group',
      attrs: {
        titleStyle: { position: 'right', writingMode: 'vertical-lr', wrap: true, fontSize: 12 },
        badges: [
          {
            id: 'g-adv-app',
            text: 'SLA 99.99%',
            anchor: 'top-right',
            placement: 'outside',
            margin: 2,
            shape: 'rounded',
            fill: '#059669',
            stroke: '#34D399',
            strokeWidth: 1.2,
            fontSize: 10,
            paddingX: 6,
          },
        ],
      },
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
  ],
  nodes: [
    {
      id: 'ga-sw-1',
      type: 'device-card',
      label: '核心交换机-A',
      groupId: 'grp-left-v',
      attrs: { deviceType: 'switch', ip: '10.80.0.1', status: 'up', cpu: 42 },
    },
    {
      id: 'ga-fw-1',
      type: 'device-card',
      label: '安全网关-B',
      groupId: 'grp-left-v',
      attrs: { deviceType: 'firewall', ip: '10.80.0.2', status: 'up', cpu: 36 },
    },
    {
      id: 'ga-app-1',
      type: 'device-card',
      label: '业务网关-1',
      groupId: 'grp-right-v',
      attrs: { deviceType: 'server', ip: '10.80.1.10', status: 'up', cpu: 58 },
    },
    {
      id: 'ga-free-1',
      type: 'device-card',
      label: '外部游离节点',
      groupId: null,
      attrs: { deviceType: 'router', ip: '10.80.9.1', status: 'degraded', cpu: 66 },
    },
  ],
  edges: [
    {
      id: 'e-adv-gg',
      type: 'logical-link',
      source: 'grp-left-v',
      target: 'grp-right-v',
      label: '分组 ↔ 分组',
      directed: true,
      attrs: {},
    },
    {
      id: 'e-adv-gn',
      type: 'logical-link',
      source: 'grp-right-v',
      target: 'ga-free-1',
      label: '分组 ↔ 节点',
      directed: true,
      attrs: {},
    },
    {
      id: 'e-adv-ng',
      type: 'physical-link',
      source: 'ga-free-1',
      target: 'ga-fw-1',
      label: '节点 ↔ 组内节点',
      directed: true,
      attrs: {},
    },
  ],
  positions: {
    'ga-sw-1': [190, 140],
    'ga-fw-1': [190, 265],
    'ga-app-1': [590, 180],
    'ga-free-1': [410, 385],
  },
});

const topoRef = shallowRef<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const titlePos = ref<'top' | 'bottom' | 'left' | 'right'>('left');
const drillDownGroupId = ref<ElementId | null>(null);
const log = ref('悬停分组边框可拖拽四向连接点创建分组连线；选中分组后可使用顶部悬浮条一键按包围盒绑定或解绑成员');

function setLeftTitlePos(pos: 'top' | 'bottom' | 'left' | 'right') {
  const engine = engineRef.value;
  if (!engine) return;
  titlePos.value = pos;
  const grp = engine.state.getGroup('grp-left-v');
  if (!grp) return;
  const writingMode = pos === 'left' || pos === 'right' ? 'vertical-lr' : 'horizontal-tb';
  engine.transaction('group:title-style', (apply) => {
    apply({
      op: 'group.update',
      id: 'grp-left-v',
      patch: {
        attrs: {
          ...grp.attrs,
          titleStyle: { position: pos, writingMode, wrap: true, fontSize: 12 },
        },
      },
    });
  });
  log.value = `已切换左侧分组标题方位：position=${pos} · writingMode=${writingMode}`;
}

function toggleDrillDown() {
  if (drillDownGroupId.value) {
    topoRef.value?.exitDrillDown();
    log.value = '已退出分组下钻视图，返回全局拓扑';
  } else {
    topoRef.value?.drillDownGroup('grp-left-v');
    log.value = '已进入「左侧竖排核心交换域」下钻视图，自动保留跨组连线的外部代理端点';
  }
}

function onEdgeCreate(payload: EdgeCreatePayload) {
  log.value = `[@edge-create] 新建连线 ${payload.sourceNodeId} → ${payload.targetNodeId}（id=${payload.edge.id}）`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <span class="grp">左侧分组标题方位</span>
      <button class="demo-btn" :class="{ active: titlePos === 'top' }" @click="setLeftTitlePos('top')">上方 top</button>
      <button class="demo-btn" :class="{ active: titlePos === 'bottom' }" @click="setLeftTitlePos('bottom')">
        下方 bottom
      </button>
      <button class="demo-btn" :class="{ active: titlePos === 'left' }" @click="setLeftTitlePos('left')">
        左侧竖排 left
      </button>
      <button class="demo-btn" :class="{ active: titlePos === 'right' }" @click="setLeftTitlePos('right')">
        右侧竖排 right
      </button>

      <span class="grp">下钻视图</span>
      <button class="demo-btn" :class="{ active: Boolean(drillDownGroupId) }" @click="toggleDrillDown">
        {{ drillDownGroupId ? '退出下钻视图' : '下钻左侧分组' }}
      </button>
    </div>

    <div class="tip-bar">{{ log }}</div>

    <div class="stage">
      <TopoView
        ref="topoRef"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :connectable="true"
        :show-group-bind-toolbar="true"
        v-model:selection="selectedIds"
        v-model:drill-down-group-id="drillDownGroupId"
        @ready="(e) => (engineRef = e)"
        @edge-create="onEdgeCreate"
      />
    </div>
  </div>
</template>

<style scoped>
.demo-box {
  display: flex;
  flex-direction: column;
  height: 490px;
  border: 1px solid var(--tk-demo-border);
  border-radius: 8px;
  overflow: hidden;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.grp {
  font-size: 11px;
  font-weight: 600;
  color: var(--tk-demo-muted);
  margin-left: 6px;
}
.demo-btn {
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid var(--tk-demo-btn-border);
  background: var(--tk-demo-btn-bg);
  color: var(--tk-demo-text);
  cursor: pointer;
  font-size: 12px;
}
.demo-btn:hover {
  border-color: #38bdf8;
}
.demo-btn.active {
  background: #0284c7;
  border-color: #38bdf8;
  color: var(--tk-demo-accent-text);
}
.tip-bar {
  padding: 6px 12px;
  background: var(--tk-demo-bar-bg);
  border-top: 1px solid var(--tk-demo-border);
  font-size: 12px;
  color: #38bdf8;
  font-family: ui-monospace, SFMono-Regular, monospace;
}
.stage {
  flex: 1;
  min-height: 0;
}
</style>
