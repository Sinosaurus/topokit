import { h, ref, type VNode } from 'vue';
import type { ElementId, TopoEngineInstance } from '@kaiyangjs/core';
import type { ConfirmDeleteProp, DeleteConfirmConfig, DeleteConfirmPayload } from './types';

export interface PendingDeleteDialogState {
  payload: DeleteConfirmPayload;
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  resolve: (confirmed: boolean) => void;
}

export function buildDeleteConfirmPayload(engine: TopoEngineInstance, ids: readonly ElementId[]): DeleteConfirmPayload {
  const uniqueIds = Array.from(new Set(ids));
  const nodeIds: ElementId[] = [];
  const edgeIds: ElementId[] = [];
  const groupIds: ElementId[] = [];
  for (const id of uniqueIds) {
    if (engine.state.getNode(id)) nodeIds.push(id);
    else if (engine.state.getEdge(id)) edgeIds.push(id);
    else if (engine.state.getGroup(id)) groupIds.push(id);
  }
  return { ids: uniqueIds, nodeIds, edgeIds, groupIds };
}

export function formatDefaultDeleteMessage(payload: DeleteConfirmPayload, isZh: boolean): string {
  const parts: string[] = [];
  if (payload.nodeIds.length > 0) {
    parts.push(isZh ? `${payload.nodeIds.length} 个节点` : `${payload.nodeIds.length} node(s)`);
  }
  if (payload.edgeIds.length > 0) {
    parts.push(isZh ? `${payload.edgeIds.length} 条连线` : `${payload.edgeIds.length} edge(s)`);
  }
  if (payload.groupIds.length > 0) {
    parts.push(isZh ? `${payload.groupIds.length} 个分组` : `${payload.groupIds.length} group(s)`);
  }
  const summary =
    parts.length > 0
      ? parts.join(isZh ? '、' : ', ')
      : isZh
        ? `${payload.ids.length} 个元素`
        : `${payload.ids.length} element(s)`;
  return isZh
    ? `确定删除选中的 ${summary} 吗？删除后可通过 Ctrl/Cmd+Z 撤销恢复。`
    : `Are you sure you want to delete ${summary}? You can undo with Ctrl/Cmd+Z.`;
}

export interface DeleteConfirmControllerDeps {
  getEngine: () => TopoEngineInstance | null;
  getSelection: () => readonly ElementId[];
  getConfirmDelete: () => ConfirmDeleteProp | undefined;
  getLocale: () => string;
  emitSelection: (ids: readonly ElementId[]) => void;
  emitBeforeDelete?: (payload: DeleteConfirmPayload) => void;
  emitDeleteCancel?: (payload: DeleteConfirmPayload) => void;
}

export function createDeleteConfirmController(deps: DeleteConfirmControllerDeps) {
  const pendingDialog = ref<PendingDeleteDialogState | null>(null);

  const executeDeleteNow = (engine: TopoEngineInstance, ids: readonly ElementId[]): boolean => {
    if (ids.length === 0 || engine.isReadonly()) return false;
    const removeNodes = ids.filter((id) => engine.state.getNode(id) !== undefined);
    const removeEdges = ids.filter((id) => engine.state.getEdge(id) !== undefined);
    if (removeNodes.length === 0 && removeEdges.length === 0) return false;
    engine.execute('graph.applyPatch', {
      removeNodes,
      removeEdges,
      cascade: 'remove-edges',
      attrsMerge: 'shallow-merge',
    });
    const removedSet = new Set([...removeNodes, ...removeEdges]);
    const remainingSel = deps.getSelection().filter((id) => !removedSet.has(id));
    if (remainingSel.length === 0) {
      engine.selection.clear();
      deps.emitSelection([]);
    } else if (remainingSel.length !== deps.getSelection().length) {
      engine.selection.set(remainingSel);
      deps.emitSelection(remainingSel);
    }
    return true;
  };

  const closePending = (confirmed: boolean) => {
    const cur = pendingDialog.value;
    if (!cur) return;
    pendingDialog.value = null;
    cur.resolve(confirmed);
  };

  const requestDelete = (explicitIds?: readonly ElementId[]): Promise<boolean> => {
    const engine = deps.getEngine();
    if (!engine || engine.isReadonly()) return Promise.resolve(false);
    const targetIds = explicitIds ? [...explicitIds] : [...deps.getSelection()];
    if (targetIds.length === 0) return Promise.resolve(false);

    const payload = buildDeleteConfirmPayload(engine, targetIds);
    deps.emitBeforeDelete?.(payload);

    const conf = deps.getConfirmDelete();
    const isEnabled =
      typeof conf === 'function'
        ? true
        : typeof conf === 'boolean'
          ? conf
          : conf && typeof conf === 'object'
            ? conf.enabled !== false
            : false;

    if (!isEnabled) {
      return Promise.resolve(executeDeleteNow(engine, payload.ids));
    }

    if (typeof conf === 'function') {
      return Promise.resolve(conf(payload))
        .then((ok) => {
          if (ok) return executeDeleteNow(engine, payload.ids);
          deps.emitDeleteCancel?.(payload);
          return false;
        })
        .catch(() => {
          deps.emitDeleteCancel?.(payload);
          return false;
        });
    }

    // 若已有未关闭弹框，先取消旧弹框
    if (pendingDialog.value) {
      closePending(false);
    }

    const isZh = !deps.getLocale().toLowerCase().startsWith('en');
    const cfg: DeleteConfirmConfig = typeof conf === 'object' && conf !== null ? conf : {};
    const title = cfg.title ?? (isZh ? '确认删除' : 'Confirm Delete');
    const message =
      typeof cfg.message === 'function'
        ? cfg.message(payload)
        : (cfg.message ?? formatDefaultDeleteMessage(payload, isZh));
    const confirmText = cfg.confirmText ?? (isZh ? '确认删除' : 'Delete');
    const cancelText = cfg.cancelText ?? (isZh ? '取消' : 'Cancel');

    return new Promise<boolean>((resolve) => {
      pendingDialog.value = {
        payload,
        title,
        message,
        confirmText,
        cancelText,
        resolve: (confirmed) => {
          if (confirmed) {
            resolve(executeDeleteNow(engine, payload.ids));
          } else {
            deps.emitDeleteCancel?.(payload);
            resolve(false);
          }
        },
      };
    });
  };

  return {
    pendingDialog,
    requestDelete,
    confirmPendingDelete: () => closePending(true),
    cancelPendingDelete: () => closePending(false),
  };
}

