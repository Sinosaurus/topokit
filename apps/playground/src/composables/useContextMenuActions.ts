import { ref, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import {
  clonePlain,
  type EdgeRouteOverride,
  type ElementId,
  type HitTarget,
  type LayoutAlgorithmName,
  type NodeRecord,
  type PluginContextMenuContribution,
  type PluginMenuRuntimeContext,
  type Point,
  type StyleValue,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import { runSubgraphLayout } from '@kaiyangjs/layout';
import type { ContextMenuActionPayload, ContextMenuState, TopoViewExposed, UiEdgeStyle } from '../types';

export interface ContextMenuActionsDeps {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  topoViewRef: Ref<TopoViewExposed | null>;
  selectedIds: ShallowRef<readonly ElementId[]>;
  selectedNodeIds: ComputedRef<ElementId[]>;
  edgeAnchorMode: Ref<'edge' | 'center'>;
  canUndo: Ref<boolean>;
  canRedo: Ref<boolean>;
  isReadonly: Ref<boolean>;
  revisionTick: Ref<number>;
  nextDynamicIndex: () => number;
  t: (key: string, params?: Record<string, string | number>) => string;
  flashToast: (msg: string) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleRunNHop: () => void;
  startFlowAnimation: (startNodeId?: ElementId) => void;
  handleRunSelectionLayout: (algorithm?: LayoutAlgorithmName) => void;
  handleRunIncrementalLayout: (explicitTargets?: ElementId[], treatTargetsAsNew?: boolean) => void;
  handleDetachFromGroup: () => void;
  handleCreateGroup: () => void;
  handleApplyEdgeStyle: (style: UiEdgeStyle) => void;
}

export function useContextMenuActions(deps: ContextMenuActionsDeps) {
  const {
    engineInstance,
    topoViewRef,
    selectedIds,
    selectedNodeIds,
    edgeAnchorMode,
    canUndo,
    canRedo,
    isReadonly,
    revisionTick,
    nextDynamicIndex,
    t,
    flashToast,
    handleUndo,
    handleRedo,
    handleRunNHop,
    startFlowAnimation,
    handleRunSelectionLayout,
    handleRunIncrementalLayout,
    handleDetachFromGroup,
    handleCreateGroup,
    handleApplyEdgeStyle,
  } = deps;

  let activePluginMenuItems: PluginContextMenuContribution[] = [];
  let activePluginMenuCtx: PluginMenuRuntimeContext | null = null;

  const ctxMenu = ref<ContextMenuState>({
    visible: false,
    kind: 'canvas',
    targetId: null,
    targetLabel: '画布',
    clientX: 0,
    clientY: 0,
    worldX: 0,
    worldY: 0,
    selectedNodeCount: 0,
    isPinned: false,
    hasGroup: false,
    isGroupCollapsed: false,
    hasParentGroup: false,
    edgeMode: 'auto-curve',
    edgeAnchorMode: 'edge',
    isFlowHighlighted: false,
    isFixedLod: false,
    snapToGrid: false,
    canUndo: false,
    canRedo: false,
    readonly: false,
    hiddenCount: 0,
    availableGroups: [],
  });

  function handleContextMenuReopen(e: MouseEvent) {
    ctxMenu.value.visible = false;
    topoViewRef.value?.openContextMenuAt?.(e.clientX, e.clientY);
  }

  function onCanvasContextMenu(payload: { target: HitTarget; world: Point; screen: Point; client: Point }) {
    const eng = engineInstance.value;
    if (!eng) return;
    const doc = eng.getDocument();
    const view = doc.views[doc.activeView];
    const hit = payload.target;
    const selNodes = selectedIds.value.filter((id) => eng.state.getNode(id) !== undefined);

    let kind: ContextMenuState['kind'] = 'canvas';
    let targetId: ElementId | null = hit.id ?? null;
    let targetLabel = '画布空白处';
    let isPinned = false;
    let hasGroup = false;
    let isGroupCollapsed = false;
    let hasParentGroup = false;
    let edgeMode = 'auto-curve';
    let curEdgeAnchorMode: 'edge' | 'center' = edgeAnchorMode.value;
    let isFlowHighlighted = false;
    let isFixedLod = false;

    if (hit.kind === 'node' && hit.id && eng.state.getNode(hit.id)) {
      kind = 'node';
      const n = eng.state.getNode(hit.id)!;
      targetLabel = n.label ?? n.id;
      isPinned = Boolean(view?.pinned?.[n.id]);
      hasGroup = selNodes.some((id) => Boolean(eng.state.getNode(id)?.groupId));
      isFlowHighlighted = Boolean(n.attrs.flowHighlight);
      isFixedLod = Boolean(n.attrs.fixedLod || n.attrs.fixedSize);
    } else if (
      (hit.kind === 'edge' || hit.kind === 'edge-label') &&
      hit.id &&
      !hit.id.startsWith('agg:') &&
      eng.state.getEdge(hit.id)
    ) {
      kind = 'edge';
      const e = eng.state.getEdge(hit.id)!;
      targetLabel = e.label || `${e.source} → ${e.target}`;
      const ov = view?.edgeRoutes?.[e.id];
      if (ov?.mode === 'manual-bends' && ov.bends?.[0]?.smooth === false) edgeMode = 'sharp-polyline';
      else edgeMode = ov?.mode ?? 'auto-curve';
      curEdgeAnchorMode = ov?.anchorMode ?? edgeAnchorMode.value;
      isFlowHighlighted = Boolean(e.attrs.flowHighlight);
    } else if ((hit.kind === 'group' || hit.kind === 'group-header') && hit.id && eng.state.getGroup(hit.id)) {
      kind = 'group';
      const g = eng.state.getGroup(hit.id)!;
      targetLabel = g.label ?? g.id;
      isGroupCollapsed = eng.groups.getPhase(g.id).phase === 'collapsed';
      hasParentGroup = Boolean(g.parentId);
    } else {
      targetId = null;
    }

    const menuCtx: PluginMenuRuntimeContext = {
      kind,
      targetId: targetId ?? undefined,
      selectedNodeIds: selNodes,
      selectedEdgeIds: selectedIds.value.filter((id) => eng.state.getEdge(id) !== undefined),
    };
    activePluginMenuCtx = menuCtx;
    activePluginMenuItems = eng.plugins.getContextMenuItems(menuCtx);
    const pluginItems = activePluginMenuItems.map((it) => ({ id: it.id, label: it.label }));

    if (kind === 'edge' && isReadonly.value && pluginItems.length === 0) {
      ctxMenu.value.visible = false;
      return;
    }

    const hiddenInfo = eng.visibility.getHiddenIds();
    ctxMenu.value = {
      visible: true,
      kind,
      targetId,
      targetLabel,
      clientX: payload.client.x,
      clientY: payload.client.y,
      worldX: payload.world.x,
      worldY: payload.world.y,
      selectedNodeCount: selNodes.length,
      isPinned,
      hasGroup,
      isGroupCollapsed,
      hasParentGroup,
      edgeMode,
      edgeAnchorMode: curEdgeAnchorMode,
      isFlowHighlighted,
      isFixedLod,
      snapToGrid: Boolean(view?.settings.snapToGrid),
      canUndo: canUndo.value,
      canRedo: canRedo.value,
      readonly: isReadonly.value,
      hiddenCount: hiddenInfo.nodes.length + hiddenInfo.groups.length,
      availableGroups: doc.groups.map((g) => ({ id: g.id, label: g.label ?? g.id })),
      pluginItems,
    };
  }

  function handleContextMenuAction({ action, value }: ContextMenuActionPayload) {
    const eng = engineInstance.value;
    if (!eng) return;
    const st = ctxMenu.value;
    const doc = eng.getDocument();
    const viewKey = eng.state.activeView;
    const view = doc.views[viewKey];
    const nodeTargets =
      selectedNodeIds.value.length > 0 ? [...selectedNodeIds.value] : st.targetId ? [st.targetId] : [];

    if (action === 'plugin.menu' && typeof value === 'string') {
      const item = activePluginMenuItems.find((it) => it.id === value);
      if (item && activePluginMenuCtx) item.run(activePluginMenuCtx);
      return;
    }

    if (action === 'node.fill' && typeof value === 'string') {
      eng.execute('style.setOverride', { ids: nodeTargets, props: { fill: { literal: value } }, merge: true });
    } else if (action === 'node.stroke' && typeof value === 'string') {
      eng.execute('style.setOverride', { ids: nodeTargets, props: { stroke: { literal: value } }, merge: true });
    } else if (action === 'node.strokeWidth' && typeof value === 'number') {
      eng.execute('style.setOverride', { ids: nodeTargets, props: { strokeWidth: { literal: value } }, merge: true });
    } else if (action === 'node.rename' && st.targetId) {
      const cur = eng.state.getNode(st.targetId);
      if (!cur) return;
      const nextName = window.prompt('输入新的节点名称：', cur.label ?? cur.id);
      if (nextName !== null && nextName.trim()) {
        eng.transaction('ctx:node.rename', (apply) => {
          apply({ op: 'node.update', id: cur.id, patch: { label: nextName.trim() } });
        });
      }
    } else if (action === 'node.togglePin') {
      eng.execute('node.pin', {
        ids: nodeTargets,
        pin: st.isPinned ? null : { kind: 'hard', source: 'user' },
      });
      flashToast(st.isPinned ? '已取消节点位置固定' : '已固定节点位置');
    } else if (action === 'node.duplicate' && st.targetId) {
      const src = eng.state.getNode(st.targetId);
      if (!src) return;
      const newId = `${src.id}-copy-${nextDynamicIndex()}`;
      const p = view?.positions[src.id] ?? [st.worldX, st.worldY];
      eng.transaction('ctx:node.duplicate', (apply) => {
        apply({
          op: 'node.add',
          node: {
            ...clonePlain(src as NodeRecord),
            id: newId,
            label: `${src.label ?? src.id} (副本)`,
          },
        });
        apply({ op: 'position.set', view: viewKey, id: newId, value: [p[0] + 40, p[1] + 40] });
      });
      selectedIds.value = [newId];
    } else if (action === 'node.nhop') {
      handleRunNHop();
    } else if (action === 'node.toggleFlowHighlight') {
      const nextVal = !st.isFlowHighlighted;
      eng.transaction('ctx:node.flowHighlight', (apply) => {
        for (const nid of nodeTargets) {
          const n = eng.state.getNode(nid);
          if (!n) continue;
          apply({ op: 'node.update', id: nid, patch: { attrs: { ...n.attrs, flowHighlight: nextVal } } });
        }
      });
      flashToast(nextVal ? '已设为特殊加粗流转节点样式' : '已取消节点流转高亮样式');
    } else if (action === 'node.toggleFixedLod') {
      const nextVal = !st.isFixedLod;
      eng.transaction('ctx:node.fixedLod', (apply) => {
        for (const nid of nodeTargets) {
          const n = eng.state.getNode(nid);
          if (!n) continue;
          apply({
            op: 'node.update',
            id: nid,
            patch: { attrs: { ...n.attrs, fixedLod: nextVal, ...(nextVal ? {} : { fixedSize: false }) } },
          });
        }
      });
      flashToast(nextVal ? t('ctx.fixedLodOn') : t('ctx.fixedLodOff'));
    } else if (action === 'node.startFlow') {
      startFlowAnimation(st.targetId ?? nodeTargets[0]);
    } else if (action === 'node.align' && typeof value === 'string' && nodeTargets.length >= 2) {
      const pts = nodeTargets.map((id) => ({ id, p: view?.positions[id] ?? ([0, 0] as [number, number]) }));
      const xs = pts.map((x) => x.p[0]);
      const ys = pts.map((x) => x.p[1]);
      const targetX =
        value === 'left'
          ? Math.min(...xs)
          : value === 'right'
            ? Math.max(...xs)
            : (Math.min(...xs) + Math.max(...xs)) * 0.5;
      const targetY =
        value === 'top'
          ? Math.min(...ys)
          : value === 'bottom'
            ? Math.max(...ys)
            : (Math.min(...ys) + Math.max(...ys)) * 0.5;
      const isX = value === 'left' || value === 'right' || value === 'center-x';
      eng.execute(
        'node.setPosition',
        {
          positions: pts.map(({ id, p }) => ({
            id,
            value: (isX ? [targetX, p[1]] : [p[0], targetY]) as [number, number],
          })),
        },
        { txLabel: `align:${value}` }
      );
    } else if (action === 'node.distribute' && typeof value === 'string' && nodeTargets.length >= 3) {
      const pts = nodeTargets.map((id) => ({ id, p: view?.positions[id] ?? ([0, 0] as [number, number]) }));
      const isH = value === 'h';
      pts.sort((a, b) => (isH ? a.p[0] - b.p[0] : a.p[1] - b.p[1]));
      const first = isH ? pts[0]!.p[0] : pts[0]!.p[1];
      const last = isH ? pts[pts.length - 1]!.p[0] : pts[pts.length - 1]!.p[1];
      const step = (last - first) / (pts.length - 1);
      eng.execute(
        'node.setPosition',
        {
          positions: pts.map(({ id, p }, idx) => ({
            id,
            value: (isH ? [first + step * idx, p[1]] : [p[0], first + step * idx]) as [number, number],
          })),
        },
        { txLabel: `distribute:${value}` }
      );
    } else if (action === 'node.subLayout' && typeof value === 'string' && nodeTargets.length >= 2) {
      handleRunSelectionLayout(value as LayoutAlgorithmName);
    } else if (action === 'node.incrementalLayout' && nodeTargets.length >= 1) {
      handleRunIncrementalLayout(nodeTargets, true);
    } else if (action === 'node.detachGroup') {
      handleDetachFromGroup();
    } else if (action === 'node.createGroup') {
      handleCreateGroup();
    } else if (action === 'node.moveToGroup' && typeof value === 'string') {
      eng.execute('group.addMembers', { groupId: value, members: nodeTargets });
      const gLabel = eng.state.getGroup(value)?.label ?? value;
      flashToast(`已将 ${nodeTargets.length} 个节点移入「${gLabel}」`);
    } else if (action === 'node.resetSize') {
      eng.transaction('ctx:node.resetSize', (apply) => {
        for (const nid of nodeTargets) {
          const n = eng.state.getNode(nid);
          if (!n) continue;
          const nextAttrs = clonePlain((n.attrs ?? {}) as Record<string, unknown>);
          delete nextAttrs.size;
          apply({ op: 'node.update', id: nid, patch: { attrs: nextAttrs as never } });
        }
      });
      flashToast('已恢复节点默认大小');
    } else if (action === 'node.hide' && nodeTargets.length > 0) {
      eng.visibility.hide(nodeTargets);
      flashToast(`已隐藏 ${nodeTargets.length} 个节点（可撤销或在显隐面板恢复）`);
    } else if (action === 'node.delete') {
      eng.execute('graph.applyPatch', {
        removeNodes: nodeTargets,
        cascade: 'remove-edges',
        attrsMerge: 'shallow-merge',
      });
      selectedIds.value = [];
    } else if (action === 'edge.mode' && typeof value === 'string') {
      handleApplyEdgeStyle(value as UiEdgeStyle);
    } else if (action === 'edge.color' && typeof value === 'string' && st.targetId) {
      eng.execute('style.setOverride', { ids: [st.targetId], props: { edgeColor: { literal: value } }, merge: true });
    } else if (action === 'edge.width' && typeof value === 'number' && st.targetId) {
      const selEdges = selectedIds.value.filter((id) => eng.state.getEdge(id) !== undefined);
      const edgeTargets = selEdges.includes(st.targetId) && selEdges.length > 1 ? selEdges : [st.targetId];
      eng.execute('style.setOverride', { ids: edgeTargets, props: { edgeWidth: { literal: value } }, merge: true });
    } else if (action === 'edge.dash' && typeof value === 'string' && st.targetId) {
      eng.execute('style.setOverride', { ids: [st.targetId], props: { edgeDash: { literal: value } }, merge: true });
    } else if (action === 'edge.arrow' && typeof value === 'string' && st.targetId) {
      const props: Record<string, StyleValue> =
        value === 'both'
          ? { arrowSource: { literal: 'triangle' }, arrowTarget: { literal: 'triangle' } }
          : value === 'none'
            ? { arrowSource: { literal: 'none' }, arrowTarget: { literal: 'none' } }
            : { arrowSource: { literal: 'none' }, arrowTarget: { literal: 'triangle' } };
      eng.execute('style.setOverride', { ids: [st.targetId], props, merge: true });
    } else if (action === 'edge.anchorMode' && (value === 'edge' || value === 'center') && st.targetId) {
      const prev = view?.edgeRoutes?.[st.targetId];
      const nextRoute: EdgeRouteOverride = { ...(prev ?? { mode: 'auto-curve' }), anchorMode: value };
      eng.execute('edge.setRoute', { edgeId: st.targetId, route: nextRoute });
      flashToast(value === 'edge' ? '该连线已设为边缘出发' : '该连线已设为中心点出发');
    } else if (action === 'edge.toggleFlowHighlight' && st.targetId) {
      const edge = eng.state.getEdge(st.targetId);
      if (edge) {
        const nextVal = !st.isFlowHighlighted;
        eng.transaction('ctx:edge.flowHighlight', (apply) => {
          apply({ op: 'edge.update', id: edge.id, patch: { attrs: { ...edge.attrs, flowHighlight: nextVal } } });
        });
        flashToast(nextVal ? '已设为特殊加粗动态流转线' : '已取消连线流转动画');
      }
    } else if (action === 'edge.rename' && st.targetId) {
      const cur = eng.state.getEdge(st.targetId);
      if (!cur) return;
      const nextLabel = window.prompt('输入新的链路标签（留空可隐藏）：', cur.label ?? '');
      if (nextLabel !== null) {
        eng.transaction('ctx:edge.rename', (apply) => {
          apply({ op: 'edge.update', id: cur.id, patch: { label: nextLabel.trim() || undefined } });
        });
      }
    } else if (action === 'edge.addBend' && st.targetId) {
      const edge = eng.state.getEdge(st.targetId);
      if (edge && view?.positions[edge.source] && view?.positions[edge.target]) {
        const sp = view.positions[edge.source]!;
        const tp = view.positions[edge.target]!;
        const dx = tp[0] - sp[0];
        const dy = tp[1] - sp[1];
        const len2 = dx * dx + dy * dy;
        const len = Math.sqrt(len2) || 1;
        const tVal =
          len2 > 1e-6
            ? Math.max(0.05, Math.min(0.95, ((st.worldX - sp[0]) * dx + (st.worldY - sp[1]) * dy) / len2))
            : 0.5;
        const nVal = (st.worldX - sp[0]) * (-dy / len) + (st.worldY - sp[1]) * (dx / len);
        const prevOv = view.edgeRoutes?.[edge.id];
        const prevBends = prevOv?.mode === 'manual-bends' && prevOv.bends ? [...prevOv.bends] : [];
        const smooth = prevBends[0]?.smooth ?? true;
        eng.execute('edge.setRoute', {
          edgeId: edge.id,
          route: {
            mode: 'manual-bends',
            bends: [...prevBends, { t: tVal, n: nVal, smooth }].sort((a, b) => a.t - b.t),
          },
        });
      }
    } else if (action === 'edge.resetRoute' && st.targetId) {
      eng.execute('edge.setRoute', { edgeId: st.targetId, route: null });
    } else if (action === 'edge.delete' && st.targetId) {
      eng.execute('graph.applyPatch', {
        removeEdges: [st.targetId],
        cascade: 'remove-edges',
        attrsMerge: 'shallow-merge',
      });
      selectedIds.value = [];
    } else if (action === 'group.theme' && typeof value === 'string' && st.targetId) {
      const [fill, stroke] = value.split('|');
      if (fill && stroke) {
        eng.execute('style.setOverride', {
          ids: [st.targetId],
          props: { fill: { literal: fill }, stroke: { literal: stroke } },
          merge: true,
        });
      }
    } else if (action === 'group.rename' && st.targetId) {
      const cur = eng.state.getGroup(st.targetId);
      if (!cur) return;
      const nextLabel = window.prompt('输入新的分组名称：', cur.label ?? cur.id);
      if (nextLabel !== null && nextLabel.trim()) {
        eng.transaction('ctx:group.rename', (apply) => {
          apply({ op: 'group.update', id: cur.id, patch: { label: nextLabel.trim() } });
        });
      }
    } else if (action === 'group.toggleCollapse' && st.targetId) {
      eng.execute('group.toggle', {
        groupId: st.targetId,
        state: st.isGroupCollapsed ? 'expanded' : 'collapsed',
      });
    } else if (action === 'group.layout' && typeof value === 'string' && st.targetId) {
      const members: ElementId[] = [];
      const q: ElementId[] = [st.targetId];
      while (q.length > 0) {
        const g = q.shift()!;
        const ch = eng.state.childrenOf(g);
        members.push(...ch.nodes);
        q.push(...ch.groups);
      }
      if (members.length >= 2) {
        const subPos = runSubgraphLayout(doc, members, {
          algorithm: value as LayoutAlgorithmName,
          avoidOverlap: true,
          respectHardPins: false,
        });
        const positions = Object.entries(subPos).map(([id, pos]) => ({ id, value: pos }));
        eng.execute('node.setPosition', { positions }, { txLabel: `group.layout:${value}` });
      }
    } else if (action === 'group.detachParent' && st.targetId) {
      eng.execute('group.reparent', { groupId: st.targetId, parentId: null });
    } else if (action === 'group.resetSize' && st.targetId) {
      eng.transaction('ctx:group.resetSize', (apply) => {
        apply({ op: 'groupFrame.set', view: viewKey, id: st.targetId!, value: null });
      });
      flashToast('已恢复分组自适应大小');
    } else if (action === 'group.hide' && st.targetId) {
      const gLabel = eng.state.getGroup(st.targetId)?.label ?? st.targetId;
      eng.visibility.hide([st.targetId]);
      flashToast(`已隐藏分组「${gLabel}」（可撤销或在显隐面板恢复）`);
    } else if (action === 'group.dissolve' && st.targetId) {
      eng.execute('group.dissolve', { groupId: st.targetId, keepChildren: true });
      selectedIds.value = [];
    } else if (action === 'group.bindByBounds' && (value === 'bind' || value === 'sync') && st.targetId) {
      const res = topoViewRef.value?.bindGroupByBounds?.(st.targetId, value);
      if (res) {
        const parts: string[] = [];
        if (res.added.length > 0) parts.push(`绑定 ${res.added.length} 项`);
        if (res.removed.length > 0) parts.push(`解绑 ${res.removed.length} 项`);
        flashToast(parts.length > 0 ? `已按包围盒${parts.join('、')}` : '当前包围盒内成员无变化');
      }
    } else if (action === 'group.unbindAll' && st.targetId) {
      const ch = eng.state.childrenOf(st.targetId);
      const count = ch.nodes.length + ch.groups.length;
      topoViewRef.value?.unbindAllGroupMembers?.(st.targetId);
      flashToast(count > 0 ? `已解绑该分组全部 ${count} 个成员` : '当前分组暂无成员');
    } else if (action === 'group.drillDown' && st.targetId) {
      topoViewRef.value?.drillDownGroup?.(st.targetId);
    } else if (action === 'element.zOrder' && typeof value === 'string') {
      const ids = st.kind === 'node' ? nodeTargets : st.targetId ? [st.targetId] : [];
      if (ids.length > 0 && (value === 'front' || value === 'back' || value === 'forward' || value === 'backward')) {
        eng.execute('element.setZOrder', { ids, action: value });
        const labelMap: Record<string, string> = {
          front: '已置顶',
          back: '已置底',
          forward: '已上移一层',
          backward: '已下移一层',
        };
        flashToast(labelMap[value] ?? '已调整层级');
      }
    } else if (action === 'style.reset') {
      const ids = st.kind === 'node' ? nodeTargets : st.targetId ? [st.targetId] : [];
      if (ids.length > 0) eng.execute('style.setOverride', { ids, props: {}, merge: false });
    } else if (action === 'canvas.addNode') {
      const idx = nextDynamicIndex();
      const nodeId = `node-custom-${idx}`;
      const parentGroupId = topoViewRef.value?.drillDownGroupId ?? null;
      eng.transaction('ctx:canvas.addNode', (apply) => {
        apply({
          op: 'node.add',
          node: {
            id: nodeId,
            type: 'device-card',
            label: `新建设备-${idx}`,
            groupId: parentGroupId,
            attrs: {
              deviceType: 'server',
              mgmtIp: `10.10.40.${10 + idx}`,
              subnet: '10.10.40.0/24',
              secZone: 'app',
              status: 'up',
              metrics: { cpu: 25 },
            },
          },
        });
        apply({
          op: 'position.set',
          view: viewKey,
          id: nodeId,
          value: [Math.round(st.worldX), Math.round(st.worldY)],
        });
      });
      selectedIds.value = [nodeId];
    } else if (action === 'canvas.addGroup') {
      const idx = nextDynamicIndex();
      const groupId = `group-custom-${idx}`;
      const parentGroupId = topoViewRef.value?.drillDownGroupId ?? null;
      const defaultW = 260;
      const defaultH = 180;
      eng.transaction('ctx:canvas.addGroup', (apply) => {
        apply({
          op: 'group.add',
          group: {
            id: groupId,
            parentId: parentGroupId,
            label: `新建分组-${idx}`,
            type: 'default-group',
            attrs: {},
            expandPolicy: {
              mode: 'manual',
              expandPx: 480,
              collapsePx: 320,
              manualStickiness: 'ancestor-collapse',
            },
            aggregateEdges: 'merge-by-type',
            emptyPolicy: 'keep',
          },
        });
        apply({
          op: 'groupFrame.set',
          view: viewKey,
          id: groupId,
          value: {
            offset: {
              x: Math.round(st.worldX - defaultW * 0.5),
              y: Math.round(st.worldY - defaultH * 0.5),
            },
            manualSize: { width: defaultW, height: defaultH },
          },
        });
      });
      selectedIds.value = [groupId];
      flashToast(`已新建分组「新建分组-${idx}」`);
    } else if (action === 'canvas.incrementalLayout') {
      handleRunIncrementalLayout(undefined, false);
    } else if (action === 'canvas.selectAll') {
      const vis = eng.getVisibleProjection();
      selectedIds.value = Array.from(vis.visibleNodes);
    } else if (action === 'canvas.fitView') {
      topoViewRef.value?.fitView?.();
    } else if (action === 'canvas.showAllHidden') {
      eng.visibility.showAll();
      flashToast('已显示全部隐藏元素');
    } else if (action === 'canvas.undo') {
      handleUndo();
    } else if (action === 'canvas.redo') {
      handleRedo();
    } else if (action === 'canvas.toggleGridSnap' && view) {
      eng.transaction('ctx:toggleGridSnap', (apply) => {
        apply({
          op: 'view.settings.set',
          view: viewKey,
          value: { ...view.settings, snapToGrid: !view.settings.snapToGrid },
        });
      });
      flashToast(view.settings.snapToGrid ? '已关闭网格吸附' : '已开启 10px 网格吸附');
    }

    revisionTick.value += 1;
  }

  return {
    ctxMenu,
    onCanvasContextMenu,
    handleContextMenuAction,
    handleContextMenuReopen,
  };
}
