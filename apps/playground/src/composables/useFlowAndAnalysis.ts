import { computed, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import {
  createHighlightLens,
  type BuiltinLocaleId,
  type ElementId,
  type HitTarget,
  type TopoDocument,
  type TopoEngineInstance,
  type TopologyDiffResult,
  type VisualLensSpec,
} from '@nova-cbb/topo-core';
import {
  computeNHopNeighborhood,
  findKShortestPaths,
  planAutoPeekExpand,
  searchTopologyElements,
  type SearchHit,
} from '@nova-cbb/topo-plugin-pathfinder';
import { buildDynamicLegend, evaluateTopologyFilter } from '@nova-cbb/topo-plugin-legend-filter';
import { getItNetEdgeTypeLabel, getItNetLegendLabels, getItNetStatusLabel } from '@nova-cbb/topo-preset-itnet';
import type { FlowAnimationState, FlowAnimationStep } from '@nova-cbb/topo-vue';
import type { TopoViewExposed } from '../types';

const LEGEND_TOKEN_SWATCH: Record<string, string> = {
  'color.level.normal': '#22C55E',
  'color.level.warning': '#F59E0B',
  'color.level.critical': '#EF4444',
  'color.level.unknown': '#94A3B8',
  'color.edge.default': '#64748B',
};

export interface FlowAndAnalysisDeps {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  topoViewRef: Ref<TopoViewExposed | null>;
  selectedIds: ShallowRef<readonly ElementId[]>;
  selectedNodeIds: ComputedRef<ElementId[]>;
  revisionTick: Ref<number>;
  locale: Ref<BuiltinLocaleId>;
  t: (key: string, params?: Record<string, string | number>) => string;
  flashToast: (msg: string) => void;
}

export function useFlowAndAnalysis(deps: FlowAndAnalysisDeps) {
  const { engineInstance, topoViewRef, selectedIds, selectedNodeIds, revisionTick, locale, t, flashToast } = deps;

  const searchQuery = ref('');
  const disabledLegendKeys = ref<Set<string>>(new Set());
  const analysisHighlight = shallowRef<Set<ElementId>>(new Set());
  const analysisSummary = ref('');

  const flowAnim = ref<FlowAnimationState | null>(null);
  const flowPlaying = ref(false);
  let flowTimer = 0;

  const liveTelemetryActive = ref(false);
  const liveTelemetryVersion = ref(0);
  let liveTelemetryTimer = 0;

  const diffBaseline = shallowRef<TopoDocument | null>(null);
  const diffActive = ref(false);
  const diffSummaryText = ref('');

  function getLegendSwatchColor(tokenOrColor: string): string {
    return (
      LEGEND_TOKEN_SWATCH[tokenOrColor] ??
      (tokenOrColor.startsWith('#') || tokenOrColor.startsWith('rgb') ? tokenOrColor : '#64748B')
    );
  }

  const legendItems = computed(() => {
    void revisionTick.value;
    const eng = engineInstance.value;
    if (!eng) return [];
    return buildDynamicLegend(eng.getDocument(), {
      labels: getItNetLegendLabels(locale.value),
    });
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
    if (!eng) return { highlighted: undefined, dimmed: undefined };
    const doc = eng.getDocument();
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

  /**
   * 呈现范式 v2.0：将图例过滤与路径追踪/邻域分析解耦为独立的纯 JSON VisualLensSpec 栈，
   * 由引擎按 priority 正交合成，不再依赖宿主页面手动拼接 highlightedIds / dimmedIds。
   */
  const activeLenses = computed<VisualLensSpec[]>(() => {
    void revisionTick.value;
    const eng = engineInstance.value;
    if (!eng) return [];
    const doc = eng.getDocument();
    const specs: VisualLensSpec[] = [];

    if (disabledLegendKeys.value.size > 0) {
      const evalRes = evaluateTopologyFilter(doc, {
        disabledLegendKeys: disabledLegendKeys.value,
        unmatchedBehavior: 'dim',
      });
      const dimNodeList = Array.from(evalRes.dimmedNodes);
      const dimEdgeList = Array.from(evalRes.dimmedEdges);
      if (dimNodeList.length > 0 || dimEdgeList.length > 0) {
        specs.push({
          id: 'playground:legend-filter',
          name: 'Legend Filter Lens',
          priority: 10,
          nodeRules:
            dimNodeList.length > 0
              ? [{ when: { op: 'in', path: 'id', values: dimNodeList }, state: 'dim' }]
              : [],
          edgeRules:
            dimEdgeList.length > 0
              ? [{ when: { op: 'in', path: 'id', values: dimEdgeList }, state: 'dim' }]
              : [],
        });
      }
    }

    const hi = analysisHighlight.value;
    if (hi.size > 0) {
      specs.push(
        createHighlightLens('playground:pathfinder', hi, {
          name: 'Pathfinder Analysis Lens',
          priority: 50,
          unmatchedPolicy: 'dim',
        })
      );
    }

    return specs;
  });

  const searchResults = computed<SearchHit[]>(() => {
    void revisionTick.value;
    const eng = engineInstance.value;
    if (!eng || !searchQuery.value.trim()) return [];
    return searchTopologyElements(eng.getDocument(), searchQuery.value, { maxResults: 8 });
  });

  function handleSelectSearchHit(hit: SearchHit) {
    const eng = engineInstance.value;
    if (!eng) return;
    const doc = eng.getDocument();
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

  function handleRunNHop() {
    const eng = engineInstance.value;
    if (!eng || selectedNodeIds.value.length === 0) return;
    const res = computeNHopNeighborhood(eng.getDocument(), selectedNodeIds.value, { maxHops: 2 });
    analysisHighlight.value = new Set<ElementId>([...res.nodeIds, ...res.edgeIds]);
    analysisSummary.value = `2 跳邻域：覆盖 ${res.nodeIds.size} 台设备、${res.edgeIds.size} 条链路`;
  }

  function handleRunShortestPath() {
    const eng = engineInstance.value;
    if (!eng || selectedNodeIds.value.length < 2) return;
    const src = selectedNodeIds.value[0]!;
    const dst = selectedNodeIds.value[1]!;
    const paths = findKShortestPaths(eng.getDocument(), src, dst, { k: 2, respectDirected: false });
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

  function stopFlowTimer() {
    if (flowTimer) {
      window.clearInterval(flowTimer);
      flowTimer = 0;
    }
  }

  function buildFlowSteps(startNodeId?: ElementId): FlowAnimationStep[] {
    const eng = engineInstance.value;
    if (!eng) return [];
    const doc = eng.getDocument();
    const nodeMap = new Map(doc.graph.nodes.map(n => [n.id, n]));
    const edgeMap = new Map(doc.graph.edges.map(e => [e.id, e]));

    if (!startNodeId) {
      const demoChain: Array<{ node: ElementId; edge?: ElementId; label: string }> = [
        { node: 'rt-wan-01', label: '边界接入' },
        { node: 'fw-dmz-01', edge: 'e-wan-fw1', label: 'DMZ 防火墙' },
        { node: 'sw-core-01', edge: 'e-fw1-sw1', label: '核心转发' },
        { node: 'srv-k8s-01', edge: 'e-sw1-srv1', label: '应用服务' },
        { node: 'srv-db-01', edge: 'e-srv1-db', label: '数据落库' },
      ];
      if (demoChain.every(item => nodeMap.has(item.node) && (!item.edge || edgeMap.has(item.edge)))) {
        return demoChain.map(item => ({
          nodeIds: [item.node],
          edgeIds: item.edge ? [item.edge] : [],
          label: item.label,
        }));
      }
    }

    const rootId = startNodeId ?? selectedNodeIds.value[0] ?? doc.graph.nodes[0]?.id;
    if (!rootId || !nodeMap.has(rootId)) return [];

    const visited = new Set<ElementId>([rootId]);
    const steps: FlowAnimationStep[] = [{ nodeIds: [rootId], edgeIds: [], label: nodeMap.get(rootId)?.label ?? rootId }];
    let frontier: ElementId[] = [rootId];

    for (let hop = 0; hop < 6 && frontier.length > 0; hop++) {
      const nextNodes: ElementId[] = [];
      const nextEdges: ElementId[] = [];
      const frontierSet = new Set(frontier);
      for (const e of doc.graph.edges) {
        if (frontierSet.has(e.source) && !visited.has(e.target)) {
          visited.add(e.target);
          nextNodes.push(e.target);
          nextEdges.push(e.id);
        } else if (!e.directed && frontierSet.has(e.target) && !visited.has(e.source)) {
          visited.add(e.source);
          nextNodes.push(e.source);
          nextEdges.push(e.id);
        }
      }
      if (nextNodes.length === 0) break;
      steps.push({ nodeIds: nextNodes, edgeIds: nextEdges, label: `第 ${steps.length + 1} 跳` });
      frontier = nextNodes;
    }
    return steps;
  }

  function startFlowInterval() {
    stopFlowTimer();
    flowPlaying.value = true;
    flowTimer = window.setInterval(() => {
      const cur = flowAnim.value;
      if (!cur || !cur.active || cur.steps.length === 0) {
        stopFlowTimer();
        flowPlaying.value = false;
        return;
      }
      flowAnim.value = { ...cur, currentStep: (cur.currentStep + 1) % cur.steps.length };
    }, 1150);
  }

  function startFlowAnimation(startNodeId?: ElementId) {
    const steps = buildFlowSteps(startNodeId);
    if (steps.length === 0) {
      flashToast('当前拓扑无可流转路径');
      return;
    }
    flowAnim.value = { active: true, steps, currentStep: 0, animated: true };
    startFlowInterval();
    flashToast(`已开启逐步流转动画（共 ${steps.length} 步）`);
  }

  function stepFlow(delta: number) {
    const cur = flowAnim.value;
    if (!cur || cur.steps.length === 0) return;
    stopFlowTimer();
    flowPlaying.value = false;
    const next = (cur.currentStep + delta + cur.steps.length) % cur.steps.length;
    flowAnim.value = { ...cur, currentStep: next };
  }

  function toggleFlowPlay() {
    if (!flowAnim.value) return;
    if (flowPlaying.value) {
      stopFlowTimer();
      flowPlaying.value = false;
    } else {
      startFlowInterval();
    }
  }

  function stopFlowAnimation() {
    stopFlowTimer();
    flowPlaying.value = false;
    flowAnim.value = null;
  }

  function toggleLiveTelemetry() {
    const eng = engineInstance.value;
    if (!eng) return;
    if (liveTelemetryActive.value) {
      window.clearInterval(liveTelemetryTimer);
      liveTelemetryTimer = 0;
      liveTelemetryActive.value = false;
      eng.liveMetrics.clearAll();
      liveTelemetryVersion.value = eng.liveMetrics.getVersion();
      flashToast('已停止实时遥测并清空瞬态覆盖层');
      return;
    }
    liveTelemetryActive.value = true;
    const pushTick = () => {
      const doc = eng.getDocument();
      const nodesPatch: Record<ElementId, Record<string, unknown>> = {};
      for (const n of doc.graph.nodes) {
        const cpu = Math.round(18 + Math.random() * 78);
        nodesPatch[n.id] = {
          cpu,
          status: cpu >= 88 ? 'critical' : cpu >= 72 ? 'warning' : 'normal',
        };
      }
      liveTelemetryVersion.value = eng.liveMetrics.patch({ nodes: nodesPatch });
    };
    pushTick();
    liveTelemetryTimer = window.setInterval(pushTick, 500);
    flashToast('已开启 2Hz 高频瞬态遥测（完全旁路 Undo 栈）');
  }

  function captureDiffBaseline() {
    const eng = engineInstance.value;
    if (!eng) return;
    diffBaseline.value = eng.serialize();
    diffActive.value = false;
    diffSummaryText.value = '';
    eng.plugins.executeCommand('diff.clear', undefined);
    flashToast('已记录当前拓扑基线，修改节点/属性后可点击「对比拓扑 Diff」');
  }

  function toggleDiffCompare() {
    const eng = engineInstance.value;
    if (!eng) return;
    if (diffActive.value) {
      clearDiffOverlay();
      return;
    }
    if (!diffBaseline.value) {
      captureDiffBaseline();
      return;
    }
    const res = eng.plugins.executeCommand<{ baseDoc: TopoDocument }, TopologyDiffResult>('diff.compare', {
      baseDoc: diffBaseline.value,
    });
    diffActive.value = true;
    const s = res.summary;
    diffSummaryText.value = `+${s.addedNodes} / ~${s.modifiedNodes} / -${s.removedNodes}`;
    revisionTick.value += 1;
    flashToast(
      s.totalChanges > 0
        ? `Diff 对比完成：新增 ${s.addedNodes} / 变更 ${s.modifiedNodes} / 删除 ${s.removedNodes} 节点`
        : '当前拓扑与基线完全一致（可增删或编辑节点后再次对比）'
    );
  }

  function clearDiffOverlay() {
    const eng = engineInstance.value;
    eng?.plugins.executeCommand('diff.clear', undefined);
    diffActive.value = false;
    diffSummaryText.value = '';
    revisionTick.value += 1;
  }

  let lastHoverKey = '';
  let lastHoverVal: { badge: string; title: string; rows: Array<[string, string]> } | null = null;

  function inspectHover(target: HitTarget) {
    const rev = revisionTick.value;
    const loc = locale.value;
    const key = `${rev}|${loc}|${target.kind}|${target.id ?? ''}`;
    if (key === lastHoverKey) return lastHoverVal;
    const val = computeInspectHover(target);
    lastHoverKey = key;
    lastHoverVal = val;
    return val;
  }

  function computeInspectHover(target: HitTarget): { badge: string; title: string; rows: Array<[string, string]> } | null {
    const eng = engineInstance.value;
    if (!eng || !target.id) return null;
    if (target.kind === 'node') {
      const n = eng.state.getNode(target.id);
      if (!n) return null;
      return {
        badge: t('tooltip.node'),
        title: n.label ?? n.id,
        rows: [
          ['ID', n.id],
          [t('tooltip.groupField'), n.groupId ?? t('tooltip.ungrouped')],
          [t('tooltip.mgmtIp'), String(n.attrs.mgmtIp ?? '-')],
          [t('tooltip.secZone'), String(n.attrs.secZone ?? '-')],
          [t('tooltip.subnet'), String(n.attrs.subnet ?? '-')],
          [t('tooltip.status'), getItNetStatusLabel(String(n.attrs.status ?? 'up'), locale.value)],
        ],
      };
    }
    if (target.kind === 'edge' || target.kind === 'edge-label') {
      if (target.id.startsWith('agg:mc:')) {
        const pair = target.id.slice('agg:mc:'.length).split('|');
        const srcRaw = (pair[0] ?? '').replace(/^grp:|^zone:/, '');
        const tgtRaw = (pair[1] ?? '').replace(/^grp:|^zone:/, '');
        const srcLabel = eng.state.getGroup(srcRaw)?.label ?? srcRaw;
        const tgtLabel = eng.state.getGroup(tgtRaw)?.label ?? tgtRaw;
        const srcG = eng.state.getGroup(srcRaw);
        const tgtG = eng.state.getGroup(tgtRaw);
        const doc = eng.getDocument();
        let count = 0;
        let alertCount = 0;
        if (srcG && tgtG) {
          const srcNodes = new Set(doc.graph.nodes.filter(n => n.groupId === srcRaw).map(n => n.id));
          const tgtNodes = new Set(doc.graph.nodes.filter(n => n.groupId === tgtRaw).map(n => n.id));
          for (const ed of doc.graph.edges) {
            const match =
              (srcNodes.has(ed.source) && tgtNodes.has(ed.target)) ||
              (tgtNodes.has(ed.source) && srcNodes.has(ed.target));
            if (!match) continue;
            count += 1;
            const sSt = String(eng.state.getNode(ed.source)?.attrs?.status ?? '');
            const tSt = String(eng.state.getNode(ed.target)?.attrs?.status ?? '');
            if (sSt === 'down' || tSt === 'down') alertCount += 1;
          }
        }
        return {
          badge: '跨簇主干',
          title: `${srcLabel} ↔ ${tgtLabel}`,
          rows: [
            ['聚合链路数', String(count)],
            ['涉故障链路', alertCount > 0 ? `${alertCount} 条` : '0 条'],
            ['交互提示', '单击两端星团查看聚光明细'],
          ],
        };
      }
      const e = eng.state.getEdge(target.id);
      if (!e) return null;
      const ov = eng.state.getView(eng.state.activeView)?.edgeRoutes?.[e.id];
      return {
        badge: t('tooltip.edge'),
        title: e.label ?? e.id,
        rows: [
          [t('tooltip.endpoints'), `${e.source} → ${e.target}`],
          [t('tooltip.routeMode'), ov?.mode ?? 'auto-curve'],
          [t('tooltip.type'), getItNetEdgeTypeLabel(e.type, locale.value)],
        ],
      };
    }
    if (target.kind === 'group' || target.kind === 'group-header') {
      const g = eng.state.getGroup(target.id);
      if (!g) return null;
      const phase = eng.groups.getPhase(g.id).phase;
      const doc = eng.getDocument();
      const memberIds = new Set<string>();
      let alertCount = 0;
      let warnCount = 0;
      for (const n of doc.graph.nodes) {
        if (n.groupId !== g.id) continue;
        memberIds.add(n.id);
        const st = String(n.attrs?.status ?? '').toLowerCase();
        const sev = String(n.attrs?.severity ?? '').toLowerCase();
        if (st === 'down' || st === 'error' || sev === 'critical' || n.attrs?.alarm === true) alertCount += 1;
        else if (st === 'degraded' || st === 'warn' || sev === 'warning') warnCount += 1;
      }
      let crossEdges = 0;
      const neighborGroups = new Set<string>();
      for (const ed of doc.graph.edges) {
        const sIn = memberIds.has(ed.source);
        const tIn = memberIds.has(ed.target);
        if (sIn === tIn) continue;
        crossEdges += 1;
        const otherId = sIn ? ed.target : ed.source;
        const otherGid = eng.state.getNode(otherId)?.groupId;
        if (otherGid) neighborGroups.add(otherGid);
      }
      const rows: Array<[string, string]> = [
        ['成员节点', `${memberIds.size} 台`],
        ['告警 / 警告', `${alertCount} 故障 · ${warnCount} 警告`],
      ];
      if (crossEdges > 0) {
        rows.push(['跨簇互联', `${neighborGroups.size} 星团 · ${crossEdges} 条链路`]);
      } else {
        rows.push([t('tooltip.parentGroup'), g.parentId ?? t('tooltip.topLevel')]);
        rows.push([t('tooltip.status'), t(`groupPhase.${phase}`)]);
      }
      rows.push(['交互提示', '单击聚光灯 · 双击下钻明细']);
      return {
        badge: crossEdges > 0 ? '星团' : t('tooltip.group'),
        title: g.label ?? g.id,
        rows,
      };
    }
    return null;
  }

  function disposeFlowAndTelemetry() {
    window.clearInterval(liveTelemetryTimer);
    stopFlowTimer();
  }

  return {
    searchQuery,
    disabledLegendKeys,
    analysisHighlight,
    analysisSummary,
    flowAnim,
    flowPlaying,
    liveTelemetryActive,
    liveTelemetryVersion,
    diffBaseline,
    diffActive,
    diffSummaryText,
    getLegendSwatchColor,
    legendItems,
    toggleLegendKey,
    mergedVisualSets,
    activeLenses,
    searchResults,
    handleSelectSearchHit,
    handleRunNHop,
    handleRunShortestPath,
    clearAnalysisHighlight,
    startFlowAnimation,
    stepFlow,
    toggleFlowPlay,
    stopFlowAnimation,
    toggleLiveTelemetry,
    captureDiffBaseline,
    toggleDiffCompare,
    clearDiffOverlay,
    inspectHover,
    disposeFlowAndTelemetry,
  };
}
