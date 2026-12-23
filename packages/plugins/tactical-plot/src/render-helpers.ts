import type { Point } from '@nova-cbb/topo-core';
import { computeAttackArrowControlPoint, evalQuadBezier, evalQuadBezierTangent } from './geometry';

export { evalQuadBezier };

export function computeAttackArrowOutline(
  p0: Point,
  p1: Point
): {
  pc: Point;
  neckPt: Point;
  polygon: Point[];
} | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 12) return null;

  const pc = computeAttackArrowControlPoint(p0, p1);
  const tailHalfW = Math.max(3, Math.min(dist * 0.022, 7));
  const neckHalfW = Math.max(9, Math.min(dist * 0.062, 20));
  const headHalfW = neckHalfW * 2.05;
  const headLen = Math.max(20, Math.min(dist * 0.22, 46));
  const neckT = Math.max(0.55, 1 - headLen / Math.max(dist, 1));

  const samples = 18;
  const leftSide: Point[] = [];
  const rightSide: Point[] = [];

  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * neckT;
    const pt = evalQuadBezier(p0, pc, p1, t);
    const tan = evalQuadBezierTangent(p0, pc, p1, t);
    const tLen = Math.hypot(tan.x, tan.y) || 1;
    const nx = -tan.y / tLen;
    const ny = tan.x / tLen;
    const progress = i / samples;
    const halfW = tailHalfW + (neckHalfW - tailHalfW) * Math.pow(progress, 1.15);
    leftSide.push({ x: pt.x + nx * halfW, y: pt.y + ny * halfW });
    rightSide.push({ x: pt.x - nx * halfW, y: pt.y - ny * halfW });
  }

  const neckPt = evalQuadBezier(p0, pc, p1, neckT);
  const headTan = evalQuadBezierTangent(p0, pc, p1, 1);
  const hLen = Math.hypot(headTan.x, headTan.y) || 1;
  const hnx = -headTan.y / hLen;
  const hny = headTan.x / hLen;
  const leftWing = { x: neckPt.x + hnx * headHalfW, y: neckPt.y + hny * headHalfW };
  const rightWing = { x: neckPt.x - hnx * headHalfW, y: neckPt.y - hny * headHalfW };

  const polygon: Point[] = [...leftSide, leftWing, p1, rightWing];
  for (let i = rightSide.length - 1; i >= 0; i--) polygon.push(rightSide[i]!);
  return { pc, neckPt, polygon };
}
