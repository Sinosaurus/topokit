import { computed, onBeforeUnmount, onMounted, ref, type ComputedRef } from 'vue';

function readDomDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

/**
 * 同步宿主页面（VitePress 文档页或 @vue/repl 预览 iframe）明暗主题与 TopoView 画布主题（'dark' | 'light'）。
 * 不依赖 vitepress 运行时 API，可在独立预览沙盒中直接运行。
 */
export function useDemoTheme(): {
  isDark: ComputedRef<boolean>;
  topoTheme: ComputedRef<'dark' | 'light'>;
} {
  const darkRef = ref<boolean>(readDomDark());
  let observer: MutationObserver | null = null;

  onMounted(() => {
    darkRef.value = readDomDark();
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        darkRef.value = readDomDark();
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }
  });

  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
  });

  const isDark = computed(() => darkRef.value);
  const topoTheme = computed<'dark' | 'light'>(() => (darkRef.value ? 'dark' : 'light'));
  return { isDark, topoTheme };
}
