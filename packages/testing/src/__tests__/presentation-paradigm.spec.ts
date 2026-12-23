import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import topoDocumentSchema from '../../../../spec/topo-document.schema.json';
import {
  CommandVetoError,
  createHighlightLens,
  createTopoEngine,
  VIEW_KEY_NONE,
  type DomainPackDefinition,
  type TopoDocument,
  type TopoError,
  type TopoPluginDefinition,
  type VisualLensSpec,
} from '@nova-cbb/topo-core';
import { itNetPack } from '@nova-cbb/topo-preset-itnet';
import { buildSceneFrameIR } from '@nova-cbb/topo-scene';
import { exportDocumentToSvg } from '@nova-cbb/topo-export-svg';

function makeTestDoc(): TopoDocument {
  const engine = createTopoEngine();
  const doc = engine.serialize();
  doc.graph.nodes = [
    {
      id: 'n-core',
      type: 'telemetry-card',
      label: 'Core-GW',
      groupId: null,
      zIndex: 2,
      attrs: {
        ip: '10.1.0.1',
        status: 'up',
        cpu: 86.4,
        bwBps: 2_500_000_000,
        cidrTier: 'backbone',
      },
    },
    {
      id: 'n-edge',
      type: 'telemetry-card',
      label: 'Edge-SW',
      groupId: null,
      zIndex: 1,
      attrs: {
        ip: '10.2.0.9',
        status: 'down',
        cpu: 32,
        bwBps: 450_000_000,
        cidrTier: 'access',
      },
    },
  ];
  doc.graph.edges = [
    {
      id: 'e-uplink',
      type: 'telemetry-link',
      source: 'n-core',
      target: 'n-edge',
      directed: true,
      zIndex: 1,
      attrs: { latencyMs: 1250 },
    },
  ];
  doc.views[VIEW_KEY_NONE]!.positions = {
    'n-core': [120, 140],
    'n-edge': [380, 140],
  };
  return doc;
}

const telemetryPlugin: TopoPluginDefinition = {
  name: 'test-telemetry-plugin',
  version: '1.0.0',
  setup(ctx) {
    ctx.icons.register({
      name: 'telemetry-chip',
      viewBox: 24,
      svgPath: 'M 4 4 L 20 4 L 20 20 L 4 20 Z',
    });
    ctx.zoneResolvers.register('telemetry/tier', (node) => {
      const tier = node.attrs.cidrTier;
      return typeof tier === 'string' ? { zoneKey: tier, label: `Tier:${tier.toUpperCase()}` } : null;
    });
    ctx.filterFns.register('telemetry/high-bw', (target, args) => {
      const threshold = typeof args?.[0] === 'number' ? args[0] : 1_000_000_000;
      const bw = target.attrs.bwBps;
      return typeof bw === 'number' && bw >= threshold;
    });
    ctx.bindingMappers.register('telemetry/upper', (val) => (typeof val === 'string' ? val.toUpperCase() : val));
  },
};

