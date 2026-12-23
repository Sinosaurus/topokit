import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer as createViteServer } from 'vite';
import { ROOT_DIR } from './workspace-packages.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
};

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

function parseArgs(argv) {
  const opts = {
    distDir: resolve(ROOT_DIR, 'apps/playground/dist'),
    targetUrl: '',
    screenshotDir: '',
    reportPath: '',
    softwareGl: true,
    skipStress: false,
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || process.env.CHROME_PATH || '',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dist') opts.distDir = resolve(ROOT_DIR, argv[++i] ?? 'apps/playground/dist');
    else if (arg.startsWith('--dist=')) opts.distDir = resolve(ROOT_DIR, arg.slice('--dist='.length));
    else if (arg === '--url') opts.targetUrl = argv[++i] ?? '';
    else if (arg.startsWith('--url=')) opts.targetUrl = arg.slice('--url='.length);
    else if (arg === '--screenshots') opts.screenshotDir = resolve(ROOT_DIR, argv[++i] ?? '');
    else if (arg.startsWith('--screenshots='))
      opts.screenshotDir = resolve(ROOT_DIR, arg.slice('--screenshots='.length));
    else if (arg === '--report') opts.reportPath = resolve(ROOT_DIR, argv[++i] ?? '');
    else if (arg.startsWith('--report=')) opts.reportPath = resolve(ROOT_DIR, arg.slice('--report='.length));
    else if (arg === '--executable-path') opts.executablePath = argv[++i] ?? '';
    else if (arg.startsWith('--executable-path=')) opts.executablePath = arg.slice('--executable-path='.length);
    else if (arg === '--hardware-gl') opts.softwareGl = false;
    else if (arg === '--skip-stress') opts.skipStress = true;
  }
  return opts;
}

function detectChromeExecutable(explicitPath) {
  if (explicitPath) {
    if (!existsSync(explicitPath)) {
      throw new Error(`[e2e:browser] Specified browser executable not found: ${explicitPath}`);
    }
    return explicitPath;
  }
  for (const candidate of CHROME_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  // Fall back to playwright-core's downloaded Chromium (CI: pnpm exec playwright-core install chromium)
  return undefined;
}

function startStaticServer(distDir) {
  if (!existsSync(join(distDir, 'index.html'))) {
    throw new Error(`[e2e:browser] Built Playground not found at ${distDir}. Run "pnpm run playground:build" first.`);
  }
  return new Promise((resolvePromise, rejectPromise) => {
    const server = createHttpServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0] || '/';
      const decoded = decodeURIComponent(rawUrl);
      const safeRel = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = join(distDir, safeRel === '/' ? 'index.html' : safeRel);
      if (!filePath.startsWith(distDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = join(distDir, 'index.html');
      }
      const ext = extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(readFileSync(filePath));
    });
    server.on('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        rejectPromise(new Error('Failed to bind ephemeral port'));
        return;
      }
      resolvePromise({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const executablePath = detectChromeExecutable(opts.executablePath);
  const budgetsPath = resolve(ROOT_DIR, 'packages/testing/e2e/sla-budgets.json');
  const budgets = JSON.parse(readFileSync(budgetsPath, 'utf8'));

  if (opts.screenshotDir) {
    mkdirSync(opts.screenshotDir, { recursive: true });
  }

  let httpServer = null;
  let targetUrl = opts.targetUrl;
  if (!targetUrl) {
    const started = await startStaticServer(opts.distDir);
    httpServer = started.server;
    targetUrl = started.url;
  }

  const vite = await createViteServer({
    root: ROOT_DIR,
    logLevel: 'error',
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const testingMod = await vite.ssrLoadModule('/packages/testing/src/headless-e2e-driver.ts');
    const runHeadlessBrowserGate = testingMod.runHeadlessBrowserGate;

    console.log(
      `[e2e:browser] Running against ${targetUrl} (${opts.softwareGl ? 'software-GL' : 'hardware-GL'}, ${opts.skipStress ? 'functional+png' : 'full-with-stress'}, browser=${executablePath ?? 'playwright-chromium'})`
    );

    const runResult = await runHeadlessBrowserGate(chromium, {
      targetUrl,
      budgets,
      softwareGl: opts.softwareGl,
      executablePath,
      screenshotDir: opts.screenshotDir || undefined,
      ...(opts.skipStress ? { skipStress: true } : {}),
    });
    const { report, screenshots } = runResult;
    let evaluation = runResult.evaluation;
    if (opts.skipStress) {
      const violations = evaluation.violations.filter(
        (v) => !v.startsWith('P4 stress ') && !v.startsWith('P4: stress.') && !v.startsWith('P4 frame p95Ms')
      );
      evaluation = { passed: violations.length === 0, violations };
    }

    console.log('\nFunctional Checks:');
    for (const chk of report.functionalChecks) {
      const badge = chk.pass ? 'PASS' : 'FAIL';
      console.log(`  [${badge}] ${chk.name} — ${chk.detail}`);
    }

    if (!opts.skipStress) {
      console.log(
        `\nStress (${report.stress.nodeCount}n / ${report.stress.edgeCount}e, load=${report.stress.loadMs}ms):`
      );
      for (const s of report.stress.samples) {
        console.log(`  - ${s.backend}: p50=${s.p50Ms}ms, p95=${s.p95Ms}ms, fps=${s.avgFps}`);
      }
    }

    console.log(
      `\nTiled PNG: ${report.tiledPng.byteLength}B, dpi=${report.tiledPng.dpi}, sig=${report.tiledPng.hasPngSignature}, ${report.tiledPng.durationMs}ms`
    );

    if (screenshots.length > 0) {
      console.log(`\nScreenshots saved: ${screenshots.join(', ')}`);
    }

    if (opts.reportPath) {
      mkdirSync(resolve(opts.reportPath, '..'), { recursive: true });
      writeFileSync(opts.reportPath, JSON.stringify({ report, evaluation, screenshots }, null, 2));
      console.log(`Report saved: ${opts.reportPath}`);
    }

    if (!evaluation.passed) {
      console.error('\n[FAIL] Browser E2E CI Gate violations:');
      for (const v of evaluation.violations) {
        console.error(`  - ${v}`);
      }
      process.exitCode = 1;
      return;
    }

    console.log('\n[PASS] Browser E2E CI Gate passed.');
  } finally {
    await vite.close();
    if (httpServer) {
      await new Promise((resolveClose) => httpServer.close(resolveClose));
    }
  }
}

main().catch((err) => {
  console.error('[e2e:browser] Fatal error:', err);
  process.exit(1);
});
