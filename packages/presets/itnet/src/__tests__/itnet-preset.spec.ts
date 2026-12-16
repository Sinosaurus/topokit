import { describe, expect, it } from 'vitest';
import { createTopoEngine } from '@nova-cbb/topo-core';
import {
  createItNetDemoDocument,
  createItNetPlugin,
  getItNetDeviceTypeLabel,
  getItNetEdgeTypeLabel,
  getItNetLegendLabels,
  getItNetStatusLabel,
  ITNET_ICONS,
  itNetPack,
} from '../index';

describe('ITNet Preset Pack & i18n Helpers', () => {
  it('createItNetPlugin registers ITNET_ICONS into engine', () => {
    const plugin = createItNetPlugin();
    const engine = createTopoEngine({ domainPacks: [itNetPack], plugins: [plugin] });
    const api = engine.plugins.getApi<{ icons: readonly unknown[] }>(plugin.name);
    expect(api?.icons).toHaveLength(ITNET_ICONS.length);
    expect(engine.plugins.getIcon('router')).toBeDefined();
  });

  it('createItNetDemoDocument produces a valid loadable TopoDocument', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createItNetDemoDocument();
    expect(() => engine.load(doc)).not.toThrow();
    expect(doc.graph.nodes.length).toBeGreaterThan(0);
  });

  it('provides zh-CN and en-US labels with fallback for unknown keys', () => {
    expect(getItNetLegendLabels('zh-CN')['status.up']).toBeDefined();
    expect(getItNetLegendLabels('en-US')['status.up']).toBe('Up');
    expect(getItNetStatusLabel('up', 'en-US')).toBe('Up');
    expect(getItNetStatusLabel('unknown-status', 'en-US')).toBe('unknown-status');
    expect(getItNetEdgeTypeLabel('physical-link', 'en-US')).toBe('Physical Link');
    expect(getItNetDeviceTypeLabel('router', 'en-US')).toBe('Router');
  });
});
