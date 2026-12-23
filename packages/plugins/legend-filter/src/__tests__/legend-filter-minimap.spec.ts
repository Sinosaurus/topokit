import { describe, expect, it } from 'vitest';
import { buildDynamicLegend, evaluateTopologyFilter } from '@nova-cbb/topo-plugin-legend-filter';
import { computeMinimapProjection, minimapPointToCamera } from '@nova-cbb/topo-plugin-minimap';
import { createItNetDemoDocument } from '@nova-cbb/topo-preset-itnet';

describe('@nova-cbb/topo-plugin-legend-filter & @nova-cbb/topo-plugin-minimap', () => {
  it('aggregates live legend counts and dims filtered node categories & incident edges', () => {
    const doc = createItNetDemoDocument();
    const legend = buildDynamicLegend(doc);
    const downItem = legend.find((i) => i.key === 'node:attrs.status:down');
    expect(downItem?.count).toBe(1);

    const evalRes = evaluateTopologyFilter(doc, {
      disabledLegendKeys: new Set(['node:attrs.status:down']),
      unmatchedBehavior: 'dim',
    });
    expect(evalRes.dimmedNodes.has('srv-k8s-02')).toBe(true);
    expect(evalRes.matchedNodes.has('sw-core-01')).toBe(true);
    expect(evalRes.dimmedEdges.has('e-sw2-srv2')).toBe(true);
  });

  it('projects world coordinates into minimap bounds and maps clicks back to main camera', () => {
    const proj = computeMinimapProjection({
      minimapWidth: 200,
      minimapHeight: 140,
      canvasWidth: 1000,
      canvasHeight: 700,
      camera: { tx: 0, ty: 0, zoom: 1 },
      nodes: [
        { id: 'a', x: 100, y: 100 },
        { id: 'b', x: 900, y: 600 },
      ],
    });
    expect(proj.nodes).toHaveLength(2);
    expect(proj.viewportRect.width).toBeGreaterThan(10);

    // 点击节点 b 在缩略图上的中心点，主相机应将世界坐标 (900, 600) 置于画布中心 (500, 350)
    const bRect = proj.nodes[1]!.rect;
    const clickPt = { x: bRect.x + bRect.width * 0.5, y: bRect.y + bRect.height * 0.5 };
    const cam = minimapPointToCamera(clickPt, proj, 1000, 700, 1);
    expect(cam.tx).toBeCloseTo(500 - 900, 1);
    expect(cam.ty).toBeCloseTo(350 - 600, 1);
  });

  it('supports localized legend labels via labels map and resolveLabel callback', () => {
    const doc = createItNetDemoDocument();
    const zhLegend = buildDynamicLegend(doc, {
      labels: {
        'node:attrs.status:up': '正常 (在线)',
        'node:attrs.status:down': '故障 (离线)',
        'edge:type:physical-link': '物理链路',
      },
    });
    expect(zhLegend.find((i) => i.key === 'node:attrs.status:up')?.label).toBe('正常 (在线)');
    expect(zhLegend.find((i) => i.key === 'node:attrs.status:down')?.label).toBe('故障 (离线)');
    expect(zhLegend.find((i) => i.key === 'edge:type:physical-link')?.label).toBe('物理链路');

    const customLegend = buildDynamicLegend(doc, {
      resolveLabel: (item) => (item.value === 'logical-link' ? '逻辑链路' : undefined),
    });
    expect(customLegend.find((i) => i.key === 'edge:type:logical-link')?.label).toBe('逻辑链路');
    expect(customLegend.find((i) => i.key === 'node:attrs.status:up')?.label).toBe('up');
  });
});
