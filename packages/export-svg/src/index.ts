import {
  projectVisibleGraph,
  resolveElementStyle,
  type ResolvedTheme,
  type TopoDocument,
} from '@nova-cbb/topo-core';
import {
  buildOrthogonalSvgPath,
  resolveBendWorldPoint,
  routeOrthogonalEdge,
  routeParallelEdges,
} from '@nova-cbb/topo-scene';

/**
 * 阶段 3 §6.3 / 阶段 4 §2.2.2：严格 XML 实体转义与控制字符剥离（防存储型 SVG XSS）
 */
export function escapeXml(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function rgbaToCss(rgba?: readonly [number, number, number, number], fallback = '#64748B'): string {
  if (!rgba) return fallback;
  if (rgba[3] >= 255) {
    const h = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
    return `#${h(rgba[0])}${h(rgba[1])}${h(rgba[2])}`;
  }
  return `rgba(${rgba[0]},${rgba[1]},${rgba[2]},${(rgba[3] / 255).toFixed(3)})`;
}

export interface SvgExportOptions {
  padding?: number;
  collapsedGroups?: ReadonlySet<string>;
  watermark?: string;
}

/**
 * 阶段 4 §2.2.2：安全可编辑矢量 SVG 导出器（零 DOM 依赖，支持 IO Worker 与 Node 服务端执行）
 * - <defs> 符号与箭头 <marker> 唯一定义，<use> 复用；
 * - 按 Z 序输出 layer-zones / layer-groups / layer-edges / layer-nodes 语义图层；
 * - 二次贝塞尔与手工拐点精确映射，全部动态文本经 escapeXml 转义。
 */
export function exportDocumentToSvg(
  doc: TopoDocument,
  theme: ResolvedTheme,
  opts?: SvgExportOptions
): string {
  const pad = opts?.padding ?? 48;
  const collapsed = opts?.collapsedGroups ?? new Set<string>();
  const view = doc.views[doc.activeView];
  const positions = view?.positions ?? {};
  const overrides = view?.edgeRoutes ?? {};
  const vis = projectVisibleGraph(doc, collapsed);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of doc.graph.nodes) {
    if (!vis.visibleNodes.has(n.id)) continue;
    const p = positions[n.id] ?? [0, 0];
    minX = Math.min(minX, p[0] - 90);
    minY = Math.min(minY, p[1] - 40);
    maxX = Math.max(maxX, p[0] + 90);
    maxY = Math.max(maxY, p[1] + 40);
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 800; maxY = 600;
  }

  const vbX = Math.floor(minX - pad);
  const vbY = Math.floor(minY - pad);
  const vbW = Math.max(200, Math.ceil(maxX - minX + pad * 2));
  const vbH = Math.max(150, Math.ceil(maxY - minY + pad * 2));

  const bgCss = rgbaToCss(theme.colors.get('color.canvas.bg'), '#0B101B');
  const surfaceCss = rgbaToCss(theme.colors.get('color.node.surface'), '#172134');
  const borderCss = rgbaToCss(theme.colors.get('color.node.border'), '#38BDF8');
  const textPrimary = rgbaToCss(theme.colors.get('color.text.primary'), '#F1F5F9');
  const edgeColor = rgbaToCss(theme.colors.get('color.edge.default'), '#64748B');
  const groupBorder = rgbaToCss(theme.colors.get('color.zone.border'), '#475569');
  const groupBg = rgbaToCss(theme.colors.get('color.zone.bg'), 'rgba(20,30,48,0.6)');

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}" font-family="&quot;PingFang SC&quot;, &quot;Microsoft YaHei&quot;, system-ui, sans-serif">`
  );

  // <defs> 复用箭头与节点图标符号
  lines.push('  <defs>');
  lines.push(
    `    <marker id="topo-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${edgeColor}"/></marker>`
  );
  lines.push(
    '    <symbol id="topo-node-badge" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5"/></symbol>'
  );
  lines.push('  </defs>');

  // 背景
  lines.push(`  <rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="${bgCss}"/>`);

  // 图层 1: 分区（Zone）
  lines.push('  <g id="layer-zones"></g>');

  // 图层 2: 分组片段（Group）
  lines.push('  <g id="layer-groups">');
  const groupById = new Map(doc.groups.map(g => [g.id, g]));
  for (const frag of vis.groupFragments) {
    const grp = groupById.get(frag.groupId);
    const title = grp?.label ?? frag.groupId;
    const suffix = frag.total > 1 ? ` (${frag.index}/${frag.total})` : '';
    const f = frag.frame;
    lines.push(
      `    <g data-group-id="${escapeXml(frag.groupId)}"><rect x="${f.x.toFixed(1)}" y="${f.y.toFixed(1)}" width="${f.width.toFixed(1)}" height="${f.height.toFixed(1)}" rx="10" fill="${groupBg}" stroke="${groupBorder}" stroke-dasharray="6,4"/><text x="${(f.x + 12).toFixed(1)}" y="${(f.y + 16).toFixed(1)}" fill="${textPrimary}" font-size="12" font-weight="600" dominant-baseline="central">${escapeXml(title + suffix)}</text></g>`
    );
  }
  lines.push('  </g>');

  // 图层 3: 连线（平行曲线 + 手工拐点）
  lines.push('  <g id="layer-edges">');
  const parallelRouted = routeParallelEdges(doc.graph.edges, positions, overrides, {
    parallelGap: 24,
    maxParallelEdges: view?.settings.maxParallelEdges ?? 8,
  });
  const routedById = new Map(parallelRouted.map(r => [r.edgeId, r]));

  for (const e of doc.graph.edges) {
    if (!vis.visibleNodes.has(e.source) || !vis.visibleNodes.has(e.target)) continue;
    const s = positions[e.source];
    const t = positions[e.target];
    if (!s || !t) continue;

    const ov = overrides[e.id];
    let dPath: string;
    if (ov?.mode === 'straight') {
      dPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} L ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
    } else if (ov?.mode === 'orthogonal') {
      const pairSiblings = doc.graph.edges.filter(
        ed =>
          (ed.source === e.source && ed.target === e.target) ||
          (ed.source === e.target && ed.target === e.source)
      );
      const slotIndex = Math.max(0, pairSiblings.findIndex(ed => ed.id === e.id));
      const ortho = routeOrthogonalEdge(
        { x: s[0], y: s[1] },
        { x: t[0], y: t[1] },
        {
          slotIndex,
          slotCount: pairSiblings.length,
          orthoOffset: ov.orthoOffset ?? 0,
        }
      );
      dPath = buildOrthogonalSvgPath(ortho.points, ov.cornerRadius ?? 6);
    } else if (ov?.mode === 'manual-bends' && ov.bends && ov.bends.length > 0) {
      const pts = ov.bends.map(b => resolveBendWorldPoint({ x: s[0], y: s[1] }, { x: t[0], y: t[1] }, b).pt);
      const isSmooth = ov.bends[0]?.smooth ?? true;
      if (pts.length === 1 && isSmooth) {
        const c = pts[0]!;
        dPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} Q ${c.x.toFixed(1)} ${c.y.toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
      } else {
        const segs = pts.map(p => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        dPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} ${segs} L ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
      }
    } else {
      const r = routedById.get(e.id);
      if (r?.selfLoop) {
        const lp = r.selfLoop;
        dPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} C ${lp.cp1.x.toFixed(1)} ${lp.cp1.y.toFixed(1)} ${lp.cp2.x.toFixed(1)} ${lp.cp2.y.toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
      } else if (r) {
        dPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} Q ${r.controlPoint.x.toFixed(1)} ${r.controlPoint.y.toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
      } else {
        dPath = `M ${s[0].toFixed(1)} ${s[1].toFixed(1)} L ${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
      }
    }

    const markerAttr = e.directed ? ' marker-end="url(#topo-arrow)"' : '';
    lines.push(
      `    <path data-edge-id="${escapeXml(e.id)}" d="${dPath}" fill="none" stroke="${edgeColor}" stroke-width="1.6"${markerAttr}/>`
    );
  }
  lines.push('  </g>');

  // 图层 4: 节点卡片
  lines.push('  <g id="layer-nodes">');
  for (const n of doc.graph.nodes) {
    if (!vis.visibleNodes.has(n.id)) continue;
    const p = positions[n.id] ?? [0, 0];
    const x = p[0] - 80;
    const y = p[1] - 32;
    const resolved = resolveElementStyle({
      elementId: n.id,
      kind: 'node',
      templateDefaults: {
        fill: { literal: surfaceCss },
        stroke: { literal: borderCss },
        strokeWidth: { literal: 1.5 },
      },
      styleSheet: doc.styles,
      attrs: n.attrs,
      ancestorGroupClasses: [],
      stateBits: 0,
      theme,
      overridePolicy: doc.theme.overridePolicy,
    });
    const fill = escapeXml(String(resolved.props.fill ?? surfaceCss));
    const stroke = escapeXml(String(resolved.props.stroke ?? borderCss));
    const sw = Number(resolved.props.strokeWidth ?? 1.5);
    const title = escapeXml(n.label ?? n.id);

    lines.push(
      `    <g data-node-id="${escapeXml(n.id)}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><rect width="160" height="64" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/><use href="#topo-node-badge" x="142" y="6" width="12" height="12" fill="${stroke}"/><text x="14" y="24" fill="${textPrimary}" font-size="12.5" font-weight="600" dominant-baseline="central">${title}</text></g>`
    );
  }
  lines.push('  </g>');

  if (opts?.watermark) {
    lines.push(
      `  <text x="${vbX + vbW - 16}" y="${vbY + vbH - 14}" text-anchor="end" fill="${textPrimary}" fill-opacity="0.35" font-size="12">${escapeXml(opts.watermark)}</text>`
    );
  }

  lines.push('</svg>');
  return lines.join('\n');
}
