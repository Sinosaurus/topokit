<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, ref } from 'vue';
import type {
  BuiltinLocaleId,
  EdgeRouteOverride,
  ElementId,
  HitTarget,
  LayoutAlgorithmName,
  TelemetrySnapshot,
  TopoEngineInstance,
  ZoneInstance,
} from '@topo/core';
import { runDocumentLayout } from '@topo/layout';
import {
  computeNHopNeighborhood,
  findKShortestPaths,
  planAutoPeekExpand,
  searchTopologyElements,
  type SearchHit,
} from '@topo/plugin-pathfinder';
import { buildDynamicLegend, evaluateTopologyFilter } from '@topo/plugin-legend-filter';
import { computeMinimapProjection, minimapPointToCamera } from '@topo/plugin-minimap';
import { createTopologyAnonymizer, executeAiLayoutPlan, validatePrivateLlmEndpoint } from '@topo/plugin-ai-layout';
import type { TiledPngExportResult } from '@topo/export-png';
import { exportDocumentToSvg } from '@topo/export-svg';
import { createItNetDemoDocument, itNetPack } from '@topo/preset-itnet';
import { TopoView, type ActiveRenderBackend, type RendererPreference } from '@topo/vue';
import { installE2EBridge } from './e2e-bridge';
import { runBrowserE2ERegression, runBrowserStressPair, type E2ECheckRow, type StressBenchRow } from './e2e-suite';

interface TopoViewExposed {
  activeBackend?: ActiveRenderBackend;
  fitView?: () => void;
  focusNode?: (id: ElementId, zoom?: number) => void;
  setCamera?: (next: { tx?: number; ty?: number; zoom?: number }) => void;
  setRenderer?: (pref: RendererPreference) => void;
  getSceneMetrics?: () => {
    canvasWidth: number;
    canvasHeight: number;
    camera: { tx: number; ty: number; zoom: number };
    positions: Record<string, [number, number]>;
    zones: ZoneInstance[];
  } | null;
  getTelemetrySnapshot?: () => TelemetrySnapshot;
  captureRgbaSnapshot?: () => { width: number; height: number; rgba: Uint8Array } | null;
  exportFullGraphPng?: (opts?: {
    scale?: number;
    padding?: number;
    bandHeight?: number;
    maxTileWidth?: number;
    watermark?: string;
  }) => TiledPngExportResult | null;
}

const engineOptions = { domainPacks: [itNetPack] };
const initialDoc = createItNetDemoDocument();

const engineInstance = shallowRef<TopoEngineInstance | null>(null);
const topoViewRef = ref<TopoViewExposed | null>(null);

const selectedIds = shallowRef<readonly ElementId[]>([]);
const themeId = ref<'ops-dark' | 'light'>('ops-dark');
const zoneDim = ref<string | null>('securityDomain');
const rendererPref = ref<RendererPreference>('auto');
const activeBackend = ref<ActiveRenderBackend>('canvas2d');
const locale = ref<BuiltinLocaleId>('zh-CN');
const exportScale = ref<number>(2);
const isReadonly = ref(false);
const canUndo = ref(false);
const canRedo = ref(false);
const revisionTick = ref(0);
const viewportTick = ref(0);
const showHelpModal = ref(false);
const showBenchModal = ref(false);
const toastMessage = ref('');
const telemetrySnap = shallowRef<TelemetrySnapshot | null>(null);
let telemetryTimer = 0;
let uninstallE2EBridge: (() => void) | null = null;

const e2eRunning = ref(false);
const benchRunning = ref(false);
const benchNodeScale = ref<number>(2000);
const e2eChecks = ref<E2ECheckRow[]>([]);
const stressRows = ref<StressBenchRow[]>([]);

async function handleRunBrowserE2E() {
  if (e2eRunning.value) return;
  e2eRunning.value = true;
  try {
    e2eChecks.value = await runBrowserE2ERegression({
      renderer: rendererPref.value,
      theme: themeId.value,
      locale: locale.value,
    });
  } finally {
    e2eRunning.value = false;
  }
}

async function handleRunBrowserStress() {
  if (benchRunning.value) return;
  benchRunning.value = true;
  try {
    const { rows } = await runBrowserStressPair(benchNodeScale.value, 40);
    stressRows.value = [...stressRows.value, ...rows];
    if (rows.length === 2) {
      flashToast(
        `压测完成：${rows[0]!.scaleLabel}（${rows[0]!.result.backend} p95=${rows[0]!.result.p95Ms}ms / ${rows[1]!.result.backend} p95=${rows[1]!.result.p95Ms}ms）`
      );
    }
  } finally {
    benchRunning.value = false;
  }
}

function restoreDemoTopology() {
  const eng = engineInstance.value;
  if (!eng) return;
  eng.load(createItNetDemoDocument());
  zoneDim.value = 'securityDomain';
  revisionTick.value += 1;
  window.setTimeout(() => topoViewRef.value?.fitView?.(), 16);
  flashToast('已恢复默认 IT 网络示例拓扑');
}

