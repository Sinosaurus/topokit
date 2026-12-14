import { describe, expect, it } from 'vitest';
import { GestureArbiter, solveSnap, type PointerInput } from '@nova-cbb/topo-scene';

function makePointer(
  x: number,
  y: number,
  overrides?: Partial<PointerInput>
): PointerInput {
  return {
    screen: { x, y },
    world: { x, y },
    button: 'primary',
    pointerType: 'mouse',
    modifiers: { shift: false, ctrl: false, alt: false, meta: false },
    hit: { kind: 'node', id: 'n1', world: { x, y } },
    ...overrides,
  };
}

describe('GestureArbiter deterministic conflict resolution', () => {
  it('awards highest-priority maybe candidate once 3px mouse threshold is crossed and cancels losers', () => {
    const arbiter = new GestureArbiter();
    const events: string[] = [];

    arbiter.register({
      name: 'canvas-pan',
      priority: 10,
      trigger: { buttons: ['primary'], allowReadonly: true },
      onPointerDown: () => 'maybe',
      onPointerMove: () => events.push('pan:move'),
      onCancel: () => events.push('pan:cancel'),
    });

    arbiter.register({
      name: 'node-drag',
      priority: 50,
      trigger: { buttons: ['primary'], targets: ['node'], allowReadonly: false },
      onPointerDown: () => 'maybe',
      onPointerMove: () => events.push('drag:move'),
      onPointerUp: () => events.push('drag:up'),
      onClick: () => events.push('drag:click'),
      onCancel: () => events.push('drag:cancel'),
    });

    // 1. 按下尚未决出胜者
    expect(arbiter.pointerDown(makePointer(100, 100))).toBeNull();
    // 2. 移动 2px (< 3px 阈值) 不触发拖拽
    expect(arbiter.pointerMove(makePointer(102, 100))).toBeNull();
    // 3. 移动 5px (>= 3px 阈值)：node-drag 胜出，canvas-pan 被取消
    expect(arbiter.pointerMove(makePointer(105, 100))).toBe('node-drag');
    arbiter.pointerUp(makePointer(110, 100));

    expect(events).toEqual(['pan:cancel', 'drag:move', 'drag:up']);
  });

  it('dispatches onClick on sub-threshold release and filters non-readonly behaviors when readonly=true', () => {
    const arbiter = new GestureArbiter();
    const clicks: string[] = [];

    arbiter.register({
      name: 'readonly-select',
      priority: 20,
      trigger: { buttons: ['primary'], allowReadonly: true },
      onPointerDown: () => 'maybe',
      onClick: () => clicks.push('readonly-select'),
    });

    arbiter.register({
      name: 'edit-drag',
      priority: 80,
      trigger: { buttons: ['primary'], allowReadonly: false },
      onPointerDown: () => 'maybe',
      onClick: () => clicks.push('edit-drag'),
    });

    arbiter.setReadonly(true);
    arbiter.pointerDown(makePointer(50, 50));
    arbiter.pointerMove(makePointer(51, 51)); // dist ~1.41 < 3px
    arbiter.pointerUp(makePointer(51, 51));

    expect(clicks).toEqual(['readonly-select']);
  });
});

describe('solveSnap priority hierarchy (clampBounds > 6-line align > equal-spacing > grid)', () => {
  it('snaps to 6-line alignment and equal spacing, while always respecting Zone clampBounds', () => {
    const boxA = { x: 100, y: 100, width: 80, height: 60 };
    const boxB = { x: 220, y: 100, width: 80, height: 60 }; // gapAB = 40 -> ideal next x = 340

    // 1. 等距三元吸附（343 -> 340）+ Y 轴顶边对齐（103 -> 100）
    const spaced = solveSnap(
      { x: 343, y: 103, width: 80, height: 60 },
      [boxA, boxB],
      { tolerance: 5 }
    );
    expect(spaced.rect.x).toBe(340);
    expect(spaced.rect.y).toBe(100);
    expect(spaced.guides.map(g => g.kind)).toContain('spacing-x');
    expect(spaced.guides.map(g => g.kind)).toContain('align-y');

    // 2. Zone 硬边界钳位优先级最高：即使对齐线在 x=100，若 clampBounds 左界为 110，最终必须钳在 >=110
    const clamped = solveSnap(
      { x: 102, y: 102, width: 80, height: 60 },
      [boxA],
      {
        tolerance: 5,
        clampBounds: { x: 110, y: 90, width: 300, height: 200 },
      }
    );
    expect(clamped.rect.x).toBe(110);
    expect(clamped.rect.y).toBe(100);
  });
});
