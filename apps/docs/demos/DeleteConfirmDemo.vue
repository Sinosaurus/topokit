<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import { TopoView, type ConfirmDeleteProp, type DeleteConfirmPayload } from '@kaiyangjs/vue';
import { itNetPack } from '@kaiyangjs/preset-itnet';
import { createDemoDoc } from './_doc-helper';
import { useDemoTheme } from './_theme-helper';

const { topoTheme, topoLocale } = useDemoTheme();

function buildInitialDoc() {
  return createDemoDoc({
    id: 'demo-delete-confirm',
    title: '删除节点与连线前二次确认弹框',
    nodes: [
      {
        id: 'gw',
        type: 'device-card',
        label: '互联网网关',
        groupId: null,
        attrs: { deviceType: 'router', ip: '10.20.0.1', status: 'up', cpu: 22 },
      },
      {
        id: 'fw',
        type: 'device-card',
        label: '核心防火墙',
        groupId: null,
        attrs: { deviceType: 'firewall', ip: '10.20.0.2', status: 'up', cpu: 45 },
      },
      {
        id: 'app',
        type: 'device-card',
        label: '订单服务节点',
        groupId: null,
        attrs: { deviceType: 'server', ip: '10.20.1.10', status: 'up', cpu: 63 },
      },
      {
        id: 'db',
        type: 'device-card',
        label: '主数据库',
        groupId: null,
        attrs: { deviceType: 'database', ip: '10.20.2.20', status: 'up', cpu: 51 },
      },
    ],
    edges: [
      { id: 'e1', type: 'physical-link', source: 'gw', target: 'fw', directed: true, label: '10GE', attrs: {} },
      { id: 'e2', type: 'physical-link', source: 'fw', target: 'app', directed: true, label: 'HTTPS', attrs: {} },
      { id: 'e3', type: 'physical-link', source: 'app', target: 'db', directed: true, label: 'SQL', attrs: {} },
    ],
    positions: {
      gw: [120, 180],
      fw: [360, 180],
      app: [600, 180],
      db: [840, 180],
    },
  });
}

const doc = shallowRef(buildInitialDoc());
const topoRef = ref<InstanceType<typeof TopoView> | null>(null);
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>(['app']);
const confirmMode = ref<'default' | 'custom-config' | 'custom-handler'>('default');
const log = ref('点击画布中任意节点/连线后按 Delete/Backspace，或点击上方「删除选中项」体验二次确认弹框。');

// 模拟接入外部 UI 库（如 Element Plus / Ant Design Vue）的异步确认弹框
const externalDialog = ref<{
  payload: DeleteConfirmPayload;
  resolve: (ok: boolean) => void;
} | null>(null);

const confirmDeleteProp = computed<ConfirmDeleteProp>(() => {
  if (confirmMode.value === 'default') return true;
  if (confirmMode.value === 'custom-config') {
    return {
      title: '高危拓扑变更确认',
      message: (p: DeleteConfirmPayload) =>
        `即将删除 ${p.nodeIds.length} 个设备节点、${p.edgeIds.length} 条链路（ID: ${p.ids.join(', ')}），确认执行？`,
      confirmText: '确认移除',
      cancelText: '暂不删除',
    };
  }
  return (payload: DeleteConfirmPayload) =>
    new Promise<boolean>((resolve) => {
      externalDialog.value = { payload, resolve };
    });
});

function resolveExternalDialog(ok: boolean) {
  const cur = externalDialog.value;
  if (!cur) return;
  externalDialog.value = null;
  cur.resolve(ok);
}

async function triggerDeleteSelected() {
  if (selectedIds.value.length === 0) {
    log.value = '请先点击选中一个节点或连线（或按住 Shift 多选）';
    return;
  }
  const ok = await topoRef.value?.requestDelete();
  if (ok) {
    log.value = '已确认并完成删除（可点击「撤销」或按 Ctrl/Cmd+Z 恢复）';
  }
}

async function triggerBatchDeletePreset() {
  const ok = await topoRef.value?.requestDelete(['fw', 'e2']);
  if (ok) {
    log.value = '已确认批量删除指定目标：fw、e2';
  }
}

