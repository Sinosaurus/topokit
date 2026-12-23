import { describe, expect, it } from 'vitest';
import { createTopoEngine, type TopoEngineInstance, type TopoPluginDefinition } from '@nova-cbb/topo-core';

describe('Enterprise Plugin Microkernel (@nova-cbb/topo-core)', () => {
  it('binds engine into PluginSetupContext and supports icons, commands, renderLayers, contextMenu, layouts, validators', () => {
    let seenEngineId = '';
    const samplePlugin: TopoPluginDefinition<void, { tag: string }> = {
      name: 'enterprise-ext',
      version: '1.0.0',
      setup(ctx) {
        const eng = ctx.getEngine<TopoEngineInstance>();
        seenEngineId = eng?.id ?? '';

        ctx.icons.register({
          name: 'cloud-node',
          viewBox: 24,
          svgPath: 'M6 18h12a4 4 0 0 0 0-8',
        });

        ctx.commands.register<{ multiplier: number }, number>({
          id: 'ext.countNodes',
          label: 'Count Nodes',
          handler: (payload) => (eng?.getDocument().graph.nodes.length ?? 0) * (payload?.multiplier ?? 1),
        });

        ctx.renderLayers.register({
          id: 'layer-b',
          stage: 'afterNodes',
          order: 20,
          render: () => {},
        });
        ctx.renderLayers.register({
          id: 'layer-a',
          stage: 'afterNodes',
          order: 5,
          render: () => {},
        });

        ctx.contextMenu.register({
          id: 'menu-inspect',
          target: 'node',
          label: 'Inspect Node',
          order: 10,
          when: (mctx) => Boolean(mctx.targetId),
          run: () => {},
        });

        ctx.layouts.register('custom-line', (doc) => {
          const pos: Record<string, [number, number]> = {};
          doc.graph.nodes.forEach((n, idx) => {
            pos[n.id] = [idx * 100, 0];
          });
          return pos;
        });

        ctx.validators.register('non-empty-label', (doc) =>
          doc.graph.nodes
            .filter((n) => !n.label)
            .map((n) => ({ code: 'EMPTY_LABEL', message: `Node ${n.id} missing label`, elementId: n.id }))
        );

        return { tag: 'ok' };
      },
    };

    const engine = createTopoEngine({ id: 'ent-1', plugins: [samplePlugin] });
    expect(seenEngineId).toBe('ent-1');
    expect(engine.plugins.getApi<{ tag: string }>('enterprise-ext')?.tag).toBe('ok');
    expect(engine.plugins.getIcon('cloud-node')?.svgPath).toContain('M6 18');
    expect(engine.plugins.getIcon('custom/cloud-node')?.name).toBe('cloud-node');

    engine.transaction('add-node', (apply) => {
      apply({ op: 'node.add', node: { id: 'n1', type: 'box', label: '', groupId: null, attrs: {} } });
    });

    expect(engine.plugins.executeCommand('ext.countNodes', { multiplier: 3 })).toBe(3);
    expect(engine.plugins.getRenderLayers('afterNodes').map((l) => l.id)).toEqual(['layer-a', 'layer-b']);
    expect(
      engine.plugins.getContextMenuItems({
        kind: 'node',
        targetId: 'n1',
        selectedNodeIds: ['n1'],
        selectedEdgeIds: [],
      })
    ).toHaveLength(1);
    expect(engine.plugins.getLayout('custom-line')?.(engine.getDocument())).toEqual({ n1: [0, 0] });
    expect(engine.plugins.runValidators(engine.getDocument())).toHaveLength(1);

    // 卸载插件后自动回收所有扩展点
    engine.plugins.unload('enterprise-ext');
    expect(engine.plugins.getIcon('cloud-node')).toBeUndefined();
    expect(engine.plugins.getRenderLayers('afterNodes')).toHaveLength(0);
    expect(engine.plugins.getLayout('custom-line')).toBeUndefined();
    expect(engine.plugins.runValidators(engine.getDocument())).toHaveLength(0);
    expect(() => engine.plugins.executeCommand('ext.countNodes')).toThrow('E_PLUGIN_COMMAND');
  });

  it('rolls back all registered extensions if plugin setup throws', () => {
    const faultyPlugin: TopoPluginDefinition = {
      name: 'faulty-ext',
      version: '1.0.0',
      setup(ctx) {
        ctx.icons.register({ name: 'temp-icon', svgPath: 'M0 0L10 10' });
        ctx.commands.register({ id: 'temp.cmd', handler: () => 1 });
        throw new Error('setup-boom');
      },
    };

    const engine = createTopoEngine();
    expect(() => engine.plugins.loadAll([faultyPlugin])).toThrow('setup-boom');
    expect(engine.plugins.getIcon('temp-icon')).toBeUndefined();
    expect(() => engine.plugins.executeCommand('temp.cmd')).toThrow('E_PLUGIN_COMMAND');
  });
});
