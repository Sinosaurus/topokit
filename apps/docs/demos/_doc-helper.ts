import {
  TOPO_PROTOCOL_VERSION,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type StyleSheetData,
  type TopoDocument,
  type ViewState,
} from '@kaiyangjs/core';
import { translateDemoText } from './_demo-i18n';

function isEnDocs(): boolean {
  if (typeof document !== 'undefined') {
    const lang = (document.documentElement.lang || '').toLowerCase();
    if (lang.startsWith('en')) return true;
    if (lang.startsWith('zh')) return false;
  }
  if (typeof window !== 'undefined') {
    const path = window.location.pathname || '';
    if (path === '/en' || path.startsWith('/en/') || path.includes('/en/')) return true;
  }
  return false;
}

function mapText(value: string | undefined, en: boolean): string | undefined {
  if (!en || !value) return value;
  return translateDemoText(value);
}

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
  const en = isEnDocs();
  const now = '2026-12-15T00:00:00Z';
  const nodes: NodeRecord[] = en
    ? opts.nodes.map((n) => {
        const nextAttrs = n.attrs ? { ...n.attrs } : undefined;
        if (nextAttrs && typeof nextAttrs.badgeText === 'string') {
          nextAttrs.badgeText = translateDemoText(nextAttrs.badgeText);
        }
        return {
          ...n,
          label: mapText(n.label, en),
          attrs: nextAttrs ?? n.attrs,
        };
      })
    : opts.nodes;
  const edges: EdgeRecord[] = en
    ? opts.edges.map((e) => ({
        ...e,
        label: mapText(e.label, en),
        labels: e.labels
          ? e.labels.map((lb) => ({
              ...lb,
              text: translateDemoText(lb.text),
            }))
          : e.labels,
      }))
    : opts.edges;
  const groups: GroupRecord[] = en
    ? (opts.groups ?? []).map((g) => ({
        ...g,
        label: translateDemoText(g.label),
      }))
    : (opts.groups ?? []);

  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: opts.id,
    meta: {
      title: en ? translateDemoText(opts.title) : opts.title,
      createdAt: now,
      updatedAt: now,
      domainPacks: opts.domainPacks ?? ['itnet'],
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes,
      edges,
    },
    groups,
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
