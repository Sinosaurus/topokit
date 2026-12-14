import { describe, expect, it } from 'vitest';
import { hitTest, type PickableSceneSnapshot } from '@nova-cbb/topo-scene';

describe('hitTest: collapsed group toggleRect & group zIndex priority', () => {
  it('returns group-toggle when clicking the top-right expand icon of a collapsed group', () => {
    const scene: PickableSceneSnapshot = {
      handles: [],
      nodes: [
        {
          id: 'g-collapsed',
          bounds: { x: 100, y: 100, width: 196, height: 64 },
          shape: 'round-rect',
          zIndex: 1,
          pickable: true,
          isCollapsedGroup: true,
          toggleRect: { x: 266, y: 110, width: 20, height: 20 },
        },
      ],
      edges: [],
      groups: [],
    };

    // Clicking inside toggleRect -> group-toggle
    const hitToggle = hitTest({ x: 276, y: 120 }, 1.0, scene);
    expect(hitToggle.kind).toBe('group-toggle');
    expect(hitToggle.id).toBe('g-collapsed');

    // Clicking on the rest of the collapsed card -> group
    const hitCard = hitTest({ x: 150, y: 130 }, 1.0, scene);
    expect(hitCard.kind).toBe('group');
    expect(hitCard.id).toBe('g-collapsed');
  });

  it('prefers higher zIndex among same-depth groups and prefers deeper child group over parent', () => {
    const scene: PickableSceneSnapshot = {
      handles: [],
      nodes: [],
      edges: [],
      groups: [
        {
          id: 'g-low',
          frame: { x: 0, y: 0, width: 300, height: 200 },
          headerRect: { x: 0, y: 0, width: 300, height: 28 },
          toggleRect: { x: 274, y: 4, width: 20, height: 20 },
          depth: 0,
          zIndex: 1,
          pickable: true,
        },
        {
          id: 'g-high',
          frame: { x: 40, y: 0, width: 300, height: 200 },
          headerRect: { x: 40, y: 0, width: 300, height: 28 },
          toggleRect: { x: 314, y: 4, width: 20, height: 20 },
          depth: 0,
          zIndex: 5,
          pickable: true,
        },
        {
          id: 'g-child',
          frame: { x: 80, y: 40, width: 160, height: 120 },
          headerRect: { x: 80, y: 40, width: 160, height: 28 },
          toggleRect: { x: 214, y: 44, width: 20, height: 20 },
          depth: 1,
          zIndex: 0,
          pickable: true,
        },
      ],
    };

    // Overlap between g-low and g-high at same depth -> g-high wins
    const hitOverlap = hitTest({ x: 100, y: 14 }, 1.0, scene);
    expect(hitOverlap.kind).toBe('group-header');
    expect(hitOverlap.id).toBe('g-high');

    // Inside nested child group header -> g-child (depth 1) wins over g-high (depth 0)
    const hitChild = hitTest({ x: 120, y: 50 }, 1.0, scene);
    expect(hitChild.kind).toBe('group-header');
    expect(hitChild.id).toBe('g-child');
  });
});
