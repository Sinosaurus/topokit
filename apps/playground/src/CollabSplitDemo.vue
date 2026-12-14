<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import UiIcon from './UiIcon.vue';
import {
  serializeDocumentCanonical,
  type BuiltinLocaleId,
  type CollabStatus,
  type Disposable,
  type ElementId,
  type PresenceState,
  type TopoEngineInstance,
} from '@nova-cbb/topo-core';
import {
  InMemoryCollabHub,
  YjsCollabAdapter,
  attachCollabToEngine,
  type CollabRole,
} from '@nova-cbb/topo-collab-yjs';
import { createItNetDemoDocument, itNetPack } from '@nova-cbb/topo-preset-itnet';
import { TopoView, type RendererPreference } from '@nova-cbb/topo-vue';

interface TopoViewExposed {
  fitView?: () => void;
  getSceneMetrics?: () => {
    canvasWidth: number;
    canvasHeight: number;
    camera: { tx: number; ty: number; zoom: number };
    positions: Record<string, [number, number]>;
  } | null;
}

const props = defineProps<{
  theme: 'ops-dark' | 'light';
  renderer: RendererPreference;
  locale: BuiltinLocaleId;
}>();

const emit = defineEmits<{
  (e: 'exit'): void;
}>();

const engineOptions = { domainPacks: [itNetPack] };
const seedDoc = createItNetDemoDocument();

const hub = new InMemoryCollabHub();
const conflictPolicy = ref<'soft-lock' | 'hard-lock'>('soft-lock');
const bobRole = ref<CollabRole>('editor');

const aliceViewRef = ref<TopoViewExposed | null>(null);
const bobViewRef = ref<TopoViewExposed | null>(null);

const aliceEngine = shallowRef<TopoEngineInstance | null>(null);
const bobEngine = shallowRef<TopoEngineInstance | null>(null);

const aliceAdapter = shallowRef<YjsCollabAdapter | null>(null);
const bobAdapter = shallowRef<YjsCollabAdapter | null>(null);

const aliceSel = shallowRef<readonly ElementId[]>([]);
const bobSel = shallowRef<readonly ElementId[]>([]);

const aliceStatus = ref<CollabStatus>('offline');
const bobStatus = ref<CollabStatus>('offline');
const aliceOffline = ref(false);
const bobOffline = ref(false);

const alicePresenceMap = shallowRef<ReadonlyMap<string, PresenceState>>(new Map());
const bobPresenceMap = shallowRef<ReadonlyMap<string, PresenceState>>(new Map());

const syncTick = ref(0);
const leaseNow = ref(Date.now());
const eventLogs = ref<Array<{ id: number; time: string; level: 'info' | 'warn' | 'error'; text: string }>>([]);

let logSeq = 1;
let nodeSeq = 1;
let leaseTimer = 0;
let dragPreviewTimer = 0;
const disposables: Disposable[] = [];

function pushLog(level: 'info' | 'warn' | 'error', text: string) {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  eventLogs.value = [{ id: logSeq++, time, level, text }, ...eventLogs.value.slice(0, 24)];
}

function createSafeEngineBinding(
  who: string,
  engine: TopoEngineInstance,
  adapter: YjsCollabAdapter
): Disposable {
  // 包装 pushLocal 以捕获硬锁 / Viewer RBAC 拒绝并在画布层自动恢复权威状态
  const origPush = adapter.pushLocal.bind(adapter);
  adapter.pushLocal = cs => {
    try {
      origPush(cs);
      syncTick.value += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushLog('error', `[${who}] 操作被拒绝：${msg}`);
      // 将本地引擎回滚到 CRDT 权威快照，避免视觉漂移
      engine.load(adapter.getDocumentSnapshot());
      syncTick.value += 1;
    }
  };
  return attachCollabToEngine(engine, adapter);
}

