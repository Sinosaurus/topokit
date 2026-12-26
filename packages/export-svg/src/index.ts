import type {
  DomainPackDefinition,
  EdgeTemplateDefinition,
  FilterPredicateLookup,
  NodeTemplateDefinition,
  PluginCustomPrimitiveDefinition,
  PluginIconDefinition,
  PluginZoneResolverFn,
  Rect,
  ResolvedTheme,
  TopoDocument,
  TopoEngineInstance,
  VisualLensSpec,
} from '@kaiyangjs/core';
import {
  buildRoundedPolygonSvgPath,
  buildSceneFrameIR,
  resolveThemeTokenColor,
  type BindingMapperLookup,
  type ResolvedNodeOverlayIconGeometry,
  type ResolvedNodeUnderlayGeometry,
  type ResolvedPrimitive,
} from '@kaiyangjs/scene';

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
  /** 可选传入引擎实例，自动继承已注册模板、图标、自定义图元、画布工具叠加层与激活镜头栈 */
  engine?: Pick<TopoEngineInstance, 'plugins' | 'lenses' | 'groups'>;
  /** 无引擎环境（Worker / Node 服务端）可直接传入零 DOM DomainPack 列表 */
  domainPacks?: readonly DomainPackDefinition[];
  /** 显式覆盖呈现镜头栈 */
  lenses?: readonly VisualLensSpec[];
  nodeTemplates?: ReadonlyMap<string, NodeTemplateDefinition> | ((type: string) => NodeTemplateDefinition | undefined);
  edgeTemplates?: ReadonlyMap<string, EdgeTemplateDefinition> | ((type: string) => EdgeTemplateDefinition | undefined);
  icons?: ReadonlyMap<string, PluginIconDefinition> | ((name: string) => PluginIconDefinition | undefined);
  customPrimitives?:
    | ReadonlyMap<string, PluginCustomPrimitiveDefinition>
    | ((name: string) => PluginCustomPrimitiveDefinition | undefined);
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
    const hit = typeof opts.icons === 'function' ? opts.icons(name) : (opts.icons.get(key) ?? opts.icons.get(name));
    if (hit) return hit;
  }
  if (opts?.engine) {
    const hit = opts.engine.plugins.getIcon(name);
    if (hit) return hit;
  }
  return packIcons.get(key);
}

function lookupCustomPrimitive(
  opts: SvgExportOptions | undefined,
  name: string
): PluginCustomPrimitiveDefinition | undefined {
  if (opts?.customPrimitives) {
    const hit =
      typeof opts.customPrimitives === 'function' ? opts.customPrimitives(name) : opts.customPrimitives.get(name);
    if (hit) return hit;
  }
  return opts?.engine?.plugins.getCustomPrimitive(name);
}

function isSafeImageUrl(raw: string): boolean {
  const cleaned = raw.replace(/[\x00-\x1F\x7F]/g, '').trim();
  if (!cleaned) return false;
  if (/^data:/i.test(cleaned)) {
    return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]*$/i.test(cleaned);
  }
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(cleaned);
  if (!schemeMatch) {
    // Allow relative paths (and reject protocol-relative // if ambiguous? Check first two chars)
    return true;
  }
  const scheme = schemeMatch[1]!.toLowerCase();
  return scheme === 'http' || scheme === 'https';
}

