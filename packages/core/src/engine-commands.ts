import { VIEW_KEY_NONE } from '../../../spec/topo-protocol';
import type {
  AtomicOp,
  Attrs,
  ChangeSet,
  CommandMap,
  CompositeLayoutSpec,
  ElementId,
  ExecuteOptions,
  GroupControl,
  GroupPhase,
  ResolvedTheme,
  ThemeDefinition,
  TopoEventMap,
  ViewKey,
  ViewState,
  ZoneDimensionDefinition,
} from '../../../spec/topo-protocol';
import type { EventBus } from './event-bus';
import { executeGroupCommand, type GroupCommandKey } from './engine-commands-group';
import { resolveTheme } from './theme';
import { clonePlain, type TransactionEngine, type TransactionRunContext } from './transaction';
import { deepMergeAttrs } from './engine-defaults';
import { computeAlignedPositions, computeDistributedPositions, DEFAULT_ALIGN_NODE_SIZE } from './align';

export interface EngineCommandContext {
  getTxEngine: () => TransactionEngine;
  nowFn: () => number;
  nextGroupCounter: () => number;
  events: EventBus<TopoEventMap>;
  groupRuntime: Map<ElementId, { phase: GroupPhase; control: GroupControl }>;
  packDimensions: readonly ZoneDimensionDefinition[];
  themeRegistry: Map<string, ThemeDefinition>;
  getCurrentTheme: () => ResolvedTheme;
  setCurrentTheme: (next: ResolvedTheme) => void;
  getActiveDimension: () => ZoneDimensionDefinition | undefined;
  runCommittedTx: <T>(
    label: string,
    fn: (apply: (op: AtomicOp) => void, ctx: TransactionRunContext) => T,
    opts?: ExecuteOptions & { allowMerge?: boolean }
  ) => { result: T; changeSet: ChangeSet };
}

