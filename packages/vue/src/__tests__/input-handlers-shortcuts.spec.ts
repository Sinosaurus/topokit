import { ref, shallowRef } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine, VIEW_KEY_NONE, type HitTarget, type I18nProvider, type TopoDocument } from '@kaiyangjs/core';
import { buildPickSnapshotForDoc, computeEffectivePositionsForDoc, type SceneDragViewState } from '@kaiyangjs/canvas';
import { createInputHandlers } from '../input-handlers';
import {
  DEFAULT_SHORTCUT_BINDINGS,
  getEffectiveBindings,
  matchesKeyCombo,
  normalizeKeyCombo,
  resolveShortcutAction,
  type TopoShortcutAction,
} from '../keyboard-shortcuts';
import { createInteractionState } from '../types';

function makeDoc(): TopoDocument {
  const doc = createTopoEngine().getDocument();
  doc.graph.nodes = [
    { id: 'n1', type: 'device', label: 'N1', groupId: null, attrs: {} },
    { id: 'n2', type: 'device', label: 'N2', groupId: null, attrs: {} },
  ];
  doc.graph.edges = [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }];
  doc.groups = [
    {
      id: 'g1',
      label: 'Group 1',
      type: 'default-group',
      parentId: null,
      attrs: {},
      expandPolicy: { mode: 'manual', expandPx: 400, collapsePx: 200, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
    },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = { n1: [100, 100], n2: [300, 100] };
  return doc;
}

function makeKeyEvent(
  key: string,
  mods?: {
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    code?: string;
    editable?: boolean;
  }
) {
  const preventDefault = vi.fn();
  const target = mods?.editable ? { tagName: 'INPUT', isContentEditable: false } : { tagName: 'CANVAS' };
  const event = {
    key,
    code: mods?.code,
    ctrlKey: Boolean(mods?.ctrlKey),
    metaKey: Boolean(mods?.metaKey),
    shiftKey: Boolean(mods?.shiftKey),
    altKey: Boolean(mods?.altKey),
    target,
    preventDefault,
  } as unknown as KeyboardEvent;
  return { event, preventDefault };
}

describe('keyboard-shortcuts (exhaustive)', () => {
  it('resolves every single action in DEFAULT_SHORTCUT_BINDINGS with mod matching Ctrl or Meta', () => {
    const samples: Record<
      TopoShortcutAction,
      Array<{ key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; code?: string }>
    > = {
      undo: [
        { key: 'z', ctrlKey: true },
        { key: 'z', metaKey: true },
      ],
      redo: [
        { key: 'z', ctrlKey: true, shiftKey: true },
        { key: 'y', metaKey: true },
      ],
      delete: [{ key: 'Delete' }, { key: 'Backspace' }],
      copy: [
        { key: 'c', ctrlKey: true },
        { key: 'c', metaKey: true },
      ],
      cut: [
        { key: 'x', ctrlKey: true },
        { key: 'x', metaKey: true },
      ],
      paste: [
        { key: 'v', ctrlKey: true },
        { key: 'v', metaKey: true },
      ],
      selectAll: [
        { key: 'a', ctrlKey: true },
        { key: 'a', metaKey: true },
      ],
      group: [
        { key: 'g', ctrlKey: true },
        { key: 'g', metaKey: true },
      ],
      ungroup: [
        { key: 'g', ctrlKey: true, shiftKey: true },
        { key: 'g', metaKey: true, shiftKey: true },
      ],
      bringToFront: [{ key: '}', code: 'BracketRight', ctrlKey: true, shiftKey: true }],
      sendToBack: [{ key: '{', code: 'BracketLeft', metaKey: true, shiftKey: true }],
      bringForward: [{ key: ']', ctrlKey: true }],
      sendBackward: [{ key: '[', metaKey: true }],
      zoomIn: [
        { key: '=', ctrlKey: true },
        { key: '+', metaKey: true, shiftKey: true },
      ],
      zoomOut: [{ key: '-', ctrlKey: true }],
      zoomReset: [{ key: '0', ctrlKey: true }],
      fitView: [{ key: '1', metaKey: true }],
      escape: [{ key: 'Escape' }],
      tab: [{ key: 'Tab' }, { key: 'Tab', shiftKey: true }],
      enter: [{ key: 'Enter' }],
      moveUp: [{ key: 'ArrowUp' }, { key: 'ArrowUp', shiftKey: true }],
      moveDown: [{ key: 'ArrowDown' }, { key: 'ArrowDown', shiftKey: true }],
      moveLeft: [{ key: 'ArrowLeft' }, { key: 'ArrowLeft', shiftKey: true }],
      moveRight: [{ key: 'ArrowRight' }, { key: 'ArrowRight', shiftKey: true }],
    };

    const allActions = Object.keys(DEFAULT_SHORTCUT_BINDINGS) as TopoShortcutAction[];
    for (const action of allActions) {
      for (const ev of samples[action]) {
        expect(resolveShortcutAction(ev), `${action} failed for ${JSON.stringify(ev)}`).toBe(action);
      }
    }
  });

  it('supports key aliases, shifted symbols, numpad codes, null disable, excludes, and override precedence', () => {
    expect(normalizeKeyCombo('esc').key).toBe('escape');
    expect(normalizeKeyCombo('del').key).toBe('delete');
    expect(normalizeKeyCombo('bs').key).toBe('backspace');
    expect(normalizeKeyCombo('return').key).toBe('enter');
    expect(normalizeKeyCombo('up').key).toBe('arrowup');
    expect(normalizeKeyCombo('down').key).toBe('arrowdown');
    expect(normalizeKeyCombo('left').key).toBe('arrowleft');
    expect(normalizeKeyCombo('right').key).toBe('arrowright');
    expect(normalizeKeyCombo('plus').key).toBe('+');
    expect(normalizeKeyCombo('minus').key).toBe('-');
    expect(normalizeKeyCombo('bracketleft').key).toBe('[');
    expect(normalizeKeyCombo('bracketright').key).toBe(']');

    // Numpad & shifted symbol matching
    expect(matchesKeyCombo({ key: 'Add', code: 'NumpadAdd', ctrlKey: true }, 'mod++')).toBe(true);
    expect(matchesKeyCombo({ key: 'Subtract', code: 'NumpadSubtract', metaKey: true }, 'mod+-')).toBe(true);
    expect(matchesKeyCombo({ key: '0', code: 'Numpad0', ctrlKey: true }, 'mod+0')).toBe(true);
    expect(matchesKeyCombo({ key: '1', code: 'Numpad1', ctrlKey: true }, 'mod+1')).toBe(true);
    expect(matchesKeyCombo({ key: '{', ctrlKey: true, shiftKey: true }, 'mod+shift+[')).toBe(true);
    expect(matchesKeyCombo({ key: '}', metaKey: true, shiftKey: true }, 'mod+shift+]')).toBe(true);

    // Custom override wins over colliding default (mod+c remapped from copy to fitView)
    const override = { fitView: 'mod+c', delete: null };
    expect(resolveShortcutAction({ key: 'c', ctrlKey: true }, override)).toBe('fitView');
    expect(resolveShortcutAction({ key: 'Delete' }, override)).toBeNull();
    expect(getEffectiveBindings(override, ['zoomIn']).zoomIn).toBeUndefined();
    expect(getEffectiveBindings(override, ['zoomIn']).delete).toBeUndefined();
    expect(resolveShortcutAction({ key: '=', ctrlKey: true }, override, ['zoomIn'])).toBeNull();
  });
});

describe('input-handlers: onKeyDown routing & computeCursor', () => {
  function setup(opts?: { readonly?: boolean; drillDownGroupId?: string | null }) {
    const engine = createTopoEngine({ readonly: opts?.readonly ?? false });
    engine.load(makeDoc());
    const ix = createInteractionState();
    const engineRef = shallowRef(engine);
    const canvasRef = ref({
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    } as unknown as HTMLCanvasElement);
    const selectionMirror = shallowRef<readonly string[]>([]);
    const hoverTarget = shallowRef<HitTarget | null>(null);
    const spacePanning = ref(false);
    const cam = { tx: 0, ty: 0, zoom: 1 };
    let drill = opts?.drillDownGroupId ?? null;
    const dragState: SceneDragViewState = {
      dragMode: 'none',
      dragDelta: { x: 0, y: 0 },
      draggingIds: [],
      draggingGroupIds: [],
      draggingBend: null,
      draggingOrtho: null,
      draggingEndpoint: null,
      resizingState: null,
      preDragGroupFrames: [],
      selection: [],
      zoom: 1,
      edgeAnchorMode: 'edge',
    };

    const callbacks = {
      cancelActiveDrag: vi.fn(() => {
        ix.dragMode = 'none';
      }),
      onDrillDownGroup: vi.fn((gid: string | null) => {
        drill = gid;
      }),
      zoomToCenter: vi.fn(),
      fitView: vi.fn(),
      requestDelete: vi.fn(async () => true),
      onCopy: vi.fn(() => true),
      onCut: vi.fn(() => true),
      onPaste: vi.fn(() => true),
      onSelectAll: vi.fn(),
      onGroupSelection: vi.fn(),
      onUngroupSelection: vi.fn(),
      onZOrder: vi.fn(),
    };

    const handlers = createInputHandlers({
      ix,
      engineRef,
      canvasRef,
      selectionMirror,
      hoverTarget,
      spacePanning,
      cam,
      getInteractionMode: () => 'select',
      getWheelMode: () => 'auto',
      getI18n: () =>
        ({
          t: (k: string) => k,
          getLocale: () => 'en',
          setLocale: () => {},
          registerLocale: () => {},
          onChange: () => ({ dispose: () => {} }),
        }) as unknown as I18nProvider,
      getDrillDownGroupId: () => drill,
      onDrillDownGroup: callbacks.onDrillDownGroup,
      getStaticScene: (eng) => {
        const doc = eng.getDocument();
        const eff = computeEffectivePositionsForDoc(eng, doc, false, dragState);
        return {
          doc,
          baseResolved: eff.baseResolved,
          snap: buildPickSnapshotForDoc(eng, doc, eff.baseResolved, false, dragState),
        };
      },
      runSpatialHitTest: () => ({ kind: 'canvas', id: null, world: { x: 0, y: 0 } }),
      toWorld: (x, y) => ({ x, y }),
      cancelActiveDrag: callbacks.cancelActiveDrag,
      commitViewportZoom: (z) => {
        cam.zoom = z;
        return z;
      },
      zoomToCenter: callbacks.zoomToCenter,
      fitView: callbacks.fitView,
      openContextMenuAt: vi.fn(),
      markCameraInteracting: vi.fn(),
      requestRender: vi.fn(),
      announceA11y: vi.fn(),
      emitSelection: vi.fn(),
      emitViewportChange: vi.fn(),
      requestDelete: callbacks.requestDelete,
      onCopy: callbacks.onCopy,
      onCut: callbacks.onCut,
      onPaste: callbacks.onPaste,
      onSelectAll: callbacks.onSelectAll,
      onGroupSelection: callbacks.onGroupSelection,
      onUngroupSelection: callbacks.onUngroupSelection,
      onZOrder: callbacks.onZOrder,
    });

    return { engine, ix, selectionMirror, hoverTarget, spacePanning, handlers, callbacks };
  }

  it('routes undo/redo and blocks them when editable or readonly', () => {
    const s = setup();
    s.engine.execute('node.move', { ids: ['n1'], delta: { x: 50, y: 0 }, snap: false });
    expect(s.engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1![0]).toBe(150);

    // Blocked on editable target
    const editableUndo = makeKeyEvent('z', { ctrlKey: true, editable: true });
    s.handlers.onKeyDown(editableUndo.event);
    expect(editableUndo.preventDefault).not.toHaveBeenCalled();
    expect(s.engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1![0]).toBe(150);

    // Undo works
    const undo = makeKeyEvent('z', { ctrlKey: true });
    s.handlers.onKeyDown(undo.event);
    expect(undo.preventDefault).toHaveBeenCalled();
    expect(s.engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1![0]).toBe(100);

    // Redo works
    const redo = makeKeyEvent('z', { ctrlKey: true, shiftKey: true });
    s.handlers.onKeyDown(redo.event);
    expect(redo.preventDefault).toHaveBeenCalled();
    expect(s.engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1![0]).toBe(150);

    // Blocked when readonly
    const ro = setup({ readonly: true });
    const roUndo = makeKeyEvent('z', { ctrlKey: true });
    ro.handlers.onKeyDown(roUndo.event);
    expect(roUndo.preventDefault).not.toHaveBeenCalled();
  });

  it('handles escape priority (cancel drag -> clear selection -> exit drill-down), tab cycling, and enter group toggle', () => {
    const s = setup({ drillDownGroupId: 'g1' });
    s.ix.dragMode = 'node';
    s.selectionMirror.value = ['n1'];

    // 1) Cancels drag first
    s.handlers.onKeyDown(makeKeyEvent('Escape').event);
    expect(s.callbacks.cancelActiveDrag).toHaveBeenCalledTimes(1);
    expect(s.callbacks.onDrillDownGroup).not.toHaveBeenCalled();

    // 2) Clears selection second
    s.handlers.onKeyDown(makeKeyEvent('Escape').event);
    expect(s.engine.selection.getIds()).toEqual([]);
    s.selectionMirror.value = [];

    // 3) Exits drill-down third
    s.handlers.onKeyDown(makeKeyEvent('Escape').event);
    expect(s.callbacks.onDrillDownGroup).toHaveBeenCalledWith(null);

    // Tab forward & Shift+Tab backward
    s.handlers.onKeyDown(makeKeyEvent('Tab').event);
    expect(s.engine.selection.getIds()).toEqual(['n1']);
    s.selectionMirror.value = ['n1'];
    s.handlers.onKeyDown(makeKeyEvent('Tab', { shiftKey: true }).event);
    expect(s.engine.selection.getIds()).toEqual(['g1']);

    // Enter toggles selected group collapse phase
    s.selectionMirror.value = ['g1'];
    s.handlers.onKeyDown(makeKeyEvent('Enter').event);
    expect(s.engine.groups.getPhase('g1').phase).toBe('collapsed');
  });

  it('routes selectAll, copy/cut/paste, group/ungroup, z-order, zoom, fitView, delete, and arrow nudge (10 vs 40)', () => {
    const s = setup();
    s.selectionMirror.value = ['n1'];

    s.handlers.onKeyDown(makeKeyEvent('a', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('c', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('x', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('v', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('g', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('g', { ctrlKey: true, shiftKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('}', { code: 'BracketRight', ctrlKey: true, shiftKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('{', { code: 'BracketLeft', ctrlKey: true, shiftKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent(']', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('[', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('=', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('-', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('0', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('1', { ctrlKey: true }).event);
    s.handlers.onKeyDown(makeKeyEvent('Delete').event);

    expect(s.callbacks.onSelectAll).toHaveBeenCalledTimes(1);
    expect(s.callbacks.onCopy).toHaveBeenCalledTimes(1);
    expect(s.callbacks.onCut).toHaveBeenCalledTimes(1);
    expect(s.callbacks.onPaste).toHaveBeenCalledTimes(1);
    expect(s.callbacks.onGroupSelection).toHaveBeenCalledTimes(1);
    expect(s.callbacks.onUngroupSelection).toHaveBeenCalledTimes(1);
    expect(s.callbacks.onZOrder.mock.calls.map((c) => c[0])).toEqual(['front', 'back', 'forward', 'backward']);
    expect(s.callbacks.zoomToCenter).toHaveBeenCalledTimes(3);
    expect(s.callbacks.fitView).toHaveBeenCalledTimes(1);
    expect(s.callbacks.requestDelete).toHaveBeenCalledWith(['n1']);

    // Arrow nudge normal (10) vs Shift (40)
    s.handlers.onKeyDown(makeKeyEvent('ArrowRight').event);
    expect(s.engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([110, 100]);
    s.handlers.onKeyDown(makeKeyEvent('ArrowDown', { shiftKey: true }).event);
    expect(s.engine.getDocument().views[VIEW_KEY_NONE]!.positions.n1).toEqual([110, 140]);
  });

  it('computes cursor across drag modes, space panning, and hover targets', () => {
    const s = setup();
    expect(s.handlers.computeCursor()).toBe('default');

    s.spacePanning.value = true;
    expect(s.handlers.computeCursor()).toBe('grab');
    s.spacePanning.value = false;

    s.ix.dragMode = 'pan';
    expect(s.handlers.computeCursor()).toBe('grabbing');
    s.ix.dragMode = 'rotate';
    expect(s.handlers.computeCursor()).toBe('grabbing');
    s.ix.dragMode = 'connect';
    expect(s.handlers.computeCursor()).toBe('crosshair');
    s.ix.dragMode = 'node';
    expect(s.handlers.computeCursor()).toBe('move');
    s.ix.dragMode = 'resize';
    s.ix.resizingState = {
      kind: 'node',
      id: 'n1',
      handleIndex: 1,
      startRect: { x: 0, y: 0, width: 100, height: 50 },
      previewRect: { x: 0, y: 0, width: 100, height: 50 },
      zoneOffset: [0, 0],
    };
    expect(s.handlers.computeCursor()).toBe('ns-resize');

    s.ix.dragMode = 'none';
    const expectedHover: Array<[HitTarget, string]> = [
      [{ kind: 'rotate-handle', id: 'n1', world: { x: 0, y: 0 } }, 'grab'],
      [{ kind: 'connect-handle', id: 'n1', world: { x: 0, y: 0 } }, 'crosshair'],
      [{ kind: 'port', id: 'n1', primitiveId: 'p1', world: { x: 0, y: 0 } }, 'crosshair'],
      [{ kind: 'resize-handle', id: 'n1', index: 3, world: { x: 0, y: 0 } }, 'ew-resize'],
      [{ kind: 'edge-bend', id: 'e1', index: 0, world: { x: 0, y: 0 } }, 'move'],
      [{ kind: 'node', id: 'n1', world: { x: 0, y: 0 } }, 'pointer'],
    ];
    for (const [target, cursor] of expectedHover) {
      s.hoverTarget.value = target;
      expect(s.handlers.computeCursor()).toBe(cursor);
    }
  });
});