function renderUnderlayToSvg(u: ResolvedNodeUnderlayGeometry): string {
  const opAttr = u.opacity < 1 ? ` opacity="${u.opacity.toFixed(2)}"` : '';
  if (u.kind === 'image') {
    if (!isSafeImageUrl(u.imageUrl)) return '';
    const rotAttr =
      Math.abs(u.rotationDeg) > 0.01
        ? ` transform="rotate(${u.rotationDeg.toFixed(1)} ${u.cx.toFixed(1)} ${u.cy.toFixed(1)})"`
        : '';
    return `<image data-underlay="image" href="${escapeXml(u.imageUrl)}" x="${u.outerRect.x.toFixed(1)}" y="${u.outerRect.y.toFixed(1)}" width="${u.outerRect.width.toFixed(1)}" height="${u.outerRect.height.toFixed(1)}"${rotAttr}${opAttr}/>`;
  }
  if (u.kind === 'custom-icon-draw') {
    return '';
  }
  const dashAttr = u.lineDash && u.lineDash.length > 0 ? ` stroke-dasharray="${escapeXml(u.lineDash.join(','))}"` : '';
  const fillAttr =
    u.fill && u.fill !== 'none' && u.fill !== 'transparent' ? ` fill="${escapeXml(u.fill)}"` : ' fill="none"';
  const strokeAttr =
    u.stroke && u.stroke !== 'none' && u.strokeWidth > 0
      ? ` stroke="${escapeXml(u.stroke)}" stroke-width="${u.strokeWidth.toFixed(2)}"`
      : '';

  if (u.kind === 'svg-path') {
    const sx = u.drawRect.width / Math.max(1, u.viewBoxW);
    const sy = u.drawRect.height / Math.max(1, u.viewBoxH);
    const avgScale = Math.max(0.01, (sx + sy) * 0.5);
    const scaledStrokeAttr =
      u.stroke && u.stroke !== 'none' && u.strokeWidth > 0
        ? ` stroke="${escapeXml(u.stroke)}" stroke-width="${(u.strokeWidth / avgScale).toFixed(2)}"`
        : '';
    const scaledDashAttr =
      u.lineDash && u.lineDash.length > 0
        ? ` stroke-dasharray="${escapeXml(u.lineDash.map((d) => (d / avgScale).toFixed(2)).join(','))}"`
        : '';
    const rotTransform =
      Math.abs(u.rotationDeg) > 0.01
        ? `rotate(${u.rotationDeg.toFixed(1)} ${u.cx.toFixed(1)} ${u.cy.toFixed(1)}) `
        : '';
    return `<g data-underlay="svg-path" transform="${rotTransform}translate(${u.drawRect.x.toFixed(1)},${u.drawRect.y.toFixed(1)}) scale(${sx.toFixed(4)},${sy.toFixed(4)})"${opAttr}><path d="${escapeXml(u.svgPath)}"${fillAttr}${scaledStrokeAttr}${scaledDashAttr} stroke-linecap="round" stroke-linejoin="round"/></g>`;
  }

  if (u.kind === 'rect') {
    const rotAttr =
      Math.abs(u.rotationDeg) > 0.01
        ? ` transform="rotate(${u.rotationDeg.toFixed(1)} ${u.cx.toFixed(1)} ${u.cy.toFixed(1)})"`
        : '';
    const rxAttr = u.cornerRadius > 0 ? ` rx="${u.cornerRadius.toFixed(1)}"` : '';
    return `<rect data-underlay="rect" x="${u.outerRect.x.toFixed(1)}" y="${u.outerRect.y.toFixed(1)}" width="${u.outerRect.width.toFixed(1)}" height="${u.outerRect.height.toFixed(1)}"${rxAttr}${fillAttr}${strokeAttr}${dashAttr}${rotAttr}${opAttr}/>`;
  }

  if (u.kind === 'ellipse') {
    const rotAttr =
      Math.abs(u.rotationDeg) > 0.01
        ? ` transform="rotate(${u.rotationDeg.toFixed(1)} ${u.cx.toFixed(1)} ${u.cy.toFixed(1)})"`
        : '';
    return `<ellipse data-underlay="circle" cx="${u.cx.toFixed(1)}" cy="${u.cy.toFixed(1)}" rx="${u.rx.toFixed(1)}" ry="${u.ry.toFixed(1)}"${fillAttr}${strokeAttr}${dashAttr}${rotAttr}${opAttr}/>`;
  }

  const d = buildRoundedPolygonSvgPath(u.points, u.cornerRadius);
  if (!d) return '';
  return `<path data-underlay="polygon" d="${d}"${fillAttr}${strokeAttr}${dashAttr}${opAttr}/>`;
}