const telemetryPack: DomainPackDefinition = {
  name: 'telemetry-pack',
  version: '1.0.0',
  plugins: [telemetryPlugin],
  nodeTemplates: [
    {
      type: 'telemetry-card',
      size: { width: 180, height: 72 },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 8,
          fill: { token: 'color.node.surface' },
          stroke: { token: 'color.node.border' },
          strokeWidth: 1.6,
        },
        {
          kind: 'icon',
          id: 'chip',
          box: { x: 10, y: 12, w: 20, h: 20 },
          icon: 'telemetry-chip',
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 36, y: 10, w: -12, h: 16 },
          text: { template: '{label} [{attrs.ip}]' },
          font: { token: 'font.node.title' },
          color: { token: 'color.text.primary' },
        },
        {
          kind: 'text',
          id: 'subtitle',
          box: { x: 36, y: 30, w: -12, h: 14 },
          text: {
            bind: 'attrs.bwBps',
            transform: { op: 'number-format', unit: 'bps', decimals: 1 },
          },
          font: { token: 'font.node.caption' },
          color: { token: 'color.text.secondary' },
        },
        {
          kind: 'bar',
          id: 'cpu-bar',
          box: { x: 10, y: 54, w: -10, h: 6 },
          value: { bind: 'attrs.cpu' },
          max: 100,
          fill: { token: 'color.bar.normal' },
          track: { token: 'color.bar.track' },
          thresholds: { warning: 0.5, critical: 0.8 },
        },
        {
          kind: 'badge',
          id: 'status-badge',
          anchor: 'top-right',
          text: {
            bind: 'attrs.status',
            transform: {
              op: 'dict-map',
              mapping: { up: '', down: 'DOWN' },
              default: 'UNK',
            },
            fn: 'telemetry/upper',
          },
          fill: { token: 'color.level.critical' },
          lod: { essential: true },
        },
      ],
    },
  ],
  edgeTemplates: [
    {
      type: 'telemetry-link',
      line: { width: 2, color: { token: 'color.edge.default' } },
      arrow: { target: 'triangle' },
      label: {
        text: {
          bind: 'attrs.latencyMs',
          transform: { op: 'number-format', unit: 'ms', decimals: 2 },
        },
        font: { token: 'font.edge.label' },
        color: { token: 'color.text.primary' },
      },
    },
  ],
  encodings: [
    {
      id: 'telemetry-status-border',
      appliesTo: 'node',
      priority: 10,
      channels: {
        stroke: {
          kind: 'categorical',
          path: 'attrs.status',
          mapping: {
            up: { token: 'color.level.normal' },
            down: { token: 'color.level.critical' },
          },
        },
      },
    },
  ],
  zoneDimensions: [
    {
      id: 'tier',
      label: 'CIDR Tier',
      resolver: { resolver: 'telemetry/tier', params: {} },
      unmatched: 'other-zone',
      multiValue: 'first',
      arrangement: { kind: 'row' },
      innerLayout: { algorithm: 'grid' },
      padding: 24,
      gap: 32,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    },
  ],
  legend: {
    sections: [
      {
        id: 'status-sec',
        title: 'Status',
        source: { kind: 'encoding', ruleId: 'telemetry-status-border', channel: 'stroke' },
        showCounts: true,
      },
    ],
    interaction: 'toggle-filter',
    position: 'bottom-left',
  },
};

