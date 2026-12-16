import { describe, expect, it } from 'vitest';
import { createTopoEngine, projectVisibleGraph, VIEW_KEY_NONE } from '@nova-cbb/topo-core';
import { itNetPack } from '@nova-cbb/topo-preset-itnet';
import { createAdvancedFeaturesDemoDocument, createDemoDocumentById } from '../demo-scenarios';

describe('playground demo-scenarios', () => {
  it('loads advanced-features scenario with 18-edge hub-fanout-core and collapsed grp-dr', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createAdvancedFeaturesDemoDocument();

    expect(() => engine.load(doc)).not.toThrow();

    const loaded = engine.getDocument();
    const hub = engine.state.getNode('hub-fanout-core');
    expect(hub).toBeDefined();
    expect(hub?.label).toContain('高扇出核心交换机');

    const incidentEdges = loaded.graph.edges.filter(
      (e) => e.source === 'hub-fanout-core' || e.target === 'hub-fanout-core',
    );
    expect(incidentEdges).toHaveLength(18);
    expect(loaded.views[VIEW_KEY_NONE]?.groupUi?.['grp-dr']?.state).toBe('collapsed');
    expect(loaded.views[VIEW_KEY_NONE]?.positions['hub-fanout-core']).toBeDefined();

    const vis = projectVisibleGraph(loaded, new Set(['grp-dr']));
    expect(vis.visibleNodes.has('hub-fanout-core')).toBe(true);
    expect(
      vis.visibleEdges.filter((e) => e.source === 'hub-fanout-core' || e.target === 'hub-fanout-core'),
    ).toHaveLength(18);
  });

  it('loads default itnet scenario without throwing', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createDemoDocumentById('itnet-default');
    expect(() => engine.load(doc)).not.toThrow();
    expect(engine.getDocument().graph.nodes.length).toBeGreaterThan(0);
  });
});
