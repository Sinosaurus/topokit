import type { PanZoomBenchmarkResult } from './e2e-bridge';

export interface E2ECheckRow {
  name: string;
  pass: boolean;
  detail: string;
}

export interface StressBenchRow {
  scaleLabel: string;
  loadMs: number;
  result: PanZoomBenchmarkResult;
}

export async function runBrowserE2ERegression(defaults: {
  renderer: 'auto' | 'webgl2' | 'canvas2d';
  theme: 'dark' | 'light';
  locale: 'zh-CN' | 'en-US';
}): Promise<E2ECheckRow[]> {
  const api = window.__TOPOKIT_E2E__;
  if (!api) return [];
  const rows: E2ECheckRow[] = [];

  const st = api.getState();
  rows.push({
    name: '画布与初始拓扑挂载',
    pass: st.nodeCount >= 8 && st.edgeCount >= 11,
    detail: `${st.nodeCount} 节点 / ${st.edgeCount} 链路 / 后端 ${st.activeBackend.toUpperCase()}`,
  });

  const c2d = await api.setRenderer('canvas2d');
  const gl = await api.setRenderer('webgl2');
  await api.setRenderer(defaults.renderer);
  rows.push({
    name: '渲染后端切换 (Canvas2D ↔ WebGL2)',
    pass: c2d === 'canvas2d' && (gl === 'webgl2' || gl === 'canvas2d'),
    detail: `Canvas2D=${c2d}, WebGL2请求=${gl}`,
  });

  const lightRes = await api.setTheme('light');
  const darkRes = await api.setTheme('dark');
  await api.setTheme(defaults.theme);
  rows.push({
    name: '主题热切换 (Light ↔ Ops-Dark)',
    pass: lightRes === 'light' && darkRes === 'dark',
    detail: `light=${lightRes}, dark=${darkRes}`,
  });

  const enLabel = await api.setLocale('en-US');
  const zhLabel = await api.setLocale('zh-CN');
  await api.setLocale(defaults.locale);
  rows.push({
    name: 'i18n 多语言 ARIA 标签切换',
    pass: enLabel.length > 0 && zhLabel.length > 0 && enLabel !== zhLabel,
    detail: `EN="${enLabel}" | ZH="${zhLabel}"`,
  });

  const a11y = await api.runA11yKeyboardCheck();
  rows.push({
    name: 'a11y 键盘导航 + Undo + Esc',
    pass:
      a11y.hasRegionRole &&
      a11y.hasLiveRegion &&
      Boolean(a11y.tabSelectedId) &&
      Math.abs(a11y.movedDeltaX) > 0 &&
      a11y.undoRestored &&
      a11y.escapeCleared,
    detail: `选中=${a11y.tabSelectedId ?? '-'}, Δx=${a11y.movedDeltaX}, undo=${a11y.undoRestored}, esc=${a11y.escapeCleared}`,
  });

  const conn = await api.runEdgeConnectCheck();
  rows.push({
    name: '手动连线创建 (端口拖拽 + 连线模式 + Undo)',
    pass:
      conn.portDragCreated &&
      conn.portDragUndone &&
      conn.connectModeCreated &&
      conn.connectModeUndone,
    detail: conn.detail,
  });

  const png = await api.runTiledPngBenchmark({ scale: 2 });
  rows.push({
    name: '2x 全图分块高清 PNG 导出',
    pass: png.hasPngSignature && png.byteLength > 200 && (png.clamped ? png.dpi > 0 : png.dpi === 144),
    detail: `${png.width}×${png.height} @ ${png.dpi} DPI, ${png.bandCount} 条带/${png.tileCount} 瓦片, ${(png.byteLength / 1024).toFixed(1)} KB (${png.durationMs} ms)${png.clamped ? ' [大图自动钳位]' : ''}`,
  });

  return rows;
}

export async function runBrowserStressPair(
  nodeCount: number,
  frames = 40
): Promise<{ loadMs: number; rows: StressBenchRow[] }> {
  const api = window.__TOPOKIT_E2E__;
  if (!api) return { loadMs: 0, rows: [] };
  const edgeCount = nodeCount * 2;
  const loaded = await api.loadSyntheticScale({ nodeCount, edgeCount, seed: 42 });
  const scaleLabel = `${nodeCount}n / ${edgeCount}e`;
  const webglRes = await api.runPanZoomBenchmark({ frames, backend: 'webgl2' });
  const c2dRes = await api.runPanZoomBenchmark({ frames, backend: 'canvas2d' });
  return {
    loadMs: loaded.loadMs,
    rows: [
      { scaleLabel, loadMs: loaded.loadMs, result: webglRes },
      { scaleLabel, loadMs: loaded.loadMs, result: c2dRes },
    ],
  };
}