describe('Presentation Paradigm v2.0 (Zero-DOM + Pure JSON)', () => {
  it('closes DomainPack encodings/legend, custom zoneResolvers/filterFns/bindingMappers, and local tx hooks', () => {
    let vetoArmed = false;
    const guardPlugin: TopoPluginDefinition = {
      name: 'local-tx-guard',
      version: '1.0.0',
      setup(ctx) {
        ctx.txHooks.registerLocal('audit-and-veto', (tx) => {
          if (vetoArmed) {
            tx.veto('Locked by presentation policy');
          }
          const movedOp = tx.appliedOps.find((op) => op.op === 'position.set');
          if (movedOp && movedOp.op === 'position.set') {
            tx.apply({
              op: 'extension.set',
              plugin: 'local-tx-guard',
              value: { lastMovedId: movedOp.id },
            });
          }
        });
      },
    };

    const engine = createTopoEngine({
      domainPacks: [telemetryPack],
      plugins: [guardPlugin],
    });
    engine.load(makeTestDoc());

    // 1. DomainPack legend 与 encodings 自动生效
    const loadedDoc = engine.getDocument();
    expect(loadedDoc.legend?.sections[0]?.id).toBe('status-sec');
    expect(loadedDoc.styles.encodings.some((e) => e.id === 'telemetry-status-border')).toBe(true);

    // 2. 自定义命名空间 ZoneResolver 正常投影
    engine.execute('zone.switchDimension', { dimensionId: 'tier' });
    const zoneProj = engine.zones.getProjection();
    expect(zoneProj.zones.get('backbone')?.label).toBe('Tier:BACKBONE');
    expect(zoneProj.nodeZone.get('n-core')).toBe('backbone');
    expect(zoneProj.nodeZone.get('n-edge')).toBe('access');

    // 3. 本地事务钩子：同事务追加 AtomicOp，且一次 Undo 完整原子回退
    engine.execute('node.move', { ids: ['n-core'], delta: { x: 30, y: 0 } });
    expect(engine.getDocument().extensions?.['local-tx-guard']).toEqual({ lastMovedId: 'n-core' });
    engine.history.undo();
    expect(engine.getDocument().extensions?.['local-tx-guard']).toBeUndefined();

    // 4. 本地事务钩子 veto 产出结构化 CommandVetoError 并发射 error 事件，且不拦截 origin === 'remote'
    const capturedErrors: TopoError[] = [];
    engine.events.on('error', (err) => capturedErrors.push(err));
    vetoArmed = true;
    let caughtErr: unknown;
    try {
      engine.execute('node.move', { ids: ['n-core'], delta: { x: 15, y: 0 } });
    } catch (e) {
      caughtErr = e;
    }
    expect(caughtErr).toBeInstanceOf(CommandVetoError);
    expect((caughtErr as CommandVetoError).code).toBe('E_COMMAND_VETOED');
    expect((caughtErr as CommandVetoError).hookId).toBe('audit-and-veto');
    expect(capturedErrors.some((e) => e.code === 'E_COMMAND_VETOED')).toBe(true);
    expect(() =>
      engine.execute(
        'node.move',
        { ids: ['n-core'], delta: { x: 15, y: 0 } },
        { origin: 'remote', recordHistory: false }
      )
    ).not.toThrow();
  });

  it('supports batch lens sync without wiping plugin lenses, createHighlightLens helper, and headless domainPack icons in SVG', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = makeTestDoc();
    doc.graph.nodes[0]!.type = 'device-card';
    doc.graph.nodes[0]!.attrs = { deviceType: 'router', mgmtIp: '10.0.0.1', status: 'up' };
    engine.load(doc);

    // 插件注册自己的镜头
    engine.lenses.set({ id: 'plugin:owned', priority: 5, nodeRules: [] });

    let changeCount = 0;
    engine.events.on('lens:change', () => {
      changeCount += 1;
    });

    // Prop 侧批量同步 2 个镜头：只触发 1 次 lens:change，且保留 plugin:owned
    const propLensA = createHighlightLens('prop:a', ['n-core'], { priority: 20 });
    const propLensB = createHighlightLens('prop:b', ['n-edge'], { priority: 30 });
    engine.lenses.syncBatch([propLensA, propLensB], []);
    expect(changeCount).toBe(1);
    expect(engine.lenses.list().map((l) => l.id)).toEqual(['plugin:owned', 'prop:a', 'prop:b']);

    // Prop 侧移除 prop:a，仍保留 plugin:owned
    engine.lenses.syncBatch([propLensB], ['prop:a']);
    expect(changeCount).toBe(2);
    expect(engine.lenses.list().map((l) => l.id)).toEqual(['plugin:owned', 'prop:b']);

    // 无 engine 实例的无头 SVG 导出直接读取 itNetPack.icons 声明式矢量图标
    const headlessSvg = exportDocumentToSvg(engine.serialize(), engine.theme.getCurrent(), {
      domainPacks: [itNetPack],
    });
    expect(headlessSvg).toContain('M12 2a10 10 0 1 0 0 20');
  });

  it('compiles unified SceneFrameIR and exports matching zero-DOM vector SVG for custom JSON templates & zones', () => {
    const engine = createTopoEngine({ domainPacks: [telemetryPack] });
    engine.load(makeTestDoc());
    engine.execute('zone.switchDimension', { dimensionId: 'tier' });

    const frame = buildSceneFrameIR(engine.getDocument(), engine.theme.getCurrent(), {
      ignoreLod: true,
      nodeTemplates: (t) => engine.plugins.getNodeTemplate(t),
      edgeTemplates: (t) => engine.plugins.getEdgeTemplate(t),
      icons: (n) => engine.plugins.getIcon(n),
      zoneResolvers: (n) => engine.plugins.getZoneResolver(n),
      filterFns: (n) => engine.plugins.getFilterFn(n),
      bindingMappers: (n) => engine.plugins.getBindingMapper(n),
    });

    expect(frame.zones.length).toBe(2);
    const coreNode = frame.nodes.find((n) => n.id === 'n-core')!;
    const edgeNode = frame.nodes.find((n) => n.id === 'n-edge')!;
    expect(coreNode).toBeDefined();

    // 验证纯 JSON template 插值与 number-format (bps -> Gbps, ms -> s) 及 dict-map 角标
    const titlePrim = coreNode.primitives.find((p) => p.id === 'title' && p.kind === 'text');
    const subPrim = coreNode.primitives.find((p) => p.id === 'subtitle' && p.kind === 'text');
    const barPrim = coreNode.primitives.find((p) => p.id === 'cpu-bar' && p.kind === 'bar');
    const downBadge = edgeNode.primitives.find((p) => p.id === 'status-badge' && p.kind === 'badge');

    expect(titlePrim && titlePrim.kind === 'text' ? titlePrim.text : '').toBe('Core-GW [10.1.0.1]');
    expect(subPrim && subPrim.kind === 'text' ? subPrim.text : '').toBe('2.5 Gbps');
    // cpu = 86.4 > critical(0.8) → 自动命中 color.bar.critical 红色系而非 normal 绿色
    expect(barPrim && barPrim.kind === 'bar' ? barPrim.ratio : 0).toBeCloseTo(0.864, 3);
    expect(downBadge && downBadge.kind === 'badge' ? downBadge.text : '').toBe('DOWN');
    expect(frame.edges[0]?.visual.labelText).toBe('1.25 s');

    // 验证 SVG 导出器共享同一套 SceneFrameIR，完整输出分区框、自定义模板图元、图标 SVG path 与格式化文本
    const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), { engine });
    expect(svg).toContain('data-zone-key="backbone"');
    expect(svg).toContain('Tier:BACKBONE (1)');
    expect(svg).toContain('Core-GW [10.1.0.1]');
    expect(svg).toContain('2.5 Gbps');
    expect(svg).toContain('1.25 s');
    expect(svg).toContain('M 4 4 L 20 4 L 20 20 L 4 20 Z');
    expect(svg).toContain('>DOWN<');
  });

  it('composes pure-JSON VisualLens stack ephemerally without polluting Undo, and validates persisted savedLenses via JSON Schema', () => {
    const engine = createTopoEngine({ domainPacks: [telemetryPack] });
    engine.load(makeTestDoc());

    const lowPriorityFilterLens: VisualLensSpec = {
      id: 'lens:dim-all-edges',
      priority: 10,
      edgeRules: [{ when: { op: 'exists', path: 'id' }, state: 'dim' }],
    };

    const highPriorityBandwidthLens: VisualLensSpec = {
      id: 'lens:high-bw-focus',
      priority: 50,
      unmatchedPolicy: 'dim',
      nodeRules: [
        {
          when: { op: 'fn', name: 'telemetry/high-bw', args: [1_000_000_000] },
          state: 'highlight',
          style: { strokeWidth: { literal: 3.2 } },
          badges: [
            {
              id: 'lens-hot',
              anchor: 'bottom-right',
              text: 'HOT',
              fill: { token: 'color.level.warning' },
            },
          ],
        },
      ],
      edgeRules: [
        {
          when: { op: 'eq', path: 'id', value: 'e-uplink' },
          state: 'highlight',
          flowAnimation: { enabled: true, speed: 1.5 },
        },
      ],
    };

    // 瞬态开启两个镜头：不写入 Undo 历史栈
    engine.lenses.set(lowPriorityFilterLens);
    engine.lenses.set(highPriorityBandwidthLens);
    expect(engine.history.canUndo).toBe(false);

    const composed = engine.lenses.compose();
    expect(composed.highlightedIds.has('n-core')).toBe(true);
    expect(composed.dimmedIds.has('n-edge')).toBe(true);
    // 高优先级镜头覆盖低优先级镜头的 edge dim 状态
    expect(composed.highlightedIds.has('e-uplink')).toBe(true);
    expect(composed.dimmedIds.has('e-uplink')).toBe(false);
    expect(composed.edgeFlows.get('e-uplink')?.enabled).toBe(true);
    expect(composed.nodeBadges.get('n-core')?.[0]?.text).toBe('HOT');

    // 显式持久化至 ViewSettings.savedLenses 并通过 JSON Schema 严格校验
    engine.lenses.saveToView();
    expect(engine.history.canUndo).toBe(true);
    const serialized = engine.serialize();
    expect(serialized.views[VIEW_KEY_NONE]?.settings.savedLenses?.length).toBe(2);

    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const validate = ajv.compile(topoDocumentSchema);
    const valid = validate(serialized);
    expect(validate.errors).toBeNull();
    expect(valid).toBe(true);
  });
});
