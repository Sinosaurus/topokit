import type { Point } from '@nova-cbb/topo-core';

export const TACTICAL_PLOT_PLUGIN_NAME = '@nova-cbb/topo-plugin-tactical-plot';
export const DEFAULT_TACTICAL_PLOT_EXTENSION_KEY = 'tactical-plots';

export type TacticalFaction = 'red' | 'blue' | 'amber' | 'neutral';

export type TacticalMarkerIcon = 'target' | 'shield' | 'breach' | 'hq';

export type TacticalPlotKind =
  | 'attack-arrow'
  | 'arrow'
  | 'ellipse'
  | 'rect'
  | 'flag'
  | 'marker'
  | 'freehand'
  | 'text';

export type TacticalPlotTool = TacticalPlotKind | null;

export interface TacticalPlotStyle {
  /** 自定义主色（省略时按 faction 自动取红/蓝/警/中立战术配色） */
  color?: string;
  /** 填充透明度（0 ~ 1） */
  fillOpacity?: number;
  /** 描边线宽（世界坐标 px） */
  strokeWidth?: number;
  /** 是否使用虚线 */
  dashed?: boolean;
  /** 是否启用动态流光/雷达波纹效果 */
  animated?: boolean;
  /** 点标图标类型（仅 kind === 'marker' 时生效） */
  markerIcon?: TacticalMarkerIcon;
  /** 标签字号（世界坐标 px，默认 13） */
  fontSize?: number;
  /** 图标/旗帜缩放比例（默认 1） */
  scale?: number;
}

export interface TacticalPlotItem {
  readonly id: string;
  readonly kind: TacticalPlotKind;
  readonly faction: TacticalFaction;
  readonly points: readonly Point[];
  readonly label?: string;
  readonly style?: TacticalPlotStyle;
  readonly locked?: boolean;
  readonly visible?: boolean;
}

export interface TacticalPlotDraft {
  readonly kind: TacticalPlotKind;
  readonly faction: TacticalFaction;
  readonly points: Point[];
  readonly label?: string;
  readonly style?: TacticalPlotStyle;
}

export interface TacticalPlotHit {
  readonly plotId: string;
  readonly kind: 'body' | 'handle';
  readonly handleIndex: number;
}

export interface TacticalPlotDblClickPayload {
  readonly plot: TacticalPlotItem;
  readonly world: Point;
  readonly screen: Point;
}

export interface TacticalFactionTheme {
  readonly primary: string;
  readonly secondary: string;
  readonly glow: string;
  readonly badgeBg: string;
  readonly badgeText: string;
  readonly label: string;
}

export const TACTICAL_FACTION_PALETTE: Readonly<Record<TacticalFaction, TacticalFactionTheme>> = {
  red: {
    primary: '#EF4444',
    secondary: '#FCA5A5',
    glow: 'rgba(239, 68, 68, 0.45)',
    badgeBg: 'rgba(127, 29, 29, 0.9)',
    badgeText: '#FEF2F2',
    label: '红方',
  },
  blue: {
    primary: '#3B82F6',
    secondary: '#93C5FD',
    glow: 'rgba(59, 130, 246, 0.45)',
    badgeBg: 'rgba(30, 58, 138, 0.9)',
    badgeText: '#EFF6FF',
    label: '蓝方',
  },
  amber: {
    primary: '#F59E0B',
    secondary: '#FDE68A',
    glow: 'rgba(245, 158, 11, 0.45)',
    badgeBg: 'rgba(120, 53, 15, 0.9)',
    badgeText: '#FFFBEB',
    label: '警戒',
  },
  neutral: {
    primary: '#10B981',
    secondary: '#6EE7B7',
    glow: 'rgba(16, 185, 129, 0.42)',
    badgeBg: 'rgba(6, 78, 59, 0.9)',
    badgeText: '#ECFDF5',
    label: '中立',
  },
};

export function resolveTacticalFactionTheme(
  faction: TacticalFaction,
  customColor?: string,
  palette: Readonly<Record<TacticalFaction, TacticalFactionTheme>> = TACTICAL_FACTION_PALETTE
): TacticalFactionTheme {
  const base = palette[faction] ?? palette.red;
  if (!customColor) return base;
  return {
    ...base,
    primary: customColor,
    glow: customColor,
  };
}

let plotIdSeq = 1;
export function createTacticalPlotId(prefix = 'plot'): string {
  return `${prefix}-${Date.now().toString(36)}-${(plotIdSeq++).toString(36)}`;
}

export type TacticalLabelResolver = (
  kind: TacticalPlotKind,
  faction: TacticalFaction,
  markerIcon?: TacticalMarkerIcon
) => string;

export function getDefaultTacticalLabel(
  kind: TacticalPlotKind,
  faction: TacticalFaction,
  markerIcon?: TacticalMarkerIcon
): string {
  const side = TACTICAL_FACTION_PALETTE[faction]?.label ?? '红方';
  switch (kind) {
    case 'attack-arrow':
      return faction === 'blue' ? '蓝方反制通道' : `${side}突击路径`;
    case 'arrow':
      return faction === 'blue' ? '蓝方调度方向' : `${side}渗透方向`;
    case 'ellipse':
      return faction === 'blue' ? '蓝方重点防区' : `${side}突破区域`;
    case 'rect':
      return faction === 'blue' ? '蓝方隔离防线' : `${side}控制区`;
    case 'flag':
      return faction === 'blue' ? '蓝方核心阵地' : `${side}夺旗据点`;
    case 'marker': {
      if (markerIcon === 'shield') return `${side}防御节点`;
      if (markerIcon === 'breach') return `${side}突破点`;
      if (markerIcon === 'hq') return `${side}指挥节点`;
      return `${side}瞄准目标`;
    }
    case 'text':
      return `${side}态势标注`;
    case 'freehand':
      return '';
  }
}
