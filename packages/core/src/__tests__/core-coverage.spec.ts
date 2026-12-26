import { describe, expect, it, vi } from 'vitest';
import {
  applyBindingTransform,
  composeVisualLenses,
  computeAlignedPositions,
  computeDistributedPositions,
  contrastRatioHex,
  createHighlightLens,
  EMPTY_COMPOSED_LENS_STATE,
  evaluateFilterExpr,
  EventBus,
  formatNumberDeclarative,
  interpolateTemplateString,
  migrateDocument,
  readBindingTargetPath,
  resolveElementStyle,
  resolveTheme,
  RuntimeLensManager,
  StateBit,
  TopoClipboard,
  validateDocumentSemantic,
  verifyDocumentRoundTrip,
  VIEW_KEY_NONE,
} from '@kaiyangjs/core';
import type {
  AlignableItem,
  AlignType,
  AtomicOp,
  GroupRecord,
  StyleSheetData,
  ThemeDefinition,
  TopoClipboardStorage,
  TopoDocument,
  VisualLensSpec,
} from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';

function makeGroup(id: string, parentId: string | null = null, overrides?: Partial<GroupRecord>): GroupRecord {
  return {
    id,
    parentId,
    label: id,
    type: 'default-group',
    attrs: {},
    expandPolicy: {
      mode: 'auto',
      expandPx: 420,
      collapsePx: 240,
      manualStickiness: 'ancestor-collapse',
    },
    aggregateEdges: 'merge-by-type',
    emptyPolicy: 'keep',
    ...overrides,
  };
}

function makeMemoryStorage(): TopoClipboardStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makeFakeEngine(initial: TopoDocument) {
  let doc: TopoDocument = JSON.parse(JSON.stringify(initial)) as TopoDocument;
  const setSelection = vi.fn();
  const applyOp = (op: AtomicOp) => {
    switch (op.op) {
      case 'node.add':
        doc.graph.nodes.push(JSON.parse(JSON.stringify(op.node)));
        break;
      case 'node.remove':
        doc.graph.nodes = doc.graph.nodes.filter((n) => n.id !== op.id);
        break;
      case 'edge.add':
        doc.graph.edges.push(JSON.parse(JSON.stringify(op.edge)));
        break;
      case 'edge.remove':
        doc.graph.edges = doc.graph.edges.filter((e) => e.id !== op.id);
        break;
      case 'group.add':
        doc.groups.push(JSON.parse(JSON.stringify(op.group)));
        break;
      case 'group.remove':
        doc.groups = doc.groups.filter((g) => g.id !== op.id);
        break;
      case 'position.set': {
        const v = doc.views[op.view];
        if (v) {
          if (op.value === null) delete v.positions[op.id];
          else v.positions[op.id] = [op.value[0], op.value[1]];
        }
        break;
      }
      default:
        break;
    }
  };
  return {
    get doc() {
      return doc;
    },
    transaction<T>(_label: string, fn: (tx: { apply(op: AtomicOp): void }) => T): T {
      return fn({ apply: applyOp });
    },
    setSelection,
    replaceDoc(next: TopoDocument) {
      doc = JSON.parse(JSON.stringify(next)) as TopoDocument;
    },
  };
}

const LIGHT_THEME: ThemeDefinition = {
  id: 'light',
  name: 'Light',
  colorScheme: 'light',
  primitives: {
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    border: '#334155',
    blue: '#2563EB',
    red: '#DC2626',
    translucent: 'rgba(16, 185, 129, 0.5)',
    hex8: '#11223380',
  },
  semantic: {
    'color.canvas.bg': { ref: 'bg' },
    'color.node.surface': { ref: 'surface' },
    'color.node.border': { ref: 'border' },
    'color.primary': { ref: 'blue' },
    'color.danger': { ref: 'red' },
    'color.translucent': { ref: 'translucent' },
    'color.hex8': { ref: 'hex8' },
    'color.alpha.ref': { ref: 'blue', alpha: 0.25 },
    'scalar.stroke': 3,
  } as unknown as ThemeDefinition['semantic'],
};

const DARK_THEME: ThemeDefinition = {
  id: 'dark',
  name: 'Dark',
  colorScheme: 'dark',
  primitives: {
    bg: '#0B101B',
    surface: '#151E30',
    border: '#94A3B8',
    cyan: '#06B6D4',
    amber: '#F59E0B',
  },
  semantic: {
    'color.canvas.bg': { ref: 'bg' },
    'color.node.surface': { ref: 'surface' },
    'color.node.border': { ref: 'border' },
    'color.primary': { ref: 'cyan' },
    'color.danger': { ref: 'amber' },
    'color.alpha.ref': { ref: 'cyan', alpha: 0.5 },
    'scalar.stroke': 2,
  } as unknown as ThemeDefinition['semantic'],
};

