<script setup lang="ts">
interface LifecycleStage {
  step: string;
  title: string;
  subtitle: string;
  entries: string[];
  hooks: string[];
  tone: 'start' | 'init' | 'mount' | 'active' | 'ext' | 'dispose';
}

import { computed } from 'vue';
import { useData } from 'vitepress';

const { lang } = useData();
const isEn = computed(() => lang.value.toLowerCase().startsWith('en'));

const zhStages: LifecycleStage[] = [
  {
    step: '01',
    title: '创建与插件激活',
    subtitle: '实例化引擎内核，按 enforce 顺序加载领域包与插件',
    entries: ['createTopoEngine(options)', '<TopoView /> onMounted'],
    hooks: ['plugin.setup(ctx)'],
    tone: 'start',
  },
  {
    step: '02',
    title: '文档加载与语义校验',
    subtitle: '深拷贝文档、合并 DomainPack 编码规则并执行无环归一校验',
    entries: ['engine.load(doc)', ':document="doc"'],
    hooks: ['history:change'],
    tone: 'init',
  },
  {
    step: '03',
    title: '画布挂载与渲染器就绪',
    subtitle: '初始化 WebGL2 / Canvas2D 管线、监听尺寸并执行首次 fitView()',
    entries: ['WebGL2 / Canvas2D 初始化', 'ResizeObserver / fitView()'],
    hooks: ['@ready(engine)', '@backend-change'],
    tone: 'mount',
  },
  {
    step: '04',
    title: '运行态交互与高频遥测',
    subtitle: '事务变更写入撤销栈并增量重绘；liveMetrics 旁路直通零污染',
    entries: ['engine.execute() / transaction()', 'engine.liveMetrics.patch()'],
    hooks: ['change', 'selection:change', 'viewport:change', 'theme:change'],
    tone: 'active',
  },
  {
    step: '05',
    title: '扩展布局、分析与协同导出',
    subtitle: '按需驱动批量/增量布局、路径分析、CRDT 远端合并与流式导出',
    entries: ['@kaiyangjs/layout / pathfinder', '@kaiyangjs/collab-yjs / export-*'],
    hooks: ['layout:progress', 'layout:done', 'collab:status', 'presence:change'],
    tone: 'ext',
  },
  {
    step: '06',
    title: '销毁与资源回收',
    subtitle: '解绑交互监听、释放 WebGL2 上下文与离屏缓存、逆序卸载插件',
    entries: ['onBeforeUnmount', 'engine.dispose()'],
    hooks: ['plugin.dispose()'],
    tone: 'dispose',
  },
];

const enStages: LifecycleStage[] = [
  {
    step: '01',
    title: 'Creation & Plugin Activation',
    subtitle: 'Instantiate the engine kernel and load domain packs & plugins by enforce order',
    entries: ['createTopoEngine(options)', '<TopoView /> onMounted'],
    hooks: ['plugin.setup(ctx)'],
    tone: 'start',
  },
  {
    step: '02',
    title: 'Document Load & Validation',
    subtitle: 'Deep-clone document, merge DomainPack encodings, and run acyclic validation',
    entries: ['engine.load(doc)', ':document="doc"'],
    hooks: ['history:change'],
    tone: 'init',
  },
  {
    step: '03',
    title: 'Canvas Mount & Renderer Ready',
    subtitle: 'Initialize WebGL2 / Canvas2D pipeline, observe container resize, and run initial fitView()',
    entries: ['WebGL2 / Canvas2D Init', 'ResizeObserver / fitView()'],
    hooks: ['@ready(engine)', '@backend-change'],
    tone: 'mount',
  },
  {
    step: '04',
    title: 'Runtime Interaction & Live Telemetry',
    subtitle: 'Atomic commands push to undo stack and redraw incrementally; liveMetrics bypasses history',
    entries: ['engine.execute() / transaction()', 'engine.liveMetrics.patch()'],
    hooks: ['change', 'selection:change', 'viewport:change', 'theme:change'],
    tone: 'active',
  },
  {
    step: '05',
    title: 'Layouts, Analysis, Collab & Export',
    subtitle: 'Run batch/incremental layouts, pathfinding, CRDT remote merges, and tiled export on demand',
    entries: ['@kaiyangjs/layout / pathfinder', '@kaiyangjs/collab-yjs / export-*'],
    hooks: ['layout:progress', 'layout:done', 'collab:status', 'presence:change'],
    tone: 'ext',
  },
  {
    step: '06',
    title: 'Disposal & Resource Cleanup',
    subtitle: 'Unbind listeners, release WebGL2 context & offscreen caches, dispose plugins in reverse order',
    entries: ['onBeforeUnmount', 'engine.dispose()'],
    hooks: ['plugin.dispose()'],
    tone: 'dispose',
  },
];

