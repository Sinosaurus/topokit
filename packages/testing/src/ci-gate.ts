export interface HeadlessBrowserSlaBudget {
  stressNodeCount: number;
  stressEdgeCount: number;
  panZoomFrames: number;
  maxLoadMs: number;
  maxFrameP95MsSoftwareGl: number;
  maxFrameP95MsHardwareGl: number;
  maxTiledPngExportMs: number;
  minTiledPngBytes: number;
  expectedTiledPngDpi: number;
}

export interface CiGateBudgets {
  version: string;
  nodeSla10k: {
    maxLoadMs: number;
    maxHitTestP95Ms: number;
    maxTx100Ms: number;
    maxTiledPngMs: number;
  };
  bundle: {
    maxPlaygroundGzipBytes: number;
  };
  headlessBrowser: HeadlessBrowserSlaBudget;
}

export const DEFAULT_CI_GATE_BUDGETS: CiGateBudgets = {
  version: '1.0.0',
  nodeSla10k: {
    maxLoadMs: 1500,
    maxHitTestP95Ms: 1.0,
    maxTx100Ms: 120,
    maxTiledPngMs: 1000,
  },
  bundle: {
    maxPlaygroundGzipBytes: 153600,
  },
  headlessBrowser: {
    stressNodeCount: 2000,
    stressEdgeCount: 4000,
    panZoomFrames: 30,
    maxLoadMs: 3000,
    maxFrameP95MsSoftwareGl: 120,
    maxFrameP95MsHardwareGl: 33.4,
    maxTiledPngExportMs: 5000,
    minTiledPngBytes: 200,
    expectedTiledPngDpi: 144,
  },
};

export interface HeadlessFunctionalCheck {
  name: string;
  pass: boolean;
  detail: string;
}

export interface HeadlessStressSample {
  backend: 'webgl2' | 'canvas2d';
  frames: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  avgFps: number;
}

export interface HeadlessE2EReport {
  timestamp: string;
  softwareGl: boolean;
  functionalChecks: HeadlessFunctionalCheck[];
  stress: {
    nodeCount: number;
    edgeCount: number;
    loadMs: number;
    samples: HeadlessStressSample[];
  };
  tiledPng: {
    durationMs: number;
    byteLength: number;
    dpi: number;
    hasPngSignature: boolean;
  };
  bundleGzipBytes?: number;
}

export interface CiGateEvaluation {
  passed: boolean;
  violations: string[];
}

/**
 * P0 / P4 CI 门禁断言求值器：
 * 统一校验无头浏览器功能回归、规模压测帧耗 P95、高清 PNG 导出与产物体积预算。
 */
export function evaluateCiGateReport(
  report: HeadlessE2EReport,
  budgets: CiGateBudgets
): CiGateEvaluation {
  const violations: string[] = [];
  const hb = budgets.headlessBrowser;

  if (report.functionalChecks.length === 0) {
    violations.push('P0: functionalChecks is empty');
  }
  for (const chk of report.functionalChecks) {
    if (!chk.pass) {
      violations.push(`P0 functional check failed [${chk.name}]: ${chk.detail}`);
    }
  }

  if (report.stress.loadMs > hb.maxLoadMs) {
    violations.push(
      `P4 stress loadMs ${report.stress.loadMs}ms exceeded budget ${hb.maxLoadMs}ms (${report.stress.nodeCount} nodes)`
    );
  }

  const maxP95 = report.softwareGl ? hb.maxFrameP95MsSoftwareGl : hb.maxFrameP95MsHardwareGl;
  if (report.stress.samples.length === 0) {
    violations.push('P4: stress.samples is empty');
  }
  for (const s of report.stress.samples) {
    if (!Number.isFinite(s.p95Ms) || s.p95Ms <= 0) {
      violations.push(`P4 invalid p95Ms for backend=${s.backend}: ${s.p95Ms}`);
    } else if (s.p95Ms > maxP95) {
      violations.push(
        `P4 frame p95Ms for ${s.backend} (${s.p95Ms}ms) exceeded ${report.softwareGl ? 'software-GL' : 'hardware-GL'} budget (${maxP95}ms)`
      );
    }
  }

  if (!report.tiledPng.hasPngSignature) {
    violations.push('P4 tiled PNG missing valid 8-byte PNG signature');
  }
  if (report.tiledPng.byteLength < hb.minTiledPngBytes) {
    violations.push(
      `P4 tiled PNG byteLength ${report.tiledPng.byteLength} < min ${hb.minTiledPngBytes}`
    );
  }
  if (report.tiledPng.dpi !== hb.expectedTiledPngDpi) {
    violations.push(
      `P4 tiled PNG dpi ${report.tiledPng.dpi} !== expected ${hb.expectedTiledPngDpi}`
    );
  }
  if (report.tiledPng.durationMs > hb.maxTiledPngExportMs) {
    violations.push(
      `P4 tiled PNG export ${report.tiledPng.durationMs}ms exceeded budget ${hb.maxTiledPngExportMs}ms`
    );
  }

  if (
    report.bundleGzipBytes !== undefined &&
    report.bundleGzipBytes > budgets.bundle.maxPlaygroundGzipBytes
  ) {
    violations.push(
      `P0 playground main bundle gzip ${report.bundleGzipBytes}B exceeded budget ${budgets.bundle.maxPlaygroundGzipBytes}B`
    );
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}