async function initPeer(side: 'alice' | 'bob', engine: TopoEngineInstance) {
  const isAlice = side === 'alice';
  const clientId = isAlice ? 'client-alice' : 'client-bob';
  const user = isAlice
    ? { id: 'u-alice', name: 'Alice', color: '#38BDF8' }
    : { id: 'u-bob', name: 'Bob', color: '#34D399' };

  const adapter = new YjsCollabAdapter({
    clientId,
    user,
    transport: hub.createTransport(clientId),
    role: isAlice ? 'editor' : bobRole.value,
    conflictPolicy: conflictPolicy.value,
    presenceThrottleMs: 50,
    onIntegrityIssue: issue => {
      pushLog('warn', `[自愈:${user.name}] ${issue.kind} -> ${issue.ids.join(', ')}`);
    },
  });

  if (isAlice) {
    aliceEngine.value = engine;
    aliceAdapter.value = adapter;
  } else {
    bobEngine.value = engine;
    bobAdapter.value = adapter;
  }

  disposables.push(
    adapter.onStatus(s => {
      if (isAlice) aliceStatus.value = s;
      else bobStatus.value = s;
    }),
    adapter.presence.onChange(() => {
      if (isAlice) alicePresenceMap.value = adapter.presence.getAll();
      else bobPresenceMap.value = adapter.presence.getAll();
      syncTick.value += 1;
    }),
    adapter.onRemote(() => {
      syncTick.value += 1;
    })
  );

  // Alice 作为首个接入者注入初始拓扑文档，Bob 拉取权威合并文档
  const merged = await adapter.connect(isAlice ? seedDoc : null);
  engine.load(merged);
  const bind = createSafeEngineBinding(user.name, engine, adapter);
  disposables.push(bind, adapter);

  if (isAlice) alicePresenceMap.value = adapter.presence.getAll();
  else bobPresenceMap.value = adapter.presence.getAll();

  syncTick.value += 1;
  window.setTimeout(() => {
    if (isAlice) aliceViewRef.value?.fitView?.();
    else bobViewRef.value?.fitView?.();
  }, 30);
  pushLog('info', `${user.name} 已接入协同房间（${adapter.status}）`);
}

function onAliceReady(engine: TopoEngineInstance) {
  void initPeer('alice', engine);
}

function onBobReady(engine: TopoEngineInstance) {
  void initPeer('bob', engine);
}

watch(conflictPolicy, next => {
  if (aliceAdapter.value) aliceAdapter.value.conflictPolicy = next;
  if (bobAdapter.value) bobAdapter.value.conflictPolicy = next;
  pushLog('info', `冲突策略切换为 ${next === 'hard-lock' ? '硬锁 (hard-lock · 5s租约)' : '软锁 (soft-lock · 仅提示)'}`);
});

watch(aliceSel, ids => {
  aliceAdapter.value?.presence.setLocal({ selection: [...ids] });
});

watch(bobSel, ids => {
  bobAdapter.value?.presence.setLocal({ selection: [...ids] });
});

// 角色切换：重建 Bob 适配器以演示 viewer RBAC 拦截
async function handleToggleBobRole() {
  const nextRole: CollabRole = bobRole.value === 'editor' ? 'viewer' : 'editor';
  bobRole.value = nextRole;
  const eng = bobEngine.value;
  const oldAdapter = bobAdapter.value;
  if (!eng || !oldAdapter) return;
  oldAdapter.dispose();
  await initPeer('bob', eng);
  pushLog('warn', `Bob 权限已切换为 ${nextRole.toUpperCase()}`);
}

function handleCanvasPointerMove(side: 'alice' | 'bob', e: PointerEvent) {
  const view = side === 'alice' ? aliceViewRef.value : bobViewRef.value;
  const adapter = side === 'alice' ? aliceAdapter.value : bobAdapter.value;
  const metrics = view?.getSceneMetrics?.();
  if (!metrics || !adapter) return;
  const el = e.currentTarget as HTMLElement;
  const rect = el.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const wx = (sx - metrics.camera.tx) / metrics.camera.zoom;
  const wy = (sy - metrics.camera.ty) / metrics.camera.zoom;
  adapter.presence.setLocal({ cursor: { x: wx, y: wy } });
}

function handleCanvasPointerLeave(side: 'alice' | 'bob') {
  const adapter = side === 'alice' ? aliceAdapter.value : bobAdapter.value;
  adapter?.presence.setLocal({ cursor: null });
}

