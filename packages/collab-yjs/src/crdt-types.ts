import type {
  CompositeLayoutSpec,
  DocumentMeta,
  EdgeRecord,
  GroupRecord,
  HlcTimestamp,
  NodeRecord,
  ThemeReference,
  ViewSettings,
} from '@nova-cbb/topo-core';

/**
 * 扁平 CRDT LWW 单元格（无数组映射，天然满足交换律、结合律、幂等律）。
 * 当 value === null 且 deleted === true 时表示墓碑（Tombstone）。
 */
export interface CrdtCell {
  key: string;
  value: unknown;
  deleted: boolean;
  hlc: HlcTimestamp;
}

/** 增量同步包：可乱序、重复、离线重连后批量合并 */
export interface CrdtUpdate {
  cells: CrdtCell[];
}

/**
 * 与真实 Yjs `Y.Doc` / `Y.Map` 兼容的最小结构接口。
 * 宿主项目若安装了 `yjs`，可通过 `bindToYDoc()` 直接挂载同步，无需硬绑定依赖。
 */
export interface YMapLike<T = unknown> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  delete(key: string): void;
  forEach(fn: (value: T, key: string) => void): void;
  observe?(fn: () => void): void;
  unobserve?(fn: () => void): void;
}

export interface YDocLike {
  getMap<T = unknown>(name: string): YMapLike<T>;
  transact(fn: () => void, origin?: unknown): void;
}

export const DEFAULT_LAYOUT_SPEC: CompositeLayoutSpec = {
  root: { algorithm: 'grid' },
  incremental: {
    neighborhoodHops: 1,
    maxDisplacement: 120,
    stability: 0.85,
    fullRelayoutRatio: 0.3,
    compactOnRemove: false,
  },
};

export const DEFAULT_VIEW_SETTINGS: ViewSettings = {
  crossZoneGroup: 'fragment',
  zoneDropPolicy: 'clamp',
  autoPinOnDrag: true,
  snapToGrid: false,
  gridSize: 10,
  maxParallelEdges: 8,
};

export function defaultMeta(): DocumentMeta {
  return {
    createdAt: '2026-12-08T00:00:00Z',
    updatedAt: '2026-12-08T00:00:00Z',
    revision: 0,
  };
}

export function defaultTheme(): ThemeReference {
  return {
    themeId: 'dark',
    densityId: 'comfortable',
    overridePolicy: 'auto-contrast',
  };
}

export function encodeKeySegment(seg: string): string {
  return encodeURIComponent(seg);
}

export function decodeKeySegment(seg: string): string {
  return decodeURIComponent(seg);
}

/**
 * 编译期协议字段穷举守卫：若 NodeRecord / EdgeRecord / GroupRecord 新增字段而未同步 CRDT 单元映射，TypeScript 编译期直接阻断。
 */
export const CRDT_NODE_FIELD_GUARD = {
  type: true,
  label: true,
  attrs: true,
  groupId: true,
  ports: true,
  zIndex: true,
  visible: true,
} as const satisfies Record<keyof Omit<NodeRecord, 'id'>, true>;

export const CRDT_EDGE_FIELD_GUARD = {
  type: true,
  source: true,
  target: true,
  sourcePort: true,
  targetPort: true,
  directed: true,
  label: true,
  attrs: true,
  zIndex: true,
} as const satisfies Record<keyof Omit<EdgeRecord, 'id'>, true>;

export const CRDT_GROUP_FIELD_GUARD = {
  parentId: true,
  label: true,
  type: true,
  attrs: true,
  innerLayout: true,
  expandPolicy: true,
  collapsedTemplate: true,
  aggregateEdges: true,
  emptyPolicy: true,
  zIndex: true,
  visible: true,
} as const satisfies Record<keyof Omit<GroupRecord, 'id'>, true>;
