import { buildSdfGlyphAtlas, type SdfGlyphAtlas } from './glyph-atlas';
import { PaletteSlot } from './themes';

export const NODE_W = 160;
export const NODE_H = 64;

export interface ZoneBox {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BenchDataset {
  nodeCount: number;
  edgeCount: number;
  worldBounds: { minX: number; minY: number; maxX: number; maxY: number };
  zones: ZoneBox[];
  /** Node centers: [x0, y0, x1, y1, ...] */
  nodePos: Float32Array;
  /** 0=normal, 1=warning, 2=critical */
  nodeSeverity: Uint8Array;
  /** 0..100 */
  nodeCpu: Uint8Array;
  nodeAlarmCount: Uint8Array;
  nodeLabels: string[];
  nodeIps: string[];
  /**
   * 紧凑 SDF 形状实例流（每节点拆解为 4 个 SDF 图元：背板、指标轨道、指标条、告警徽章）
   * 每实例 10 float (40 B): [x, y, w, h, radius, strokeW, fillSlot, strokeSlot, shapeKind, lodTier]
   * shapeKind: 0=roundRect, 1=circle
   */
  shapeInstances: Float32Array;
  shapeCount: number;
  /**
   * 参数化二次贝塞尔曲线边实例流
   * 每边 9 float (36 B): [p0x, p0y, p1x, p1y, p2x, p2y, width, colorSlot, isParallel]
   */
  edgeInstances: Float32Array;
  edgeSource: Uint32Array;
  edgeTarget: Uint32Array;
  /**
   * 第三条 GPU 批处理流：SDF 汉字/ASCII 字形实例流
   * 每字形 10 float (40 B): [cx, cy, w, h, u0, v0, u1, v1, colorSlot, lodTier]
   */
  glyphAtlas: SdfGlyphAtlas;
  glyphInstances: Float32Array;
  glyphCount: number;
  /** 均匀网格空间索引（用于视口裁剪与 POC-R3 10万次拾取） */
  grid: SpatialGrid;
}

export interface SpatialGrid {
  cellSize: number;
  cols: number;
  rows: number;
  minX: number;
  minY: number;
  nodeBuckets: Int32Array[];
  edgeBuckets: Int32Array[];
}

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PREFIXES = ['核心交换', '汇聚路由', '边界防护', '业务节点', '存储网关', '安全探针', '负载均衡', '接入网关'];

export function generateBenchDataset(nodeCount: number, seed = 2026): BenchDataset {
  const rand = mulberry32(seed);
  const edgeCount = nodeCount;
  const zoneCols = 4;
  const zoneRows = 4;
  const zoneTotal = zoneCols * zoneRows;
  const perZone = Math.ceil(nodeCount / zoneTotal);
  const innerCols = Math.ceil(Math.sqrt(perZone));
  const innerRows = Math.ceil(perZone / innerCols);

  const cellW = NODE_W + 44;
  const cellH = NODE_H + 40;
  const pad = 48;
  const zoneGap = 120;
  const zoneW = innerCols * cellW + pad * 2;
  const zoneH = innerRows * cellH + pad * 2;

  const zones: ZoneBox[] = [];
  for (let zr = 0; zr < zoneRows; zr++) {
    for (let zc = 0; zc < zoneCols; zc++) {
      const idx = zr * zoneCols + zc;
      zones.push({
        id: `zone-${idx}`,
        label: `10.${10 + idx}.0.0/16 · 分区 ${idx + 1}`,
        x: zc * (zoneW + zoneGap),
        y: zr * (zoneH + zoneGap),
        w: zoneW,
        h: zoneH,
      });
    }
  }

  const nodePos = new Float32Array(nodeCount * 2);
  const nodeSeverity = new Uint8Array(nodeCount);
  const nodeCpu = new Uint8Array(nodeCount);
  const nodeAlarmCount = new Uint8Array(nodeCount);
  const nodeLabels: string[] = new Array(nodeCount);
  const nodeIps: string[] = new Array(nodeCount);

  // 每节点 4 个 SDF 图元（背板 + 指标轨道 + 指标填充条 + 状态徽章）+ 16 个分区底框
  const shapeCount = zones.length + nodeCount * 4;
  const shapeInstances = new Float32Array(shapeCount * 10);
  let sPtr = 0;

  // 先写入分区底框（Z 序最底）
  for (const z of zones) {
    shapeInstances[sPtr++] = z.x + z.w * 0.5;
    shapeInstances[sPtr++] = z.y + z.h * 0.5;
    shapeInstances[sPtr++] = z.w;
    shapeInstances[sPtr++] = z.h;
    shapeInstances[sPtr++] = 12;
    shapeInstances[sPtr++] = 2;
    shapeInstances[sPtr++] = PaletteSlot.ZoneBg;
    shapeInstances[sPtr++] = PaletteSlot.ZoneBorder;
    shapeInstances[sPtr++] = 0; // roundRect
    shapeInstances[sPtr++] = 0; // visible at all LODs
  }

  for (let i = 0; i < nodeCount; i++) {
    const zIdx = i % zoneTotal;
    const localIdx = Math.floor(i / zoneTotal);
    const lr = Math.floor(localIdx / innerCols);
    const lc = localIdx % innerCols;
    const z = zones[zIdx]!;

    const cx = z.x + pad + lc * cellW + NODE_W * 0.5 + (rand() - 0.5) * 14;
    const cy = z.y + pad + lr * cellH + NODE_H * 0.5 + (rand() - 0.5) * 10;
    nodePos[i * 2] = cx;
    nodePos[i * 2 + 1] = cy;

    const r = rand();
    const sev = r > 0.92 ? 2 : r > 0.78 ? 1 : 0;
    const cpu = Math.floor(10 + rand() * 88);
    nodeSeverity[i] = sev;
    nodeCpu[i] = cpu;
    nodeAlarmCount[i] = sev === 2 ? 1 + Math.floor(rand() * 5) : 0;
    nodeLabels[i] = `${PREFIXES[i % PREFIXES.length]}-${String(i).padStart(4, '0')}`;
    nodeIps[i] = `10.${10 + zIdx}.${Math.floor(localIdx / 250)}.${(localIdx % 250) + 1}`;

    const borderSlot =
      sev === 2 ? PaletteSlot.NodeBorderCritical : sev === 1 ? PaletteSlot.NodeBorderWarning : PaletteSlot.NodeBorderNormal;
    const cpuSlot =
      cpu > 80 ? PaletteSlot.MetricFillCrit : cpu > 60 ? PaletteSlot.MetricFillWarn : PaletteSlot.MetricFillOk;

    // 1. 卡片背板 (LOD 0+)
    shapeInstances[sPtr++] = cx;
    shapeInstances[sPtr++] = cy;
    shapeInstances[sPtr++] = NODE_W;
    shapeInstances[sPtr++] = NODE_H;
    shapeInstances[sPtr++] = 8;
    shapeInstances[sPtr++] = sev === 2 ? 2.5 : 1.5;
    shapeInstances[sPtr++] = PaletteSlot.NodeSurface;
    shapeInstances[sPtr++] = borderSlot;
    shapeInstances[sPtr++] = 0;
    shapeInstances[sPtr++] = 0;

    // 2. CPU 指标轨道 (LOD 2+)
    const trackW = NODE_W - 20;
    const trackY = cy + NODE_H * 0.5 - 11;
    shapeInstances[sPtr++] = cx;
    shapeInstances[sPtr++] = trackY;
    shapeInstances[sPtr++] = trackW;
    shapeInstances[sPtr++] = 5;
    shapeInstances[sPtr++] = 2.5;
    shapeInstances[sPtr++] = 0;
    shapeInstances[sPtr++] = PaletteSlot.MetricTrack;
    shapeInstances[sPtr++] = PaletteSlot.MetricTrack;
    shapeInstances[sPtr++] = 0;
    shapeInstances[sPtr++] = 2;

    // 3. CPU 指标填充条 (LOD 2+)
    const fillW = Math.max(4, (trackW * cpu) / 100);
    shapeInstances[sPtr++] = cx - trackW * 0.5 + fillW * 0.5;
    shapeInstances[sPtr++] = trackY;
    shapeInstances[sPtr++] = fillW;
    shapeInstances[sPtr++] = 5;
    shapeInstances[sPtr++] = 2.5;
    shapeInstances[sPtr++] = 0;
    shapeInstances[sPtr++] = cpuSlot;
    shapeInstances[sPtr++] = cpuSlot;
    shapeInstances[sPtr++] = 0;
    shapeInstances[sPtr++] = 2;

    // 4. 告警徽章 / 图标圆点 (LOD 1+)
    shapeInstances[sPtr++] = cx + NODE_W * 0.5 - 10;
    shapeInstances[sPtr++] = cy - NODE_H * 0.5 + 10;
    shapeInstances[sPtr++] = sev === 2 ? 12 : 8;
    shapeInstances[sPtr++] = sev === 2 ? 12 : 8;
    shapeInstances[sPtr++] = 6;
    shapeInstances[sPtr++] = 0;
    shapeInstances[sPtr++] = sev === 2 ? PaletteSlot.BadgeCrit : borderSlot;
    shapeInstances[sPtr++] = PaletteSlot.NodeSurface;
    shapeInstances[sPtr++] = 1; // circle
    shapeInstances[sPtr++] = 1;
  }

  // 生成 10,000 条边（30% 为 2~4 重平行曲线边，使用阶段 3 §3.1 的 2x 弓高校准公式）
  const edgeSource = new Uint32Array(edgeCount);
  const edgeTarget = new Uint32Array(edgeCount);
  const edgeInstances = new Float32Array(edgeCount * 9);
  const pairGroups = new Map<string, number[]>();

  let eIdx = 0;
  const parallelTargetCount = Math.floor(edgeCount * 0.3);
  while (eIdx < edgeCount) {
    const u = Math.floor(rand() * nodeCount);
    // 优先连接同分区或相邻节点，贴近真实网络拓扑局部性
    const offset = Math.max(1, Math.floor((rand() - 0.5) * 48));
    let v = (u + offset + nodeCount) % nodeCount;
    if (v === u) v = (u + 1) % nodeCount;

    const multiplicity = eIdx < parallelTargetCount ? 2 + Math.floor(rand() * 3) : 1;
    for (let k = 0; k < multiplicity && eIdx < edgeCount; k++) {
      const s = k % 2 === 0 ? u : v;
      const t = k % 2 === 0 ? v : u;
      edgeSource[eIdx] = s;
      edgeTarget[eIdx] = t;
      const key = s < t ? `${s}|${t}` : `${t}|${s}`;
      let list = pairGroups.get(key);
      if (!list) {
        list = [];
        pairGroups.set(key, list);
      }
      list.push(eIdx);
      eIdx++;
    }
  }

  const PARALLEL_GAP = 24;
  for (const [, list] of pairGroups) {
    const m = list.length;
    for (let i = 0; i < m; i++) {
      const idx = list[i]!;
      const s = edgeSource[idx]!;
      const t = edgeTarget[idx]!;
      const sx = nodePos[s * 2]!;
      const sy = nodePos[s * 2 + 1]!;
      const tx = nodePos[t * 2]!;
      const ty = nodePos[t * 2 + 1]!;

      // 规范方向（小 ID -> 大 ID）以保证双向平行边严格分离
      const cSx = s < t ? sx : tx;
      const cSy = s < t ? sy : ty;
      const cTx = s < t ? tx : sx;
      const cTy = s < t ? ty : sy;
      const dx = cTx - cSx;
      const dy = cTy - cSy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      // 阶段 3 §3.1：控制点偏移 = 2 * 目标中点弓高
      const apexOffset = (i - (m - 1) / 2) * PARALLEL_GAP;
      const pcx = (sx + tx) * 0.5 + 2 * apexOffset * nx;
      const pcy = (sy + ty) * 0.5 + 2 * apexOffset * ny;

      const isCrit = nodeSeverity[s] === 2 || nodeSeverity[t] === 2;
      const colorSlot = isCrit
        ? PaletteSlot.EdgeCrit
        : m > 1
          ? PaletteSlot.EdgeParallel
          : PaletteSlot.EdgeDefault;

      const base = idx * 9;
      edgeInstances[base] = sx;
      edgeInstances[base + 1] = sy;
      edgeInstances[base + 2] = pcx;
      edgeInstances[base + 3] = pcy;
      edgeInstances[base + 4] = tx;
      edgeInstances[base + 5] = ty;
      edgeInstances[base + 6] = isCrit ? 2.2 : 1.5;
      edgeInstances[base + 7] = colorSlot;
      edgeInstances[base + 8] = m > 1 ? 1 : 0;
    }
  }

  const worldBounds = {
    minX: -100,
    minY: -100,
    maxX: zoneCols * (zoneW + zoneGap) + 100,
    maxY: zoneRows * (zoneH + zoneGap) + 100,
  };

  const grid = buildSpatialGrid(worldBounds, nodePos, edgeInstances, nodeCount, edgeCount);
  const { glyphAtlas, glyphInstances, glyphCount } = buildGlyphStream(
    zones,
    nodePos,
    nodeLabels,
    nodeIps,
    nodeCount
  );

  return {
    nodeCount,
    edgeCount,
    worldBounds,
    zones,
    nodePos,
    nodeSeverity,
    nodeCpu,
    nodeAlarmCount,
    nodeLabels,
    nodeIps,
    shapeInstances,
    shapeCount,
    edgeInstances,
    edgeSource,
    edgeTarget,
    glyphAtlas,
    glyphInstances,
    glyphCount,
    grid,
  };
}

function buildGlyphStream(
  zones: ZoneBox[],
  nodePos: Float32Array,
  nodeLabels: string[],
  nodeIps: string[],
  nodeCount: number
): { glyphAtlas: SdfGlyphAtlas; glyphInstances: Float32Array; glyphCount: number } {
  const uniqueChars = new Set<string>();
  for (const z of zones) {
    for (const ch of z.label) uniqueChars.add(ch);
  }
  for (let i = 0; i < nodeCount; i++) {
    for (const ch of nodeLabels[i]!) uniqueChars.add(ch);
    for (const ch of nodeIps[i]!) uniqueChars.add(ch);
  }

  const glyphAtlas = buildSdfGlyphAtlas(uniqueChars);
  let totalChars = 0;
  for (const z of zones) totalChars += z.label.length;
  for (let i = 0; i < nodeCount; i++) {
    totalChars += nodeLabels[i]!.length + nodeIps[i]!.length;
  }

  const buf = new Float32Array(totalChars * 10);
  let ptr = 0;

  const layoutLine = (
    text: string,
    startX: number,
    baselineY: number,
    fontSizeWu: number,
    maxWidthWu: number,
    colorSlot: number,
    lodTier: number
  ) => {
    let cursorX = startX;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      if (ch === ' ') {
        cursorX += fontSizeWu * 0.35;
        continue;
      }
      const g = glyphAtlas.glyphs.get(ch);
      if (!g) continue;
      const adv = g.advanceEm * fontSizeWu;
      if (cursorX + adv - startX > maxWidthWu) break;

      const w = g.wEm * fontSizeWu;
      const h = g.hEm * fontSizeWu;
      buf[ptr++] = cursorX + w * 0.42;
      buf[ptr++] = baselineY;
      buf[ptr++] = w;
      buf[ptr++] = h;
      buf[ptr++] = g.u0;
      buf[ptr++] = g.v0;
      buf[ptr++] = g.u1;
      buf[ptr++] = g.v1;
      buf[ptr++] = colorSlot;
      buf[ptr++] = lodTier;
      cursorX += adv;
    }
  };