function renderOverlayIconToSvg(ov: ResolvedNodeOverlayIconGeometry): string {
  const opAttr = ov.opacity < 1 ? ` opacity="${ov.opacity.toFixed(2)}"` : '';
  const parts: string[] = [];
  if (ov.backdrop && ov.backdrop !== 'none' && ov.backdrop !== 'transparent') {
    const strokeAttr = ov.strokeColor ? ` stroke="${escapeXml(ov.strokeColor)}" stroke-width="1.4"` : '';
    parts.push(
      `<circle cx="${ov.cx.toFixed(1)}" cy="${ov.cy.toFixed(1)}" r="${(ov.radius + 3).toFixed(1)}" fill="${escapeXml(ov.backdrop)}"${strokeAttr}/>`
    );
  }
  if (ov.svgPath) {
    const scale = ov.size / 24;
    parts.push(
      `<g transform="translate(${(ov.cx - ov.size * 0.5).toFixed(1)},${(ov.cy - ov.size * 0.5).toFixed(1)}) scale(${scale.toFixed(4)})"><path d="${escapeXml(ov.svgPath)}" fill="none" stroke="${escapeXml(ov.color)}" stroke-width="${(ov.strokeWidth / scale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/></g>`
    );
    return `<g data-overlay-icon="${escapeXml(ov.icon)}"${opAttr}>${parts.join('')}</g>`;
  }

  const key = ov.icon.toLowerCase();
  const ir = ov.radius * 0.62;
  const sw = ov.strokeWidth.toFixed(2);
  const col = escapeXml(ov.color);
  if (key === 'cross' || key === 'x' || key === 'error') {
    parts.push(
      `<path d="M ${(ov.cx - ir).toFixed(1)} ${(ov.cy - ir).toFixed(1)} L ${(ov.cx + ir).toFixed(1)} ${(ov.cy + ir).toFixed(1)} M ${(ov.cx + ir).toFixed(1)} ${(ov.cy - ir).toFixed(1)} L ${(ov.cx - ir).toFixed(1)} ${(ov.cy + ir).toFixed(1)}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>`
    );
  } else if (key === 'check' || key === 'ok' || key === 'success') {
    parts.push(
      `<path d="M ${(ov.cx - ir * 0.9).toFixed(1)} ${(ov.cy + ir * 0.05).toFixed(1)} L ${(ov.cx - ir * 0.2).toFixed(1)} ${(ov.cy + ir * 0.72).toFixed(1)} L ${(ov.cx + ir * 0.95).toFixed(1)} ${(ov.cy - ir * 0.65).toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  } else if (key === 'warning' || key === 'warn') {
    parts.push(
      `<path d="M ${ov.cx.toFixed(1)} ${(ov.cy - ir * 0.95).toFixed(1)} L ${(ov.cx + ir * 0.95).toFixed(1)} ${(ov.cy + ir * 0.8).toFixed(1)} L ${(ov.cx - ir * 0.95).toFixed(1)} ${(ov.cy + ir * 0.8).toFixed(1)} Z" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linejoin="round"/>`
    );
  } else if (key === 'ban' || key === 'offline') {
    const d = ir * 0.67;
    parts.push(
      `<circle cx="${ov.cx.toFixed(1)}" cy="${ov.cy.toFixed(1)}" r="${(ir * 0.95).toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}"/>`,
      `<line x1="${(ov.cx - d).toFixed(1)}" y1="${(ov.cy + d).toFixed(1)}" x2="${(ov.cx + d).toFixed(1)}" y2="${(ov.cy - d).toFixed(1)}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>`
    );
  } else {
    const glyph = key === 'question' ? '?' : ov.icon.slice(0, 2);
    parts.push(
      `<text x="${ov.cx.toFixed(1)}" y="${ov.cy.toFixed(1)}" fill="${col}" font-size="${Math.round(ov.size * 0.75)}" font-weight="700" text-anchor="middle" dominant-baseline="central">${escapeXml(glyph)}</text>`
    );
  }
  return `<g data-overlay-icon="${escapeXml(ov.icon)}"${opAttr}>${parts.join('')}</g>`;
}

