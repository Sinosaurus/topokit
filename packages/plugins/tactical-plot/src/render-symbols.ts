import type { Point, Rect } from '@kaiyangjs/core';
import type { TacticalCanvas2DLike } from './render';
import type { TacticalFactionTheme, TacticalPlotItem } from './types';

export function drawRoundRectPath(ctx: TacticalCanvas2DLike, rect: Rect, r: number): void {
  const { x, y, width: w, height: h } = rect;
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
    return;
  }
  if (typeof ctx.arcTo === 'function' && rad > 0) {
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
    return;
  }
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

export function drawTacticalLabelPill(
  ctx: TacticalCanvas2DLike,
  text: string,
  cx: number,
  cy: number,
  theme: TacticalFactionTheme,
  fontSize: number,
  isLightTheme: boolean
): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const textW = ctx.measureText(trimmed).width;
  const padX = 9;
  const h = fontSize + 10;
  const w = textW + padX * 2;
  const x = cx - w * 0.5;
  const y = cy - h * 0.5;

  ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.94)' : theme.badgeBg;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 1.4;
  drawRoundRectPath(ctx, { x, y, width: w, height: h }, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isLightTheme ? theme.primary : theme.badgeText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(trimmed, cx, cy + 0.5);
  ctx.restore();
}

export function drawTacticalFlag(
  ctx: TacticalCanvas2DLike,
  origin: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  const s = item.style?.scale ?? 1;
  const x = origin.x;
  const y = origin.y;

  ctx.save();
  if (item.style?.animated) {
    const wave = (flowPhase * 0.9) % 1;
    ctx.strokeStyle = theme.primary;
    ctx.globalAlpha = (1 - wave) * 0.65;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, (10 + wave * 18) * s, (4.5 + wave * 8) * s, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.globalAlpha = 0.28;
  ctx.fillStyle = theme.primary;
  ctx.beginPath();
  ctx.ellipse(x, y, 12 * s, 5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.ellipse(x, y, 8 * s, 3.4 * s, 0, 0, Math.PI * 2);
  ctx.stroke();

  const poleTopY = y - 48 * s;
  ctx.strokeStyle = isLightTheme ? '#334155' : '#E2E8F0';
  ctx.lineWidth = 2.6 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, poleTopY);
  ctx.stroke();

  ctx.fillStyle = theme.secondary;
  ctx.beginPath();
  ctx.arc(x, poleTopY - 2 * s, 3.2 * s, 0, Math.PI * 2);
  ctx.fill();

  const waveOffset = item.style?.animated ? Math.sin(flowPhase * 5.2) * 2.6 * s : 0;
  const flagW = 36 * s;
  const flagH = 22 * s;
  const grad = ctx.createLinearGradient(x, poleTopY, x + flagW, poleTopY + flagH);
  grad.addColorStop(0, theme.primary);
  grad.addColorStop(1, theme.secondary);

  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 10;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x + 1.5 * s, poleTopY + 1 * s);
  ctx.quadraticCurveTo(x + flagW * 0.5, poleTopY - 3 * s + waveOffset, x + flagW, poleTopY + 2 * s - waveOffset * 0.6);
  ctx.lineTo(x + flagW * 0.78, poleTopY + flagH * 0.5 + waveOffset * 0.3);
  ctx.lineTo(x + flagW, poleTopY + flagH - 1 * s - waveOffset * 0.6);
  ctx.quadraticCurveTo(x + flagW * 0.5, poleTopY + flagH - 4 * s + waveOffset, x + 1.5 * s, poleTopY + flagH);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#FFFFFF';
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.1 * s;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.arc(x + flagW * 0.34, poleTopY + flagH * 0.48, 2.8 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(ctx, item.label, x + 6 * s, y + 18 * s, theme, item.style?.fontSize ?? 12, isLightTheme);
  }
}

