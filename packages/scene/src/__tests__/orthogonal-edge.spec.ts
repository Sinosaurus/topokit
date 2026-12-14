import { describe, expect, it } from 'vitest';
import {
  buildOrthogonalSvgPath,
  hitTest,
  routeOrthogonalEdge,
  type PickableSceneSnapshot,
} from '@nova-cbb/topo-scene';

function assertAllSegmentsOrthogonal(pts: Float32Array): void {
  expect(pts.length).toBeGreaterThanOrEqual(8);
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const dx = Math.abs(pts[i + 2]! - pts[i]!);
    const dy = Math.abs(pts[i + 3]! - pts[i + 1]!);
    // 每一段必须严格水平 (dy === 0) 或严格垂直 (dx === 0)
    expect(Math.min(dx, dy)).toBeLessThan(1e-5);
  }
}

describe('90-degree orthogonal edge routing & multi-segment hit-testing', () => {
  it('routes strictly 90-degree Z-path and N-path and supports orthoOffset trunk sliding', () => {
    // 1. 水平主导 (Z 型：横-竖-横)
    const zRoute = routeOrthogonalEdge({ x: 100, y: 120 }, { x: 520, y: 300 });
    expect(zRoute.trunkAxis).toBe('x');
    assertAllSegmentsOrthogonal(zRoute.points);

    // 拖拽中段竖直主干右移 45 wu，仍严格保持全部 90° 正交
    const zShifted = routeOrthogonalEdge(
      { x: 100, y: 120 },
      { x: 520, y: 300 },
      { orthoOffset: 45 }
    );
    assertAllSegmentsOrthogonal(zShifted.points);
    expect(zShifted.handlePos.x).toBeCloseTo(zRoute.handlePos.x + 45, 4);

    // 2. 垂直主导 (N 型：竖-横-竖)
    const nRoute = routeOrthogonalEdge({ x: 200, y: 100 }, { x: 260, y: 420 });
    expect(nRoute.trunkAxis).toBe('y');
    assertAllSegmentsOrthogonal(nRoute.points);

    // 3. 近距离重叠退化（U 型绕行）
    const uRoute = routeOrthogonalEdge({ x: 200, y: 200 }, { x: 240, y: 210 });
    assertAllSegmentsOrthogonal(uRoute.points);

    // 4. SVG 导出路径包含圆角二次曲线指令 Q
    const svgD = buildOrthogonalSvgPath(zRoute.points, 6);
    expect(svgD).toContain('M ');
    expect(svgD).toContain('Q ');
  });

  it('separates parallel 90-degree edges into distinct non-overlapping channels and picks middle segment', () => {
    const e0 = routeOrthogonalEdge(
      { x: 100, y: 100 },
      { x: 520, y: 280 },
      { slotIndex: 0, slotCount: 2, slotGap: 20 }
    );
    const e1 = routeOrthogonalEdge(
      { x: 100, y: 100 },
      { x: 520, y: 280 },
      { slotIndex: 1, slotCount: 2, slotGap: 20 }
    );
    expect(Math.abs(e1.handlePos.x - e0.handlePos.x)).toBeCloseTo(20, 4);

    // 验证多段折线 (curveKind = 0) 的中段竖线也能被 hitTest 精确拾取
    const snap: PickableSceneSnapshot = {
      handles: [],
      nodes: [],
      edges: [
        {
          id: 'ortho-e0',
          curveKind: 0,
          points: e0.points,
          width: 2,
          zIndex: 5,
          pickable: true,
        },
      ],
    };
    const hitMid = hitTest({ x: e0.handlePos.x + 2, y: e0.handlePos.y }, 1, snap);
    expect(hitMid.kind).toBe('edge');
    expect(hitMid.id).toBe('ortho-e0');

    const missFar = hitTest({ x: e0.handlePos.x + 40, y: e0.handlePos.y }, 1, snap);
    expect(missFar.kind).toBe('canvas');
  });

  it('supports 2D free viaPoint dragging (both horizontal and vertical) while staying strictly 90 degrees', () => {
    // 垂直排列的两个节点：之前只能上下拖动，现在支持左右与上下任意 2D 拖拽
    const src = { x: 200, y: 100 };
    const tgt = { x: 200, y: 420 };

    // 1. 向右上方拖出 2D 经由点
    const rightVia = { x: 380, y: 210 };
    const rRight = routeOrthogonalEdge(src, tgt, { viaPoint: rightVia });
    assertAllSegmentsOrthogonal(rRight.points);
    expect(rRight.handlePos.x).toBeCloseTo(rightVia.x, 4);
    expect(rRight.handlePos.y).toBeCloseTo(rightVia.y, 4);

    // 验证路径中不存在零长度段
    for (let i = 0; i + 3 < rRight.points.length; i += 2) {
      const len = Math.hypot(
        rRight.points[i + 2]! - rRight.points[i]!,
        rRight.points[i + 3]! - rRight.points[i + 1]!
      );
      expect(len).toBeGreaterThan(1e-3);
    }

    // 2. 向左下方拖出 2D 经由点
    const leftVia = { x: 40, y: 310 };
    const rLeft = routeOrthogonalEdge(src, tgt, { viaPoint: leftVia });
    assertAllSegmentsOrthogonal(rLeft.points);
    expect(rLeft.handlePos.x).toBeCloseTo(leftVia.x, 4);
    expect(rLeft.handlePos.y).toBeCloseTo(leftVia.y, 4);
  });
});
