import { describe, expect, it } from 'vitest';
import { DEFAULT_CI_GATE_BUDGETS, evaluateCiGateReport, type HeadlessE2EReport } from '../ci-gate';

const budgets = DEFAULT_CI_GATE_BUDGETS;

function makePassingReport(): HeadlessE2EReport {
  return {
    timestamp: '2026-12-12T00:00:00Z',
    softwareGl: true,
    functionalChecks: [
      { name: 'mount-initial-topology', pass: true, detail: '10n/14e' },
      { name: 'a11y-keyboard-undo-esc', pass: true, detail: 'ok' },
    ],
    stress: {
      nodeCount: 2000,
      edgeCount: 4000,
      loadMs: 240,
      samples: [
        { backend: 'webgl2', frames: 30, p50Ms: 14.2, p95Ms: 22.8, p99Ms: 26.5, avgFps: 60 },
        { backend: 'canvas2d', frames: 30, p50Ms: 16.5, p95Ms: 38.4, p99Ms: 44.1, avgFps: 52 },
      ],
    },
    tiledPng: {
      durationMs: 185,
      byteLength: 48200,
      dpi: 144,
      hasPngSignature: true,
    },
    bundleGzipBytes: 102400,
  };
}

describe('P0/P4 CI Gate SLA 预算与门禁断言校验', () => {
  it('正常报告通过全部 P0/P4 CI 门禁断言', () => {
    const res = evaluateCiGateReport(makePassingReport(), budgets);
    expect(res.passed).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it('拦截功能回归失败、压测帧耗超标、PNG 签名损坏与产物体积超限', () => {
    const bad = makePassingReport();
    bad.softwareGl = false;
    bad.functionalChecks.push({ name: 'theme-hot-switch', pass: false, detail: 'mismatch' });
    bad.stress.loadMs = budgets.headlessBrowser.maxLoadMs + 500;
    bad.stress.samples[0]!.p95Ms = budgets.headlessBrowser.maxFrameP95MsHardwareGl + 10;
    bad.tiledPng.hasPngSignature = false;
    bad.tiledPng.dpi = 72;
    bad.bundleGzipBytes = budgets.bundle.maxPlaygroundGzipBytes + 1024;

    const res = evaluateCiGateReport(bad, budgets);
    expect(res.passed).toBe(false);
    expect(res.violations.length).toBeGreaterThanOrEqual(6);
    expect(res.violations.some((v) => v.includes('theme-hot-switch'))).toBe(true);
    expect(res.violations.some((v) => v.includes('loadMs'))).toBe(true);
    expect(res.violations.some((v) => v.includes('hardware-GL'))).toBe(true);
    expect(res.violations.some((v) => v.includes('PNG signature'))).toBe(true);
    expect(res.violations.some((v) => v.includes('bundle gzip'))).toBe(true);
  });
});
