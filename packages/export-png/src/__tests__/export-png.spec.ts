import { describe, expect, it } from 'vitest';
import {
  dpiToPixelsPerMeter,
  encodeRgbaToPng,
  encodeScanlinesToPng,
  exportTiledTopologyToPng,
  MAX_PNG_DIMENSION,
  planFullGraphExportBounds,
} from '@nova-cbb/topo-export-png';

function extractIdatBytes(png: Uint8Array): { idatCount: number; zlibStream: Uint8Array } {
  let offset = 8;
  const parts: Uint8Array[] = [];
  let idatCount = 0;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);

  while (offset + 12 <= png.length) {
    const len = view.getUint32(offset, false);
    const type = String.fromCharCode(
      png[offset + 4]!,
      png[offset + 5]!,
      png[offset + 6]!,
      png[offset + 7]!
    );
    if (type === 'IDAT') {
      idatCount += 1;
      parts.push(png.subarray(offset + 8, offset + 8 + len));
    }
    offset += 12 + len;
    if (type === 'IEND') break;
  }

  const total = parts.reduce((s, p) => s + p.length, 0);
  const merged = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    merged.set(p, pos);
    pos += p.length;
  }
  return { idatCount, zlibStream: merged };
}

function inflateStoredZlibStream(z: Uint8Array): Uint8Array {
  const cmf = z[0]!;
  const flg = z[1]!;
  expect(((cmf << 8) | flg) % 31).toBe(0);

  let pos = 2;
  const blocks: Uint8Array[] = [];
  let isFinal = false;

  while (!isFinal) {
    const hdr = z[pos]!;
    isFinal = (hdr & 0x01) === 1;
    expect((hdr >>> 1) & 0x03).toBe(0);
    const len = z[pos + 1]! | (z[pos + 2]! << 8);
    const nlen = z[pos + 3]! | (z[pos + 4]! << 8);
    expect((len ^ nlen) & 0xffff).toBe(0xffff);
    pos += 5;
    blocks.push(z.subarray(pos, pos + len));
    pos += len;
  }

  const total = blocks.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(total);
  let outOffset = 0;
  let a = 1;
  let b = 0;
  for (const blk of blocks) {
    out.set(blk, outOffset);
    outOffset += blk.length;
    for (let i = 0; i < blk.length; i++) {
      a = (a + blk[i]!) % 65521;
      b = (b + a) % 65521;
    }
  }

  const view = new DataView(z.buffer, z.byteOffset + pos, 4);
  const expectedAdler = view.getUint32(0, false);
  const actualAdler = ((b << 16) | a) >>> 0;
  expect(expectedAdler).toBe(actualAdler);
  return out;
}

describe('@nova-cbb/topo-export-png single-zlib-stream multi-IDAT encoder', () => {
  it('encodes multi-IDAT streaming scanlines into a valid RFC-1950 zlib PNG and rejects >32767px', () => {
    const w = 160;
    const h = 120;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = (i * 7) & 0xff;
      rgba[i + 1] = (i * 13) & 0xff;
      rgba[i + 2] = (i * 29) & 0xff;
      rgba[i + 3] = 255;
    }

    const png = encodeRgbaToPng(w, h, rgba, { idatChunkTargetBytes: 16384 });
    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    const { idatCount, zlibStream } = extractIdatBytes(png);
    expect(idatCount).toBeGreaterThanOrEqual(2);

    const rawScanlines = inflateStoredZlibStream(zlibStream);
    const stride = 1 + w * 4;
    expect(rawScanlines.length).toBe(h * stride);
    for (let y = 0; y < h; y++) {
      expect(rawScanlines[y * stride]).toBe(0);
      for (let x = 0; x < w * 4; x++) {
        if (rawScanlines[y * stride + 1 + x] !== rgba[y * w * 4 + x]) {
          throw new Error(`Pixel mismatch at row ${y}, byte ${x}`);
        }
      }
    }

    expect(() =>
      encodeScanlinesToPng({
        width: MAX_PNG_DIMENSION + 1,
        height: 100,
        getScanlineRgba: () => new Uint8Array((MAX_PNG_DIMENSION + 1) * 4),
      })
    ).toThrow(/E_EXPORT_OVERSIZE/);
  });

  it('tiles full-graph export into horizontal bands + column strips with pHYs DPI and auto-clamps oversize', () => {
    const clamped = planFullGraphExportBounds(
      { x: 0, y: 0, width: 20000, height: 10000 },
      4,
      { maxTotalPixels: 16 * 1024 * 1024, clampOnOversize: true }
    );
    expect(clamped.clamped).toBe(true);
    expect(clamped.width * clamped.height).toBeLessThanOrEqual(16 * 1024 * 1024 + 50000);

    expect(() =>
      planFullGraphExportBounds({ x: 0, y: 0, width: 20000, height: 10000 }, 4, {
        clampOnOversize: false,
      })
    ).toThrow(/E_EXPORT_OVERSIZE/);

    const res = exportTiledTopologyToPng({
      worldBounds: { x: 0, y: 0, width: 200, height: 100 },
      scale: 2,
      bandHeight: 64,
      maxTileWidth: 160,
      baseDpi: 72,
      rasterizeTile: req => {
        const buf = new Uint8Array(req.pixelWidth * req.pixelHeight * 4);
        for (let y = 0; y < req.pixelHeight; y++) {
          const gy = req.pixelY + y;
          for (let x = 0; x < req.pixelWidth; x++) {
            const gx = req.pixelX + x;
            const idx = (y * req.pixelWidth + x) * 4;
            buf[idx] = gx & 0xff;
            buf[idx + 1] = gy & 0xff;
            buf[idx + 2] = (gx + gy) & 0xff;
            buf[idx + 3] = 255;
          }
        }
        return buf;
      },
    });

    expect(res.plan.width).toBe(400);
    expect(res.plan.height).toBe(200);
    expect(res.plan.dpi).toBe(144);
    expect(res.bandCount).toBe(4);
    expect(res.tileCount).toBe(12);

    const view = new DataView(res.png.buffer, res.png.byteOffset, res.png.byteLength);
    let offset = 8;
    let foundPhys = false;
    while (offset + 12 <= res.png.length) {
      const len = view.getUint32(offset, false);
      const type = String.fromCharCode(
        res.png[offset + 4]!,
        res.png[offset + 5]!,
        res.png[offset + 6]!,
        res.png[offset + 7]!
      );
      if (type === 'pHYs') {
        foundPhys = true;
        expect(view.getUint32(offset + 8, false)).toBe(dpiToPixelsPerMeter(144));
        expect(view.getUint32(offset + 12, false)).toBe(dpiToPixelsPerMeter(144));
        expect(res.png[offset + 16]).toBe(1);
      }
      offset += 12 + len;
      if (type === 'IEND') break;
    }
    expect(foundPhys).toBe(true);

    const { zlibStream } = extractIdatBytes(res.png);
    const raw = inflateStoredZlibStream(zlibStream);
    const stride = 1 + 400 * 4;
    for (const [gx, gy] of [
      [0, 0],
      [159, 63],
      [160, 64],
      [399, 199],
    ] as const) {
      const off = gy * stride + 1 + gx * 4;
      expect(raw[off]).toBe(gx & 0xff);
      expect(raw[off + 1]).toBe(gy & 0xff);
      expect(raw[off + 2]).toBe((gx + gy) & 0xff);
      expect(raw[off + 3]).toBe(255);
    }
  });
});