const stages = computed(() => (isEn.value ? enStages : zhStages));
</script>

<template>
  <div
    class="topo-lifecycle"
    role="region"
    :aria-label="isEn ? 'Kaiyang 6-Stage Lifecycle' : 'Kaiyang 6 阶段生命周期图'"
  >
    <div class="lc-legend">
      <span class="lc-legend-item">
        <span class="lc-swatch lc-swatch--stage" />
        {{ isEn ? 'Internal Lifecycle Stage' : '内部生命周期阶段' }}
      </span>
      <span class="lc-legend-item">
        <span class="lc-swatch lc-swatch--hook" />
        {{ isEn ? 'Public Hooks / Events' : '对外钩子 / 事件回调' }}
      </span>
      <span class="lc-legend-item">
        <span class="lc-swatch lc-swatch--loop" />
        {{ isEn ? 'Runtime Loop (Stage 04 ↔ 05)' : '运行态循环（阶段 04 ↔ 05）' }}
      </span>
    </div>

    <div class="lc-flow">
      <div v-for="(stage, idx) in stages" :key="stage.step" class="lc-row" :class="`lc-row--${stage.tone}`">
        <!-- 左侧：阶段 04 ↔ 05 循环回流指示轨 -->
        <div class="lc-loop-col">
          <div
            v-if="stage.step === '04'"
            class="lc-loop-top"
            :title="isEn ? 'Extension & collab updates flow back into runtime' : '扩展/协同变更回流至运行态'"
          >
            <span class="lc-loop-label">{{ isEn ? 'Runtime' : '运行态循环' }}</span>
          </div>
          <div v-if="stage.step === '05'" class="lc-loop-bottom" />
        </div>

        <!-- 中央主轴：阶段卡片 + 向下连接箭头 -->
        <div class="lc-main-col">
          <div class="lc-card" :class="`lc-card--${stage.tone}`">
            <div class="lc-card-head">
              <span class="lc-step">{{ isEn ? `Stage ${stage.step}` : `阶段 ${stage.step}` }}</span>
              <span class="lc-title">{{ stage.title }}</span>
            </div>
            <div class="lc-subtitle">{{ stage.subtitle }}</div>
            <div class="lc-entries">
              <code v-for="entry in stage.entries" :key="entry" class="lc-entry-pill">
                {{ entry }}
              </code>
            </div>
          </div>

          <div v-if="idx < stages.length - 1" class="lc-arrow-down" aria-hidden="true">
            <span class="lc-arrow-stem" />
            <span class="lc-arrow-head" />
          </div>
        </div>

        <!-- 右侧分支：Vue 生命周期风格的虚线钩子/事件标签 -->
        <div class="lc-hook-col">
          <span class="lc-branch-line" aria-hidden="true" />
          <div class="lc-hook-group">
            <span v-for="hook in stage.hooks" :key="hook" class="lc-hook-badge">
              {{ hook }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.topo-lifecycle {
  margin: 20px 0 28px;
  padding: 24px 20px 26px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
}

.lc-legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 20px;
  margin-bottom: 22px;
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--vp-c-divider);
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.lc-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.lc-swatch {
  display: inline-block;
  width: 14px;
  height: 10px;
  border-radius: 3px;
}

.lc-swatch--stage {
  background: var(--vp-c-brand-1);
}

.lc-swatch--hook {
  border: 1.5px dashed #d97706;
  background: rgba(217, 119, 6, 0.1);
}

.lc-swatch--loop {
  border: 1.5px solid #0284c7;
  background: rgba(2, 132, 199, 0.12);
}

