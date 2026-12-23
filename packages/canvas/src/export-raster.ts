import type {
  I18nProvider,
  Rect,
  TelemetryCollector,
  TopoDocument,
  TopoEngineInstance,
  ZoneInstance,
} from '@nova-cbb/topo-core';
import type { PickableEdge, PickableNode } from '@nova-cbb/topo-scene';
import type { TiledPngExportResult } from '@nova-cbb/topo-export-png';
import type { DrawSceneOptions, ExportFullGraphPngOptions } from './canvas-types';
import type { ViewProjectionState } from './view-projection';

export interface RasterExportDeps {
  getEngine: () => TopoEngineInstance | null;
  getContainer: () => HTMLDivElement | null;
  getCamera: () => { tx: number; ty: number; zoom: number };
  getI18n: () => I18nProvider;
  getTelemetry: () => TelemetryCollector;
  getViewProjection?: () => ViewProjectionState;
  computeEffectivePositions: (
    doc: TopoDocument,
    includeDragDelta?: boolean
  ) => { positions: Record<string, [number, number]>; zones: ZoneInstance[] };
  buildPickSnapshot: (
    doc: TopoDocument,
    positions: Record<string, [number, number]>,
    includeDragPreview?: boolean
  ) => {
    nodes: readonly PickableNode[];
    edges: readonly PickableEdge[];
    vis: { groupFragments: readonly { frame: Rect }[] };
  };
  drawSceneOnContext: (ctx: CanvasRenderingContext2D, opts: DrawSceneOptions) => void;
}

export function captureViewportRgbaSnapshot(
  deps: RasterExportDeps
): { width: number; height: number; rgba: Uint8Array } | null {
  const container = deps.getContainer();
  if (!container || !deps.getEngine()) return null;
  const cam = deps.getCamera();
  const cssW = container.clientWidth || 800;
  const cssH = container.clientHeight || 600;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pw = Math.max(1, Math.floor(cssW * dpr));
  const ph = Math.max(1, Math.floor(cssH * dpr));
  const offscreen = document.createElement('canvas');
  offscreen.width = pw;
  offscreen.height = ph;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  deps.drawSceneOnContext(ctx, {
    pixelWidth: pw,
    pixelHeight: ph,
    dpr,
    tx: cam.tx,
    ty: cam.ty,
    zoom: cam.zoom,
    includeOverlays: false,
    webglOverlayOnly: false,
    viewProjection: deps.getViewProjection?.(),
  });
  const img = ctx.getImageData(0, 0, pw, ph);
  return {
    width: img.width,
    height: img.height,
    rgba: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength),
  };
}

/**
 * 全图水平条带 + 超宽分列离屏光栅化导出（阶段 4 §2.2.1）：
 * - 独立于当前相机视口平移/缩放，自动计算全图世界包围盒；
 * - 始终只复用同一张 <= 4096 × 512 的离屏条带画布，按扫描行流式汇入单 zlib 流 + pHYs 打印 DPI 块。
 */
export async function exportTopologyFullGraphPng(
  deps: RasterExportDeps,
  opts?: ExportFullGraphPngOptions
): Promise<TiledPngExportResult | null> {
  const engine = deps.getEngine();
  if (!engine) return null;
  const { exportTiledTopologyToPng } = await import('@nova-cbb/topo-export-png');
  const t0 = performance.now();
  const doc = engine.getDocument();
  const { positions, zones } = deps.computeEffectivePositions(doc, false);
  const snap = deps.buildPickSnapshot(doc, positions, false);
  const pad = opts?.padding ?? 48;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pn of snap.nodes) {
    minX = Math.min(minX, pn.bounds.x);
    minY = Math.min(minY, pn.bounds.y);
    maxX = Math.max(maxX, pn.bounds.x + pn.bounds.width);
    maxY = Math.max(maxY, pn.bounds.y + pn.bounds.height);
  }
  for (const z of zones) {
    minX = Math.min(minX, z.frame.x);
    minY = Math.min(minY, z.frame.y);
    maxX = Math.max(maxX, z.frame.x + z.frame.width);
    maxY = Math.max(maxY, z.frame.y + z.frame.height);
  }
  for (const gf of snap.vis.groupFragments) {
    minX = Math.min(minX, gf.frame.x);
    minY = Math.min(minY, gf.frame.y);
    maxX = Math.max(maxX, gf.frame.x + gf.frame.width);
    maxY = Math.max(maxY, gf.frame.y + gf.frame.height);
  }
  for (const e of snap.edges) {
    for (let i = 0; i + 1 < e.points.length; i += 2) {
      minX = Math.min(minX, e.points[i]!);
      minY = Math.min(minY, e.points[i + 1]!);
      maxX = Math.max(maxX, e.points[i]!);
      maxY = Math.max(maxY, e.points[i + 1]!);
    }
  }
  for (const tool of engine.plugins.getCanvasTools()) {
    const tb = tool.getWorldBounds?.();
    if (!tb) continue;
    minX = Math.min(minX, tb.x);
    minY = Math.min(minY, tb.y);
    maxX = Math.max(maxX, tb.x + tb.width);
    maxY = Math.max(maxY, tb.y + tb.height);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 800;
    maxY = 600;
  }

  const worldBounds: Rect = {
    x: Math.floor(minX - pad),
    y: Math.floor(minY - pad),
    width: Math.max(200, Math.ceil(maxX - minX + pad * 2)),
    height: Math.max(150, Math.ceil(maxY - minY + pad * 2)),
  };

  const stripCanvas = document.createElement('canvas');
  const stripCtx = stripCanvas.getContext('2d', { willReadFrequently: true });
  if (!stripCtx) return null;

  const wmText = opts?.watermark ?? deps.getI18n().t('export.defaultWatermark');

  const result = exportTiledTopologyToPng({
    worldBounds,
    scale: opts?.scale ?? 2,
    bandHeight: opts?.bandHeight ?? 512,
    maxTileWidth: opts?.maxTileWidth ?? 4096,
    baseDpi: 72,
    rasterizeTile: (tileReq) => {
      if (stripCanvas.width !== tileReq.pixelWidth || stripCanvas.height !== tileReq.pixelHeight) {
        stripCanvas.width = tileReq.pixelWidth;
        stripCanvas.height = tileReq.pixelHeight;
      }
      deps.drawSceneOnContext(stripCtx, {
        pixelWidth: tileReq.pixelWidth,
        pixelHeight: tileReq.pixelHeight,
        dpr: 1,
        tx: -tileReq.worldRect.x * tileReq.scale,
        ty: -tileReq.worldRect.y * tileReq.scale,
        zoom: tileReq.scale,
        includeOverlays: false,
        webglOverlayOnly: false,
        watermark: wmText
          ? {
              text: wmText,
              worldRight: worldBounds.x + worldBounds.width,
              worldBottom: worldBounds.y + worldBounds.height,
            }
          : undefined,
      });
      const img = stripCtx.getImageData(0, 0, tileReq.pixelWidth, tileReq.pixelHeight);
      return new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
    },
  });

  deps.getTelemetry().record('exportMs', performance.now() - t0);
  return result;
}
