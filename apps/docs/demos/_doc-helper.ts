import {
  TOPO_PROTOCOL_VERSION,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type StyleSheetData,
  type TopoDocument,
  type ViewState,
} from '@nova-cbb/topo-core';

export function createDemoDoc(opts: {
  id: string;
  title: string;
  nodes: NodeRecord[];
  edges: EdgeRecord[];
  positions: Record<string, [number, number]>;
  groups?: GroupRecord[];
  domainPacks?: string[];
  themeId?: string;
  edgeRoutes?: ViewState['edgeRoutes'];
  styles?: Partial<StyleSheetData>;
}): TopoDocument {
  const now = '2026-12-15T00:00:00Z';
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: opts.id,
    meta: {
      title: opts.title,
      createdAt: now,
      updatedAt: now,
      domainPacks: opts.domainPacks ?? ['itnet'],
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes: opts.nodes,
      edges: opts.edges,
    },
    groups: opts.groups ?? [],
    zoneDimensions: [],
    activeView: '__none__',
    views: {
      __none__: {
        viewKey: '__none__',
        positions: opts.positions,
        pinned: {},
        edgeRoutes: opts.edgeRoutes ?? {},
        layoutSpec: {
          root: { algorithm: 'dagre' },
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
          autoPinOnDrag: false,
          snapToGrid: false,
          gridSize: 10,
          maxParallelEdges: 6,
        },
      },
    },
    theme: {
      themeId: opts.themeId ?? 'dark',
      densityId: 'comfortable',
      overridePolicy: 'auto-contrast',
    },
    styles: {
      classes: opts.styles?.classes ?? [],
      classAssignments: opts.styles?.classAssignments ?? {},
      encodings: opts.styles?.encodings ?? [],
      overrides: opts.styles?.overrides ?? {},
    },
  };
}
