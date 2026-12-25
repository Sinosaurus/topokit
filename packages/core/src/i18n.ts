import type { Disposable } from '../../../spec/topo-protocol';

export type BuiltinLocaleId = 'zh-CN' | 'en-US';

export const ZH_CN_MESSAGES = {
  'canvas.ariaRegionLabel': '交互式拓扑画布（支持 Tab 遍历元素、方向键移动、Enter 折叠展开分组、Esc 取消操作）',
  'canvas.dropIntoGroup': '+ 释放移入「{label}」',
  'canvas.dropIntoZone': '+ 释放移入分区「{label}」',
  'canvas.detachAndDropIntoZone': '↗ 移出分组并转入「{label}」',
  'canvas.detachFromGroup': '↗ 释放移出当前分组',
  'canvas.detachFromZone': '↗ 释放移出当前分区',
  'canvas.detachToFree': '↗ 释放为独立节点',
  'canvas.detachSubgroup': '↗ 释放移出父分组',
  'canvas.willDetachSuffix': '{label} (将移出)',
  'canvas.dropIntoGroupShort': '松手移入',
  'canvas.collapsedGroupHint': '双击下钻 · 点击右上角展开',
  'canvas.emptyGroupHint': '空分组 · 可拖入节点或右键删除',
  'canvas.aggregateEdge': '聚合连线',
  'canvas.drillDownRoot': '全部拓扑',
  'canvas.drillDownExit': '退出下钻',
  'canvas.externalStubTag': '外部连接',
  'canvas.aggregatedNodes': '聚合 {count} 个节点',
  'canvas.zoneTitle': '分区 · {label} ({count})',
  'a11y.selectionEmpty': '已清空选中项',
  'a11y.selectionSummary': '已选中 {count} 个元素：{labels}',
  'a11y.groupExpanded': '分组「{label}」已展开',
  'a11y.groupCollapsed': '分组「{label}」已折叠',
  'a11y.nodesMoved': '已移动 {count} 个节点（偏移 {dx}, {dy}）',
  'a11y.dragCancelled': '已取消当前拖拽手势',
  'export.defaultWatermark': 'Kaiyang 高清拓扑导出',
  'export.scaleClamped': '导出分辨率超限，已自动钳位至 {scale}x ({width}×{height})',
  'error.readonlyVeto': '当前处于只读模式，禁止执行写操作',
  'error.danglingEdge': '节点存在关联连线，拒绝孤立删除',
  'error.templateBudget': '节点模板超出 12 图元硬预算上限',
  'error.exportOversize': '导出图像尺寸超出 32,767 像素安全上限',
  'lod.l0': 'L0 宏观圆点',
  'lod.l1': 'L1 简卡图标',
  'lod.l2': 'L2 摘要卡片',
  'lod.l3': 'L3 完整细节',
  'lod.l3Plus': 'L3+ 近景详情',
  'legend.title': '图例过滤 (点击切换):',
  'legend.reset': '重置图例',
} as const;

export type TopoMessageKey = keyof typeof ZH_CN_MESSAGES;
export type LocaleDictionary = Record<TopoMessageKey, string> & Record<string, string>;

