import type { Rect } from '@kaiyangjs/core';

export const MAX_PNG_DIMENSION = 32767;
export const DEFAULT_MAX_TOTAL_PIXELS = 64 * 1024 * 1024; // 64 MP 默认安全预算
export const DEFAULT_BAND_HEIGHT = 512;
export const DEFAULT_MAX_TILE_WIDTH = 4096;

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(typeBytes: Uint8Array, data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < typeBytes.length; i++) {
    c = CRC32_TABLE[(c ^ typeBytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  for (let i = 0; i < data.length; i++) {
    c = CRC32_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeUint32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function makeChunk(typeAscii: string, data: Uint8Array): Uint8Array {
  const typeBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) typeBytes[i] = typeAscii.charCodeAt(i) & 0x7f;
  const out = new Uint8Array(12 + data.length);
  writeUint32BE(out, 0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  writeUint32BE(out, 8 + data.length, crc32(typeBytes, data));
  return out;
}

function asciiBytes(text: string): Uint8Array {
  const clean = text.replace(/[^\x20-\x7E]/g, '?');
  const out = new Uint8Array(clean.length);
  for (let i = 0; i < clean.length; i++) out[i] = clean.charCodeAt(i);
  return out;
}

export function dpiToPixelsPerMeter(dpi: number): number {
  return Math.max(1, Math.round(dpi * 39.37007874015748));
}

export interface StreamingPngOptions {
  width: number;
  height: number;
  /** 单像素行回调：返回长度为 width * 4 的 RGBA 字节行，允许调用方按条带瓦片即时生成并立刻释放 */
  getScanlineRgba: (y: number) => Uint8Array;
  /** 物理打印像素密度（如 1x=96, 2x=192, 4x=384），提供时自动在 IHDR 后写入标准 pHYs 块 */
  dpi?: number;
  /** 最大总像素硬上限（默认 64MP，防止极端大图 OOM） */
  maxTotalPixels?: number;
  /** 每个 IDAT 块聚合的目标字节数（默认 65536） */
  idatChunkTargetBytes?: number;
  /** 可选写入 PNG tEXt 元数据的软件标识 */
  softwareTag?: string;
}

/**
 * 阶段 4 §2.2.1：零 DOM 单 zlib 流多 IDAT 分块流式 PNG 编码器
 * - 硬拦截单边 > 32,767 px 或总像素超预算（抛出 E_EXPORT_OVERSIZE）；
 * - 支持 pHYs 物理像素密度块（1x/2x/4x 高清打印）；
 * - 按扫描行流式构建单个完整 RFC 1950 zlib 数据流（含跨块滚动 Adler-32），切分为标准多 IDAT 块；
 * - 无需一次性持有整幅 W*H*4 帧缓冲，支持 Worker 与 Node 服务端瓦片条带拼接导出。
 */
export function encodeScanlinesToPng(opts: StreamingPngOptions): Uint8Array {
  if (!Number.isFinite(opts.width) || !Number.isFinite(opts.height) || opts.width <= 0 || opts.height <= 0) {
    throw new Error(`E_EXPORT_INVALID_SIZE: Invalid PNG size ${opts.width}x${opts.height}`);
  }
  const width = Math.floor(opts.width);
  const height = Math.floor(opts.height);
  const maxPixels = opts.maxTotalPixels ?? DEFAULT_MAX_TOTAL_PIXELS;

  if (width <= 0 || height <= 0) {
    throw new Error(`E_EXPORT_INVALID_SIZE: Invalid PNG size ${width}x${height}`);
  }
  if (width > MAX_PNG_DIMENSION || height > MAX_PNG_DIMENSION) {
    throw new Error(`E_EXPORT_OVERSIZE: PNG dimension ${width}x${height} exceeds maximum ${MAX_PNG_DIMENSION}px`);
  }
  if (width * height > maxPixels) {
    throw new Error(`E_EXPORT_OVERSIZE: PNG total pixels (${width * height}) exceeds budget (${maxPixels})`);
  }

  const chunks: Uint8Array[] = [PNG_SIGNATURE];

  // 1. IHDR (8-bit Truecolor with Alpha: bitDepth=8, colorType=6)
  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, width);
  writeUint32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive
  ihdr[12] = 0; // interlace: none
  chunks.push(makeChunk('IHDR', ihdr));

  // 2. 标准 pHYs 物理像素密度块（PNG 规范要求位于 IHDR 之后、首个 IDAT 之前）
  if (opts.dpi !== undefined && opts.dpi > 0) {
    const ppm = dpiToPixelsPerMeter(opts.dpi);
    const phys = new Uint8Array(9);
    writeUint32BE(phys, 0, ppm);
    writeUint32BE(phys, 4, ppm);
    phys[8] = 1; // unit specifier: 1 = meter
    chunks.push(makeChunk('pHYs', phys));
  }

  // 3. 可选 tEXt 软件来源说明块
  if (opts.softwareTag) {
    const key = asciiBytes('Software');
    const val = asciiBytes(opts.softwareTag);
    const textData = new Uint8Array(key.length + 1 + val.length);
    textData.set(key, 0);
    textData[key.length] = 0;
    textData.set(val, key.length + 1);
    chunks.push(makeChunk('tEXt', textData));
  }

  // 4. 单 zlib 流（CMF=0x78, FLG=0x01）+ Deflate Stored Blocks (<= 65535 bytes) + 滚动 Adler-32
  const MAX_DEFLATE_BLOCK = 65535;
  const idatTarget = Math.max(8192, opts.idatChunkTargetBytes ?? 65536);
  const rowStride = 1 + width * 4;

  let adlerA = 1;
  let adlerB = 0;
  const ADLER_MOD = 65521;

  const deflateBlockBuf = new Uint8Array(MAX_DEFLATE_BLOCK);
  let blockFill = 0;

  let pendingZlibParts: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  let pendingZlibLen = 2;

  const flushIdatIfReady = (force: boolean) => {
    if (pendingZlibLen === 0) return;
    if (!force && pendingZlibLen < idatTarget) return;
    const merged = new Uint8Array(pendingZlibLen);
    let pos = 0;
    for (const part of pendingZlibParts) {
      merged.set(part, pos);
      pos += part.length;
    }
    chunks.push(makeChunk('IDAT', merged));
    pendingZlibParts = [];
    pendingZlibLen = 0;
  };

  const emitDeflateStoredBlock = (isFinal: boolean) => {
    const len = blockFill;
    const nlen = ~len & 0xffff;
    const header = new Uint8Array(5);
    header[0] = isFinal ? 0x01 : 0x00;
    header[1] = len & 0xff;
    header[2] = (len >>> 8) & 0xff;
    header[3] = nlen & 0xff;
    header[4] = (nlen >>> 8) & 0xff;

    const payload = deflateBlockBuf.slice(0, len);
    pendingZlibParts.push(header, payload);
    pendingZlibLen += 5 + len;
    blockFill = 0;
    flushIdatIfReady(false);
  };

  const pushRawBytesToZlib = (src: Uint8Array) => {
    let i = 0;
    while (i < src.length) {
      const tlen = Math.min(5552, src.length - i);
      for (let j = 0; j < tlen; j++) {
        adlerA += src[i + j]!;
        adlerB += adlerA;
      }
      adlerA %= ADLER_MOD;
      adlerB %= ADLER_MOD;
      i += tlen;
    }

    let offset = 0;
    while (offset < src.length) {
      if (blockFill === MAX_DEFLATE_BLOCK) {
        emitDeflateStoredBlock(false);
      }
      const space = MAX_DEFLATE_BLOCK - blockFill;
      const take = Math.min(space, src.length - offset);
      deflateBlockBuf.set(src.subarray(offset, offset + take), blockFill);
      blockFill += take;
      offset += take;
    }
  };

  const rowBuf = new Uint8Array(rowStride);
  for (let y = 0; y < height; y++) {
    const rgbaRow = opts.getScanlineRgba(y);
    if (rgbaRow.length < width * 4) {
      throw new Error(`E_EXPORT_ROW_STRIDE: Row ${y} length (${rgbaRow.length}) < ${width * 4}`);
    }
    rowBuf[0] = 0; // Filter Type 0 (None)
    rowBuf.set(rgbaRow.subarray(0, width * 4), 1);
    pushRawBytesToZlib(rowBuf);
  }

  emitDeflateStoredBlock(true);
  const adlerTrailer = new Uint8Array(4);
  const adlerVal = ((adlerB << 16) | adlerA) >>> 0;
  writeUint32BE(adlerTrailer, 0, adlerVal);
  pendingZlibParts.push(adlerTrailer);
  pendingZlibLen += 4;
  flushIdatIfReady(true);

  // 5. IEND
  chunks.push(makeChunk('IEND', new Uint8Array(0)));

  let totalBytes = 0;
  for (const c of chunks) totalBytes += c.length;
  const finalPng = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const c of chunks) {
    finalPng.set(c, cursor);
    cursor += c.length;
  }
  return finalPng;
}

/**
 * 便捷包装：将完整 RGBA 缓冲区编码为标准 PNG 字节流
 */
export function encodeRgbaToPng(
  width: number,
  height: number,
  rgba: Uint8Array,
  opts?: { dpi?: number; maxTotalPixels?: number; idatChunkTargetBytes?: number; softwareTag?: string }
): Uint8Array {
  const rowBytes = width * 4;
  return encodeScanlinesToPng({
    width,
    height,
    dpi: opts?.dpi,
    maxTotalPixels: opts?.maxTotalPixels,
    idatChunkTargetBytes: opts?.idatChunkTargetBytes,
    softwareTag: opts?.softwareTag ?? 'Kaiyang Streaming PNG Exporter',
    getScanlineRgba: (y) => rgba.subarray(y * rowBytes, (y + 1) * rowBytes),
  });
}

export interface PlannedExportGeometry {
  worldBounds: Rect;
  requestedScale: number;
  effectiveScale: number;
  clamped: boolean;
  width: number;
  height: number;
  dpi: number;
}

/**
 * 阶段 4 §2.2.1 / R-09：全图导出尺寸规划与超限倍率自动钳位
 * - 当目标像素单边 > 32,767 px 或总像素超预算时：
 *   clampOnOversize=true（默认）自动下调 effectiveScale 并标记 clamped=true；
 *   clampOnOversize=false 直接抛出 E_EXPORT_OVERSIZE。
 */
export function planFullGraphExportBounds(
  worldBounds: Rect,
  requestedScale = 2,
  opts?: {
    maxDimension?: number;
    maxTotalPixels?: number;
    clampOnOversize?: boolean;
    baseDpi?: number;
  }
): PlannedExportGeometry {
  const maxDim = Math.min(MAX_PNG_DIMENSION, opts?.maxDimension ?? MAX_PNG_DIMENSION);
  const maxPixels = opts?.maxTotalPixels ?? DEFAULT_MAX_TOTAL_PIXELS;
  const clampOnOversize = opts?.clampOnOversize ?? true;
  const baseDpi = opts?.baseDpi ?? 72;

  const wWorld = Number.isFinite(worldBounds.width) && worldBounds.width > 0 ? worldBounds.width : 1;
  const hWorld = Number.isFinite(worldBounds.height) && worldBounds.height > 0 ? worldBounds.height : 1;
  if (!Number.isFinite(requestedScale) || requestedScale <= 0) {
    throw new Error(`E_EXPORT_INVALID_SCALE: Invalid export scale ${requestedScale}`);
  }
  let scale = Math.max(0.1, requestedScale);
  let clamped = false;

  const maxScaleByDim = Math.min(maxDim / wWorld, maxDim / hWorld);
  const maxScaleByArea = Math.sqrt(maxPixels / (wWorld * hWorld));
  const safeMaxScale = Math.min(maxScaleByDim, maxScaleByArea);

  if (scale > safeMaxScale) {
    if (!clampOnOversize) {
      throw new Error(
        `E_EXPORT_OVERSIZE: Requested scale ${scale}x on ${Math.ceil(wWorld)}x${Math.ceil(hWorld)} exceeds PNG limits`
      );
    }
    scale = Math.max(0.05, Math.floor(safeMaxScale * 1000) / 1000);
    clamped = true;
  }

  const width = Math.max(1, Math.min(maxDim, Math.round(wWorld * scale)));
  const height = Math.max(1, Math.min(maxDim, Math.round(hWorld * scale)));
  const dpi = Math.max(36, Math.round(baseDpi * scale));

  return {
    worldBounds,
    requestedScale,
    effectiveScale: scale,
    clamped,
    width,
    height,
    dpi,
  };
}

export interface TileRasterRequest {
  /** 该分块对应的世界坐标区域 */
  worldRect: Rect;
  /** 该分块在最终图像中的像素起点与尺寸 */
  pixelX: number;
  pixelY: number;
  pixelWidth: number;
  pixelHeight: number;
  /** 生效导出缩放倍率（pixel / world） */
  scale: number;
}

export interface TiledPngExportOptions {
  worldBounds: Rect;
  scale?: number;
  bandHeight?: number;
  maxTileWidth?: number;
  maxTotalPixels?: number;
  clampOnOversize?: boolean;
  baseDpi?: number;
  idatChunkTargetBytes?: number;
  softwareTag?: string;
  /**
   * 分块光栅化回调：调用方只需复用单张 <= maxTileWidth × bandHeight 的离屏画布渲染该局部区域，
   * 返回长度为 pixelWidth * pixelHeight * 4 的 RGBA 字节数组即可。
   */
  rasterizeTile: (req: TileRasterRequest) => Uint8Array;
}

export interface TiledPngExportResult {
  png: Uint8Array;
  plan: PlannedExportGeometry;
  bandCount: number;
  tileCount: number;
}

/**
 * 阶段 4 §2.2.1：水平条带 + 超宽分列切片流式全图 PNG 导出器（零 DOM 编排）
 * - 峰值缓冲内存仅保留当前单个水平条带（bandHeight，默认 512px），彻底避免万级全图 2x/4x OOM；
 * - 所有条带与列切片统一汇入同一个连续 RFC 1950 zlib 压缩流，并写入 pHYs 打印 DPI 元数据。
 */
export function exportTiledTopologyToPng(opts: TiledPngExportOptions): TiledPngExportResult {
  const plan = planFullGraphExportBounds(opts.worldBounds, opts.scale ?? 2, {
    maxTotalPixels: opts.maxTotalPixels,
    clampOnOversize: opts.clampOnOversize ?? true,
    baseDpi: opts.baseDpi ?? 72,
  });

  const bandHeight = Math.max(16, Math.floor(opts.bandHeight ?? DEFAULT_BAND_HEIGHT));
  const maxTileWidth = Math.max(64, Math.floor(opts.maxTileWidth ?? DEFAULT_MAX_TILE_WIDTH));
  const { width, height, effectiveScale, worldBounds, dpi } = plan;

  // 仅缓存当前正在输出的单个水平条带（峰值内存 <= width * bandHeight * 4）
  let currentBandIndex = -1;
  let currentBandHeight = 0;
  let currentBandBuffer = new Uint8Array(0);
  let bandCount = 0;
  let tileCount = 0;

  const ensureBandRasterized = (y: number) => {
    const bandIdx = Math.floor(y / bandHeight);
    if (bandIdx === currentBandIndex) return;

    currentBandIndex = bandIdx;
    bandCount += 1;
    const py0 = bandIdx * bandHeight;
    const bh = Math.min(bandHeight, height - py0);
    currentBandHeight = bh;

    const neededBytes = width * bh * 4;
    if (currentBandBuffer.length < neededBytes) {
      currentBandBuffer = new Uint8Array(neededBytes);
    }

    // 若总宽度 <= maxTileWidth，整条水平条带一次光栅化；否则按列切片拼装进当前条带各扫描行
    for (let px0 = 0; px0 < width; px0 += maxTileWidth) {
      const tw = Math.min(maxTileWidth, width - px0);
      tileCount += 1;

      const tileWorld: Rect = {
        x: worldBounds.x + px0 / effectiveScale,
        y: worldBounds.y + py0 / effectiveScale,
        width: tw / effectiveScale,
        height: bh / effectiveScale,
      };

      const tileRgba = opts.rasterizeTile({
        worldRect: tileWorld,
        pixelX: px0,
        pixelY: py0,
        pixelWidth: tw,
        pixelHeight: bh,
        scale: effectiveScale,
      });

      if (tileRgba.length < tw * bh * 4) {
        throw new Error(
          `E_EXPORT_TILE_SIZE: Tile (${px0},${py0}) returned ${tileRgba.length} bytes, expected ${tw * bh * 4}`
        );
      }

      if (tw === width) {
        currentBandBuffer.set(tileRgba.subarray(0, neededBytes), 0);
      } else {
        for (let row = 0; row < bh; row++) {
          const srcStart = row * tw * 4;
          const dstStart = (row * width + px0) * 4;
          currentBandBuffer.set(tileRgba.subarray(srcStart, srcStart + tw * 4), dstStart);
        }
      }
    }
  };

  const png = encodeScanlinesToPng({
    width,
    height,
    dpi,
    maxTotalPixels: opts.maxTotalPixels,
    idatChunkTargetBytes: opts.idatChunkTargetBytes,
    softwareTag: opts.softwareTag ?? `Kaiyang Tiled PNG Exporter (${dpi} DPI)`,
    getScanlineRgba: (y) => {
      ensureBandRasterized(y);
      const localY = y - currentBandIndex * bandHeight;
      if (localY < 0 || localY >= currentBandHeight) {
        throw new Error(`E_EXPORT_BAND_BOUNDS: Scanline ${y} out of band bounds`);
      }
      const rowOffset = localY * width * 4;
      return currentBandBuffer.subarray(rowOffset, rowOffset + width * 4);
    },
  });

  // 释放条带缓存引用
  currentBandBuffer = new Uint8Array(0);

  return {
    png,
    plan,
    bandCount,
    tileCount,
  };
}
