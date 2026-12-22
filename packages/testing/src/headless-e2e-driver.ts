import {
  evaluateCiGateReport,
  type CiGateBudgets,
  type CiGateEvaluation,
  type HeadlessE2EReport,
  type HeadlessFunctionalCheck,
  type HeadlessStressSample,
} from './ci-gate';

export interface HeadlessPageHandle {
  on(event: string, listener: (arg: unknown) => void): void;
  goto(url: string, options?: { waitUntil?: string }): Promise<void>;
  waitForFunction(fn: () => boolean, arg?: unknown, options?: { timeout?: number }): Promise<void>;
  evaluate<R, A = undefined>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  screenshot(options: { path: string }): Promise<void>;
}

export interface HeadlessBrowserHandle {
  newPage(options?: { viewport?: { width: number; height: number } }): Promise<HeadlessPageHandle>;
  close(): Promise<void>;
}

export interface HeadlessChromiumLauncher {
  launch(options: {
    headless: boolean;
    args: string[];
    executablePath?: string;
  }): Promise<HeadlessBrowserHandle>;
}

export interface RunHeadlessGateOptions {
  targetUrl: string;
  budgets: CiGateBudgets;
  softwareGl?: boolean;
  screenshotDir?: string;
  executablePath?: string;
  bundleGzipBytes?: number;
  skipStress?: boolean;
}

export interface RunHeadlessGateResult {
  report: HeadlessE2EReport;
  evaluation: CiGateEvaluation;
  screenshots: string[];
}

/**
 * P0 / P4 无头浏览器自动化 E2E、双主题视觉截图与大规模交互压测驱动器
 * （接受任意 Playwright-compatible Chromium Launcher，既可在 CI 中驱动真实 Chromium，也可在单测中注入替身验证）
 */
