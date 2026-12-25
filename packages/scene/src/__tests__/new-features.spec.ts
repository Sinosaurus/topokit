import { describe, expect, it } from 'vitest';
import {
  clipPointToNodeBoundary,
  computeGroupTitleLayout,
  computeNodePortsLayout,
  hitTest,
  resolveNodePortPoint,
  synthesizeSemanticBadges,
  toBadgeLayoutInputs,
  type PickableSceneSnapshot,
} from '../index';

describe('scene new features (ports, rotation, group title layout, semantic status badges)', () => {
  it('computes port world positions with auto side distribution and node rotation', () => {
    const ports = computeNodePortsLayout({ x: 100, y: 100, width: 100, height: 60, rotation: 0 }, [
      { id: 'p1', side: 'right', offset: 0.5 },
      { id: 'p2', side: 'top', offset: 0.5 },
    ]);
    expect(ports[0]!.x).toBeCloseTo(150, 4);
    expect(ports[0]!.y).toBeCloseTo(100, 4);
    expect(ports[1]!.x).toBeCloseTo(100, 4);
    expect(ports[1]!.y).toBeCloseTo(70, 4);

    // 90° clockwise rotation: right port (150, 100) rotates to bottom (100, 150)
    const rotated = resolveNodePortPoint(
      { x: 100, y: 100, width: 100, height: 60, rotation: 90 },
      [{ id: 'p1', side: 'right', offset: 0.5 }],
      'p1'
    );
    expect(rotated).not.toBeNull();
    expect(rotated!.x).toBeCloseTo(100, 4);
    expect(rotated!.y).toBeCloseTo(150, 4);
  });

  it('clips edge segments to rotated node boundaries', () => {
    // 100x40 rect rotated 90° becomes 40 wide x 100 tall around (0, 0)
    const pt = clipPointToNodeBoundary(
      { x: 0, y: 0 },
      { width: 100, height: 40 },
      'round-rect',
      { x: 200, y: 0 },
      0,
      90
    );
    expect(pt.x).toBeCloseTo(20, 3);
    expect(pt.y).toBeCloseTo(0, 3);
  });

  it('hit-tests rotated nodes, port handles, rotate handles, and group badges', () => {
    const snap: PickableSceneSnapshot = {
      handles: [
        { kind: 'port', id: 'n1', index: 0, pos: { x: 150, y: 100 }, primitiveId: 'p1' },
        { kind: 'rotate-handle', id: 'n1', index: 0, pos: { x: 100, y: 36 } },
      ],
      nodes: [
        {
          id: 'n1',
          bounds: { x: 50, y: 80, width: 100, height: 40 },
          shape: 'round-rect',
          rotation: 90,
          zIndex: 1,
          pickable: true,
        },
      ],
      edges: [],
      groups: [
        {
          id: 'g1',
          frame: { x: 0, y: 0, width: 300, height: 200 },
          headerRect: { x: 0, y: 0, width: 300, height: 28 },
          toggleRect: { x: 274, y: 5, width: 18, height: 18 },
          badges: [{ id: 'grp-badge-1', bounds: { x: 280, y: -10, width: 24, height: 20 } }],
          depth: 1,
          zIndex: 0,
          pickable: true,
        },
      ],
      zones: [],
    };

    const hitPort = hitTest({ x: 150, y: 100 }, 1, snap);
    expect(hitPort.kind).toBe('port');
    expect(hitPort.id).toBe('n1');
    expect(hitPort.primitiveId).toBe('p1');

    const hitRotate = hitTest({ x: 100, y: 36 }, 1, snap);
    expect(hitRotate.kind).toBe('rotate-handle');
    expect(hitRotate.id).toBe('n1');

    // Point (100, 145) is inside 100x40 rect rotated 90° around (100, 100)
    const hitRotNode = hitTest({ x: 100, y: 145 }, 1, snap);
    expect(hitRotNode.kind).toBe('node');
    expect(hitRotNode.id).toBe('n1');

    // Point (145, 100) would be inside unrotated rect, but outside 90° rotated rect
    const missRotNode = hitTest({ x: 140, y: 100 }, 1, snap);
    expect(missRotNode.kind).not.toBe('node');

    const hitGroupBadge = hitTest({ x: 290, y: 0 }, 1, snap);
    expect(hitGroupBadge.kind).toBe('group');
    expect(hitGroupBadge.id).toBe('g1');
    expect(hitGroupBadge.primitiveId).toBe('grp-badge-1');
  });

  it('computes 4-side group title layout with vertical-lr and auto wrapping', () => {
    const frame = { x: 0, y: 0, width: 160, height: 120 };

    const leftLayout = computeGroupTitleLayout(frame, '核心业务分组名称很长测试换行', {
      titleStyle: { position: 'left', writingMode: 'vertical-lr', wrap: true, fontSize: 12 },
    });
    expect(leftLayout.style.position).toBe('left');
    expect(leftLayout.style.writingMode).toBe('vertical-lr');
    expect(leftLayout.headerRect.x).toBe(0);
    expect(leftLayout.lines.length).toBeGreaterThan(1);

    const bottomLayout = computeGroupTitleLayout(frame, '底部超长标题自动换行测试示例文本', {
      titlePosition: 'bottom',
      titleWrap: true,
    });
    expect(bottomLayout.style.position).toBe('bottom');
    expect(bottomLayout.headerRect.y + bottomLayout.headerRect.height).toBeCloseTo(120, 4);
    expect(bottomLayout.lines.length).toBeGreaterThan(1);

    const rightLayout = computeGroupTitleLayout(frame, '右侧竖排', { titlePosition: 'right' });
    expect(rightLayout.style.writingMode).toBe('vertical-lr');
    expect(rightLayout.headerRect.x + rightLayout.headerRect.width).toBeCloseTo(160, 4);
  });

  it('synthesizes semantic badges for childrenCount, markCount, statusIcons, and statusColors', () => {
    const badges = synthesizeSemanticBadges({
      childrenCount: 12,
      markCount: 120,
      statusIcons: ['online', 'warning', 'error'],
      statusColors: ['#22c55e', '#f59e0b'],
    });

    expect(badges.find((b) => b.id === '__semantic_childrenCount__')?.text).toBe('12');
    expect(badges.find((b) => b.id === '__semantic_markCount__')?.text).toBe('99+');
    const status0 = badges.find((b) => b.id === '__semantic_statusIcon_0__');
    const status1 = badges.find((b) => b.id === '__semantic_statusIcon_1__');
    expect(status0?.fill).toBe('#22c55e');
    expect(status1?.fill).toBe('#f59e0b');

    const inputs = toBadgeLayoutInputs(badges);
    expect(inputs).toHaveLength(badges.length);
    expect(inputs[0]!.radius).toBeGreaterThan(0);
  });
});
