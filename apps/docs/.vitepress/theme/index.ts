import type { Theme as VitePressTheme } from 'vitepress';
import NovaTheme from 'vitepress-theme-nova';
import ArchitectureDiagram from './components/ArchitectureDiagram.vue';
import LifecycleDiagram from './components/LifecycleDiagram.vue';
import './custom.css';

// 在 vitepress-theme-nova 基础上叠加商务蓝主题、宽屏布局与全局图示组件
export default {
  extends: NovaTheme,
  enhanceApp(ctx) {
    NovaTheme.enhanceApp?.(ctx);
    ctx.app.component('ArchitectureDiagram', ArchitectureDiagram);
    ctx.app.component('LifecycleDiagram', LifecycleDiagram);
  },
} satisfies VitePressTheme;
