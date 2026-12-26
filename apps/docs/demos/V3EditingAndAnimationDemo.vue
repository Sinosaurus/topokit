<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ElementId } from '@kaiyangjs/core';
import { TopoView, type EdgeAnimationConfig } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale } = useDemoTheme();

const doc = createDemoDoc({
  id: 'demo-v3-editing-and-animation',
  title: '编辑增强、端口、分组排版与多线箭头回流',
  groups: [
    {
      id: 'grp-edge',
      parentId: null,
      type: 'default-group',
      label: '安全接入区（竖排标题自动换行）',
      attrs: {
        titleStyle: { position: 'left', writingMode: 'vertical-lr', wrap: true },
        childrenCount: 2,
        markCount: 1,
        statusIcons: ['shield', 'warning'],
        badges: [{ id: 'grp-badge-1', text: 'DMZ', anchor: 'top-right', fill: '#0ea5e9', textColor: '#fff' }],
      },
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'session' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
  ],
  nodes: [
    {
      id: 'gw-1',
      type: 'device-card',
      label: '边界网关',
      groupId: 'grp-edge',
      rotation: 0,
      ports: [
        { id: 'p-right-1', side: 'right', offset: 0.32, label: 'GE0/1' },
        { id: 'p-right-2', side: 'right', offset: 0.68, label: 'GE0/2' },
      ],
      attrs: {
        deviceType: 'router',
        ip: '10.1.0.1',
        status: 'up',
        childrenCount: 4,
        statusIcons: ['lock', 'sync'],
      },
    },
    {
      id: 'fw-1',
      type: 'device-card',
      label: '安全防火墙',
      groupId: 'grp-edge',
      rotation: -8,
      ports: [
        { id: 'p-left-1', side: 'left', offset: 0.32 },
        { id: 'p-left-2', side: 'left', offset: 0.68 },
        { id: 'p-right', side: 'right', offset: 0.5 },
      ],
      attrs: {
        deviceType: 'firewall',
        ip: '10.1.0.2',
        status: 'warn',
        markCount: 3,
        statusColors: ['#f59e0b', '#10b981'],
      },
    },
    {
      id: 'core-1',
      type: 'device-card',
      label: '核心交换机',
      groupId: null,
      rotation: 12,
      ports: [
        { id: 'p-left', side: 'left', offset: 0.5 },
        { id: 'p-right-1', side: 'right', offset: 0.35 },
        { id: 'p-right-2', side: 'right', offset: 0.65 },
      ],
      attrs: { deviceType: 'switch', ip: '10.2.0.1', status: 'up', childrenCount: 12 },
    },
    {
      id: 'app-1',
      type: 'device-card',
      label: '业务节点 A',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.2.1.11', status: 'up' },
    },
    {
      id: 'app-2',
      type: 'device-card',
      label: '业务节点 B',
      groupId: null,
      attrs: { deviceType: 'server', ip: '10.2.1.12', status: 'up' },
    },
  ],
  edges: [
    {
      id: 'e-p1',
      type: 'physical-link',
      source: 'gw-1',
      target: 'fw-1',
      sourcePort: 'p-right-1',
      targetPort: 'p-left-1',
      directed: true,
      label: '主干 10G',
      attrs: { sourceLabel: 'GE0/1', targetLabel: 'Eth1', secondaryLabel: '延迟 1.1ms' },
    },
    {
      id: 'e-p2',
      type: 'physical-link',
      source: 'gw-1',
      target: 'fw-1',
      sourcePort: 'p-right-2',
      targetPort: 'p-left-2',
      directed: true,
      label: '备线 10G',
      attrs: { sourceLabel: 'GE0/2', targetLabel: 'Eth2' },
    },
    {
      id: 'e-core',
      type: 'physical-link',
      source: 'fw-1',
      target: 'core-1',
      sourcePort: 'p-right',
      targetPort: 'p-left',
      directed: true,
      label: '清洗回注',
      attrs: { sourceLabel: 'Trust', targetLabel: 'Up0' },
    },
    {
      id: 'e-a1',
      type: 'physical-link',
      source: 'core-1',
      target: 'app-1',
      sourcePort: 'p-right-1',
      directed: true,
      label: '主业务',
      attrs: {},
    },
    {
      id: 'e-a2',
      type: 'physical-link',
      source: 'core-1',
      target: 'app-2',
      sourcePort: 'p-right-2',
      directed: true,
      label: '灾备业务',
      attrs: {},
    },
  ],
  positions: {
    'gw-1': [110, 140],
    'fw-1': [340, 210],
    'core-1': [590, 175],
    'app-1': [830, 110],
    'app-2': [860, 255],
  },
});

const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const selection = ref<readonly ElementId[]>(['app-1', 'app-2']);
const parallelGap = ref(32);
const reflowEnabled = ref(true);
const log = ref('已开启多条连线并发箭头回流（ping-pong），可尝试框选对齐、旋转、复制粘贴或拖动节点至分组内绑定。');

const edgeAnimations = computed<Readonly<Record<ElementId, EdgeAnimationConfig>> | null>(() => {
  if (!reflowEnabled.value) return null;
  return {
    'e-p1': { effect: 'arrow-flow', direction: 'ping-pong', color: '#38bdf8', packetCount: 2, order: 1 },
    'e-p2': { effect: 'arrow-flow', direction: 'ping-pong', color: '#f59e0b', packetCount: 2, order: 2 },
    'e-core': { effect: 'arrow-flow', direction: 'round-trip', color: '#10b981', packetCount: 2, order: 3 },
  };
});

function alignLeft() {
  topoRef.value?.alignNodes('left');
  log.value = '已执行左对齐（node.align）';
}

function distributeVertical() {
  topoRef.value?.distributeNodes('vertical');
  log.value = '已执行垂直等距分布（node.distribute）';
}

function rotateSelected(deg: number, relative: boolean) {
  topoRef.value?.rotateNodes(deg, undefined, relative);
  log.value = relative ? `已将选中节点顺时针旋转 ${deg}°` : '已将选中节点旋转角归零';
}

function togglePorts() {
  const id = selection.value[0] ?? 'core-1';
  const node = topoRef.value?.engine?.state.getNode(id);
  const count = node?.ports?.length ?? 0;
  const next =
    count >= 4
      ? [
          { id: 'p-left', side: 'left' as const, offset: 0.5 },
          { id: 'p-right', side: 'right' as const, offset: 0.5 },
        ]
      : [
          { id: 'p-top', side: 'top' as const, offset: 0.5 },
          { id: 'p-right', side: 'right' as const, offset: 0.5 },
          { id: 'p-bottom', side: 'bottom' as const, offset: 0.5 },
          { id: 'p-left', side: 'left' as const, offset: 0.5 },
        ];
  topoRef.value?.setNodePorts(id, next);
  log.value = `已将节点 ${id} 端口更新为 ${next.length} 个（node.setPorts）`;
}

function copyAndPaste() {
  const copied = topoRef.value?.copy();
  const pasted = copied ? topoRef.value?.paste() : false;
  log.value = pasted ? '跨会话剪贴板已复制并粘贴选中元素' : '请先选中至少一个节点或分组';
}

function bindByBounds() {
  const res = topoRef.value?.bindGroupByBounds('grp-edge', 'sync');
  log.value = `包围盒归属同步：绑定 ${res?.added.length ?? 0} 个、解绑 ${res?.removed.length ?? 0} 个`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn" @click="alignLeft">左对齐</button>
      <button class="demo-btn" @click="distributeVertical">垂直等距</button>
      <button class="demo-btn" @click="rotateSelected(15, true)">旋转 +15°</button>
      <button class="demo-btn" @click="rotateSelected(0, false)">旋转归零</button>
      <button class="demo-btn" @click="togglePorts">切换 2/4 端口</button>
      <button class="demo-btn" @click="copyAndPaste">复制并粘贴</button>
      <button class="demo-btn" @click="bindByBounds">包围盒绑定分组</button>
      <span class="sep" />
      <label class="gap-ctrl">
        平行边间距 {{ parallelGap }}px
        <input v-model.number="parallelGap" type="range" min="12" max="60" step="2" />
      </label>
      <button class="demo-btn" :class="{ active: reflowEnabled }" @click="reflowEnabled = !reflowEnabled">
        {{ reflowEnabled ? '停止并发回流' : '开启多线箭头回流' }}
      </button>
    </div>

    <div class="tip-bar">{{ log }}</div>

    <div class="stage">
      <TopoView
        ref="topoRef"
        v-model:selection="selection"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :parallel-gap="parallelGap"
        :edge-animations="edgeAnimations"
        :show-group-bind-toolbar="true"
        :excludes="[]"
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
  gap: 6px;
  align-items: center;
  padding: 8px 12px;
  background: var(--tk-demo-bar-bg);
}
.sep {
  width: 1px;
  height: 16px;
  background: var(--tk-demo-border);
  margin: 0 2px;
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
.demo-btn:hover {
  border-color: #38bdf8;
}
.demo-btn.active {
  background: #0284c7;
  border-color: #38bdf8;
  color: var(--tk-demo-accent-text);
}
.gap-ctrl {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--tk-demo-text);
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
