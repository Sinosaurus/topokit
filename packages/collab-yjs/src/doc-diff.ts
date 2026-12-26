import { clonePlain } from '@kaiyangjs/core';
import type { AtomicOp, TopoDocument } from '@kaiyangjs/core';
import { stableEqual } from './crdt-types';

/**
 * 构造保留“已删除可选字段 = undefined”语义的增量 patch：
 * 当 before 存在某可选属性（如 visible: false / label / zIndex / ports）而 after 已将其移除时，
 * 显式写入 key: undefined，确保 transaction.ts 的 Object.keys(op.patch) 能真正 delete 旧属性。
 */
function buildUpdatePatch<T extends { id: string }>(beforeRec: T, afterRec: T): Partial<Omit<T, 'id'>> {
  const { id: _id, ...afterRest } = clonePlain(afterRec);
  const patch = afterRest as Record<string, unknown>;
  const beforeObj = beforeRec as unknown as Record<string, unknown>;
  const afterObj = afterRec as unknown as Record<string, unknown>;
  for (const key of Object.keys(beforeObj)) {
    if (key === 'id') continue;
    if (beforeObj[key] !== undefined && afterObj[key] === undefined) {
      patch[key] = undefined;
    }
  }
  return patch as Partial<Omit<T, 'id'>>;
}

/**
 * 对比合并前后的 TopoDocument，生成可回放至 TopoEngine 的最小 AtomicOp 列表。
 * 遵循安全顺序：先建视图/节点/分组 -> 再更新/加边 -> 最后删边/删节点/删分组，避免悬空引用。
 */