  // 分区标题（LOD 1+ 可见）
  for (const z of zones) {
    layoutLine(z.label, z.x + 18, z.y + 22, 18, z.w - 36, PaletteSlot.TextPrimary, 1);
  }

  // 节点两行文字：第 1 行中文主标题（LOD 2+），第 2 行管理 IP（LOD 3）
  for (let i = 0; i < nodeCount; i++) {
    const cx = nodePos[i * 2]!;
    const cy = nodePos[i * 2 + 1]!;
    const leftX = cx - NODE_W * 0.5 + 12;
    const maxW = NODE_W - 28;
    layoutLine(nodeLabels[i]!, leftX, cy - 11, 12.5, maxW, PaletteSlot.TextPrimary, 2);
    layoutLine(nodeIps[i]!, leftX, cy + 7, 11, maxW, PaletteSlot.TextSecondary, 3);
  }

  const glyphCount = ptr / 10;
  return {
    glyphAtlas,
    glyphInstances: buf.subarray(0, ptr),
    glyphCount,
  };
}

function buildSpatialGrid(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  nodePos: Float32Array,
  edgeInstances: Float32Array,
  nodeCount: number,
  edgeCount: number
): SpatialGrid {
  const cellSize = 320;
  const cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cellSize));
  const rows = Math.max(1, Math.ceil((bounds.maxY - bounds.minY) / cellSize));
  const total = cols * rows;
  const tmpNodes: number[][] = Array.from({ length: total }, () => []);
  const tmpEdges: number[][] = Array.from({ length: total }, () => []);

  const halfW = NODE_W * 0.5;
  const halfH = NODE_H * 0.5;
  for (let i = 0; i < nodeCount; i++) {
    const cx = nodePos[i * 2]!;
    const cy = nodePos[i * 2 + 1]!;
    const c0 = Math.max(0, Math.floor((cx - halfW - bounds.minX) / cellSize));
    const c1 = Math.min(cols - 1, Math.floor((cx + halfW - bounds.minX) / cellSize));
    const r0 = Math.max(0, Math.floor((cy - halfH - bounds.minY) / cellSize));
    const r1 = Math.min(rows - 1, Math.floor((cy + halfH - bounds.minY) / cellSize));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) tmpNodes[r * cols + c]!.push(i);
    }
  }

  for (let i = 0; i < edgeCount; i++) {
    const b = i * 9;
    const minX = Math.min(edgeInstances[b]!, edgeInstances[b + 2]!, edgeInstances[b + 4]!);
    const maxX = Math.max(edgeInstances[b]!, edgeInstances[b + 2]!, edgeInstances[b + 4]!);
    const minY = Math.min(edgeInstances[b + 1]!, edgeInstances[b + 3]!, edgeInstances[b + 5]!);
    const maxY = Math.max(edgeInstances[b + 1]!, edgeInstances[b + 3]!, edgeInstances[b + 5]!);
    const c0 = Math.max(0, Math.floor((minX - bounds.minX) / cellSize));
    const c1 = Math.min(cols - 1, Math.floor((maxX - bounds.minX) / cellSize));
    const r0 = Math.max(0, Math.floor((minY - bounds.minY) / cellSize));
    const r1 = Math.min(rows - 1, Math.floor((maxY - bounds.minY) / cellSize));
    // 防止极端超长边污染全表
    if ((c1 - c0 + 1) * (r1 - r0 + 1) > 64) continue;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) tmpEdges[r * cols + c]!.push(i);
    }
  }

  return {
    cellSize,
    cols,
    rows,
    minX: bounds.minX,
    minY: bounds.minY,
    nodeBuckets: tmpNodes.map(a => Int32Array.from(a)),
    edgeBuckets: tmpEdges.map(a => Int32Array.from(a)),
  };
}

