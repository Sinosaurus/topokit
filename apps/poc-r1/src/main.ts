import { generateBenchDataset, hitTestDataset, NODE_W, type BenchDataset } from './dataset';
import { Canvas2DFallbackRenderer } from './renderer-canvas2d';
import { WebGL2InstancedRenderer, type CameraState } from './renderer-webgl2';
import type { ThemeName } from './themes';

type BackendKind = 'webgl2' | 'canvas2d';

interface RendererLike {
  uploadDataset(ds: BenchDataset): void;
  applyTheme(theme: ThemeName): void;
  notifyInteraction(): void;
  render(cssW: number, cssH: number, dpr: number, cam: CameraState, lodLevel: number): void;
  dispose(): void;
}

const elBackendBadge = document.getElementById('backend-badge')!;
const elSelBackend = document.getElementById('sel-backend') as HTMLSelectElement;
const elSelNodes = document.getElementById('sel-nodes') as HTMLSelectElement;
const elBtnLod = document.getElementById('btn-lod') as HTMLButtonElement;
const elBtnTheme = document.getElementById('btn-theme') as HTMLButtonElement;
const elBtnFit = document.getElementById('btn-fit') as HTMLButtonElement;
const elBtnR1 = document.getElementById('btn-poc-r1') as HTMLButtonElement;
const elBtnR3 = document.getElementById('btn-poc-r3') as HTMLButtonElement;
const elBtnR5 = document.getElementById('btn-poc-r5') as HTMLButtonElement;
const elFps = document.getElementById('m-fps')!;
const elLod = document.getElementById('m-lod')!;
const elCold = document.getElementById('m-cold')!;
const elHover = document.getElementById('m-hover')!;
const elLog = document.getElementById('log')!;

let canvas = document.getElementById('stage') as HTMLCanvasElement;
let backendKind: BackendKind = 'webgl2';
let renderer: RendererLike;
let dataset: BenchDataset;
let theme: ThemeName = 'ops-dark';
let lodEnabled = true;
let benchmarkRunning = false;

const cam: CameraState = { tx: 0, ty: 0, zoom: 0.08 };

function appendLog(msg: string, cls?: 'pass' | 'fail'): void {
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = msg;
  elLog.appendChild(line);
  elLog.scrollTop = elLog.scrollHeight;
}

function computeLodLevel(zoom: number, isSoftware: boolean): number {
  if (!lodEnabled) return 3;
  const screenW = NODE_W * zoom;
  const mult = isSoftware ? 1.5 : 1.0;
  if (screenW < 8 * mult) return 0;
  if (screenW < 28 * mult) return 1;
  if (screenW < 72 * mult) return 2;
  return 3;
}

function fitView(): void {
  const b = dataset.worldBounds;
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const scale = Math.min((window.innerWidth - 60) / w, (window.innerHeight - 60) / h);
  cam.zoom = Math.max(0.015, Math.min(2.5, scale));
  cam.tx = (window.innerWidth - w * cam.zoom) * 0.5 - b.minX * cam.zoom;
  cam.ty = (window.innerHeight - h * cam.zoom) * 0.5 - b.minY * cam.zoom;
}

function recreateCanvas(): HTMLCanvasElement {
  const fresh = document.createElement('canvas');
  fresh.id = 'stage';
  canvas.replaceWith(fresh);
  canvas = fresh;
  bindCanvasEvents(canvas);
  return fresh;
}

function initEngine(nodeCount: number, kind: BackendKind): void {
  if (renderer) renderer.dispose();
  const t0 = performance.now();

  dataset = generateBenchDataset(nodeCount, 2026);
  const c = recreateCanvas();
  backendKind = kind;
  renderer = kind === 'webgl2' ? new WebGL2InstancedRenderer(c) : new Canvas2DFallbackRenderer(c);
  renderer.uploadDataset(dataset);
  renderer.applyTheme(theme);
  fitView();

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const lod = computeLodLevel(cam.zoom, kind === 'canvas2d');
  renderer.render(window.innerWidth, window.innerHeight, dpr, cam, lod);
  const coldMs = performance.now() - t0;

  elBackendBadge.textContent = kind === 'webgl2' ? 'WebGL2 · 3 DrawCalls' : 'Canvas2D · 512瓦片';
  elCold.textContent = `${coldMs.toFixed(1)} ms`;
  elLog.textContent = '';
  appendLog(
    `[POC-R2] 载入 ${dataset.nodeCount.toLocaleString()} 节点 (${dataset.shapeCount.toLocaleString()} 形状 + ${dataset.glyphCount.toLocaleString()} SDF字形, 图集 ${dataset.glyphAtlas.buildMs.toFixed(1)}ms) + ${dataset.edgeCount.toLocaleString()} 边 → 首帧耗时 ${coldMs.toFixed(1)} ms`,
    coldMs <= (kind === 'webgl2' ? 1200 : 3000) ? 'pass' : 'fail'
  );
}

