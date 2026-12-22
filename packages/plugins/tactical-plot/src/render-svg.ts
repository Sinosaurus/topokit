import { computeAttackArrowOutline, evalQuadBezier } from './render-helpers';
import { resolveTacticalFactionTheme, type TacticalFactionTheme, type TacticalPlotItem } from './types';

function escapeXml(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 零 DOM 矢量 SVG 导出：将战术标绘序列化为安全转义的 <g> 图层，实现画布渲染与无头 SVG 导出一致 */
export function renderTacticalPlotsToSvg(
  plots: readonly TacticalPlotItem[],
  opts?: { isLightTheme?: boolean }
): string {
  const visible = plots.filter(p => p.visible !== false && p.points.length > 0);
  if (visible.length === 0) return '';
  const isLight = opts?.isLightTheme ?? false;
  const parts: string[] = ['  <g id="layer-tactical-plots">'];

  const svgLabel = (text: string | undefined, cx: number, cy: number, theme: TacticalFactionTheme, fontSize = 12.5) => {
    const t = text?.trim();
    if (!t) return '';
    const w = Math.max(44, t.length * fontSize * 0.95 + 20);
    const h = fontSize + 10;
    const bg = isLight ? 'rgba(255,255,255,0.94)' : theme.badgeBg;
    const fg = isLight ? theme.primary : theme.badgeText;
    return `<rect x="${(cx - w * 0.5).toFixed(1)}" y="${(cy - h * 0.5).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="${escapeXml(bg)}" stroke="${escapeXml(theme.primary)}" stroke-width="1.4"/><text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" fill="${escapeXml(fg)}" font-size="${fontSize}" font-weight="600" text-anchor="middle" dominant-baseline="central">${escapeXml(t)}</text>`;
  };

  for (const plot of visible) {
    const theme = resolveTacticalFactionTheme(plot.faction, plot.style?.color);
    const pts = plot.points;
    const dash = plot.style?.dashed ? ' stroke-dasharray="8,5"' : '';
    if (plot.kind === 'attack-arrow' && pts.length >= 2) {
      const outline = computeAttackArrowOutline(pts[0]!, pts[1]!);
      if (!outline) continue;
      const d = outline.polygon
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ') + ' Z';
      const mid = evalQuadBezier(pts[0]!, outline.pc, pts[1]!, 0.48);
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><path d="${d}" fill="${escapeXml(theme.primary)}" fill-opacity="${(plot.style?.fillOpacity ?? 0.58).toFixed(2)}" stroke="${escapeXml(theme.secondary)}" stroke-width="${(plot.style?.strokeWidth ?? 1.8).toFixed(1)}"${dash}/>${svgLabel(plot.label, mid.x, mid.y - 18, theme, plot.style?.fontSize ?? 12.5)}</g>`
      );
    } else if (plot.kind === 'arrow' && pts.length >= 2) {
      const p0 = pts[0]!;
      const p1 = pts[1]!;
      const sw = plot.style?.strokeWidth ?? 3.2;
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><line x1="${p0.x.toFixed(1)}" y1="${p0.y.toFixed(1)}" x2="${p1.x.toFixed(1)}" y2="${p1.y.toFixed(1)}" stroke="${escapeXml(theme.primary)}" stroke-width="${sw.toFixed(1)}"${dash}/>${svgLabel(plot.label, (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5 - 16, theme, plot.style?.fontSize ?? 12)}</g>`
      );
    } else if (plot.kind === 'ellipse' && pts.length >= 2) {
      const cx = (pts[0]!.x + pts[1]!.x) * 0.5;
      const cy = (pts[0]!.y + pts[1]!.y) * 0.5;
      const rx = Math.max(8, Math.abs(pts[1]!.x - pts[0]!.x) * 0.5);
      const ry = Math.max(8, Math.abs(pts[1]!.y - pts[0]!.y) * 0.5);
      const edash = plot.style?.dashed !== false ? ' stroke-dasharray="9,5"' : '';
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${escapeXml(theme.primary)}" fill-opacity="${(plot.style?.fillOpacity ?? 0.14).toFixed(2)}" stroke="${escapeXml(theme.primary)}" stroke-width="${(plot.style?.strokeWidth ?? 2.2).toFixed(1)}"${edash}/>${svgLabel(plot.label, cx, cy - ry - 14, theme, plot.style?.fontSize ?? 12.5)}</g>`
      );
    } else if (plot.kind === 'rect' && pts.length >= 2) {
      const x = Math.min(pts[0]!.x, pts[1]!.x);
      const y = Math.min(pts[0]!.y, pts[1]!.y);
      const w = Math.max(16, Math.abs(pts[1]!.x - pts[0]!.x));
      const h = Math.max(16, Math.abs(pts[1]!.y - pts[0]!.y));
      const rdash = plot.style?.dashed !== false ? ' stroke-dasharray="8,5"' : '';
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="8" fill="${escapeXml(theme.primary)}" fill-opacity="${(plot.style?.fillOpacity ?? 0.12).toFixed(2)}" stroke="${escapeXml(theme.primary)}" stroke-width="${(plot.style?.strokeWidth ?? 2).toFixed(1)}"${rdash}/>${svgLabel(plot.label, x + w * 0.5, y - 14, theme, plot.style?.fontSize ?? 12.5)}</g>`
      );
    } else if (plot.kind === 'flag') {
      const p = pts[0]!;
      const s = plot.style?.scale ?? 1;
      const topY = p.y - 48 * s;
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${topY.toFixed(1)}" stroke="${isLight ? '#334155' : '#E2E8F0'}" stroke-width="${(2.6 * s).toFixed(1)}"/><path d="M ${(p.x + 1.5 * s).toFixed(1)} ${topY.toFixed(1)} L ${(p.x + 36 * s).toFixed(1)} ${(topY + 2 * s).toFixed(1)} L ${(p.x + 28 * s).toFixed(1)} ${(topY + 11 * s).toFixed(1)} L ${(p.x + 36 * s).toFixed(1)} ${(topY + 21 * s).toFixed(1)} L ${(p.x + 1.5 * s).toFixed(1)} ${(topY + 22 * s).toFixed(1)} Z" fill="${escapeXml(theme.primary)}"/>${svgLabel(plot.label, p.x + 6 * s, p.y + 18 * s, theme, plot.style?.fontSize ?? 12)}</g>`
      );
    } else if (plot.kind === 'marker') {
      const p = pts[0]!;
      const s = plot.style?.scale ?? 1;
      const r = 18 * s;
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${escapeXml(isLight ? '#FFFFFF' : theme.badgeBg)}" stroke="${escapeXml(theme.primary)}" stroke-width="${(2.4 * s).toFixed(1)}"/><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(5 * s).toFixed(1)}" fill="${escapeXml(theme.primary)}"/>${svgLabel(plot.label, p.x, p.y + r + 15 * s, theme, plot.style?.fontSize ?? 12)}</g>`
      );
    } else if (plot.kind === 'freehand' && pts.length >= 2) {
      const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}"><path d="${d}" fill="none" stroke="${escapeXml(theme.primary)}" stroke-width="${(plot.style?.strokeWidth ?? 3).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${dash}/>${svgLabel(plot.label, pts[0]!.x, pts[0]!.y - 16, theme, plot.style?.fontSize ?? 12)}</g>`
      );
    } else if (plot.kind === 'text') {
      const p = pts[0]!;
      const s = plot.style?.scale ?? 1;
      parts.push(
        `    <g data-plot-id="${escapeXml(plot.id)}">${svgLabel(plot.label ?? '态势标注', p.x, p.y, theme, (plot.style?.fontSize ?? 13) * s)}</g>`
      );
    }
  }

  parts.push('  </g>');
  return parts.join('\n');
}