function undoDelete() {
  engineRef.value?.history.undo();
  log.value = '已执行撤销（engine.history.undo），恢复被删除的节点与连线';
}

function resetDemo() {
  doc.value = buildInitialDoc();
  selectedIds.value = ['app'];
  log.value = '已重置演示拓扑数据';
}

function onBeforeDelete(payload: DeleteConfirmPayload) {
  log.value = `[@before-delete] 请求删除：节点 ${payload.nodeIds.length} 个、连线 ${payload.edgeIds.length} 条（${payload.ids.join(', ')}）`;
}

function onDeleteCancel(payload: DeleteConfirmPayload) {
  log.value = `[@delete-cancel] 用户已取消删除（保留 ${payload.ids.join(', ')}）`;
}
</script>

<template>
  <div class="demo-box">
    <div class="bar">
      <button class="demo-btn" :class="{ active: confirmMode === 'default' }" @click="confirmMode = 'default'">
        内置默认弹框 (true)
      </button>
      <button
        class="demo-btn"
        :class="{ active: confirmMode === 'custom-config' }"
        @click="confirmMode = 'custom-config'"
      >
        自定义文案配置
      </button>
      <button
        class="demo-btn"
        :class="{ active: confirmMode === 'custom-handler' }"
        @click="confirmMode = 'custom-handler'"
      >
        外部异步回调 (Handler)
      </button>
      <span class="sep" />
      <button class="demo-btn danger" @click="triggerDeleteSelected">删除选中项 ({{ selectedIds.length }})</button>
      <button class="demo-btn warn" @click="triggerBatchDeletePreset">批量删除 fw + e2</button>
      <button class="demo-btn ghost" @click="undoDelete">撤销 (Undo)</button>
      <button class="demo-btn ghost" @click="resetDemo">重置拓扑</button>
    </div>

    <div class="tip-bar">{{ log }}</div>

    <div class="stage">
      <TopoView
        ref="topoRef"
        :theme="topoTheme"
        :locale="topoLocale"
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :confirm-delete="confirmDeleteProp"
        v-model:selection="selectedIds"
        @ready="(e) => (engineRef = e)"
        @before-delete="onBeforeDelete"
        @delete-cancel="onDeleteCancel"
      />

      <div v-if="externalDialog" class="ext-backdrop" @click.self="resolveExternalDialog(false)">
        <div class="ext-card">
          <div class="ext-title">外部业务弹框（ConfirmDeleteHandler）</div>
          <div class="ext-msg">
            检测到你正在删除 <strong>{{ externalDialog.payload.nodeIds.length }}</strong> 个节点、
            <strong>{{ externalDialog.payload.edgeIds.length }}</strong> 条连线
            （<code>{{ externalDialog.payload.ids.join(', ') }}</code>），是否放行？
          </div>
          <div class="ext-actions">
            <button class="demo-btn" @click="resolveExternalDialog(false)">拒绝删除</button>
            <button class="demo-btn danger-solid" @click="resolveExternalDialog(true)">放行并删除</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.demo-box {
  display: flex;
  flex-direction: column;
  height: 470px;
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
.demo-btn.warn {
  border-color: #f59e0b;
  color: #f59e0b;
}
.demo-btn.danger {
  border-color: #ef4444;
  color: #ef4444;
}
.demo-btn.danger-solid {
  background: #ef4444;
  border-color: #ef4444;
  color: #ffffff;
}
.demo-btn.ghost {
  border-style: dashed;
  color: var(--tk-demo-muted);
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
  position: relative;
  flex: 1;
  min-height: 0;
}
.ext-backdrop {
  position: absolute;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(2px);
}
.ext-card {
  width: min(380px, calc(100% - 32px));
  padding: 16px 18px;
  border-radius: 10px;
  background: var(--tk-demo-bar-bg);
  border: 1px solid #38bdf8;
  box-shadow: 0 18px 36px rgba(0, 0, 0, 0.35);
}
.ext-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--tk-demo-text);
  margin-bottom: 8px;
}
.ext-msg {
  font-size: 12px;
  line-height: 1.6;
  color: var(--tk-demo-muted);
  margin-bottom: 14px;
}
.ext-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
