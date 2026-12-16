import type {
  DomainPackDefinition,
  EdgeTemplateDefinition,
  NodeTemplateDefinition,
  PluginIconDefinition,
  PluginZoneResolverFn,
  ResolvedTheme,
  TopoDocument,
  TopoEngineInstance,
  VisualLensSpec,
  FilterPredicateLookup,
} from '@nova-cbb/topo-core';
import {
  buildSceneFrameIR,
  resolveThemeTokenColor,
  type BindingMapperLookup,
  type ResolvedPrimitive,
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

export interface SvgExportOptions {
  padding?: number;
  collapsedGroups?: ReadonlySet<string>;
  watermark?: string;
  /** 可选传入引擎实例，自动继承已注册模板、图标、解析器与激活镜头栈 */
  engine?: Pick<TopoEngineInstance, 'plugins' | 'lenses'>;
  /** 无引擎环境（Worker / Node 服务端）可直接传入零 DOM DomainPack 列表 */
  domainPacks?: readonly DomainPackDefinition[];
  /** 显式覆盖呈现镜头栈 */
  lenses?: readonly VisualLensSpec[];
  nodeTemplates?:
    | ReadonlyMap<string, NodeTemplateDefinition>
    | ((type: string) => NodeTemplateDefinition | undefined);
  edgeTemplates?:
    | ReadonlyMap<string, EdgeTemplateDefinition>
    | ((type: string) => EdgeTemplateDefinition | undefined);
  icons?:
    | ReadonlyMap<string, PluginIconDefinition>
    | ((name: string) => PluginIconDefinition | undefined);
  zoneResolvers?: (name: string) => PluginZoneResolverFn | undefined;
  filterFns?: FilterPredicateLookup;
  bindingMappers?: BindingMapperLookup;
}

function lookupIcon(
  opts: SvgExportOptions | undefined,
  packIcons: ReadonlyMap<string, PluginIconDefinition>,
  name: string
): PluginIconDefinition | undefined {
  const key = name.toLowerCase();
  if (opts?.icons) {
    const hit = typeof opts.icons === 'function' ? opts.icons(name) : opts.icons.get(key) ?? opts.icons.get(name);
    if (hit) return hit;
  }
  if (opts?.engine) {
    const hit = opts.engine.plugins.getIcon(name);
    if (hit) return hit;
  }
  return packIcons.get(key);
}

function renderPrimitiveToSvg(
  prim: ResolvedPrimitive,
  opts: SvgExportOptions | undefined,
  packIcons: ReadonlyMap<string, PluginIconDefinition>
): string {
  switch (prim.kind) {
    case 'dot':
      return `<circle data-prim-id="${escapeXml(prim.id)}" cx="${prim.cx.toFixed(1)}" cy="${prim.cy.toFixed(1)}" r="${prim.radius.toFixed(1)}" fill="${escapeXml(prim.fill)}"/>`;
    case 'rect': {
      const fillAttr = prim.fill ? ` fill="${escapeXml(prim.fill)}"` : ' fill="none"';
      const strokeAttr =
        prim.stroke && prim.strokeWidth > 0
          ? ` stroke="${escapeXml(prim.stroke)}" stroke-width="${prim.strokeWidth.toFixed(2)}"`
          : '';
      const rxAttr = prim.radius > 0 ? ` rx="${prim.radius.toFixed(1)}"` : '';
      return `<rect data-prim-id="${escapeXml(prim.id)}" x="${prim.rect.x.toFixed(1)}" y="${prim.rect.y.toFixed(1)}" width="${prim.rect.width.toFixed(1)}" height="${prim.rect.height.toFixed(1)}"${rxAttr}${fillAttr}${strokeAttr}/>`;
    }
    case 'icon': {
      const iconDef = lookupIcon(opts, packIcons, prim.icon);
      if (iconDef?.svgPath) {
        const vb = iconDef.viewBox ?? 24;
        const scale = Math.min(prim.rect.width, prim.rect.height) / Math.max(1, vb);
        return `<g data-prim-id="${escapeXml(prim.id)}" transform="translate(${prim.rect.x.toFixed(1)},${prim.rect.y.toFixed(1)}) scale(${scale.toFixed(4)})"><path d="${escapeXml(iconDef.svgPath)}" fill="none" stroke="${escapeXml(prim.tint)}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>`;
      }
      const r = Math.min(prim.rect.width, prim.rect.height) * 0.35;
      const cx = prim.rect.x + prim.rect.width * 0.5;
      const cy = prim.rect.y + prim.rect.height * 0.5;
      return `<circle data-prim-id="${escapeXml(prim.id)}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="${escapeXml(prim.tint)}" stroke-width="1.6"/>`;
    }
    case 'text': {
      const anchor = prim.align === 'center' ? 'middle' : prim.align === 'right' ? 'end' : 'start';
      const tx =
        prim.align === 'center'
          ? prim.rect.x + prim.rect.width * 0.5
          : prim.align === 'right'
            ? prim.rect.x + prim.rect.width
            : prim.rect.x;
      const ty = prim.rect.y + prim.font.size * 0.85;
      return `<text data-prim-id="${escapeXml(prim.id)}" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="${escapeXml(prim.color)}" font-size="${prim.font.size}" font-weight="${prim.font.weight}" text-anchor="${anchor}" dominant-baseline="central">${escapeXml(prim.text)}</text>`;
    }
    case 'bar': {
      const r = (prim.rect.height * 0.5).toFixed(1);
      const fillW = Math.max(prim.ratio > 0 ? 3 : 0, prim.rect.width * prim.ratio);
      const trackSvg = `<rect x="${prim.rect.x.toFixed(1)}" y="${prim.rect.y.toFixed(1)}" width="${prim.rect.width.toFixed(1)}" height="${prim.rect.height.toFixed(1)}" rx="${r}" fill="${escapeXml(prim.track)}"/>`;
      const valSvg =
        fillW > 0
          ? `<rect x="${prim.rect.x.toFixed(1)}" y="${prim.rect.y.toFixed(1)}" width="${fillW.toFixed(1)}" height="${prim.rect.height.toFixed(1)}" rx="${r}" fill="${escapeXml(prim.fill)}"/>`
          : '';
      return `<g data-prim-id="${escapeXml(prim.id)}">${trackSvg}${valSvg}</g>`;
    }
    case 'badge': {
      const circle = `<circle cx="${prim.cx.toFixed(1)}" cy="${prim.cy.toFixed(1)}" r="${prim.radius.toFixed(1)}" fill="${escapeXml(prim.fill)}"/>`;
      const label = prim.text
        ? `<text x="${prim.cx.toFixed(1)}" y="${prim.cy.toFixed(1)}" fill="${escapeXml(prim.textColor)}" font-size="${Math.max(8, Math.round(prim.radius * 1.1))}" font-weight="700" text-anchor="middle" dominant-baseline="central">${escapeXml(prim.text)}</text>`
        : '';
      return `<g data-prim-id="${escapeXml(prim.id)}">${circle}${label}</g>`;
    }
  }
}

/**
 * 阶段 4 §2.2.2 & 呈现范式 v2.0：基于统一零 DOM SceneFrameIR 的安全可编辑矢量 SVG 导出器
 * - 完整消费自定义 NodeTemplate / EdgeTemplate / EncodingRule / ZoneProjection / VisualLens；
 * - 支持 IO Worker 与 Node 服务端无头执行；全部动态字符串经 escapeXml 严格转义。
 */
export function exportDocumentToSvg(
  doc: TopoDocument,
  theme: ResolvedTheme,
  opts?: SvgExportOptions
): string {
  const pad = opts?.padding ?? 48;
  const eng = opts?.engine;

  // 无引擎环境直接读取 DomainPackDefinition.icons 声明式矢量图标，零副作用
  const packIcons = new Map<string, PluginIconDefinition>();
  if (opts?.domainPacks) {
    for (const pack of opts.domainPacks) {
      for (const ic of pack.icons ?? []) {
        packIcons.set(ic.name.toLowerCase(), ic);
      }
    }
  }

  const frame = buildSceneFrameIR(doc, theme, {
    zoom: 1,
    ignoreLod: true,
    collapsedGroups: opts?.collapsedGroups,
    domainPacks: opts?.domainPacks,
    lenses: opts?.lenses,
    precomposedLens: !opts?.lenses && eng ? eng.lenses.compose() : undefined,
    nodeTemplates: opts?.nodeTemplates ?? (eng ? t => eng.plugins.getNodeTemplate(t) : undefined),
    edgeTemplates: opts?.edgeTemplates ?? (eng ? t => eng.plugins.getEdgeTemplate(t) : undefined),
    icons: opts?.icons ?? (eng ? n => eng.plugins.getIcon(n) : undefined),
    zoneResolvers: opts?.zoneResolvers ?? (eng ? n => eng.plugins.getZoneResolver(n) : undefined),
    filterFns: opts?.filterFns ?? (eng ? n => eng.plugins.getFilterFn(n) : undefined),
    bindingMappers: opts?.bindingMappers ?? (eng ? n => eng.plugins.getBindingMapper(n) : undefined),
  });

  const vbX = Math.floor(frame.bounds.x - pad);
  const vbY = Math.floor(frame.bounds.y - pad);
  const vbW = Math.max(200, Math.ceil(frame.bounds.width + pad * 2));
  const vbH = Math.max(150, Math.ceil(frame.bounds.height + pad * 2));

  const defaultEdgeColor = resolveThemeTokenColor(theme, 'color.edge.default', '#64748B');
  const textPrimary = resolveThemeTokenColor(theme, 'color.text.primary', '#F1F5F9');

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}" font-family="&quot;PingFang SC&quot;, &quot;Microsoft YaHei&quot;, system-ui, sans-serif">`
  );

  lines.push('  <defs>');
  lines.push(
    `    <marker id="topo-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${escapeXml(defaultEdgeColor)}"/></marker>`
  );
  lines.push(
    '    <symbol id="topo-node-badge" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5"/></symbol>'
  );
  lines.push('  </defs>');

  lines.push(`  <rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="${escapeXml(frame.canvasBg)}"/>`);

  // 图层 1: 分区（Zone）
  lines.push('  <g id="layer-zones">');
  for (const z of frame.zones) {
    const f = z.frame;
    const title = `${z.label} (${z.nodeCount})`;
    lines.push(
      `    <g data-zone-key="${escapeXml(z.key)}"><rect x="${f.x.toFixed(1)}" y="${f.y.toFixed(1)}" width="${f.width.toFixed(1)}" height="${f.height.toFixed(1)}" rx="6" fill="${escapeXml(z.fill)}" stroke="${escapeXml(z.stroke)}" stroke-width="${z.strokeWidth.toFixed(2)}"/><text x="${(f.x + 12).toFixed(1)}" y="${(f.y + 18).toFixed(1)}" fill="${escapeXml(z.titleColor)}" font-size="${z.titleFont.size}" font-weight="${z.titleFont.weight}" dominant-baseline="central">${escapeXml(title)}</text></g>`
    );
  }
  lines.push('  </g>');

  // 图层 2: 分组片段（Group）
  lines.push('  <g id="layer-groups">');
  for (const grp of frame.groups) {
    const f = grp.frame;
    const dashAttr = grp.dashed ? ' stroke-dasharray="6,4"' : '';
    lines.push(
      `    <g data-group-id="${escapeXml(grp.groupId)}"><rect x="${f.x.toFixed(1)}" y="${f.y.toFixed(1)}" width="${f.width.toFixed(1)}" height="${f.height.toFixed(1)}" rx="10" fill="${escapeXml(grp.fill)}" stroke="${escapeXml(grp.stroke)}" stroke-width="${grp.strokeWidth.toFixed(2)}"${dashAttr}/><text x="${(f.x + 12).toFixed(1)}" y="${(f.y + 16).toFixed(1)}" fill="${escapeXml(grp.titleColor)}" font-size="${grp.titleFont.size}" font-weight="${grp.titleFont.weight}" dominant-baseline="central">${escapeXml(grp.title)}</text></g>`
    );
  }
  lines.push('  </g>');

  // 图层 3: 连线
  lines.push('  <g id="layer-edges">');
  for (const e of frame.edges) {
    const markerEnd = e.visual.arrowTarget !== 'none' ? ' marker-end="url(#topo-arrow)"' : '';
    const markerStart = e.visual.arrowSource !== 'none' ? ' marker-start="url(#topo-arrow)"' : '';
    const dashAttr =
      e.visual.dash.length > 0 ? ` stroke-dasharray="${escapeXml(e.visual.dash.join(','))}"` : '';
    const opAttr = e.opacity < 1 ? ` opacity="${e.opacity.toFixed(2)}"` : '';
    const labelSvg = e.visual.labelText
      ? `<text x="${e.labelPoint.x.toFixed(1)}" y="${(e.labelPoint.y - 6).toFixed(1)}" fill="${escapeXml(textPrimary)}" font-size="10.5" text-anchor="middle">${escapeXml(e.visual.labelText)}</text>`
      : '';
    lines.push(
      `    <g data-edge-group="${escapeXml(e.id)}"${opAttr}><path data-edge-id="${escapeXml(e.id)}" d="${e.svgPath}" fill="none" stroke="${escapeXml(e.visual.color)}" stroke-width="${e.visual.width.toFixed(2)}"${dashAttr}${markerStart}${markerEnd}/>${labelSvg}</g>`
    );
  }
  lines.push('  </g>');

  // 图层 4: 节点卡片（声明式图元流）
  lines.push('  <g id="layer-nodes">');
  for (const n of frame.nodes) {
    const opAttr = n.opacity < 1 ? ` opacity="${n.opacity.toFixed(2)}"` : '';
    const primsSvg = n.primitives.map(p => renderPrimitiveToSvg(p, opts, packIcons)).join('');
    lines.push(`    <g data-node-id="${escapeXml(n.id)}"${opAttr}>${primsSvg}</g>`);
  }
  lines.push('  </g>');

  if (opts?.watermark) {
    lines.push(
      `  <text x="${vbX + vbW - 16}" y="${vbY + vbH - 14}" text-anchor="end" fill="${escapeXml(textPrimary)}" fill-opacity="0.35" font-size="12">${escapeXml(opts.watermark)}</text>`
    );
  }

  lines.push('</svg>');
  return lines.join('\n');
}
