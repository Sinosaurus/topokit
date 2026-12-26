import { describe, expect, it } from 'vitest';
import {
  createTopoEngine,
  type EdgeTemplateDefinition,
  type NodeTemplateDefinition,
  type PluginIconDefinition,
  type TopoDocument,
  VIEW_KEY_NONE,
} from '@kaiyangjs/core';
import { createMinimalDocument } from '@kaiyangjs/testing';
import { createItNetDemoDocument, itNetPack } from '@kaiyangjs/preset-itnet';
import { escapeXml, exportDocumentToSvg } from '../index';

function buildBaseDoc(overrides?: Partial<TopoDocument>): TopoDocument {
  return createMinimalDocument(overrides);
}

describe('export-svg comprehensive unit suite', () => {
  it('exports an empty document as well-formed SVG with defs, background, and layers', () => {
    const engine = createTopoEngine();
    const doc = buildBaseDoc();
    engine.load(doc);

    const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent());

    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('viewBox=');
    expect(svg).toContain('<defs>');
    expect(svg).toContain('id="topo-arrow"');
    expect(svg).toContain('id="topo-node-badge"');
    expect(svg).toContain('id="layer-zones"');
    expect(svg).toContain('id="layer-groups"');
    expect(svg).toContain('id="layer-edges"');
    expect(svg).toContain('id="layer-nodes"');
    expect(svg).not.toContain('id="layer-underlays"');
    expect(svg).not.toContain('id="layer-canvas-tools"');
    engine.dispose();
  });

  it('escapes XML special characters and strips control characters in node, edge, group, zone, and watermark output', () => {
    expect(escapeXml('a\x00\x08\x0B\x0C\x0E\x1Fb<&>"\'')).toBe('ab&lt;&amp;&gt;&quot;&apos;');

    const payload = '<img src=x onerror="alert(1)">&\'quote\'';
    const expectedEscaped = '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&apos;quote&apos;';

    const engine = createTopoEngine();
    const doc = buildBaseDoc({
      zoneDimensions: [
        {
          id: 'dim-sec',
          label: 'ZoneDim',
          resolver: { resolver: 'attr-value', params: { path: 'attrs.zone' } },
          unmatched: 'outside',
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
      activeView: 'zone:dim-sec',
      groups: [
        {
          id: 'grp<1>&"',
          type: 'default-group',
          label: `Group ${payload}`,
          parentId: null,
          attrs: {},
          expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
          aggregateEdges: 'merge-by-type',
          emptyPolicy: 'keep',
        },
      ],
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          {
            id: 'n1<>&"',
            type: 'card',
            label: `Node1 ${payload}`,
            groupId: 'grp<1>&"',
            attrs: { zone: `z-${payload}` },
          },
          { id: 'n2', type: 'card', label: 'Node2', groupId: null, attrs: { zone: 'safe' } },
        ],
        edges: [
          {
            id: 'e1<>&"',
            type: 'link',
            label: `Edge ${payload}`,
            source: 'n1<>&"',
            target: 'n2',
            directed: true,
            attrs: {},
          },
        ],
      },
      views: {
        'zone:dim-sec': {
          viewKey: 'zone:dim-sec',
          positions: { 'n1<>&"': [100, 100], n2: [400, 100] },
          pinned: {},
          layoutSpec: {
            root: { algorithm: 'grid' },
            incremental: {
              neighborhoodHops: 1,
              maxDisplacement: 100,
              stability: 0.8,
              fullRelayoutRatio: 0.3,
              compactOnRemove: false,
            },
          },
          layoutSeed: 1,
          settings: {
            crossZoneGroup: 'fragment',
            zoneDropPolicy: 'clamp',
            autoPinOnDrag: true,
            snapToGrid: false,
            gridSize: 10,
            maxParallelEdges: 8,
          },
        },
      },
    });
    engine.load(doc);

    const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), {
      watermark: `WM ${payload}`,
    });

    expect(svg).not.toContain('<img src=x');
    expect(svg).toContain(expectedEscaped);
    expect(svg).toContain(`data-node-id="n1&lt;&gt;&amp;&quot;"`);
    expect(svg).toContain(`data-edge-id="e1&lt;&gt;&amp;&quot;"`);
    expect(svg).toContain(`data-group-id="grp&lt;1&gt;&amp;&quot;"`);
    expect(svg).toContain(`data-zone-key="z-${expectedEscaped}"`);
    expect(svg).toContain(`WM ${expectedEscaped}`);
    engine.dispose();
  });

  it('enforces underlay image URL allowlist (allows png/jpeg/webp/gif data URLs, relative, http/https; blocks javascript/vbscript/html/svg)', () => {
    const engine = createTopoEngine();
    const doc = buildBaseDoc({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          {
            id: 'ok-png',
            type: 'card',
            label: 'PNG',
            groupId: null,
            attrs: { underlay: { image: 'data:image/png;base64,AAAA' } },
          },
          {
            id: 'ok-jpeg',
            type: 'card',
            label: 'JPEG',
            groupId: null,
            attrs: { underlay: { image: 'data:image/jpeg;base64,BBBB' } },
          },
          {
            id: 'ok-jpg',
            type: 'card',
            label: 'JPG',
            groupId: null,
            attrs: { underlay: { image: 'data:image/jpg;base64,CCCC' } },
          },
          {
            id: 'ok-webp',
            type: 'card',
            label: 'WEBP',
            groupId: null,
            attrs: { underlay: { image: 'data:image/webp;base64,DDDD' } },
          },
          {
            id: 'ok-gif',
            type: 'card',
            label: 'GIF',
            groupId: null,
            attrs: { underlay: { image: 'data:image/gif;base64,EEEE' } },
          },
          {
            id: 'ok-rel',
            type: 'card',
            label: 'REL',
            groupId: null,
            attrs: { underlay: { image: './assets/node-bg.png' } },
          },
          {
            id: 'ok-https',
            type: 'card',
            label: 'HTTPS',
            groupId: null,
            attrs: { underlay: { image: 'https://cdn.example.com/a.png' } },
          },
          {
            id: 'ok-http',
            type: 'card',
            label: 'HTTP',
            groupId: null,
            attrs: { underlay: { image: 'http://intranet.local/a.png' } },
          },
          {
            id: 'bad-js',
            type: 'card',
            label: 'JS',
            groupId: null,
            attrs: { underlay: { image: 'javascript:alert(1)' } },
          },
          {
            id: 'bad-vbs',
            type: 'card',
            label: 'VBS',
            groupId: null,
            attrs: { underlay: { image: 'vbscript:msgbox(1)' } },
          },
          {
            id: 'bad-html',
            type: 'card',
            label: 'HTML',
            groupId: null,
            attrs: { underlay: { image: 'data:text/html;base64,PHNjcmlwdD4=' } },
          },
          {
            id: 'bad-svg',
            type: 'card',
            label: 'SVG',
            groupId: null,
            attrs: { underlay: { image: 'data:image/svg+xml;base64,PHN2Zy8+' } },
          },
          {
            id: 'bad-js-ctrl',
            type: 'card',
            label: 'JSCTRL',
            groupId: null,
            attrs: { underlay: { image: 'java\tscript:alert(2)' } },
          },
        ],
        edges: [],
      },
    });
    engine.load(doc);

    const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), { engine });

    expect(svg).toContain('href="data:image/png;base64,AAAA"');
    expect(svg).toContain('href="data:image/jpeg;base64,BBBB"');
    expect(svg).toContain('href="data:image/jpg;base64,CCCC"');
    expect(svg).toContain('href="data:image/webp;base64,DDDD"');
    expect(svg).toContain('href="data:image/gif;base64,EEEE"');
    expect(svg).toContain('href="./assets/node-bg.png"');
    expect(svg).toContain('href="https://cdn.example.com/a.png"');
    expect(svg).toContain('href="http://intranet.local/a.png"');

    expect(svg).not.toContain('javascript:');
    expect(svg).not.toContain('vbscript:');
    expect(svg).not.toContain('data:text/html');
    expect(svg).not.toContain('data:image/svg+xml');
    expect(svg).not.toContain('data-underlay-for="bad-js"');
    expect(svg).not.toContain('data-underlay-for="bad-vbs"');
    expect(svg).not.toContain('data-underlay-for="bad-html"');
    expect(svg).not.toContain('data-underlay-for="bad-svg"');
    expect(svg).not.toContain('data-underlay-for="bad-js-ctrl"');
    engine.dispose();
  });

  it('renders node templates, underlay shapes (rect, circle, polygon, svg-path, rotation), badges, icons, and overlay icons', () => {
    const iconMap = new Map<string, PluginIconDefinition>([
      ['router', { name: 'router', svgPath: 'M2 12H22M12 2V22', viewBox: 24 }],
    ]);

    const nodeTpl: NodeTemplateDefinition = {
      type: 'rich-node',
      size: { width: 160, height: 72 },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 8,
          fill: '#1e293b',
          stroke: '#475569',
          strokeWidth: 1.5,
        },
        { kind: 'icon', id: 'ico', icon: 'router', box: { x: 24, y: 8, w: 18, h: 18 }, tint: '#38bdf8' },
        { kind: 'icon', id: 'ico-fallback', icon: 'unknown-icon', box: { x: 48, y: 8, w: 18, h: 18 }, tint: '#94a3b8' },
        {
          kind: 'text',
          id: 'title',
          box: { x: 12, y: 30, w: -12, h: 16 },
          text: { bind: 'label', fallback: 'N/A' },
          font: { token: 'font.node.title' },
          color: '#f8fafc',
          align: 'center',
        },
        {
          kind: 'bar',
          id: 'cpu',
          box: { x: 12, y: 52, w: -12, h: 6 },
          value: { bind: 'attrs.cpu', fallback: 0 },
          max: 100,
          track: '#334155',
          fill: '#3b82f6',
        },
        {
          kind: 'badge',
          id: 'b-circle',
          anchor: 'top-right',
          shape: 'circle',
          size: 'md',
          text: '3',
          fill: '#ef4444',
          textColor: '#ffffff',
        },
        {
          kind: 'badge',
          id: 'b-square',
          anchor: 'top-left',
          shape: 'square',
          size: 'sm',
          text: 'S',
          fill: '#f59e0b',
          textColor: '#000000',
        },
        {
          kind: 'badge',
          id: 'b-rounded',
          anchor: 'bottom-left',
          shape: 'rounded',
          size: 'md',
          text: 'NEW',
          fill: '#8b5cf6',
          textColor: '#ffffff',
        },
        {
          kind: 'custom',
          id: 'c-boom',
          primitive: 'throwing-prim',
          box: { x: 10, y: 10, w: 20, h: 20 },
          props: {},
        },
      ],
    };

    const engine = createTopoEngine();
    engine.plugins.registerNodeTemplate(nodeTpl);
    engine.plugins.registerCustomPrimitive({
      name: 'throwing-prim',
      renderSvg: () => {
        throw new Error('boom');
      },
    });

    const doc = buildBaseDoc({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          {
            id: 'u-rect',
            type: 'rich-node',
            label: 'RectNode',
            groupId: null,
            attrs: {
              cpu: 65,
              underlay: {
                shape: 'rect',
                fill: '#0f172a',
                stroke: '#38bdf8',
                strokeWidth: 2,
                lineDash: [4, 2],
                rotation: 30,
                opacity: 0.75,
                radius: 6,
              },
              overlayIcon: { icon: 'warning', position: 'top-right', opacity: 0.9 },
            },
          },
          {
            id: 'u-circle',
            type: 'rich-node',
            label: 'CircleNode',
            groupId: null,
            attrs: {
              cpu: 20,
              underlay: { shape: 'circle', fill: '#172554', stroke: '#60a5fa', rotation: 15 },
              overlayIcon: { icon: 'cross', position: 'bottom-right' },
            },
          },
          {
            id: 'u-hex',
            type: 'rich-node',
            label: 'HexNode',
            groupId: null,
            attrs: {
              cpu: 0,
              underlay: { shape: 'hexagon', stroke: '#10b981', lineDash: [3, 3] },
              overlayIcon: { icon: 'ban', position: 'top-left' },
            },
          },
          {
            id: 'u-diamond',
            type: 'rich-node',
            label: 'DiamondNode',
            groupId: null,
            attrs: {
              cpu: 90,
              underlay: { shape: 'diamond', stroke: '#f59e0b' },
              overlayIcon: { icon: 'question', position: 'bottom-left' },
            },
          },
          {
            id: 'u-shield',
            type: 'rich-node',
            label: 'ShieldNode',
            groupId: null,
            attrs: {
              cpu: 50,
              underlay: { shape: 'shield', stroke: '#a855f7', lineDash: [2, 2], rotation: 10 },
              overlayIcon: { icon: 'check', position: 'center', backdrop: '#064e3b' },
            },
          },
        ],
        edges: [],
      },
      views: {
        [VIEW_KEY_NONE]: {
          ...buildBaseDoc().views[VIEW_KEY_NONE]!,
          positions: {
            'u-rect': [100, 100],
            'u-circle': [360, 100],
            'u-hex': [620, 100],
            'u-diamond': [100, 300],
            'u-shield': [360, 300],
          },
        },
      },
    });
    engine.load(doc);

    const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), {
      engine,
      icons: iconMap,
    });

    // Underlay shapes and transforms
    expect(svg).toContain('data-underlay="rect"');
    expect(svg).toContain('transform="rotate(30.0');
    expect(svg).toContain('opacity="0.75"');
    expect(svg).toContain('data-underlay="circle"');
    expect(svg).toContain('data-underlay="polygon"');
    expect(svg).toContain('data-underlay="svg-path"');
    expect(svg).toContain('stroke-dasharray="4,2"');

    // Primitives
    expect(svg).toContain('data-prim-id="bg"');
    expect(svg).toContain('M2 12H22M12 2V22'); // known icon svgPath
    expect(svg).toContain('data-prim-id="ico-fallback"'); // fallback circle
    expect(svg).toContain('data-prim-id="cpu"');
    expect(svg).toContain('data-prim-id="b-circle"');
    expect(svg).toContain('data-prim-id="b-square"');
    expect(svg).toContain('data-prim-id="b-rounded"');
    // Throwing custom primitive falls back to dashed placeholder
    expect(svg).toContain('data-custom-primitive="throwing-prim"');

    // Overlay icons
    expect(svg).toContain('data-overlay-icon="warning"');
    expect(svg).toContain('data-overlay-icon="cross"');
    expect(svg).toContain('data-overlay-icon="ban"');
    expect(svg).toContain('data-overlay-icon="question"');
    expect(svg).toContain('data-overlay-icon="check"');
    engine.dispose();
  });

  it('exports straight, curved, orthogonal, manual-bends, dashed, bidirectional, and multi-label edges', () => {
    const edgeTpl: EdgeTemplateDefinition = {
      type: 'bi-dashed',
      line: { color: '#38bdf8', width: 2.5, dash: '6,3' },
      arrow: { source: 'triangle', target: 'triangle', size: 6 },
    };

    const engine = createTopoEngine();
    engine.plugins.registerEdgeTemplate(edgeTpl);

    const doc = buildBaseDoc({
      graph: {
        attrsPolicy: 'collab',
        nodes: [
          { id: 'a', type: 'card', label: 'A', groupId: null, attrs: {} },
          { id: 'b', type: 'card', label: 'B', groupId: null, attrs: {} },
          { id: 'c', type: 'card', label: 'C', groupId: null, attrs: {} },
          { id: 'd', type: 'card', label: 'D', groupId: null, attrs: {} },
        ],
        edges: [
          {
            id: 'e-straight',
            type: 'link',
            source: 'a',
            target: 'b',
            directed: true,
            label: 'straight-lbl',
            attrs: {},
          },
          { id: 'e-curve', type: 'bi-dashed', source: 'a', target: 'b', directed: true, attrs: {} },
          { id: 'e-ortho', type: 'link', source: 'b', target: 'c', directed: true, attrs: {} },
          {
            id: 'e-bends',
            type: 'link',
            source: 'c',
            target: 'd',
            directed: false,
            attrs: {
              labels: [
                { text: 'start-10G', position: 'start', style: { color: '#22c55e', fontSize: 9 } },
                { text: 'end-10G', position: 'end' },
              ],
            },
          },
          { id: 'e-self', type: 'link', source: 'd', target: 'd', directed: true, label: 'loop', attrs: {} },
        ],
      },
      views: {
        [VIEW_KEY_NONE]: {
          ...buildBaseDoc().views[VIEW_KEY_NONE]!,
          positions: { a: [0, 0], b: [300, 0], c: [300, 220], d: [600, 220] },
          edgeRoutes: {
            'e-straight': { mode: 'straight' },
            'e-ortho': { mode: 'orthogonal', cornerRadius: 8 },
            'e-bends': { mode: 'manual-bends', bends: [{ t: 0.5, n: 40, smooth: true }] },
          },
        },
      },
    });
    engine.load(doc);

    const svg = exportDocumentToSvg(engine.getDocument(), engine.theme.getCurrent(), { engine });

    expect(svg).toMatch(/data-edge-id="e-straight" d="M [^"]+ L [^"]+"/);
    expect(svg).toContain('straight-lbl');
    expect(svg).toContain('stroke-dasharray="6,3"');
    expect(svg).toContain('marker-start="url(#topo-arrow)"');
    expect(svg).toContain('marker-end="url(#topo-arrow)"');
    expect(svg).toMatch(/data-edge-id="e-curve" d="M [^"]+ Q [^"]+"/);
    expect(svg).toContain('data-edge-id="e-ortho"');
    expect(svg).toMatch(/data-edge-id="e-bends" d="M [^"]+ Q [^"]+"/);
    expect(svg).toContain('start-10G');
    expect(svg).toContain('end-10G');
    expect(svg).toMatch(/data-edge-id="e-self" d="M [^"]+ C [^"]+"/);
    engine.dispose();
  });

  it('handles collapsed vs expanded groups, light/dark themes, and custom padding', () => {
    const engine = createTopoEngine({ domainPacks: [itNetPack] });
    const doc = createItNetDemoDocument();
    engine.load(doc);
    const firstGroupId = doc.groups[0]!.id;

    // Expanded group
    const lightTheme = engine.theme.getCurrent();
    const expandedPad10 = exportDocumentToSvg(engine.getDocument(), lightTheme, {
      engine,
      padding: 10,
      collapsedGroups: new Set(),
    });
    const expandedPad80 = exportDocumentToSvg(engine.getDocument(), lightTheme, {
      engine,
      padding: 80,
      collapsedGroups: new Set(),
    });
    expect(expandedPad10).toContain(`data-group-id="${firstGroupId}"`);
    expect(expandedPad10).not.toContain('data-collapsed-group="true"');

    const w10 = Number(/width="(\d+)"/.exec(expandedPad10)?.[1]);
    const w80 = Number(/width="(\d+)"/.exec(expandedPad80)?.[1]);
    expect(w80 - w10).toBe(140);

    // Collapsed group
    const collapsedSvg = exportDocumentToSvg(engine.getDocument(), lightTheme, {
      engine,
      collapsedGroups: new Set([firstGroupId]),
    });
    expect(collapsedSvg).toContain('data-collapsed-group="true"');
    expect(collapsedSvg).toContain('data-aggregated-count=');

    // Dark theme contrast vs light theme
    const lightColors = new Map(lightTheme.colors);
    lightColors.set('color.canvas.bg', [248, 250, 252, 255]);
    const darkColors = new Map(lightTheme.colors);
    darkColors.set('color.canvas.bg', [11, 16, 27, 255]);
    const lightSvg = exportDocumentToSvg(
      engine.getDocument(),
      { ...lightTheme, colorScheme: 'light', colors: lightColors },
      { engine }
    );
    const darkSvg = exportDocumentToSvg(
      engine.getDocument(),
      { ...lightTheme, colorScheme: 'dark', colors: darkColors },
      { engine }
    );
    expect(darkSvg).not.toBe(lightSvg);
    expect(darkSvg).toContain('fill="rgba(11,16,27,1.000)"');
    expect(lightSvg).toContain('fill="rgba(248,250,252,1.000)"');
    engine.dispose();
  });
});
