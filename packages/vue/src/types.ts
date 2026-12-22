import type { InjectionKey, ShallowRef } from 'vue';
import type { ElementId, HitTarget, Point, TopoEngineInstance } from '@nova-cbb/topo-core';
import type { ActiveRenderBackend, TopoCameraSnapshot, ViewportFitOptions } from '@nova-cbb/topo-canvas';

export * from '@nova-cbb/topo-canvas';

export interface TopoProvidedContext {
  engine: ShallowRef<TopoEngineInstance | null>;
  selection: ShallowRef<readonly ElementId[]>;
  canUndo: ShallowRef<boolean>;
  canRedo: ShallowRef<boolean>;
  zoom: ShallowRef<number>;
  camera: ShallowRef<TopoCameraSnapshot>;
  hoverTarget: ShallowRef<HitTarget | null>;
  activeLensIds: ShallowRef<readonly string[]>;
  drillDownGroupId: ShallowRef<ElementId | null>;
  themeId: ShallowRef<string>;
  backend: ShallowRef<ActiveRenderBackend>;
  worldToScreen: (world: Point) => Point;
  screenToWorld: (screen: Point) => Point;
  fitView: (opts?: ViewportFitOptions) => void;
}

export const TOPO_CTX_KEY: InjectionKey<TopoProvidedContext> = /* @__PURE__ */ Symbol('TopoContext');