function downloadBenchReportJson() {
  const payload = {
    generatedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    e2eChecks: e2eChecks.value,
    stressBenchmarks: stressRows.value,
    telemetry: topoViewRef.value?.getTelemetrySnapshot?.() ?? null,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `topokit-e2e-bench-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

onMounted(() => {
  telemetryTimer = window.setInterval(() => {
    telemetrySnap.value = topoViewRef.value?.getTelemetrySnapshot?.() ?? null;
  }, 1000);

  uninstallE2EBridge = installE2EBridge({
    getEngine: () => engineInstance.value,
    getActiveBackend: () => activeBackend.value,
    getLocale: () => locale.value,
    getThemeId: () => themeId.value,
    getZoneDim: () => zoneDim.value,
    getSelection: () => selectedIds.value,
    getTelemetrySnapshot: () => topoViewRef.value?.getTelemetrySnapshot?.() ?? null,
    setRenderer: pref => {
      rendererPref.value = pref;
      topoViewRef.value?.setRenderer?.(pref);
    },
    setLocale: loc => {
      locale.value = loc;
    },
    setTheme: theme => {
      themeId.value = theme;
    },
    setCamera: next => {
      topoViewRef.value?.setCamera?.(next);
      viewportTick.value += 1;
    },
    fitView: () => {
      topoViewRef.value?.fitView?.();
      viewportTick.value += 1;
    },
    exportFullGraphPng: opts => topoViewRef.value?.exportFullGraphPng?.(opts) ?? null,
    notifyDataChanged: () => {
      revisionTick.value += 1;
      viewportTick.value += 1;
    },
  });

  const params = new URLSearchParams(window.location.search);
  if (params.get('e2e') === '1') {
    showBenchModal.value = true;
    window.setTimeout(() => void handleRunBrowserE2E(), 300);
  }
});

onBeforeUnmount(() => {
  window.clearInterval(telemetryTimer);
  uninstallE2EBridge?.();
  uninstallE2EBridge = null;
});

function onBackendChange(ev: { kind: ActiveRenderBackend; reason: string }) {
  activeBackend.value = ev.kind;
  if (ev.reason !== 'init') {
    flashToast(`渲染后端切换为 ${ev.kind.toUpperCase()} (${ev.reason})`);
  }
}
let dynamicCounter = 1;

// 搜索、图例过滤与路径分析高亮状态
const searchQuery = ref('');
const disabledLegendKeys = ref<Set<string>>(new Set());
const analysisHighlight = shallowRef<Set<ElementId>>(new Set());
const analysisSummary = ref('');

type UiEdgeStyle = 'auto-curve' | 'straight' | 'orthogonal' | 'sharp-polyline';

function flashToast(msg: string) {
  toastMessage.value = msg;
  window.setTimeout(() => {
    if (toastMessage.value === msg) toastMessage.value = '';
  }, 3600);
}

function onReady(engine: TopoEngineInstance) {
  engineInstance.value = engine;
  revisionTick.value += 1;
  viewportTick.value += 1;
}

function onHistoryChange(state: { canUndo: boolean; canRedo: boolean }) {
  canUndo.value = state.canUndo;
  canRedo.value = state.canRedo;
  revisionTick.value += 1;
}

function handleUndo() {
  engineInstance.value?.history.undo();
}

function handleRedo() {
  engineInstance.value?.history.redo();
}

const selectedEdgeIds = computed(() => {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng) return [] as ElementId[];
  return selectedIds.value.filter(id => eng.state.getEdge(id) !== undefined);
});

const selectedNodeIds = computed(() => {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng) return [] as ElementId[];
  return selectedIds.value.filter(id => eng.state.getNode(id) !== undefined);
});

const canDetachSelection = computed(() => {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng || isReadonly.value) return false;
  return selectedIds.value.some(id => {
    const n = eng.state.getNode(id);
    if (n?.groupId) return true;
    const g = eng.state.getGroup(id);
    return Boolean(g?.parentId);
  });
});

// 动态图例与过滤求值
const legendItems = computed(() => {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng) return [];
  return buildDynamicLegend(eng.serialize());
});

function toggleLegendKey(key: string) {
  const next = new Set(disabledLegendKeys.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  disabledLegendKeys.value = next;
}

const mergedVisualSets = computed(() => {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng) {
    return { highlighted: undefined, dimmed: undefined };
  }
  const doc = eng.serialize();
  const hi = analysisHighlight.value;
  const dim = new Set<ElementId>();

  if (disabledLegendKeys.value.size > 0) {
    const evalRes = evaluateTopologyFilter(doc, {
      disabledLegendKeys: disabledLegendKeys.value,
      unmatchedBehavior: 'dim',
    });
    evalRes.dimmedNodes.forEach(id => dim.add(id));
    evalRes.dimmedEdges.forEach(id => dim.add(id));
  }

  if (hi.size > 0) {
    for (const n of doc.graph.nodes) {
      if (!hi.has(n.id)) dim.add(n.id);
    }
    for (const e of doc.graph.edges) {
      if (!hi.has(e.id)) dim.add(e.id);
    }
  }

  return {
    highlighted: hi.size > 0 ? hi : undefined,
    dimmed: dim.size > 0 ? dim : undefined,
  };
});

// 搜索与折叠分组自动展开定位
const searchResults = computed<SearchHit[]>(() => {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng || !searchQuery.value.trim()) return [];
  return searchTopologyElements(eng.serialize(), searchQuery.value, { maxResults: 8 });
});

function handleSelectSearchHit(hit: SearchHit) {
  const eng = engineInstance.value;
  if (!eng) return;
  const doc = eng.serialize();
  if (hit.kind === 'node' || hit.kind === 'group') {
    const toExpand = planAutoPeekExpand(doc, hit.id, eng.groups.getCollapsedIds());
    for (const gid of toExpand) {
      eng.execute('group.toggle', { groupId: gid, state: 'expanded' });
    }
    selectedIds.value = [hit.id];
    topoViewRef.value?.focusNode?.(hit.id, 1.15);
    if (toExpand.length > 0) {
      flashToast(`已自动展开 ${toExpand.length} 层折叠父分组并定位到「${hit.label}」`);
    }
  } else {
    selectedIds.value = [hit.id];
  }
  searchQuery.value = '';
  revisionTick.value += 1;
}

// 2 跳邻域与 Yen's K 最短路分析
function handleRunNHop() {
  const eng = engineInstance.value;
  if (!eng || selectedNodeIds.value.length === 0) return;
  const res = computeNHopNeighborhood(eng.serialize(), selectedNodeIds.value, { maxHops: 2 });
  const merged = new Set<ElementId>([...res.nodeIds, ...res.edgeIds]);
  analysisHighlight.value = merged;
  analysisSummary.value = `2 跳邻域：覆盖 ${res.nodeIds.size} 台设备、${res.edgeIds.size} 条链路`;
}

function handleRunShortestPath() {
  const eng = engineInstance.value;
  if (!eng || selectedNodeIds.value.length < 2) return;
  const src = selectedNodeIds.value[0]!;
  const dst = selectedNodeIds.value[1]!;
  const paths = findKShortestPaths(eng.serialize(), src, dst, { k: 2, respectDirected: false });
  if (paths.length === 0) {
    flashToast(`未找到 ${src} 与 ${dst} 之间的可达路径`);
    return;
  }
  const merged = new Set<ElementId>();
  for (const p of paths) {
    p.nodeIds.forEach(id => merged.add(id));
    p.edgeIds.forEach(id => merged.add(id));
  }
  analysisHighlight.value = merged;
  analysisSummary.value = `找到 ${paths.length} 条最短路（首选 ${paths[0]!.edgeIds.length} 跳：${paths[0]!.nodeIds.join(' → ')}）`;
}

function clearAnalysisHighlight() {
  analysisHighlight.value = new Set();
  analysisSummary.value = '';
}

// 自动复合布局 + 内网私有模型 AI 布局演示
function handleRunLayout(algorithm: LayoutAlgorithmName) {
  const eng = engineInstance.value;
  if (!eng || isReadonly.value) return;
  const doc = eng.serialize();
  const nextPos = runDocumentLayout(doc, { algorithm, respectHardPins: false });
  const positions = Object.entries(nextPos).map(([id, value]) => ({ id, value }));
  eng.execute('node.setPosition', { positions }, { txLabel: `layout:${algorithm}` });
  revisionTick.value += 1;
  window.setTimeout(() => topoViewRef.value?.fitView?.(), 16);
}

function handleSimulatePrivateAiLayout() {
  const eng = engineInstance.value;
  if (!eng || isReadonly.value) return;
  // 1. 验证内网端点安全守卫
  validatePrivateLlmEndpoint('https://vllm.noc.corp.internal:8443/v1/chat/completions');
  // 2. 构建脱敏上下文 -> 模拟私有模型返回伪名 DSL -> 本地还原并确定性求解
  const doc = eng.serialize();
  const anonymizer = createTopologyAnonymizer(doc, { anonymizeIds: true });
  const sanitized = anonymizer.buildSanitizedContext();
  const firstPseudoNode = sanitized.nodes[0]?.id ?? 'N_0001';

  const rawAiDsl = {
    dslVersion: '1.0' as const,
    intent: {
      utterance: '按安全域分区并执行自顶向下分层重排',
      summary: 'Intranet Private LLM Layered Plan',
    },
    scope: { kind: 'all' as const },
    actions: [
      { op: 'switchDimension' as const, dimensionId: 'securityDomain' },
      { op: 'unpin' as const, selector: { kind: 'ids' as const, ids: [firstPseudoNode] } },
      { op: 'setLayout' as const, target: { kind: 'root' as const }, layout: { algorithm: 'dagre' as const } },
    ],
  };

  const restoredPlan = anonymizer.deanonymizePlan(rawAiDsl);
  const { validation, audit } = executeAiLayoutPlan(eng, restoredPlan);
  if (validation.ok && audit) {
    zoneDim.value = 'securityDomain';
    revisionTick.value += 1;
    window.setTimeout(() => topoViewRef.value?.fitView?.(), 16);
    flashToast(`私有模型 DSL 校验通过并执行（已脱敏 ${sanitized.nodes.length} 节点，影响 ${audit.affectedNodeCount} 节点，可单步撤销）`);
  }
}

function handleCreateGroup() {
  const eng = engineInstance.value;
  if (!eng || selectedIds.value.length === 0) return;
  const gid = eng.execute('group.create', {
    label: `业务集群-${dynamicCounter++}`,
    members: [...selectedIds.value],
  });
  selectedIds.value = [gid];
  revisionTick.value += 1;
}

function handleDetachFromGroup() {
  const eng = engineInstance.value;
  if (!eng || selectedIds.value.length === 0) return;
  eng.transaction('toolbar-detach-group', apply => {
    for (const id of selectedIds.value) {
      const n = eng.state.getNode(id);
      if (n?.groupId) {
        const fallbackParent = eng.state.getGroup(n.groupId)?.parentId ?? null;
        apply({ op: 'node.update', id, patch: { groupId: fallbackParent } });
      }
      const g = eng.state.getGroup(id);
      if (g?.parentId) {
        const grandParent = eng.state.getGroup(g.parentId)?.parentId ?? null;
        apply({ op: 'group.update', id, patch: { parentId: grandParent } });
      }
    }
  });
  revisionTick.value += 1;
}

function handleApplyEdgeStyle(style: UiEdgeStyle) {
  const eng = engineInstance.value;
  if (!eng || isReadonly.value) return;
  const doc = eng.serialize();
  const targetEdges =
    selectedEdgeIds.value.length > 0 ? selectedEdgeIds.value : doc.graph.edges.map(e => e.id);
  if (targetEdges.length === 0) return;

  const viewKey = eng.state.activeView;
  const curRoutes = doc.views[viewKey]?.edgeRoutes ?? {};

  eng.transaction(`edge.style:${style}`, apply => {
    for (const eid of targetEdges) {
      let route: EdgeRouteOverride | null = null;
      if (style === 'auto-curve') {
        route = null;
      } else if (style === 'straight') {
        route = { mode: 'straight' };
      } else if (style === 'orthogonal') {
        const prev = curRoutes[eid];
        route = {
          mode: 'orthogonal',
          orthoOffset: prev?.mode === 'orthogonal' ? (prev.orthoOffset ?? 0) : 0,
          cornerRadius: 6,
        };
      } else if (style === 'sharp-polyline') {
        const prev = curRoutes[eid];
        const prevBends =
          prev?.mode === 'manual-bends' && prev.bends && prev.bends.length > 0
            ? prev.bends.map(b => ({ ...b, smooth: false }))
            : [{ t: 0.5, n: 32, smooth: false }];
        route = { mode: 'manual-bends', bends: prevBends };
      }
      apply({ op: 'route.set', view: viewKey, id: eid, value: route });
    }
  });
  revisionTick.value += 1;
}

function handleToggleAllGroups(collapse: boolean) {
  const eng = engineInstance.value;
  if (!eng) return;
  const doc = eng.serialize();
  for (const g of doc.groups) {
    eng.execute('group.toggle', {
      groupId: g.id,
      state: collapse ? 'collapsed' : 'expanded',
    });
  }
  revisionTick.value += 1;
}

function handleInjectAlarmDevice() {
  const eng = engineInstance.value;
  if (!eng) return;
  const idx = dynamicCounter++;
  const nodeId = `srv-burst-${idx}`;
  eng.execute('graph.applyPatch', {
    upsertNodes: [
      {
        id: nodeId,
        type: 'device-card',
        label: `扩容计算节点-0${idx}`,
        groupId: null,
        attrs: {
          deviceType: 'server',
          mgmtIp: `10.10.30.${100 + idx}`,
          subnet: '10.10.30.0/24',
          secZone: 'app',
          status: 'degraded',
          alarmCount: 3,
          metrics: { cpu: 86 },
        },
      },
    ],
    upsertEdges: [
      {
        id: `e-burst-a-${idx}`,
        type: 'physical-link',
        source: 'sw-core-01',
        target: nodeId,
        directed: true,
        label: '10GE-主',
        attrs: { bandwidth: '10G' },
      },
      {
        id: `e-burst-b-${idx}`,
        type: 'logical-link',
        source: 'sw-core-01',
        target: nodeId,
        directed: true,
        label: 'VXLAN-备',
        attrs: { bandwidth: '10G' },
      },
    ],
    attrsMerge: 'deep-merge',
    cascade: 'remove-edges',
  });
  eng.execute('node.setPosition', {
    positions: [{ id: nodeId, value: [740 + ((idx % 3) * 60), 210 + ((idx % 4) * 85)] }],
  });
  selectedIds.value = [nodeId];
  revisionTick.value += 1;
}

function handleExportSvg() {
  const eng = engineInstance.value;
  if (!eng) return;
  const svg = exportDocumentToSvg(eng.serialize(), eng.theme.getCurrent(), {
    collapsedGroups: eng.groups.getCollapsedIds(),
    watermark: 'TopoKit Safe Vector Export',
  });
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `topokit-${zoneDim.value ?? 'free'}.svg`;
  a.click();
  URL.revokeObjectURL(url);
}

function handleExportPng() {
  const res = topoViewRef.value?.exportFullGraphPng?.({
    scale: exportScale.value,
    bandHeight: 512,
    maxTileWidth: 4096,
  });
  if (!res) return;
  const blob = new Blob([res.png.buffer as ArrayBuffer], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `topokit-${zoneDim.value ?? 'free'}-${res.plan.effectiveScale}x.png`;
  a.click();
  URL.revokeObjectURL(url);
  telemetrySnap.value = topoViewRef.value?.getTelemetrySnapshot?.() ?? null;
  const clampTag = res.plan.clamped ? ' [已自动钳位]' : '';
  flashToast(
    `全图分块高清 PNG 导出完成：${res.plan.width}×${res.plan.height} @ ${res.plan.dpi} DPI（${res.bandCount} 条带 / ${res.tileCount} 瓦片）${clampTag}`
  );
}

// 右下角缩略导航器投影与点击跳转
const MINIMAP_W = 200;
const MINIMAP_H = 132;
let minimapDragging = false;

const minimapProj = computed(() => {
  void revisionTick.value;
  void viewportTick.value;
  const metrics = topoViewRef.value?.getSceneMetrics?.();
  const eng = engineInstance.value;
  if (!metrics || !eng) return null;
  const vis = eng.getVisibleProjection();
  const nodes = Array.from(vis.visibleNodes)
    .map(id => {
      const p = metrics.positions[id];
      return p ? { id, x: p[0], y: p[1] } : null;
    })
    .filter((x): x is { id: string; x: number; y: number } => x !== null);

  return computeMinimapProjection({
    minimapWidth: MINIMAP_W,
    minimapHeight: MINIMAP_H,
    canvasWidth: metrics.canvasWidth,
    canvasHeight: metrics.canvasHeight,
    camera: metrics.camera,
    nodes,
    zones: metrics.zones.map(z => ({ key: z.key, frame: z.frame })),
  });
});

function panFromMinimapEvent(e: PointerEvent) {
  const proj = minimapProj.value;
  const metrics = topoViewRef.value?.getSceneMetrics?.();
  if (!proj || !metrics) return;
  const el = e.currentTarget as HTMLElement;
  const rect = el.getBoundingClientRect();
  const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  const nextCam = minimapPointToCamera(
    pt,
    proj,
    metrics.canvasWidth,
    metrics.canvasHeight,
    metrics.camera.zoom
  );
  topoViewRef.value?.setCamera?.(nextCam);
  viewportTick.value += 1;
}

function onMinimapDown(e: PointerEvent) {
  minimapDragging = true;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  panFromMinimapEvent(e);
}

function onMinimapMove(e: PointerEvent) {
  if (!minimapDragging) return;
  panFromMinimapEvent(e);
}

function onMinimapUp() {
  minimapDragging = false;
}

function inspectHover(target: HitTarget) {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng || !target.id) return null;
  if (target.kind === 'node') {
    const n = eng.state.getNode(target.id);
    if (!n) return null;
    return {
      badge: '设备节点',
      title: n.label ?? n.id,
      rows: [
        ['ID', n.id],
        ['所属分组', n.groupId ?? '未分组'],
        ['管理 IP', String(n.attrs.mgmtIp ?? '-')],
        ['安全域', String(n.attrs.secZone ?? '-')],
        ['网段', String(n.attrs.subnet ?? '-')],
        ['状态', String(n.attrs.status ?? 'up')],
      ],
    };
  }
  if (target.kind === 'edge' || target.kind === 'edge-label') {
    const e = eng.state.getEdge(target.id);
    if (!e) return null;
    const ov = eng.state.getView(eng.state.activeView)?.edgeRoutes?.[e.id];
    return {
      badge: '链路',
      title: e.label ?? e.id,
      rows: [
        ['源 → 宿', `${e.source} → ${e.target}`],
        ['路由模式', ov?.mode ?? 'auto-curve'],
        ['类型', e.type],
      ],
    };
  }
  if (target.kind === 'group' || target.kind === 'group-header') {
    const g = eng.state.getGroup(target.id);
    if (!g) return null;
    return {
      badge: 'UI 分组',
      title: g.label ?? g.id,
      rows: [
        ['父分组', g.parentId ?? '顶层'],
        ['状态', eng.groups.getPhase(g.id).phase],
      ],
    };
  }
  return null;
}

const statsSummary = computed(() => {
  void revisionTick.value;
  const eng = engineInstance.value;
  if (!eng) return { nodes: 0, edges: 0, groups: 0, activeView: '__none__' };
  const doc = eng.serialize();
  return {
    nodes: doc.graph.nodes.length,
    edges: doc.graph.edges.length,
    groups: doc.groups.length,
    activeView: doc.activeView,
  };
});
</script>

<template>
  <div class="workbench" :class="themeId === 'light' ? 'is-light' : 'is-dark'">
    <header class="toolbar">
      <div class="brand">
        <span class="dot"></span>
        <strong>TopoKit</strong>
        <div class="search-box">
          <input
            v-model="searchQuery"
            type="text"
            placeholder="搜索设备名 / IP / 分组..."
          />
          <ul v-if="searchResults.length > 0" class="search-dropdown">
            <li
              v-for="hit in searchResults"
              :key="`${hit.kind}:${hit.id}`"
              @click="handleSelectSearchHit(hit)"
            >
              <span class="hit-kind">{{ hit.kind }}</span>
              <strong>{{ hit.label }}</strong>
              <code>{{ hit.id }}</code>
            </li>
          </ul>
        </div>
      </div>

      <div class="controls">
        <label class="ctrl-item">
          <span>分区</span>
          <select :value="zoneDim ?? ''" @change="zoneDim = ($event.target as HTMLSelectElement).value || null">
            <option value="securityDomain">安全域</option>
            <option value="subnet">IP 网段</option>
            <option value="deviceType">设备类型</option>
            <option value="">自由视图</option>
          </select>
        </label>

        <div class="btn-group" role="group" aria-label="自动布局">
          <span class="grp-label">布局:</span>
          <button type="button" :disabled="isReadonly" @click="handleRunLayout('dagre')">分层</button>
          <button type="button" :disabled="isReadonly" @click="handleRunLayout('grid')">网格</button>
          <button type="button" :disabled="isReadonly" @click="handleRunLayout('radial')">同心圆</button>
          <button type="button" class="accent" :disabled="isReadonly" @click="handleSimulatePrivateAiLayout">AI排版</button>
        </div>

        <div class="btn-group" role="group" aria-label="连线线型">
          <span class="grp-label">{{ selectedEdgeIds.length ? `边(${selectedEdgeIds.length})` : '线型' }}:</span>
          <button type="button" :disabled="isReadonly" @click="handleApplyEdgeStyle('auto-curve')">曲线</button>
          <button type="button" :disabled="isReadonly" @click="handleApplyEdgeStyle('straight')">直线</button>
          <button type="button" :disabled="isReadonly" @click="handleApplyEdgeStyle('orthogonal')">90°正交</button>
          <button type="button" :disabled="isReadonly" @click="handleApplyEdgeStyle('sharp-polyline')">硬折线</button>
        </div>

        <div class="btn-group" role="group" aria-label="分组与分析">
          <button type="button" :disabled="selectedIds.length === 0 || isReadonly" @click="handleCreateGroup">
            建组({{ selectedIds.length }})
          </button>
          <button type="button" :disabled="!canDetachSelection" @click="handleDetachFromGroup">移出组</button>
          <button type="button" @click="handleToggleAllGroups(true)">全折</button>
          <button type="button" @click="handleToggleAllGroups(false)">全展</button>
          <button type="button" :disabled="selectedNodeIds.length === 0" @click="handleRunNHop">2跳邻域</button>
          <button type="button" :disabled="selectedNodeIds.length < 2" @click="handleRunShortestPath">最短路</button>
          <button v-if="analysisHighlight.size > 0" type="button" class="warn" @click="clearAnalysisHighlight">清除高亮</button>
        </div>

        <button type="button" :disabled="!canUndo || isReadonly" @click="handleUndo">撤销</button>
        <button type="button" :disabled="!canRedo || isReadonly" @click="handleRedo">重做</button>
        <button type="button" class="accent" :disabled="isReadonly" @click="handleInjectAlarmDevice">+告警节点</button>
        <label class="ctrl-item" title="渲染后端">
          <span>后端</span>
          <select v-model="rendererPref">
            <option value="auto">Auto ({{ activeBackend.toUpperCase() }})</option>
            <option value="webgl2">WebGL2</option>
            <option value="canvas2d">Canvas2D</option>
          </select>
        </label>
        <button type="button" @click="locale = locale === 'zh-CN' ? 'en-US' : 'zh-CN'">
          {{ locale === 'zh-CN' ? '中文' : 'EN' }}
        </button>
        <button type="button" @click="themeId = themeId === 'ops-dark' ? 'light' : 'ops-dark'">
          {{ themeId === 'ops-dark' ? '暗色' : '亮色' }}
        </button>
        <button type="button" @click="topoViewRef?.fitView?.()">自适应</button>
        <button type="button" @click="handleExportSvg">SVG</button>
        <div class="btn-group" role="group" aria-label="高清 PNG 导出">
          <select v-model.number="exportScale" title="全图导出倍率">
            <option :value="1">1x</option>
            <option :value="2">2x</option>
            <option :value="4">4x</option>
          </select>
          <button type="button" class="accent" @click="handleExportPng">全图PNG</button>
        </div>

        <label class="ctrl-check">
          <input v-model="isReadonly" type="checkbox" />
          <span>只读</span>
        </label>

        <button type="button" class="accent" @click="showBenchModal = true">E2E / 压测</button>
        <button type="button" class="help-btn" @click="showHelpModal = true">? 操作说明</button>
      </div>
    </header>

    <main class="stage">
      <TopoView
        ref="topoViewRef"
        :document="initialDoc"
        :engine-options="engineOptions"
        :theme="themeId"
        :zone-dimension="zoneDim"
        :renderer="rendererPref"
        :locale="locale"
        :readonly="isReadonly"
        :highlighted-ids="mergedVisualSets.highlighted"
        :dimmed-ids="mergedVisualSets.dimmed"
        v-model:selection="selectedIds"
        @ready="onReady"
        @history-change="onHistoryChange"
        @viewport-change="viewportTick++"
        @change="revisionTick++"
        @backend-change="onBackendChange"
      >
        <template #tooltip="{ target }">
          <div v-if="inspectHover(target)" class="tooltip-card">
            <div class="tt-head">
              <span class="tt-badge">{{ inspectHover(target)!.badge }}</span>
              <strong>{{ inspectHover(target)!.title }}</strong>
            </div>
            <div v-for="[k, v] in inspectHover(target)!.rows" :key="k" class="tt-row">
              <span>{{ k }}</span>
              <code>{{ v }}</code>
            </div>
          </div>
        </template>
      </TopoView>

      <!-- 顶部提示胶囊 -->
      <div v-if="toastMessage || analysisSummary" class="toast-banner">
        <span>{{ toastMessage || analysisSummary }}</span>
      </div>

      <!-- 左下角动态图例过滤器 -->
      <div class="legend-bar">
        <span class="legend-title">图例过滤 (点击切换):</span>
        <button
          v-for="item in legendItems"
          :key="item.key"
          type="button"
          class="legend-chip"
          :class="{ 'is-off': disabledLegendKeys.has(item.key) }"
          @click="toggleLegendKey(item.key)"
        >
          <span>{{ item.label }}</span>
          <strong>{{ item.count }}</strong>
        </button>
      </div>

      <!-- 右侧状态与速查栏 -->
      <aside class="inspector">
        <div class="panel-section">
          <h4>运行态与可观测性</h4>
          <p>渲染后端：<code>{{ activeBackend.toUpperCase() }}</code> · 语言：<code>{{ locale }}</code></p>
          <p>当前视图：<code>{{ statsSummary.activeView }}</code></p>
          <p>节点 / 链路 / 分组：<strong>{{ statsSummary.nodes }}</strong> / <strong>{{ statsSummary.edges }}</strong> / <strong>{{ statsSummary.groups }}</strong></p>
          <p v-if="telemetrySnap">
            帧耗时 p50/p95：<code>{{ telemetrySnap.metrics.frameMs.p50.toFixed(2) }} / {{ telemetrySnap.metrics.frameMs.p95.toFixed(2) }} ms</code>
          </p>
          <p v-if="telemetrySnap">
            拾取 p95：<code>{{ telemetrySnap.metrics.hitTestMs.p95.toFixed(2) }} ms</code> · 告警：<code>{{ telemetrySnap.counters.warningCount }}</code>
          </p>
          <p>已选中：<code>{{ selectedIds.length ? selectedIds.join(', ') : '无' }}</code></p>
        </div>
        <div class="panel-section">
          <h4>高频手势速查 <a href="#" @click.prevent="showHelpModal = true">[详细说明]</a></h4>
          <ul>
            <li><strong>拖入/拖出分组</strong>：节点拖入其他组框即移入；拖出原框 <code>&gt;28px</code>（或按住 <code>Alt</code>）即脱离</li>
            <li><strong>拖动分组</strong>：按住分组标题栏/框体/折叠卡片整体移动，拖入另一组可嵌套</li>
            <li><strong>90°正交与拐点</strong>：90°边拖动菱形滑块平移通道；<strong>双击连线</strong>加拐点（<code>Shift+双击</code>硬折角，双击拐点删除）</li>
            <li><strong>路径分析</strong>：<code>Shift+单击</code>选 2 台设备后点顶栏 <strong>最短路</strong></li>
          </ul>
        </div>
      </aside>

      <!-- 右下角可交互缩略导航器 Minimap -->
      <div
        v-if="minimapProj"
        class="minimap-card"
        :style="{ width: `${MINIMAP_W}px`, height: `${MINIMAP_H}px` }"
        @pointerdown="onMinimapDown"
        @pointermove="onMinimapMove"
        @pointerup="onMinimapUp"
      >
        <svg :width="MINIMAP_W" :height="MINIMAP_H">
          <rect
            v-for="z in minimapProj.zones"
            :key="z.key"
            :x="z.rect.x"
            :y="z.rect.y"
            :width="z.rect.width"
            :height="z.rect.height"
            fill="rgba(56, 189, 248, 0.08)"
            stroke="rgba(148, 163, 184, 0.35)"
            stroke-width="1"
          />
          <rect
            v-for="n in minimapProj.nodes"
            :key="n.id"
            :x="n.rect.x"
            :y="n.rect.y"
            :width="n.rect.width"
            :height="n.rect.height"
            rx="1.5"
            :fill="selectedIds.includes(n.id) ? '#38BDF8' : '#94A3B8'"
          />
          <rect
            :x="minimapProj.viewportRect.x"
            :y="minimapProj.viewportRect.y"
            :width="minimapProj.viewportRect.width"
            :height="minimapProj.viewportRect.height"
            fill="rgba(244, 63, 94, 0.12)"
            stroke="#F43F5E"
            stroke-width="1.4"
          />
        </svg>
        <span class="minimap-tag">缩略导航</span>
      </div>

      <!-- 完整交互说明模态框 -->
      <div v-if="showHelpModal" class="modal-mask" @click.self="showHelpModal = false">
        <div class="modal-card">
          <div class="modal-head">
            <h3>TopoKit 交互与功能操作说明</h3>
            <button type="button" @click="showHelpModal = false">关闭 ✕</button>
          </div>
          <div class="modal-body">
            <section>
              <h4>1. 画布视口与多选操作</h4>
              <p>• <strong>平移 / 缩放</strong>：空白处左键按住拖动平移；鼠标滚轮以光标为中心缩放；点击右下角<strong>缩略导航</strong>可快速跳转视口。</p>
              <p>• <strong>多选 / 框选</strong>：<code>Shift + 单击</code> 追加选中多台设备；空白处 <code>Shift + 左键拖动</code> 拉出矩形框选。</p>
            </section>
            <section>
              <h4>2. 节点与分组（Group）操作</h4>
              <p>• <strong>拖入分组</strong>：将节点拖到其他已展开分组框或已折叠分组卡片上方，目标框变青色并提示 <code>+ 释放移入「分组」</code>，松手即加入（跨业务分区会自动拆分为 <code>(1/2)</code>、<code>(2/2)</code> 片段）。</p>
              <p>• <strong>拖出分组</strong>：将组内节点拖出原分组框边界 <code>28 px</code> 以上（或按住 <code>Alt/Option</code> 拖动），弹出琥珀色 <code>↗ 释放移出当前分组</code> 后松手即脱离；也可用顶栏 <strong>移出组</strong> 按钮。</p>
              <p>• <strong>分组整体拖动与嵌套</strong>：按住分组标题栏（<code>⠿</code>）、虚线框背景或折叠态卡片（<code>📁</code>）即可带动全部成员刚体平移；将整个子分组拖入另一分组框可完成嵌套。</p>
              <p>• <strong>折叠 / 展开</strong>：点击分组右上角 <code>[−]</code> 或 <strong>双击分组标题栏/折叠卡片</strong> 原地折叠或展开。</p>
            </section>
            <section>
              <h4>3. 连线 4 种线型与拐点微调</h4>
              <p>• <strong>切换线型</strong>：单击选中某条连线（或不选任何连线代表作用于<strong>全图连线</strong>），点击顶栏 <strong>曲线 / 直线 / 90°正交 / 硬折线</strong> 一键切换。</p>
              <p>• <strong>90° 正交折线微调</strong>：选中 90° 连线后，拖动中段<strong>白色菱形滑块</strong>可左右/上下平移走线通道，所有转角始终保持严格 90°。</p>
              <p>• <strong>自由拐点增删</strong>：在任意连线上<strong>左键双击</strong>插入平滑拐点（<code>Shift + 双击</code> 插入尖角硬折线拐点），拖动白色圆点调整路径；<strong>双击已有拐点</strong>即可删除。</p>
            </section>
            <section>
              <h4>4. 搜索定位、路径分析与内网私有模型排版</h4>
              <p>• <strong>搜索自动展开定位</strong>：左上角搜索设备名称/IP/ID，若目标藏在已折叠分组内，点击结果会自动展开祖先分组并居中聚焦。</p>
              <p>• <strong>邻域与最短路</strong>：选中 1 台设备点 <strong>2跳邻域</strong>；<code>Shift+单击</code> 选中 2 台设备点 <strong>最短路</strong>（Yen's K 最短无环路径）。</p>
              <p>• <strong>AI 排版</strong>：演示内网私有部署 LLM 端点白名单校验、双向伪名脱敏、<code>AiLayoutPlan</code> 本地语义校验与单步可撤销执行（详见 <code>docs/06-组件使用与交互操作说明.md</code>）。</p>
            </section>
          </div>
        </div>
      </div>

      <div v-if="showBenchModal" class="modal-mask" @click.self="showBenchModal = false">
        <div class="modal-card bench-modal">
          <div class="modal-head">
            <h3>浏览器端 E2E 回归与性能压测台</h3>
            <button type="button" @click="showBenchModal = false">关闭 ✕</button>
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
              <button type="button" @click="restoreDemoTopology">恢复示例拓扑</button>
              <button type="button" :disabled="e2eChecks.length === 0 && stressRows.length === 0" @click="downloadBenchReportJson">
                导出 JSON 报告
              </button>
            </div>

            <section v-if="e2eChecks.length > 0">
              <h4>E2E 回归结果</h4>
              <table class="bench-table">
                <thead>
                  <tr><th>检查项</th><th>状态</th><th>详情</th></tr>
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
                  <tr><th>规模</th><th>后端</th><th>加载 (ms)</th><th>p50</th><th>p95</th><th>p99</th><th>Avg FPS</th></tr>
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
              <p>页面已挂载 <code>window.__TOPOKIT_E2E__</code>，支持 <code>?e2e=1</code> 自动执行回归，或在 Playwright / DevTools 中直接驱动全链路压测。</p>
            </section>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.workbench {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: #0b101b;
  color: #e2e8f0;
}
.workbench.is-light {
  background: #f1f5f9;
  color: #0f172a;
}
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 12px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 23, 42, 0.9);
  flex-wrap: wrap;
  z-index: 30;
}
.is-light .toolbar {
  background: rgba(255, 255, 255, 0.94);
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #38bdf8;
}
.search-box {
  position: relative;
  margin-left: 4px;
}
.search-box input {
  width: 176px;
  height: 27px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(15, 23, 42, 0.7);
  color: inherit;
  font-size: 12px;
}
.is-light .search-box input {
  background: #ffffff;
}
.search-dropdown {
  position: absolute;
  top: 31px;
  left: 0;
  width: 260px;
  list-style: none;
  border-radius: 7px;
  background: rgba(15, 23, 42, 0.97);
  border: 1px solid rgba(56, 189, 248, 0.4);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.4);
  overflow: hidden;
  z-index: 50;
}
.search-dropdown li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 9px;
  font-size: 11.5px;
  color: #f1f5f9;
  cursor: pointer;
}
.search-dropdown li:hover {
  background: rgba(56, 189, 248, 0.2);
}
.hit-kind {
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(56, 189, 248, 0.2);
  color: #38bdf8;
  font-size: 10px;
}
.controls {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.btn-group {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 5px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(15, 23, 42, 0.35);
}
.is-light .btn-group {
  background: rgba(241, 245, 249, 0.9);
}
.grp-label {
  font-size: 11px;
  opacity: 0.8;
  margin-right: 2px;
}
button, select {
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(30, 41, 59, 0.85);
  color: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.is-light button, .is-light select {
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
button.warn {
  border-color: #f59e0b;
  color: #f59e0b;
}
button.help-btn {
  background: #0284c7;
  border-color: #0284c7;
  color: #ffffff;
  font-weight: 600;
}
.ctrl-item, .ctrl-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
}
.stage {
  position: relative;
  flex: 1;
  min-height: 0;
}
.toast-banner {
  position: absolute;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(2, 132, 199, 0.92);
  color: #ffffff;
  font-size: 12px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3);
  pointer-events: none;
  z-index: 25;
}
.legend-bar {
  position: absolute;
  left: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.84);
  border: 1px solid rgba(148, 163, 184, 0.24);
  backdrop-filter: blur(8px);
  font-size: 11px;
}
.is-light .legend-bar {
  background: rgba(255, 255, 255, 0.9);
}
.legend-title {
  opacity: 0.78;
  margin-right: 2px;
}
.legend-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  font-size: 11px;
}
.legend-chip.is-off {
  opacity: 0.36;
  text-decoration: line-through;
}
.inspector {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 282px;
  padding: 11px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.84);
  border: 1px solid rgba(148, 163, 184, 0.24);
  backdrop-filter: blur(8px);
  font-size: 11.5px;
  line-height: 1.52;
  pointer-events: auto;
}
.is-light .inspector {
  background: rgba(255, 255, 255, 0.88);
}
.panel-section + .panel-section {
  margin-top: 9px;
  padding-top: 9px;
  border-top: 1px solid rgba(148, 163, 184, 0.18);
}
.panel-section h4 {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  margin-bottom: 4px;
  color: #38bdf8;
}
.panel-section h4 a {
  color: inherit;
  font-weight: 500;
  font-size: 11px;
}
.is-light .panel-section h4 {
  color: #0284c7;
}
.panel-section ul {
  padding-left: 15px;
}
.minimap-card {
  position: absolute;
  right: 12px;
  bottom: 12px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.28);
  overflow: hidden;
  cursor: crosshair;
}
.is-light .minimap-card {
  background: rgba(255, 255, 255, 0.9);
}
.minimap-tag {
  position: absolute;
  left: 6px;
  bottom: 4px;
  font-size: 10px;
  opacity: 0.65;
  pointer-events: none;
}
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
.tooltip-card {
  min-width: 196px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.95);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #f1f5f9;
  font-size: 11.5px;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
}
.tt-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}
.tt-badge {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(56, 189, 248, 0.2);
  color: #38bdf8;
  font-size: 10px;
}
.tt-row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  line-height: 1.5;
  color: #94a3b8;
}
.tt-row code {
  color: #e2e8f0;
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