describe('EventBus', () => {
  interface Events {
    ping: number;
    msg: string;
  }

  it('delivers events in registration order and supports on/off/once/dispose', () => {
    const bus = new EventBus<Events>();
    const log: string[] = [];

    const h1 = (v: number) => log.push(`h1:${v}`);
    const h2 = (v: number) => log.push(`h2:${v}`);
    const d1 = bus.on('ping', h1);
    bus.once('ping', (v) => log.push(`once:${v}`));
    bus.on('ping', h2);

    bus.emit('ping', 1);
    expect(log).toEqual(['h1:1', 'once:1', 'h2:1']);

    bus.emit('ping', 2);
    expect(log).toEqual(['h1:1', 'once:1', 'h2:1', 'h1:2', 'h2:2']);

    d1.dispose();
    bus.emit('ping', 3);
    expect(log.slice(-1)).toEqual(['h2:3']);

    bus.off('ping', h2);
    bus.emit('ping', 4);
    expect(log).toHaveLength(6);
  });

  it('handles off(event) without handler and clear()', () => {
    const bus = new EventBus<Events>();
    const spy = vi.fn();
    bus.on('ping', spy);
    bus.on('msg', spy);

    bus.off('ping');
    bus.emit('ping', 1);
    expect(spy).not.toHaveBeenCalled();

    bus.emit('msg', 'hi');
    expect(spy).toHaveBeenCalledWith('hi');

    bus.clear();
    bus.emit('msg', 'after-clear');
    expect(spy).toHaveBeenCalledTimes(1);
    // off on missing event is a safe no-op
    expect(() => bus.off('ping')).not.toThrow();
    expect(() => bus.emit('ping', 99)).not.toThrow();
  });

  it('supports unsubscribing self and other listeners inside a listener safely', () => {
    const bus = new EventBus<Events>();
    const order: string[] = [];
    let dSelf: { dispose(): void } | null = null;
    let dOther: { dispose(): void } | null = null;

    dSelf = bus.on('ping', () => {
      order.push('self');
      dSelf?.dispose();
      dOther?.dispose();
    });
    dOther = bus.on('ping', () => {
      order.push('other');
    });

    // emit snapshots listeners via Array.from(set), so both run on the first emit,
    // and neither runs on the subsequent emit.
    bus.emit('ping', 1);
    expect(order).toEqual(['self', 'other']);
    bus.emit('ping', 2);
    expect(order).toEqual(['self', 'other']);
  });

  it('disposing once() before emit prevents handler from firing', () => {
    const bus = new EventBus<Events>();
    const spy = vi.fn();
    const sub = bus.once('msg', spy);
    sub.dispose();
    bus.emit('msg', 'never');
    expect(spy).not.toHaveBeenCalled();
  });

  it('propagates synchronous listener errors without swallowing them', () => {
    const bus = new EventBus<Events>();
    bus.on('ping', () => {
      throw new Error('listener-boom');
    });
    expect(() => bus.emit('ping', 1)).toThrow('listener-boom');
  });
});

