import { describe, expect, it } from 'vitest';
import { createTopoEngine, validateDocumentSemantic } from '@kaiyangjs/core';
import {
  createItNetDemoDocument,
  createItNetPlugin,
  getItNetDeviceTypeLabel,
  getItNetEdgeTypeLabel,
  getItNetLegendLabels,
  getItNetStatusLabel,
  ITNET_I18N_MESSAGES,
  ITNET_ICONS,
  itNetPack,
} from '../index';

describe('@kaiyangjs/preset-itnet full contract', () => {
  it('registers all 4 ITNet vector icons via createItNetPlugin and exposes pack metadata', () => {
    expect(itNetPack.name).toBe('@kaiyangjs/preset-itnet');
    expect(itNetPack.icons).toBe(ITNET_ICONS);
    expect(ITNET_ICONS.map((i) => i.name)).toEqual(['router', 'firewall', 'switch', 'server']);
    for (const icon of ITNET_ICONS) {
      expect(icon.viewBox).toBe(24);
      expect(icon.svgPath?.length ?? 0).toBeGreaterThan(10);
    }

    const plugin = createItNetPlugin();
    const engine = createTopoEngine({ domainPacks: [itNetPack], plugins: [plugin] });
    for (const icon of ITNET_ICONS) {
      expect(engine.plugins.getIcon(icon.name)?.svgPath).toBe(icon.svgPath);
    }
    engine.dispose();
  });

  it('defines device-card node template with expected primitives, bindings, and LOD fallbacks', () => {
    const tpl = itNetPack.nodeTemplates?.find((t) => t.type === 'device-card');
    expect(tpl).toBeDefined();
    expect(tpl!.shape).toBe('round-rect');
    expect(tpl!.primitives.map((p) => p.id)).toEqual(['bg', 'icon', 'title', 'ip', 'cpu', 'alarm', 'tag']);
    expect(tpl!.lodFallback).toEqual([
      { maxScreenSize: 8, render: 'dot' },
      { maxScreenSize: 28, render: 'shape+icon' },
    ]);
  });

  it('defines physical-link and logical-link edge templates with distinct stroke and arrow styles', () => {
    const physical = itNetPack.edgeTemplates?.find((t) => t.type === 'physical-link');
    const logical = itNetPack.edgeTemplates?.find((t) => t.type === 'logical-link');
    expect(physical?.line).toMatchObject({ width: 1.25 });
    expect(physical?.line.dash).toBeUndefined();
    expect(physical?.arrow).toEqual({ target: 'triangle', size: 6 });

    expect(logical?.line).toMatchObject({ width: 1, dash: '6,4' });
    expect(logical?.arrow).toEqual({ target: 'vee', size: 5.5 });
  });

  it('defines categorical status encoding and all 3 zone dimensions with expected orders and arrangements', () => {
    const enc = itNetPack.encodings?.[0];
    expect(enc?.id).toBe('itnet-status-stroke');
    expect(enc?.appliesTo).toBe('node');
    expect(enc?.channels.stroke).toMatchObject({
      kind: 'categorical',
      path: 'attrs.status',
      mapping: {
        up: { token: 'color.level.normal' },
        degraded: { token: 'color.level.warning' },
        down: { token: 'color.level.critical' },
      },
      fallback: { token: 'color.level.unknown' },
    });

    const dims = itNetPack.zoneDimensions ?? [];
    expect(dims.map((d) => d.id)).toEqual(['subnet', 'deviceType', 'securityDomain']);
    const devDim = dims.find((d) => d.id === 'deviceType')!;
    expect(devDim.zoneOrder).toEqual(['router', 'firewall', 'switch', 'server']);
    expect(devDim.arrangement).toEqual({ kind: 'row' });

    const secDim = dims.find((d) => d.id === 'securityDomain')!;
    expect(secDim.zoneOrder).toEqual(['border', 'dmz', 'core', 'app']);
    expect(secDim.arrangement).toEqual({ kind: 'grid', columns: 2 });
    expect(secDim.innerLayout).toEqual({ algorithm: 'dagre' });
  });

  it('produces a semantically valid demo document compatible with both dark and light themes', () => {
    const doc = createItNetDemoDocument();
    const validation = validateDocumentSemantic(doc);
    expect(validation.ok).toBe(true);
    expect(validation.errors).toEqual([]);

    expect(doc.graph.nodes).toHaveLength(8);
    expect(doc.graph.edges).toHaveLength(11);
    expect(doc.groups).toHaveLength(3);
    expect(doc.views.__none__?.edgeRoutes?.['e-srv1-db']?.mode).toBe('manual-bends');

    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    engine.load(doc);

    for (const themeId of ['dark', 'light'] as const) {
      engine.theme.apply(themeId);
      const current = engine.theme.getCurrent();
      expect(current.id).toBe(themeId);
      expect(current.colorScheme).toBe(themeId);
      // Key color tokens referenced by ITNet templates & encodings must resolve to 4-channel RGBA tuples
      for (const token of [
        'color.node.surface',
        'color.node.border',
        'color.level.normal',
        'color.level.warning',
        'color.level.critical',
        'color.edge.default',
      ]) {
        const rgba = current.colors.get(token);
        expect(rgba).toBeDefined();
        expect(rgba).toHaveLength(4);
      }
    }

    engine.dispose();
  });

  it('maintains zh-CN / en-US dictionary parity and normalizes regional locale codes with fallback', () => {
    expect(Object.keys(ITNET_I18N_MESSAGES['zh-CN']).sort()).toEqual(Object.keys(ITNET_I18N_MESSAGES['en-US']).sort());
    expect(getItNetLegendLabels('en-GB')['edge:type:logical-link']).toBe('Logical Link');
    expect(getItNetLegendLabels('zh-TW')['edge:type:physical-link']).toBe('物理链路');
    expect(getItNetStatusLabel('degraded', 'zh-CN')).toBe('降级');
    expect(getItNetStatusLabel('custom-state', 'en-US')).toBe('custom-state');
    expect(getItNetEdgeTypeLabel('custom-edge', 'zh-CN')).toBe('custom-edge');
    expect(getItNetDeviceTypeLabel('firewall', 'en-US')).toBe('Firewall');
    expect(getItNetDeviceTypeLabel('quantum-hub', 'en-US')).toBe('quantum-hub');
  });
});
