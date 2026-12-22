import { computed, ref, type Ref, type ShallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@nova-cbb/topo-core';
import type { ViewMode } from '@nova-cbb/topo-vue';
import type { TopoViewExposed } from '../types';

export interface AppStageHelpersDeps {
  engineInstance: ShallowRef<TopoEngineInstance | null>;
  topoViewRef: Ref<TopoViewExposed | null>;
  selectedIds: ShallowRef<readonly ElementId[]>;
  revisionTick: Ref<number>;
  isReadonly: Ref<boolean>;
  macroConstellation: Ref<boolean>;
  viewMode: Ref<ViewMode>;
  showView3dControls: Ref<boolean>;
  flashToast: (msg: string) => void;
}

export function useAppStageHelpers(deps: AppStageHelpersDeps) {
  const hiddenElementsCount = computed(() => {
    void deps.revisionTick.value;
    const eng = deps.engineInstance.value;
    if (!eng) return 0;
    const h = eng.visibility.getHiddenIds();
    return h.nodes.length + h.groups.length;
  });

  function handleShowAllHidden() {
    const eng = deps.engineInstance.value;
    if (!eng || deps.isReadonly.value) return;
    eng.visibility.showAll();
    deps.revisionTick.value += 1;
    deps.flashToast('已显示全部隐藏元素');
  }

  const macroAlertIds = computed<ElementId[]>(() => {
    void deps.revisionTick.value;
    if (!deps.macroConstellation.value) return [];
    const eng = deps.engineInstance.value;
    if (!eng) return [];
    const ids: ElementId[] = [];
    for (const n of eng.getDocument().graph.nodes) {
      const st = String(n.attrs?.status ?? '').toLowerCase();
      const sev = String(n.attrs?.severity ?? '').toLowerCase();
      if (st === 'down' || st === 'error' || sev === 'critical' || n.attrs?.alarm === true) {
        ids.push(n.id);
      }
    }
    return ids;
  });

  const macroAlertCursor = ref(0);
  function focusNextMacroAlert() {
    const ids = macroAlertIds.value;
    if (ids.length === 0) {
      deps.flashToast('当前拓扑无故障节点');
      return;
    }
    const idx = macroAlertCursor.value % ids.length;
    const targetId = ids[idx]!;
    macroAlertCursor.value = (idx + 1) % ids.length;
    deps.topoViewRef.value?.exitDrillDown?.();
    deps.selectedIds.value = [targetId];
    deps.topoViewRef.value?.focusNode?.(targetId, 1.12, { animate: true, durationMs: 380 });
    const label = deps.engineInstance.value?.state.getNode(targetId)?.label ?? targetId;
    deps.flashToast(`已定位故障 (${idx + 1}/${ids.length})：${label}`);
  }

  function toggleViewMode25D() {
    if (deps.viewMode.value === '2.5d') {
      deps.viewMode.value = '2d';
      deps.showView3dControls.value = false;
      deps.flashToast('已切换回 2D 平面视角');
    } else {
      deps.viewMode.value = '2.5d';
      deps.showView3dControls.value = true;
      deps.flashToast('已切换至 2.5D 立体视角：支持等轴测地台、立牌节点与 3D 飞线');
    }
  }

  return {
    hiddenElementsCount,
    handleShowAllHidden,
    macroAlertIds,
    focusNextMacroAlert,
    toggleViewMode25D,
  };
}
