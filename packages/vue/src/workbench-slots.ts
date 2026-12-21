import { h, type Slots, type VNodeChild } from 'vue';
import type { ElementId, HitTarget, I18nProvider, Point, TopoEngineInstance } from '@nova-cbb/topo-core';
import { resolveThemeTokenColor } from '@nova-cbb/topo-scene';

export interface BreadcrumbChainItem {
  readonly id: ElementId;
  readonly label: string;
}

export interface RenderWorkbenchSlotsArgs {
  readonly slots: Slots;
  readonly engine: TopoEngineInstance | null;
  readonly i18n: I18nProvider;
  readonly selection: readonly ElementId[];
  readonly hoverTarget: HitTarget | null;
  readonly hoverScreen: Point;
  readonly containerWidth?: number;
  readonly containerHeight?: number;
  readonly drillDownGroupId: ElementId | null;
  readonly setDrillDownGroup: (nextId: ElementId | null) => void;
  readonly resolveTargetWorld: (id: ElementId) => Point | null;
  readonly worldToScreen: (pt: Point) => Point;
  readonly screenToWorld: (pt: Point) => Point;
}

function buildDrillDownChain(
  engine: TopoEngineInstance,
  drillDownGroupId: ElementId | null
): BreadcrumbChainItem[] {
  if (!drillDownGroupId) return [];
  const chain: BreadcrumbChainItem[] = [];
  let cur: ElementId | null | undefined = drillDownGroupId;
  const seen = new Set<ElementId>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const g = engine.state.getGroup(cur);
    if (!g) break;
    chain.unshift({ id: g.id, label: g.label ?? g.id });
    cur = g.parentId;
  }
  return chain;
}

function renderDefaultBreadcrumb(
  engine: TopoEngineInstance,
  i18n: I18nProvider,
  chain: readonly BreadcrumbChainItem[],
  setDrillDownGroup: (nextId: ElementId | null) => void
): VNodeChild {
  const theme = engine.theme.getCurrent();
  const surfaceCss = resolveThemeTokenColor(theme, 'color.node.surface', '#0F172A');
  const accentCss = resolveThemeTokenColor(theme, 'color.state.selected', '#38BDF8');
  const textPrim = resolveThemeTokenColor(theme, 'color.text.primary', '#F8FAFC');
  const textSec = resolveThemeTokenColor(theme, 'color.text.secondary', '#64748B');

  return h(
    'nav',
    {
      class: 'topo-drilldown-breadcrumb',
      'aria-label': 'Group Drill-Down',
      style: {
        position: 'absolute',
        top: '12px',
        left: '12px',
        zIndex: 25,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '6px 10px',
        borderRadius: '8px',
        background: surfaceCss,
        backdropFilter: 'blur(8px)',
        border: `1px solid ${accentCss}`,
        color: textPrim,
        fontSize: '12px',
        boxShadow: '0 4px 16px rgba(2, 6, 23, 0.28)',
      },
    },
    [
      h(
        'button',
        {
          type: 'button',
          style: {
            background: 'transparent',
            border: 'none',
            color: accentCss,
            cursor: 'pointer',
            padding: '2px 4px',
            fontSize: '12px',
            fontWeight: 500,
          },
          onClick: () => setDrillDownGroup(null),
        },
        i18n.t('canvas.drillDownRoot')
      ),
      ...chain.flatMap((item, idx) => {
        const isLast = idx === chain.length - 1;
        return [
          h('span', { style: { color: textSec } }, '/'),
          isLast
            ? h('span', { style: { fontWeight: 600, color: textPrim, padding: '0 2px' } }, item.label)
            : h(
                'button',
                {
                  type: 'button',
                  style: {
                    background: 'transparent',
                    border: 'none',
                    color: accentCss,
                    cursor: 'pointer',
                    padding: '2px 4px',
                    fontSize: '12px',
                  },
                  onClick: () => setDrillDownGroup(item.id),
                },
                item.label
              ),
        ];
      }),
      h(
        'button',
        {
          type: 'button',
          style: {
            marginLeft: '6px',
            background: 'transparent',
            border: `1px solid ${accentCss}`,
            borderRadius: '5px',
            color: textPrim,
            cursor: 'pointer',
            padding: '2px 8px',
            fontSize: '11px',
            fontWeight: 500,
          },
          onClick: () => setDrillDownGroup(null),
        },
        i18n.t('canvas.drillDownExit')
      ),
    ]
  );
}

/**
 * 画布外围工作台具名插槽渲染器（严守画布内 100% 零 DOM 红线，所有插槽严格位于画布外围交互层）
 */