function handleAcquireLease(side: 'alice' | 'bob') {
  const ids = side === 'alice' ? aliceSel.value : bobSel.value;
  const adapter = side === 'alice' ? aliceAdapter.value : bobAdapter.value;
  const who = side === 'alice' ? 'Alice' : 'Bob';
  if (!adapter || ids.length === 0) {
    pushLog('warn', `[${who}] 请先选中至少 1 个节点再申请硬锁租约`);
    return;
  }
  const ok = adapter.presence.acquireLease(ids, 5000);
  if (ok) {
    pushLog('info', `[${who}] 已获取 ${ids.join(', ')} 的 5s 硬锁租约`);
  } else {
    pushLog('error', `[${who}] 租约申请失败：目标节点已被对方锁定`);
  }
  syncTick.value += 1;
}

function handleReleaseLease(side: 'alice' | 'bob') {
  const adapter = side === 'alice' ? aliceAdapter.value : bobAdapter.value;
  const who = side === 'alice' ? 'Alice' : 'Bob';
  adapter?.presence.releaseLease();
  adapter?.presence.setLocal({ dragging: [], draggingPreview: undefined });
  pushLog('info', `[${who}] 已释放本地锁与软锁提示`);
  syncTick.value += 1;
}

function handleSimulateDragPreview(side: 'alice' | 'bob') {
  const ids = side === 'alice' ? aliceSel.value : bobSel.value;
  const view = side === 'alice' ? aliceViewRef.value : bobViewRef.value;
  const adapter = side === 'alice' ? aliceAdapter.value : bobAdapter.value;
  const who = side === 'alice' ? 'Alice' : 'Bob';
  const metrics = view?.getSceneMetrics?.();
  if (!adapter || !metrics) return;

  const targetId = ids[0] ?? Object.keys(metrics.positions)[0];
  if (!targetId) return;
  const basePos = metrics.positions[targetId];
  if (!basePos) return;

  window.clearInterval(dragPreviewTimer);
  adapter.presence.setLocal({ dragging: [targetId] });
  let step = 0;
  pushLog('info', `[${who}] 开始拖拽预览 ${targetId}（仅走 Presence 20Hz 通道，零文档污染）`);

  dragPreviewTimer = window.setInterval(() => {
    step += 1;
    if (step > 18) {
      window.clearInterval(dragPreviewTimer);
      adapter.presence.setLocal({ dragging: [], draggingPreview: undefined });
      adapter.presence.flushLocal();
      pushLog('info', `[${who}] 拖拽预览结束`);
      return;
    }
    const angle = (step / 18) * Math.PI * 2;
    adapter.presence.setLocal({
      draggingPreview: {
        [targetId]: [basePos[0] + Math.cos(angle) * 55, basePos[1] + Math.sin(angle) * 32],
      },
    });
  }, 60);
}

function handleToggleOffline(side: 'alice' | 'bob') {
  const clientId = side === 'alice' ? 'client-alice' : 'client-bob';
  const who = side === 'alice' ? 'Alice' : 'Bob';
  const next = side === 'alice' ? !aliceOffline.value : !bobOffline.value;
  if (side === 'alice') aliceOffline.value = next;
  else bobOffline.value = next;

  hub.setOffline(clientId, next);
  syncTick.value += 1;
  pushLog('warn', `[${who}] ${next ? '已模拟断网（本地变更进入离线队列）' : '已恢复重连（自动补齐同步）'}`);
}

function handleAddCollabNode(side: 'alice' | 'bob') {
  const eng = side === 'alice' ? aliceEngine.value : bobEngine.value;
  const who = side === 'alice' ? 'Alice' : 'Bob';
  if (!eng) return;
  const idx = nodeSeq++;
  const id = `collab-${side}-${idx}`;
  eng.execute('graph.applyPatch', {
    upsertNodes: [
      {
        id,
        type: 'device-card',
        label: `${who} 新增节点-${idx}`,
        groupId: null,
        attrs: {
          deviceType: 'server',
          mgmtIp: `10.20.${side === 'alice' ? 1 : 2}.${10 + idx}`,
          subnet: '10.10.30.0/24',
          secZone: 'app',
          status: 'up',
          alarmCount: 0,
          metrics: { cpu: 32 },
        },
      },
    ],
    attrsMerge: 'replace',
    cascade: 'remove-edges',
  });
  eng.execute('node.setPosition', {
    positions: [{ id, value: [460 + (idx % 4) * 90, 180 + (side === 'alice' ? 0 : 120)] }],
  });
  pushLog('info', `[${who}] 新增节点 ${id}`);
}