// 交互：拖拽平移 + 滚轮缩放 + 悬停拾取
let dragging = false;
let lastX = 0;
let lastY = 0;

function bindCanvasEvents(target: HTMLCanvasElement): void {
  target.addEventListener('pointerdown', e => {
    if (benchmarkRunning) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    target.setPointerCapture(e.pointerId);
  });

  target.addEventListener('pointermove', e => {
    if (dragging) {
      cam.tx += e.clientX - lastX;
      cam.ty += e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.notifyInteraction();
    } else if (!benchmarkRunning) {
      const wx = (e.clientX - cam.tx) / cam.zoom;
      const wy = (e.clientY - cam.ty) / cam.zoom;
      const t0 = performance.now();
      const hit = hitTestDataset(dataset, wx, wy, cam.zoom);
      const dt = performance.now() - t0;
      elHover.textContent =
        hit.kind === 'node'
          ? `Node #${hit.index} (${dt.toFixed(2)}ms)`
          : hit.kind === 'edge'
            ? `Edge #${hit.index} (${dt.toFixed(2)}ms)`
            : `Canvas (${dt.toFixed(2)}ms)`;
    }
  });

  target.addEventListener('pointerup', () => { dragging = false; });

  target.addEventListener(
    'wheel',
    e => {
      if (benchmarkRunning) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const nextZoom = Math.max(0.015, Math.min(4.0, cam.zoom * factor));
      const ratio = nextZoom / cam.zoom;
      cam.tx = e.clientX - (e.clientX - cam.tx) * ratio;
      cam.ty = e.clientY - (e.clientY - cam.ty) * ratio;
      cam.zoom = nextZoom;
      renderer.notifyInteraction();
    },
    { passive: false }
  );
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx]!;
}

/** POC-R1: 10 秒三档缩放 + 高速平移压测 */
async function runPocR1(): Promise<{ p50: number; p95: number; p99: number; fps: number; pass: boolean }> {
  benchmarkRunning = true;
  elBtnR1.disabled = true;
  appendLog(`[POC-R1] 开始 10s 三档缩放平移压测 (${backendKind}, LOD=${lodEnabled ? 'ON' : 'OFF'})...`);

  const frameTimes: number[] = [];
  const durationMs = 10_000;
  const start = performance.now();
  let prev = start;
  const b = dataset.worldBounds;
  const cx = (b.minX + b.maxX) * 0.5;
  const cy = (b.minY + b.maxY) * 0.5;

  return new Promise(resolve => {
    const step = (now: number) => {
      const elapsed = now - start;
      const dt = now - prev;
      prev = now;
      if (elapsed > 200) frameTimes.push(dt); // 跳过前 200ms 预热

      // 三档缩放曲线：全览 (0.06) -> 中景 (0.35) -> 局部细节 (1.2) -> 环绕平移
      const phase = (elapsed / durationMs) * Math.PI * 2;
      const targetZoom = 0.06 + Math.pow(0.5 - 0.5 * Math.cos(phase), 1.6) * 1.15;
      const panX = Math.sin(phase * 3) * 1800;
      const panY = Math.cos(phase * 2) * 1200;
      cam.zoom = targetZoom;
      cam.tx = window.innerWidth * 0.5 - (cx + panX) * cam.zoom;
      cam.ty = window.innerHeight * 0.5 - (cy + panY) * cam.zoom;
      renderer.notifyInteraction();

      if (elapsed < durationMs) {
        requestAnimationFrame(step);
      } else {
        frameTimes.sort((a, b2) => a - b2);
        const p50 = percentile(frameTimes, 0.5);
        const p95 = percentile(frameTimes, 0.95);
        const p99 = percentile(frameTimes, 0.99);
        const avg = frameTimes.reduce((s, v) => s + v, 0) / Math.max(1, frameTimes.length);
        const fps = 1000 / Math.max(avg, 0.01);
        const threshold = backendKind === 'canvas2d' ? 33.0 : lodEnabled ? 16.7 : 33.0;
        const pass = p95 <= threshold;

        appendLog(
          `[POC-R1 结果] frames=${frameTimes.length} | avgFPS=${fps.toFixed(1)} | p50=${p50.toFixed(2)}ms | p95=${p95.toFixed(2)}ms | p99=${p99.toFixed(2)}ms (门槛 <= ${threshold}ms) → ${pass ? 'PASS' : 'FAIL'}`,
          pass ? 'pass' : 'fail'
        );
        benchmarkRunning = false;
        elBtnR1.disabled = false;
        resolve({ p50, p95, p99, fps, pass });
      }
    };
    requestAnimationFrame(step);
  });
}

