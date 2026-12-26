import type { Attrs, Rect } from '@kaiyangjs/core';

export type GroupTitlePosition = 'top' | 'bottom' | 'left' | 'right';
export type GroupTitleWritingMode = 'horizontal-tb' | 'vertical-lr';

export interface GroupTitleStyleConfig {
  position: GroupTitlePosition;
  writingMode: GroupTitleWritingMode;
  wrap: boolean;
  fontSize: number;
  lineHeight: number;
  color?: string;
  padding: number;
  maxWidth?: number;
}

export interface GroupTitleLayoutResult {
  style: GroupTitleStyleConfig;
  headerRect: Rect;
  toggleRect: Rect;
  /** 每一行（横排）或每一列（竖排）的文本 */
  lines: string[];
  /** 文本起始绘制坐标（世界坐标） */
  textOrigin: { x: number; y: number };
  /** 竖排单字符步进或横排行高 */
  lineStep: number;
  /** 竖排模式下单字高度步进 */
  charStep: number;
}

const VALID_POSITIONS = new Set<GroupTitlePosition>(['top', 'bottom', 'left', 'right']);
const VALID_WRITING_MODES = new Set<GroupTitleWritingMode>(['horizontal-tb', 'vertical-lr']);

/**
 * 从分组 attrs 解析标题排版配置（兼容 attrs.titleStyle 与顶层快捷字段 titlePosition/titleWritingMode/titleWrap）。
 */
export function parseGroupTitleStyle(attrs: Attrs | Record<string, unknown> | undefined): GroupTitleStyleConfig {
  const rawStyle =
    attrs && typeof attrs.titleStyle === 'object' && attrs.titleStyle !== null && !Array.isArray(attrs.titleStyle)
      ? (attrs.titleStyle as Record<string, unknown>)
      : {};

  const rawPos = rawStyle.position ?? attrs?.titlePosition;
  const position: GroupTitlePosition =
    typeof rawPos === 'string' && VALID_POSITIONS.has(rawPos as GroupTitlePosition)
      ? (rawPos as GroupTitlePosition)
      : 'top';

  const rawMode = rawStyle.writingMode ?? attrs?.titleWritingMode;
  const defaultMode: GroupTitleWritingMode =
    position === 'left' || position === 'right' ? 'vertical-lr' : 'horizontal-tb';
  const writingMode: GroupTitleWritingMode =
    typeof rawMode === 'string' && VALID_WRITING_MODES.has(rawMode as GroupTitleWritingMode)
      ? (rawMode as GroupTitleWritingMode)
      : defaultMode;

  const rawWrap = rawStyle.wrap ?? attrs?.titleWrap;
  const wrap = typeof rawWrap === 'boolean' ? rawWrap : true;

  const fontSize =
    typeof rawStyle.fontSize === 'number' && Number.isFinite(rawStyle.fontSize) && rawStyle.fontSize > 0
      ? rawStyle.fontSize
      : 12;
  const lineHeight =
    typeof rawStyle.lineHeight === 'number' && Number.isFinite(rawStyle.lineHeight) && rawStyle.lineHeight > 0
      ? rawStyle.lineHeight
      : Math.round(fontSize * 1.35);
  const padding =
    typeof rawStyle.padding === 'number' && Number.isFinite(rawStyle.padding) && rawStyle.padding >= 0
      ? rawStyle.padding
      : 8;
  const maxWidth =
    typeof rawStyle.maxWidth === 'number' && Number.isFinite(rawStyle.maxWidth) && rawStyle.maxWidth > 0
      ? rawStyle.maxWidth
      : undefined;
  const color = typeof rawStyle.color === 'string' && rawStyle.color.length > 0 ? rawStyle.color : undefined;

  return { position, writingMode, wrap, fontSize, lineHeight, color, padding, maxWidth };
}

function estimateCharAdvance(ch: string, fontSize: number): number {
  const code = ch.charCodeAt(0);
  // CJK / 全角字符近似等宽 1.0 * fontSize，ASCII 近似 0.6 * fontSize
  if (code > 0x2e7f) return fontSize;
  if (ch === ' ') return fontSize * 0.35;
  return fontSize * 0.62;
}

/**
 * 确定性换行（零 DOM 依赖）：
 * - horizontal-tb：按字符估算宽度切分多行
 * - vertical-lr：按字符竖向步进高度切分多列
 */
