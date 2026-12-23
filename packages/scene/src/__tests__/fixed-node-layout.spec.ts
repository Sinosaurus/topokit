import { describe, expect, it } from 'vitest';
import { resolveScreenSpaceSeparation } from '@nova-cbb/topo-scene';

describe('Fixed-Size Node Screen-Space Anti-Overlap (@nova-cbb/topo-scene)', () => {
  it('returns empty offsets when zoom >= 1 or boxes do not overlap', () => {
    const boxes = [
      { id: 'n1', cx: 0, cy: 0, width: 180, height: 76, order: 1 },
      { id: 'n2', cx: 260, cy: 0, width: 180, height: 76, order: 2 },
    ];
    expect(resolveScreenSpaceSeparation(boxes, { fixedScale: 1 }).size).toBe(0);

    // 远距离节点即使缩小到 0.25 也不重叠
    const farBoxes = [
      { id: 'n1', cx: 0, cy: 0, width: 180, height: 76 },
      { id: 'n2', cx: 2000, cy: 0, width: 180, height: 76 },
    ];
    expect(resolveScreenSpaceSeparation(farBoxes, { fixedScale: 4 }).size).toBe(0);
  });

  it('cleanly separates a 5-node 2D cluster at low zoom while preserving topological order', () => {
    const fixedScale = 1 / 0.15; // zoom = 0.15
    const gapScreen = 28;
    const boxes = [
      { id: 's1', cx: 0, cy: 0, width: 180, height: 76, order: 1 },
      { id: 's2', cx: 240, cy: 0, width: 180, height: 76, order: 2 },
      { id: 's3', cx: 0, cy: 140, width: 180, height: 76, order: 3 },
      { id: 's4', cx: 240, cy: 140, width: 180, height: 76, order: 4 },
      { id: 's5', cx: 480, cy: 140, width: 180, height: 76, order: 5 },
    ];

    const disp = resolveScreenSpaceSeparation(boxes, { fixedScale, gapScreen });
    expect(disp.size).toBeGreaterThan(0);

    // 检查所有卡片在屏幕空间两两无重叠
    const placed = boxes.map((b) => {
      const d = disp.get(b.id) ?? { offsetX: 0, offsetY: 0, screenShift: 0 };
      return {
        id: b.id,
        sx: (b.cx + d.offsetX) / fixedScale,
        sy: (b.cy + d.offsetY) / fixedScale,
        w: b.width,
        h: b.height,
      };
    });

    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i]!;
        const b = placed[j]!;
        const overlapX = (a.w + b.w) * 0.5 - Math.abs(b.sx - a.sx);
        const overlapY = (a.h + b.h) * 0.5 - Math.abs(b.sy - a.sy);
        expect(overlapX <= 0 || overlapY <= 0).toBe(true);
      }
    }

    // 检查拓扑相对顺序保持：s1 在 s2 左边，s3 在 s4 左边，s4 在 s5 左边，上排在 s3 上方
    const byId = new Map(placed.map((p) => [p.id, p]));
    expect(byId.get('s1')!.sx).toBeLessThan(byId.get('s2')!.sx);
    expect(byId.get('s3')!.sx).toBeLessThan(byId.get('s4')!.sx);
    expect(byId.get('s4')!.sx).toBeLessThan(byId.get('s5')!.sx);
    expect(byId.get('s1')!.sy).toBeLessThan(byId.get('s3')!.sy);
  });
});
