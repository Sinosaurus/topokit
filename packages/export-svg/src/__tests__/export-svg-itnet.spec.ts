import { describe, expect, it } from 'vitest';
import { createTopoEngine } from '@nova-cbb/topo-core';
import { createItNetDemoDocument, itNetPack } from '@nova-cbb/topo-preset-itnet';
import { escapeXml, exportDocumentToSvg } from '@nova-cbb/topo-export-svg';

describe('@nova-cbb/topo-preset-itnet + @nova-cbb/topo-export-svg integration & XSS safety', () => {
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
});