describe('align.ts: computeAlignedPositions & computeDistributedPositions', () => {
  const mixedItems: AlignableItem[] = [
    { id: 'a', x: 100, y: 100, width: 80, height: 40 }, // L=60, R=140, T=80, B=120
    { id: 'b', x: 250, y: 200, width: 120, height: 60 }, // L=190, R=310, T=170, B=230
    { id: 'c', x: 400, y: 150, width: 60, height: 80 }, // L=370, R=430, T=110, B=190
  ];

  it('returns empty array for empty or single-item inputs', () => {
    const types: AlignType[] = ['left', 'right', 'top', 'bottom', 'center-x', 'center-y'];
    for (const t of types) {
      expect(computeAlignedPositions([], t)).toEqual([]);
      expect(computeAlignedPositions([mixedItems[0]!], t)).toEqual([]);
    }
  });

  it('aligns mixed-size items accurately across all 6 AlignType values', () => {
    // Bounds: minLeft=60, maxRight=430, centerX=245, minTop=80, maxBottom=230, centerY=155
    const byId = (res: Array<{ id: string; value: [number, number] }>) => new Map(res.map((r) => [r.id, r.value]));

    const left = byId(computeAlignedPositions(mixedItems, 'left'));
    expect(left.has('a')).toBe(false); // already at left edge 60 + 40 = 100
    expect(left.get('b')).toEqual([120, 200]); // 60 + 60
    expect(left.get('c')).toEqual([90, 150]); // 60 + 30

    const right = byId(computeAlignedPositions(mixedItems, 'right'));
    expect(right.get('a')).toEqual([390, 100]); // 430 - 40
    expect(right.get('b')).toEqual([370, 200]); // 430 - 60
    expect(right.has('c')).toBe(false); // already at right edge

    const top = byId(computeAlignedPositions(mixedItems, 'top'));
    expect(top.has('a')).toBe(false);
    expect(top.get('b')).toEqual([250, 110]); // 80 + 30
    expect(top.get('c')).toEqual([400, 120]); // 80 + 40

    const bottom = byId(computeAlignedPositions(mixedItems, 'bottom'));
    expect(bottom.get('a')).toEqual([100, 210]); // 230 - 20
    expect(bottom.has('b')).toBe(false);
    expect(bottom.get('c')).toEqual([400, 190]); // 230 - 40

    const cx = byId(computeAlignedPositions(mixedItems, 'center-x'));
    expect(cx.get('a')).toEqual([245, 100]);
    expect(cx.get('b')).toEqual([245, 200]);
    expect(cx.get('c')).toEqual([245, 150]);

    const cy = byId(computeAlignedPositions(mixedItems, 'center-y'));
    expect(cy.get('a')).toEqual([100, 155]);
    expect(cy.get('b')).toEqual([250, 155]);
    expect(cy.get('c')).toEqual([400, 155]);
  });

  it('aligns equal-size items consistently', () => {
    const eq: AlignableItem[] = [
      { id: 'n1', x: 50, y: 20, width: 100, height: 40 },
      { id: 'n2', x: 250, y: 120, width: 100, height: 40 },
    ];
    expect(computeAlignedPositions(eq, 'left')).toEqual([{ id: 'n2', value: [50, 120] }]);
    expect(computeAlignedPositions(eq, 'center-x')).toEqual([
      { id: 'n1', value: [150, 20] },
      { id: 'n2', value: [150, 120] },
    ]);
  });

  it('distributes horizontally and vertically with and without explicit gap', () => {
    const twoItems: AlignableItem[] = [
      { id: 'x1', x: 100, y: 50, width: 40, height: 20 },
      { id: 'x2', x: 200, y: 90, width: 40, height: 20 },
    ];
    // 2 items without gap => no-op
    expect(computeDistributedPositions(twoItems, 'horizontal')).toEqual([]);
    expect(computeDistributedPositions(twoItems, 'vertical')).toEqual([]);
    // 2 items with explicit gap => works
    expect(computeDistributedPositions(twoItems, 'horizontal', 10)).toEqual([{ id: 'x2', value: [150, 90] }]);
    expect(computeDistributedPositions(twoItems, 'vertical', 30)).toEqual([{ id: 'x2', value: [200, 100] }]);

    // Negative gap (overlap)
    expect(computeDistributedPositions(twoItems, 'horizontal', -10)).toEqual([{ id: 'x2', value: [130, 90] }]);

    // 3 items auto-distribute horizontal: first=[80..120], last=[380..420], span=340, totalW=120, spacing=110
    const threeH: AlignableItem[] = [
      { id: 'n1', x: 100, y: 0, width: 40, height: 20 },
      { id: 'n2', x: 150, y: 0, width: 40, height: 20 },
      { id: 'n3', x: 400, y: 0, width: 40, height: 20 },
    ];
    expect(computeDistributedPositions(threeH, 'horizontal')).toEqual([{ id: 'n2', value: [250, 0] }]);

    // 3 items auto-distribute vertical: first=[0..20], last=[100..120], span=120, totalH=60, spacing=30
    const threeV: AlignableItem[] = [
      { id: 'n1', x: 0, y: 10, width: 40, height: 20 },
      { id: 'n2', x: 0, y: 20, width: 40, height: 20 },
      { id: 'n3', x: 0, y: 110, width: 40, height: 20 },
    ];
    expect(computeDistributedPositions(threeV, 'vertical')).toEqual([{ id: 'n2', value: [0, 60] }]);
  });

  it('breaks ties deterministically by element id when coordinates are equal', () => {
    const tied: AlignableItem[] = [
      { id: 'c', x: 100, y: 100, width: 40, height: 40 },
      { id: 'a', x: 100, y: 100, width: 40, height: 40 },
      { id: 'b', x: 100, y: 100, width: 40, height: 40 },
    ];
    // Sorted order must be a, b, c; 'a' stays at 100, 'b' moves to 150, 'c' moves to 200
    expect(computeDistributedPositions(tied, 'horizontal', 10)).toEqual([
      { id: 'b', value: [150, 100] },
      { id: 'c', value: [200, 100] },
    ]);
    expect(computeDistributedPositions(tied, 'vertical', 10)).toEqual([
      { id: 'b', value: [100, 150] },
      { id: 'c', value: [100, 200] },
    ]);
  });
});

