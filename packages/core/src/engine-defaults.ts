import { TOPO_PROTOCOL_VERSION, VIEW_KEY_NONE } from '../../../spec/topo-protocol';
import type { Attrs, ThemeDefinition, TopoDocument } from '../../../spec/topo-protocol';
import { clonePlain } from './transaction';

export const BUILTIN_LIGHT_THEME: ThemeDefinition = {
  id: 'light',
  name: 'Light',
  colorScheme: 'light',
  primitives: {
    canvas: '#F1F5F9',
    surface: '#FFFFFF',
    border: '#1677FF',
    warn: '#D97706',
    crit: '#DC2626',
    ok: '#10B981',
    text: '#0F172A',
    sub: '#475569',
    edge: '#64748B',
    zoneBg: '#E2E8F0',
    zoneBorder: '#94A3B8',
  },
  semantic: {
    'color.canvas.bg': { ref: 'canvas' },
    'color.zone.bg': { ref: 'zoneBg', alpha: 0.65 },
    'color.zone.border': { ref: 'zoneBorder' },
    'color.node.surface': { ref: 'surface' },
    'color.node.border': { ref: 'border' },
    'color.text.primary': { ref: 'text' },
    'color.text.secondary': { ref: 'sub' },
    'color.edge.default': { ref: 'edge' },
    'color.level.normal': { ref: 'ok' },
    'color.level.warning': { ref: 'warn' },
    'color.level.critical': { ref: 'crit' },
    'color.level.unknown': { ref: 'sub' },
    'color.state.selected': { ref: 'border' },
    'color.state.hover': { ref: 'border' },
  },
};

export const BUILTIN_DARK_THEME: ThemeDefinition = {
  id: 'ops-dark',
  name: 'Ops Dark',
  colorScheme: 'dark',
  primitives: {
    canvas: '#0B101B',
    surface: '#172134',
    border: '#38BDF8',
    warn: '#FACC15',
    crit: '#F87171',
    ok: '#34D399',
    text: '#F1F5F9',
    sub: '#94A3B8',
    edge: '#64748B',
    zoneBg: '#141E30',
    zoneBorder: '#334155',
  },
  semantic: {
    'color.canvas.bg': { ref: 'canvas' },
    'color.zone.bg': { ref: 'zoneBg', alpha: 0.68 },
    'color.zone.border': { ref: 'zoneBorder' },
    'color.node.surface': { ref: 'surface' },
    'color.node.border': { ref: 'border' },
    'color.text.primary': { ref: 'text' },
    'color.text.secondary': { ref: 'sub' },
    'color.edge.default': { ref: 'edge' },
    'color.level.normal': { ref: 'ok' },
    'color.level.warning': { ref: 'warn' },
    'color.level.critical': { ref: 'crit' },
    'color.level.unknown': { ref: 'sub' },
    'color.state.selected': { ref: 'border' },
    'color.state.hover': { ref: 'border' },
  },
};

export function createEmptyDocument(): TopoDocument {
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'doc-empty',
    meta: {
      createdAt: '2026-12-08T00:00:00Z',
      updatedAt: '2026-12-08T00:00:00Z',
      revision: 0,
    },
    graph: { attrsPolicy: 'collab', nodes: [], edges: [] },
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    groups: [],
    views: {
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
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
      },
    },
    styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
    theme: { themeId: 'ops-dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
  };
}

export function deepMergeAttrs(base: Attrs, incoming: Attrs): Attrs {
  const out: Attrs = clonePlain(base);
  for (const [k, v] of Object.entries(incoming)) {
    const existing = out[k];
    if (
      v !== null &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      existing !== null &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      out[k] = deepMergeAttrs(existing as Attrs, v as Attrs);
    } else {
      out[k] = clonePlain(v);
    }
  }
  return out;
}
