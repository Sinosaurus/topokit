<script setup lang="ts">
import { ref } from 'vue';
import type { BuiltinLocaleId, TelemetrySnapshot } from '@kaiyangjs/core';
import type { RendererPreference } from '@kaiyangjs/vue';
import type { E2ECheckRow, StressBenchRow } from '../e2e-suite';

const props = defineProps<{
  showHelp: boolean;
  showBench: boolean;
  light: boolean;
  rendererPref: RendererPreference;
  themeId: 'dark' | 'light';
  locale: BuiltinLocaleId;
  getTelemetrySnapshot: () => TelemetrySnapshot | null;
}>();

const emit = defineEmits<{
  (e: 'close-help'): void;
  (e: 'close-bench'): void;
  (e: 'restore-demo'): void;
  (e: 'toast', msg: string): void;
}>();

const e2eRunning = ref(false);
const benchRunning = ref(false);
const benchNodeScale = ref<number>(2000);
const e2eChecks = ref<E2ECheckRow[]>([]);
const stressRows = ref<StressBenchRow[]>([]);

async function handleRunBrowserE2E() {
  if (e2eRunning.value) return;
  e2eRunning.value = true;
  try {
    const { runBrowserE2ERegression } = await import('../e2e-suite');
    e2eChecks.value = await runBrowserE2ERegression({
      renderer: props.rendererPref,
      theme: props.themeId,
      locale: props.locale,
    });
  } finally {
    e2eRunning.value = false;
  }
}

async function handleRunBrowserStress() {
  if (benchRunning.value) return;
  benchRunning.value = true;
  try {
    const { runBrowserStressPair } = await import('../e2e-suite');
    const { rows } = await runBrowserStressPair(benchNodeScale.value, 40);
    stressRows.value = [...stressRows.value, ...rows];
    if (rows.length === 2) {
      emit(
        'toast',
        `压测完成：${rows[0]!.scaleLabel}（${rows[0]!.result.backend} p95=${rows[0]!.result.p95Ms}ms / ${rows[1]!.result.backend} p95=${rows[1]!.result.p95Ms}ms）`
      );
    }
  } finally {
    benchRunning.value = false;
  }
}

