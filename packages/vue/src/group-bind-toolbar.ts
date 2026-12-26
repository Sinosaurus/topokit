import type { ElementId, Point, Rect, TopoEngineInstance } from '@kaiyangjs/core';
import { h, type VNode } from 'vue';

export interface GroupBindToolbarParams {
  engine: TopoEngineInstance | null;
  selection: readonly ElementId[];
  enabled: boolean;
  readonly: boolean;
  isLight: boolean;
  getGroupFrame: (groupId: ElementId) => Rect | null;
  worldToScreen: (pt: Point) => Point;
  onBindByBounds: (groupId: ElementId, mode: 'bind' | 'sync' | 'unbind') => void;
  onUnbindAll: (groupId: ElementId) => void;
}

export function renderGroupBindToolbar(p: GroupBindToolbarParams): VNode | null {
  if (!p.enabled || p.readonly || !p.engine || p.selection.length !== 1) return null;
  const groupId = p.selection[0]!;
  const group = p.engine.state.getGroup(groupId);
  if (!group) return null;
  if (p.engine.groups.getPhase(groupId).phase === 'collapsed') return null;

  const frame = p.getGroupFrame(groupId);
  if (!frame) return null;

  const anchorScreen = p.worldToScreen({ x: frame.x + frame.width * 0.5, y: frame.y });
  const top = Math.max(8, Math.round(anchorScreen.y - 38));
  const left = Math.round(anchorScreen.x);

  const bg = p.isLight ? 'rgba(255,255,255,0.96)' : 'rgba(15,23,42,0.94)';
  const border = p.isLight ? '1px solid rgba(148,163,184,0.45)' : '1px solid rgba(148,163,184,0.28)';
  const color = p.isLight ? '#0f172a' : '#e2e8f0';
  const btnStyle = {
    appearance: 'none',
    border: 'none',
    background: 'transparent',
    color,
    fontSize: '12px',
    lineHeight: '20px',
    padding: '2px 8px',
    borderRadius: '4px',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  } as const;
  const dividerStyle = {
    width: '1px',
    height: '14px',
    background: p.isLight ? 'rgba(148,163,184,0.4)' : 'rgba(148,163,184,0.25)',
  } as const;

  return h(
    'div',
    {
      class: 'topo-group-bind-toolbar',
      role: 'toolbar',
      'aria-label': '分组包围盒绑定操作',
      style: {
        position: 'absolute',
        left: `${left}px`,
        top: `${top}px`,
        transform: 'translateX(-50%)',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '2px',
        padding: '3px 6px',
        borderRadius: '6px',
        background: bg,
        border,
        boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
        zIndex: 25,
        pointerEvents: 'auto',
      },
      onPointerdown: (e: PointerEvent) => e.stopPropagation(),
    },
    [
      h(
        'button',
        {
          type: 'button',
          style: btnStyle,
          title: '将当前包围盒内的节点绑定到该分组',
          onClick: () => p.onBindByBounds(groupId, 'bind'),
        },
        '按包围盒绑定'
      ),
      h('span', { style: dividerStyle }),
      h(
        'button',
        {
          type: 'button',
          style: btnStyle,
          title: '按包围盒同步成员（盒内绑定、盒外解绑）',
          onClick: () => p.onBindByBounds(groupId, 'sync'),
        },
        '同步包围盒'
      ),
      h('span', { style: dividerStyle }),
      h(
        'button',
        {
          type: 'button',
          style: btnStyle,
          title: '解绑该分组内的全部成员',
          onClick: () => p.onUnbindAll(groupId),
        },
        '解绑全部'
      ),
    ]
  );
}