export async function runHeadlessBrowserGate(
  launcher: HeadlessChromiumLauncher,
  options: RunHeadlessGateOptions
): Promise<RunHeadlessGateResult> {
  const softwareGl = options.softwareGl ?? true;
  const launchArgs = ['--enable-webgl', '--ignore-gpu-blocklist'];
  if (softwareGl) {
    launchArgs.push('--use-gl=angle', '--use-angle=swiftshader');
  }

  const browser = await launcher.launch({
    headless: true,
    executablePath: options.executablePath,
    args: launchArgs,
  });

  const screenshots: string[] = [];

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const pageErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(String(err)));

    await page.goto(options.targetUrl, { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean((globalThis as unknown as { __TOPOKIT_E2E__?: unknown }).__TOPOKIT_E2E__),
      null,
      { timeout: 15000 }
    );

    // 1. P0 功能回归门禁（初始挂载、后端切换、换肤、i18n、a11y 键盘导航 + Undo + Esc）
    const functionalChecks = await page.evaluate<HeadlessFunctionalCheck[]>(async () => {
      const api = (globalThis as unknown as { __TOPOKIT_E2E__: any }).__TOPOKIT_E2E__;
      const rows: HeadlessFunctionalCheck[] = [];

      const st = api.getState();
      rows.push({
        name: 'mount-initial-topology',
        pass: st.nodeCount >= 8 && st.edgeCount >= 11,
        detail: `${st.nodeCount}n/${st.edgeCount}e backend=${st.activeBackend}`,
      });

      const c2d = await api.setRenderer('canvas2d');
      const gl = await api.setRenderer('webgl2');
      rows.push({
        name: 'backend-switch',
        pass: c2d === 'canvas2d' && (gl === 'webgl2' || gl === 'canvas2d'),
        detail: `c2d=${c2d}, gl=${gl}`,
      });

      const lightRes = await api.setTheme('light');
      const darkRes = await api.setTheme('dark');
      rows.push({
        name: 'theme-hot-switch',
        pass: lightRes === 'light' && darkRes === 'dark',
        detail: `light=${lightRes}, dark=${darkRes}`,
      });

      const enLabel = await api.setLocale('en-US');
      const zhLabel = await api.setLocale('zh-CN');
      rows.push({
        name: 'i18n-aria-switch',
        pass: enLabel.length > 0 && zhLabel.length > 0 && enLabel !== zhLabel,
        detail: `en=${enLabel} | zh=${zhLabel}`,
      });

      const a11y = await api.runA11yKeyboardCheck();
      rows.push({
        name: 'a11y-keyboard-undo-esc',
        pass:
          a11y.hasRegionRole &&
          a11y.hasLiveRegion &&
          Boolean(a11y.tabSelectedId) &&
          Math.abs(a11y.movedDeltaX) > 0 &&
          a11y.undoRestored &&
          a11y.escapeCleared,
        detail: JSON.stringify(a11y),
      });

      if (typeof api.runEdgeConnectCheck === 'function') {
        const conn = await api.runEdgeConnectCheck();
        rows.push({
          name: 'edge-connect-and-undo',
          pass:
            conn.portDragCreated &&
            conn.portDragUndone &&
            conn.connectModeCreated &&
            conn.connectModeUndone,
          detail: conn.detail,
        });
      }

      return rows;
    });

    // 2. 双主题视觉回归截图
    if (options.screenshotDir) {
      const darkShot = `${options.screenshotDir}/topo-dark.png`;
      const lightShot = `${options.screenshotDir}/topo-light.png`;
      await page.evaluate(() => (globalThis as unknown as { __TOPOKIT_E2E__: any }).__TOPOKIT_E2E__.setTheme('dark'));
      await page.screenshot({ path: darkShot });
      screenshots.push(darkShot);

      await page.evaluate(() => (globalThis as unknown as { __TOPOKIT_E2E__: any }).__TOPOKIT_E2E__.setTheme('light'));
      await page.screenshot({ path: lightShot });
      screenshots.push(lightShot);

      await page.evaluate(() => (globalThis as unknown as { __TOPOKIT_E2E__: any }).__TOPOKIT_E2E__.setTheme('dark'));
    }

    // 3. 2x 全图分块高清 PNG 导出检查
    const tiledPng = await page.evaluate<HeadlessE2EReport['tiledPng']>(() =>
      (globalThis as unknown as { __TOPOKIT_E2E__: any }).__TOPOKIT_E2E__.runTiledPngBenchmark({ scale: 2 })
    );

    // 4. 规模压测（默认 2,000 节点 / 4,000 边，WebGL2 与 Canvas2D 双后端平移缩放；skipStress 时跳过以加速功能门禁）
    const hb = options.budgets.headlessBrowser;
    const stress: HeadlessE2EReport['stress'] = options.skipStress
      ? { nodeCount: 0, edgeCount: 0, loadMs: 0, samples: [] }
      : await page.evaluate<
          HeadlessE2EReport['stress'],
          { nodeCount: number; edgeCount: number; frames: number }
        >(
          async cfg => {
            const api = (globalThis as unknown as { __TOPOKIT_E2E__: any }).__TOPOKIT_E2E__;
            const loaded = await api.loadSyntheticScale({
              nodeCount: cfg.nodeCount,
              edgeCount: cfg.edgeCount,
              seed: 42,
            });
            const webgl = await api.runPanZoomBenchmark({ frames: cfg.frames, backend: 'webgl2' });
            const c2d = await api.runPanZoomBenchmark({ frames: cfg.frames, backend: 'canvas2d' });
            return {
              nodeCount: loaded.nodeCount as number,
              edgeCount: loaded.edgeCount as number,
              loadMs: loaded.loadMs as number,
              samples: [webgl, c2d] as HeadlessStressSample[],
            };
          },
          {
            nodeCount: hb.stressNodeCount,
            edgeCount: hb.stressEdgeCount,
            frames: hb.panZoomFrames,
          }
        );

    if (pageErrors.length > 0) {
      functionalChecks.push({
        name: 'zero-pageerror',
        pass: false,
        detail: pageErrors.join('; '),
      });
    }

    const report: HeadlessE2EReport = {
      timestamp: new Date().toISOString(),
      softwareGl,
      functionalChecks,
      stress,
      tiledPng,
      bundleGzipBytes: options.bundleGzipBytes,
    };

    const evaluation = evaluateCiGateReport(report, options.budgets);
    return { report, evaluation, screenshots };
  } finally {
    await browser.close();
  }
}
