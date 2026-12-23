/**
 * 动态单通道 R8 SDF 字形图集构建器（Chrome 90+ 兼容，零外部依赖）
 * 采用 Felzenszwalb & Huttenlocher 2012 线性时间 O(W*H) 二维欧氏距离变换（与 tiny-sdf 同源算法），
 * 图集仅存储距离场覆盖率（无颜色），配合调色板纹理实现换肤零重绘（INV-THEME-02）。
 */

export interface GlyphMetric {
  /** 图集归一化纹理坐标 [u0, v0, u1, v1] */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** 字形绘制宽高（相对 1em 的归一化比例） */
  wEm: number;
  hEm: number;
  /** 字形水平步进宽度（相对 1em） */
  advanceEm: number;
}

export interface SdfGlyphAtlas {
  readonly width: number;
  readonly height: number;
  /** 单通道 R8 距离场像素 (0..255, 192 = 轮廓边界) */
  readonly data: Uint8Array;
  readonly glyphs: ReadonlyMap<string, GlyphMetric>;
  readonly buildMs: number;
}

const INF = 1e20;

/** 一维平方欧氏距离变换 Felzenszwalb & Huttenlocher O(n) */
function edt1d(
  grid: Float64Array,
  offset: number,
  stride: number,
  length: number,
  f: Float64Array,
  v: Int32Array,
  z: Float64Array
): void {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 0; q < length; q++) f[q] = grid[offset + q * stride]!;

  let k = 0;
  for (let q = 1; q < length; q++) {
    let s = 0;
    do {
      const r = v[k]!;
      s = (f[q]! + q * q - (f[r]! + r * r)) / (2 * q - 2 * r);
    } while (s <= z[k]! && --k >= 0);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }

  k = 0;
  for (let q = 0; q < length; q++) {
    while (z[k + 1]! < q) k++;
    const r = v[k]!;
    const dx = q - r;
    grid[offset + q * stride] = f[r]! + dx * dx;
  }
}

function edt2d(
  grid: Float64Array,
  width: number,
  height: number,
  f: Float64Array,
  v: Int32Array,
  z: Float64Array
): void {
  for (let x = 0; x < width; x++) edt1d(grid, x, width, height, f, v, z);
  for (let y = 0; y < height; y++) edt1d(grid, y * width, 1, width, f, v, z);
  for (let i = 0; i < width * height; i++) grid[i] = Math.sqrt(grid[i]!);
}

export function buildSdfGlyphAtlas(charset: Iterable<string>): SdfGlyphAtlas {
  const t0 = performance.now();
  const atlasW = 2048;
  const atlasH = 2048;
  const fontSize = 24;
  const buffer = 4;
  const radius = 6;
  const cutoff = 0.25;
  const cellMax = fontSize + buffer * 2 + 4;

  const scratch = document.createElement('canvas');
  scratch.width = cellMax;
  scratch.height = cellMax;
  const ctx = scratch.getContext('2d', { willReadFrequently: true })!;
  ctx.font = `600 ${fontSize}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#000';

  const maxDim = cellMax;
  const gridOuter = new Float64Array(maxDim * maxDim);
  const gridInner = new Float64Array(maxDim * maxDim);
  const f = new Float64Array(maxDim);
  const z = new Float64Array(maxDim + 1);
  const v = new Int32Array(maxDim);

  const atlasData = new Uint8Array(atlasW * atlasH);
  const glyphs = new Map<string, GlyphMetric>();

  let penX = 2;
  let penY = 2;
  let rowH = 0;

  for (const ch of charset) {
    if (glyphs.has(ch) || ch === ' ') continue;
    const m = ctx.measureText(ch);
    const advPx = Math.max(6, Math.ceil(m.width));
    const gw = Math.min(cellMax, advPx + buffer * 2);
    const gh = Math.min(cellMax, fontSize + buffer * 2 + 2);

    if (penX + gw + 2 > atlasW) {
      penX = 2;
      penY += rowH + 2;
      rowH = 0;
    }
    if (penY + gh + 2 > atlasH) break; // 单页满保护

    ctx.clearRect(0, 0, gw, gh);
    ctx.fillText(ch, buffer, buffer + fontSize * 0.84);
    const imgData = ctx.getImageData(0, 0, gw, gh).data;

    const len = gw * gh;
    for (let i = 0; i < len; i++) {
      const a = imgData[i * 4 + 3]! / 255;
      if (a === 1) {
        gridOuter[i] = 0;
        gridInner[i] = INF;
      } else if (a === 0) {
        gridOuter[i] = INF;
        gridInner[i] = 0;
      } else {
        const d = 0.5 - a;
        gridOuter[i] = d > 0 ? d * d : 0;
        gridInner[i] = d < 0 ? d * d : 0;
      }
    }

    edt2d(gridOuter, gw, gh, f, v, z);
    edt2d(gridInner, gw, gh, f, v, z);

    for (let y = 0; y < gh; y++) {
      const dstRow = (penY + y) * atlasW + penX;
      const srcRow = y * gw;
      for (let x = 0; x < gw; x++) {
        const idx = srcRow + x;
        const dist = gridOuter[idx]! - gridInner[idx]!;
        const s = Math.max(0, Math.min(1, 1 - cutoff - dist / radius));
        atlasData[dstRow + x] = Math.round(s * 255);
      }
    }

    glyphs.set(ch, {
      u0: penX / atlasW,
      v0: penY / atlasH,
      u1: (penX + gw) / atlasW,
      v1: (penY + gh) / atlasH,
      wEm: gw / fontSize,
      hEm: gh / fontSize,
      advanceEm: advPx / fontSize,
    });

    penX += gw + 2;
    if (gh > rowH) rowH = gh;
  }

  return {
    width: atlasW,
    height: atlasH,
    data: atlasData,
    glyphs,
    buildMs: performance.now() - t0,
  };
}
