import type {
  Disposable,
  ElementId,
  ThemeDefinition,
  TopoDocument,
  TopoEngineInstance,
} from '@nova-cbb/topo-core';

export interface AdapterPropsSnapshot {
  document?: TopoDocument;
  theme?: string | ThemeDefinition;
  zoneDimension?: string | null;
  readonly?: boolean;
  selection?: readonly ElementId[];
}

function sameIdSet(a: readonly ElementId[], b: readonly ElementId[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  for (const id of a) {
    if (!setB.has(id)) return false;
  }
  return true;
}

/**
 * 阶段 1 §5.2 & §10.5：Vue 3 / React 共用的框架无关适配控制器
 * - 负责 Props 浅比较 → 下行命令转换，以及选中集双向绑定防回环（集合相等即跳过）
 */
export class FrameworkAdapterBridge implements Disposable {
  private prev: AdapterPropsSnapshot = {};
  private syncingFromProps = false;
  private readonly subs: Disposable[] = [];

  constructor(
    private readonly engine: TopoEngineInstance,
    callbacks?: {
      onSelectionEmit?: (ids: readonly ElementId[]) => void;
    }
  ) {
    if (callbacks?.onSelectionEmit) {
      this.subs.push(
        engine.events.on('selection:change', ({ ids }) => {
          if (this.syncingFromProps) return;
          callbacks.onSelectionEmit!(ids);
        })
      );
    }
  }

  syncProps(next: AdapterPropsSnapshot): void {
    this.syncingFromProps = true;
    try {
      // 1. document 仅比较对象引用（禁止深度遍历万级图）
      const docChanged = Boolean(next.document && next.document !== this.prev.document);
      if (docChanged && next.document) {
        this.engine.load(next.document);
      }

      // 2. readonly 同步（必须在命令下发前设置或延后设置）
      if (next.readonly !== undefined && next.readonly !== this.prev.readonly && !next.readonly) {
        this.engine.setReadonly(false);
      }

      // 3. 主题切换（零重布局；文档切换时显式 theme prop 优先覆盖文档内嵌的 themeId）
      if (next.theme !== undefined && (docChanged || next.theme !== this.prev.theme)) {
        this.engine.theme.apply(next.theme);
      }

      // 4. 分区维度切换
      if (next.zoneDimension !== undefined && next.zoneDimension !== this.prev.zoneDimension) {
        const prevRo = this.engine.isReadonly();
        if (prevRo) this.engine.setReadonly(false);
        this.engine.execute('zone.switchDimension', { dimensionId: next.zoneDimension }, { recordHistory: false });
        if (prevRo) this.engine.setReadonly(true);
      }

      // 5. 选中集同步（集合相等比较防回环）
      if (next.selection !== undefined && !sameIdSet(next.selection, this.engine.selection.getIds())) {
        this.engine.selection.set(next.selection, 'external');
      }

      if (next.readonly !== undefined && next.readonly !== this.prev.readonly && next.readonly) {
        this.engine.setReadonly(true);
      }

      this.prev = { ...next };
    } finally {
      this.syncingFromProps = false;
    }
  }

  dispose(): void {
    for (const s of this.subs) s.dispose();
    this.subs.length = 0;
  }
}

export interface ManagedGpuInstance {
  readonly id: string;
  isVisible(): boolean;
  lastActiveAt(): number;
  freezeToSnapshot(): void;
  restoreContext(): void;
}

/**
 * 阶段 1 §5.4 / R-08：单页多拓扑实例 WebGL 上下文上限管理器（默认上限 12 < Chrome 16 硬上限）
 */
export class GpuContextManager {
  private active = new Map<string, ManagedGpuInstance>();
  private frozen = new Set<string>();

  constructor(private readonly maxActiveContexts = 12) {}

  get activeCount(): number {
    return this.active.size - this.frozen.size;
  }

  isFrozen(id: string): boolean {
    return this.frozen.has(id);
  }

  acquire(inst: ManagedGpuInstance): void {
    this.active.set(inst.id, inst);
    if (this.frozen.has(inst.id)) {
      this.frozen.delete(inst.id);
      inst.restoreContext();
    }
    this.evictIfOverLimit(inst.id);
  }

  release(id: string): void {
    this.active.delete(id);
    this.frozen.delete(id);
  }

  private evictIfOverLimit(protectedId: string): void {
    while (this.activeCount > this.maxActiveContexts) {
      // 优先冻结不可见且最久未活跃的实例
      const candidates = Array.from(this.active.values())
        .filter(i => i.id !== protectedId && !this.frozen.has(i.id))
        .sort((a, b) => {
          if (a.isVisible() !== b.isVisible()) return a.isVisible() ? 1 : -1;
          return a.lastActiveAt() - b.lastActiveAt();
        });

      const victim = candidates[0];
      if (!victim) break;
      victim.freezeToSnapshot();
      this.frozen.add(victim.id);
    }
  }
}
