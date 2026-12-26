import { describe, expect, it, vi } from 'vitest';
import { createTopoEngine } from '@kaiyangjs/core';
import { FrameworkAdapterBridge, GpuContextManager, type ManagedGpuInstance } from '@kaiyangjs/adapter-kit';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';

describe('FrameworkAdapterBridge lifecycle & prop sync', () => {
  it('skips redundant engine.load() when the same document reference is synced repeatedly', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const loadSpy = vi.spyOn(engine, 'load');
    const themeSpy = vi.spyOn(engine.theme, 'apply');
    const bridge = new FrameworkAdapterBridge(engine);

    const doc = createItNetDemoDocument();
    bridge.syncProps({ document: doc, theme: 'dark' });
    bridge.syncProps({ document: doc, theme: 'dark' });
    bridge.syncProps({});

    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(themeSpy).toHaveBeenCalledTimes(1);

    // Passing a new document object reference triggers reload and re-applies explicit theme
    const doc2 = createItNetDemoDocument();
    bridge.syncProps({ document: doc2, theme: 'light' });
    expect(loadSpy).toHaveBeenCalledTimes(2);
    expect(themeSpy).toHaveBeenCalledTimes(2);
    expect(engine.theme.getCurrent().id).toBe('light');

    bridge.dispose();
    engine.dispose();
  });

  it('switches zoneDimension temporarily when engine is already readonly and preserves readonly state afterwards', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const bridge = new FrameworkAdapterBridge(engine);

    const doc = createItNetDemoDocument();
    bridge.syncProps({ document: doc, readonly: true });
    expect(engine.isReadonly()).toBe(true);

    bridge.syncProps({ document: doc, readonly: true, zoneDimension: 'deviceType' });
    expect(engine.zones.getActiveDimensionId()).toBe('deviceType');
    expect(engine.isReadonly()).toBe(true);

    // Syncing same zoneDimension is a no-op
    const execSpy = vi.spyOn(engine, 'execute');
    bridge.syncProps({ document: doc, readonly: true, zoneDimension: 'deviceType' });
    expect(execSpy).not.toHaveBeenCalled();

    bridge.dispose();
    engine.dispose();
  });

  it('is safe to call dispose() twice and stops emitting selection events after disposal', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const emitted: Array<readonly string[]> = [];
    const bridge = new FrameworkAdapterBridge(engine, {
      onSelectionEmit: (ids) => emitted.push(ids),
    });

    engine.load(createItNetDemoDocument());
    engine.selection.set(['sw-core-01'], 'local');
    expect(emitted).toEqual([['sw-core-01']]);

    expect(() => {
      bridge.dispose();
      bridge.dispose();
    }).not.toThrow();

    engine.selection.set(['srv-k8s-01'], 'local');
    expect(emitted).toHaveLength(1);
    engine.dispose();
  });

  it('forwards internal selection changes while suppressing echo for prop-driven changes', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const emitted: Array<readonly string[]> = [];
    const bridge = new FrameworkAdapterBridge(engine, {
      onSelectionEmit: (ids) => emitted.push(ids),
    });

    const doc = createItNetDemoDocument();
    bridge.syncProps({ document: doc, selection: ['rt-wan-01'] });
    expect(emitted).toEqual([]);

    // Same set in different order skips selection sync
    bridge.syncProps({ document: doc, selection: ['sw-core-01', 'rt-wan-01'] });
    bridge.syncProps({ document: doc, selection: ['rt-wan-01', 'sw-core-01'] });
    expect(emitted).toEqual([]);

    // Internal change emits
    engine.selection.set(['fw-dmz-01'], 'local');
    expect(emitted).toEqual([['fw-dmz-01']]);

    bridge.dispose();
    engine.dispose();
  });
});

describe('GpuContextManager capacity, eviction, restore, and release', () => {
  const makeInst = (id: string, visible: boolean, activeAt: number, log: string[]): ManagedGpuInstance => ({
    id,
    isVisible: () => visible,
    lastActiveAt: () => activeAt,
    freezeToSnapshot: () => log.push(`freeze:${id}`),
    restoreContext: () => log.push(`restore:${id}`),
  });

  it('defaults to maxActiveContexts=12 and evicts exactly 1 victim on the 13th acquire', () => {
    const mgr = new GpuContextManager();
    const log: string[] = [];

    for (let i = 1; i <= 12; i++) {
      mgr.acquire(makeInst(`inst-${i}`, true, i * 10, log));
    }
    expect(mgr.activeCount).toBe(12);
    expect(log).toEqual([]);

    mgr.acquire(makeInst('inst-13', true, 200, log));
    expect(mgr.activeCount).toBe(12);
    expect(mgr.isFrozen('inst-1')).toBe(true);
    expect(log).toEqual(['freeze:inst-1']);
  });

  it('evicts the oldest invisible instance before newer invisible or visible ones and never evicts protectedId', () => {
    const mgr = new GpuContextManager(1);
    const log: string[] = [];

    mgr.acquire(makeInst('vis-old', true, 10, log));
    mgr.acquire(makeInst('hid-new', false, 90, log));
    expect(mgr.isFrozen('vis-old')).toBe(true);
    expect(mgr.isFrozen('hid-new')).toBe(false);

    // Re-acquiring already active instance must not call restoreContext
    mgr.acquire(makeInst('hid-new', false, 95, log));
    expect(log.filter((e) => e.startsWith('restore:'))).toEqual([]);

    // Adding a third instance protects itself even when invisible
    mgr.acquire(makeInst('hid-oldest-protected', false, 1, log));
    expect(mgr.isFrozen('hid-new')).toBe(true);
    expect(mgr.isFrozen('hid-oldest-protected')).toBe(false);
    expect(mgr.activeCount).toBe(1);
  });

  it('releases active and frozen instances cleanly and ignores unknown release ids', () => {
    const mgr = new GpuContextManager(1);
    const log: string[] = [];

    mgr.acquire(makeInst('a', true, 1, log));
    mgr.acquire(makeInst('b', true, 2, log));
    expect(mgr.isFrozen('a')).toBe(true);
    expect(mgr.activeCount).toBe(1);

    mgr.release('a');
    expect(mgr.isFrozen('a')).toBe(false);
    expect(mgr.activeCount).toBe(1);

    mgr.release('b');
    expect(mgr.activeCount).toBe(0);

    // Safe no-op on unknown or double-released ids
    expect(() => {
      mgr.release('b');
      mgr.release('missing');
    }).not.toThrow();
  });

  it('terminates safely when maxActiveContexts is 0 and only the protected instance exists', () => {
    const mgr = new GpuContextManager(0);
    const log: string[] = [];
    mgr.acquire(makeInst('only', true, 1, log));
    expect(mgr.activeCount).toBe(1);
    expect(mgr.isFrozen('only')).toBe(false);
  });
});
