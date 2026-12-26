import type { EdgeRecord, ElementId, GroupRecord, NodeRecord, TopoDocument, Vec2 } from '../../../spec/topo-protocol';
import type { TopoPluginDefinition } from './plugin-host';

export type DiffStatus = 'added' | 'removed' | 'modified';

export interface ElementDiffEntry<T> {
  id: ElementId;
  status: DiffStatus;
  before?: T;
  after?: T;
  changedFields: string[];
  geometryChanged?: boolean;
  /** 仅在 removed 节点上保留基线中心坐标，便于画布绘制虚线幽灵轮廓 */
  beforePosition?: Vec2;
}

export interface TopologyDiffSummary {
  addedNodes: number;
  removedNodes: number;
  modifiedNodes: number;
  addedEdges: number;
  removedEdges: number;
  modifiedEdges: number;
  addedGroups: number;
  removedGroups: number;
  modifiedGroups: number;
  totalChanges: number;
}

export interface TopologyDiffResult {
  nodes: ElementDiffEntry<NodeRecord>[];
  edges: ElementDiffEntry<EdgeRecord>[];
  groups: ElementDiffEntry<GroupRecord>[];
  nodeStatusById: Map<ElementId, DiffStatus>;
  edgeStatusById: Map<ElementId, DiffStatus>;
  groupStatusById: Map<ElementId, DiffStatus>;
  summary: TopologyDiffSummary;
}

export interface DiffDocumentsOptions {
  /** 是否把视图节点坐标变化计入 modified（默认 true） */
  includeGeometry?: boolean;
  /** 坐标对比容差（像素，默认 0.5） */
  geometryEpsilon?: number;
  /** 忽略对比的 attrs 键列表 */
  ignoreAttrKeys?: readonly string[];
  /** 指定对比的 viewKey（默认各自 activeView） */
  viewKey?: string;
}

function stableEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!stableEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as Record<string, unknown>);
    const kb = Object.keys(b as Record<string, unknown>);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!stableEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
    }
    return true;
  }
  return false;
}

function diffAttrMaps(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
  ignoreSet: ReadonlySet<string>
): string[] {
  const changed: string[] = [];
  const keys = new Set<string>([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const k of keys) {
    if (ignoreSet.has(k)) continue;
    if (!stableEqual(a?.[k], b?.[k])) {
      changed.push(`attrs.${k}`);
    }
  }
  return changed;
}

function vec2Equal(a: Vec2 | undefined, b: Vec2 | undefined, eps: number): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
}

/** 编译期协议字段穷举守卫：一旦 NodeRecord / EdgeRecord / GroupRecord 新增字段而未在此声明，TypeScript 立即报错 */
const NODE_DIFF_FIELDS = {
  type: 'scalar',
  label: 'scalar',
  attrs: 'attrs',
  groupId: 'scalar',
  ports: 'deep',
  rotation: 'scalar',
  zIndex: 'scalar',
  visible: 'visible',
} as const satisfies Record<keyof Omit<NodeRecord, 'id'>, 'scalar' | 'deep' | 'attrs' | 'visible'>;

const EDGE_DIFF_FIELDS = {
  type: 'scalar',
  source: 'scalar',
  target: 'scalar',
  sourcePort: 'scalar',
  targetPort: 'scalar',
  directed: 'scalar',
  label: 'scalar',
  attrs: 'attrs',
  zIndex: 'scalar',
} as const satisfies Record<keyof Omit<EdgeRecord, 'id'>, 'scalar' | 'deep' | 'attrs'>;

const GROUP_DIFF_FIELDS = {
  parentId: 'scalar',
  label: 'scalar',
  type: 'scalar',
  attrs: 'attrs',
  innerLayout: 'deep',
  expandPolicy: 'deep',
  collapsedTemplate: 'scalar',
  aggregateEdges: 'scalar',
  emptyPolicy: 'scalar',
  zIndex: 'scalar',
  visible: 'visible',
} as const satisfies Record<keyof Omit<GroupRecord, 'id'>, 'scalar' | 'deep' | 'attrs' | 'visible'>;