export function drawTacticalMarker(
  ctx: TacticalCanvas2DLike,
  origin: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  flowPhase: number,
  isLightTheme: boolean
): void {
  const s = item.style?.scale ?? 1;
  const r = 18 * s;
  const x = origin.x;
  const y = origin.y;
  const icon = item.style?.markerIcon ?? 'target';

  ctx.save();
  if (item.style?.animated) {
    const wave = (flowPhase * 0.85) % 1;
    ctx.strokeStyle = theme.primary;
    ctx.globalAlpha = (1 - wave) * 0.6;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + wave * 20 * s, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.globalAlpha = 0.94;
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 12;
  ctx.fillStyle = isLightTheme ? '#FFFFFF' : theme.badgeBg;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = isLightTheme ? theme.primary : '#FFFFFF';
  ctx.fillStyle = isLightTheme ? theme.primary : '#FFFFFF';
  ctx.lineWidth = 1.9 * s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (icon === 'shield') {
    ctx.beginPath();
    ctx.moveTo(x, y - 9 * s);
    ctx.lineTo(x + 8 * s, y - 5.5 * s);
    ctx.lineTo(x + 6.8 * s, y + 3.2 * s);
    ctx.quadraticCurveTo(x, y + 10.5 * s, x, y + 10.5 * s);
    ctx.quadraticCurveTo(x, y + 10.5 * s, x - 6.8 * s, y + 3.2 * s);
    ctx.lineTo(x - 8 * s, y - 5.5 * s);
    ctx.closePath();
    ctx.stroke();
  } else if (icon === 'breach') {
    ctx.beginPath();
    ctx.moveTo(x + 2 * s, y - 9.5 * s);
    ctx.lineTo(x - 6 * s, y + 1 * s);
    ctx.lineTo(x + 0.5 * s, y + 1 * s);
    ctx.lineTo(x - 2 * s, y + 9.5 * s);
    ctx.lineTo(x + 6 * s, y - 1 * s);
    ctx.lineTo(x - 0.5 * s, y - 1 * s);
    ctx.closePath();
    ctx.fill();
  } else if (icon === 'hq') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? 9.5 * s : 4.2 * s;
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(x, y, 6.5 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 10.5 * s, y);
    ctx.lineTo(x - 4 * s, y);
    ctx.moveTo(x + 4 * s, y);
    ctx.lineTo(x + 10.5 * s, y);
    ctx.moveTo(x, y - 10.5 * s);
    ctx.lineTo(x, y - 4 * s);
    ctx.moveTo(x, y + 4 * s);
    ctx.lineTo(x, y + 10.5 * s);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 2 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (item.label) {
    drawTacticalLabelPill(ctx, item.label, x, y + r + 15 * s, theme, item.style?.fontSize ?? 12, isLightTheme);
  }
}

export function drawTacticalText(
  ctx: TacticalCanvas2DLike,
  origin: Point,
  theme: TacticalFactionTheme,
  item: Pick<TacticalPlotItem, 'label' | 'style'>,
  isLightTheme: boolean
): void {
  const text = (item.label ?? '态势标注').trim() || '态势标注';
  const s = item.style?.scale ?? 1;
  const fontSize = (item.style?.fontSize ?? 13) * s;
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const tw = ctx.measureText(text).width;
  const h = fontSize + 14 * s;
  const w = tw + 26 * s;
  const x = origin.x - w * 0.5;
  const y = origin.y - h * 0.5;

  ctx.fillStyle = isLightTheme ? 'rgba(255, 255, 255, 0.95)' : 'rgba(15, 23, 42, 0.92)';
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 1.6 * s;
  ctx.shadowColor = theme.glow;
  ctx.shadowBlur = 10;
  drawRoundRectPath(ctx, { x, y, width: w, height: h }, 7 * s);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = theme.primary;
  drawRoundRectPath(ctx, { x: x + 3 * s, y: y + 4 * s, width: 4 * s, height: h - 8 * s }, 2 * s);
  ctx.fill();

  ctx.fillStyle = isLightTheme ? '#0F172A' : '#F8FAFC';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 13 * s, origin.y + 0.5);
  ctx.restore();
}
