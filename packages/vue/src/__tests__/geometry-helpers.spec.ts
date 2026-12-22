import { describe, expect, it } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE, type TopoDocument } from '@nova-cbb/topo-core';
import {
  buildResizeHandles,
  canDetachFromActiveZone,
  collectGroupDescendantGroups,
  collectGroupDescendantNodes,
  computeResizedRect,
  getActiveAttrZonePath,
  isOnGroupBorder,
  pointInsideRect,
  setAttrByPath,
  withAlpha,
} from '@nova-cbb/topo-canvas';

describe('@nova-cbb/topo-vue geometry-helpers', () => {
  it('buildResizeHandles generates 8 corner/edge handles and computeResizedRect clamps to minW/minH', () => {
    const rect = { x: 100, y: 100, width: 200, height: 100 };
    const handles = buildResizeHandles('n1', rect);
    expect(handles).toHaveLength(8);
    expect(handles[0]!.pos).toEqual({ x: 100, y: 100 });
    expect(handles[4]!.pos).toEqual({ x: 300, y: 200 });

    const resized = computeResizedRect(rect, 4, -180, -80, 96, 44);
    expect(resized.width).toBe(96);
    expect(resized.height).toBe(44);

    const snapped = computeResizedRect(rect, 0, -13, -7, 96, 44, 10);
    expect(snapped.x).toBe(90);
    expect(snapped.y).toBe(90);
  });

  it('pointInsideRect, isOnGroupBorder, and withAlpha behave deterministically', () => {
    const r = { x: 10, y: 20, width: 100, height: 60 };
    expect(pointInsideRect({ x: 50, y: 40 }, r)).toBe(true);
    expect(pointInsideRect({ x: 112, y: 40 }, r, 4)).toBe(true);
    expect(isOnGroupBorder({ x: 11, y: 40 }, r, 3)).toBe(true);
    expect(isOnGroupBorder({ x: 50, y: 40 }, r, 3)).toBe(false);
    expect(withAlpha([1, 0.5, 0.25, 0.8], 2)).toEqual([1, 0.5, 0.25, 1]);
  });

  it('collectGroupDescendantNodes and collectGroupDescendantGroups traverse nested groups', () => {
    const engine = createTopoEngine();
    const doc: TopoDocument = engine.getDocument();
    doc.graph.nodes = [
      { id: 'n1', type: 'router', groupId: 'g1', attrs: {} },
      { id: 'n2', type: 'switch', groupId: 'g2', attrs: {} },
    ];
    doc.groups = [
      {
        id: 'g1',
        type: 'group',
        parentId: null,
        attrs: {},
        expandPolicy: { mode: 'auto', collapsePx: 24, expandPx: 48, manualStickiness: 'session' },
        aggregateEdges: 'none',
        emptyPolicy: 'keep',
      },
      {
        id: 'g2',
        type: 'group',
        parentId: 'g1',
        attrs: {},
        expandPolicy: { mode: 'auto', collapsePx: 24, expandPx: 48, manualStickiness: 'session' },
        aggregateEdges: 'none',
        emptyPolicy: 'keep',
      },
    ];
    doc.zoneDimensions = [
      {
        id: 'env',
        label: 'Env',
        resolver: { resolver: 'attr-value', params: { path: 'attrs.env' } },
        unmatched: 'outside',
        multiValue: 'first',
        arrangement: { kind: 'row' },
        innerLayout: { algorithm: 'grid' },
        padding: 24,
        gap: 24,
        growAnchor: 'top-left',
        emptyPolicy: 'remove',
        compactOnShrink: false,
      },
    ];
    doc.views[VIEW_KEY_NONE]!.positions = { n1: [0, 0], n2: [50, 50] };

    engine.load(doc);

    expect(collectGroupDescendantNodes(engine, 'g1')).toEqual(['n1', 'n2']);
    expect(collectGroupDescendantGroups(engine, 'g1')).toEqual(['g1', 'g2']);

    expect(getActiveAttrZonePath(doc)).toBeNull();
    expect(canDetachFromActiveZone(doc)).toBe(false);

    const zoneDoc: TopoDocument = { ...doc, activeView: 'zone:env' };
    expect(getActiveAttrZonePath(zoneDoc)).toBe('attrs.env');
    expect(canDetachFromActiveZone(zoneDoc)).toBe(true);
  });

  it('setAttrByPath writes nested paths without mutating input attrs', () => {
    const orig = { meta: { tier: 'core' } };
    const next = setAttrByPath(orig, 'attrs.meta.region', 'cn-north');
    expect(next).toEqual({ meta: { tier: 'core', region: 'cn-north' } });
    expect(orig).toEqual({ meta: { tier: 'core' } });
  });
});