function handleNudgeSelected(side: 'alice' | 'bob') {
  const eng = side === 'alice' ? aliceEngine.value : bobEngine.value;
  const ids = side === 'alice' ? aliceSel.value : bobSel.value;
  const who = side === 'alice' ? 'Alice' : 'Bob';
  if (!eng || ids.length === 0) {
    pushLog('warn', `[${who}] 请先选中节点再执行位移`);
    return;
  }
  const dx = side === 'alice' ? 45 : -45;
  const dy = side === 'alice' ? 25 : -25;
  eng.execute('node.move', { ids: [...ids], delta: { x: dx, y: dy }, snap: false });
  pushLog('info', `[${who}] 位移 ${ids.join(', ')} (${dx}, ${dy})`);
}

function handleCollabUndo(side: 'alice' | 'bob') {
  const adapter = side === 'alice' ? aliceAdapter.value : bobAdapter.value;
  const who = side === 'alice' ? 'Alice' : 'Bob';
  if (!adapter) return;
  if (adapter.undoManager.undo()) {
    syncTick.value += 1;
    pushLog('info', `[${who}] 执行协同 Undo（仅回滚 ${who} 本人操作）`);
  }
}

function handleCollabRedo(side: 'alice' | 'bob') {
  const adapter = side === 'alice' ? aliceAdapter.value : bobAdapter.value;
  const who = side === 'alice' ? 'Alice' : 'Bob';
  if (!adapter) return;
  if (adapter.undoManager.redo()) {
    syncTick.value += 1;
    pushLog('info', `[${who}] 执行协同 Redo`);
  }
}

// 计算某侧画布上需要渲染的远端覆盖层（远端光标、选框、软锁、硬锁倒计时、拖拽虚影）
function buildRemoteOverlay(side: 'alice' | 'bob') {
  void syncTick.value;
  const now = leaseNow.value;
  const view = side === 'alice' ? aliceViewRef.value : bobViewRef.value;
  const selfId = side === 'alice' ? 'client-alice' : 'client-bob';
  const presenceMap = side === 'alice' ? alicePresenceMap.value : bobPresenceMap.value;
  const metrics = view?.getSceneMetrics?.();
  if (!metrics) {
    return {
      cursors: [] as Array<{ clientId: string; name: string; color: string; x: number; y: number }>,
      badges: [] as Array<{ key: string; x: number; y: number; color: string; text: string; kind: 'hard' | 'soft' | 'sel' }>,
      previews: [] as Array<{ key: string; x: number; y: number; color: string; label: string }>,
    };
  }

  const { tx, ty, zoom } = metrics.camera;
  const toScreen = (wx: number, wy: number) => ({ x: wx * zoom + tx, y: wy * zoom + ty });

  const cursors: Array<{ clientId: string; name: string; color: string; x: number; y: number }> = [];
  const badges: Array<{ key: string; x: number; y: number; color: string; text: string; kind: 'hard' | 'soft' | 'sel' }> = [];
  const previews: Array<{ key: string; x: number; y: number; color: string; label: string }> = [];

  for (const [cid, st] of presenceMap) {
    if (cid === selfId) continue;

    if (st.cursor) {
      const sp = toScreen(st.cursor.x, st.cursor.y);
      cursors.push({
        clientId: cid,
        name: st.user.name,
        color: st.user.color,
        x: sp.x,
        y: sp.y,
      });
    }

    // 硬锁租约徽章（带倒计时）
    const hardLockedSet = new Set<string>();
    for (const lease of st.leases ?? []) {
      const remainMs = lease.expiresAt - now;
      if (remainMs <= 0) continue;
      hardLockedSet.add(lease.id);
      const pos = metrics.positions[lease.id];
      if (!pos) continue;
      const sp = toScreen(pos[0], pos[1] - 42);
      badges.push({
        key: `hard:${cid}:${lease.id}`,
        x: sp.x,
        y: sp.y,
        color: '#EF4444',
        text: `${st.user.name} 硬锁 ${(remainMs / 1000).toFixed(1)}s`,
        kind: 'hard',
      });
    }

    // 软锁拖拽徽章
    for (const dragId of st.dragging) {
      if (hardLockedSet.has(dragId)) continue;
      const pos = metrics.positions[dragId];
      if (!pos) continue;
      const sp = toScreen(pos[0], pos[1] - 42);
      badges.push({
        key: `soft:${cid}:${dragId}`,
        x: sp.x,
        y: sp.y,
        color: '#F59E0B',
        text: `${st.user.name} 正在编辑`,
        kind: 'soft',
      });
    }

    // 远端选中指示徽章
    for (const selId of st.selection) {
      if (hardLockedSet.has(selId) || st.dragging.includes(selId)) continue;
      const pos = metrics.positions[selId];
      if (!pos) continue;
      const sp = toScreen(pos[0], pos[1] - 40);
      badges.push({
        key: `sel:${cid}:${selId}`,
        x: sp.x,
        y: sp.y,
        color: st.user.color,
        text: `${st.user.name} 已选中`,
        kind: 'sel',
      });
    }

    // 拖拽实时虚影（INV-COLLAB-02）
    if (st.draggingPreview) {
      for (const [eid, vec] of Object.entries(st.draggingPreview)) {
        const sp = toScreen(vec[0], vec[1]);
        previews.push({
          key: `prev:${cid}:${eid}`,
          x: sp.x,
          y: sp.y,
          color: st.user.color,
          label: `${st.user.name} 拖拽中: ${eid}`,
        });
      }
    }
  }

  return { cursors, badges, previews };
}

