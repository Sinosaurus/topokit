import { describe, expect, it } from 'vitest';
import { createTopoEngine } from '@kaiyangjs/core';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';
import { createTacticalPlotPlugin } from '@kaiyangjs/plugin-tactical-plot';
import { escapeXml, exportDocumentToSvg } from '@kaiyangjs/export-svg';

describe('@kaiyangjs/preset-itnet + @kaiyangjs/export-svg integration & XSS safety', () => {
  it('loads itNetPack and demo document cleanly, renders parallel Bezier curves, and escapes XSS payloads', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createItNetDemoDocument();
    engine.load(doc);

    // 注入恶意 XSS 标签、属性值以测试安全矢量导出
    engine.execute('graph.applyPatch', {
      upsertNodes: [
        {
          id: 'xss-probe-01',
          type: 'device-card',
          label: '<script>alert("xss")</script>&"bad\'',
          groupId: null,
          attrs: {
            deviceType: 'server',
            mgmtIp: '10.0.0.99" onload="evil()',
            secZone: 'dmz',
            subnet: '10.10.20.0/24',
            status: 'down',
          },
        },
      ],
      attrsMerge: 'deep-merge',
      cascade: 'remove-edges',
    });
    engine.execute('node.setPosition', {
      positions: [{ id: 'xss-probe-01', value: [260, 420] }],
    });

    const svg = exportDocumentToSvg(engine.serialize(), engine.theme.getCurrent(), {
      watermark: 'INTERNAL <CONFIDENTIAL>',
    });

    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    // 1. <defs> 复用结构与四层语义分组存在
    expect(svg).toContain('<defs>');
    expect(svg).toContain('id="topo-arrow"');
    expect(svg).toContain('id="layer-groups"');
    expect(svg).toContain('id="layer-edges"');
    expect(svg).toContain('id="layer-nodes"');
    // 2. 平行双链路输出为二次贝塞尔曲线 Q x y x2 y2
    expect(svg).toMatch(/<path data-edge-id="[^"]+" d="M [^"]+ Q [^"]+"/);
    // 3. 绝无未转义的 <script> 或 onload 属性注入
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('" onload="evil()');
    expect(svg).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&quot;bad&apos;');
    expect(svg).toContain('INTERNAL &lt;CONFIDENTIAL&gt;');

    expect(escapeXml('a\x00b<c>&"\'')).toBe('ab&lt;c&gt;&amp;&quot;&apos;');
  });

  it('exports collapsed group cards, aggregated edges, node underlay/overlayIcon, custom primitives, and tactical-plot SVG layers', () => {
    const plotPlugin = createTacticalPlotPlugin({
      initialPlots: [
        {
          id: 'plot-svg-1',
          kind: 'attack-arrow',
          faction: 'red',
          points: [
            { x: 100, y: 100 },
            { x: 380, y: 260 },
          ],
          label: '主攻方向',
        },
      ],
    });
    const engine = createTopoEngine({
      domainPacks: [itNetPack],
      plugins: [plotPlugin],
    });
    engine.plugins.registerCustomPrimitive({
      name: 'sparkline',
      renderSvg: ({ id, rect, props }) =>
        `<rect data-custom-ok="${id}" data-metric="${String(props.metric ?? '')}" x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}"/>`,
    });
    engine.plugins.registerNodeTemplate({
      type: 'custom-metric-node',
      size: { width: 160, height: 64 },
      shape: 'round-rect',
      primitives: [
        { kind: 'rect', id: 'bg', box: { x: 0, y: 0, w: '100%', h: '100%' }, radius: 8, fill: '#1e293b' },
        {
          kind: 'custom',
          id: 'spark',
          primitive: 'sparkline',
          box: { x: 8, y: 32, w: -8, h: 20 },
          props: { metric: { bind: 'attrs.qps', fallback: '0' } },
        },
      ],
    });

    const doc = createItNetDemoDocument();
    engine.load(doc);

    // 折叠第一个分组以验证折叠代表卡 + 聚合边
    const firstGroupId = doc.groups[0]!.id;
    engine.execute('group.toggle', { groupId: firstGroupId, state: 'collapsed' });

    // 注入带 underlay、overlayIcon 与 custom primitive 的节点
    engine.execute('graph.applyPatch', {
      upsertNodes: [
        {
          id: 'custom-node-1',
          type: 'custom-metric-node',
          label: 'Telemetry Hub',
          groupId: null,
          attrs: {
            qps: 4200,
            underlay: { shape: 'hexagon', stroke: '#10B981' },
            overlayIcon: { icon: 'check', position: 'top-right' },
          },
        },
      ],
      attrsMerge: 'deep-merge',
      cascade: 'remove-edges',
    });
    engine.execute('node.setPosition', {
      positions: [{ id: 'custom-node-1', value: [520, 480] }],
    });

    const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), {
      engine,
      collapsedGroups: engine.groups.getCollapsedIds(),
    });

    expect(svg).toContain('data-collapsed-group="true"');
    expect(svg).toContain('data-aggregated-count=');
    expect(svg).toContain('id="layer-underlays"');
    expect(svg).toContain('data-underlay-for="custom-node-1"');
    expect(svg).toContain('data-overlay-icon="check"');
    expect(svg).toContain('data-custom-ok="spark"');
    expect(svg).toContain('data-metric="4200"');
    expect(svg).toContain('id="layer-canvas-tools"');
    expect(svg).toContain('data-plot-id="plot-svg-1"');
  });

  it('strips unsafe underlay imageUrl schemes (javascript:, data:image/svg+xml, data:text/html) and preserves safe image URLs', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createItNetDemoDocument();
    engine.load(doc);

    const pngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    engine.execute('graph.applyPatch', {
      upsertNodes: [
        {
          id: 'img-js',
          type: 'device-card',
          label: 'JS',
          groupId: null,
          attrs: { underlay: { image: 'javascript:alert(1)' } },
        },
        {
          id: 'img-svg-xss',
          type: 'device-card',
          label: 'SvgXss',
          groupId: null,
          attrs: { underlay: { image: 'data:image/svg+xml;base64,PHN2Zy8+' } },
        },
        {
          id: 'img-html',
          type: 'device-card',
          label: 'Html',
          groupId: null,
          attrs: { underlay: { image: 'data:text/html;base64,PHNjcmlwdD4=' } },
        },
        {
          id: 'img-safe-png',
          type: 'device-card',
          label: 'SafePng',
          groupId: null,
          attrs: { underlay: { image: pngDataUrl } },
        },
        {
          id: 'img-safe-https',
          type: 'device-card',
          label: 'SafeHttps',
          groupId: null,
          attrs: { underlay: { image: 'https://cdn.example.com/icon.png' } },
        },
      ],
      attrsMerge: 'deep-merge',
      cascade: 'remove-edges',
    });

    const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), { engine });
    expect(svg).not.toContain('javascript:alert(1)');
    expect(svg).not.toContain('data:image/svg+xml');
    expect(svg).not.toContain('data:text/html');
    expect(svg).toContain(`href="${pngDataUrl}"`);
    expect(svg).toContain('href="https://cdn.example.com/icon.png"');
  });
});