describe('TopoClipboard', () => {
  function createNestedDoc(): TopoDocument {
    const doc = createMinimalDocument({
      groups: [makeGroup('g-parent', null), makeGroup('g-child', 'g-parent'), makeGroup('g-empty', null)],
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n-parent', type: 'card', groupId: 'g-parent', attrs: {} },
          { id: 'n-child', type: 'card', groupId: 'g-child', attrs: {} },
          { id: 'n-ext', type: 'card', groupId: null, attrs: {} },
        ],
        edges: [
          { id: 'e-in', type: 'link', source: 'n-parent', target: 'n-child', directed: true, attrs: {} },
          { id: 'e-cross', type: 'link', source: 'n-child', target: 'n-ext', directed: true, attrs: {} },
        ],
      },
    });
    doc.views[VIEW_KEY_NONE]!.positions = {
      'n-parent': [10, 20],
      'n-child': [30, 40],
      'n-ext': [200, 200],
    };
    return doc;
  }

  it('returns null when copying or cutting empty selection or unknown ids', () => {
    const storage = makeMemoryStorage();
    const cb = new TopoClipboard({ storage });
    const doc = createNestedDoc();
    const engine = makeFakeEngine(doc);

    expect(cb.copy(doc, [])).toBeNull();
    expect(cb.copy(doc, ['does-not-exist'])).toBeNull();
    expect(cb.cut(engine, [])).toBeNull();
    expect(cb.paste(engine)).toBeNull();
  });

  it('copies nested groups with descendants, member nodes, and internal edges only', () => {
    const storage = makeMemoryStorage();
    const cb = new TopoClipboard({ storage });
    const doc = createNestedDoc();

    const payload = cb.copy(doc, ['g-parent']);
    expect(payload).not.toBeNull();
    expect(payload!.groups.map((g) => g.id).sort()).toEqual(['g-child', 'g-parent']);
    expect(payload!.nodes.map((n) => n.id).sort()).toEqual(['n-child', 'n-parent']);
    expect(payload!.edges.map((e) => e.id)).toEqual(['e-in']);
    expect(payload!.positions['n-child']).toEqual([30, 40]);

    // Copying child group alone clears its dangling parentId
    const childOnly = cb.copy(doc, ['g-child']);
    expect(childOnly!.groups[0]!.parentId).toBeNull();
  });

  it('cuts an empty group cleanly and clears selection', () => {
    const storage = makeMemoryStorage();
    const cb = new TopoClipboard({ storage });
    const engine = makeFakeEngine(createNestedDoc());

    const cutPayload = cb.cut(engine, ['g-empty']);
    expect(cutPayload).not.toBeNull();
    expect(cutPayload!.groups.map((g) => g.id)).toEqual(['g-empty']);
    expect(engine.doc.groups.some((g) => g.id === 'g-empty')).toBe(false);
    expect(engine.setSelection).toHaveBeenCalledWith([]);
  });

  it('steps paste offsets on repeated pastes and respects selectPasted: false', () => {
    const storage = makeMemoryStorage();
    const cb = new TopoClipboard({ storage });
    const engine = makeFakeEngine(createNestedDoc());

    cb.copy(engine.doc, ['n-ext']);
    const p1 = cb.paste(engine, { offset: { x: 20, y: 10 } });
    expect(p1).not.toBeNull();
    expect(engine.doc.views[VIEW_KEY_NONE]!.positions[p1!.nodeIds[0]!]).toEqual([220, 210]);
    expect(engine.setSelection).toHaveBeenCalledTimes(1);

    const p2 = cb.paste(engine, { offset: { x: 20, y: 10 }, selectPasted: false });
    expect(p2).not.toBeNull();
    expect(engine.doc.views[VIEW_KEY_NONE]!.positions[p2!.nodeIds[0]!]).toEqual([240, 220]);
    // selectPasted: false must NOT call setSelection again
    expect(engine.setSelection).toHaveBeenCalledTimes(1);
    expect(p2!.nodeIds[0]).not.toBe(p1!.nodeIds[0]);
  });

  it('recovers from corrupted storage JSON and falls back to memory on quota errors', () => {
    const storage = makeMemoryStorage();
    storage.setItem('topokit:clipboard:v1', '{invalid-json');
    const cb = new TopoClipboard({ storage });
    expect(cb.read()).toBeNull();

    const doc = createNestedDoc();
    cb.copy(doc, ['n-ext']);
    // Corrupt persisted JSON after write => should recover via memoryFallback
    storage.setItem('topokit:clipboard:v1', 'not-json');
    expect(cb.read()?.nodes.map((n) => n.id)).toEqual(['n-ext']);

    // Storage quota error on setItem => falls back to memory
    const quotaStorage: TopoClipboardStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    const cbQuota = new TopoClipboard({ storage: quotaStorage });
    cbQuota.copy(doc, ['n-ext']);
    expect(cbQuota.read()?.nodes.map((n) => n.id)).toEqual(['n-ext']);
    cbQuota.clear();
    expect(cbQuota.read()).toBeNull();
  });
});

