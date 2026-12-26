import {
  clonePlain,
  type BendPoint,
  type EdgeRecord,
  type ElementId,
  type Point,
  type TopoDocument,
  type TopoEngineInstance,
} from '@kaiyangjs/core';
import {
  projectWorldToNodeAnchor,
  resolveNodeTemplateSize,
  rotatePointAround,
  worldToBendRelative,
  type EdgeAnchorMode,
} from '@kaiyangjs/scene';
import {
  collectGroupDescendantGroups,
  getActiveAttrZonePath,
  pointInsideRect,
  setAttrByPath,
} from './geometry-helpers';
import type { EdgeCreatePayload, InteractionMutableState } from './canvas-types';
import type { PickSnapshotResult } from './scene-builder';

export interface CommitPointerDragDeps {
  getEdgeAnchorMode: () => EdgeAnchorMode;
  getDefaultEdgeType?: () => string;
  getDefaultEdgeDirected?: () => boolean;
  emitEdgeCreate?: (payload: EdgeCreatePayload) => void;
  getStaticScene?: (engine: TopoEngineInstance) => { snap: PickSnapshotResult };
  computeEffectivePositions: (
    doc: TopoDocument,
    includeDragDelta?: boolean
  ) => { positions: Record<string, [number, number]> };
}

export function commitActiveDragOnPointerUp(
  engine: TopoEngineInstance,
  ix: InteractionMutableState,
  deps: CommitPointerDragDeps
): void {
  if (ix.dragMode === 'rotate' && ix.rotatingState) {
    const rs = ix.rotatingState;
    if (Math.abs(rs.previewRotation - rs.startRotation) > 0.1) {
      engine.execute('node.rotate', {
        ids: [rs.nodeId],
        rotation: rs.previewRotation,
      });
    }
    return;
  }

  if (ix.dragMode === 'resize' && ix.resizingState) {
    const rs = ix.resizingState;
    const sr = rs.startRect;
    const pr = rs.previewRect;
    const changed =
      Math.abs(pr.x - sr.x) > 0.5 ||
      Math.abs(pr.y - sr.y) > 0.5 ||
      Math.abs(pr.width - sr.width) > 0.5 ||
      Math.abs(pr.height - sr.height) > 0.5;
    if (changed) {
      const viewKey = engine.state.activeView;
      if (rs.kind === 'node') {
        const nodeRec = engine.state.getNode(rs.id);
        if (nodeRec) {
          const nextAttrs = clonePlain(nodeRec.attrs ?? {}) as Record<string, unknown>;
          nextAttrs.size = {
            width: Math.round(pr.width),
            height: Math.round(pr.height),
          };
          const newCx = pr.x + pr.width * 0.5 - rs.zoneOffset[0];
          const newCy = pr.y + pr.height * 0.5 - rs.zoneOffset[1];
          engine.transaction('node.resize', (apply) => {
            apply({ op: 'position.set', view: viewKey, id: rs.id, value: [Math.round(newCx), Math.round(newCy)] });
            apply({ op: 'node.update', id: rs.id, patch: { attrs: nextAttrs as never } });
          });
        }
      } else {
        engine.transaction('group.resize', (apply) => {
          apply({
            op: 'groupFrame.set',
            view: viewKey,
            id: rs.id,
            value: {
              offset: { x: Math.round(pr.x), y: Math.round(pr.y) },
              manualSize: { width: Math.round(pr.width), height: Math.round(pr.height) },
            },
          });
        });
      }
    }
    return;
  }

  if (ix.dragMode === 'group' && ix.draggingIds.length === 0 && ix.draggingGroupIds.length > 0) {
    const moved = Math.hypot(ix.dragDelta.x, ix.dragDelta.y) > 0.5;
    const targetGrp = ix.dropTargetGroupId;
    const shouldDetach = ix.detachFromGroup;
    if (moved || targetGrp || shouldDetach) {
      const grpIds = [...ix.draggingGroupIds];
      const delta = { ...ix.dragDelta };
      const allMovedGroups = new Set<ElementId>();
      for (const gid of grpIds) {
        allMovedGroups.add(gid);
        for (const subGid of collectGroupDescendantGroups(engine, gid)) {
          allMovedGroups.add(subGid);
        }
      }
      engine.transaction(
        targetGrp ? 'drop-into-group' : shouldDetach ? 'detach-from-group' : 'group.moveEmpty',
        (apply) => {
          const viewKey = engine.state.activeView;
          const curFrames = engine.getDocument().views[viewKey]?.groupFrames;
          for (const gid of allMovedGroups) {
            const pf = ix.preDragGroupFrames.find((f) => f.groupId === gid);
            const existing = curFrames?.[gid];
            if (!pf && !existing) continue;
            const baseX = existing?.offset?.x ?? pf?.frame.x ?? 120;
            const baseY = existing?.offset?.y ?? pf?.frame.y ?? 120;
            const manualSize = existing?.manualSize ?? {
              width: Math.max(140, pf?.frame.width ?? 220),
              height: Math.max(80, pf?.frame.height ?? 120),
            };
            apply({
              op: 'groupFrame.set',
              view: viewKey,
              id: gid,
              value: {
                offset: { x: Math.round(baseX + delta.x), y: Math.round(baseY + delta.y) },
                manualSize,
              },
            });
          }
          if (targetGrp) {
            for (const gid of grpIds) {
              apply({ op: 'group.update', id: gid, patch: { parentId: targetGrp } });
            }
          } else if (shouldDetach) {
            for (const gid of grpIds) {
              const curParent = engine.state.getGroup(gid)?.parentId;
              if (curParent) {
                const grandParent = engine.state.getGroup(curParent)?.parentId ?? null;
                apply({ op: 'group.update', id: gid, patch: { parentId: grandParent } });
              }
            }
          }
        }
      );
    }
    return;
  }

  if ((ix.dragMode === 'node' || ix.dragMode === 'group') && ix.draggingIds.length > 0) {
    const moved = Math.hypot(ix.dragDelta.x, ix.dragDelta.y) > 0.5;
    const ids = [...ix.draggingIds];
    const grpIds = [...ix.draggingGroupIds];
    const delta = { ...ix.dragDelta };
    const targetGrp = ix.dropTargetGroupId;
    const targetZoneKey = ix.dropTargetZoneKey;
    const shouldDetach = ix.detachFromGroup;
    const shouldDetachZone = ix.detachFromZone;
    const mode = ix.dragMode;
    const doc = engine.getDocument();
    const activeZoneAttrPath = targetZoneKey || shouldDetachZone ? getActiveAttrZonePath(doc) : null;
    const curNodeZoneMap = engine.zones.getProjection().nodeZone;

    if (moved || targetGrp || targetZoneKey || shouldDetach || shouldDetachZone) {
      // 节点拖拽落点与其他节点重叠时，自动抬升被拖拽节点 zIndex 置顶，确保叠放与再次分离顺序稳定
      const draggedSet = new Set(ids);
      let nextFrontZ: number | null = null;
      if (mode === 'node' && moved) {
        const viewPositions = doc.views[doc.activeView]?.positions ?? {};
        const tplSizeByType = new Map<string, { width: number; height: number }>();
        const getCachedBaseSize = (nodeType: string): { width: number; height: number } => {
          let cached = tplSizeByType.get(nodeType);
          if (!cached) {
            cached = resolveNodeTemplateSize(engine.plugins.getNodeTemplate(nodeType));
            tplSizeByType.set(nodeType, cached);
          }
          return cached;
        };
        const nodeBounds = (nid: ElementId, pos: readonly [number, number]) => {
          const rec = engine.state.getNode(nid);
          const attrs = rec?.attrs as Record<string, unknown> | undefined;
          const sz =
            rec && attrs && (attrs.width !== undefined || attrs.height !== undefined || attrs.size !== undefined)
              ? resolveNodeTemplateSize(engine.plugins.getNodeTemplate(rec.type), undefined, attrs)
              : rec
                ? getCachedBaseSize(rec.type)
                : getCachedBaseSize('');
          return { x: pos[0] - sz.width * 0.5, y: pos[1] - sz.height * 0.5, width: sz.width, height: sz.height };
        };
        let maxOverlappedZ = -Infinity;
        for (const id of ids) {
          const start = ix.preDragPositions[id] ?? viewPositions[id];
          if (!start) continue;
          const movedRect = nodeBounds(id, [start[0] + delta.x, start[1] + delta.y]);
          for (const other of doc.graph.nodes) {
            if (draggedSet.has(other.id)) continue;
            const op = ix.preDragPositions[other.id] ?? viewPositions[other.id];
            if (!op) continue;
            const otherRect = nodeBounds(other.id, op);
            if (
              movedRect.x < otherRect.x + otherRect.width &&
              movedRect.x + movedRect.width > otherRect.x &&
              movedRect.y < otherRect.y + otherRect.height &&
              movedRect.y + movedRect.height > otherRect.y
            ) {
              maxOverlappedZ = Math.max(maxOverlappedZ, other.zIndex ?? 0);
            }
          }
        }
        if (maxOverlappedZ > -Infinity) {
          const minDraggedZ = Math.min(...ids.map((id) => engine.state.getNode(id)?.zIndex ?? 0));
          if (minDraggedZ <= maxOverlappedZ) {
            nextFrontZ = maxOverlappedZ + 1;
          }
        }
      }

      engine.transaction(
        targetGrp
          ? 'drop-into-group'
          : shouldDetach
            ? 'detach-from-group'
            : targetZoneKey
              ? 'drop-into-zone'
              : shouldDetachZone
                ? 'detach-from-zone'
                : `${mode}.move`,
        (apply) => {
          const viewKey = engine.state.activeView;
          for (const id of ids) {
            const start = ix.preDragPositions[id] ?? engine.state.getView(viewKey)?.positions[id];
            const finalZone = targetZoneKey ?? (shouldDetachZone ? null : (curNodeZoneMap.get(id) ?? null));
            const zOff: [number, number] = finalZone ? (ix.preDragZoneOffsets[finalZone] ?? [0, 0]) : [0, 0];
            apply({
              op: 'position.set',
              view: viewKey,
              id,
              value: [(start?.[0] ?? 0) + delta.x - zOff[0], (start?.[1] ?? 0) + delta.y - zOff[1]],
            });
          }

          if (mode === 'node') {
            const vacatedGroups = new Set<ElementId>();
            for (const id of ids) {
              const nodeRec = engine.state.getNode(id);
              if (!nodeRec) continue;
              const prevGid = nodeRec.groupId;
              const patch: { groupId?: ElementId | null; zIndex?: number; attrs?: Record<string, unknown> } = {};
              if (nextFrontZ !== null && (nodeRec.zIndex ?? 0) < nextFrontZ) {
                patch.zIndex = nextFrontZ;
              }
              if (targetGrp) {
                patch.groupId = targetGrp;
                if (prevGid && prevGid !== targetGrp) vacatedGroups.add(prevGid);
              } else if (shouldDetach && prevGid) {
                const start = ix.preDragPositions[id] ?? [0, 0];
                const livePt = { x: start[0] + delta.x, y: start[1] + delta.y };
                let nextParent: ElementId | null = engine.state.getGroup(prevGid)?.parentId ?? null;
                while (nextParent) {
                  const pFrames = ix.preDragGroupFrames.filter((gf) => gf.groupId === nextParent);
                  if (pFrames.some((gf) => pointInsideRect(livePt, gf.frame, 0))) break;
                  nextParent = engine.state.getGroup(nextParent)?.parentId ?? null;
                }
                patch.groupId = nextParent;
                if (prevGid !== nextParent) vacatedGroups.add(prevGid);
              }
              if (activeZoneAttrPath && (targetZoneKey || shouldDetachZone)) {
                patch.attrs = setAttrByPath(
                  nodeRec.attrs as Record<string, unknown>,
                  activeZoneAttrPath,
                  targetZoneKey ?? null
                );
              }
              if (Object.keys(patch).length > 0) {
                apply({ op: 'node.update', id, patch: patch as never });
              }
            }
            for (const oldGid of vacatedGroups) {
              const ch = engine.state.childrenOf(oldGid);
              if (ch.nodes.length === 0 && ch.groups.length === 0) {
                const pf = ix.preDragGroupFrames.find((f) => f.groupId === oldGid);
                if (pf) {
                  apply({
                    op: 'groupFrame.set',
                    view: viewKey,
                    id: oldGid,
                    value: {
                      offset: { x: pf.frame.x, y: pf.frame.y },
                      manualSize: { width: pf.frame.width, height: pf.frame.height },
                    },
                  });
                }
              }
            }
          } else if (mode === 'group') {
            const movedGroups = new Set<ElementId>();
            for (const gid of grpIds) {
              movedGroups.add(gid);
              for (const subGid of collectGroupDescendantGroups(engine, gid)) {
                movedGroups.add(subGid);
              }
            }
            for (const gid of movedGroups) {
              const existingFrame = doc.views[viewKey]?.groupFrames?.[gid];
              if (existingFrame?.offset && existingFrame.manualSize) {
                apply({
                  op: 'groupFrame.set',
                  view: viewKey,
                  id: gid,
                  value: {
                    offset: {
                      x: Math.round(existingFrame.offset.x + delta.x),
                      y: Math.round(existingFrame.offset.y + delta.y),
                    },
                    manualSize: {
                      width: existingFrame.manualSize.width,
                      height: existingFrame.manualSize.height,
                    },
                  },
                });
              }
            }
            if (targetGrp) {
              for (const gid of grpIds) {
                apply({ op: 'group.update', id: gid, patch: { parentId: targetGrp } });
              }
            } else if (shouldDetach) {
              for (const gid of grpIds) {
                const curParent = engine.state.getGroup(gid)?.parentId;
                if (curParent) {
                  const grandParent = engine.state.getGroup(curParent)?.parentId ?? null;
                  apply({ op: 'group.update', id: gid, patch: { parentId: grandParent } });
                }
              }
            }
            if (activeZoneAttrPath && (targetZoneKey || shouldDetachZone)) {
              for (const id of ids) {
                const nodeRec = engine.state.getNode(id);
                if (!nodeRec) continue;
                const nextAttrs = setAttrByPath(
                  nodeRec.attrs as Record<string, unknown>,
                  activeZoneAttrPath,
                  targetZoneKey ?? null
                );
                apply({ op: 'node.update', id, patch: { attrs: nextAttrs as never } });
              }
            }
          }
        }
      );
    }
    return;
  }

  const resolveEndpointBox = (
    id: ElementId,
    positions: Record<string, [number, number]>
  ): {
    center: Point;
    size: { width: number; height: number };
    shape: 'circle' | 'diamond' | 'round-rect';
    rotation: number;
  } | null => {
    const nodeRec = engine.state.getNode(id);
    if (nodeRec) {
      const pos = positions[id];
      if (!pos) return null;
      const tpl = engine.plugins.getNodeTemplate(nodeRec.type);
      const sz = resolveNodeTemplateSize(tpl, undefined, nodeRec.attrs as Record<string, unknown>);
      const shape = tpl?.shape === 'circle' ? 'circle' : tpl?.shape === 'diamond' ? 'diamond' : 'round-rect';
      return { center: { x: pos[0], y: pos[1] }, size: sz, shape, rotation: nodeRec.rotation ?? 0 };
    }
    if (engine.state.getGroup(id)) {
      const snap = deps.getStaticScene?.(engine).snap;
      const grp = snap?.groups.find((g) => g.id === id);
      if (grp) {
        return {
          center: { x: grp.frame.x + grp.frame.width * 0.5, y: grp.frame.y + grp.frame.height * 0.5 },
          size: { width: grp.frame.width, height: grp.frame.height },
          shape: 'round-rect',
          rotation: 0,
        };
      }
      const collapsed = snap?.nodeById.get(id);
      if (collapsed) {
        return {
          center: {
            x: collapsed.bounds.x + collapsed.bounds.width * 0.5,
            y: collapsed.bounds.y + collapsed.bounds.height * 0.5,
          },
          size: { width: collapsed.bounds.width, height: collapsed.bounds.height },
          shape: 'round-rect',
          rotation: 0,
        };
      }
    }
    return null;
  };

  if (ix.dragMode === 'connect' && ix.connectingState) {
    const cs = ix.connectingState;
    const targetNodeId = cs.hoverNodeId;
    if (targetNodeId && targetNodeId !== cs.sourceNodeId) {
      const hasSrc = Boolean(engine.state.getNode(cs.sourceNodeId) || engine.state.getGroup(cs.sourceNodeId));
      const hasTgt = Boolean(engine.state.getNode(targetNodeId) || engine.state.getGroup(targetNodeId));
      if (hasSrc && hasTgt) {
        const doc = engine.getDocument();
        const { positions } = deps.computeEffectivePositions(doc, false);
        const viewKey = engine.state.activeView;
        const anchorMode: EdgeAnchorMode = deps.getEdgeAnchorMode() ?? 'edge';
        const edgeId = `e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const edgeRec: EdgeRecord = {
          id: edgeId,
          type: deps.getDefaultEdgeType?.() ?? 'physical-link',
          source: cs.sourceNodeId,
          target: targetNodeId,
          ...(cs.sourcePortId ? { sourcePort: cs.sourcePortId } : {}),
          ...(cs.hoverPortId ? { targetPort: cs.hoverPortId } : {}),
          directed: deps.getDefaultEdgeDirected?.() ?? true,
          attrs: {},
        };

        const handleAnchors: readonly Point[] = [
          { x: 0, y: -0.5 },
          { x: 0.5, y: 0 },
          { x: 0, y: 0.5 },
          { x: -0.5, y: 0 },
        ];
        const sourceAnchor =
          !cs.sourcePortId && cs.sourceHandleIndex !== null && handleAnchors[cs.sourceHandleIndex]
            ? handleAnchors[cs.sourceHandleIndex]
            : undefined;
        let targetAnchor: Point | undefined;
        const tgtBox = !cs.hoverPortId ? resolveEndpointBox(targetNodeId, positions) : null;
        if (tgtBox) {
          const localWorld = tgtBox.rotation
            ? rotatePointAround(cs.previewWorld, tgtBox.center, -tgtBox.rotation)
            : cs.previewWorld;
          targetAnchor = projectWorldToNodeAnchor(
            tgtBox.center,
            tgtBox.size,
            tgtBox.shape,
            localWorld,
            anchorMode === 'edge'
          );
        }

        engine.transaction('edge.create', (apply) => {
          apply({ op: 'edge.add', edge: edgeRec });
          if (sourceAnchor || targetAnchor) {
            apply({
              op: 'route.set',
              view: viewKey,
              id: edgeId,
              value: {
                mode: 'auto-curve',
                ...(sourceAnchor ? { sourceAnchor } : {}),
                ...(targetAnchor ? { targetAnchor } : {}),
              },
            });
          }
        });
        engine.selection.set([edgeId]);
        deps.emitEdgeCreate?.({
          edge: edgeRec,
          sourceNodeId: cs.sourceNodeId,
          targetNodeId,
        });
      }
    }
    return;
  }

  if (ix.dragMode === 'endpoint' && ix.draggingEndpoint) {
    const ep = ix.draggingEndpoint;
    const edgeRec = engine.state.getEdge(ep.edgeId);
    if (edgeRec) {
      const doc = engine.getDocument();
      const { positions } = deps.computeEffectivePositions(doc, false);
      const viewKey = engine.state.activeView;
      const curOv = doc.views[viewKey]?.edgeRoutes?.[ep.edgeId];
      const anchorMode: EdgeAnchorMode = curOv?.anchorMode ?? deps.getEdgeAnchorMode() ?? 'edge';
      const currentEndId = ep.end === 'source' ? edgeRec.source : edgeRec.target;
      const nextEndId = ep.hoverNodeId ?? currentEndId;
      const tgtBox = resolveEndpointBox(nextEndId, positions);
      if (tgtBox) {
        const localWorld = tgtBox.rotation
          ? rotatePointAround(ep.previewWorld, tgtBox.center, -tgtBox.rotation)
          : ep.previewWorld;
        const nextAnchor = ep.hoverPortId
          ? undefined
          : projectWorldToNodeAnchor(tgtBox.center, tgtBox.size, tgtBox.shape, localWorld, anchorMode === 'edge');
        engine.transaction('edge.moveEndpoint', (apply) => {
          const edgePatch: Partial<EdgeRecord> = {};
          if (nextEndId !== currentEndId) {
            if (ep.end === 'source') edgePatch.source = nextEndId;
            else edgePatch.target = nextEndId;
          }
          const nextPort = ep.hoverPortId ?? undefined;
          if (ep.end === 'source') edgePatch.sourcePort = nextPort;
          else edgePatch.targetPort = nextPort;
          apply({
            op: 'edge.update',
            id: ep.edgeId,
            patch: edgePatch,
          });
          const nextRoute = { ...(curOv ?? { mode: 'auto-curve' as const }) };
          if (ep.end === 'source') {
            if (nextAnchor) nextRoute.sourceAnchor = nextAnchor;
            else delete nextRoute.sourceAnchor;
          } else {
            if (nextAnchor) nextRoute.targetAnchor = nextAnchor;
            else delete nextRoute.targetAnchor;
          }
          apply({ op: 'route.set', view: viewKey, id: ep.edgeId, value: nextRoute });
        });
      }
    }
    return;
  }

  if (ix.dragMode === 'ortho' && ix.draggingOrtho) {
    const curOv = engine.state.getView(engine.state.activeView)?.edgeRoutes?.[ix.draggingOrtho.edgeId];
    const pt = ix.draggingOrtho.previewVia;
    engine.execute('edge.setRoute', {
      edgeId: ix.draggingOrtho.edgeId,
      route: {
        mode: 'orthogonal',
        cornerRadius: curOv?.cornerRadius ?? 6,
        bends: [
          {
            t: 0,
            n: 0,
            absolute: { x: Math.round(pt.x), y: Math.round(pt.y) },
            smooth: false,
          },
        ],
      },
    });
    return;
  }

  if (ix.dragMode === 'bend' && ix.draggingBend) {
    const doc = engine.getDocument();
    const edge = doc.graph.edges.find((ed) => ed.id === ix.draggingBend!.edgeId);
    const { positions } = deps.computeEffectivePositions(doc, false);
    const srcCenter = edge
      ? positions[edge.source]
        ? { x: positions[edge.source]![0], y: positions[edge.source]![1] }
        : resolveEndpointBox(edge.source, positions)?.center
      : undefined;
    const tgtCenter = edge
      ? positions[edge.target]
        ? { x: positions[edge.target]![0], y: positions[edge.target]![1] }
        : resolveEndpointBox(edge.target, positions)?.center
      : undefined;
    if (edge && srcCenter && tgtCenter) {
      const rel = worldToBendRelative(srcCenter, tgtCenter, ix.draggingBend.previewWorld);
      const existingBends = doc.views[doc.activeView]?.edgeRoutes?.[edge.id]?.bends ?? [];
      const nextBends: BendPoint[] =
        ix.draggingBend.index >= 0 && existingBends.length > 0
          ? existingBends.map((b, i) =>
              i === ix.draggingBend!.index ? { t: rel.t, n: rel.n, smooth: b.smooth } : { ...b }
            )
          : [{ t: rel.t, n: rel.n, smooth: ix.draggingBend.smooth }];
      engine.execute('edge.setRoute', {
        edgeId: edge.id,
        route: { mode: 'manual-bends', bends: nextBends },
      });
    }
  }
}
