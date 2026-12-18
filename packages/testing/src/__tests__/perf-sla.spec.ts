import { describe, expect, it } from 'vitest';
import { createHighlightLens, createTopoEngine, VIEW_KEY_NONE } from '@nova-cbb/topo-core';
import {
  evaluateNodeTemplate,
  FALLBACK_NODE_TEMPLATE,
  HybridSpatialIndex,
} from '@nova-cbb/topo-scene';
import { exportTiledTopologyToPng } from '@nova-cbb/topo-export-png';
import { createSeededRandom, generateSyntheticTopology } from '../index';

function nowMs(): number {
  const perf = (globalThis as { performance?: { now(): number } }).performance;
  return perf ? perf.now() : Date.now();
}

// 仅在 SLA_VERBOSE=1 时输出性能明细（bench:sla 默认开启），避免常规测试日志噪音
const SLA_VERBOSE =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.['SLA_VERBOSE'] === '1';

function logInfo(msg: string): void {
  if (!SLA_VERBOSE) return;
  const con = (globalThis as { console?: { info(s: string): void } }).console;
  con?.info(msg);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

describe('TopoKit 10k-Node SLA 性能压测套件', () => {
  const NODE_COUNT = 10_000;
  const EDGE_COUNT = 20_000;

  it('10,000 节点 / 20,000 边加载、模板求值、空间索引拾取与 O(1) 增量事务满足 SLA', () => {
    const doc = generateSyntheticTopology({
      nodeCount: NODE_COUNT,
      edgeCount: EDGE_COUNT,
      zoneCount: 8,
      seed: 2026,
    });

    // 1. 引擎加载 SLA
    const tLoad0 = nowMs();
    const engine = createTopoEngine();
    engine.load(doc);
    const loadMs = nowMs() - tLoad0;

    expect(engine.state.getNode('n-0')).toBeDefined();
    expect(engine.state.getNode(`n-${NODE_COUNT - 1}`)).toBeDefined();
    expect(loadMs).toBeLessThan(1500);

    // 2. 10,000 节点声明式模板求值（Full LOD 与 Dot LOD）
    const theme = engine.theme.getCurrent();
    const nodes = doc.graph.nodes;
    const positions = doc.views[VIEW_KEY_NONE]!.positions;

    const tTplFull0 = nowMs();
    let evaluatedFull = 0;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      const res = evaluateNodeTemplate({
        node,
        center: positions[node.id]!,
        template: FALLBACK_NODE_TEMPLATE,
        theme,
        zoom: 1.0,
      });
      if (res.lodMode === 'full' && res.primitives.length > 0) evaluatedFull += 1;
    }
    const tplFullMs = nowMs() - tTplFull0;

    const tTplDot0 = nowMs();
    let evaluatedDot = 0;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      const res = evaluateNodeTemplate({
        node,
        center: positions[node.id]!,
        template: FALLBACK_NODE_TEMPLATE,
        theme,
        zoom: 0.04,
      });
      if (res.lodMode === 'dot' && res.primitives.length === 1) evaluatedDot += 1;
    }
    const tplDotMs = nowMs() - tTplDot0;

    expect(evaluatedFull).toBe(NODE_COUNT);
    expect(evaluatedDot).toBe(NODE_COUNT);
    expect(tplFullMs).toBeLessThan(1000);
    expect(tplDotMs).toBeLessThan(400);

    // 3. 10,000 节点 HybridSpatialIndex 重建与 500 次随机拾取 p95 < 2.0 ms
    const index = new HybridSpatialIndex();

    const tBuild0 = nowMs();
    const boxes = nodes.map(n => {
      const [x, y] = positions[n.id]!;
      return {
        id: n.id,
        minX: x - 82,
        minY: y - 32,
        maxX: x + 82,
        maxY: y + 32,
        zIndex: 10,
        pickable: true,
      };
    });
    index.rebuild(boxes);
    const indexBuildMs = nowMs() - tBuild0;

    const rand = createSeededRandom(99);
    const hitSamples: number[] = [];
    for (let i = 0; i < 500; i++) {
      const qx = rand() * 4000;
      const qy = rand() * 3000;
      const th0 = nowMs();
      index.search({ x: qx, y: qy, width: 1, height: 1 });
      hitSamples.push(nowMs() - th0);
    }
    hitSamples.sort((a, b) => a - b);
    const hitP50Ms = percentile(hitSamples, 0.5);
    const hitP95Ms = percentile(hitSamples, 0.95);
    const hitP99Ms = percentile(hitSamples, 0.99);

    expect(indexBuildMs).toBeLessThan(300);
    expect(hitP95Ms).toBeLessThan(2.0);

    // 4. 100 次 O(1) 单节点拖动位置增量事务 < 80 ms + Undo/Redo 零漂移
    const targetId = 'n-42';
    const initialPos = [...(engine.state.getView(VIEW_KEY_NONE)?.positions[targetId] ?? [0, 0])] as [number, number];

    const tTx0 = nowMs();
    for (let i = 1; i <= 100; i++) {
      engine.execute('node.setPosition', {
        positions: [{ id: targetId, value: [initialPos[0] + i, initialPos[1] + i * 0.5] }],
      });
    }
    const tx100Ms = nowMs() - tTx0;
    expect(tx100Ms).toBeLessThan(80);

    for (let i = 0; i < 100; i++) {
      engine.history.undo();
    }
    const restored = engine.state.getView(VIEW_KEY_NONE)?.positions[targetId];
    expect(restored).toEqual(initialPos);

    logInfo(
      `[TopoKit SLA 10k] load=${loadMs.toFixed(1)}ms | tplFull=${tplFullMs.toFixed(1)}ms | tplDot=${tplDotMs.toFixed(1)}ms | indexBuild=${indexBuildMs.toFixed(1)}ms | hitP50=${hitP50Ms.toFixed(4)}ms | hitP95=${hitP95Ms.toFixed(4)}ms | hitP99=${hitP99Ms.toFixed(4)}ms | tx100=${tx100Ms.toFixed(1)}ms`
    );
  });

  it('2048×1024 多条带/多瓦片高清 PNG 分块导出满足内存上限与编码耗时 SLA', () => {
    const t0 = nowMs();
    const res = exportTiledTopologyToPng({
      worldBounds: { x: 0, y: 0, width: 1024, height: 512 },
      scale: 2,
      bandHeight: 256,
      maxTileWidth: 1024,
      baseDpi: 72,
      rasterizeTile: tile => {
        const rgba = new Uint8Array(tile.pixelWidth * tile.pixelHeight * 4);
        for (let i = 0; i < rgba.length; i += 4) {
          rgba[i] = 15;
          rgba[i + 1] = 23;
          rgba[i + 2] = 42;
          rgba[i + 3] = 255;
        }
        return rgba;
      },
    });
    const exportMs = nowMs() - t0;

    expect(res.plan.width).toBe(2048);
    expect(res.plan.height).toBe(1024);
    expect(res.plan.dpi).toBe(144);
    expect(res.bandCount).toBe(4);
    expect(res.tileCount).toBe(8);
    expect(res.png[0]).toBe(137);
    expect(res.png[1]).toBe(80);
    expect(res.png[2]).toBe(78);
    expect(res.png[3]).toBe(71);
    expect(exportMs).toBeLessThan(2000);

    logInfo(
      `[TopoKit SLA TiledPNG] 2048x1024 (${res.bandCount} bands / ${res.tileCount} tiles) = ${(res.png.byteLength / 1024).toFixed(1)} KB in ${exportMs.toFixed(1)}ms`
    );
  });

  it('10,000 节点 / 20,000 边 + 2,500 元素双呈现镜头（WeakMap Set 预编译 + 帧间缓存）满足平移/缩放 SLA', () => {
    const doc = generateSyntheticTopology({
      nodeCount: NODE_COUNT,
      edgeCount: EDGE_COUNT,
      zoneCount: 8,
      seed: 2027,
    });
    const engine = createTopoEngine();
    engine.load(doc);

    const largeHighlightIds: string[] = [];
    for (let i = 0; i < 2000; i++) largeHighlightIds.push(`n-${i * 4}`);
    for (let i = 0; i < 500; i++) largeHighlightIds.push(`e-${i * 10}`);

    engine.lenses.set({
      id: 'sla:filter-lens',
      priority: 10,
      nodeRules: [{ when: { op: 'in', path: 'id', values: largeHighlightIds.slice(0, 1200) }, state: 'dim' }],
    });
    engine.lenses.set(
      createHighlightLens('sla:path-lens', largeHighlightIds, {
        priority: 50,
        unmatchedPolicy: 'dim',
        flowAnimation: { enabled: true, speed: 1.2 },
      })
    );

    // 首次冷启动合成（含 WeakMap Set 构建与 30,000 元素求值）
    const tCold0 = nowMs();
    const first = engine.lenses.compose();
    const coldMs = nowMs() - tCold0;
    expect(first.highlightedIds.size).toBe(2500);
    expect(engine.lenses.hasFlowAnimation()).toBe(true);
    expect(coldMs).toBeLessThan(250);

    // 模拟连续 120 帧画布平移/缩放读取 compose() + hasFlowAnimation()（命中单槽记忆化缓存）
    const tPan0 = nowMs();
    for (let frame = 0; frame < 120; frame++) {
      engine.viewport.setState({ x: frame * 4, y: frame * 2, zoom: 0.6 + (frame % 10) * 0.05 });
      const cached = engine.lenses.compose();
      const hasFlow = engine.lenses.hasFlowAnimation();
      if (cached !== first || !hasFlow) throw new Error('Unexpected cache miss during pan/zoom');
    }
    const pan120Ms = nowMs() - tPan0;
    expect(pan120Ms).toBeLessThan(15);

    logInfo(`[TopoKit SLA 10k Lens] coldCompose=${coldMs.toFixed(2)}ms | pan120Frames=${pan120Ms.toFixed(2)}ms`);
  });
});