describe('binding-operators.ts', () => {
  const target = {
    id: 'srv-1',
    type: 'server',
    label: 'Web-01',
    attrs: {
      cpu: 75,
      ips: ['10.0.0.1', '10.0.0.2'],
      nested: { obj: { ok: true } },
    },
  };

  it('reads direct, attrs-prefixed, and nested array index paths', () => {
    expect(readBindingTargetPath(target, '')).toBeUndefined();
    expect(readBindingTargetPath(target, 'id')).toBe('srv-1');
    expect(readBindingTargetPath(target, 'type')).toBe('server');
    expect(readBindingTargetPath(target, 'label')).toBe('Web-01');
    expect(readBindingTargetPath({ id: 'x', type: 't', attrs: {} }, 'label')).toBeNull();
    expect(readBindingTargetPath(target, 'ips.0')).toBe('10.0.0.1');
    expect(readBindingTargetPath(target, 'attrs.ips.1')).toBe('10.0.0.2');
    expect(readBindingTargetPath(target, 'attrs.ips.9')).toBeUndefined();
    expect(readBindingTargetPath(target, 'attrs.cpu.deep')).toBeUndefined();
  });

  it('interpolates templates safely with missing fields, objects, and literals', () => {
    expect(interpolateTemplateString('', target)).toBe('');
    expect(interpolateTemplateString('Host {label} ({attrs.ips.0}) [{missing}]', target)).toBe(
      'Host Web-01 (10.0.0.1) []'
    );
    expect(interpolateTemplateString('Meta={attrs.nested.obj}', target)).toBe('Meta={"ok":true}');
    expect(interpolateTemplateString('plain text', target)).toBe('plain text');
  });

  it('formats numbers declaratively across all units and guards non-finite inputs', () => {
    expect(formatNumberDeclarative(Number.NaN, { op: 'number-format', unit: 'percent' })).toBe('');
    expect(formatNumberDeclarative(Number.POSITIVE_INFINITY, { op: 'number-format', unit: 'bps' })).toBe('');
    expect(formatNumberDeclarative(82.4, { op: 'number-format', unit: 'percent' })).toBe('82%');
    expect(formatNumberDeclarative(82.45, { op: 'number-format', unit: 'percent', decimals: 1 })).toBe('82.5%');
    expect(formatNumberDeclarative(0, { op: 'number-format', unit: 'bps' })).toBe('0 bps');
    expect(formatNumberDeclarative(1_500_000, { op: 'number-format', unit: 'bps', decimals: 1 })).toBe('1.5 Mbps');
    expect(formatNumberDeclarative(2048, { op: 'number-format', unit: 'bytes', decimals: 1 })).toBe('2.0 KB');
    expect(formatNumberDeclarative(42, { op: 'number-format', unit: 'ms' })).toBe('42 ms');
    expect(formatNumberDeclarative(2500, { op: 'number-format', unit: 'ms', decimals: 2 })).toBe('2.50 s');
    expect(formatNumberDeclarative(5, { op: 'number-format', unit: 'count' })).toBe('5');
    expect(formatNumberDeclarative(1200, { op: 'number-format', unit: 'count', decimals: 1 })).toBe('1.2K');
    expect(formatNumberDeclarative(3_400_000, { op: 'number-format', unit: 'count', decimals: 1 })).toBe('3.4M');
    expect(formatNumberDeclarative(2_000_000_000, { op: 'number-format', unit: 'count', decimals: 1 })).toBe('2.0B');
    expect(formatNumberDeclarative(12.345, { op: 'number-format', decimals: 2, suffix: 'x' })).toBe('12.35x');
    expect(formatNumberDeclarative(42, { op: 'number-format' })).toBe('42');
  });

  it('evaluates dict-map, range-map, number-format, and template with strict guards', () => {
    expect(
      applyBindingTransform('up', { op: 'dict-map', mapping: { up: '#0f0', down: '#f00' }, default: '#888' }, target)
    ).toBe('#0f0');
    expect(
      applyBindingTransform(undefined, { op: 'dict-map', mapping: { '': 'empty' }, default: 'other' }, target)
    ).toBe('empty');
    expect(applyBindingTransform(null, { op: 'dict-map', mapping: { up: '#0f0' }, default: '#888' }, target)).toBe(
      '#888'
    );

    const rangeSpec = { op: 'range-map' as const, breaks: [30, 70], values: ['low', 'mid', 'high'] };
    expect(applyBindingTransform(10, rangeSpec, target)).toBe('low');
    expect(applyBindingTransform('50', rangeSpec, target)).toBe('mid');
    expect(applyBindingTransform(70, rangeSpec, target)).toBe('high');
    // Strict guards: null / undefined / "" / boolean / NaN
    for (const bad of [null, undefined, '', '   ', true, false, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(applyBindingTransform(bad as unknown as number, rangeSpec, target)).toBeUndefined();
      expect(applyBindingTransform(bad as unknown as number, { op: 'number-format', unit: 'percent' }, target)).toBe(
        undefined
      );
    }
    expect(applyBindingTransform(50, { op: 'range-map', breaks: [], values: [] }, target)).toBeUndefined();
    expect(applyBindingTransform('ignored', { op: 'template', template: '{id}:{attrs.ips.0}' }, target)).toBe(
      'srv-1:10.0.0.1'
    );
  });
});

describe('migration.ts', () => {
  it('throws on non-object input payloads', () => {
    expect(() => migrateDocument(null)).toThrow(/E_MIGRATE_INVALID/);
    expect(() => migrateDocument('raw')).toThrow(/E_MIGRATE_INVALID/);
    expect(() => migrateDocument([])).toThrow(/E_MIGRATE_INVALID/);
  });

  it('migrates minimal legacy docs, renames deprecated fields, and breaks group cycles', () => {
    const res = migrateDocument({
      protocolVersion: '0.8.0',
      graph: {
        nodes: [
          { id: 'n1', parent: 'g1', attrs: { ok: true } },
          { id: 'n2', comboId: 'g2', attrs: null },
        ],
        edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
      },
      groups: [
        { id: 'g1', parent: 'g2', expandPolicy: { mode: 'invalid', expandPx: 'bad' } },
        { id: 'g2', parentId: 'g1' },
      ],
      styles: { assignments: { n1: ['cls-a'] } },
      theme: { themeId: 'custom' },
    });

    expect(res.migratedFrom).toBe('0.8.0');
    expect(res.doc.id).toBe('doc-migrated');
    expect(res.doc.graph.attrsPolicy).toBe('collab');
    expect(res.doc.graph.nodes[0]!.groupId).toBe('g1');
    expect(res.doc.graph.nodes[1]!.groupId).toBe('g2');
    expect(res.doc.graph.nodes[1]!.attrs).toEqual({});
    expect(res.doc.groups.find((g) => g.id === 'g2')!.parentId).toBeNull();
    expect(res.doc.groups.find((g) => g.id === 'g1')!.expandPolicy.expandPx).toBe(420);
    expect(res.doc.styles.classAssignments).toEqual({ n1: ['cls-a'] });
    expect(res.doc.theme.densityId).toBe('comfortable');
    expect(res.doc.theme.overridePolicy).toBe('auto-contrast');
    expect(res.doc.views[res.doc.activeView]).toBeDefined();
    expect(res.appliedSteps.some((s) => s.includes('cyclesBroken'))).toBe(true);
    expect(res.appliedSteps).toContain('styles.assignments->classAssignments');
  });

  it('verifyDocumentRoundTrip confirms canonical persistence idempotency', () => {
    const doc = createMinimalDocument({
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'n1', type: 'card', groupId: null, attrs: { k: 1 } }],
        edges: [],
      },
    });
    const rt = verifyDocumentRoundTrip(doc);
    expect(rt.ok).toBe(true);
    expect(rt.canonicalBefore).toBe(rt.canonicalAfter);
  });
});

