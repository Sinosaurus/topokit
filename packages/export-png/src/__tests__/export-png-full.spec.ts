import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_TOTAL_PIXELS,
  dpiToPixelsPerMeter,
  encodeRgbaToPng,
  encodeScanlinesToPng,
  exportTiledTopologyToPng,
  MAX_PNG_DIMENSION,
  planFullGraphExportBounds,
} from '../index';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

interface ParsedChunk {
  type: string;
  data: Uint8Array;
  crcValid: boolean;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function parsePngChunks(png: Uint8Array): ParsedChunk[] {
  expect(Array.from(png.subarray(0, 8))).toEqual(PNG_SIG);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: ParsedChunk[] = [];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const len = view.getUint32(offset, false);
    const typeBytes = png.subarray(offset + 4, offset + 8);
    const type = String.fromCharCode(typeBytes[0]!, typeBytes[1]!, typeBytes[2]!, typeBytes[3]!);
    const data = png.subarray(offset + 8, offset + 8 + len);
    const storedCrc = view.getUint32(offset + 8 + len, false);
    let c = 0xffffffff;
    for (let i = 0; i < typeBytes.length; i++) c = CRC_TABLE[(c ^ typeBytes[i]!) & 0xff]! ^ (c >>> 8);
    for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
    const computedCrc = (c ^ 0xffffffff) >>> 0;
    chunks.push({ type, data, crcValid: storedCrc === computedCrc });
    offset += 12 + len;
    if (type === 'IEND') break;
  }
  expect(offset).toBe(png.length);
  return chunks;
}

function inflateStoredZlib(chunks: ParsedChunk[]): Uint8Array {
  const idats = chunks.filter((c) => c.type === 'IDAT').map((c) => c.data);
  const total = idats.reduce((s, a) => s + a.length, 0);
  const z = new Uint8Array(total);
  let pos = 0;
  for (const part of idats) {
    z.set(part, pos);
    pos += part.length;
  }
  expect(((z[0]! << 8) | z[1]!) % 31).toBe(0);
  let cursor = 2;
  const blocks: Uint8Array[] = [];
  let done = false;
  while (!done) {
    const hdr = z[cursor]!;
    done = (hdr & 1) === 1;
    const len = z[cursor + 1]! | (z[cursor + 2]! << 8);
    const nlen = z[cursor + 3]! | (z[cursor + 4]! << 8);
    expect((len ^ nlen) & 0xffff).toBe(0xffff);
    cursor += 5;
    blocks.push(z.subarray(cursor, cursor + len));
    cursor += len;
  }
  const rawLen = blocks.reduce((s, b) => s + b.length, 0);
  const raw = new Uint8Array(rawLen);
  let w = 0;
  let a = 1;
  let b = 0;
  for (const blk of blocks) {
    raw.set(blk, w);
    w += blk.length;
    for (let i = 0; i < blk.length; i++) {
      a = (a + blk[i]!) % 65521;
      b = (b + a) % 65521;
    }
  }
  const expectedAdler = new DataView(z.buffer, z.byteOffset + cursor, 4).getUint32(0, false);
  expect(((b << 16) | a) >>> 0).toBe(expectedAdler);
  return raw;
}