export function renderDeleteConfirmModal(params: {
  dialog: PendingDeleteDialogState | null;
  isLight: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): VNode | null {
  const { dialog, isLight, onConfirm, onCancel } = params;
  if (!dialog) return null;

  const panelBg = isLight ? '#FFFFFF' : '#0F172A';
  const panelBorder = isLight ? '#E2E8F0' : '#334155';
  const titleColor = isLight ? '#0F172A' : '#F8FAFC';
  const textColor = isLight ? '#475569' : '#CBD5E1';
  const cancelBg = isLight ? '#F1F5F9' : '#1E293B';
  const cancelColor = isLight ? '#334155' : '#E2E8F0';

  return h(
    'div',
    {
      class: 'topo-delete-confirm-backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': dialog.title,
      tabindex: -1,
      ref: (el: unknown) => {
        if (typeof HTMLElement !== 'undefined' && el instanceof HTMLElement) {
          queueMicrotask(() => {
            if (!el.contains(document.activeElement)) {
              el.focus();
            }
          });
        }
      },
      style: {
        position: 'absolute',
        inset: '0',
        zIndex: 60,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(2px)',
        outline: 'none',
      },
      onPointerdown: (e: PointerEvent) => e.stopPropagation(),
      onClick: (e: MouseEvent) => {
        if (e.target === e.currentTarget) onCancel();
      },
      onKeydown: (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          onConfirm();
        }
      },
    },
    [
      h(
        'div',
        {
          class: 'topo-delete-confirm-panel',
          style: {
            width: 'min(360px, calc(100% - 32px))',
            borderRadius: '12px',
            background: panelBg,
            border: `1px solid ${panelBorder}`,
            boxShadow: '0 20px 40px rgba(0, 0, 0, 0.28)',
            padding: '18px 20px 16px',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          },
        },
        [
          h(
            'div',
            {
              class: 'topo-delete-confirm-title',
              style: {
                fontSize: '15px',
                fontWeight: 600,
                color: titleColor,
                marginBottom: '8px',
              },
            },
            dialog.title
          ),
          h(
            'div',
            {
              class: 'topo-delete-confirm-message',
              style: {
                fontSize: '13px',
                lineHeight: 1.6,
                color: textColor,
                marginBottom: '18px',
              },
            },
            dialog.message
          ),
          h(
            'div',
            {
              class: 'topo-delete-confirm-actions',
              style: {
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
              },
            },
            [
              h(
                'button',
                {
                  type: 'button',
                  class: 'topo-delete-confirm-cancel',
                  style: {
                    padding: '6px 14px',
                    borderRadius: '6px',
                    border: `1px solid ${panelBorder}`,
                    background: cancelBg,
                    color: cancelColor,
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                  },
                  onClick: onCancel,
                },
                dialog.cancelText
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'topo-delete-confirm-ok',
                  style: {
                    padding: '6px 14px',
                    borderRadius: '6px',
                    border: 'none',
                    background: '#EF4444',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  },
                  onClick: onConfirm,
                },
                dialog.confirmText
              ),
            ]
          ),
        ]
      ),
    ]
  );
}