.lc-flow {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.lc-row {
  display: grid;
  grid-template-columns: 76px minmax(280px, 420px) minmax(200px, 280px);
  align-items: start;
  width: 100%;
  max-width: 790px;
}

/* 左侧循环轨 */
.lc-loop-col {
  position: relative;
  align-self: stretch;
}

.lc-loop-top {
  position: absolute;
  top: 44px;
  bottom: 0;
  right: 0;
  width: 34px;
  border-top: 2px dashed #0284c7;
  border-left: 2px dashed #0284c7;
  border-top-left-radius: 10px;
}

.lc-loop-top::after {
  content: '';
  position: absolute;
  top: -6px;
  right: -2px;
  border-top: 5px solid transparent;
  border-bottom: 5px solid transparent;
  border-left: 7px solid #0284c7;
}

.lc-loop-label {
  position: absolute;
  left: -38px;
  top: 54px;
  writing-mode: vertical-rl;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #0284c7;
  user-select: none;
}

.lc-loop-bottom {
  position: absolute;
  top: 0;
  height: 48px;
  right: 0;
  width: 34px;
  border-bottom: 2px dashed #0284c7;
  border-left: 2px dashed #0284c7;
  border-bottom-left-radius: 10px;
}

/* 中央主轴 */
.lc-main-col {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.lc-card {
  width: 100%;
  padding: 13px 16px;
  border-radius: 10px;
  border: 1.5px solid var(--vp-c-brand-1);
  background: var(--vp-c-bg);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.05);
  transition:
    transform 0.16s ease,
    box-shadow 0.16s ease;
}

.lc-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(29, 78, 216, 0.12);
}

.lc-card--start {
  border-color: var(--vp-c-brand-1);
  background: linear-gradient(135deg, var(--vp-c-brand-soft), var(--vp-c-bg) 68%);
}

.lc-card--active,
.lc-card--ext {
  border-color: #0284c7;
}

.lc-card--dispose {
  border-color: #64748b;
  background: linear-gradient(135deg, rgba(100, 116, 139, 0.1), var(--vp-c-bg) 70%);
}

.lc-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.lc-step {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
}

.lc-card--active .lc-step,
.lc-card--ext .lc-step {
  background: #0284c7;
}

.lc-card--dispose .lc-step {
  background: #475569;
}

.lc-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}

.lc-subtitle {
  font-size: 12px;
  line-height: 1.55;
  color: var(--vp-c-text-2);
  margin-bottom: 8px;
}

.lc-entries {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.lc-entry-pill {
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--vp-c-bg-mute);
  color: var(--vp-c-text-1);
  font-size: 11.5px;
  font-family: var(--vp-font-family-mono);
}

/* 垂直连接箭头 */
.lc-arrow-down {
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 28px;
}

.lc-arrow-stem {
  width: 2px;
  flex: 1;
  background: var(--vp-c-brand-1);
  opacity: 0.55;
}

.lc-arrow-head {
  width: 0;
  height: 0;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-top: 7px solid var(--vp-c-brand-1);
  opacity: 0.85;
}

/* 右侧钩子分支（仿 Vue 官方生命周期图外框样式） */
.lc-hook-col {
  display: flex;
  align-items: center;
  padding-top: 22px;
}

.lc-branch-line {
  width: 26px;
  height: 0;
  border-top: 1.5px dashed #d97706;
  flex-shrink: 0;
}

.lc-hook-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.lc-hook-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 6px;
  border: 1.5px dashed #d97706;
  background: rgba(217, 119, 6, 0.08);
  color: #b45309;
  font-size: 11.5px;
  font-weight: 600;
  font-family: var(--vp-font-family-mono);
  white-space: nowrap;
}

.dark .lc-hook-badge {
  border-color: #f59e0b;
  background: rgba(245, 158, 11, 0.14);
  color: #fcd34d;
}

.dark .lc-branch-line {
  border-top-color: #f59e0b;
}

.dark .lc-loop-top,
.dark .lc-loop-bottom {
  border-color: #38bdf8;
}

.dark .lc-loop-top::after {
  border-left-color: #38bdf8;
}

.dark .lc-loop-label {
  color: #38bdf8;
}

@media (max-width: 768px) {
  .lc-row {
    grid-template-columns: 1fr;
    gap: 8px;
  }

  .lc-loop-col {
    display: none;
  }

  .lc-hook-col {
    padding-top: 0;
    padding-bottom: 10px;
    justify-content: center;
  }

  .lc-branch-line {
    display: none;
  }
}
</style>