/** POC-R3: CPU 精确拾取（节点 round-rect + 二次贝塞尔 8 等分定界 + 2 步牛顿精化） */
export function hitTestDataset(
  ds: BenchDataset,
  wx: number,
  wy: number,
  zoom: number
): { kind: 'node' | 'edge' | 'canvas'; index: number } {
  const { grid, nodePos, edgeInstances } = ds;
  const col = Math.floor((wx - grid.minX) / grid.cellSize);
  const row = Math.floor((wy - grid.minY) / grid.cellSize);
  if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) {
    return { kind: 'canvas', index: -1 };
  }
  const bucketIdx = row * grid.cols + col;

  // 1. 节点精确拾取
  const nodes = grid.nodeBuckets[bucketIdx]!;
  const hw = NODE_W * 0.5;
  const hh = NODE_H * 0.5;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const idx = nodes[i]!;
    if (Math.abs(wx - nodePos[idx * 2]!) <= hw && Math.abs(wy - nodePos[idx * 2 + 1]!) <= hh) {
      return { kind: 'node', index: idx };
    }
  }

  // 2. 二次贝塞尔边精确距离拾取（INV-HIT-03: 最小 4 CSS px 容差）
  const tol = Math.max(2, 4 / zoom);
  const tolSq = tol * tol;
  const edges = grid.edgeBuckets[bucketIdx]!;
  for (let i = edges.length - 1; i >= 0; i--) {
    const idx = edges[i]!;
    const b = idx * 9;
    if (
      distSqToQuadBezier(
        wx,
        wy,
        edgeInstances[b]!,
        edgeInstances[b + 1]!,
        edgeInstances[b + 2]!,
        edgeInstances[b + 3]!,
        edgeInstances[b + 4]!,
        edgeInstances[b + 5]!
      ) <= tolSq
    ) {
      return { kind: 'edge', index: idx };
    }
  }
  return { kind: 'canvas', index: -1 };
}