function downloadBenchReportJson() {
  const payload = {
    generatedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    e2eChecks: e2eChecks.value,
    stressBenchmarks: stressRows.value,
    telemetry: props.getTelemetrySnapshot(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `topokit-e2e-bench-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

defineExpose({ runE2E: handleRunBrowserE2E });
</script>

<template>
  <div v-if="showHelp" class="modal-mask" :class="{ 'is-light': light }" @click.self="emit('close-help')">
    <div class="modal-card">
      <div class="modal-head">
        <h3>Kaiyang 交互与功能操作说明</h3>
        <button type="button" @click="emit('close-help')">关闭 ✕</button>
      </div>
      <div class="modal-body">
        <section>
          <h4>1. 画布视口与多选操作</h4>
          <p>
            •
            <strong>平移 / 缩放</strong
            >：空白处左键按住拖动平移；鼠标滚轮以光标为中心缩放；点击右下角<strong>缩略导航</strong>可快速跳转视口。
          </p>
          <p>
            • <strong>多选 / 框选</strong>：<code>Shift + 单击</code> 追加选中多台设备；空白处
            <code>Shift + 左键拖动</code> 拉出矩形框选。
          </p>
        </section>
        <section>
          <h4>2. 节点与分组（Group）操作</h4>
          <p>
            • <strong>拖入分组</strong>：将节点拖到其他已展开分组框或已折叠分组卡片上方，目标框变青色并提示
            <code>+ 释放移入「分组」</code>，松手即加入（跨业务分区会自动拆分为 <code>(1/2)</code>、<code>(2/2)</code>
            片段）。
          </p>
          <p>
            • <strong>拖出分组</strong>：将组内节点拖出原分组框边界 <code>28 px</code> 以上（或按住
            <code>Alt/Option</code> 拖动），弹出琥珀色 <code>↗ 释放移出当前分组</code> 后松手即脱离；也可用顶栏
            <strong>移出组</strong> 按钮。
          </p>
          <p>
            •
            <strong>分组整体拖动与嵌套</strong
            >：按住分组标题栏（<code>⠿</code>）、虚线框背景或折叠态卡片即可带动全部成员刚体平移；将整个子分组拖入另一分组框可完成嵌套。
          </p>
          <p>
            • <strong>折叠 / 展开</strong>：点击分组右上角 <code>[−]</code> 或
            <strong>双击分组标题栏/折叠卡片</strong> 原地折叠或展开。
          </p>
        </section>
        <section>
          <h4>3. 连线 4 种线型与拐点微调</h4>
          <p>
            • <strong>切换线型</strong>：单击选中某条连线（或不选任何连线代表作用于<strong>全图连线</strong>），点击顶栏
            <strong>曲线 / 直线 / 90°正交 / 硬折线</strong> 一键切换。
          </p>
          <p>
            • <strong>90° 正交折线微调</strong>：选中 90°
            连线后，拖动中段<strong>白色菱形滑块</strong>可左右/上下平移走线通道，所有转角始终保持严格 90°。
          </p>
          <p>
            • <strong>自由拐点增删</strong>：在任意连线上<strong>左键双击</strong>插入平滑拐点（<code
              >Shift + 双击</code
            >
            插入尖角硬折线拐点），拖动白色圆点调整路径；<strong>双击已有拐点</strong>即可删除。
          </p>
        </section>
        <section>
          <h4>4. 搜索定位、路径分析与内网私有模型排版</h4>
          <p>
            •
            <strong>搜索自动展开定位</strong
            >：左上角搜索设备名称/IP/ID，若目标藏在已折叠分组内，点击结果会自动展开祖先分组并居中聚焦。
          </p>
          <p>
            • <strong>邻域与最短路</strong>：选中 1 台设备点 <strong>2跳邻域</strong>；<code>Shift+单击</code> 选中 2
            台设备点 <strong>最短路</strong>（Yen's K 最短无环路径）。
          </p>
          <p>
            • <strong>AI 排版</strong>：演示内网私有部署 LLM 端点白名单校验、双向伪名脱敏、<code>AiLayoutPlan</code>
            本地语义校验与单步可撤销执行（详见 <code>docs/06-组件使用与交互操作说明.md</code>）。
          </p>
        </section>
        <section>
          <h4>5. 快捷键、剪贴板、旋转与分组绑定</h4>
          <p>
            • <strong>剪贴板与全选</strong>：<code>⌘/Ctrl+C</code> 复制、<code>⌘/Ctrl+X</code> 剪切、<code
              >⌘/Ctrl+V</code
            >
            跨会话粘贴（持久化到 <code>localStorage</code>），<code>⌘/Ctrl+A</code> 全选。
          </p>
          <p>
            • <strong>成组 / 解组 / 层级 / 缩放</strong>：<code>⌘/Ctrl+G</code> 成组、<code>⇧⌘/Ctrl+G</code> 解组、<code
              >⌘/Ctrl+]/[</code
            >
            调层级、<code>⌘/Ctrl++/-/0/1</code> 缩放与自适应视口。
          </p>
          <p>
            • <strong>节点旋转与端口</strong>：选中节点拖动上方旋转手柄（按住 <code>Shift</code> 以 15°
            吸附）；端口支持直接拖拽连线与重连。
          </p>
          <p>
            • <strong>分组包围盒绑定</strong>：右键点击已展开分组，在菜单中支持一键「按包围盒绑定 / 同步包围盒 /
            解绑全部」。
          </p>
        </section>
      </div>
    </div>
  </div>

  <div v-if="showBench" class="modal-mask" :class="{ 'is-light': light }" @click.self="emit('close-bench')">
    <div class="modal-card bench-modal">
      <div class="modal-head">
        <h3>浏览器端 E2E 回归与性能压测台</h3>
        <button type="button" @click="emit('close-bench')">关闭 ✕</button>
      </div>
      <div class="modal-body">
        <div class="bench-toolbar">
          <button type="button" class="accent" :disabled="e2eRunning" @click="handleRunBrowserE2E">
            {{ e2eRunning ? 'E2E 执行中...' : '运行 E2E 回归 (6 项)' }}
          </button>
          <label class="ctrl-item">
            <span>压测规模</span>
            <select v-model.number="benchNodeScale">
              <option :value="1000">1,000 节点 / 2,000 边</option>
              <option :value="2000">2,000 节点 / 4,000 边</option>
              <option :value="5000">5,000 节点 / 10,000 边</option>
              <option :value="10000">10,000 节点 / 20,000 边</option>
            </select>
          </label>
          <button type="button" class="accent" :disabled="benchRunning" @click="handleRunBrowserStress">
            {{ benchRunning ? '压测中...' : '运行 WebGL2 vs Canvas2D 压测' }}
          </button>
          <button type="button" @click="emit('restore-demo')">恢复示例拓扑</button>
          <button
            type="button"
            :disabled="e2eChecks.length === 0 && stressRows.length === 0"
            @click="downloadBenchReportJson"
          >
            导出 JSON 报告
          </button>
        </div>

        <section v-if="e2eChecks.length > 0">
          <h4>E2E 回归结果</h4>
          <table class="bench-table">
            <thead>
              <tr>
                <th>检查项</th>
                <th>状态</th>
                <th>详情</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in e2eChecks" :key="row.name">
                <td>{{ row.name }}</td>
                <td :class="row.pass ? 'pass-cell' : 'fail-cell'">{{ row.pass ? 'PASS' : 'FAIL' }}</td>
                <td><code>{{ row.detail }}</code></td>
              </tr>
            </tbody>
          </table>
        </section>

        <section v-if="stressRows.length > 0">
          <h4>连续平移缩放压测（40 帧）</h4>
          <table class="bench-table">
            <thead>
              <tr>
                <th>规模</th>
                <th>后端</th>
                <th>加载 (ms)</th>
                <th>p50</th>
                <th>p95</th>
                <th>p99</th>
                <th>Avg FPS</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, idx) in stressRows" :key="idx">
                <td>{{ row.scaleLabel }}</td>
                <td><code>{{ row.result.backend.toUpperCase() }}</code></td>
                <td>{{ row.loadMs }}</td>
                <td>{{ row.result.p50Ms }}</td>
                <td>{{ row.result.p95Ms }}</td>
                <td>{{ row.result.p99Ms }}</td>
                <td><strong>{{ row.result.avgFps }}</strong></td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h4>自动化调用接口</h4>
          <p>
            页面已挂载 <code>window.__TOPOKIT_E2E__</code>，支持 <code>?e2e=1</code> 自动执行回归，或在 Playwright /
            DevTools 中直接驱动全链路压测。
          </p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-mask {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(2, 6, 23, 0.66);
  z-index: 100;
}
.modal-card {
  width: min(680px, 92vw);
  max-height: 84vh;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: #0f172a;
  border: 1px solid rgba(56, 189, 248, 0.35);
  color: #e2e8f0;
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.5);
}
.is-light .modal-card {
  background: #ffffff;
  color: #0f172a;
}
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.22);
}
.modal-head h3 {
  font-size: 15px;
}
.modal-body {
  padding: 14px 18px;
  overflow-y: auto;
  font-size: 12.5px;
  line-height: 1.68;
}
.modal-body section + section {
  margin-top: 12px;
}
.modal-body h4 {
  color: #38bdf8;
  margin-bottom: 4px;
}
.is-light .modal-body h4 {
  color: #0284c7;
}
.bench-modal {
  width: min(820px, 95vw);
}
.bench-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.ctrl-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
}
button,
select {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(30, 41, 59, 0.85);
  color: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.is-light button,
.is-light select {
  background: #ffffff;
}
button:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
button.accent {
  border-color: #38bdf8;
  color: #38bdf8;
}
.is-light button.accent {
  border-color: #0284c7;
  color: #0284c7;
}
.bench-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11.5px;
  margin-top: 6px;
}
.bench-table th,
.bench-table td {
  text-align: left;
  padding: 6px 8px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
}
.pass-cell {
  color: #22c55e;
  font-weight: 700;
}
.fail-cell {
  color: #ef4444;
  font-weight: 700;
}
</style>