function diffRecordFields<T extends { attrs: Record<string, unknown> }>(
  beforeRec: T,
  afterRec: T,
  spec: Readonly<Record<string, 'scalar' | 'deep' | 'attrs' | 'visible'>>,
  ignoreSet: ReadonlySet<string>
): string[] {
  const changed: string[] = [];
  const bObj = beforeRec as unknown as Record<string, unknown>;
  const aObj = afterRec as unknown as Record<string, unknown>;
  for (const [field, mode] of Object.entries(spec)) {
    if (mode === 'attrs') {
      changed.push(
        ...diffAttrMaps(
          beforeRec.attrs as Record<string, unknown>,
          afterRec.attrs as Record<string, unknown>,
          ignoreSet
        )
      );
    } else if (mode === 'visible') {
      if ((bObj[field] !== false) !== (aObj[field] !== false)) {
        changed.push(field);
      }
    } else if (mode === 'deep') {
      if (!stableEqual(bObj[field], aObj[field])) {
        changed.push(field);
      }
    } else if (bObj[field] !== aObj[field]) {
      changed.push(field);
    }
  }
  return changed;
}

/**
 * 纯函数拓扑差异对比：对比基线文档与目标文档的节点、边、分组增删改及位置变化。
 */
export function diffDocuments(
  baseDoc: TopoDocument,
  targetDoc: TopoDocument,
  options?: DiffDocumentsOptions
): TopologyDiffResult {
  const includeGeometry = options?.includeGeometry ?? true;
  const eps = options?.geometryEpsilon ?? 0.5;
  const ignoreSet = new Set<string>(options?.ignoreAttrKeys ?? []);

  const basePositions = baseDoc.views[options?.viewKey ?? baseDoc.activeView]?.positions ?? {};
  const targetPositions = targetDoc.views[options?.viewKey ?? targetDoc.activeView]?.positions ?? {};

  const nodes: ElementDiffEntry<NodeRecord>[] = [];
  const edges: ElementDiffEntry<EdgeRecord>[] = [];
  const groups: ElementDiffEntry<GroupRecord>[] = [];
  const nodeStatusById = new Map<ElementId, DiffStatus>();
  const edgeStatusById = new Map<ElementId, DiffStatus>();
  const groupStatusById = new Map<ElementId, DiffStatus>();

  const baseNodes = new Map(baseDoc.graph.nodes.map((n) => [n.id, n]));
  const targetNodes = new Map(targetDoc.graph.nodes.map((n) => [n.id, n]));

  let addedNodes = 0;
  let removedNodes = 0;
  let modifiedNodes = 0;

  for (const [id, tn] of targetNodes) {
    const bn = baseNodes.get(id);
    if (!bn) {
      addedNodes += 1;
      nodeStatusById.set(id, 'added');
      nodes.push({ id, status: 'added', after: tn, changedFields: ['*'] });
      continue;
    }
    const changedFields = diffRecordFields(
      bn as unknown as { attrs: Record<string, unknown> },
      tn as unknown as { attrs: Record<string, unknown> },
      NODE_DIFF_FIELDS,
      ignoreSet
    );
    const geomChanged = includeGeometry && !vec2Equal(basePositions[id], targetPositions[id], eps);
    if (geomChanged) changedFields.push('position');

    if (changedFields.length > 0) {
      modifiedNodes += 1;
      nodeStatusById.set(id, 'modified');
      nodes.push({
        id,
        status: 'modified',
        before: bn,
        after: tn,
        changedFields,
        geometryChanged: geomChanged,
      });
    }
  }
  for (const [id, bn] of baseNodes) {
    if (!targetNodes.has(id)) {
      removedNodes += 1;
      nodeStatusById.set(id, 'removed');
      nodes.push({
        id,
        status: 'removed',
        before: bn,
        changedFields: ['*'],
        beforePosition: basePositions[id],
      });
    }
  }

  const baseEdges = new Map(baseDoc.graph.edges.map((e) => [e.id, e]));
  const targetEdges = new Map(targetDoc.graph.edges.map((e) => [e.id, e]));

  let addedEdges = 0;
  let removedEdges = 0;
  let modifiedEdges = 0;

  for (const [id, te] of targetEdges) {
    const be = baseEdges.get(id);
    if (!be) {
      addedEdges += 1;
      edgeStatusById.set(id, 'added');
      edges.push({ id, status: 'added', after: te, changedFields: ['*'] });
      continue;
    }
    const changedFields = diffRecordFields(
      be as unknown as { attrs: Record<string, unknown> },
      te as unknown as { attrs: Record<string, unknown> },
      EDGE_DIFF_FIELDS,
      ignoreSet
    );
    if (changedFields.length > 0) {
      modifiedEdges += 1;
      edgeStatusById.set(id, 'modified');
      edges.push({ id, status: 'modified', before: be, after: te, changedFields });
    }
  }
  for (const [id, be] of baseEdges) {
    if (!targetEdges.has(id)) {
      removedEdges += 1;
      edgeStatusById.set(id, 'removed');
      edges.push({ id, status: 'removed', before: be, changedFields: ['*'] });
    }
  }

  const baseGroups = new Map(baseDoc.groups.map((g) => [g.id, g]));
  const targetGroups = new Map(targetDoc.groups.map((g) => [g.id, g]));

  let addedGroups = 0;
  let removedGroups = 0;
  let modifiedGroups = 0;

  for (const [id, tg] of targetGroups) {
    const bg = baseGroups.get(id);
    if (!bg) {
      addedGroups += 1;
      groupStatusById.set(id, 'added');
      groups.push({ id, status: 'added', after: tg, changedFields: ['*'] });
      continue;
    }
    const changedFields = diffRecordFields(
      bg as unknown as { attrs: Record<string, unknown> },
      tg as unknown as { attrs: Record<string, unknown> },
      GROUP_DIFF_FIELDS,
      ignoreSet
    );
    if (changedFields.length > 0) {
      modifiedGroups += 1;
      groupStatusById.set(id, 'modified');
      groups.push({ id, status: 'modified', before: bg, after: tg, changedFields });
    }
  }
  for (const [id, bg] of baseGroups) {
    if (!targetGroups.has(id)) {
      removedGroups += 1;
      groupStatusById.set(id, 'removed');
      groups.push({ id, status: 'removed', before: bg, changedFields: ['*'] });
    }
  }

  return {
    nodes,
    edges,
    groups,
    nodeStatusById,
    edgeStatusById,
    groupStatusById,
    summary: {
      addedNodes,
      removedNodes,
      modifiedNodes,
      addedEdges,
      removedEdges,
      modifiedEdges,
      addedGroups,
      removedGroups,
      modifiedGroups,
      totalChanges:
        addedNodes +
        removedNodes +
        modifiedNodes +
        addedEdges +
        removedEdges +
        modifiedEdges +
        addedGroups +
        removedGroups +
        modifiedGroups,
    },
  };
}