const aliceRemoteOverlay = computed(() => buildRemoteOverlay('alice'));
const bobRemoteOverlay = computed(() => buildRemoteOverlay('bob'));

const isConverged = computed(() => {
  void syncTick.value;
  if (!aliceAdapter.value || !bobAdapter.value) return false;
  const a = serializeDocumentCanonical(aliceAdapter.value.getDocumentSnapshot());
  const b = serializeDocumentCanonical(bobAdapter.value.getDocumentSnapshot());
  return a === b;
});

onMounted(() => {
  leaseTimer = window.setInterval(() => {
    leaseNow.value = Date.now();
  }, 200);
});

onBeforeUnmount(() => {
  window.clearInterval(leaseTimer);
  window.clearInterval(dragPreviewTimer);
  for (const d of disposables) d.dispose();
  disposables.length = 0;
});
</script>

<template>
  <div class="collab-shell" :class="theme === 'light' ? 'is-light' : 'is-dark'">
    <header class="collab-bar">
      <div class="collab-title">
        <span class="pulse-dot"></span>
        <strong>@nova-cbb/topo-collab-yjs 双画布多人协同演示</strong>
        <span class="converge-pill" :class="isConverged ? 'ok' : 'diff'">
          {{ isConverged ? 'CRDT 状态逐位一致 ✓' : '离线分叉中（重连后自动收敛）' }}
        </span>
      </div>
      <div class="collab-controls">
        <label class="ctrl-item">
          <span>冲突策略</span>
          <select v-model="conflictPolicy">
            <option value="soft-lock">软锁 (soft-lock · 仅提示)</option>
            <option value="hard-lock">硬锁 (hard-lock · 5s 租约拦截)</option>
          </select>
        </label>
        <button type="button" @click="aliceViewRef?.fitView?.(); bobViewRef?.fitView?.()">双端自适应</button>
        <button type="button" class="exit-btn" @click="emit('exit')">返回单画布工作台</button>
      </div>
    </header>

    <div class="split-grid">
      <!-- 左侧：Alice 客户端 -->
      <section class="pane">
        <div class="pane-head">
          <div class="user-tag">
            <span class="avatar" style="background: #38BDF8">A</span>
            <strong>Alice (Editor)</strong>
            <span class="status-badge" :class="aliceStatus">{{ aliceStatus }}</span>
          </div>
          <div class="pane-actions">
            <button type="button" @click="handleAddCollabNode('alice')">+节点</button>
            <button type="button" :disabled="aliceSel.length === 0" @click="handleNudgeSelected('alice')">位移选中</button>
            <button type="button" @click="handleSimulateDragPreview('alice')">拖拽预览</button>
            <button type="button" class="lock-btn" :disabled="aliceSel.length === 0" @click="handleAcquireLease('alice')"><UiIcon name="lock" :size="12" /> 申请5s硬锁</button>
            <button type="button" @click="handleReleaseLease('alice')">释放锁</button>
            <button type="button" :disabled="!aliceAdapter?.undoManager.canUndo()" @click="handleCollabUndo('alice')">撤销</button>
            <button type="button" :disabled="!aliceAdapter?.undoManager.canRedo()" @click="handleCollabRedo('alice')">重做</button>
            <button type="button" :class="aliceOffline ? 'warn' : ''" @click="handleToggleOffline('alice')">
              {{ aliceOffline ? '恢复重连' : '模拟断网' }}
            </button>
          </div>
        </div>
        <div
          class="canvas-wrap"
          @pointermove="handleCanvasPointerMove('alice', $event)"
          @pointerleave="handleCanvasPointerLeave('alice')"
        >
          <TopoView
            ref="aliceViewRef"
            :engine-options="engineOptions"
            :theme="theme"
            :renderer="renderer"
            :locale="locale"
            v-model:selection="aliceSel"
            @ready="onAliceReady"
            @viewport-change="syncTick++"
            @change="syncTick++"
          >
            <template #overlay>
              <div
                v-for="p in aliceRemoteOverlay.previews"
                :key="p.key"
                class="drag-ghost"
                :style="{ left: `${p.x}px`, top: `${p.y}px`, borderColor: p.color, color: p.color }"
              >
                {{ p.label }}
              </div>
              <div
                v-for="b in aliceRemoteOverlay.badges"
                :key="b.key"
                class="lock-badge"
                :style="{ left: `${b.x}px`, top: `${b.y}px`, background: b.color }"
              >
                {{ b.text }}
              </div>
              <div
                v-for="c in aliceRemoteOverlay.cursors"
                :key="c.clientId"
                class="remote-cursor"
                :style="{ transform: `translate(${c.x}px, ${c.y}px)` }"
              >
                <svg width="16" height="16" viewBox="0 0 16 16">
                  <path d="M1 1L6.2 14L8.4 8.6L14 6.2L1 1Z" :fill="c.color" stroke="#0F172A" stroke-width="1" />
                </svg>
                <span class="cursor-name" :style="{ background: c.color }">{{ c.name }}</span>
              </div>
            </template>
          </TopoView>
        </div>
      </section>

      <!-- 右侧：Bob 客户端 -->
      <section class="pane">
        <div class="pane-head">
          <div class="user-tag">
            <span class="avatar" style="background: #34D399">B</span>
            <strong>Bob ({{ bobRole === 'viewer' ? 'Viewer' : 'Editor' }})</strong>
            <span class="status-badge" :class="bobStatus">{{ bobStatus }}</span>
          </div>
          <div class="pane-actions">
            <button type="button" @click="handleToggleBobRole">
              切换为 {{ bobRole === 'viewer' ? 'Editor' : 'Viewer(只读)' }}
            </button>
            <button type="button" @click="handleAddCollabNode('bob')">+节点</button>
            <button type="button" :disabled="bobSel.length === 0" @click="handleNudgeSelected('bob')">位移选中</button>
            <button type="button" @click="handleSimulateDragPreview('bob')">拖拽预览</button>
            <button type="button" class="lock-btn" :disabled="bobSel.length === 0" @click="handleAcquireLease('bob')"><UiIcon name="lock" :size="12" /> 申请5s硬锁</button>
            <button type="button" @click="handleReleaseLease('bob')">释放锁</button>
            <button type="button" :disabled="!bobAdapter?.undoManager.canUndo()" @click="handleCollabUndo('bob')">撤销</button>
            <button type="button" :disabled="!bobAdapter?.undoManager.canRedo()" @click="handleCollabRedo('bob')">重做</button>
            <button type="button" :class="bobOffline ? 'warn' : ''" @click="handleToggleOffline('bob')">
              {{ bobOffline ? '恢复重连' : '模拟断网' }}
            </button>
          </div>
        </div>
        <div
          class="canvas-wrap"
          @pointermove="handleCanvasPointerMove('bob', $event)"
          @pointerleave="handleCanvasPointerLeave('bob')"
        >
          <TopoView
            ref="bobViewRef"
            :engine-options="engineOptions"
            :theme="theme"
            :renderer="renderer"
            :locale="locale"
            v-model:selection="bobSel"
            @ready="onBobReady"
            @viewport-change="syncTick++"
            @change="syncTick++"
          >
            <template #overlay>
              <div
                v-for="p in bobRemoteOverlay.previews"
                :key="p.key"
                class="drag-ghost"
                :style="{ left: `${p.x}px`, top: `${p.y}px`, borderColor: p.color, color: p.color }"
              >
                {{ p.label }}
              </div>
              <div
                v-for="b in bobRemoteOverlay.badges"
                :key="b.key"
                class="lock-badge"
                :style="{ left: `${b.x}px`, top: `${b.y}px`, background: b.color }"
              >
                {{ b.text }}
              </div>
              <div
                v-for="c in bobRemoteOverlay.cursors"
                :key="c.clientId"
                class="remote-cursor"
                :style="{ transform: `translate(${c.x}px, ${c.y}px)` }"
              >
                <svg width="16" height="16" viewBox="0 0 16 16">
                  <path d="M1 1L6.2 14L8.4 8.6L14 6.2L1 1Z" :fill="c.color" stroke="#0F172A" stroke-width="1" />
                </svg>
                <span class="cursor-name" :style="{ background: c.color }">{{ c.name }}</span>
              </div>
            </template>
          </TopoView>
        </div>
      </section>
    </div>

    <!-- 底部协同事件流日志 -->
    <footer class="collab-log">
      <span class="log-title">协同事件流:</span>
      <div class="log-items">
        <span v-for="item in eventLogs.slice(0, 4)" :key="item.id" class="log-chip" :class="item.level">
          <code>{{ item.time }}</code> {{ item.text }}
        </span>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.collab-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: #0b101b;
  color: #e2e8f0;
}
.collab-shell.is-light {
  background: #f1f5f9;
  color: #0f172a;
}
.collab-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(15, 23, 42, 0.92);
  flex-wrap: wrap;
}
.is-light .collab-bar {
  background: #ffffff;
}
.collab-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
}
.pulse-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #34d399;
}
.converge-pill {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
}
.converge-pill.ok {
  background: rgba(16, 185, 129, 0.18);
  color: #34d399;
}
.converge-pill.diff {
  background: rgba(245, 158, 11, 0.2);
  color: #f59e0b;
}
.collab-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ctrl-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
}
button, select {
  height: 25px;
  padding: 0 7px;
  border-radius: 5px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(30, 41, 59, 0.85);
  color: inherit;
  font-size: 11px;
  cursor: pointer;
}
.is-light button, .is-light select {
  background: #ffffff;
}
button:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
button.exit-btn {
  background: #0284c7;
  border-color: #0284c7;
  color: #ffffff;
  font-weight: 600;
}
button.lock-btn {
  border-color: #ef4444;
  color: #f87171;
}
button.warn {
  border-color: #f59e0b;
  color: #fbbf24;
}
.split-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background: rgba(148, 163, 184, 0.25);
}
.pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: inherit;
}
.pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
  background: rgba(15, 23, 42, 0.72);
  flex-wrap: wrap;
}
.is-light .pane-head {
  background: rgba(255, 255, 255, 0.92);
}
.user-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.avatar {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 11px;
  color: #0f172a;
}
.status-badge {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  text-transform: uppercase;
  background: rgba(148, 163, 184, 0.2);
}
.status-badge.live {
  background: rgba(16, 185, 129, 0.2);
  color: #34d399;
}
.status-badge.reconnecting {
  background: rgba(245, 158, 11, 0.22);
  color: #fbbf24;
}
.pane-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.canvas-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
}
.remote-cursor {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: flex-start;
  gap: 2px;
  pointer-events: none;
  z-index: 40;
  will-change: transform;
}
.cursor-name {
  margin-top: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  color: #0f172a;
  white-space: nowrap;
}
.lock-badge {
  position: absolute;
  transform: translate(-50%, -100%);
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  color: #ffffff;
  white-space: nowrap;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
  z-index: 30;
}
.drag-ghost {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 156px;
  height: 58px;
  border: 2px dashed;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  z-index: 25;
}
.collab-log {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-top: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(15, 23, 42, 0.92);
  font-size: 11px;
  overflow-x: auto;
}
.is-light .collab-log {
  background: #ffffff;
}
.log-title {
  opacity: 0.72;
  white-space: nowrap;
}
.log-items {
  display: flex;
  align-items: center;
  gap: 8px;
}
.log-chip {
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.14);
  white-space: nowrap;
}
.log-chip.warn {
  background: rgba(245, 158, 11, 0.18);
  color: #fbbf24;
}
.log-chip.error {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
}
</style>