function distSqToQuadBezier(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  let bestT = 0;
  let bestD = Infinity;
  // 8 等分粗采样定界
  for (let k = 0; k <= 8; k++) {
    const t = k * 0.125;
    const mt = 1 - t;
    const bx = mt * mt * x0 + 2 * mt * t * x1 + t * t * x2;
    const by = mt * mt * y0 + 2 * mt * t * y1 + t * t * y2;
    const d = (bx - px) * (bx - px) + (by - py) * (by - py);
    if (d < bestD) {
      bestD = d;
      bestT = t;
    }
  }
  // 2 步阻尼牛顿精化
  let t = bestT;
  const ax = x0 - 2 * x1 + x2;
  const ay = y0 - 2 * y1 + y2;
  const bx = 2 * (x1 - x0);
  const by = 2 * (y1 - y0);
  for (let iter = 0; iter < 2; iter++) {
    const mt = 1 - t;
    const qx = mt * mt * x0 + 2 * mt * t * x1 + t * t * x2 - px;
    const qy = mt * mt * y0 + 2 * mt * t * y1 + t * t * y2 - py;
    const dx = 2 * ax * t + bx;
    const dy = 2 * ay * t + by;
    const num = qx * dx + qy * dy;
    const den = dx * dx + dy * dy + 2 * (qx * ax + qy * ay);
    if (Math.abs(den) > 1e-6) t = Math.max(0, Math.min(1, t - num / den));
    const mt2 = 1 - t;
    const fx = mt2 * mt2 * x0 + 2 * mt2 * t * x1 + t * t * x2 - px;
    const fy = mt2 * mt2 * y0 + 2 * mt2 * t * y1 + t * t * y2 - py;
    const d = fx * fx + fy * fy;
    if (d < bestD) bestD = d;
  }
  return bestD;
}