export interface TopologyDiffPluginApi {
  compare(baseDoc: TopoDocument, targetDoc?: TopoDocument, opts?: DiffDocumentsOptions): TopologyDiffResult;
  getActiveDiff(): TopologyDiffResult | null;
  clear(): void;
}

interface DiffCanvas2DLike {
  save(): void;
  restore(): void;
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  font: string;
  textAlign: string;
  setLineDash(segments: number[]): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
}

/**
 * 标准拓扑差异对比微内核插件：
 * 注册 `diff.compare` / `diff.clear` 命令与 `afterNodes` 差异渲染图层（新增绿 / 变更琥珀 / 删除红虚线幽灵框）。
 */
export function createTopologyDiffPlugin(options?: {
  defaultNodeWidth?: number;
  defaultNodeHeight?: number;
}): TopoPluginDefinition<void, TopologyDiffPluginApi> {
  const defaultW = options?.defaultNodeWidth ?? 156;
  const defaultH = options?.defaultNodeHeight ?? 68;

  return {
    name: '@kaiyangjs/plugin-diff',
    version: '1.0.0',
    setup(ctx) {
      let activeDiff: TopologyDiffResult | null = null;

      const compare = (
        baseDoc: TopoDocument,
        targetDoc?: TopoDocument,
        opts?: DiffDocumentsOptions
      ): TopologyDiffResult => {
        const engine = ctx.getEngine<{ getDocument(): TopoDocument }>();
        const target = targetDoc ?? engine?.getDocument();
        if (!target) {
          throw new Error('TopologyDiffPlugin: target TopoDocument is required when engine is unbound');
        }
        activeDiff = diffDocuments(baseDoc, target, opts);
        return activeDiff;
      };

      const clear = (): void => {
        activeDiff = null;
      };

      ctx.commands.register<
        { baseDoc: TopoDocument; targetDoc?: TopoDocument; options?: DiffDocumentsOptions },
        TopologyDiffResult
      >({
        id: 'diff.compare',
        label: 'Compare Topology Snapshots',
        handler: (payload) => compare(payload.baseDoc, payload.targetDoc, payload.options),
      });

      ctx.commands.register<void, void>({
        id: 'diff.clear',
        label: 'Clear Topology Diff Overlay',
        handler: () => clear(),
      });

      ctx.renderLayers.register({
        id: 'topology-diff-overlay',
        stage: 'afterNodes',
        order: 90,
        render: (rawCtx, frame) => {
          if (!activeDiff || activeDiff.summary.totalChanges === 0) return;
          const g = rawCtx as DiffCanvas2DLike;
          const engine = ctx.getEngine<{
            getDocument(): TopoDocument;
            theme: { getCurrent(): { colorScheme?: 'light' | 'dark' } };
          }>();
          const doc = engine?.getDocument();
          if (!doc) return;
          const activePos = frame.nodePositions ?? doc.views[doc.activeView]?.positions ?? {};
          const isLight = engine?.theme.getCurrent().colorScheme === 'light';
          const colors: Record<DiffStatus, { stroke: string; badgeBg: string; tag: string }> = {
            added: { stroke: isLight ? '#059669' : '#34D399', badgeBg: '#059669', tag: '+' },
            modified: { stroke: isLight ? '#D97706' : '#FBBF24', badgeBg: '#D97706', tag: '~' },
            removed: { stroke: isLight ? '#DC2626' : '#F87171', badgeBg: '#DC2626', tag: '-' },
          };

          for (const entry of activeDiff.nodes) {
            if (entry.status === 'removed') {
              if (frame.onlyNodeIds) continue;
            } else {
              if (frame.excludeNodeIds?.has(entry.id)) continue;
              if (frame.onlyNodeIds && !frame.onlyNodeIds.has(entry.id)) continue;
            }
            const center = entry.status === 'removed' ? entry.beforePosition : activePos[entry.id];
            if (!center) continue;
            const x = center[0] - defaultW * 0.5;
            const y = center[1] - defaultH * 0.5;
            const pal = colors[entry.status];
            const pad = 4;
            g.save();
            g.strokeStyle = pal.stroke;
            g.lineWidth = 2.4;
            if (entry.status === 'removed') {
              g.setLineDash([6, 4]);
            }
            g.strokeRect(x - pad, y - pad, defaultW + pad * 2, defaultH + pad * 2);
            g.setLineDash([]);
            g.fillStyle = pal.badgeBg;
            g.fillRect(x + defaultW - 12, y - 12, 18, 18);
            g.fillStyle = '#FFFFFF';
            g.font = '700 12px system-ui, sans-serif';
            g.textAlign = 'center';
            g.fillText(pal.tag, x + defaultW - 3, y + 1);
            g.restore();
          }
        },
      });

      return {
        compare,
        getActiveDiff: () => activeDiff,
        clear,
      };
    },
  };
}
