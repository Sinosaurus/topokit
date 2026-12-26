import { ref, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import type {
  EdgeRouteOverride,
  ElementId,
  LayoutAlgorithmName,
  TelemetrySnapshot,
  TopoEngineInstance,
} from '@kaiyangjs/core';
import { runDocumentIncrementalLayout, runDocumentLayout, runSubgraphLayout } from '@kaiyangjs/layout';
import { createTopologyAnonymizer, executeAiLayoutPlan, validatePrivateLlmEndpoint } from '@kaiyangjs/plugin-ai-layout';
import { LAYOUT_OPTIONS, type TopoViewExposed, type UiEdgeStyle } from '../types';

export interface GraphOperationsDeps {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  topoViewRef: Ref<TopoViewExposed | null>;
  selectedIds: ShallowRef<readonly ElementId[]>;
  selectedNodeIds: ComputedRef<ElementId[]>;
  selectedEdgeIds: ComputedRef<ElementId[]>;
  isReadonly: Ref<boolean>;
  zoneDim: Ref<string | null>;
  edgeAnchorMode: Ref<'edge' | 'center'>;
  exportScale: Ref<number>;
  revisionTick: Ref<number>;
  telemetrySnap: ShallowRef<TelemetrySnapshot | null>;
  nextDynamicIndex: () => number;
  flashToast: (msg: string) => void;
}

export function useGraphOperations(deps: GraphOperationsDeps) {
  const {
    engineInstance,
    topoViewRef,
    selectedIds,
    selectedNodeIds,
    selectedEdgeIds,
    isReadonly,
    zoneDim,
    edgeAnchorMode,
    exportScale,
    revisionTick,
    telemetrySnap,
    nextDynamicIndex,
    flashToast,
  } = deps;

  const selectedLayout = ref<LayoutAlgorithmName>('dagre');

  function toggleEdgeAnchorMode() {
    edgeAnchorMode.value = edgeAnchorMode.value === 'edge' ? 'center' : 'edge';
    flashToast(
      edgeAnchorMode.value === 'edge' ? '连线端点已切换为：边缘出发（清晰显示箭头）' : '连线端点已切换为：中心点出发'
    );
  }

  function handleRunLayout(algorithm: LayoutAlgorithmName = selectedLayout.value) {
    const eng = engineInstance.value;
    if (!eng || isReadonly.value) return;
    selectedLayout.value = algorithm;
    const doc = eng.getDocument();
    const nextPos = runDocumentLayout(doc, {
      algorithm,
      respectHardPins: false,
      nodeZones: eng.zones.getProjection().nodeZone,
    });
    const positions = Object.entries(nextPos).map(([id, value]) => ({ id, value }));
    eng.execute('node.setPosition', { positions }, { txLabel: `layout:${algorithm}` });
    revisionTick.value += 1;
    window.setTimeout(() => topoViewRef.value?.fitView?.(), 16);
    const label = LAYOUT_OPTIONS.find((o) => o.value === algorithm)?.label ?? algorithm;
    flashToast(`已应用全图「${label}」`);
  }

  function handleRunSelectionLayout(algorithm: LayoutAlgorithmName = selectedLayout.value) {
    const eng = engineInstance.value;
    if (!eng || isReadonly.value) return;
    const targets = selectedNodeIds.value;
    if (targets.length < 2) {
      flashToast('请先 Shift+框选 或 Shift+单击 至少 2 个节点再执行框选局部布局');
      return;
    }
    selectedLayout.value = algorithm;
    const doc = eng.getDocument();
    const nextPos = runSubgraphLayout(doc, targets, { algorithm, avoidOverlap: true, respectHardPins: true });
    const positions = Object.entries(nextPos).map(([id, value]) => ({ id, value }));
    if (positions.length === 0) return;
    eng.execute('node.setPosition', { positions }, { txLabel: `layout:selection:${algorithm}` });
    revisionTick.value += 1;
    const label = LAYOUT_OPTIONS.find((o) => o.value === algorithm)?.label ?? algorithm;
    flashToast(`已对选中的 ${positions.length} 个节点执行「${label}」（其余节点保持不动）`);
  }

  function handleRunIncrementalLayout(explicitTargets?: ElementId[], treatTargetsAsNew = false) {
    const eng = engineInstance.value;
    if (!eng || isReadonly.value) return;
    const doc = eng.getDocument();
    const targets = explicitTargets ?? (selectedNodeIds.value.length > 0 ? [...selectedNodeIds.value] : undefined);
    const nextPos = runDocumentIncrementalLayout(doc, {
      targetIds: targets,
      treatTargetsAsNew: treatTargetsAsNew || Boolean(targets && targets.length > 0),
    });
    const positions = Object.entries(nextPos).map(([id, value]) => ({ id, value }));
    if (positions.length === 0) {
      flashToast('未检测到重叠或待排布节点；可先框选节点或点击「新增 3 节点并增量布局」演示');
      return;
    }
    eng.execute('node.setPosition', { positions }, { txLabel: 'layout:incremental' });
    revisionTick.value += 1;
    flashToast(`增量布局完成：局部排布 ${positions.length} 个节点，其余节点 0 位移`);
  }

  function handleDemoIncrementalAdd() {
    const eng = engineInstance.value;
    if (!eng || isReadonly.value) return;
    const doc = eng.getDocument();
    const anchorId =
      selectedNodeIds.value[0] ?? (eng.state.getNode('sw-core-01') ? 'sw-core-01' : doc.graph.nodes[0]?.id);
    if (!anchorId) return;
    const anchorPos = doc.views[doc.activeView]?.positions[anchorId] ?? [400, 260];
    const addedIds: ElementId[] = [];
    const upsertNodes = [];
    const upsertEdges = [];
    for (let i = 0; i < 3; i++) {
      const idx = nextDynamicIndex();
      const nid = `node-inc-${idx}`;
      addedIds.push(nid);
      upsertNodes.push({
        id: nid,
        type: 'device-card',
        label: `增量节点-${idx}`,
        groupId: null,
        attrs: {
          deviceType: 'server',
          mgmtIp: `10.10.50.${10 + idx}`,
          subnet: '10.10.50.0/24',
          secZone: 'app',
          status: 'up',
          metrics: { cpu: 32 + i * 11 },
        },
      });
      upsertEdges.push({
        id: `e-inc-${idx}`,
        type: 'physical-link',
        source: anchorId,
        target: nid,
        directed: true,
        label: '10GE',
        attrs: { bandwidth: '10G' },
      });
    }
    eng.execute('graph.applyPatch', {
      upsertNodes,
      upsertEdges,
      attrsMerge: 'deep-merge',
      cascade: 'remove-edges',
    });
    eng.execute('node.setPosition', {
      positions: addedIds.map((id) => ({ id, value: [anchorPos[0], anchorPos[1]] as [number, number] })),
    });
    const nextPos = runDocumentIncrementalLayout(eng.getDocument(), {
      targetIds: addedIds,
      treatTargetsAsNew: true,
    });
    const positions = Object.entries(nextPos).map(([id, value]) => ({ id, value }));
    if (positions.length > 0) {
      eng.execute('node.setPosition', { positions }, { txLabel: 'layout:incremental-add' });
    }
    selectedIds.value = addedIds;
    revisionTick.value += 1;
    flashToast(
      `已在「${eng.state.getNode(anchorId)?.label ?? anchorId}」旁新增 3 个节点并完成增量布局（原有节点 0 位移）`
    );
  }

  function handleSimulatePrivateAiLayout() {
    const eng = engineInstance.value;
    if (!eng || isReadonly.value) return;
    validatePrivateLlmEndpoint('https://vllm.noc.corp.internal:8443/v1/chat/completions');
    const doc = eng.getDocument();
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
      flashToast(
        `私有模型 DSL 校验通过并执行（已脱敏 ${sanitized.nodes.length} 节点，影响 ${audit.affectedNodeCount} 节点，可单步撤销）`
      );
    }
  }

  function handleCreateGroup() {
    const eng = engineInstance.value;
    if (!eng || selectedIds.value.length === 0) return;
    const gid = eng.execute('group.create', {
      label: `业务集群-${nextDynamicIndex()}`,
      members: [...selectedIds.value],
    });
    selectedIds.value = [gid];
    revisionTick.value += 1;
  }

  function handleDetachFromGroup() {
    const eng = engineInstance.value;
    if (!eng || selectedIds.value.length === 0) return;
    const doc = eng.getDocument();
    const viewKey = eng.state.activeView;
    const positions = doc.views[viewKey]?.positions ?? {};
    const detachedNodeIds = new Set(selectedIds.value.filter((id) => Boolean(eng.state.getNode(id)?.groupId)));
    const affectedGroups = new Set<ElementId>();
    for (const nid of detachedNodeIds) {
      const gid = eng.state.getNode(nid)?.groupId;
      if (gid) affectedGroups.add(gid);
    }
    eng.transaction('toolbar-detach-group', (apply) => {
      for (const gid of affectedGroups) {
        const ch = eng.state.childrenOf(gid);
        const remNodes = ch.nodes.filter((nid) => !detachedNodeIds.has(nid));
        if (remNodes.length === 0 && ch.groups.length === 0) {
          const existingFrame = doc.views[viewKey]?.groupFrames?.[gid];
          if (!existingFrame) {
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            for (const nid of ch.nodes) {
              const p = positions[nid];
              if (!p) continue;
              if (p[0] - 80 < minX) minX = p[0] - 80;
              if (p[1] - 50 < minY) minY = p[1] - 50;
              if (p[0] + 80 > maxX) maxX = p[0] + 80;
              if (p[1] + 50 > maxY) maxY = p[1] + 50;
            }
            if (Number.isFinite(minX)) {
              apply({
                op: 'groupFrame.set',
                view: viewKey,
                id: gid,
                value: {
                  offset: { x: Math.round(minX - 24), y: Math.round(minY - 40) },
                  manualSize: {
                    width: Math.max(220, Math.round(maxX - minX + 48)),
                    height: Math.max(120, Math.round(maxY - minY + 64)),
                  },
                },
              });
            }
          }
        }
      }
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
    const doc = eng.getDocument();
    const targetEdges = selectedEdgeIds.value.length > 0 ? selectedEdgeIds.value : doc.graph.edges.map((e) => e.id);
    if (targetEdges.length === 0) return;

    const viewKey = eng.state.activeView;
    const curRoutes = doc.views[viewKey]?.edgeRoutes ?? {};

    eng.transaction(`edge.style:${style}`, (apply) => {
      for (const eid of targetEdges) {
        const prev = curRoutes[eid];
        const anchorExtras: Partial<EdgeRouteOverride> = {};
        if (prev?.anchorMode) anchorExtras.anchorMode = prev.anchorMode;
        if (prev?.sourceAnchor) anchorExtras.sourceAnchor = prev.sourceAnchor;
        if (prev?.targetAnchor) anchorExtras.targetAnchor = prev.targetAnchor;

        let route: EdgeRouteOverride | null = null;
        if (style === 'auto-curve') {
          route = Object.keys(anchorExtras).length > 0 ? { mode: 'auto-curve', ...anchorExtras } : null;
        } else if (style === 'straight') {
          route = { mode: 'straight', ...anchorExtras };
        } else if (style === 'orthogonal') {
          route = {
            mode: 'orthogonal',
            orthoOffset: prev?.mode === 'orthogonal' ? (prev.orthoOffset ?? 0) : 0,
            cornerRadius: 6,
            ...anchorExtras,
          };
        } else if (style === 'sharp-polyline') {
          const prevBends =
            prev?.mode === 'manual-bends' && prev.bends && prev.bends.length > 0
              ? prev.bends.map((b) => ({ ...b, smooth: false }))
              : [{ t: 0.5, n: 32, smooth: false }];
          route = { mode: 'manual-bends', bends: prevBends, ...anchorExtras };
        }
        apply({ op: 'route.set', view: viewKey, id: eid, value: route });
      }
    });
    revisionTick.value += 1;
  }

  function handleToggleAllGroups(collapse: boolean) {
    const eng = engineInstance.value;
    if (!eng) return;
    const doc = eng.getDocument();
    for (const g of doc.groups) {
      eng.execute('group.toggle', { groupId: g.id, state: collapse ? 'collapsed' : 'expanded' });
    }
    revisionTick.value += 1;
  }

  function handleInjectAlarmDevice() {
    const eng = engineInstance.value;
    if (!eng) return;
    const idx = nextDynamicIndex();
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
      positions: [{ id: nodeId, value: [740 + (idx % 3) * 60, 210 + (idx % 4) * 85] }],
    });
    selectedIds.value = [nodeId];
    revisionTick.value += 1;
  }

  async function handleExportSvg() {
    const eng = engineInstance.value;
    if (!eng) return;
    const { exportDocumentToSvg } = await import('@kaiyangjs/export-svg');
    const svg = exportDocumentToSvg(eng.getDocument(), eng.theme.getCurrent(), {
      engine: eng,
      collapsedGroups: eng.groups.getCollapsedIds(),
      watermark: 'Kaiyang Safe Vector Export',
    });
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `topokit-${zoneDim.value ?? 'free'}.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleExportPng() {
    const res = await topoViewRef.value?.exportFullGraphPng?.({
      scale: exportScale.value,
      bandHeight: 512,
      maxTileWidth: 4096,
    });
    if (!res) return;
    const blob = new Blob([res.png.slice()], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `topokit-${zoneDim.value ?? 'free'}-${res.plan.effectiveScale}x.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    telemetrySnap.value = topoViewRef.value?.getTelemetrySnapshot?.() ?? null;
    const clampTag = res.plan.clamped ? ' [已自动钳位]' : '';
    flashToast(
      `全图分块高清 PNG 导出完成：${res.plan.width}×${res.plan.height} @ ${res.plan.dpi} DPI（${res.bandCount} 条带 / ${res.tileCount} 瓦片）${clampTag}`
    );
  }

  return {
    selectedLayout,
    toggleEdgeAnchorMode,
    handleRunLayout,
    handleRunSelectionLayout,
    handleRunIncrementalLayout,
    handleDemoIncrementalAdd,
    handleSimulatePrivateAiLayout,
    handleCreateGroup,
    handleDetachFromGroup,
    handleApplyEdgeStyle,
    handleToggleAllGroups,
    handleInjectAlarmDevice,
    handleExportSvg,
    handleExportPng,
  };
}