describe('export-png comprehensive unit suite', () => {
  it('writes valid PNG signature, IHDR, pHYs, tEXt, IDAT, IEND chunks with verified CRCs', () => {
    const rgba = new Uint8Array([10, 20, 30, 255, 40, 50, 60, 128, 70, 80, 90, 200, 100, 110, 120, 255]);
    const png = encodeRgbaToPng(2, 2, rgba, { dpi: 192, softwareTag: 'TestExporter' });
    const chunks = parsePngChunks(png);

    expect(chunks.every((c) => c.crcValid)).toBe(true);
    expect(chunks[0]!.type).toBe('IHDR');
    const ihdr = new DataView(chunks[0]!.data.buffer, chunks[0]!.data.byteOffset, 13);
    expect(ihdr.getUint32(0, false)).toBe(2);
    expect(ihdr.getUint32(4, false)).toBe(2);
    expect(chunks[0]!.data[8]).toBe(8); // bit depth
    expect(chunks[0]!.data[9]).toBe(6); // RGBA

    expect(chunks[1]!.type).toBe('pHYs');
    const phys = new DataView(chunks[1]!.data.buffer, chunks[1]!.data.byteOffset, 9);
    expect(phys.getUint32(0, false)).toBe(dpiToPixelsPerMeter(192));
    expect(phys.getUint32(4, false)).toBe(dpiToPixelsPerMeter(192));
    expect(chunks[1]!.data[8]).toBe(1);

    expect(chunks[2]!.type).toBe('tEXt');
    expect(Array.from(chunks[2]!.data, (b) => String.fromCharCode(b)).join('')).toBe('Software\0TestExporter');
    expect(chunks[chunks.length - 1]!.type).toBe('IEND');
    expect(chunks[chunks.length - 1]!.data.length).toBe(0);
  });

  it('rejects 0, -1, NaN, Infinity, oversized dimension, oversized pixel budget, and short rows', () => {
    const dummy = () => new Uint8Array(16);
    for (const [w, h] of [
      [0, 10],
      [10, 0],
      [-1, 10],
      [10, -5],
      [NaN, 10],
      [10, NaN],
      [Infinity, 10],
      [10, -Infinity],
      [0.5, 10],
    ] as const) {
      expect(() => encodeScanlinesToPng({ width: w, height: h, getScanlineRgba: dummy })).toThrow(
        /E_EXPORT_INVALID_SIZE/
      );
    }

    expect(() =>
      encodeScanlinesToPng({ width: MAX_PNG_DIMENSION + 1, height: 1, getScanlineRgba: () => new Uint8Array(0) })
    ).toThrow(/E_EXPORT_OVERSIZE/);
    expect(() =>
      encodeScanlinesToPng({ width: 1, height: MAX_PNG_DIMENSION + 1, getScanlineRgba: () => new Uint8Array(0) })
    ).toThrow(/E_EXPORT_OVERSIZE/);
    expect(() =>
      encodeScanlinesToPng({
        width: 100,
        height: 100,
        maxTotalPixels: 5000,
        getScanlineRgba: () => new Uint8Array(400),
      })
    ).toThrow(/E_EXPORT_OVERSIZE/);
    expect(() => encodeScanlinesToPng({ width: 4, height: 2, getScanlineRgba: () => new Uint8Array(8) })).toThrow(
      /E_EXPORT_ROW_STRIDE/
    );
    expect(DEFAULT_MAX_TOTAL_PIXELS).toBe(64 * 1024 * 1024);
  });

  it('handles 1x1 and odd dimensions (13x7) with exact pixel round-trip', () => {
    const onePx = new Uint8Array([255, 128, 64, 255]);
    const png1 = encodeRgbaToPng(1, 1, onePx);
    const chunks1 = parsePngChunks(png1);
    expect(chunks1.every((c) => c.crcValid)).toBe(true);
    const raw1 = inflateStoredZlib(chunks1);
    expect(Array.from(raw1)).toEqual([0, 255, 128, 64, 255]);

    const w = 13;
    const h = 7;
    const oddRgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        oddRgba[i] = x * 17;
        oddRgba[i + 1] = y * 31;
        oddRgba[i + 2] = (x ^ y) * 19;
        oddRgba[i + 3] = 255;
      }
    }
    const pngOdd = encodeRgbaToPng(w, h, oddRgba);
    const chunksOdd = parsePngChunks(pngOdd);
    expect(chunksOdd.every((c) => c.crcValid)).toBe(true);
    const rawOdd = inflateStoredZlib(chunksOdd);
    const stride = 1 + w * 4;
    expect(rawOdd.length).toBe(h * stride);
    for (let y = 0; y < h; y++) {
      expect(rawOdd[y * stride]).toBe(0);
      expect(Array.from(rawOdd.subarray(y * stride + 1, (y + 1) * stride))).toEqual(
        Array.from(oddRgba.subarray(y * w * 4, (y + 1) * w * 4))
      );
    }
  });

  it('planFullGraphExportBounds rejects invalid scales, handles non-positive worldBounds, and clamps to maxDimension/maxPixels', () => {
    for (const badScale of [NaN, Infinity, -Infinity, 0, -2]) {
      expect(() => planFullGraphExportBounds({ x: 0, y: 0, width: 100, height: 100 }, badScale)).toThrow(
        /E_EXPORT_INVALID_SCALE/
      );
    }

    const degenerate = planFullGraphExportBounds({ x: 10, y: 20, width: 0, height: -5 }, 2);
    expect(degenerate.width).toBe(2);
    expect(degenerate.height).toBe(2);
    expect(degenerate.clamped).toBe(false);

    const dimClamped = planFullGraphExportBounds({ x: 0, y: 0, width: 50000, height: 1000 }, 1, {
      maxDimension: 10000,
      clampOnOversize: true,
    });
    expect(dimClamped.clamped).toBe(true);
    expect(dimClamped.width).toBeLessThanOrEqual(10000);

    const pxClamped = planFullGraphExportBounds({ x: 0, y: 0, width: 4000, height: 4000 }, 3, {
      maxTotalPixels: 4_000_000,
      clampOnOversize: true,
    });
    expect(pxClamped.clamped).toBe(true);
    expect(pxClamped.width * pxClamped.height).toBeLessThanOrEqual(4_000_000 + 20_000);

    expect(() =>
      planFullGraphExportBounds({ x: 0, y: 0, width: 4000, height: 4000 }, 3, {
        maxTotalPixels: 4_000_000,
        clampOnOversize: false,
      })
    ).toThrow(/E_EXPORT_OVERSIZE/);
  });

  it('produces non-overlapping band/tile coverage, valid chunks, and deterministic bytes for identical input', () => {
    const seenTiles: Array<{ x: number; y: number; w: number; h: number }> = [];
    const runExport = (recordTiles: boolean) =>
      exportTiledTopologyToPng({
        worldBounds: { x: 10, y: 20, width: 150, height: 100 },
        scale: 1,
        bandHeight: 32,
        maxTileWidth: 64,
        softwareTag: 'DeterministicTest',
        rasterizeTile: (req) => {
          if (recordTiles) {
            seenTiles.push({ x: req.pixelX, y: req.pixelY, w: req.pixelWidth, h: req.pixelHeight });
          }
          const buf = new Uint8Array(req.pixelWidth * req.pixelHeight * 4);
          for (let y = 0; y < req.pixelHeight; y++) {
            for (let x = 0; x < req.pixelWidth; x++) {
              const i = (y * req.pixelWidth + x) * 4;
              buf[i] = (req.pixelX + x) & 0xff;
              buf[i + 1] = (req.pixelY + y) & 0xff;
              buf[i + 2] = 0x7f;
              buf[i + 3] = 255;
            }
          }
          return buf;
        },
      });

    const first = runExport(true);
    const second = runExport(false);

    // Non-overlapping full coverage of 150x100
    const coveredArea = seenTiles.reduce((s, t) => s + t.w * t.h, 0);
    expect(coveredArea).toBe(150 * 100);
    for (let i = 0; i < seenTiles.length; i++) {
      for (let j = i + 1; j < seenTiles.length; j++) {
        const a = seenTiles[i]!;
        const b = seenTiles[j]!;
        const overlapX = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
        const overlapY = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
        expect(overlapX * overlapY).toBe(0);
      }
    }

    expect(first.bandCount).toBe(Math.ceil(100 / 32));
    expect(first.tileCount).toBe(Math.ceil(100 / 32) * Math.ceil(150 / 64));

    const chunks = parsePngChunks(first.png);
    expect(chunks.every((c) => c.crcValid)).toBe(true);
    const raw = inflateStoredZlib(chunks);
    expect(raw.length).toBe(100 * (1 + 150 * 4));

    // Byte-for-byte determinism
    expect(first.png.length).toBe(second.png.length);
    let same = true;
    for (let i = 0; i < first.png.length; i++) {
      if (first.png[i] !== second.png[i]) {
        same = false;
        break;
      }
    }
    expect(same).toBe(true);

    // Rejects undersized tile buffer
    expect(() =>
      exportTiledTopologyToPng({
        worldBounds: { x: 0, y: 0, width: 100, height: 100 },
        scale: 1,
        rasterizeTile: () => new Uint8Array(4),
      })
    ).toThrow(/E_EXPORT_TILE_SIZE/);
  });
});