export const EN_US_MESSAGES: LocaleDictionary = {
  'canvas.ariaRegionLabel':
    'Interactive topology canvas (Tab to cycle elements, Arrow keys to nudge, Enter to toggle group, Esc to cancel)',
  'canvas.dropIntoGroup': '+ Drop into "{label}"',
  'canvas.dropIntoZone': '+ Drop into zone "{label}"',
  'canvas.detachAndDropIntoZone': '↗ Detach & move to "{label}"',
  'canvas.detachFromGroup': '↗ Release to detach from group',
  'canvas.detachFromZone': '↗ Release to detach from zone',
  'canvas.detachToFree': '↗ Release as standalone node',
  'canvas.detachSubgroup': '↗ Release to unnest from parent group',
  'canvas.willDetachSuffix': '{label} (detaching)',
  'canvas.dropIntoGroupShort': 'Drop Here',
  'canvas.collapsedGroupHint': 'Double-click to drill down · Click + to expand',
  'canvas.emptyGroupHint': 'Empty group · Drop nodes or right-click to delete',
  'canvas.aggregateEdge': 'Aggregated Link',
  'canvas.drillDownRoot': 'All Topology',
  'canvas.drillDownExit': 'Exit Drill-Down',
  'canvas.externalStubTag': 'External',
  'canvas.aggregatedNodes': '{count} nodes',
  'canvas.zoneTitle': 'Zone · {label} ({count})',
  'a11y.selectionEmpty': 'Selection cleared',
  'a11y.selectionSummary': 'Selected {count} item(s): {labels}',
  'a11y.groupExpanded': 'Group "{label}" expanded',
  'a11y.groupCollapsed': 'Group "{label}" collapsed',
  'a11y.nodesMoved': 'Moved {count} node(s) by ({dx}, {dy})',
  'a11y.dragCancelled': 'Drag gesture cancelled',
  'export.defaultWatermark': 'Kaiyang High-Res Topology Export',
  'export.scaleClamped': 'Export size exceeded limit; clamped to {scale}x ({width}×{height})',
  'error.readonlyVeto': 'Write command vetoed in readonly mode',
  'error.danglingEdge': 'Cannot remove node with incident edges',
  'error.templateBudget': 'Node template exceeds 12-primitive budget',
  'error.exportOversize': 'Export dimension exceeds 32,767px safety limit',
  'lod.l0': 'L0 Macro Dots',
  'lod.l1': 'L1 Icon Card',
  'lod.l2': 'L2 Compact',
  'lod.l3': 'L3 Full Detail',
  'lod.l3Plus': 'L3+ Deep Detail',
  'legend.title': 'Legend Filter (click to toggle):',
  'legend.reset': 'Reset Legend',
};

export interface I18nProvider {
  getLocale(): string;
  setLocale(locale: string): void;
  registerLocale(locale: string, overrides: Partial<Record<TopoMessageKey | string, string>>): void;
  t(key: TopoMessageKey | string, params?: Record<string, string | number>): string;
  onChange(listener: (locale: string) => void): Disposable;
}

/**
 * 阶段 4 §2.3：零 DOM 双语及可扩展国际化字典提供者
 */
export function createI18nProvider(
  initialLocale: BuiltinLocaleId | string = 'zh-CN',
  customLocales?: Record<string, Partial<Record<TopoMessageKey | string, string>>>
): I18nProvider {
  const dicts = new Map<string, Record<string, string>>([
    ['zh-CN', { ...ZH_CN_MESSAGES }],
    ['en-US', { ...EN_US_MESSAGES }],
  ]);

  if (customLocales) {
    for (const [loc, entries] of Object.entries(customLocales)) {
      const base = dicts.get(loc) ?? { ...EN_US_MESSAGES };
      const merged: Record<string, string> = { ...base };
      for (const [k, v] of Object.entries(entries)) {
        if (typeof v === 'string') merged[k] = v;
      }
      dicts.set(loc, merged);
    }
  }

  let currentLocale = dicts.has(initialLocale) ? initialLocale : 'zh-CN';
  const listeners = new Set<(locale: string) => void>();

  return {
    getLocale: () => currentLocale,
    setLocale(nextLocale: string) {
      if (!dicts.has(nextLocale)) {
        dicts.set(nextLocale, { ...EN_US_MESSAGES });
      }
      if (currentLocale !== nextLocale) {
        currentLocale = nextLocale;
        for (const fn of listeners) fn(currentLocale);
      }
    },
    registerLocale(locale: string, overrides: Partial<Record<TopoMessageKey | string, string>>) {
      const base = dicts.get(locale) ?? { ...EN_US_MESSAGES };
      const merged: Record<string, string> = { ...base };
      for (const [k, v] of Object.entries(overrides)) {
        if (typeof v === 'string') merged[k] = v;
      }
      dicts.set(locale, merged);
      if (locale === currentLocale) {
        for (const fn of listeners) fn(currentLocale);
      }
    },
    t(key: TopoMessageKey | string, params?: Record<string, string | number>): string {
      const activeDict: Record<string, string> =
        dicts.get(currentLocale) ?? (ZH_CN_MESSAGES as unknown as Record<string, string>);
      const raw: string =
        activeDict[key] ??
        (EN_US_MESSAGES as Record<string, string>)[key] ??
        (ZH_CN_MESSAGES as unknown as Record<string, string>)[key] ??
        key;
      if (!params) return raw;
      return raw.replace(/\{([A-Za-z0-9_]+)\}/g, (_m: string, token: string) => {
        const val = params[token];
        return val !== undefined ? String(val) : `{${token}}`;
      });
    },
    onChange(listener: (locale: string) => void): Disposable {
      listeners.add(listener);
      return {
        dispose: () => {
          listeners.delete(listener);
        },
      };
    },
  };
}