export function wrapGroupTitleText(
  text: string,
  maxExtent: number,
  fontSize: number,
  writingMode: GroupTitleWritingMode,
  wrap: boolean
): string[] {
  const paragraphs = text.split('\n');
  if (!wrap || maxExtent <= fontSize) {
    return paragraphs.length > 0 ? paragraphs : [''];
  }

  const lines: string[] = [];
  const charStep = fontSize * 1.15;

  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push('');
      continue;
    }
    let cur = '';
    let used = 0;
    for (const ch of Array.from(para)) {
      const step = writingMode === 'vertical-lr' ? charStep : estimateCharAdvance(ch, fontSize);
      if (cur.length > 0 && used + step > maxExtent) {
        lines.push(cur);
        cur = ch;
        used = step;
      } else {
        cur += ch;
        used += step;
      }
    }
    if (cur.length > 0) lines.push(cur);
  }

  return lines.length > 0 ? lines : [''];
}

/**
 * 计算分组标题条区域、折叠按钮区域以及每行/每列的文本排版。
 */
export function computeGroupTitleLayout(
  frame: Rect,
  titleText: string,
  attrs?: Attrs | Record<string, unknown>
): GroupTitleLayoutResult {
  const style = parseGroupTitleStyle(attrs);
  const { position, writingMode, wrap, fontSize, lineHeight, padding } = style;
  const charStep = fontSize * 1.15;
  const toggleSize = 18;
  const toggleMargin = 6;

  if (position === 'top' || position === 'bottom') {
    const availW = Math.max(
      fontSize * 2,
      (style.maxWidth ?? frame.width) - padding * 2 - toggleSize - toggleMargin - 12
    );
    const lines =
      writingMode === 'vertical-lr'
        ? wrapGroupTitleText(titleText, Math.max(fontSize * 2, frame.height - padding * 2), fontSize, writingMode, wrap)
        : wrapGroupTitleText(titleText, availW, fontSize, writingMode, wrap);

    const headerHeight =
      writingMode === 'vertical-lr'
        ? Math.max(
            26,
            Math.min(frame.height, Math.max(...lines.map((l) => Array.from(l).length)) * charStep + padding * 2)
          )
        : Math.max(24, lines.length * lineHeight + padding);

    const hy = position === 'top' ? frame.y : frame.y + frame.height - headerHeight;
    const headerRect: Rect = { x: frame.x, y: hy, width: frame.width, height: headerHeight };
    const toggleRect: Rect = {
      x: frame.x + frame.width - toggleSize - toggleMargin,
      y: hy + Math.max(3, (headerHeight - toggleSize) / 2),
      width: toggleSize,
      height: toggleSize,
    };
    const textOrigin = {
      x: frame.x + padding + (writingMode === 'vertical-lr' ? fontSize * 0.5 : 2),
      y: hy + (writingMode === 'vertical-lr' ? padding + fontSize : Math.max(fontSize + 4, lineHeight)),
    };
    return { style, headerRect, toggleRect, lines, textOrigin, lineStep: lineHeight, charStep };
  }

  // left 或 right 侧边栏标题（默认 vertical-lr 竖向排版，也可强制 horizontal-tb）
  const availH = Math.max(fontSize * 2, frame.height - padding * 2 - toggleSize - toggleMargin - 6);
  const lines =
    writingMode === 'vertical-lr'
      ? wrapGroupTitleText(titleText, availH, fontSize, 'vertical-lr', wrap)
      : wrapGroupTitleText(
          titleText,
          style.maxWidth ?? Math.max(48, Math.min(120, frame.width * 0.35)),
          fontSize,
          'horizontal-tb',
          wrap
        );

  const colStep = Math.max(lineHeight, fontSize + 4);
  const headerWidth =
    writingMode === 'vertical-lr'
      ? Math.max(26, lines.length * colStep + padding * 1.5)
      : Math.max(
          36,
          Math.min(
            style.maxWidth ?? frame.width * 0.45,
            Math.max(...lines.map((l) => Array.from(l).reduce((a, c) => a + estimateCharAdvance(c, fontSize), 0))) +
              padding * 2
          )
        );

  const hx = position === 'left' ? frame.x : frame.x + frame.width - headerWidth;
  const headerRect: Rect = { x: hx, y: frame.y, width: headerWidth, height: frame.height };
  const toggleRect: Rect = {
    x: hx + Math.max(3, (headerWidth - toggleSize) / 2),
    y: frame.y + frame.height - toggleSize - toggleMargin,
    width: toggleSize,
    height: toggleSize,
  };
  const textOrigin = {
    x: hx + padding + (writingMode === 'vertical-lr' ? fontSize * 0.5 : 0),
    y: frame.y + padding + fontSize,
  };

  return { style, headerRect, toggleRect, lines, textOrigin, lineStep: colStep, charStep };
}
