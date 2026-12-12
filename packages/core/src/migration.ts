import { TOPO_PROTOCOL_VERSION, VIEW_KEY_NONE } from '../../../spec/topo-protocol';
import type { GroupRecord, NodeRecord, TopoDocument, ViewState } from '../../../spec/topo-protocol';
import { createTopoEngine } from './engine';
import { normalizeGroupForest } from './group';
import { clonePlain } from './transaction';

export interface MigrationResult {
  doc: TopoDocument;
  migratedFrom: string;
  appliedSteps: string[];
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * 阶段 4 §2.3 / PBT-MIGRATE：历史协议文档无损升级至当前 TOPO_PROTOCOL_VERSION (1.0.0)
 * - 兼容 0.8/0.9 早期字段（node.parent / comboId -> groupId，group.parent -> parentId，styles.assignments -> classAssignments）；
 * - 自动补齐缺失的协同就绪默认字段、视图默认配置及主题策略，并对分组森林执行确定性去环规范化。
 */
export function migrateDocument(rawInput: unknown): MigrationResult {
  if (!isPlainObj(rawInput)) {
    throw new Error('E_MIGRATE_INVALID: Input payload must be a plain JSON object');
  }

  const raw = clonePlain(rawInput);
  const appliedSteps: string[] = [];
  const origVersion = typeof raw.protocolVersion === 'string' ? raw.protocolVersion : '0.0.0';

  if (origVersion !== TOPO_PROTOCOL_VERSION) {
    raw.protocolVersion = TOPO_PROTOCOL_VERSION;
    appliedSteps.push(`protocolVersion:${origVersion}->${TOPO_PROTOCOL_VERSION}`);
  }

  if (typeof raw.id !== 'string' || raw.id.length === 0) {
    raw.id = 'doc-migrated';
    appliedSteps.push('id:default');
  }

  // 1. meta 规范化
  const rawMeta = isPlainObj(raw.meta) ? raw.meta : {};
  raw.meta = {
    ...(typeof rawMeta.title === 'string' ? { title: rawMeta.title } : {}),
    createdAt: typeof rawMeta.createdAt === 'string' ? rawMeta.createdAt : '2026-01-01T00:00:00Z',
    updatedAt: typeof rawMeta.updatedAt === 'string' ? rawMeta.updatedAt : '2026-01-01T00:00:00Z',
    ...(Array.isArray(rawMeta.domainPacks) ? { domainPacks: rawMeta.domainPacks } : {}),
    revision: typeof rawMeta.revision === 'number' && rawMeta.revision >= 0 ? Math.floor(rawMeta.revision) : 0,
  };

  // 2. graph 节点与边迁移（legacy parent / comboId -> groupId）
  const rawGraph = isPlainObj(raw.graph) ? raw.graph : {};
  const rawNodes = Array.isArray(rawGraph.nodes) ? rawGraph.nodes : [];
  const migratedNodes: NodeRecord[] = rawNodes.filter(isPlainObj).map(n => {
    let gid: string | null = null;
    if (typeof n.groupId === 'string') {
      gid = n.groupId;
    } else if (typeof n.parent === 'string') {
      gid = n.parent;
      appliedSteps.push(`node.${String(n.id)}.parent->groupId`);
    } else if (typeof n.comboId === 'string') {
      gid = n.comboId;
      appliedSteps.push(`node.${String(n.id)}.comboId->groupId`);
    }
    return {
      id: String(n.id),
      type: typeof n.type === 'string' ? n.type : 'default-node',
      ...(typeof n.label === 'string' ? { label: n.label } : {}),
      groupId: gid,
      ...(Array.isArray(n.ports) ? { ports: n.ports as NodeRecord['ports'] } : {}),
      attrs: isPlainObj(n.attrs) ? (n.attrs as NodeRecord['attrs']) : {},
    };
  });

  const rawEdges = Array.isArray(rawGraph.edges) ? rawGraph.edges : [];
  const migratedEdges = rawEdges.filter(isPlainObj).map(e => ({
    id: String(e.id),
    type: typeof e.type === 'string' ? e.type : 'default-edge',
    source: String(e.source),
    target: String(e.target),
    directed: typeof e.directed === 'boolean' ? e.directed : false,
    ...(typeof e.label === 'string' ? { label: e.label } : {}),
    ...(typeof e.sourcePort === 'string' ? { sourcePort: e.sourcePort } : {}),
    ...(typeof e.targetPort === 'string' ? { targetPort: e.targetPort } : {}),
    attrs: isPlainObj(e.attrs) ? (e.attrs as NodeRecord['attrs']) : {},
  }));

  if (typeof rawGraph.attrsPolicy !== 'string') {
    appliedSteps.push('graph.attrsPolicy:default(collab)');
  }
  raw.graph = {
    attrsPolicy:
      rawGraph.attrsPolicy === 'external' || rawGraph.attrsPolicy === 'hybrid'
        ? rawGraph.attrsPolicy
        : 'collab',
    nodes: migratedNodes,
    edges: migratedEdges,
  };

  // 3. groups 迁移与无环森林规范化
  const rawGroups = Array.isArray(raw.groups) ? raw.groups : [];
  const prelimGroups: GroupRecord[] = rawGroups.filter(isPlainObj).map(g => {
    const pid =
      typeof g.parentId === 'string'
        ? g.parentId
        : typeof g.parent === 'string'
          ? g.parent
          : null;
    if (typeof g.parent === 'string' && g.parentId === undefined) {
      appliedSteps.push(`group.${String(g.id)}.parent->parentId`);
    }
    const ep = isPlainObj(g.expandPolicy) ? g.expandPolicy : {};
    return {
      id: String(g.id),
      parentId: pid,
      label: typeof g.label === 'string' ? g.label : String(g.id),
      type: typeof g.type === 'string' ? g.type : 'default-group',
      attrs: isPlainObj(g.attrs) ? (g.attrs as GroupRecord['attrs']) : {},
      expandPolicy: {
        mode: ep.mode === 'manual' ? 'manual' : 'auto',
        expandPx: typeof ep.expandPx === 'number' ? ep.expandPx : 420,
        collapsePx: typeof ep.collapsePx === 'number' ? ep.collapsePx : 240,
        manualStickiness:
          ep.manualStickiness === 'persistent' || ep.manualStickiness === 'session'
            ? ep.manualStickiness
            : 'ancestor-collapse',
      },
      aggregateEdges:
        g.aggregateEdges === 'merge-all' || g.aggregateEdges === 'none'
          ? g.aggregateEdges
          : 'merge-by-type',
      emptyPolicy: g.emptyPolicy === 'auto-remove' ? 'auto-remove' : 'keep',
    };
  });
  const normForest = normalizeGroupForest(prelimGroups);
  if (normForest.brokenCycles.length > 0) {
    appliedSteps.push(`groups.cyclesBroken:${normForest.brokenCycles.join(',')}`);
  }
  raw.groups = normForest.groups;

  // 4. zoneDimensions 与 views
  raw.zoneDimensions = Array.isArray(raw.zoneDimensions) ? raw.zoneDimensions : [];
  const activeView = typeof raw.activeView === 'string' ? raw.activeView : VIEW_KEY_NONE;
  raw.activeView = activeView;

  const rawViews = isPlainObj(raw.views) ? raw.views : {};
  const viewsOut: Record<string, ViewState> = {};
  for (const [vk, vv] of Object.entries(rawViews)) {
    if (!isPlainObj(vv)) continue;
    const rawSettings = isPlainObj(vv.settings) ? vv.settings : {};
    const rawSpec = isPlainObj(vv.layoutSpec) ? vv.layoutSpec : {};
    viewsOut[vk] = {
      viewKey: vk as ViewState['viewKey'],
      positions: isPlainObj(vv.positions) ? (vv.positions as ViewState['positions']) : {},
      pinned: isPlainObj(vv.pinned) ? (vv.pinned as ViewState['pinned']) : {},
      ...(isPlainObj(vv.edgeRoutes) ? { edgeRoutes: vv.edgeRoutes as ViewState['edgeRoutes'] } : {}),
      ...(isPlainObj(vv.zoneFrames) ? { zoneFrames: vv.zoneFrames as ViewState['zoneFrames'] } : {}),
      ...(isPlainObj(vv.groupFrames) ? { groupFrames: vv.groupFrames as ViewState['groupFrames'] } : {}),
      ...(isPlainObj(vv.groupUi) ? { groupUi: vv.groupUi as ViewState['groupUi'] } : {}),
      layoutSpec: {
        root: isPlainObj(rawSpec.root)
          ? (rawSpec.root as unknown as ViewState['layoutSpec']['root'])
          : { algorithm: 'grid' },
        incremental: isPlainObj(rawSpec.incremental)
          ? (rawSpec.incremental as unknown as ViewState['layoutSpec']['incremental'])
          : {
              neighborhoodHops: 1,
              maxDisplacement: 120,
              stability: 0.85,
              fullRelayoutRatio: 0.3,
              compactOnRemove: false,
            },
      },
      layoutSeed: typeof vv.layoutSeed === 'number' ? vv.layoutSeed : 42,
      settings: {
        crossZoneGroup:
          rawSettings.crossZoneGroup === 'hull-overlay' || rawSettings.crossZoneGroup === 'primary-zone'
            ? rawSettings.crossZoneGroup
            : 'fragment',
        zoneDropPolicy:
          rawSettings.zoneDropPolicy === 'reassign-attr' || rawSettings.zoneDropPolicy === 'free-with-warning'
            ? rawSettings.zoneDropPolicy
            : 'clamp',
        autoPinOnDrag: typeof rawSettings.autoPinOnDrag === 'boolean' ? rawSettings.autoPinOnDrag : true,
        snapToGrid: typeof rawSettings.snapToGrid === 'boolean' ? rawSettings.snapToGrid : false,
        gridSize: typeof rawSettings.gridSize === 'number' ? rawSettings.gridSize : 10,
        maxParallelEdges: typeof rawSettings.maxParallelEdges === 'number' ? rawSettings.maxParallelEdges : 8,
      },
    };
  }
  if (!viewsOut[activeView]) {
    viewsOut[activeView] = {
      viewKey: activeView as ViewState['viewKey'],
      positions: {},
      pinned: {},
      layoutSpec: {
        root: { algorithm: 'grid' },
        incremental: {
          neighborhoodHops: 1,
          maxDisplacement: 120,
          stability: 0.85,
          fullRelayoutRatio: 0.3,
          compactOnRemove: false,
        },
      },
      layoutSeed: 42,
      settings: {
        crossZoneGroup: 'fragment',
        zoneDropPolicy: 'clamp',
        autoPinOnDrag: true,
        snapToGrid: false,
        gridSize: 10,
        maxParallelEdges: 8,
      },
    };
    appliedSteps.push(`views.${activeView}:createdDefault`);
  }
  raw.views = viewsOut;

  // 5. styles（legacy assignments -> classAssignments）
  const rawStyles = isPlainObj(raw.styles) ? raw.styles : {};
  if (isPlainObj(rawStyles.assignments) && rawStyles.classAssignments === undefined) {
    appliedSteps.push('styles.assignments->classAssignments');
  }
  raw.styles = {
    classes: Array.isArray(rawStyles.classes) ? rawStyles.classes : [],
    encodings: Array.isArray(rawStyles.encodings) ? rawStyles.encodings : [],
    classAssignments: isPlainObj(rawStyles.classAssignments)
      ? rawStyles.classAssignments
      : isPlainObj(rawStyles.assignments)
        ? rawStyles.assignments
        : {},
    overrides: isPlainObj(rawStyles.overrides) ? rawStyles.overrides : {},
  };

  // 6. theme 默认策略补齐
  const rawTheme = isPlainObj(raw.theme) ? raw.theme : {};
  if (typeof rawTheme.densityId !== 'string' || typeof rawTheme.overridePolicy !== 'string') {
    appliedSteps.push('theme:filledDefaults');
  }
  raw.theme = {
    themeId: typeof rawTheme.themeId === 'string' ? rawTheme.themeId : 'ops-dark',
    densityId:
      rawTheme.densityId === 'compact' || rawTheme.densityId === 'dense'
        ? rawTheme.densityId
        : 'comfortable',
    overridePolicy:
      rawTheme.overridePolicy === 'preserve' || rawTheme.overridePolicy === 'remap-to-nearest-token'
        ? rawTheme.overridePolicy
        : 'auto-contrast',
    ...(Array.isArray(rawTheme.customThemes) ? { customThemes: rawTheme.customThemes } : {}),
  };

  return {
    doc: raw as unknown as TopoDocument,
    migratedFrom: origVersion,
    appliedSteps,
  };
}

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (isPlainObj(value)) {
    const sortedKeys = Object.keys(value).sort();
    const out: Record<string, unknown> = {};
    for (const k of sortedKeys) {
      if (value[k] !== undefined) {
        out[k] = canonicalizeJson(value[k]);
      }
    }
    return out;
  }
  return value;
}

/**
 * 阶段 4 §2.1：持久化往返幂等校验器（断言 load(D) -> serialize() 除 updatedAt 外完全等价，零 @runtime 字段泄漏）
 */
export function verifyDocumentRoundTrip(doc: TopoDocument): {
  ok: boolean;
  canonicalBefore: string;
  canonicalAfter: string;
} {
  const engine = createTopoEngine();
  engine.load(doc);
  const after = engine.serialize();
  engine.dispose();

  const normBefore = clonePlain(doc);
  const normAfter = clonePlain(after);
  normBefore.meta.updatedAt = 'NORMALIZED';
  normAfter.meta.updatedAt = 'NORMALIZED';

  const canonicalBefore = JSON.stringify(canonicalizeJson(normBefore));
  const canonicalAfter = JSON.stringify(canonicalizeJson(normAfter));
  return {
    ok: canonicalBefore === canonicalAfter,
    canonicalBefore,
    canonicalAfter,
  };
}
