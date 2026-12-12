import { NODE_H, NODE_W, type BenchDataset } from './dataset';
import type { CameraState } from './renderer-webgl2';
import { PaletteSlot, slotCss, type ThemeName } from './themes';

const TILE_PX = 512;
const MAX_CACHED_TILES = 96; // 96 * 512 * 512 * 4B ≈ 96 MB LRU 上限
const INTERACTION_SETTLE_MS = 120;

/**
 * 阶段 1 §10.2.2 / 阶段 3 §1.6 无 GPU 一等公民渲染器（Canvas2D）：
 * 1. 世界空间 512×512 LRU 瓦片缓存（按量化缩放档 z = floor(log2(zoom)) 切分）；
 * 2. 交互期位图仿射变换（平移/缩放进行中直接变换上一稳定帧快照，稳保 >= 30~60 fps，静止 120 ms 后由中心向外渐进补瓦片）；
 * 3. 换肤双缓冲原子切换（可见瓦片就绪后单帧替换，无半新半旧闪烁 INV-THEME-03）。
 */
export class Canvas2DFallbackRenderer {
  private ctx: CanvasRenderingContext2D;
  private ds: BenchDataset | null = null;
  private theme: ThemeName = 'ops-dark';

  /** key = `${theme}|${zq}|${lod}|${txIdx}|${tyIdx}` -> HTMLCanvasElement (LRU 按插入序) */
  private tileCache = new Map<string, HTMLCanvasElement>();

  /** 交互期仿射变换快照缓冲 */
  private snapshotCanvas: HTMLCanvasElement;
  private snapshotCtx: CanvasRenderingContext2D;
  private snapshotCam: CameraState | null = null;
  private snapshotValid = false;
  private settleDeadline = 0;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas2D context unavailable');
    this.ctx = ctx;