export function diffDocumentsToAtomicOps(before: TopoDocument, after: TopoDocument): AtomicOp[] {
  const ops: AtomicOp[] = [];

  // 1. 视图创建/删除
  for (const [vk, afterView] of Object.entries(after.views)) {
    if (!before.views[vk]) {
      ops.push({ op: 'view.create', value: clonePlain(afterView) });
    }
  }
  for (const vk of Object.keys(before.views)) {
    if (!after.views[vk]) {
      ops.push({ op: 'view.remove', view: vk });
    }
  }

  // 2. 分组新增/更新
  const beforeGroups = new Map(before.groups.map((g) => [g.id, g]));
  const afterGroups = new Map(after.groups.map((g) => [g.id, g]));
  for (const [gid, ag] of afterGroups) {
    const bg = beforeGroups.get(gid);
    if (!bg) {
      ops.push({ op: 'group.add', group: clonePlain(ag) });
    } else if (!stableEqual(bg, ag)) {
      ops.push({ op: 'group.update', id: gid, patch: buildUpdatePatch(bg, ag) });
    }
  }

  // 3. 节点新增/更新
  const beforeNodes = new Map(before.graph.nodes.map((n) => [n.id, n]));
  const afterNodes = new Map(after.graph.nodes.map((n) => [n.id, n]));
  for (const [nid, an] of afterNodes) {
    const bn = beforeNodes.get(nid);
    if (!bn) {
      ops.push({ op: 'node.add', node: clonePlain(an) });
    } else if (!stableEqual(bn, an)) {
      ops.push({ op: 'node.update', id: nid, patch: buildUpdatePatch(bn, an) });
    }
  }

  // 4. 边新增/更新/删除（先删旧边再删节点；支持节点↔节点、分组↔分组、分组↔节点）
  const beforeEdges = new Map(before.graph.edges.map((e) => [e.id, e]));
  const afterEdges = new Map(after.graph.edges.map((e) => [e.id, e]));
  const afterEndpointIds = new Set<string>([...afterNodes.keys(), ...afterGroups.keys()]);
  for (const [eid] of beforeEdges) {
    if (!afterEdges.has(eid)) {
      ops.push({ op: 'edge.remove', id: eid });
    }
  }
  for (const [eid, ae] of afterEdges) {
    // 跳过两端端点不存在的边（若此前存在则先删旧边，等待自愈流程清理）
    if (!afterEndpointIds.has(ae.source) || !afterEndpointIds.has(ae.target)) {
      if (beforeEdges.has(eid)) {
        ops.push({ op: 'edge.remove', id: eid });
      }
      continue;
    }
    const be = beforeEdges.get(eid);
    if (!be) {
      ops.push({ op: 'edge.add', edge: clonePlain(ae) });
    } else if (!stableEqual(be, ae)) {
      ops.push({ op: 'edge.update', id: eid, patch: buildUpdatePatch(be, ae) });
    }
  }

  // 5. 节点与分组删除
  for (const [nid] of beforeNodes) {
    if (!afterNodes.has(nid)) {
      ops.push({ op: 'node.remove', id: nid });
    }
  }
  for (const [gid] of beforeGroups) {
    if (!afterGroups.has(gid)) {
      ops.push({ op: 'group.remove', id: gid });
    }
  }

  // 6. 视图内空间状态（positions / pinned / edgeRoutes / zoneFrames / groupFrames / groupUi / settings / layoutSpec）
  for (const [vk, afterView] of Object.entries(after.views)) {
    const beforeView = before.views[vk];
    if (!beforeView) continue;

    const posKeys = new Set([...Object.keys(beforeView.positions), ...Object.keys(afterView.positions)]);
    for (const id of Array.from(posKeys).sort()) {
      const bp = beforeView.positions[id];
      const ap = afterView.positions[id];
      if (!stableEqual(bp, ap)) {
        ops.push({ op: 'position.set', view: vk, id, value: ap ? [ap[0], ap[1]] : null });
      }
    }

    const pinKeys = new Set([...Object.keys(beforeView.pinned), ...Object.keys(afterView.pinned)]);
    for (const id of Array.from(pinKeys).sort()) {
      const bp = beforeView.pinned[id];
      const ap = afterView.pinned[id];
      if (!stableEqual(bp, ap)) {
        ops.push({ op: 'pin.set', view: vk, id, value: ap ? clonePlain(ap) : null });
      }
    }

    const routeKeys = new Set([
      ...Object.keys(beforeView.edgeRoutes ?? {}),
      ...Object.keys(afterView.edgeRoutes ?? {}),
    ]);
    for (const id of Array.from(routeKeys).sort()) {
      const br = beforeView.edgeRoutes?.[id];
      const ar = afterView.edgeRoutes?.[id];
      if (!stableEqual(br, ar)) {
        ops.push({ op: 'route.set', view: vk, id, value: ar ? clonePlain(ar) : null });
      }
    }

    const zfKeys = new Set([...Object.keys(beforeView.zoneFrames ?? {}), ...Object.keys(afterView.zoneFrames ?? {})]);
    for (const zk of Array.from(zfKeys).sort()) {
      const bf = beforeView.zoneFrames?.[zk];
      const af = afterView.zoneFrames?.[zk];
      if (!stableEqual(bf, af)) {
        ops.push({ op: 'zoneFrame.set', view: vk, zoneKey: zk, value: af ? clonePlain(af) : null });
      }
    }

    const gfKeys = new Set([...Object.keys(beforeView.groupFrames ?? {}), ...Object.keys(afterView.groupFrames ?? {})]);
    for (const gid of Array.from(gfKeys).sort()) {
      const bf = beforeView.groupFrames?.[gid];
      const af = afterView.groupFrames?.[gid];
      if (!stableEqual(bf, af)) {
        ops.push({ op: 'groupFrame.set', view: vk, id: gid, value: af ? clonePlain(af) : null });
      }
    }

    const uiKeys = new Set([...Object.keys(beforeView.groupUi ?? {}), ...Object.keys(afterView.groupUi ?? {})]);
    for (const gid of Array.from(uiKeys).sort()) {
      const bu = beforeView.groupUi?.[gid];
      const au = afterView.groupUi?.[gid];
      if (!stableEqual(bu, au)) {
        ops.push({ op: 'groupUi.set', view: vk, id: gid, value: au ? clonePlain(au) : null });
      }
    }

    if (!stableEqual(beforeView.layoutSpec, afterView.layoutSpec)) {
      ops.push({ op: 'view.layoutSpec.set', view: vk, value: clonePlain(afterView.layoutSpec) });
    }
    if (!stableEqual(beforeView.settings, afterView.settings)) {
      ops.push({ op: 'view.settings.set', view: vk, value: clonePlain(afterView.settings) });
    }
  }

  // 7. 文档级元数据（activeView / dimensions / styles / filters / legend / theme / extensions）
  if (before.activeView !== after.activeView) {
    ops.push({ op: 'doc.activeView.set', value: after.activeView });
  }

  const beforeDims = new Map(before.zoneDimensions.map((d) => [d.id, d]));
  const afterDims = new Map(after.zoneDimensions.map((d) => [d.id, d]));
  for (const [id, ad] of afterDims) {
    if (!stableEqual(beforeDims.get(id), ad)) {
      ops.push({ op: 'dimension.upsert', value: clonePlain(ad) });
    }
  }
  for (const [id] of beforeDims) {
    if (!afterDims.has(id)) {
      ops.push({ op: 'dimension.remove', id });
    }
  }

  const beforeClasses = new Map(before.styles.classes.map((c) => [c.id, c]));
  const afterClasses = new Map(after.styles.classes.map((c) => [c.id, c]));
  for (const [id, ac] of afterClasses) {
    if (!stableEqual(beforeClasses.get(id), ac)) {
      ops.push({ op: 'style.class.upsert', value: clonePlain(ac) });
    }
  }
  for (const [id] of beforeClasses) {
    if (!afterClasses.has(id)) {
      ops.push({ op: 'style.class.remove', id });
    }
  }

  const beforeEncs = new Map(before.styles.encodings.map((e) => [e.id, e]));
  const afterEncs = new Map(after.styles.encodings.map((e) => [e.id, e]));
  for (const [id, ae] of afterEncs) {
    if (!stableEqual(beforeEncs.get(id), ae)) {
      ops.push({ op: 'encoding.upsert', value: clonePlain(ae) });
    }
  }
  for (const [id] of beforeEncs) {
    if (!afterEncs.has(id)) {
      ops.push({ op: 'encoding.remove', id });
    }
  }

  const assignKeys = new Set([
    ...Object.keys(before.styles.classAssignments),
    ...Object.keys(after.styles.classAssignments),
  ]);
  for (const id of Array.from(assignKeys).sort()) {
    const ba = before.styles.classAssignments[id] ?? [];
    const aa = after.styles.classAssignments[id] ?? [];
    if (!stableEqual(ba, aa)) {
      ops.push({ op: 'style.assign', id, classes: clonePlain(aa) });
    }
  }

  const overrideKeys = new Set([...Object.keys(before.styles.overrides), ...Object.keys(after.styles.overrides)]);
  for (const id of Array.from(overrideKeys).sort()) {
    const bo = before.styles.overrides[id];
    const ao = after.styles.overrides[id];
    if (!stableEqual(bo, ao)) {
      ops.push({ op: 'style.override.set', id, value: ao ? clonePlain(ao) : null });
    }
  }

  if (!stableEqual(before.filters ?? null, after.filters ?? null)) {
    ops.push({ op: 'filter.set', value: after.filters ? clonePlain(after.filters) : null });
  }
  if (!stableEqual(before.legend ?? null, after.legend ?? null)) {
    ops.push({ op: 'legend.set', value: after.legend ? clonePlain(after.legend) : null });
  }
  if (!stableEqual(before.theme, after.theme)) {
    ops.push({ op: 'theme.set', value: clonePlain(after.theme) });
  }

  const extKeys = new Set([...Object.keys(before.extensions ?? {}), ...Object.keys(after.extensions ?? {})]);
  for (const plugin of Array.from(extKeys).sort()) {
    const be = before.extensions?.[plugin];
    const ae = after.extensions?.[plugin];
    if (!stableEqual(be, ae)) {
      ops.push({ op: 'extension.set', plugin, value: ae !== undefined ? clonePlain(ae) : null });
    }
  }

  return ops;
}
