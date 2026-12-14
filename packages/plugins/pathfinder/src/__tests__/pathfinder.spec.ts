import { describe, expect, it } from 'vitest';
import {
  computeNHopNeighborhood,
  findKShortestPaths,
  planAutoPeekExpand,
  searchTopologyElements,
} from '@nova-cbb/topo-plugin-pathfinder';
import { createItNetDemoDocument } from '@nova-cbb/topo-preset-itnet';

describe('@nova-cbb/topo-plugin-pathfinder (N-Hop, Yen K-Shortest Paths, Auto-Peek Search)', () => {
  it('extracts N-hop neighborhoods and finds distinct Yen K-shortest loopless paths', () => {
    const doc = createItNetDemoDocument();

    const hop1 = computeNHopNeighborhood(doc, ['rt-wan-01'], { maxHops: 1 });
    expect(hop1.nodeIds.has('rt-wan-01')).toBe(true);
    expect(hop1.nodeIds.has('fw-dmz-01')).toBe(true);
    expect(hop1.nodeIds.has('fw-dmz-02')).toBe(true);
    expect(hop1.nodeIds.has('srv-db-01')).toBe(false);

    const kPaths = findKShortestPaths(doc, 'rt-wan-01', 'srv-db-01', { k: 2, respectDirected: false });
    expect(kPaths.length).toBe(2);
    expect(kPaths[0]!.nodeIds[0]).toBe('rt-wan-01');
    expect(kPaths[0]!.nodeIds[kPaths[0]!.nodeIds.length - 1]).toBe('srv-db-01');
    expect(kPaths[1]!.edgeIds.join('->')).not.toBe(kPaths[0]!.edgeIds.join('->'));
    expect(kPaths[0]!.totalCost).toBeLessThanOrEqual(kPaths[1]!.totalCost);
  });

  it('searches by IP / label and plans ancestor group auto-expand order (INV-SEARCH-01)', () => {
    const doc = createItNetDemoDocument();
    const hits = searchTopologyElements(doc, '10.20.1.12');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.id).toBe('srv-k8s-02');

    const collapsed = new Set<string>(['grp-app-pool']);
    const toExpand = planAutoPeekExpand(doc, 'srv-k8s-02', collapsed);
    expect(toExpand).toEqual(['grp-app-pool']);
  });
});
