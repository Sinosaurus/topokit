import { describe, expect, it } from 'vitest';
import { createI18nProvider, TelemetryCollector, type PerfWarningPayload } from '@nova-cbb/topo-core';

describe('i18n Provider & Observability Telemetry (@nova-cbb/topo-core)', () => {
  it('switches locales, interpolates parameters, and notifies subscribers', () => {
    const i18n = createI18nProvider('zh-CN');
    const seen: string[] = [];
    const sub = i18n.onChange((loc) => seen.push(loc));

    expect(i18n.t('canvas.zoneTitle', { label: 'DMZ', count: 4 })).toBe('分区 · DMZ (4)');

    i18n.setLocale('en-US');
    expect(i18n.getLocale()).toBe('en-US');
    expect(i18n.t('canvas.zoneTitle', { label: 'DMZ', count: 4 })).toBe('Zone · DMZ (4)');
    expect(seen).toEqual(['en-US']);

    i18n.registerLocale('ja-JP', { 'canvas.aggregateEdge': '集約リンク' });
    i18n.setLocale('ja-JP');
    expect(i18n.t('canvas.aggregateEdge')).toBe('集約リンク');
    // Unoverridden key falls back cleanly to en-US
    expect(i18n.t('a11y.selectionEmpty')).toBe('Selection cleared');

    sub.dispose();
  });

  it('computes p50/p95/p99 quantiles and emits budget, context-lost, and memory warnings', () => {
    const warnings: PerfWarningPayload[] = [];
    const tel = new TelemetryCollector({
      windowSize: 64,
      frameWarnMs: 30,
      hitTestWarnMs: 2.0,
      memoryWarnBytes: 100 * 1024 * 1024,
      onWarning: (w) => warnings.push(w),
    });

    for (let i = 1; i <= 20; i++) {
      tel.record('frameMs', i); // 1..20 ms
    }
    tel.record('frameMs', 45); // triggers frame-budget warning
    tel.record('hitTestMs', 0.4);
    tel.record('hitTestMs', 3.5); // triggers hit-test-budget warning
    tel.record('exportMs', 120);
    tel.recordContextLost();
    tel.recordBackendFallback();
    const over = tel.checkMemoryWatermark(150 * 1024 * 1024);

    expect(over).toBe(true);
    const snap = tel.snapshot();
    expect(snap.metrics.frameMs.count).toBe(21);
    expect(snap.metrics.frameMs.p50).toBe(11);
    expect(snap.metrics.frameMs.max).toBe(45);
    expect(snap.metrics.exportMs.p50).toBe(120);
    expect(snap.counters.contextLostCount).toBe(1);
    expect(snap.counters.backendFallbackCount).toBe(1);
    expect(snap.counters.warningCount).toBe(4);
    expect(warnings.map((w) => w.kind)).toEqual([
      'frame-budget',
      'hit-test-budget',
      'context-lost',
      'memory-watermark',
    ]);

    tel.reset();
    expect(tel.snapshot().metrics.frameMs.count).toBe(0);
    expect(tel.snapshot().counters.warningCount).toBe(0);
  });
});