describe('lens.ts: composeVisualLenses & RuntimeLensManager', () => {
  it('returns EMPTY_COMPOSED_LENS_STATE when no lenses are enabled', () => {
    const doc = createMinimalDocument();
    const theme = resolveTheme(LIGHT_THEME);
    const res = composeVisualLenses(doc, [{ id: 'off', enabled: false, priority: 10 }], theme);
    expect(res).toBe(EMPTY_COMPOSED_LENS_STATE);
  });

  it('merges multiple lenses by priority, handles group ancestors, badges, and flow animations', () => {
    const doc = createMinimalDocument({
      groups: [makeGroup('g-root', null), makeGroup('g-sub', 'g-root')],
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'n1', type: 'router', groupId: 'g-sub', attrs: { role: 'core' } },
          { id: 'n2', type: 'host', groupId: null, attrs: { role: 'edge' } },
        ],
        edges: [{ id: 'e1', type: 'link', source: 'n1', target: 'n2', directed: true, attrs: {} }],
      },
    });
    const theme = resolveTheme(DARK_THEME);

    const low: VisualLensSpec = {
      id: 'b-low',
      priority: 10,
      unmatchedPolicy: 'dim',
      nodeRules: [
        {
          when: { op: 'inGroup', groupIds: ['g-root'], deep: true },
          state: 'highlight',
          style: { fill: { token: 'color.primary' }, strokeWidth: { token: 'scalar.stroke' } },
          badges: [{ id: 'b1', anchor: 'top-right', fill: { token: 'color.danger' }, text: 'L' }],
        },
      ],
      edgeRules: [
        {
          when: { op: 'eq', path: 'id', value: 'e1' },
          state: 'highlight',
          flowAnimation: { enabled: true, speed: 2, color: { token: 'color.primary' } },
        },
      ],
    };

    const high: VisualLensSpec = {
      id: 'a-high',
      priority: 20,
      unmatchedPolicy: 'keep',
      nodeRules: [
        {
          when: { op: 'inGroup', groupIds: ['g-root'], deep: false },
          state: 'dim', // must NOT match n1 because n1 is in g-sub, not directly in g-root
        },
        {
          when: { op: 'eq', path: 'id', value: 'n1' },
          state: 'highlight',
          style: { fill: { literal: '#fff', adaptive: { dark: '#111111', light: '#eeeeee' } } },
          badges: [{ id: 'b1', anchor: 'top-right', fill: { token: 'color.alpha.ref' }, text: 'H' }],
        },
      ],
    };

    const composed = composeVisualLenses(doc, [high, low], theme);
    expect(composed.activeLensIds).toEqual(['b-low', 'a-high']);
    expect(composed.highlightedIds.has('n1')).toBe(true);
    expect(composed.highlightedIds.has('e1')).toBe(true);
    expect(composed.dimmedIds.has('n2')).toBe(true);
    expect(composed.nodeStyles.get('n1')).toEqual({ fill: '#111111', strokeWidth: 2 });
    // Badge with same id is replaced by higher-priority lens; alpha preserved in hex
    expect(composed.nodeBadges.get('n1')).toEqual([
      expect.objectContaining({ id: 'b1', text: 'H', fill: '#06B6D480', textColor: '#FFFFFF' }),
    ]);
    expect(composed.edgeFlows.get('e1')).toEqual({ enabled: true, speed: 2, color: '#06B6D4' });
  });

  it('RuntimeLensManager syncBatch ignores key-order differences and supports reset/clear/hasFlowAnimation', () => {
    const changes: string[][] = [];
    const mgr = new RuntimeLensManager((ids) => changes.push(ids));

    const l1 = createHighlightLens('lens-1', ['n1'], {
      priority: 10,
      flowAnimation: { enabled: true, speed: 1.5 },
    });
    const d1 = mgr.set(l1);
    expect(mgr.version).toBe(1);
    expect(mgr.hasFlowAnimation()).toBe(true);

    // Same content with reversed object key order must NOT bump version or notify
    const l1Reordered: VisualLensSpec = {
      edgeRules: l1.edgeRules,
      nodeRules: l1.nodeRules,
      unmatchedPolicy: l1.unmatchedPolicy,
      priority: l1.priority,
      name: l1.name,
      id: l1.id,
    };
    mgr.syncBatch([l1Reordered]);
    expect(mgr.version).toBe(1);
    expect(changes).toHaveLength(1);

    // Toggle disabled, remove via syncBatch, replaceAll, clear
    expect(mgr.setEnabled('missing', false)).toBe(false);
    expect(mgr.setEnabled('lens-1', true)).toBe(true); // no-op
    expect(mgr.version).toBe(1);
    expect(mgr.setEnabled('lens-1', false)).toBe(true);
    expect(mgr.hasFlowAnimation()).toBe(false);
    expect(mgr.getActive()).toHaveLength(0);

    mgr.syncBatch([], ['lens-1']);
    expect(mgr.list()).toHaveLength(0);

    d1.dispose(); // already removed => no-op
    mgr.replaceAll([createHighlightLens('a', ['n1']), createHighlightLens('b', ['n2'])]);
    expect(mgr.list().map((l) => l.id)).toEqual(['a', 'b']);

    mgr.clear();
    expect(mgr.list()).toHaveLength(0);
    const revAfterClear = mgr.version;
    mgr.clear(); // idempotent
    expect(mgr.version).toBe(revAfterClear);
  });
});

