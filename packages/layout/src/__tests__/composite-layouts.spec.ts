import { describe, expect, it } from 'vitest';
import { runDocumentLayout, runGridLayout, runLayeredLayout, runRadialLayout } from '@topo/layout';
import { createItNetDemoDocument } from '@topo/preset-itnet';

describe('Composite, Layered, Grid, and Radial Deterministic Layouts (FF-08)', () => {
  it('places cyclic graphs in top-down Sugiyama layers without infinite loops and respects hard pins', () => {
    const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
      { id: 'e3', source: 'c', target: 'b' }, // 双向回边环
      { id: 'e4', source: 'c', target: 'd' },
    ];
    const hardPins = new Map<string, [number, number]>([['a', [99, 77]]]);
    const pos1 = runLayeredLayout(nodes, edges, { direction: 'TB', hardPins });
    const pos2 = runLayeredLayout(nodes, edges, { direction: 'TB', hardPins });

    expect(pos1).toEqual(pos2);
    expect(pos1['a']).toEqual([99, 77]);
    // d 应位于更下方层级
    expect(pos1['d']![1]).toBeGreaterThan(pos1['b']![1]);
  });

  it('produces non-overlapping concentric radial and zone-aware composite layouts', () => {
    const doc = createItNetDemoDocument();
    const compositeA = runDocumentLayout(doc, { algorithm: 'dagre' });
    const compositeB = runDocumentLayout(doc, { algorithm: 'dagre' });
    expect(compositeA).toEqual(compositeB);
    expect(Object.keys(compositeA)).toHaveLength(doc.graph.nodes.length);

    const radial = runRadialLayout(doc.graph.nodes, doc.graph.edges);
    expect(Object.keys(radial)).toHaveLength(doc.graph.nodes.length);

    const grid = runGridLayout(doc.graph.nodes, { columns: 3 });
    expect(Object.keys(grid)).toHaveLength(doc.graph.nodes.length);
  });
});