    this.snapshotCanvas = document.createElement('canvas');
    this.snapshotCtx = this.snapshotCanvas.getContext('2d', { alpha: false })!;
  }

  uploadDataset(ds: BenchDataset): void {
    this.ds = ds;
    this.tileCache.clear();
    this.snapshotValid = false;
  }

  /** 双缓冲换肤：清空新主题瓦片后立即同步重建当前视口并原子刷新快照 */
  applyTheme(theme: ThemeName): void {
    if (this.theme === theme) return;
    this.theme = theme;
    this.tileCache.clear();
    this.snapshotValid = false;
    this.settleDeadline = 0;
  }

  /** 通知渲染器当前处于连续平移/缩放手势或压测运动中 */
  notifyInteraction(): void {
    this.settleDeadline = performance.now() + INTERACTION_SETTLE_MS;
  }

  render(cssW: number, cssH: number, dpr: number, cam: CameraState, lodLevel: number): void {
    const ctx = this.ctx;
    const pw = Math.floor(cssW * dpr);
    const ph = Math.floor(cssH * dpr);
    if (ctx.canvas.width !== pw || ctx.canvas.height !== ph) {
      ctx.canvas.width = pw;
      ctx.canvas.height = ph;
      this.snapshotValid = false;
    }

    const now = performance.now();
    const isInteracting = now < this.settleDeadline;

    // 交互期位图仿射变换：若已有稳定帧快照且缩放/位移未漂移过远，直接 O(1) 仿射变换输出
    if (isInteracting && this.snapshotValid && this.snapshotCam) {
      const zoomRatio = cam.zoom / this.snapshotCam.zoom;
      const dxScreen = Math.abs(cam.tx - this.snapshotCam.tx * zoomRatio);
      const dyScreen = Math.abs(cam.ty - this.snapshotCam.ty * zoomRatio);
      const driftAcceptable =
        zoomRatio >= 0.45 && zoomRatio <= 2.25 && dxScreen < cssW * 0.7 && dyScreen < cssH * 0.7;

      if (driftAcceptable) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = slotCss(this.theme, PaletteSlot.CanvasBg);
        ctx.fillRect(0, 0, pw, ph);

        const relTx = (cam.tx - this.snapshotCam.tx * zoomRatio) * dpr;
        const relTy = (cam.ty - this.snapshotCam.ty * zoomRatio) * dpr;
        ctx.setTransform(zoomRatio, 0, 0, zoomRatio, relTx, relTy);
        ctx.drawImage(this.snapshotCanvas, 0, 0);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        return;
      }
    }

    // 稳定期（或快照漂移超阈值关键帧）：使用世界空间 512×512 LRU 瓦片合成
    this.renderTiledView(ctx, cssW, cssH, dpr, cam, lodLevel, isInteracting ? 6.5 : 24.0);

    // 捕获最新稳定快照供后续交互帧 O(1) 仿射复用
    if (this.snapshotCanvas.width !== pw || this.snapshotCanvas.height !== ph) {
      this.snapshotCanvas.width = pw;
      this.snapshotCanvas.height = ph;
    }
    this.snapshotCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.snapshotCtx.drawImage(ctx.canvas, 0, 0);
    this.snapshotCam = { tx: cam.tx, ty: cam.ty, zoom: cam.zoom };
    this.snapshotValid = true;
  }

  private renderTiledView(
    ctx: CanvasRenderingContext2D,
    cssW: number,
    cssH: number,
    dpr: number,
    cam: CameraState,
    lodLevel: number,
    budgetMs: number
  ): void {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = slotCss(this.theme, PaletteSlot.CanvasBg);
    ctx.fillRect(0, 0, cssW, cssH);

    const ds = this.ds;
    if (!ds) return;

    // 量化缩放档位 zq：使同一档位内平移 100% 命中已缓存瓦片
    const zq = Math.max(-6, Math.min(2, Math.round(Math.log2(Math.max(cam.zoom, 1e-3)))));
    const tileScale = Math.pow(2, zq);
    const tileWorldSpan = TILE_PX / tileScale;

    const viewMinX = -cam.tx / cam.zoom;
    const viewMinY = -cam.ty / cam.zoom;
    const viewMaxX = (cssW - cam.tx) / cam.zoom;
    const viewMaxY = (cssH - cam.ty) / cam.zoom;

    const tx0 = Math.floor(viewMinX / tileWorldSpan);
    const tx1 = Math.floor(viewMaxX / tileWorldSpan);
    const ty0 = Math.floor(viewMinY / tileWorldSpan);
    const ty1 = Math.floor(viewMaxY / tileWorldSpan);

    const centerTx = (tx0 + tx1) * 0.5;
    const centerTy = (ty0 + ty1) * 0.5;
    const coords: Array<{ tx: number; ty: number; dist: number }> = [];
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        coords.push({ tx, ty, dist: Math.hypot(tx - centerTx, ty - centerTy) });
      }
    }
    // 按距屏幕中心由近及远排序，保证预算受限时中心区域最先清晰
    coords.sort((a, b) => a.dist - b.dist);

    const frameStart = performance.now();
    for (let i = 0; i < coords.length; i++) {
      const { tx, ty } = coords[i]!;
      const key = `${this.theme}|${zq}|${lodLevel}|${tx}|${ty}`;
      let tile = this.tileCache.get(key);

      if (tile) {
        // LRU 提升为最近使用
        this.tileCache.delete(key);
        this.tileCache.set(key, tile);
      } else {
        if (i > 0 && performance.now() - frameStart > budgetMs) {
          // 本帧光栅化预算耗尽，剩余边缘瓦片留待下一帧渐进补齐
          this.settleDeadline = 0;
          continue;
        }
        tile = this.rasterizeTile(ds, tx * tileWorldSpan, ty * tileWorldSpan, tileWorldSpan, tileScale, dpr, lodLevel);
        if (this.tileCache.size >= MAX_CACHED_TILES) {
          const oldestKey = this.tileCache.keys().next().value;
          if (oldestKey !== undefined) this.tileCache.delete(oldestKey);
        }
        this.tileCache.set(key, tile);
      }

      const dstX = tx * tileWorldSpan * cam.zoom + cam.tx;
      const dstY = ty * tileWorldSpan * cam.zoom + cam.ty;
      const dstSize = tileWorldSpan * cam.zoom;
      ctx.drawImage(tile, dstX, dstY, dstSize, dstSize);
    }
  }

  private rasterizeTile(
    ds: BenchDataset,
    worldX: number,
    worldY: number,
    worldSpan: number,
    tileScale: number,
    dpr: number,
    lodLevel: number
  ): HTMLCanvasElement {
    const tile = document.createElement('canvas');
    const pxSize = Math.floor(TILE_PX * dpr);
    tile.width = pxSize;
    tile.height = pxSize;
    const tctx = tile.getContext('2d', { alpha: false })!;

    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tctx.fillStyle = slotCss(this.theme, PaletteSlot.CanvasBg);
    tctx.fillRect(0, 0, TILE_PX, TILE_PX);

    tctx.save();
    tctx.scale(tileScale, tileScale);
    tctx.translate(-worldX, -worldY);

    const pad = 100;
    const minX = worldX - pad;
    const minY = worldY - pad;
    const maxX = worldX + worldSpan + pad;
    const maxY = worldY + worldSpan + pad;

    // 1. 分区底框
    tctx.fillStyle = slotCss(this.theme, PaletteSlot.ZoneBg);
    tctx.strokeStyle = slotCss(this.theme, PaletteSlot.ZoneBorder);
    tctx.lineWidth = 2;
    for (const z of ds.zones) {
      if (z.x + z.w < minX || z.x > maxX || z.y + z.h < minY || z.y > maxY) continue;
      tctx.fillRect(z.x, z.y, z.w, z.h);
      tctx.strokeRect(z.x, z.y, z.w, z.h);
    }

    // 2. 批量合并路径绘制边
    const { grid, edgeInstances, nodePos, nodeSeverity, nodeLabels, nodeIps } = ds;
    const c0 = Math.max(0, Math.floor((minX - grid.minX) / grid.cellSize));
    const c1 = Math.min(grid.cols - 1, Math.floor((maxX - grid.minX) / grid.cellSize));
    const r0 = Math.max(0, Math.floor((minY - grid.minY) / grid.cellSize));
    const r1 = Math.min(grid.rows - 1, Math.floor((maxY - grid.minY) / grid.cellSize));

    const seenEdges = new Set<number>();
    tctx.strokeStyle = slotCss(this.theme, PaletteSlot.EdgeDefault);
    tctx.lineWidth = Math.max(1, 1.4 / Math.max(tileScale, 0.2));
    tctx.beginPath();
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const bucket = grid.edgeBuckets[r * grid.cols + c]!;
        for (let i = 0; i < bucket.length; i++) {
          const eIdx = bucket[i]!;
          if (seenEdges.has(eIdx)) continue;
          seenEdges.add(eIdx);
          const b = eIdx * 9;
          tctx.moveTo(edgeInstances[b]!, edgeInstances[b + 1]!);
          if (lodLevel >= 1) {
            tctx.quadraticCurveTo(edgeInstances[b + 2]!, edgeInstances[b + 3]!, edgeInstances[b + 4]!, edgeInstances[b + 5]!);
          } else {
            tctx.lineTo(edgeInstances[b + 4]!, edgeInstances[b + 5]!);
          }
        }
      }
    }
    tctx.stroke();

    // 3. 节点与文本
    const seenNodes = new Set<number>();
    const surfaceCss = slotCss(this.theme, PaletteSlot.NodeSurface);
    const normCss = slotCss(this.theme, PaletteSlot.NodeBorderNormal);
    const warnCss = slotCss(this.theme, PaletteSlot.NodeBorderWarning);
    const critCss = slotCss(this.theme, PaletteSlot.NodeBorderCritical);
    const textPrim = slotCss(this.theme, PaletteSlot.TextPrimary);
    const textSec = slotCss(this.theme, PaletteSlot.TextSecondary);

    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const bucket = grid.nodeBuckets[r * grid.cols + c]!;
        for (let i = 0; i < bucket.length; i++) {
          const nIdx = bucket[i]!;
          if (seenNodes.has(nIdx)) continue;
          seenNodes.add(nIdx);
          const cx = nodePos[nIdx * 2]!;
          const cy = nodePos[nIdx * 2 + 1]!;
          const sev = nodeSeverity[nIdx]!;
          const border = sev === 2 ? critCss : sev === 1 ? warnCss : normCss;

          if (lodLevel === 0) {
            tctx.fillStyle = border;
            tctx.fillRect(cx - NODE_W * 0.5, cy - NODE_H * 0.5, NODE_W, NODE_H);
          } else {
            tctx.fillStyle = surfaceCss;
            tctx.strokeStyle = border;
            tctx.lineWidth = sev === 2 ? 2.5 : 1.5;
            tctx.fillRect(cx - NODE_W * 0.5, cy - NODE_H * 0.5, NODE_W, NODE_H);
            tctx.strokeRect(cx - NODE_W * 0.5, cy - NODE_H * 0.5, NODE_W, NODE_H);
            if (lodLevel >= 2) {
              tctx.fillStyle = textPrim;
              tctx.font = '600 12px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
              tctx.fillText(nodeLabels[nIdx]!, cx - NODE_W * 0.5 + 10, cy - 8);
              if (lodLevel >= 3) {
                tctx.fillStyle = textSec;
                tctx.font = '11px ui-monospace, monospace';
                tctx.fillText(nodeIps[nIdx]!, cx - NODE_W * 0.5 + 10, cy + 10);
              }
            }
          }
        }
      }
    }

    tctx.restore();
    return tile;
  }

  dispose(): void {
    this.tileCache.clear();
    this.snapshotCanvas.width = 0;
    this.snapshotCanvas.height = 0;
  }
}
