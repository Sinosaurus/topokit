import { describe, expect, it } from 'vitest';
import { createTopoEngine, type NodeTemplateDefinition, type EdgeTemplateDefinition } from '@nova-cbb/topo-core';
import {
  evaluateEdgeTemplate,
  evaluateNodeTemplate,
  resolveTemplateBox,
} from '@nova-cbb/topo-scene';

const SAMPLE_NODE_TEMPLATE: NodeTemplateDefinition = {
  type: 'metric-card',
  size: { width: { metric: 'node.card.width' }, height: { metric: 'node.card.height' } },
  shape: 'round-rect',
  primitives: [
    {
      kind: 'rect',
      id: 'bg',
      box: { x: 0, y: 0, w: '100%', h: '100%' },
      radius: 8,
      fill: { token: 'color.node.surface' },
      stroke: { token: 'color.node.border' },
      strokeWidth: 1.5,
    },
    {
      kind: 'icon',
      id: 'icon',
      box: { x: 10, y: 12, w: 24, h: 24 },
      icon: { bind: 'attrs.category', fallback: 'generic-box' },
      tint: { token: 'color.node.icon' },
      lod: { minScreenPx: 10 },
    },
    {
      kind: 'text',
      id: 'title',
      box: { x: 42, y: 8, w: -10, h: 16 },
      text: { bind: 'label', fallback: 'Unnamed' },
      font: { token: 'font.node.title' },
      color: { token: 'color.text.primary' },
      maxLines: 1,
      overflow: 'ellipsis',
      lod: { minScreenPx: 9 },
    },
    {
      kind: 'bar',
      id: 'load',
      box: { x: 10, y: 50, w: -10, h: 5 },
      value: { bind: 'attrs.metrics.load', fallback: 0 },
      max: 100,
      fill: { token: 'color.level.normal' },
      track: { token: 'color.node.track' },
      lod: { minScreenPx: 4 },
    },
    {
      kind: 'badge',
      id: 'alert',
      anchor: 'top-right',
      text: { bind: 'attrs.alertCount', fallback: '' },
      fill: { token: 'color.level.critical' },
      lod: { minScreenPx: 6, essential: true },
    },
  ],
  lodFallback: [
    { maxScreenSize: 8, render: 'dot' },
    { maxScreenSize: 28, render: 'shape+icon' },
  ],
};

const SAMPLE_EDGE_TEMPLATE: EdgeTemplateDefinition = {
  type: 'dashed-link',
  line: { width: 2.2, color: { token: 'color.edge.default' }, dash: '6,4' },
  arrow: { target: 'vee', size: 8 },
};

