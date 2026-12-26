<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, useAttrs } from 'vue';
import { useData } from 'vitepress';
import { VitepressDemoBox } from 'vitepress-demo-plugin/client';

const { lang } = useData();
const isEn = computed(() => lang.value.toLowerCase().startsWith('en'));
import themeHelperRaw from '../../../demos/_theme-helper.ts?raw';
import docHelperRaw from '../../../demos/_doc-helper.ts?raw';
import demoI18nRaw from '../../../demos/_demo-i18n.ts?raw';
import { translateDemoText } from '../../../demos/_demo-i18n';

defineOptions({ inheritAttrs: false });

interface DemoSourceRecord {
  filename?: string;
  code?: string;
  entry?: boolean;
  path?: string;
}

interface PreparedDemoFiles {
  files: Record<string, string>;
  entry: string;
}

const SHARED_HELPERS: Array<{ name: string; specifierRe: RegExp; code: string }> = [
  {
    name: '_theme-helper.ts',
    specifierRe: /['"]\.\/_theme-helper(?:\.ts)?['"]/,
    code: themeHelperRaw,
  },
  {
    name: '_doc-helper.ts',
    specifierRe: /['"]\.\/_doc-helper(?:\.ts)?['"]/,
    code: docHelperRaw,
  },
  {
    name: '_demo-i18n.ts',
    specifierRe: /['"]\.\/_demo-i18n(?:\.ts)?['"]/,
    code: demoI18nRaw,
  },
];

const EXTENSIONS = ['.vue', '.ts', '.js', '.json', '.css'];

function normalizeSegments(value: string): string {
  const out: string[] = [];
  for (const segment of value.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') out.pop();
    else out.push(segment);
  }
  return out.join('/');
}

function dirname(value: string): string {
  const index = value.lastIndexOf('/');
  return index === -1 ? '' : value.slice(0, index);
}

function relativeSpecifier(fromDir: string, target: string): string {
  const from = fromDir ? fromDir.split('/') : [];
  const to = target.split('/');
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  const up = from.length - common;
  const rest = to.slice(common);
  const parts = [...Array(up).fill('..'), ...rest];
  const joined = parts.join('/');
  return joined.startsWith('.') ? joined : `./${joined}`;
}

function resolveRelative(current: string, specifier: string, names: Set<string>): string | null {
  const base = normalizeSegments(`${dirname(current)}/${specifier}`);
  const candidates = [base];
  for (const extension of EXTENSIONS) candidates.push(base + extension, `${base}/index${extension}`);
  return candidates.find((candidate) => names.has(candidate)) ?? null;
}

function rewriteSpecifier(file: string, specifier: string, names: Set<string>): string {
  if (!specifier.startsWith('.') || /\.(vue|ts|js|json|css)$/.test(specifier)) return specifier;
  const resolved = resolveRelative(file, specifier, names);
  return resolved ? relativeSpecifier(dirname(file), resolved) : specifier;
}

function rewriteImports(file: string, code: string, names: Set<string>): string {
  const patterns = [
    /(\bfrom\s*)(['"])(\.\.?\/[^'"]+)\2/g,
    /(\bimport\s*\(\s*)(['"])(\.\.?\/[^'"]+)\2/g,
    /(\bimport\s+)(['"])(\.\.?\/[^'"]+)\2/g,
  ];
  return patterns.reduce(
    (source, pattern) =>
      source.replace(pattern, (match, prefix: string, quote: string, specifier: string) => {
        const next = rewriteSpecifier(file, specifier, names);
        return next === specifier ? match : `${prefix}${quote}${next}${quote}`;
      }),
    code
  );
}

function prepareDemoFiles(records: Record<string, DemoSourceRecord> | undefined): PreparedDemoFiles | null {
  if (!records || typeof records !== 'object') return null;
  const raw: Record<string, string> = {};
  let entry = '';
  for (const [key, record] of Object.entries(records)) {
    if (!record || typeof record.code !== 'string') continue;
    const name = normalizeSegments(record.path || record.filename || key);
    if (!name) continue;
    raw[name] = record.code;
    if (record.entry === true) entry = name;
  }
  const initialNames = Object.keys(raw);
  if (!initialNames.length) return null;
  if (!entry || !raw[entry]) entry = initialNames.find((name) => name.endsWith('.vue')) ?? initialNames[0]!;

  // 自动按需注入被示例引用的本地共享辅助模块（_theme-helper.ts / _doc-helper.ts / _demo-i18n.ts）
  const entryDir = dirname(entry);
  let allCode = Object.values(raw).join('\n');
  for (const helper of SHARED_HELPERS) {
    const helperPath = entryDir ? `${entryDir}/${helper.name}` : helper.name;
    if (!raw[helperPath] && helper.specifierRe.test(allCode)) {
      raw[helperPath] = helper.code;
      allCode += `\n${helper.code}`;
    }
  }

  const names = Object.keys(raw);
  const nameSet = new Set(names);
  const files: Record<string, string> = {};
  for (const name of names) {
    files[`src/${name}`] = rewriteImports(name, raw[name]!, nameSet);
  }
  return { files, entry: `src/${entry}` };
}

function decodeDemoFiles(encoded: unknown): PreparedDemoFiles | null {
  if (typeof encoded !== 'string' || !encoded) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(encoded)) as { vue?: Record<string, DemoSourceRecord> };
    return prepareDemoFiles(parsed.vue);
  } catch {
    return null;
  }
}

const attrs = useAttrs();
const innerAttrs = computed(() => {
  const { 'nova-entry': _entry, ...rest } = attrs;
  return rest as Record<string, unknown>;
});

const prepared = computed(() => {
  const decoded = decodeDemoFiles(attrs.files);
  if (decoded) return decoded;
  const entry = attrs['nova-entry'] ?? attrs.novaEntry;
  const code = attrs.vueCode;
  if (typeof entry !== 'string' || !entry || typeof code !== 'string' || !code) return null;
  return prepareDemoFiles({ [entry]: { filename: entry, code, entry: true } });
});

const shell = ref<HTMLElement | null>(null);
const canFullscreen = ref(false);
const fullscreen = ref(false);
const editorOpen = ref(false);
const Editor = defineAsyncComponent(() => import('./TopoDemoEditor.vue'));

function fullscreenElement(): Element | null {
  return document.fullscreenElement ?? null;
}

function onFullscreenChange() {
  fullscreen.value = fullscreenElement() === shell.value;
}

async function toggleFullscreen() {
  if (fullscreenElement() === shell.value) {
    await document.exitFullscreen?.().catch(() => {});
    return;
  }
  try {
    await shell.value?.requestFullscreen?.();
  } catch {
    // 浏览器拒绝全屏时保持内联模式可用
  }
}

function openEditor() {
  editorOpen.value = true;
}

let i18nObserver: MutationObserver | null = null;

function isCodeElement(node: Node | null): boolean {
  let cur: HTMLElement | null = node instanceof HTMLElement ? node : (node?.parentElement ?? null);
  while (cur && cur !== shell.value) {
    const tag = cur.tagName;
    if (tag === 'PRE' || tag === 'CODE' || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'CANVAS') return true;
    if (cur.classList.contains('vitepress-demo-plugin__code') || cur.classList.contains('vp-code')) return true;
    cur = cur.parentElement;
  }
  return false;
}

function translatePreviewSubtree(root: HTMLElement) {
  if (!isEn.value) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const val = node.nodeValue;
    if (val && /[\u4e00-\u9fff]/.test(val) && !isCodeElement(node)) {
      const next = translateDemoText(val);
      if (next !== val) node.nodeValue = next;
    }
    node = walker.nextNode();
  }
  const attrs = ['title', 'placeholder', 'aria-label'] as const;
  for (const el of root.querySelectorAll<HTMLElement>('[title], [placeholder], [aria-label]')) {
    if (isCodeElement(el)) continue;
    for (const attr of attrs) {
      const val = el.getAttribute(attr);
      if (val && /[\u4e00-\u9fff]/.test(val)) {
        const next = translateDemoText(val);
        if (next !== val) el.setAttribute(attr, next);
      }
    }
  }
}

onMounted(() => {
  canFullscreen.value = typeof shell.value?.requestFullscreen === 'function';
  document.addEventListener('fullscreenchange', onFullscreenChange);
  if (shell.value && isEn.value) {
    translatePreviewSubtree(shell.value);
    if (typeof MutationObserver !== 'undefined') {
      i18nObserver = new MutationObserver(() => {
        if (shell.value && isEn.value) translatePreviewSubtree(shell.value);
      });
      i18nObserver.observe(shell.value, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
  }
});

onBeforeUnmount(() => {
  i18nObserver?.disconnect();
  i18nObserver = null;
  document.removeEventListener('fullscreenchange', onFullscreenChange);
  if (fullscreenElement() === shell.value) void document.exitFullscreen?.().catch(() => {});
});
</script>

<template>
  <div ref="shell" class="nova-demo-shell" :class="{ 'is-fullscreen': fullscreen }">
    <div class="nova-demo-shell__toolbar">
      <button
        v-if="canFullscreen"
        type="button"
        class="nova-demo-shell__button"
        :aria-label="fullscreen ? (isEn ? 'Exit fullscreen' : '退出全屏') : isEn ? 'Fullscreen' : '全屏查看'"
        :title="fullscreen ? (isEn ? 'Exit fullscreen' : '退出全屏') : isEn ? 'Fullscreen' : '全屏查看'"
        @click="toggleFullscreen"
      >
        <svg
          v-if="!fullscreen"
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
        </svg>
        <svg
          v-else
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
        </svg>
      </button>
      <button
        v-if="prepared"
        type="button"
        class="nova-demo-shell__button"
        :aria-label="isEn ? 'Edit source' : '编辑源码'"
        :title="isEn ? 'Edit source' : '编辑源码'"
        @click="openEditor"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    </div>
    <VitepressDemoBox v-bind="innerAttrs">
      <template v-for="(_, name) in $slots" #[name]="slotProps">
        <slot :name="name" v-bind="slotProps ?? {}" />
      </template>
    </VitepressDemoBox>
    <component
      :is="Editor"
      v-if="editorOpen && prepared"
      :files="prepared.files"
      :entry="prepared.entry"
      @close="editorOpen = false"
    />
  </div>
</template>
