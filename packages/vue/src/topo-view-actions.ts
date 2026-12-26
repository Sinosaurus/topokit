import {
  defaultTopoClipboard,
  type AlignType,
  type AtomicOp,
  type ElementId,
  type Point,
  type PortRecord,
  type Rect,
  type TopoClipboardEngineLike,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import type { PickSnapshotResult } from '@kaiyangjs/canvas';

export interface TopoViewActionsDeps {
  getEngine: () => TopoEngineInstance | null;
  getSelection: () => readonly ElementId[];
  getNodeSize: (
    engine: TopoEngineInstance,
    nodeType: string,
    attrs?: Record<string, unknown> | null
  ) => { width: number; height: number };
  getStaticScene: (engine: TopoEngineInstance) => { snap: PickSnapshotResult };
}

export function createTopoViewActions(deps: TopoViewActionsDeps) {
  const collectNodeSizesMap = (
    engine: TopoEngineInstance,
    ids?: readonly ElementId[]
  ): Record<string, { width: number; height: number }> => {
    const out: Record<string, { width: number; height: number }> = {};
    const doc = engine.getDocument();
    const filterSet = ids ? new Set(ids) : null;
    for (const n of doc.graph.nodes) {
      if (filterSet && !filterSet.has(n.id)) continue;
      out[n.id] = deps.getNodeSize(engine, n.type, n.attrs);
    }
    return out;
  };

  const asClipboardEngine = (eng: TopoEngineInstance): TopoClipboardEngineLike => ({
    get doc() {
      return eng.getDocument();
    },
    transaction: <T>(label: string, fn: (tx: { apply(op: AtomicOp): void }) => T): T =>
      eng.transaction(label, (apply) => fn({ apply })),
    setSelection: (ids: ElementId[]) => eng.selection.set(ids),
  });

  const copy = (ids?: readonly ElementId[]): boolean => {
    const eng = deps.getEngine();
    if (!eng) return false;
    const targetIds = ids ?? deps.getSelection();
    if (targetIds.length === 0) return false;
    return defaultTopoClipboard.copy(eng.getDocument(), targetIds) !== null;
  };

  const cut = (ids?: readonly ElementId[]): boolean => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return false;
    const targetIds = ids ?? deps.getSelection();
    if (targetIds.length === 0) return false;
    return defaultTopoClipboard.cut(asClipboardEngine(eng), targetIds) !== null;
  };

  const paste = (offset?: Point): boolean => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return false;
    const res = defaultTopoClipboard.paste(asClipboardEngine(eng), offset ? { offset } : undefined);
    return Boolean(res && (res.nodeIds.length > 0 || res.groupIds.length > 0));
  };

  const selectAll = (): void => {
    const eng = deps.getEngine();
    if (!eng) return;
    const doc = eng.getDocument();
    const vis = eng.getVisibleProjection();
    const allIds: ElementId[] = [
      ...doc.graph.nodes.filter((n) => vis.visibleNodes.has(n.id)).map((n) => n.id),
      ...doc.groups.filter((g) => !vis.hiddenGroups.has(g.id)).map((g) => g.id),
    ];
    eng.selection.set(allIds);
  };

  const groupSelection = (label?: string): ElementId | null => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return null;
    const members = deps
      .getSelection()
      .filter((id) => eng.state.getNode(id) !== undefined || eng.state.getGroup(id) !== undefined);
    if (members.length === 0) return null;
    const gid = eng.execute('group.create', { label: label ?? '新建分组', members });
    eng.selection.set([gid]);
    return gid;
  };

  const ungroupSelection = (groupIds?: readonly ElementId[]): void => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return;
    const targets = (groupIds ?? deps.getSelection()).filter((id) => eng.state.getGroup(id) !== undefined);
    for (const gid of targets) {
      eng.execute('group.dissolve', { groupId: gid, keepChildren: true });
    }
    if (targets.length > 0) eng.selection.clear();
  };

  const alignNodes = (type: AlignType, ids?: readonly ElementId[]): void => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return;
    const nodeIds = (ids ?? deps.getSelection()).filter((id) => eng.state.getNode(id) !== undefined);
    if (nodeIds.length < 2) return;
    eng.execute('node.align', { ids: nodeIds, type, sizes: collectNodeSizesMap(eng, nodeIds) });
  };

  const distributeNodes = (axis: 'horizontal' | 'vertical', ids?: readonly ElementId[], gap?: number): void => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return;
    const nodeIds = (ids ?? deps.getSelection()).filter((id) => eng.state.getNode(id) !== undefined);
    if (nodeIds.length < 2) return;
    eng.execute('node.distribute', { ids: nodeIds, axis, gap, sizes: collectNodeSizesMap(eng, nodeIds) });
  };

  const rotateNodes = (rotation: number, ids?: readonly ElementId[], relative = false): void => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return;
    const nodeIds = (ids ?? deps.getSelection()).filter((id) => eng.state.getNode(id) !== undefined);
    if (nodeIds.length === 0) return;
    eng.execute('node.rotate', { ids: nodeIds, rotation, relative });
  };

  const setNodePorts = (nodeId: ElementId, ports: PortRecord[]): void => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return;
    eng.execute('node.setPorts', { nodeId, ports });
  };

  const getGroupFrame = (groupId: ElementId): Rect | null => {
    const eng = deps.getEngine();
    if (!eng) return null;
    const { snap } = deps.getStaticScene(eng);
    const frag = snap.vis.groupFragments.find((f) => f.groupId === groupId);
    return frag ? frag.frame : null;
  };

  const bindGroupByBounds = (
    groupId: ElementId,
    mode: 'bind' | 'sync' | 'unbind' = 'sync',
    bounds?: Rect
  ): { added: ElementId[]; removed: ElementId[] } | null => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return null;
    const targetBounds = bounds ?? getGroupFrame(groupId);
    if (!targetBounds) return null;
    return eng.execute('group.bindByBounds', {
      groupId,
      bounds: targetBounds,
      mode,
      sizes: collectNodeSizesMap(eng),
    });
  };

  const unbindAllGroupMembers = (groupId: ElementId): void => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return;
    const children = eng.state.childrenOf(groupId);
    const members = [...children.nodes, ...children.groups];
    if (members.length > 0) {
      eng.execute('group.removeMembers', { groupId, members });
    }
  };

  const setZOrder = (action: 'front' | 'back' | 'forward' | 'backward', ids?: readonly ElementId[]): void => {
    const eng = deps.getEngine();
    if (!eng || eng.isReadonly()) return;
    const targetIds = ids ?? deps.getSelection();
    if (targetIds.length === 0) return;
    eng.execute('element.setZOrder', { ids: [...targetIds], action });
  };

  return {
    copy,
    cut,
    paste,
    selectAll,
    groupSelection,
    ungroupSelection,
    alignNodes,
    distributeNodes,
    rotateNodes,
    setNodePorts,
    getGroupFrame,
    bindGroupByBounds,
    unbindAllGroupMembers,
    setZOrder,
  };
}
