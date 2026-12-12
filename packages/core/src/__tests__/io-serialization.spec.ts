import { describe, expect, it } from 'vitest';
import {
  compressDocumentGzip,
  decompressDocumentGzip,
  deserializeDocument,
  serializeDocumentCanonical,
  supportsGzipStream,
  VIEW_KEY_NONE,
  type TopoDocument,
} from '../index';

function makeDoc(): TopoDocument {
  return {
    protocolVersion: '1.0.0',
    id: 'io-spec-doc',
    meta: {
      title: 'IO Spec',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        { id: 'n2', type: 'node', label: 'Beta', groupId: null, attrs: { z: 1, a: 2 } },
        { id: 'n1', type: 'node', label: 'Alpha', groupId: null, attrs: { a: 2, z: 1 } },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2', type: 'link', directed: true, attrs: { weight: 10 } },
      ],
    },
    zoneDimensions: [],
    activeView: VIEW_KEY_NONE,
    groups: [],
    styles: { classes: [], encodings: [], classAssignments: {}, overrides: {} },
    theme: { themeId: 'ops-dark', densityId: 'comfortable', overridePolicy: 'auto-contrast' },
    views: {
      [VIEW_KEY_NONE]: {
        viewKey: VIEW_KEY_NONE,
        layoutSpec: {
          root: { algorithm: 'grid' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 200,
            stability: 0.7,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 42,
        positions: { n2: [200, 100], n1: [100, 100] },
        pinned: {},
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: false,
          snapToGrid: true,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      },
    },
    extensions: {},
  };
}

describe('Core IO canonical serialization & gzip stream', () => {
  it('produces identical canonical JSON regardless of object key insertion order', () => {
    const d1 = makeDoc();
    const d2: TopoDocument = {
      ...d1,
      views: {
        [VIEW_KEY_NONE]: {
          ...d1.views[VIEW_KEY_NONE]!,
          positions: { n1: [100, 100], n2: [200, 100] },
        },
      },
    };
    const s1 = serializeDocumentCanonical(d1);
    const s2 = serializeDocumentCanonical(d2);
    expect(s1).toBe(s2);
    expect(deserializeDocument(s1)).toEqual(d1);
  });

  it('round-trips TopoDocument through native gzip CompressionStream', async () => {
    if (!supportsGzipStream()) return;
    const doc = makeDoc();
    const gz = await compressDocumentGzip(doc);
    // gzip 魔数 0x1f 0x8b
    expect(gz[0]).toBe(0x1f);
    expect(gz[1]).toBe(0x8b);
    const restored = await decompressDocumentGzip(gz);
    expect(serializeDocumentCanonical(restored)).toBe(serializeDocumentCanonical(doc));
  });
});
