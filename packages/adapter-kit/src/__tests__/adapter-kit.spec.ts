import { describe, expect, it } from 'vitest';
import { createTopoEngine } from '@nova-cbb/topo-core';
import { FrameworkAdapterBridge, GpuContextManager, type ManagedGpuInstance } from '@nova-cbb/topo-adapter-kit';
import { createItNetDemoDocument, itNetPack } from '@nova-cbb/topo-preset-itnet';

describe('FrameworkAdapterBridge prop diffing & selection anti-loop', () => {
  it('syncs document, theme, zoneDimension, readonly, and prevents v-model:selection echo loops', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const emittedSelections: Array<readonly string[]> = [];

    const bridge = new FrameworkAdapterBridge(engine, {
      onSelectionEmit: ids => emittedSelections.push(ids),
    });

    const doc = createItNetDemoDocument();
    bridge.syncProps({
      document: doc,
      theme: 'light',
      zoneDimension: 'subnet',
      selection: ['fw-border-01', 'sw-core-01'],
      readonly: true,
    });

    expect(engine.theme.getCurrent().id).toBe('light');
    expect(engine.zones.getActiveDimensionId()).toBe('subnet');
    expect(engine.isReadonly()).toBe(true);
    expect(engine.selection.getIds()).toEqual(['fw-border-01', 'sw-core-01']);
    // 来自外部 Props 同步的 selection 不应反向回弹 emit（防双向绑定死循环）
    expect(emittedSelections).toHaveLength(0);

    // 顺序打乱但集合相等的 selection 再次传入应直接跳过
    bridge.syncProps({
      document: doc,
      theme: 'light',
      zoneDimension: 'subnet',
      selection: ['sw-core-01', 'fw-border-01'],
      readonly: true,
    });
    expect(emittedSelections).toHaveLength(0);

    // 引擎内部交互修改选中集时应正常向上层框架派发
    engine.selection.set(['srv-app-01'], 'local');
    expect(emittedSelections).toEqual([['srv-app-01']]);

    // 切换到一个内嵌 themeId: 'dark' 的新文档时，显式传入的 theme: 'light' prop 必须继续生效
    const doc2 = createItNetDemoDocument();
    expect(doc2.theme.themeId).toBe('dark');
    bridge.syncProps({
      document: doc2,
      theme: 'light',
      zoneDimension: 'subnet',
      selection: ['srv-app-01'],
      readonly: true,
    });
    expect(engine.theme.getCurrent().id).toBe('light');

    bridge.dispose();
    engine.dispose();
  });
});

describe('GpuContextManager WebGL context cap eviction (R-08)', () => {
  it('evicts invisible and least-recently-active instances first and restores on re-acquire', () => {
    const mgr = new GpuContextManager(2);
    const log: string[] = [];

    const makeInst = (id: string, visible: boolean, activeAt: number): ManagedGpuInstance => ({
      id,
      isVisible: () => visible,
      lastActiveAt: () => activeAt,
      freezeToSnapshot: () => log.push(`freeze:${id}`),
      restoreContext: () => log.push(`restore:${id}`),
    });

    const inst1 = makeInst('tab-visible-old', true, 100);
    const inst2 = makeInst('tab-hidden-recent', false, 500);
    const inst3 = makeInst('tab-visible-new', true, 900);

    mgr.acquire(inst1);
    mgr.acquire(inst2);
    expect(mgr.activeCount).toBe(2);

    // 超出上限 2：尽管 inst2 更近活跃，但因其不可见（后台 Tab），优先冻结 inst2
    mgr.acquire(inst3);
    expect(mgr.activeCount).toBe(2);
    expect(mgr.isFrozen('tab-hidden-recent')).toBe(true);
    expect(log).toEqual(['freeze:tab-hidden-recent']);

    // 重新切回 inst2 时恢复其上下文，并冻结可见中最久未活跃的 inst1
    const inst2Visible = makeInst('tab-hidden-recent', true, 1200);
    mgr.acquire(inst2Visible);
    expect(mgr.isFrozen('tab-hidden-recent')).toBe(false);
    expect(mgr.isFrozen('tab-visible-old')).toBe(true);
    expect(log).toEqual([
      'freeze:tab-hidden-recent',
      'restore:tab-hidden-recent',
      'freeze:tab-visible-old',
    ]);
  });
});
