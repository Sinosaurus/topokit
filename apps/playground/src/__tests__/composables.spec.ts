import { computed, ref, shallowRef } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import {
  createTopoEngine,
  createTopologyDiffPlugin,
  VIEW_KEY_NONE,
  type TopoDocument,
  type TopoEngineInstance,
} from '@nova-cbb/topo-core';
import { useFlowAndAnalysis } from '../composables/useFlowAndAnalysis';
import { useWorkbenchPanels } from '../composables/useWorkbenchPanels';
import type { TopoViewExposed } from '../types';

function makePlaygroundDoc(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.graph.nodes = [
    { id: 'n1', type: 'router', label: 'Core-1', groupId: null, attrs: { status: 'up', ip: '10.0.0.1' } },
    { id: 'n2', type: 'switch', label: 'Agg-2', groupId: null, attrs: { status: 'degraded', ip: '10.0.0.2' } },
    { id: 'n3', type: 'server', label: 'App-3', groupId: null, attrs: { status: 'down', ip: '10.0.0.3' } },
  ];
  doc.graph.edges = [
    { id: 'e1', type: 'physical-link', source: 'n1', target: 'n2', directed: true, attrs: {} },
    { id: 'e2', type: 'logical-link', source: 'n2', target: 'n3', directed: true, attrs: {} },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = {
    n1: [0, 0],
    n2: [150, 0],
    n3: [300, 0],
  };
  return doc;
}

describe('playground composables (useFlowAndAnalysis & useWorkbenchPanels)', () => {
  it('runs N-hop, shortest path, search, and diff comparison in useFlowAndAnalysis', () => {
    const engine = createTopoEngine({ plugins: [createTopologyDiffPlugin()] });
    engine.load(makePlaygroundDoc());

    const engineInstance = shallowRef<TopoEngineInstance | null>(engine);
    const topoViewRef = ref<TopoViewExposed | null>({
      getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      setViewport: vi.fn(),
      fitView: vi.fn(),
      focusElement: vi.fn(),
      getSceneMetrics: () => ({
        canvasWidth: 800,
        canvasHeight: 600,
        camera: { x: 0, y: 0, zoom: 1 },
        positions: { n1: [0, 0], n2: [150, 0], n3: [300, 0] },
        zones: [],
      }),
    } as unknown as TopoViewExposed);
    const selectedIds = shallowRef<readonly string[]>(['n1', 'n3']);
    const selectedNodeIds = computed(() => [...selectedIds.value]);
    const revisionTick = ref(0);
    const locale = ref<'zh-CN' | 'en-US'>('zh-CN');
    const flashToast = vi.fn();

    const flow = useFlowAndAnalysis({
      engineInstance,
      topoViewRef,
      selectedIds,
      selectedNodeIds,
      revisionTick,
      locale,
      t: (k) => k,
      flashToast,
    });

    flow.searchQuery.value = 'Core-1';
    expect(flow.searchResults.value.some((h) => h.id === 'n1')).toBe(true);

    flow.handleRunNHop();
    expect(flow.analysisHighlight.value.has('n1')).toBe(true);
    expect(flow.analysisHighlight.value.has('n2')).toBe(true);

    flow.handleRunShortestPath();
    expect(flow.analysisHighlight.value.has('n3')).toBe(true);

    flow.captureDiffBaseline();
    expect(flow.diffBaseline.value).not.toBeNull();

    engine.execute('node.move', { ids: ['n1'], delta: { x: 20, y: 0 } });
    flow.toggleDiffCompare();
    expect(flow.diffActive.value).toBe(true);

    flow.clearDiffOverlay();
    expect(flow.diffActive.value).toBe(false);
  });

  it('computes minimap projection, inspector summary, and command palette in useWorkbenchPanels', () => {
    const engine = createTopoEngine({ plugins: [createTopologyDiffPlugin()] });
    engine.load(makePlaygroundDoc());

    const engineInstance = shallowRef<TopoEngineInstance | null>(engine);
    const topoViewRef = ref<TopoViewExposed | null>({
      getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      setViewport: vi.fn(),
      fitView: vi.fn(),
      focusElement: vi.fn(),
      getSceneMetrics: () => ({
        canvasWidth: 800,
        canvasHeight: 600,
        camera: { x: 0, y: 0, zoom: 1 },
        positions: { n1: [0, 0], n2: [150, 0], n3: [300, 0] },
        zones: [],
      }),
    } as unknown as TopoViewExposed);
    const selectedIds = shallowRef<readonly string[]>(['n1']);
    const selectedNodeIds = computed(() => [...selectedIds.value]);

    const panels = useWorkbenchPanels({
      engineInstance,
      topoViewRef,
      selectedIds,
      selectedNodeIds,
      themeId: ref('dark'),
      locale: ref('zh-CN'),
      revisionTick: ref(0),
      viewportTick: ref(0),
      liveTelemetryActive: ref(false),
      liveTelemetryVersion: ref(0),
      diffBaseline: shallowRef(null),
      diffActive: ref(false),
      diffSummaryText: ref(''),
      analysisHighlight: shallowRef(new Set()),
      flashToast: vi.fn(),
      toggleLiveTelemetry: vi.fn(),
      captureDiffBaseline: vi.fn(),
      toggleDiffCompare: vi.fn(),
      clearDiffOverlay: vi.fn(),
      handleRunNHop: vi.fn(),
      handleRunShortestPath: vi.fn(),
    });

    expect(panels.minimapProj.value?.nodes).toHaveLength(3);
    expect(panels.selectedPrimaryDetail.value).toBeTruthy();
    expect(panels.commandPaletteItems.value.length).toBeGreaterThan(0);
  });
});