export function renderWorkbenchSlots(args: RenderWorkbenchSlotsArgs): VNodeChild[] {
  const {
    slots,
    engine,
    i18n,
    selection,
    hoverTarget,
    hoverScreen,
    drillDownGroupId,
    setDrillDownGroup,
    worldToScreen,
    screenToWorld,
  } = args;

  const nodes: VNodeChild[] = [];

  if (hoverTarget && slots.tooltip) {
    const cw = args.containerWidth ?? 0;
    const ch = args.containerHeight ?? 0;
    const flipX = cw > 260 && hoverScreen.x > cw - 260;
    const flipY = ch > 200 && hoverScreen.y > ch - 200;
    nodes.push(
      h(
        'div',
        {
          class: 'topo-slot-tooltip',
          style: {
            position: 'absolute',
            left: `${hoverScreen.x + (flipX ? -14 : 14)}px`,
            top: `${hoverScreen.y + (flipY ? -14 : 14)}px`,
            transform: `${flipX ? 'translateX(-100%)' : 'translateX(0)'} ${flipY ? 'translateY(-100%)' : 'translateY(0)'}`,
            pointerEvents: 'none',
            zIndex: 20,
          },
        },
        slots.tooltip({ target: hoverTarget, anchor: hoverScreen })
      )
    );
  }

  if (engine) {
    const chain = buildDrillDownChain(engine, drillDownGroupId);
    if (slots.breadcrumb) {
      if (chain.length > 0 || drillDownGroupId !== null) {
        nodes.push(
          h(
            'div',
            {
              class: 'topo-slot-breadcrumb',
              style: { position: 'absolute', top: '12px', left: '12px', zIndex: 25, pointerEvents: 'auto' },
            },
            slots.breadcrumb({
              chain,
              drillDownGroupId,
              select: (id: ElementId | null) => setDrillDownGroup(id),
              exit: () => setDrillDownGroup(null),
            })
          )
        );
      }
    } else if (chain.length > 0) {
      nodes.push(renderDefaultBreadcrumb(engine, i18n, chain, setDrillDownGroup));
    }

    if (slots.toolbar) {
      nodes.push(
        h(
          'div',
          {
            class: 'topo-slot-toolbar',
            style: { position: 'absolute', top: '12px', right: '12px', zIndex: 24, pointerEvents: 'auto' },
          },
          slots.toolbar({ engine, selection })
        )
      );
    }

    if (slots.legend) {
      nodes.push(
        h(
          'div',
          {
            class: 'topo-slot-legend',
            style: { position: 'absolute', bottom: '12px', left: '12px', zIndex: 22, pointerEvents: 'auto' },
          },
          slots.legend({ engine })
        )
      );
    }

    if (slots.minimap) {
      nodes.push(
        h(
          'div',
          {
            class: 'topo-slot-minimap',
            style: { position: 'absolute', bottom: '12px', right: '12px', zIndex: 22, pointerEvents: 'auto' },
          },
          slots.minimap({ engine })
        )
      );
    }

    if (slots.inspector) {
      nodes.push(
        h(
          'div',
          {
            class: 'topo-slot-inspector',
            style: { position: 'absolute', top: '56px', right: '12px', zIndex: 23, pointerEvents: 'auto' },
          },
          slots.inspector({ engine, selection })
        )
      );
    }

    if (slots.popover) {
      let anchorWorld: Point | null = null;
      let primaryId: ElementId | null = null;
      if (selection.length === 1) {
        primaryId = selection[0]!;
        anchorWorld = args.resolveTargetWorld(primaryId);
      } else if (hoverTarget?.id) {
        primaryId = hoverTarget.id;
        anchorWorld = args.resolveTargetWorld(primaryId) ?? hoverTarget.world;
      }
      if (primaryId && anchorWorld) {
        const anchorScreen = worldToScreen(anchorWorld);
        nodes.push(
          h(
            'div',
            {
              class: 'topo-slot-popover',
              style: {
                position: 'absolute',
                left: `${anchorScreen.x}px`,
                top: `${anchorScreen.y}px`,
                pointerEvents: 'auto',
                zIndex: 26,
              },
            },
            slots.popover({
              engine,
              targetId: primaryId,
              world: anchorWorld,
              anchor: anchorScreen,
              worldToScreen,
              screenToWorld,
            })
          )
        );
      }
    }

    if (slots.overlay) {
      nodes.push(
        h(
          'div',
          { style: { position: 'absolute', inset: '0', pointerEvents: 'none' } },
          slots.overlay({ engine, worldToScreen, screenToWorld })
        )
      );
    }
  }

  return nodes;
}
