import { describe, expect, it } from 'vitest';
import { createTopoEngine } from '@nova-cbb/topo-core';
import {
  DEFAULT_LOD_THRESHOLDS,
  extractNodeSizeOverride,
  normalizeLodThresholds,
  parseCssColorToRgbaFloat,
  resolveBindingValue,
  resolveMetricSize,
  resolveNodeTemplateSize,
  resolveSemanticLodLevel,
  rgbaTupleToCss,
} from '../template-runtime';

describe('template-runtime helpers', () => {
  it('normalizeLodThresholds clamps and orders thresholds monotonically', () => {
    expect(normalizeLodThresholds()).toEqual(DEFAULT_LOD_THRESHOLDS);
    const cfg = normalizeLodThresholds({ l0MaxZoom: 0.01, l1MaxZoom: 0.02, l2MaxZoom: 0.03, detailMinZoom: 10 });
    expect(cfg.l0MaxZoom).toBe(0.08);
    expect(cfg.l1MaxZoom).toBeGreaterThan(cfg.l0MaxZoom);
    expect(cfg.l2MaxZoom).toBeGreaterThan(cfg.l1MaxZoom);
    expect(cfg.detailMinZoom).toBe(3.5);
  });

  it('resolveSemanticLodLevel maps zoom levels to LOD 0..3', () => {
    expect(resolveSemanticLodLevel(0.1)).toBe(0);
    expect(resolveSemanticLodLevel(0.35)).toBe(1);
    expect(resolveSemanticLodLevel(0.65)).toBe(2);
    expect(resolveSemanticLodLevel(1.2)).toBe(3);
  });

  it('rgbaTupleToCss and parseCssColorToRgbaFloat convert between tuples and CSS colors', () => {
    expect(rgbaTupleToCss(undefined, '#123456')).toBe('#123456');
    expect(rgbaTupleToCss([255, 128, 0, 255])).toBe('rgba(255,128,0,1.000)');

    expect(parseCssColorToRgbaFloat('#0f0')).toEqual([0, 1, 0, 1]);
    expect(parseCssColorToRgbaFloat('#336699')).toEqual([0x33 / 255, 0x66 / 255, 0x99 / 255, 1]);
    expect(parseCssColorToRgbaFloat('rgba(255, 0, 128, 0.5)')).toEqual([1, 0, 128 / 255, 0.5]);
    expect(parseCssColorToRgbaFloat('not-a-color', [0.1, 0.2, 0.3, 1])).toEqual([0.1, 0.2, 0.3, 1]);
  });

  it('resolveMetricSize, extractNodeSizeOverride, and resolveNodeTemplateSize resolve dimensions', () => {
    expect(resolveMetricSize(180, 100)).toBe(180);
    expect(resolveMetricSize({ metric: 'node.card.width' }, 100)).toBeGreaterThan(100);
    expect(resolveMetricSize(undefined, 99)).toBe(99);

    expect(extractNodeSizeOverride(null)).toBeNull();
    expect(extractNodeSizeOverride({ size: { width: 40, height: 20 } })).toEqual({ width: 96, height: 44 });

    const sz = resolveNodeTemplateSize(undefined, undefined, { size: { width: 220, height: 80 } });
    expect(sz).toEqual({ width: 220, height: 80 });
  });

  it('resolveBindingValue resolves literals, theme tokens, and record paths with fallbacks', () => {
    const engine = createTopoEngine();
    const theme = engine.theme.getCurrent();
    const record = { id: 'n1', type: 'router', label: 'R1', attrs: { status: 'up', empty: '' } };

    expect(resolveBindingValue('fixed', record, theme, 'fb')).toBe('fixed');
    expect(resolveBindingValue({ token: 'color.node.surface' }, record, theme, '#000')).toMatch(/^(#|rgba?\()/);
    expect(resolveBindingValue({ bind: 'attrs.status', fallback: 'down' }, record, theme, 'unknown')).toBe('up');
    expect(resolveBindingValue({ bind: 'attrs.empty', fallback: 'down' }, record, theme, 'unknown')).toBe('down');
    expect(resolveBindingValue({ bind: 'attrs.missing' }, record, theme, 'fb')).toBe('fb');
  });
});