describe('theme.ts', () => {
  it('preserves alpha channel in token color hex output for rgba, 8-digit hex, and ref alpha', () => {
    const light = resolveTheme(LIGHT_THEME);
    const sheet: StyleSheetData = { classes: [], encodings: [], classAssignments: {}, overrides: {} };
    const styled = resolveElementStyle({
      elementId: 'n1',
      kind: 'node',
      templateDefaults: {
        fill: { token: 'color.translucent' },
        stroke: { token: 'color.hex8' },
        badgeFill: { token: 'color.alpha.ref' },
        strokeWidth: { token: 'scalar.stroke' },
        unknownToken: { token: 'does.not.exist' },
      } as unknown as Parameters<typeof resolveElementStyle>[0]['templateDefaults'],
      styleSheet: sheet,
      attrs: {},
      ancestorGroupClasses: [],
      stateBits: StateBit.Hover | StateBit.Highlighted | StateBit.Dimmed,
      theme: light,
      overridePolicy: 'keep',
    });

    expect(styled.props.fill).toBe('#10B98180');
    expect(styled.props.stroke).toBe('#11223380');
    expect(styled.props.badgeFill).toBe('#2563EB40');
    expect(styled.props.strokeWidth).toBe(3);
    expect(styled.props.unknownToken).toBe('does.not.exist');
    expect(styled.modifiers).toEqual(['hover', 'highlighted', 'dimmed']);
  });

  it('evaluates encodings with type, zoneKey, groupId, groupAncestors, and packEncodings', () => {
    const dark = resolveTheme(DARK_THEME);
    const sheet: StyleSheetData = {
      classes: [],
      encodings: [
        {
          id: 'doc-enc',
          appliesTo: 'node',
          priority: 20,
          when: {
            op: 'and',
            args: [
              { op: 'type', values: ['router'] },
              { op: 'inZone', zoneKeys: ['dmz'] },
              { op: 'inGroup', groupIds: ['g-root'], deep: true },
            ],
          },
          channels: {
            fill: { kind: 'constant', value: { token: 'color.danger' } },
          },
        },
      ],
      classAssignments: {},
      overrides: {},
    };

    const res = resolveElementStyle({
      elementId: 'r1',
      kind: 'node',
      type: 'router',
      zoneKey: 'dmz',
      groupId: 'g-child',
      groupAncestors: new Set(['g-child', 'g-root']),
      templateDefaults: { fill: { token: 'color.node.surface' } },
      styleSheet: sheet,
      packEncodings: [
        {
          id: 'pack-enc',
          appliesTo: 'node',
          priority: 5,
          channels: {
            stroke: {
              kind: 'threshold',
              path: 'attrs.load',
              thresholds: [50, 80],
              values: [{ token: 'color.node.border' }, { token: 'color.primary' }, { token: 'color.danger' }],
            },
            accent: {
              kind: 'sequential',
              path: 'attrs.load',
              domain: [0, 100],
              tokens: ['color.node.surface', 'color.primary', 'color.danger'],
              clamp: true,
            },
          } as unknown as NonNullable<Parameters<typeof resolveElementStyle>[0]['packEncodings']>[number]['channels'],
        },
      ],
      attrs: { load: 90 },
      ancestorGroupClasses: [],
      stateBits: 0,
      theme: dark,
      overridePolicy: 'auto-contrast',
    });

    expect(res.props.fill).toBe('#F59E0B');
    expect(res.props.stroke).toBe('#F59E0B');
    expect(res.props.accent).toBe('#F59E0B');
  });

  it('supports custom theme extends chain, rejects cyclic extends and forbidden metric tokens', () => {
    const registry = new Map<string, ThemeDefinition>();
    const child: ThemeDefinition = {
      id: 'corp-dark',
      name: 'Corp Dark',
      colorScheme: 'dark',
      extends: 'dark',
      primitives: { brand: '#7C3AED' },
      semantic: { 'color.primary': { ref: 'brand' } } as unknown as ThemeDefinition['semantic'],
    };
    registry.set('dark', DARK_THEME);
    registry.set('corp-dark', child);

    const resolved = resolveTheme(child, registry);
    expect(resolved.id).toBe('corp-dark');
    expect(resolved.colors.get('color.primary')).toEqual([124, 58, 237, 255]);
    expect(contrastRatioHex('#FFFFFF', '#000000')).toBeGreaterThan(20);

    // Metric token forbidden
    expect(() =>
      resolveTheme({
        id: 'bad-metric',
        name: 'Bad',
        colorScheme: 'light',
        primitives: {},
        semantic: { 'node.card.width': 200 } as unknown as ThemeDefinition['semantic'],
      })
    ).toThrow(/E_THEME_INVALID/);

    // Cyclic extends
    const cycA: ThemeDefinition = {
      id: 'cyc-a',
      name: 'A',
      colorScheme: 'dark',
      extends: 'cyc-b',
      primitives: {},
      semantic: {},
    };
    const cycB: ThemeDefinition = {
      id: 'cyc-b',
      name: 'B',
      colorScheme: 'dark',
      extends: 'cyc-a',
      primitives: {},
      semantic: {},
    };
    const cycReg = new Map([
      ['cyc-a', cycA],
      ['cyc-b', cycB],
    ]);
    expect(() => resolveTheme(cycA, cycReg)).toThrow(/Cyclic theme extends/);
  });
});