function renderPrimitiveToSvg(
  prim: ResolvedPrimitive,
  opts: SvgExportOptions | undefined,
  packIcons: ReadonlyMap<string, PluginIconDefinition>,
  isLightTheme: boolean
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
      const w = prim.width ?? prim.radius * 2;
      const h = prim.height ?? prim.radius * 2;
      const strokeAttr =
        prim.stroke && (prim.strokeWidth ?? 1) > 0
          ? ` stroke="${escapeXml(prim.stroke)}" stroke-width="${(prim.strokeWidth ?? 1.2).toFixed(2)}"`
          : '';
      const opAttr = prim.opacity !== undefined && prim.opacity < 1 ? ` opacity="${prim.opacity.toFixed(2)}"` : '';
      let bgShape: string;
      if (!prim.shape || (prim.shape === 'circle' && Math.abs(w - h) < 0.5)) {
        bgShape = `<circle cx="${prim.cx.toFixed(1)}" cy="${prim.cy.toFixed(1)}" r="${prim.radius.toFixed(1)}" fill="${escapeXml(prim.fill)}"${strokeAttr}/>`;
      } else {
        const rx = prim.borderRadius ?? (prim.shape === 'square' ? 2 : prim.shape === 'rounded' ? 5 : h * 0.5);
        bgShape = `<rect x="${(prim.cx - w * 0.5).toFixed(1)}" y="${(prim.cy - h * 0.5).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${rx.toFixed(1)}" fill="${escapeXml(prim.fill)}"${strokeAttr}/>`;
      }
      const fs = prim.fontSize ?? Math.max(8, Math.round(prim.radius * 1.1));
      const fw = prim.fontWeight ?? 700;
      const label = prim.text
        ? `<text x="${prim.cx.toFixed(1)}" y="${prim.cy.toFixed(1)}" fill="${escapeXml(prim.textColor)}" font-size="${fs}" font-weight="${escapeXml(String(fw))}" text-anchor="middle" dominant-baseline="central">${escapeXml(prim.text)}</text>`
        : '';
      return `<g data-prim-id="${escapeXml(prim.id)}"${opAttr}>${bgShape}${label}</g>`;
    }
    case 'custom': {
      const customDef = lookupCustomPrimitive(opts, prim.primitive);
      if (customDef?.renderSvg) {
        try {
          return customDef.renderSvg({
            id: prim.id,
            primitive: prim.primitive,
            rect: prim.rect,
            props: prim.props,
            isLightTheme,
          });
        } catch {
          // 隔离自定义图元导出异常，退化为安全占位框
        }
      }
      return `<rect data-prim-id="${escapeXml(prim.id)}" data-custom-primitive="${escapeXml(prim.primitive)}" x="${prim.rect.x.toFixed(1)}" y="${prim.rect.y.toFixed(1)}" width="${prim.rect.width.toFixed(1)}" height="${prim.rect.height.toFixed(1)}" rx="4" fill="none" stroke="#64748B" stroke-width="1" stroke-dasharray="3,2"/>`;
    }
  }
}

/**
 * 阶段 4 §2.2.2 & 呈现范式 v2.0：基于统一零 DOM SceneFrameIR 的安全可编辑矢量 SVG 导出器
 * - 完整消费自定义 NodeTemplate / EdgeTemplate / CustomPrimitive / NodeUnderlay / NodeOverlayIcon /
 *   EncodingRule / ZoneProjection (VPSC) / 折叠分组代表卡与聚合边 / VisualLens / 画布工具矢量叠加层；
 * - 支持 IO Worker 与 Node 服务端无头执行；全部动态字符串经 escapeXml 严格转义。
 */
