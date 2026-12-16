<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Repl, useStore, useVueImportMap } from '@vue/repl';
import CodeMirror from '@vue/repl/codemirror-editor';
import vueRuntimeUrl from 'vue/dist/vue.runtime.esm-browser.prod.js?url';
import { useData, withBase } from 'vitepress';

const props = defineProps<{
  files: Record<string, string>;
  entry: string;
}>();

const emit = defineEmits<{ close: [] }>();

const { isDark } = useData();
const dialog = ref<HTMLDialogElement | null>(null);
const ready = ref(false);
const failed = ref(false);

const REPL_PACKAGE_MAP: Record<string, string> = {
  '@nova-cbb/topo-core': '/repl-libs/topo-core.js',
  '@nova-cbb/topo-scene': '/repl-libs/topo-scene.js',
  '@nova-cbb/topo-layout': '/repl-libs/topo-layout.js',
  '@nova-cbb/topo-adapter-kit': '/repl-libs/topo-adapter-kit.js',
  '@nova-cbb/topo-preset-itnet': '/repl-libs/topo-preset-itnet.js',
  '@nova-cbb/topo-export-svg': '/repl-libs/topo-export-svg.js',
  '@nova-cbb/topo-export-png': '/repl-libs/topo-export-png.js',
  '@nova-cbb/topo-plugin-pathfinder': '/repl-libs/topo-plugin-pathfinder.js',
  '@nova-cbb/topo-plugin-legend-filter': '/repl-libs/topo-plugin-legend-filter.js',
  '@nova-cbb/topo-plugin-minimap': '/repl-libs/topo-plugin-minimap.js',
  '@nova-cbb/topo-plugin-ai-layout': '/repl-libs/topo-plugin-ai-layout.js',
  '@nova-cbb/topo-collab-yjs': '/repl-libs/topo-collab-yjs.js',
  '@nova-cbb/topo-vue': '/repl-libs/topo-vue.js',
};

function toAbsoluteUrl(path: string): string {
  const based = withBase(path);
  if (typeof window === 'undefined') return based;
  return new URL(based, window.location.origin).href;
}

const { importMap: vueImportMap, vueVersion } = useVueImportMap({
  runtimeProd: vueRuntimeUrl,
  runtimeDev: vueRuntimeUrl,
});

const mergedImportMap = computed(() => {
  const topoImports: Record<string, string> = {};
  for (const [pkg, path] of Object.entries(REPL_PACKAGE_MAP)) {
    topoImports[pkg] = toAbsoluteUrl(path);
  }
  return {
    ...vueImportMap.value,
    imports: {
      ...vueImportMap.value.imports,
      ...topoImports,
    },
  };
});

const store = useStore({
  builtinImportMap: mergedImportMap,
  vueVersion,
  resourceLinks: ref({ esModuleShims: toAbsoluteUrl('/repl-libs/es-module-shims.wasm.js') }),
});

// 同步文档站的 --tk-demo-* 明暗配色变量到 @vue/repl 预览 iframe
const previewHeadHTML = `<style>
:root {
  --tk-demo-bg: #f8fafc;
  --tk-demo-bar-bg: #f1f5f9;
  --tk-demo-panel-bg: #ffffff;
  --tk-demo-border: #cbd5e1;
  --tk-demo-border-subtle: #e2e8f0;
  --tk-demo-text: #0f172a;
  --tk-demo-muted: #475569;
  --tk-demo-btn-bg: #ffffff;
  --tk-demo-btn-border: #cbd5e1;
  --tk-demo-btn-text: #1e293b;
  --tk-demo-btn-hover: #e2e8f0;
  --tk-demo-accent-bg: #1d4ed8;
  --tk-demo-accent-border: #1d4ed8;
  --tk-demo-accent-text: #ffffff;
  --tk-demo-input-bg: #ffffff;
  --tk-demo-popover-bg: rgba(255, 255, 255, 0.96);
  --tk-demo-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
}
html.dark {
  --tk-demo-bg: #0b101b;
  --tk-demo-bar-bg: #0f172a;
  --tk-demo-panel-bg: #111827;
  --tk-demo-border: #1e293b;
  --tk-demo-border-subtle: #334155;
  --tk-demo-text: #f1f5f9;
  --tk-demo-muted: #94a3b8;
  --tk-demo-btn-bg: #1e293b;
  --tk-demo-btn-border: #334155;
  --tk-demo-btn-text: #f8fafc;
  --tk-demo-btn-hover: #334155;
  --tk-demo-accent-bg: #0284c7;
  --tk-demo-accent-border: #38bdf8;
  --tk-demo-accent-text: #ffffff;
  --tk-demo-input-bg: #0f172a;
  --tk-demo-popover-bg: rgba(15, 23, 42, 0.96);
  --tk-demo-shadow: 0 8px 24px rgba(2, 6, 23, 0.45);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 12px;
  background: var(--tk-demo-bg);
  color: var(--tk-demo-text);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}
</style>`;

const previewOptions = {
  headHTML: previewHeadHTML,
};

function close() {
  dialog.value?.close();
}

onMounted(async () => {
  dialog.value?.showModal();
  try {
    await store.setFiles(props.files, props.entry);
    ready.value = true;
  } catch {
    failed.value = true;
  }
});
</script>

<template>
  <dialog ref="dialog" class="nova-demo-editor" @close="emit('close')">
    <header class="nova-demo-editor__bar">
      <div>
        <strong>在线调试</strong>
        <span class="nova-demo-editor__hint">修改源码，右侧实时预览</span>
      </div>
      <button type="button" class="nova-demo-editor__close" @click="close">关闭</button>
    </header>
    <div class="nova-demo-editor__body">
      <p v-if="failed" class="nova-demo-editor__loading">编辑器加载失败，请刷新页面重试。</p>
      <p v-else-if="!ready" class="nova-demo-editor__loading">正在加载编辑器…</p>
      <Repl
        v-else
        :store="store"
        :editor="CodeMirror"
        :theme="isDark ? 'dark' : 'light'"
        :preview-theme="true"
        :preview-options="previewOptions"
        :show-compile-output="false"
        :show-ssr-output="false"
        layout="horizontal"
      />
    </div>
  </dialog>
</template>