describe('Declarative Node & Edge Template Runtime (@nova-cbb/topo-scene)', () => {
  it('resolves percentage and negative inset BoxSpec coordinates accurately', () => {
    const full = resolveTemplateBox({ x: 0, y: 0, w: '100%', h: '100%' }, 100, 200, 164, 64);
    expect(full).toEqual({ x: 100, y: 200, width: 164, height: 64 });

    const inset = resolveTemplateBox({ x: 42, y: 8, w: -10, h: 16 }, 100, 200, 164, 64);
    expect(inset).toEqual({ x: 142, y: 208, width: 112, height: 16 });
  });

  it('evaluates full declarative node template with bindings, style overrides, and LOD degradation', () => {
    const engine = createTopoEngine({ theme: 'ops-dark' });
    const theme = engine.theme.getCurrent();
    const node = {
      id: 'n-1',
      type: 'metric-card',
      label: 'Primary Node',
      attrs: { category: 'core', alertCount: 3, metrics: { load: 88 } },
    };

    const full = evaluateNodeTemplate({
      node,
      center: [200, 100],
      template: SAMPLE_NODE_TEMPLATE,
      style: { props: { stroke: '#F59E0B' }, modifiers: [] },
      theme,
      zoom: 1.0,
    });

    expect(full.lodMode).toBe('full');
    expect(full.width).toBe(164);
    expect(full.height).toBe(64);
    expect(full.primitives.map(p => p.kind)).toEqual(['rect', 'icon', 'text', 'bar', 'badge']);

    const bg = full.primitives[0]!;
    expect(bg.kind === 'rect' && bg.stroke).toBe('#F59E0B');

    const bar = full.primitives.find(p => p.kind === 'bar');
    expect(bar && bar.kind === 'bar' ? bar.ratio : 0).toBeCloseTo(0.88, 3);

    // zoom=0.15 => screenSize = 164 * 0.15 = 24.6 <= 28 => shape+icon (keeps essential badge)
    const midLod = evaluateNodeTemplate({
      node,
      center: [200, 100],
      template: SAMPLE_NODE_TEMPLATE,
      theme,
      zoom: 0.15,
    });
    expect(midLod.lodMode).toBe('shape+icon');
    expect(midLod.primitives.some(p => p.kind === 'text')).toBe(false);
    expect(midLod.primitives.some(p => p.kind === 'rect')).toBe(true);

    // zoom=0.04 => screenSize = 6.56 <= 8 => dot mode with essential critical badge color
    const dotLod = evaluateNodeTemplate({
      node,
      center: [200, 100],
      template: SAMPLE_NODE_TEMPLATE,
      theme,
      zoom: 0.04,
    });
    expect(dotLod.lodMode).toBe('dot');
    expect(dotLod.primitives.length).toBe(1);
    expect(dotLod.primitives[0]!.kind).toBe('dot');
  });

  it('evaluates edge template width, dash pattern, and arrow metadata', () => {
    const engine = createTopoEngine({ theme: 'light' });
    const ev = evaluateEdgeTemplate({
      edge: { id: 'e-1', type: 'dashed-link', label: 'Link-A', directed: true, attrs: {} },
      template: SAMPLE_EDGE_TEMPLATE,
      theme: engine.theme.getCurrent(),
    });
    expect(ev.width).toBeCloseTo(2.2, 2);
    expect(ev.dash).toEqual([6, 4]);
    expect(ev.arrowTarget).toBe('vee');
    expect(ev.arrowSize).toBe(8);
    expect(ev.labelText).toBe('Link-A');
  });

  it('supports configurable 4-level semantic LOD thresholds (L0/L1/L2/L3)', () => {
    const engine = createTopoEngine({ theme: 'ops-dark' });
    const theme = engine.theme.getCurrent();
    const node = {
      id: 'n-lod',
      type: 'metric-card',
      label: 'Semantic Node',
      attrs: { category: 'core', alertCount: 2, metrics: { load: 72 } },
    };
    const customThresholds = { l0MaxZoom: 0.3, l1MaxZoom: 0.6, l2MaxZoom: 1.0, detailMinZoom: 1.5 };

    const l0 = evaluateNodeTemplate({ node, center: [0, 0], template: SAMPLE_NODE_TEMPLATE, theme, zoom: 0.25, lodThresholds: customThresholds });
    expect(l0.lodMode).toBe('dot');

    const l1 = evaluateNodeTemplate({ node, center: [0, 0], template: SAMPLE_NODE_TEMPLATE, theme, zoom: 0.45, lodThresholds: customThresholds });
    expect(l1.lodMode).toBe('shape+icon');
    expect(l1.primitives.some(p => p.kind === 'icon')).toBe(true);
    expect(l1.primitives.some(p => p.kind === 'text')).toBe(false);
    expect(l1.primitives.some(p => p.kind === 'bar')).toBe(false);

    const l2 = evaluateNodeTemplate({ node, center: [0, 0], template: SAMPLE_NODE_TEMPLATE, theme, zoom: 0.8, lodThresholds: customThresholds });
    expect(l2.lodMode).toBe('compact');
    expect(l2.primitives.some(p => p.kind === 'text')).toBe(true);
    expect(l2.primitives.some(p => p.kind === 'bar')).toBe(false);
    expect(l2.primitives.some(p => p.kind === 'badge')).toBe(true);

    const l3 = evaluateNodeTemplate({ node, center: [0, 0], template: SAMPLE_NODE_TEMPLATE, theme, zoom: 1.1, lodThresholds: customThresholds });
    expect(l3.lodMode).toBe('full');
    expect(l3.primitives.some(p => p.kind === 'bar')).toBe(true);
  });

  it('keeps special nodes in full LOD detail when attrs.fixedLod or ignoreLod is enabled', () => {
    const engine = createTopoEngine({ theme: 'ops-dark' });
    const theme = engine.theme.getCurrent();
    const fixedNode = {
      id: 'special-1',
      type: 'metric-card',
      label: 'Pinned Hero Node',
      attrs: { category: 'core', alertCount: 3, metrics: { load: 80 }, fixedLod: true },
    };

    const byAttr = evaluateNodeTemplate({
      node: fixedNode,
      center: [0, 0],
      template: SAMPLE_NODE_TEMPLATE,
      theme,
      zoom: 0.15,
      lodThresholds: { l0MaxZoom: 0.3, l1MaxZoom: 0.6, l2MaxZoom: 0.95, detailMinZoom: 1.5 },
    });
    expect(byAttr.lodMode).toBe('full');
    expect(byAttr.primitives.some(p => p.kind === 'text')).toBe(true);
    expect(byAttr.primitives.some(p => p.kind === 'bar')).toBe(true);
    expect(byAttr.primitives.some(p => p.kind === 'icon')).toBe(true);

    const byParam = evaluateNodeTemplate({
      node: { ...fixedNode, attrs: { category: 'core', alertCount: 3, metrics: { load: 80 } } },
      center: [0, 0],
      template: SAMPLE_NODE_TEMPLATE,
      theme,
      zoom: 0.12,
      lodThresholds: { l0MaxZoom: 0.3, l1MaxZoom: 0.6, l2MaxZoom: 0.95, detailMinZoom: 1.5 },
      ignoreLod: true,
    });
    expect(byParam.lodMode).toBe('full');
    expect(byParam.primitives.some(p => p.kind === 'text')).toBe(true);
    expect(byParam.primitives.some(p => p.kind === 'bar')).toBe(true);
  });
});