/** POC-R3: 10 万次随机精确拾取压测 */
function runPocR3(): { p99Ms: number; avgUs: number; hits: number; pass: boolean } {
  const N = 100_000;
  const b = dataset.worldBounds;
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const samples: number[] = new Array(2000);
  let hits = 0;

  const tStart = performance.now();
  for (let i = 0; i < N; i++) {
    const wx = b.minX + ((i * 2654435761) >>> 0) / 4294967296 * w;
    const wy = b.minY + ((i * 2246822519) >>> 0) / 4294967296 * h;
    if (i < 2000) {
      const s0 = performance.now();
      const r = hitTestDataset(dataset, wx, wy, 0.8);
      samples[i] = performance.now() - s0;
      if (r.kind !== 'canvas') hits++;
    } else {
      const r = hitTestDataset(dataset, wx, wy, 0.8);
      if (r.kind !== 'canvas') hits++;
    }
  }
  const totalMs = performance.now() - tStart;
  samples.sort((a, b2) => a - b2);
  const p99Ms = percentile(samples, 0.99);
  const avgUs = (totalMs / N) * 1000;
  const pass = p99Ms <= 0.5;

  appendLog(
    `[POC-R3 结果] 100,000 次拾取总耗时=${totalMs.toFixed(1)}ms | 均值=${avgUs.toFixed(2)}μs | p99=${p99Ms.toFixed(3)}ms | 命中=${hits} (门槛 p99 <= 0.5ms) → ${pass ? 'PASS' : 'FAIL'}`,
    pass ? 'pass' : 'fail'
  );
  return { p99Ms, avgUs, hits, pass };
}

/** POC-R5: 50 次连续浅色/深色换肤压测 */
function runPocR5(): { avgMs: number; maxMs: number; pass: boolean } {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const lod = computeLodLevel(cam.zoom, backendKind === 'canvas2d');
  const times: number[] = [];

  for (let i = 0; i < 50; i++) {
    theme = theme === 'ops-dark' ? 'light' : 'ops-dark';
    const t0 = performance.now();
    renderer.applyTheme(theme);
    renderer.render(window.innerWidth, window.innerHeight, dpr, cam, lod);
    times.push(performance.now() - t0);
  }
  elBtnTheme.textContent = `主题: ${theme === 'ops-dark' ? '深色' : '浅色'}`;
  const avgMs = times.reduce((s, v) => s + v, 0) / times.length;
  const maxMs = Math.max(...times);
  const threshold = backendKind === 'webgl2' ? 16.7 : 600;
  const pass = maxMs <= threshold;

  appendLog(
    `[POC-R5 结果] 50次换肤 avg=${avgMs.toFixed(2)}ms | max=${maxMs.toFixed(2)}ms (零重布局，门槛 <= ${threshold}ms) → ${pass ? 'PASS' : 'FAIL'}`,
    pass ? 'pass' : 'fail'
  );
  return { avgMs, maxMs, pass };
}

// 主渲染循环 + 实时 FPS 监控
let lastFrameTs = performance.now();
let smoothDt = 16.6;
function frameLoop(now: number): void {
  const dt = now - lastFrameTs;
  lastFrameTs = now;
  smoothDt = smoothDt * 0.9 + dt * 0.1;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const lod = computeLodLevel(cam.zoom, backendKind === 'canvas2d');
  renderer.render(window.innerWidth, window.innerHeight, dpr, cam, lod);

  elFps.textContent = `${(1000 / Math.max(smoothDt, 0.1)).toFixed(0)} fps · ${smoothDt.toFixed(1)}ms`;
  elLod.textContent = `${cam.zoom.toFixed(2)}x · L${lod}`;
  requestAnimationFrame(frameLoop);
}

// 绑定 UI 控件
elSelBackend.addEventListener('change', () => initEngine(Number(elSelNodes.value), elSelBackend.value as BackendKind));
elSelNodes.addEventListener('change', () => initEngine(Number(elSelNodes.value), elSelBackend.value as BackendKind));
elBtnLod.addEventListener('click', () => {
  lodEnabled = !lodEnabled;
  elBtnLod.textContent = `LOD: ${lodEnabled ? '开启' : '关闭'}`;
});
elBtnTheme.addEventListener('click', () => {
  theme = theme === 'ops-dark' ? 'light' : 'ops-dark';
  renderer.applyTheme(theme);
  elBtnTheme.textContent = `主题: ${theme === 'ops-dark' ? '深色' : '浅色'}`;
});
elBtnFit.addEventListener('click', fitView);
elBtnR1.addEventListener('click', () => { void runPocR1(); });
elBtnR3.addEventListener('click', () => { runPocR3(); });
elBtnR5.addEventListener('click', () => { runPocR5(); });

// 暴露自动化压测钩子供 Puppeteer / CDP 脚本调用
(window as unknown as Record<string, unknown>).__TOPO_BENCH__ = {
  runPocR1,
  runPocR3,
  runPocR5,
  setBackend: (kind: BackendKind) => initEngine(dataset.nodeCount, kind),
  setLod: (on: boolean) => { lodEnabled = on; },
};

initEngine(10_000, 'webgl2');
requestAnimationFrame(frameLoop);
