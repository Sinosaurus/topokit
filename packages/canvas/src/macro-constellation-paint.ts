import type { MacroClusterEntry } from './macro-constellation-model';

export function hexOrCssWithAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const trimmed = color.trim();
  if (trimmed.startsWith('#') && (trimmed.length === 7 || trimmed.length === 4)) {
    const hex =
      trimmed.length === 4
        ? `${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
        : trimmed.slice(1);
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
    }
  }
  return trimmed;
}

export function evalQuadPoint(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  t: number
): [number, number] {
  const inv = 1 - t;
  return [inv * inv * x0 + 2 * inv * t * cx + t * t * x2, inv * inv * y0 + 2 * inv * t * cy + t * t * y2];
}

export function computeArcControlPoint(
  x0: number,
  y0: number,
  x2: number,
  y2: number,
  gcx: number,
  gcy: number,
  bendStrength: number
): [number, number] {
  const mx = (x0 + x2) * 0.5;
  const my = (y0 + y2) * 0.5;
  const dx = x2 - x0;
  const dy = y2 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return [mx, my];
  // 垂直弦线方向微弧 + 轻量向全图中心收敛，避免直穿其它气泡造成视觉拥挤
  const nx = -dy / len;
  const ny = dx / len;
  const toCenterX = gcx - mx;
  const toCenterY = gcy - my;
  const side = nx * toCenterX + ny * toCenterY >= 0 ? 1 : -1;
  const offset = Math.min(72, len * 0.14) * bendStrength;
  return [
    mx + nx * side * offset * 0.65 + toCenterX * 0.1 * bendStrength,
    my + ny * side * offset * 0.65 + toCenterY * 0.1 * bendStrength,
  ];
}

const LIGHT_THEME_ACCENT_MAP: Record<string, string> = {
  '#38bdf8': '#0284C7',
  '#818cf8': '#4F46E5',
  '#34d399': '#059669',
  '#2dd4bf': '#0D9488',
  '#a78bfa': '#7C3AED',
  '#60a5fa': '#2563EB',
  '#f472b6': '#DB2777',
  '#fbbf24': '#D97706',
};

/** 浅色主题下自动加深暗色系高亮度强调色，确保光弧、健康环与边框在白底上锐利通透 */
export function adaptColorForTheme(color: string, isLightTheme: boolean): string {
  if (!isLightTheme) return color;
  const trimmed = color.trim();
  const mapped = LIGHT_THEME_ACCENT_MAP[trimmed.toLowerCase()];
  if (mapped) return mapped;
  if (trimmed.startsWith('#') && (trimmed.length === 7 || trimmed.length === 4)) {
    const hex =
      trimmed.length === 4
        ? `${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
        : trimmed.slice(1);
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum > 0.56) {
        const k = 0.68;
        const dr = Math.round(r * k);
        const dg = Math.round(g * k);
        const db = Math.round(b * k);
        return `rgb(${dr}, ${dg}, ${db})`;
      }
    }
  }
  return trimmed;
}

/** 剥离逃逸标签中与星团外置名称重复的前缀（如 `华东 BGP 出口·故障节点-4` -> `故障节点-4`），避免截断编号 */
export function compactEscapeLabel(nodeLabel: string, clusterLabel: string | undefined): string {
  if (!clusterLabel) return nodeLabel;
  for (const sep of ['·', ' - ', ' / ', ':', '：']) {
    const prefix = `${clusterLabel}${sep}`;
    if (nodeLabel.startsWith(prefix) && nodeLabel.length > prefix.length) {
      return nodeLabel.slice(prefix.length).trim();
    }
  }
  return nodeLabel;
}

export function drawHealthRing(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  r: number,
  c: MacroClusterEntry,
  orbAccent: string,
  isLightTheme: boolean,
  isSpotlit: boolean,
  accentCss: string
): void {
  const ringR = r;
  const total = Math.max(1, c.memberCount);
  const startAngle = -Math.PI * 0.5;
  const full = Math.PI * 2;
  const hasFault = c.alertCount > 0 || c.warnCount > 0;

  if (!hasFault) {
    ctx.strokeStyle = isSpotlit ? accentCss : orbAccent;
    ctx.lineWidth = isSpotlit ? 2.6 : 1.9;
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, 0, full);
    ctx.stroke();
    return;
  }

  // 保证即使 1/150 告警也能在健康环上清晰看到告警占比段
  const critFrac = c.alertCount > 0 ? Math.max(0.08, Math.min(0.88, c.alertCount / total)) : 0;
  const warnFrac = c.warnCount > 0 ? Math.max(0.07, Math.min(0.88 - critFrac, c.warnCount / total)) : 0;
  const okFrac = Math.max(0, 1 - critFrac - warnFrac);
  const gap = 0.06;

  // 底轨
  ctx.strokeStyle = isLightTheme ? 'rgba(15, 23, 42, 0.1)' : 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = isSpotlit ? 3.2 : 2.6;
  ctx.beginPath();
  ctx.arc(sx, sy, ringR, 0, full);
  ctx.stroke();

  let cursor = startAngle;
  ctx.lineCap = 'round';
  ctx.lineWidth = isSpotlit ? 3.2 : 2.5;
  if (critFrac > 0) {
    const sweep = critFrac * full - gap;
    ctx.strokeStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, cursor, cursor + Math.max(0.12, sweep));
    ctx.stroke();
    cursor += critFrac * full;
  }
  if (warnFrac > 0) {
    const sweep = warnFrac * full - gap;
    ctx.strokeStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, cursor, cursor + Math.max(0.1, sweep));
    ctx.stroke();
    cursor += warnFrac * full;
  }
  if (okFrac > 0.04) {
    const sweep = okFrac * full - gap;
    ctx.strokeStyle = isSpotlit ? accentCss : orbAccent;
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, cursor, cursor + Math.max(0.08, sweep));
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}