describe('validation.ts: semantic rules V-01..V-09, V-12 & FilterExpr edge cases', () => {
  it('detects V-02 (non-finite), V-07 (bad threshold), V-08 (unsafe regex), and V-09 (non-ascending breaks)', () => {
    const doc = createMinimalDocument({
      zoneDimensions: [
        {
          id: 'z-bad',
          label: 'Bad',
          resolver: { resolver: 'attr-range', params: { path: 'attrs.cpu', breaks: [80, 50] } },
          unmatched: 'other-zone',
          multiValue: 'first',
          arrangement: { kind: 'row' },
          innerLayout: { algorithm: 'grid' },
          padding: 16,
          gap: 20,
          growAnchor: 'center',
          emptyPolicy: 'remove',
          compactOnShrink: false,
        },
      ],
      styles: {
        classes: [],
        classAssignments: {},
        overrides: {},
        encodings: [
          {
            id: 'e-bad',
            appliesTo: 'node',
            priority: 1,
            when: { op: 'regex', path: 'label', pattern: '(a+)+' },
            channels: {
              fill: {
                kind: 'threshold',
                path: 'attrs.cpu',
                thresholds: [50, 50],
                values: [{ literal: '#111' }],
              },
            },
          },
        ],
      },
      filters: {
        clauses: [{ id: 'c1', enabled: true, expr: { op: 'regex', path: 'label', pattern: '(x*)*' } }],
      } as unknown as NonNullable<Parameters<typeof validateDocumentSemantic>[0]['filters']>,
    });
    doc.views[VIEW_KEY_NONE]!.positions['n1'] = [Number.NaN, 10];
    doc.views[VIEW_KEY_NONE]!.zoneFrames = {
      z: { frame: { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 10 }, locked: false },
    };
    doc.views[VIEW_KEY_NONE]!.viewport = { x: 0, y: 0, zoom: Number.NaN };

    const res = validateDocumentSemantic(doc);
    expect(res.ok).toBe(false);
    const rules = new Set(res.errors.map((e) => e.rule));
    expect(rules.has('V-02')).toBe(true);
    expect(rules.has('V-07')).toBe(true);
    expect(rules.has('V-08')).toBe(true);
    expect(rules.has('V-09')).toBe(true);
  });

  it('detects V-01, V-03, V-04 (cycle & depth > 8), V-05, V-06, and V-12', () => {
    const deepGroups: GroupRecord[] = Array.from({ length: 10 }, (_, i) =>
      makeGroup(`dg-${i}`, i === 0 ? null : `dg-${i - 1}`)
    );
    const doc = createMinimalDocument({
      activeView: 'zone:missing-dim',
      groups: [
        makeGroup('dup', null, {
          expandPolicy: { mode: 'auto', expandPx: 100, collapsePx: 100, manualStickiness: 'session' },
        }),
        makeGroup('c1', 'c2'),
        makeGroup('c2', 'c1'),
        ...deepGroups,
      ],
      graph: {
        attrsPolicy: 'collab',
        nodes: [{ id: 'dup', type: 'card', groupId: null, attrs: { huge: 'a'.repeat(65 * 1024) } }],
        edges: [{ id: 'e-dangling', type: 'link', source: 'dup', target: 'ghost', directed: true, attrs: {} }],
      },
    });
    const res = validateDocumentSemantic(doc);
    const rules = new Set(res.errors.map((e) => e.rule));
    expect(rules.has('V-01')).toBe(true);
    expect(rules.has('V-03')).toBe(true);
    expect(rules.has('V-04')).toBe(true);
    expect(rules.has('V-05')).toBe(true);
    expect(rules.has('V-06')).toBe(true);
    expect(rules.has('V-12')).toBe(true);
  });

  it('evaluates inGroup deep true/false and handles malformed/type-mismatched FilterExpr targets', () => {
    const target = { id: 'n1', type: 'srv', attrs: { count: '42', tagObj: { a: 1 }, arr: [1, 2] } };
    expect(
      evaluateFilterExpr({ op: 'inGroup', groupIds: ['g-root'], deep: true }, target, {
        groupId: 'g-leaf',
        groupAncestors: new Set(['g-leaf', 'g-root']),
      })
    ).toBe(true);
    expect(
      evaluateFilterExpr({ op: 'inGroup', groupIds: ['g-root'], deep: false }, target, {
        groupId: 'g-leaf',
        groupAncestors: new Set(['g-leaf', 'g-root']),
      })
    ).toBe(false);
    expect(evaluateFilterExpr({ op: 'gt', path: 'attrs.count', value: 10 }, target)).toBe(false);
    expect(evaluateFilterExpr({ op: 'contains', path: 'attrs.tagObj', value: 'a' }, target)).toBe(false);
    expect(evaluateFilterExpr({ op: 'in', path: 'attrs.arr', values: ['x'] }, target)).toBe(false);
    expect(evaluateFilterExpr({ op: 'nin', path: 'attrs.tagObj', values: ['x'] }, target)).toBe(true);
    expect(evaluateFilterExpr({ op: 'fn', name: 'missing' }, target)).toBe(false);
    expect(
      evaluateFilterExpr({ op: 'fn', name: 'custom' }, target, {
        filterFns: new Map([['custom', (t) => t.id === 'n1']]),
      })
    ).toBe(true);
    expect(() => evaluateFilterExpr({ op: 'regex', path: 'id', pattern: '(a+)+' }, target)).toThrow(/E_SEMANTIC/);
  });
});