export function exportDocumentToSvg(doc: TopoDocument, theme: ResolvedTheme, opts?: SvgExportOptions): string {
  const pad = opts?.padding ?? 48;
  const eng = opts?.engine;
  const isLightTheme = theme.colorScheme === 'light';

  const packIcons = new Map<string, PluginIconDefinition>();
  if (opts?.domainPacks) {
    for (const pack of opts.domainPacks) {
      for (const ic of pack.icons ?? []) {
        packIcons.set(ic.name.toLowerCase(), ic);
      }
    }
  }

  const canvasTools = eng?.plugins.getCanvasTools() ?? [];
  const toolBounds: Rect[] = [];
  for (const tool of canvasTools) {
    const tb = tool.getWorldBounds?.();
    if (tb && tb.width >= 0 && tb.height >= 0) toolBounds.push(tb);
  }

  const frame = buildSceneFrameIR(doc, theme, {
    zoom: 1,
    ignoreLod: true,
    collapsedGroups: opts?.collapsedGroups ?? eng?.groups?.getCollapsedIds(),
    extraWorldBounds: toolBounds.length > 0 ? toolBounds : undefined,
    domainPacks: opts?.domainPacks,
    lenses: opts?.lenses,
    precomposedLens: !opts?.lenses && eng ? eng.lenses.compose() : undefined,
    nodeTemplates: opts?.nodeTemplates ?? (eng ? (t) => eng.plugins.getNodeTemplate(t) : undefined),
    edgeTemplates: opts?.edgeTemplates ?? (eng ? (t) => eng.plugins.getEdgeTemplate(t) : undefined),
    icons: opts?.icons ?? (eng ? (n) => eng.plugins.getIcon(n) : undefined),
    zoneResolvers: opts?.zoneResolvers ?? (eng ? (n) => eng.plugins.getZoneResolver(n) : undefined),
    filterFns: opts?.filterFns ?? (eng ? (n) => eng.plugins.getFilterFn(n) : undefined),
    bindingMappers: opts?.bindingMappers ?? (eng ? (n) => eng.plugins.getBindingMapper(n) : undefined),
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
  lines.push('    <symbol id="topo-node-badge" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5"/></symbol>');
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

  // 图层 2.5: 节点衬底（置于连线与节点卡片下方）
  const nodesWithUnderlay = frame.nodes.filter((n) => n.underlay);
  if (nodesWithUnderlay.length > 0) {
    lines.push('  <g id="layer-underlays">');
    for (const n of nodesWithUnderlay) {
      const uSvg = n.underlay ? renderUnderlayToSvg(n.underlay) : '';
      if (uSvg) {
        lines.push(`    <g data-underlay-for="${escapeXml(n.id)}">${uSvg}</g>`);
      }
    }
    lines.push('  </g>');
  }

  // 图层 3: 连线（含折叠分组聚合连线与多标签）
  lines.push('  <g id="layer-edges">');
  for (const e of frame.edges) {
    const markerEnd = e.visual.arrowTarget !== 'none' ? ' marker-end="url(#topo-arrow)"' : '';
    const markerStart = e.visual.arrowSource !== 'none' ? ' marker-start="url(#topo-arrow)"' : '';
    const dashAttr = e.visual.dash.length > 0 ? ` stroke-dasharray="${escapeXml(e.visual.dash.join(','))}"` : '';
    const opAttr = e.opacity < 1 ? ` opacity="${e.opacity.toFixed(2)}"` : '';
    const aggAttr = e.isAggregated ? ` data-aggregated-count="${e.aggregatedCount ?? 1}"` : '';
    let labelSvg = '';
    if (e.extraLabels && e.extraLabels.length > 0) {
      labelSvg = e.extraLabels
        .map((lb) => {
          const col = escapeXml(lb.color ?? textPrimary);
          const fs = lb.fontSize ?? 10.5;
          return `<text x="${lb.point.x.toFixed(1)}" y="${(lb.point.y - 5).toFixed(1)}" fill="${col}" font-size="${fs}" text-anchor="middle">${escapeXml(lb.text)}</text>`;
        })
        .join('');
    } else if (e.visual.labelText) {
      labelSvg = `<text x="${e.labelPoint.x.toFixed(1)}" y="${(e.labelPoint.y - 6).toFixed(1)}" fill="${escapeXml(textPrimary)}" font-size="10.5" text-anchor="middle">${escapeXml(e.visual.labelText)}</text>`;
    }
    lines.push(
      `    <g data-edge-group="${escapeXml(e.id)}"${aggAttr}${opAttr}><path data-edge-id="${escapeXml(e.id)}" d="${e.svgPath}" fill="none" stroke="${escapeXml(e.visual.color)}" stroke-width="${e.visual.width.toFixed(2)}"${dashAttr}${markerStart}${markerEnd}/>${labelSvg}</g>`
    );
  }
  lines.push('  </g>');

  // 图层 4: 节点卡片与折叠分组代表卡（声明式图元流 + 覆盖状态图标）
  lines.push('  <g id="layer-nodes">');
  for (const n of frame.nodes) {
    const opAttr = n.opacity < 1 ? ` opacity="${n.opacity.toFixed(2)}"` : '';
    const collapsedAttr = n.isCollapsedGroup ? ' data-collapsed-group="true"' : '';
    const primsSvg = n.primitives.map((p) => renderPrimitiveToSvg(p, opts, packIcons, isLightTheme)).join('');
    const overlaySvg = n.overlayIcon ? renderOverlayIconToSvg(n.overlayIcon) : '';
    lines.push(`    <g data-node-id="${escapeXml(n.id)}"${collapsedAttr}${opAttr}>${primsSvg}${overlaySvg}</g>`);
  }
  lines.push('  </g>');

  // 图层 5: 已注册画布工具插件矢量叠加层（如战术标绘插件等）
  const toolSvgFragments: string[] = [];
  for (const tool of canvasTools) {
    if (!tool.renderSvg) continue;
    try {
      const frag = tool.renderSvg({ isLightTheme });
      if (frag && frag.trim().length > 0) toolSvgFragments.push(`    ${frag}`);
    } catch {
      // 隔离插件 SVG 导出异常
    }
  }
  if (toolSvgFragments.length > 0) {
    lines.push('  <g id="layer-canvas-tools">');
    lines.push(...toolSvgFragments);
    lines.push('  </g>');
  }

  if (opts?.watermark) {
    lines.push(
      `  <text x="${vbX + vbW - 16}" y="${vbY + vbH - 14}" text-anchor="end" fill="${escapeXml(textPrimary)}" fill-opacity="0.35" font-size="12">${escapeXml(opts.watermark)}</text>`
    );
  }

  lines.push('</svg>');
  return lines.join('\n');
}
