import type {
  AtomicOp,
  ChangeSet,
  CommandMap,
  ElementId,
  ExecuteOptions,
  GroupControl,
  GroupPhase,
  TopoEventMap,
} from '../../../spec/topo-protocol';
import type { EventBus } from './event-bus';
import { planDropIntoGroup } from './group';
import type { TransactionEngine, TransactionRunContext } from './transaction';

export type GroupCommandKey =
  | 'group.create'
  | 'group.addMembers'
  | 'group.removeMembers'
  | 'group.reparent'
  | 'group.dissolve'
  | 'group.toggle'
  | 'group.bindByBounds';

export interface GroupCommandContext {
  getTxEngine: () => TransactionEngine;
  nowFn: () => number;
  nextGroupCounter: () => number;
  events: EventBus<TopoEventMap>;
  groupRuntime: Map<ElementId, { phase: GroupPhase; control: GroupControl }>;
  runCommittedTx: <T>(
    label: string,
    fn: (apply: (op: AtomicOp) => void, ctx: TransactionRunContext) => T,
    opts?: ExecuteOptions & { allowMerge?: boolean }
  ) => { result: T; changeSet: ChangeSet };
}

export function executeGroupCommand(
  ctx: GroupCommandContext,
  type: GroupCommandKey,
  payload: CommandMap[GroupCommandKey]['payload'],
  opts?: ExecuteOptions & { allowMerge?: boolean }
): CommandMap[GroupCommandKey]['result'] {
  const txEngine = ctx.getTxEngine();
  const { runCommittedTx, nowFn, events, groupRuntime } = ctx;
  const label = opts?.txLabel ?? type;

  switch (type) {
    case 'group.create': {
      const p = payload as CommandMap['group.create']['payload'];
      const groupId = `grp-${ctx.nextGroupCounter()}-${nowFn().toString(36)}`;
      runCommittedTx(
        label,
        (apply) => {
          apply({
            op: 'group.add',
            group: {
              id: groupId,
              parentId: p.parentId ?? null,
              label: p.label ?? '新建分组',
              type: p.type ?? 'default-group',
              attrs: {},
              expandPolicy: {
                mode: 'auto',
                expandPx: 480,
                collapsePx: 320,
                manualStickiness: 'ancestor-collapse',
              },
              aggregateEdges: 'merge-by-type',
              emptyPolicy: 'keep',
            },
          });
          const dropOps = planDropIntoGroup(p.members, groupId, { x: 0, y: 0 }, txEngine.state);
          for (const op of dropOps ?? []) {
            if (op.op !== 'position.set') apply(op);
          }
        },
        opts
      );
      groupRuntime.set(groupId, { phase: 'expanded', control: 'auto' });
      return groupId;
    }

    case 'group.addMembers': {
      const p = payload as CommandMap['group.addMembers']['payload'];
      runCommittedTx(
        label,
        (apply) => {
          const dropOps = planDropIntoGroup(p.members, p.groupId, { x: 0, y: 0 }, txEngine.state);
          if (dropOps === null) throw new Error('E_SEMANTIC: Cyclic group drop rejected');
          for (const op of dropOps) {
            if (op.op !== 'position.set') apply(op);
          }
        },
        opts
      );
      return undefined;
    }

    case 'group.removeMembers': {
      const p = payload as CommandMap['group.removeMembers']['payload'];
      runCommittedTx(
        label,
        (apply) => {
          const targetGrp = txEngine.state.getGroup(p.groupId);
          const fallbackParent = targetGrp?.parentId ?? null;
          for (const id of p.members) {
            const n = txEngine.state.getNode(id);
            if (n && n.groupId === p.groupId) {
              apply({ op: 'node.update', id, patch: { groupId: fallbackParent } });
            }
            const g = txEngine.state.getGroup(id);
            if (g && g.parentId === p.groupId) {
              apply({ op: 'group.update', id, patch: { parentId: fallbackParent } });
            }
          }
        },
        opts
      );
      return undefined;
    }

    case 'group.reparent': {
      const p = payload as CommandMap['group.reparent']['payload'];
      if (p.parentId !== null) {
        const ancestors = txEngine.state.ancestorsOf(p.parentId);
        if (p.parentId === p.groupId || ancestors.includes(p.groupId)) {
          throw new Error('E_SEMANTIC: Cannot reparent group into itself or its descendant');
        }
      }
      runCommittedTx(
        label,
        (apply) => {
          apply({ op: 'group.update', id: p.groupId, patch: { parentId: p.parentId } });
        },
        opts
      );
      return undefined;
    }

    case 'group.dissolve': {
      const p = payload as CommandMap['group.dissolve']['payload'];
      const removedGroupIds: ElementId[] = [];
      runCommittedTx(
        label,
        (apply) => {
          const grp = txEngine.state.getGroup(p.groupId);
          if (!grp) return;
          const parent = grp.parentId;
          const children = txEngine.state.childrenOf(p.groupId);
          if (p.keepChildren) {
            for (const nid of children.nodes) {
              apply({ op: 'node.update', id: nid, patch: { groupId: parent } });
            }
            for (const gid of children.groups) {
              apply({ op: 'group.update', id: gid, patch: { parentId: parent } });
            }
            for (const eid of txEngine.state.edgesOf(p.groupId, 'both')) {
              apply({ op: 'edge.remove', id: eid });
            }
            apply({ op: 'group.remove', id: p.groupId });
            removedGroupIds.push(p.groupId);
          } else {
            // 递归收集全部子孙分组与节点（带防环 seen 保护），自底向上安全移除
            const groupsPostOrder: ElementId[] = [];
            const seenGroups = new Set<ElementId>();
            const collectGroup = (gid: ElementId) => {
              if (seenGroups.has(gid)) return;
              seenGroups.add(gid);
              const ch = txEngine.state.childrenOf(gid);
              for (const childGid of ch.groups) collectGroup(childGid);
              groupsPostOrder.push(gid);
            };
            collectGroup(p.groupId);

            const nodesToRemove: ElementId[] = [];
            const seenNodes = new Set<ElementId>();
            for (const gid of groupsPostOrder) {
              for (const nid of txEngine.state.childrenOf(gid).nodes) {
                if (!seenNodes.has(nid)) {
                  seenNodes.add(nid);
                  nodesToRemove.push(nid);
                }
              }
            }

            const edgesToRemove = new Set<ElementId>();
            for (const nid of nodesToRemove) {
              for (const eid of txEngine.state.edgesOf(nid, 'both')) edgesToRemove.add(eid);
            }
            for (const gid of groupsPostOrder) {
              for (const eid of txEngine.state.edgesOf(gid, 'both')) edgesToRemove.add(eid);
            }

            for (const eid of edgesToRemove) apply({ op: 'edge.remove', id: eid });
            for (const nid of nodesToRemove) apply({ op: 'node.remove', id: nid });
            for (const gid of groupsPostOrder) {
              apply({ op: 'group.remove', id: gid });
              removedGroupIds.push(gid);
            }
          }
        },
        opts
      );
      for (const gid of removedGroupIds) {
        groupRuntime.delete(gid);
      }
      return undefined;
    }

    case 'group.toggle': {
      const p = payload as CommandMap['group.toggle']['payload'];
      const grp = txEngine.state.getGroup(p.groupId);
      if (!grp) return undefined;
      const next: { phase: GroupPhase; control: GroupControl } =
        p.state === 'expanded'
          ? { phase: 'expanded', control: 'manual-expanded' }
          : p.state === 'collapsed'
            ? { phase: 'collapsed', control: 'manual-collapsed' }
            : { phase: groupRuntime.get(p.groupId)?.phase ?? 'expanded', control: 'auto' };

      if (grp.expandPolicy.manualStickiness === 'persistent') {
        runCommittedTx(
          label,
          (apply) => {
            apply({
              op: 'groupUi.set',
              view: txEngine.state.activeView,
              id: p.groupId,
              value: p.state === 'auto' ? null : { state: p.state },
            });
          },
          opts
        );
      }
      groupRuntime.set(p.groupId, next);
      events.emit('group:phase', { groupId: p.groupId, phase: next.phase, control: next.control });
      return undefined;
    }

    case 'group.bindByBounds': {
      const p = payload as CommandMap['group.bindByBounds']['payload'];
      const grp = txEngine.state.getGroup(p.groupId);
      if (!grp) throw new Error(`E_SEMANTIC: Group "${p.groupId}" does not exist`);
      const view = txEngine.state.getView(txEngine.state.activeView);
      const mode = p.mode ?? 'sync';
      const added: ElementId[] = [];
      const removed: ElementId[] = [];
      const snap = txEngine.readonlyDoc();
      const b = p.bounds;
      const inBounds = (id: ElementId): boolean => {
        const pos = view?.positions[id];
        if (!pos) return false;
        const px = pos[0] ?? 0;
        const py = pos[1] ?? 0;
        const sz = p.sizes?.[id];
        if (sz) {
          const hw = sz.width / 2;
          const hh = sz.height / 2;
          return px + hw >= b.x && px - hw <= b.x + b.width && py + hh >= b.y && py - hh <= b.y + b.height;
        }
        return px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height;
      };
      for (const n of snap.graph.nodes) {
        if (n.visible === false) continue;
        const inside = inBounds(n.id);
        const isEligibleToBind = n.groupId === null || n.groupId === (grp.parentId ?? null);
        if ((mode === 'bind' || mode === 'sync') && inside && n.groupId !== p.groupId && isEligibleToBind) {
          added.push(n.id);
        } else if ((mode === 'unbind' || mode === 'sync') && !inside && n.groupId === p.groupId) {
          removed.push(n.id);
        }
      }
      if (added.length > 0 || removed.length > 0) {
        runCommittedTx(
          label,
          (apply) => {
            for (const nid of added) {
              apply({ op: 'node.update', id: nid, patch: { groupId: p.groupId } });
            }
            for (const nid of removed) {
              apply({ op: 'node.update', id: nid, patch: { groupId: grp.parentId ?? null } });
            }
          },
          opts
        );
      }
      return { added, removed };
    }
  }
}