export function executeEngineCommand<K extends keyof CommandMap>(
  ctx: EngineCommandContext,
  type: K,
  payload: CommandMap[K]['payload'],
  opts?: ExecuteOptions & { allowMerge?: boolean }
): CommandMap[K]['result'] {
  const txEngine = ctx.getTxEngine();
  const { runCommittedTx, nowFn, events, packDimensions, themeRegistry } = ctx;
  const label = opts?.txLabel ?? type;

  switch (type) {
    case 'graph.applyPatch': {
      const p = payload as CommandMap['graph.applyPatch']['payload'];
      const { changeSet } = runCommittedTx(
        label,
        (apply) => {
          const removeNodeSet = new Set(p.removeNodes ?? []);
          if (removeNodeSet.size > 0) {
            for (const nid of removeNodeSet) {
              const incidentEdges = txEngine.state.edgesOf(nid, 'both');
              if (incidentEdges.length > 0 && p.cascade === 'reject') {
                throw new Error(
                  `E_DANGLING_EDGE: Cannot remove node "${nid}" with incident edges when cascade='reject'`
                );
              }
              for (const eid of incidentEdges) apply({ op: 'edge.remove', id: eid });
              apply({ op: 'node.remove', id: nid });
            }
          }

          for (const eid of p.removeEdges ?? []) {
            if (txEngine.state.getEdge(eid)) apply({ op: 'edge.remove', id: eid });
          }

          for (const incoming of p.upsertNodes ?? []) {
            const existing = txEngine.state.getNode(incoming.id);
            if (!existing) {
              apply({ op: 'node.add', node: incoming });
            } else {
              const nextAttrs =
                p.attrsMerge === 'replace'
                  ? incoming.attrs
                  : p.attrsMerge === 'shallow-merge'
                    ? { ...clonePlain(existing.attrs as Attrs), ...incoming.attrs }
                    : deepMergeAttrs(existing.attrs as Attrs, incoming.attrs);
              apply({
                op: 'node.update',
                id: incoming.id,
                patch: {
                  type: incoming.type,
                  ...(incoming.label !== undefined ? { label: incoming.label } : {}),
                  ...(incoming.groupId !== undefined ? { groupId: incoming.groupId } : {}),
                  ...(incoming.ports !== undefined ? { ports: incoming.ports } : {}),
                  ...(incoming.rotation !== undefined ? { rotation: incoming.rotation } : {}),
                  ...(incoming.visible !== undefined ? { visible: incoming.visible } : {}),
                  attrs: nextAttrs,
                },
              });
            }
          }

          for (const incoming of p.upsertEdges ?? []) {
            const existing = txEngine.state.getEdge(incoming.id);
            if (!existing) {
              apply({ op: 'edge.add', edge: incoming });
            } else {
              const nextAttrs =
                p.attrsMerge === 'replace'
                  ? incoming.attrs
                  : p.attrsMerge === 'shallow-merge'
                    ? { ...clonePlain(existing.attrs as Attrs), ...incoming.attrs }
                    : deepMergeAttrs(existing.attrs as Attrs, incoming.attrs);
              apply({
                op: 'edge.update',
                id: incoming.id,
                patch: {
                  type: incoming.type,
                  source: incoming.source,
                  target: incoming.target,
                  ...(incoming.sourcePort !== undefined ? { sourcePort: incoming.sourcePort } : {}),
                  ...(incoming.targetPort !== undefined ? { targetPort: incoming.targetPort } : {}),
                  directed: incoming.directed,
                  label: incoming.label,
                  attrs: nextAttrs,
                },
              });
            }
          }
        },
        opts
      );
      return (changeSet.ops.length > 0 ? changeSet : null) as CommandMap[K]['result'];
    }

    case 'node.move': {
      const p = payload as CommandMap['node.move']['payload'];
      const viewKey = p.view ?? txEngine.state.activeView;
      runCommittedTx(
        label,
        (apply) => {
          const v = txEngine.state.getView(viewKey);
          const grid = v?.settings.gridSize ?? 10;
          const shouldSnap = p.snap ?? v?.settings.snapToGrid ?? false;
          for (const id of p.ids) {
            const cur = v?.positions[id];
            let nx = (cur?.[0] ?? 0) + p.delta.x;
            let ny = (cur?.[1] ?? 0) + p.delta.y;
            if (shouldSnap && grid > 0) {
              nx = Math.round(nx / grid) * grid;
              ny = Math.round(ny / grid) * grid;
            }
            apply({ op: 'position.set', view: viewKey, id, value: [nx, ny] });
            if (v?.settings.autoPinOnDrag && opts?.origin !== 'layout') {
              apply({
                op: 'pin.set',
                view: viewKey,
                id,
                value: {
                  kind: 'hard',
                  source: 'user',
                  at: { wall: nowFn(), logical: 0, clientId: 'local' },
                },
              });
            }
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'node.setPosition': {
      const p = payload as CommandMap['node.setPosition']['payload'];
      const viewKey = p.view ?? txEngine.state.activeView;
      runCommittedTx(
        label,
        (apply) => {
          for (const item of p.positions) {
            apply({ op: 'position.set', view: viewKey, id: item.id, value: item.value });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'node.pin': {
      const p = payload as CommandMap['node.pin']['payload'];
      const viewKey = p.view ?? txEngine.state.activeView;
      runCommittedTx(
        label,
        (apply) => {
          for (const id of p.ids) {
            apply({
              op: 'pin.set',
              view: viewKey,
              id,
              value: p.pin ? { ...p.pin, at: { wall: nowFn(), logical: 0, clientId: 'local' } } : null,
            });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'node.setPorts': {
      const p = payload as CommandMap['node.setPorts']['payload'];
      const node = txEngine.state.getNode(p.nodeId);
      if (!node) throw new Error(`E_SEMANTIC: Node "${p.nodeId}" does not exist`);
      const validPortIds = new Set<string>();
      for (const pt of p.ports) {
        if (validPortIds.has(pt.id)) {
          throw new Error(`E_SEMANTIC: Duplicate port id "${pt.id}" on node "${p.nodeId}"`);
        }
        validPortIds.add(pt.id);
      }
      runCommittedTx(
        label,
        (apply) => {
          apply({ op: 'node.update', id: p.nodeId, patch: { ports: clonePlain(p.ports) } });
          for (const eid of txEngine.state.edgesOf(p.nodeId, 'both')) {
            const edge = txEngine.state.getEdge(eid);
            if (!edge) continue;
            const patch: { sourcePort?: string; targetPort?: string } = {};
            let dirty = false;
            if (edge.source === p.nodeId && edge.sourcePort && !validPortIds.has(edge.sourcePort)) {
              patch.sourcePort = undefined;
              dirty = true;
            }
            if (edge.target === p.nodeId && edge.targetPort && !validPortIds.has(edge.targetPort)) {
              patch.targetPort = undefined;
              dirty = true;
            }
            if (dirty) apply({ op: 'edge.update', id: eid, patch });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'node.rotate': {
      const p = payload as CommandMap['node.rotate']['payload'];
      if (!Number.isFinite(p.rotation) || p.ids.length === 0) return undefined as CommandMap[K]['result'];
      runCommittedTx(
        label,
        (apply) => {
          for (const id of p.ids) {
            const node = txEngine.state.getNode(id);
            if (!node) continue;
            const base = p.relative ? (node.rotation ?? 0) : 0;
            const raw = base + p.rotation;
            const normalized = ((raw % 360) + 360) % 360;
            const nextRot = Math.abs(normalized) < 1e-6 || Math.abs(normalized - 360) < 1e-6 ? 0 : normalized;
            apply({ op: 'node.update', id, patch: { rotation: nextRot } });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'node.align': {
      const p = payload as CommandMap['node.align']['payload'];
      const viewKey = p.view ?? txEngine.state.activeView;
      const view = txEngine.state.getView(viewKey);
      if (!view || p.ids.length < 2) return undefined as CommandMap[K]['result'];
      const items = p.ids
        .map((id) => {
          const pos = view.positions[id];
          if (!pos || !txEngine.state.getNode(id)) return null;
          const sz = p.sizes?.[id] ?? DEFAULT_ALIGN_NODE_SIZE;
          return { id, x: pos[0] ?? 0, y: pos[1] ?? 0, width: sz.width, height: sz.height };
        })
        .filter((it): it is NonNullable<typeof it> => it !== null);
      const updates = computeAlignedPositions(items, p.type);
      if (updates.length === 0) return undefined as CommandMap[K]['result'];
      runCommittedTx(
        label,
        (apply) => {
          for (const u of updates) {
            apply({ op: 'position.set', view: viewKey, id: u.id, value: u.value });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'node.distribute': {
      const p = payload as CommandMap['node.distribute']['payload'];
      const viewKey = p.view ?? txEngine.state.activeView;
      const view = txEngine.state.getView(viewKey);
      if (!view || p.ids.length < 2) return undefined as CommandMap[K]['result'];
      const items = p.ids
        .map((id) => {
          const pos = view.positions[id];
          if (!pos || !txEngine.state.getNode(id)) return null;
          const sz = p.sizes?.[id] ?? DEFAULT_ALIGN_NODE_SIZE;
          return { id, x: pos[0] ?? 0, y: pos[1] ?? 0, width: sz.width, height: sz.height };
        })
        .filter((it): it is NonNullable<typeof it> => it !== null);
      const updates = computeDistributedPositions(items, p.axis, p.gap);
      if (updates.length === 0) return undefined as CommandMap[K]['result'];
      runCommittedTx(
        label,
        (apply) => {
          for (const u of updates) {
            apply({ op: 'position.set', view: viewKey, id: u.id, value: u.value });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'group.create':
    case 'group.addMembers':
    case 'group.removeMembers':
    case 'group.reparent':
    case 'group.dissolve':
    case 'group.toggle':
    case 'group.bindByBounds':
      return executeGroupCommand(
        ctx,
        type,
        payload as CommandMap[GroupCommandKey]['payload'],
        opts
      ) as CommandMap[K]['result'];

    case 'edge.setRoute': {
      const p = payload as CommandMap['edge.setRoute']['payload'];
      const viewKey = p.view ?? txEngine.state.activeView;
      runCommittedTx(
        label,
        (apply) => {
          apply({ op: 'route.set', view: viewKey, id: p.edgeId, value: p.route });
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'edge.reconnect': {
      const p = payload as CommandMap['edge.reconnect']['payload'];
      if (!txEngine.state.getNode(p.nodeId) && !txEngine.state.getGroup(p.nodeId)) {
        throw new Error(`E_SEMANTIC: Target node or group "${p.nodeId}" does not exist`);
      }
      runCommittedTx(
        label,
        (apply) => {
          apply({
            op: 'edge.update',
            id: p.edgeId,
            patch:
              p.end === 'source' ? { source: p.nodeId, sourcePort: p.port } : { target: p.nodeId, targetPort: p.port },
          });
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'style.setOverride': {
      const p = payload as CommandMap['style.setOverride']['payload'];
      const snap = txEngine.readonlyDoc();
      runCommittedTx(
        label,
        (apply) => {
          for (const id of p.ids) {
            const prev = snap.styles.overrides[id];
            const next = p.merge && prev ? { ...prev, ...p.props } : p.props;
            apply({ op: 'style.override.set', id, value: Object.keys(next).length > 0 ? next : null });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'style.assignClass': {
      const p = payload as CommandMap['style.assignClass']['payload'];
      const snap = txEngine.readonlyDoc();
      runCommittedTx(
        label,
        (apply) => {
          for (const id of p.ids) {
            const cur = snap.styles.classAssignments[id] ?? [];
            let next: string[];
            if (p.mode === 'replace') next = [p.classId];
            else if (p.mode === 'add') next = cur.includes(p.classId) ? cur : [...cur, p.classId];
            else next = cur.filter((c) => c !== p.classId);
            apply({ op: 'style.assign', id, classes: next });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'zone.switchDimension': {
      const p = payload as CommandMap['zone.switchDimension']['payload'];
      const prevDim = ctx.getActiveDimension()?.id ?? null;
      const targetView: ViewKey = p.dimensionId === null ? VIEW_KEY_NONE : `zone:${p.dimensionId}`;

      runCommittedTx(
        label,
        (apply) => {
          if (p.dimensionId !== null) {
            const snap = txEngine.readonlyDoc();
            const existsInDoc = snap.zoneDimensions.some((d) => d.id === p.dimensionId);
            if (!existsInDoc) {
              const fromPack = packDimensions.find((d) => d.id === p.dimensionId);
              if (!fromPack) {
                throw new Error(`E_SEMANTIC: Unknown zone dimension "${p.dimensionId}"`);
              }
              apply({ op: 'dimension.upsert', value: fromPack });
            }
          }
          if (!txEngine.state.getView(targetView)) {
            const curView = txEngine.state.getView(txEngine.state.activeView);
            const copiedPositions: { [nodeId: string]: [number, number] } = {};
            if (curView) {
              for (const [nid, pos] of Object.entries(curView.positions)) {
                copiedPositions[nid] = [pos[0] ?? 0, pos[1] ?? 0];
              }
            }
            const defaultLayoutSpec: CompositeLayoutSpec = {
              root: { algorithm: 'grid' },
              incremental: {
                neighborhoodHops: 1,
                maxDisplacement: 120,
                stability: 0.85,
                fullRelayoutRatio: 0.3,
                compactOnRemove: false,
              },
            };
            apply({
              op: 'view.create',
              value: {
                viewKey: targetView,
                positions: copiedPositions,
                pinned: {},
                layoutSpec: curView
                  ? (clonePlain(curView.layoutSpec) as unknown as CompositeLayoutSpec)
                  : defaultLayoutSpec,
                layoutSeed: curView?.layoutSeed ?? 42,
                settings: curView
                  ? (clonePlain(curView.settings) as unknown as ViewState['settings'])
                  : {
                      crossZoneGroup: 'fragment',
                      zoneDropPolicy: 'clamp',
                      autoPinOnDrag: true,
                      snapToGrid: false,
                      gridSize: 10,
                      maxParallelEdges: 8,
                    },
              },
            });
          }
          apply({ op: 'doc.activeView.set', value: targetView });
        },
        opts
      );
      events.emit('zone:dimension-change', { from: prevDim, to: p.dimensionId });
      return undefined as CommandMap[K]['result'];
    }

    case 'zone.setFrame': {
      const p = payload as CommandMap['zone.setFrame']['payload'];
      runCommittedTx(
        label,
        (apply) => {
          apply({
            op: 'zoneFrame.set',
            view: txEngine.state.activeView,
            zoneKey: p.zoneKey,
            value: { frame: p.frame, locked: p.locked ?? false, manualSize: true },
          });
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'element.setZOrder': {
      const p = payload as CommandMap['element.setZOrder']['payload'];
      const targetSet = new Set(p.ids);
      if (targetSet.size === 0) return undefined as CommandMap[K]['result'];

      const reorderByZ = <T extends { id: ElementId; zIndex?: number }>(
        items: readonly T[],
        selected: ReadonlySet<ElementId>,
        action: 'front' | 'back' | 'forward' | 'backward'
      ): Array<{ id: ElementId; nextZ: number }> => {
        if (items.length <= 1) return [];
        const ordered = items
          .map((item, idx) => ({ id: item.id, z: item.zIndex ?? 0, origZ: item.zIndex ?? 0, idx }))
          .sort((a, b) => a.z - b.z || a.idx - b.idx);
        if (!ordered.some((it) => selected.has(it.id))) return [];

        const nextOrder = [...ordered];
        if (action === 'front') {
          const rest = nextOrder.filter((it) => !selected.has(it.id));
          const picked = nextOrder.filter((it) => selected.has(it.id));
          nextOrder.splice(0, nextOrder.length, ...rest, ...picked);
        } else if (action === 'back') {
          const picked = nextOrder.filter((it) => selected.has(it.id));
          const rest = nextOrder.filter((it) => !selected.has(it.id));
          nextOrder.splice(0, nextOrder.length, ...picked, ...rest);
        } else if (action === 'forward') {
          for (let i = nextOrder.length - 2; i >= 0; i--) {
            if (selected.has(nextOrder[i]!.id) && !selected.has(nextOrder[i + 1]!.id)) {
              const tmp = nextOrder[i]!;
              nextOrder[i] = nextOrder[i + 1]!;
              nextOrder[i + 1] = tmp;
            }
          }
        } else if (action === 'backward') {
          for (let i = 1; i < nextOrder.length; i++) {
            if (selected.has(nextOrder[i]!.id) && !selected.has(nextOrder[i - 1]!.id)) {
              const tmp = nextOrder[i]!;
              nextOrder[i] = nextOrder[i - 1]!;
              nextOrder[i - 1] = tmp;
            }
          }
        }

        const updates: Array<{ id: ElementId; nextZ: number }> = [];
        for (let i = 0; i < nextOrder.length; i++) {
          const entry = nextOrder[i]!;
          const nextZ = i + 1;
          if (entry.origZ !== nextZ) {
            updates.push({ id: entry.id, nextZ });
          }
        }
        return updates;
      };

      const snap = txEngine.readonlyDoc();
      const nodeUpdates = reorderByZ(snap.graph.nodes, targetSet, p.action);
      const edgeUpdates = reorderByZ(snap.graph.edges, targetSet, p.action);
      const groupUpdates: Array<{ id: ElementId; nextZ: number }> = [];
      const groupsByParent = new Map<ElementId | null, (typeof snap.groups)[number][]>();
      for (const g of snap.groups) {
        const key = g.parentId ?? null;
        let bucket = groupsByParent.get(key);
        if (!bucket) {
          bucket = [];
          groupsByParent.set(key, bucket);
        }
        bucket.push(g);
      }
      for (const siblings of groupsByParent.values()) {
        groupUpdates.push(...reorderByZ(siblings, targetSet, p.action));
      }

      if (nodeUpdates.length === 0 && edgeUpdates.length === 0 && groupUpdates.length === 0) {
        return undefined as CommandMap[K]['result'];
      }

      runCommittedTx(
        label,
        (apply) => {
          for (const u of nodeUpdates) {
            apply({ op: 'node.update', id: u.id, patch: { zIndex: u.nextZ } });
          }
          for (const u of edgeUpdates) {
            apply({ op: 'edge.update', id: u.id, patch: { zIndex: u.nextZ } });
          }
          for (const u of groupUpdates) {
            apply({ op: 'group.update', id: u.id, patch: { zIndex: u.nextZ } });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'element.setVisible': {
      const p = payload as CommandMap['element.setVisible']['payload'];
      const uniqueIds = Array.from(new Set(p.ids));
      if (uniqueIds.length === 0) return undefined as CommandMap[K]['result'];
      const targetVisible = p.visible !== false;
      const nextValue = targetVisible ? undefined : false;
      const nodeIds: ElementId[] = [];
      const groupIds: ElementId[] = [];
      for (const id of uniqueIds) {
        const node = txEngine.state.getNode(id);
        if (node) {
          const curVisible = node.visible !== false;
          if (curVisible !== targetVisible) nodeIds.push(id);
          continue;
        }
        const grp = txEngine.state.getGroup(id);
        if (grp) {
          const curVisible = grp.visible !== false;
          if (curVisible !== targetVisible) groupIds.push(id);
        }
      }
      if (nodeIds.length === 0 && groupIds.length === 0) {
        return undefined as CommandMap[K]['result'];
      }
      runCommittedTx(
        label,
        (apply) => {
          for (const nid of nodeIds) {
            apply({ op: 'node.update', id: nid, patch: { visible: nextValue } });
          }
          for (const gid of groupIds) {
            apply({ op: 'group.update', id: gid, patch: { visible: nextValue } });
          }
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'filter.set': {
      const p = payload as CommandMap['filter.set']['payload'];
      runCommittedTx(
        label,
        (apply) => {
          apply({ op: 'filter.set', value: p });
        },
        opts
      );
      return undefined as CommandMap[K]['result'];
    }

    case 'theme.set': {
      const p = payload as CommandMap['theme.set']['payload'];
      const snap = txEngine.readonlyDoc();
      const nextThemeRef = { ...snap.theme, ...p };
      let nextResolved: ResolvedTheme | undefined;
      if (p.themeId) {
        const def = themeRegistry.get(p.themeId);
        if (!def) throw new Error(`E_THEME_INVALID: Unknown themeId "${p.themeId}"`);
        nextResolved = resolveTheme(def, themeRegistry);
      }
      runCommittedTx(
        label,
        (apply) => {
          apply({ op: 'theme.set', value: nextThemeRef });
        },
        { ...opts, recordHistory: opts?.recordHistory ?? false }
      );
      if (nextResolved) {
        ctx.setCurrentTheme(nextResolved);
      }
      const cur = ctx.getCurrentTheme();
      events.emit('theme:change', { themeId: cur.id, version: cur.version });
      return undefined as CommandMap[K]['result'];
    }

    default:
      throw new Error(`Unsupported command "${String(type)}" in synchronous execute`);
  }
}
