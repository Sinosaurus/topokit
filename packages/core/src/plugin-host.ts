import type {
  AtomicOp,
  AttrValue,
  Disposable,
  EdgeTemplateDefinition,
  ElementId,
  EngineStateReadonly,
  NodeTemplateDefinition,
  Point,
  Rect,
  TEMPLATE_BUDGET as TemplateBudgetConst,
  TopoDocument,
} from '../../../spec/topo-protocol';
import { TEMPLATE_BUDGET } from '../../../spec/topo-protocol';
import type { BindingMapperFn } from './binding-operators';
import type { PluginFilterPredicateFn } from './validation';
import type { PluginZoneResolverFn } from './zone';

export interface PluginIconDefinition {
  /** 图标唯一名称（不区分大小写匹配，推荐小写 kebab-case） */
  readonly name: string;
  /** 标准 SVG path `d` 字符串（推荐，满足零 DOM 跨端与 Path2D 缓存） */
  readonly svgPath?: string;
  /** SVG viewBox 基准尺寸（默认 24，表示 0 0 24 24） */
  readonly viewBox?: number;
  /** 可选自定义绘制回调（渲染层上下文以 unknown 透传，严格保持 Core 零 DOM） */
  readonly draw?: (ctx: unknown, rect: Rect, tint: string) => void;
}

export type PluginRenderStage = 'beforeEdges' | 'afterEdges' | 'afterNodes' | 'afterOverlay';

export interface PluginRenderFrameContext {
  readonly tx: number;
  readonly ty: number;
  readonly zoom: number;
  readonly dpr: number;
  readonly width: number;
  readonly height: number;
  readonly phase: number;
  /** 当前帧节点的实时中心坐标（包含拖拽偏移与实时布局结果，插件渲染层应优先读取） */
  readonly nodePositions?: Readonly<Record<ElementId, readonly [number, number]>>;
  /** 当前帧被排除绘制的节点集合（如动静分层背景缓存中跳过正在拖动的节点） */
  readonly excludeNodeIds?: ReadonlySet<ElementId>;
  /** 仅需为该集合中的节点绘制附加层（如拖拽动态叠加层仅绘制正在拖动的节点） */
  readonly onlyNodeIds?: ReadonlySet<ElementId>;
}

export interface PluginRenderLayerDefinition {
  readonly id: string;
  readonly stage: PluginRenderStage;
  readonly order?: number;
  readonly render: (ctx: unknown, frame: PluginRenderFrameContext) => void;
}

export interface CustomPrimitiveEvalPayload {
  readonly id: string;
  readonly primitive: string;
  readonly rect: Rect;
  readonly props: Readonly<Record<string, AttrValue>>;
  readonly isLightTheme: boolean;
}

export interface PluginCustomPrimitiveDefinition {
  readonly name: string;
  readonly drawCanvas?: (ctx: unknown, payload: CustomPrimitiveEvalPayload) => void;
  readonly renderSvg?: (payload: CustomPrimitiveEvalPayload) => string;
}

export interface PluginCanvasPointerEvent {
  readonly world: Point;
  readonly screen: Point;
  readonly client: Point;
  readonly button: number;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  /** 指针下方是否命中了可见的拓扑节点/边/端口/手柄（供锁定叠加层执行智能点击穿透） */
  readonly underlyingTopologyHit?: boolean;
}

export interface PluginCanvasKeyEvent {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly isEditableTarget: boolean;
}

export interface PluginCanvasToolHost {
  requestRender(): void;
  invalidateCache(): void;
  ensureAnimationLoop(): void;
  isReadonly(): boolean;
  clearTopologySelection(): void;
  getZoom(): number;
  toWorld(clientX: number, clientY: number): Point;
  projectWorldToScreen(wx: number, wy: number, wz?: number): Point;
}

export interface PluginCanvasRenderContext {
  readonly zoom: number;
  readonly dpr: number;
  readonly width: number;
  readonly height: number;
  readonly flowPhase: number;
  readonly includeOverlays: boolean;
  readonly isLightTheme: boolean;
  readonly is25D?: boolean;
  readonly projectWorldToScreen?: (wx: number, wy: number, wz?: number) => Point;
}

/**
 * 通用零 DOM 画布交互工具与矢量叠加层 SPI：
 * 支持自定义标绘、自由批注、测距尺、区域圈选等业务插件零侵入挂载至画布渲染、指针交互、按序撤销与 SVG/PNG 导出管线。
 */
export interface PluginCanvasToolDefinition {
  readonly id: string;
  readonly order?: number;
  readonly hasActiveAnimation?: () => boolean;
  readonly getWorldBounds?: () => Rect | null;
  readonly getCursor?: () => string | null;
  readonly onPointerDown?: (ev: PluginCanvasPointerEvent, host: PluginCanvasToolHost) => boolean;
  readonly onPointerMove?: (ev: PluginCanvasPointerEvent, host: PluginCanvasToolHost) => boolean;
  readonly onPointerUp?: (ev: PluginCanvasPointerEvent, host: PluginCanvasToolHost) => boolean;
  readonly onPointerCancel?: (host: PluginCanvasToolHost) => void;
  readonly onDblClick?: (ev: PluginCanvasPointerEvent, host: PluginCanvasToolHost) => boolean;
  readonly onKeyDown?: (ev: PluginCanvasKeyEvent, host: PluginCanvasToolHost) => boolean;
  readonly getTransientHistoryState?: () => { readonly topUndoSeq: number; readonly topRedoSeq: number } | null;
  readonly undoTransient?: (host?: PluginCanvasToolHost) => boolean;
  readonly redoTransient?: (host?: PluginCanvasToolHost) => boolean;
  readonly renderCanvas?: (ctx: unknown, frame: PluginCanvasRenderContext) => void;
  readonly renderSvg?: (frame: { readonly isLightTheme: boolean }) => string;
}

export interface PluginCommandDefinition<TPayload = unknown, TResult = unknown> {
  readonly id: string;
  readonly label?: string;
  readonly shortcut?: string;
  readonly handler: (payload: TPayload) => TResult;
}

export type PluginMenuTargetKind = 'node' | 'edge' | 'group' | 'canvas';

export interface PluginMenuRuntimeContext {
  readonly kind: PluginMenuTargetKind;
  readonly targetId?: ElementId;
  readonly selectedNodeIds: readonly ElementId[];
  readonly selectedEdgeIds: readonly ElementId[];
}

export interface PluginContextMenuContribution {
  readonly id: string;
  readonly target: PluginMenuTargetKind | readonly PluginMenuTargetKind[];
  readonly label: string;
  readonly icon?: string;
  readonly order?: number;
  readonly when?: (ctx: PluginMenuRuntimeContext) => boolean;
  readonly run: (ctx: PluginMenuRuntimeContext) => void;
}

export type PluginLayoutRunner = (
  doc: TopoDocument,
  options?: Record<string, unknown>
) => Record<ElementId, [number, number]>;

export interface PluginValidationIssue {
  readonly code: string;
  readonly message: string;
  readonly elementId?: ElementId;
  readonly severity?: 'error' | 'warning';
}

export type PluginValidatorFn = (doc: TopoDocument) => readonly PluginValidationIssue[];

export class CommandVetoError extends Error {
  readonly code = 'E_COMMAND_VETOED' as const;
  readonly reason: string;
  readonly hookId?: string;

  constructor(reason: string, hookId?: string) {
    super(`E_COMMAND_VETOED: ${reason}`);
    this.name = 'CommandVetoError';
    this.reason = reason;
    this.hookId = hookId;
  }
}

export interface LocalTxHookContext {
  readonly label: string;
  readonly state: EngineStateReadonly;
  /** 当前本地事务已应用的原子操作快照 */
  readonly appliedOps: readonly AtomicOp[];
  /** 在同一本地事务内追加联动原子操作（与原操作共用同一条 Undo 记录） */
  apply(op: AtomicOp): void;
  /** 否决当前本地事务并触发 O(k) 逆操作完整回滚 */
  veto(reason: string): never;
}

export type PluginLocalTxHook = (ctx: LocalTxHookContext) => void;

export interface TopoPluginDefinition<Options = unknown, Api = unknown> {
  readonly name: string;
  readonly version: string;
  readonly dependsOn?: readonly string[];
  readonly enforce?: 'pre' | 'normal' | 'post';
  setup(ctx: PluginSetupContext, options: Options): Api;
  teardown?(): void;
}

export type PluginRegistration = TopoPluginDefinition<any, any> | [TopoPluginDefinition<any, any>, unknown];

export interface PluginSetupContext {
  readonly templates: {
    registerNode(def: NodeTemplateDefinition): Disposable;
    registerEdge(def: EdgeTemplateDefinition): Disposable;
    registerCustomPrimitive(def: PluginCustomPrimitiveDefinition): Disposable;
  };
  readonly icons: {
    register(def: PluginIconDefinition): Disposable;
    get(name: string): PluginIconDefinition | undefined;
  };
  readonly commands: {
    register<TPayload = unknown, TResult = unknown>(def: PluginCommandDefinition<TPayload, TResult>): Disposable;
    execute<TPayload = unknown, TResult = unknown>(id: string, payload?: TPayload): TResult;
  };
  readonly layouts: {
    register(name: string, runner: PluginLayoutRunner): Disposable;
    get(name: string): PluginLayoutRunner | undefined;
  };
  readonly renderLayers: {
    register(layer: PluginRenderLayerDefinition): Disposable;
  };
  readonly canvasTools: {
    register(tool: PluginCanvasToolDefinition): Disposable;
  };
  readonly contextMenu: {
    register(item: PluginContextMenuContribution): Disposable;
  };
  readonly validators: {
    register(name: string, fn: PluginValidatorFn): Disposable;
  };
  readonly zoneResolvers: {
    register(name: `${string}/${string}`, fn: PluginZoneResolverFn): Disposable;
    get(name: string): PluginZoneResolverFn | undefined;
  };
  readonly filterFns: {
    register(name: string, fn: PluginFilterPredicateFn): Disposable;
    get(name: string): PluginFilterPredicateFn | undefined;
  };
  readonly bindingMappers: {
    register(name: string, fn: BindingMapperFn): Disposable;
    get(name: string): BindingMapperFn | undefined;
  };
  /** 仅针对 origin === 'local' 事务生效的校验拦截与同事务联动增强钩子（不拦截远端 CRDT 与 Undo 回放） */
  readonly txHooks: {
    registerLocal(id: string, hook: PluginLocalTxHook): Disposable;
  };
  getEngine<T = unknown>(): T | undefined;
  getPluginApi<T = unknown>(name: string): T | undefined;
  onDispose(fn: () => void): void;
}

const ENFORCE_RANK: Record<'pre' | 'normal' | 'post', number> = {
  pre: 0,
  normal: 1,
  post: 2,
};

/** V-10: 模板注册期硬预算校验（单节点 <= 12 图元，文本 <= 3 个且每文本 <= 2 行） */
export function validateNodeTemplateBudget(
  def: NodeTemplateDefinition,
  budget: typeof TemplateBudgetConst = TEMPLATE_BUDGET
): void {
  let totalCost = 0;
  let textCount = 0;
  for (const prim of def.primitives) {
    if (prim.kind === 'custom') {
      totalCost += prim.cost ?? budget.defaultCustomPrimitiveCost;
    } else {
      totalCost += 1;
    }
    if (prim.kind === 'text') {
      textCount += 1;
      if ((prim.maxLines ?? 1) > budget.maxTextLines) {
        throw new Error(
          `E_TEMPLATE_BUDGET: Template "${def.type}" text "${prim.id}" exceeds maxTextLines (${budget.maxTextLines})`
        );
      }
    }
  }
  if (totalCost > budget.maxNodePrimitives) {
    throw new Error(
      `E_TEMPLATE_BUDGET: Template "${def.type}" primitive cost (${totalCost}) exceeds maxNodePrimitives (${budget.maxNodePrimitives})`
    );
  }
  if (textCount > budget.maxTextPrimitives) {
    throw new Error(
      `E_TEMPLATE_BUDGET: Template "${def.type}" text count (${textCount}) exceeds maxTextPrimitives (${budget.maxTextPrimitives})`
    );
  }
}

/**
 * 企业级插件微内核宿主（Kahn DAG 拓扑依赖排序、enforce 分级、多维扩展点注册与故障自动回滚）
 */
export class PluginHost {
  private boundEngine: unknown = undefined;
  private nodeTemplates = new Map<string, NodeTemplateDefinition>();
  private edgeTemplates = new Map<string, EdgeTemplateDefinition>();
  private customPrimitives = new Map<string, PluginCustomPrimitiveDefinition>();
  private icons = new Map<string, PluginIconDefinition>();
  private commands = new Map<string, PluginCommandDefinition<any, any>>();
  private layouts = new Map<string, PluginLayoutRunner>();
  private renderLayers = new Map<string, PluginRenderLayerDefinition>();
  private canvasTools = new Map<string, PluginCanvasToolDefinition>();
  private menuItems = new Map<string, PluginContextMenuContribution>();
  private validators = new Map<string, PluginValidatorFn>();
  private zoneResolvers = new Map<string, PluginZoneResolverFn>();
  private filterFns = new Map<string, PluginFilterPredicateFn>();
  private bindingMappers = new Map<string, BindingMapperFn>();
  private localTxHooks = new Map<string, PluginLocalTxHook>();
  private activeApis = new Map<string, unknown>();
  private cleanups = new Map<string, Array<() => void>>();
  private activePlugins = new Map<string, TopoPluginDefinition<any, any>>();

  bindEngine(engine: unknown): void {
    this.boundEngine = engine;
  }

  getEngine<T = unknown>(): T | undefined {
    return this.boundEngine as T | undefined;
  }

  getNodeTemplate(type: string): NodeTemplateDefinition | undefined {
    return this.nodeTemplates.get(type);
  }

  getEdgeTemplate(type: string): EdgeTemplateDefinition | undefined {
    return this.edgeTemplates.get(type);
  }

  getApi<T = unknown>(name: string): T | undefined {
    return this.activeApis.get(name) as T | undefined;
  }

  listPlugins(): string[] {
    return Array.from(this.activePlugins.keys());
  }

  registerNodeTemplate(def: NodeTemplateDefinition): Disposable {
    validateNodeTemplateBudget(def);
    this.nodeTemplates.set(def.type, def);
    return {
      dispose: () => {
        this.nodeTemplates.delete(def.type);
      },
    };
  }

  registerEdgeTemplate(def: EdgeTemplateDefinition): Disposable {
    this.edgeTemplates.set(def.type, def);
    return {
      dispose: () => {
        this.edgeTemplates.delete(def.type);
      },
    };
  }

  registerCustomPrimitive(def: PluginCustomPrimitiveDefinition): Disposable {
    this.customPrimitives.set(def.name, def);
    return {
      dispose: () => {
        this.customPrimitives.delete(def.name);
      },
    };
  }

  getCustomPrimitive(name: string): PluginCustomPrimitiveDefinition | undefined {
    return this.customPrimitives.get(name);
  }

  registerIcon(def: PluginIconDefinition): Disposable {
    const key = def.name.toLowerCase();
    this.icons.set(key, def);
    return {
      dispose: () => {
        this.icons.delete(key);
      },
    };
  }

  getIcon(name: string): PluginIconDefinition | undefined {
    const key = name.toLowerCase();
    const direct = this.icons.get(key);
    if (direct) return direct;
    // 兼容带命名空间前缀的图标键（如 'pack/gateway' <-> 'gateway'），按 '/' 分段边界匹配避免短词误命中
    const slashIdx = key.lastIndexOf('/');
    if (slashIdx >= 0) {
      const bare = key.slice(slashIdx + 1);
      const hit = this.icons.get(bare);
      if (hit) return hit;
    }
    const suffix = `/${key}`;
    for (const [k, v] of this.icons) {
      if (k.endsWith(suffix)) return v;
    }
    return undefined;
  }

  listIcons(): string[] {
    return Array.from(this.icons.keys());
  }

  registerCommand<TPayload = unknown, TResult = unknown>(def: PluginCommandDefinition<TPayload, TResult>): Disposable {
    if (this.commands.has(def.id)) {
      throw new Error(`E_PLUGIN_COMMAND: Command "${def.id}" is already registered`);
    }
    this.commands.set(def.id, def);
    return {
      dispose: () => {
        if (this.commands.get(def.id) === def) {
          this.commands.delete(def.id);
        }
      },
    };
  }

  executeCommand<TPayload = unknown, TResult = unknown>(id: string, payload?: TPayload): TResult {
    const cmd = this.commands.get(id);
    if (!cmd) throw new Error(`E_PLUGIN_COMMAND: Command "${id}" is not registered`);
    return cmd.handler(payload) as TResult;
  }

  listCommands(): ReadonlyArray<Omit<PluginCommandDefinition, 'handler'>> {
    return Array.from(this.commands.values()).map(({ id, label, shortcut }) => ({ id, label, shortcut }));
  }

  registerLayout(name: string, runner: PluginLayoutRunner): Disposable {
    this.layouts.set(name, runner);
    return {
      dispose: () => {
        this.layouts.delete(name);
      },
    };
  }

  getLayout(name: string): PluginLayoutRunner | undefined {
    return this.layouts.get(name);
  }

  listLayouts(): string[] {
    return Array.from(this.layouts.keys());
  }

  registerRenderLayer(layer: PluginRenderLayerDefinition): Disposable {
    this.renderLayers.set(layer.id, layer);
    return {
      dispose: () => {
        this.renderLayers.delete(layer.id);
      },
    };
  }

  getRenderLayers(stage: PluginRenderStage): PluginRenderLayerDefinition[] {
    const matched: PluginRenderLayerDefinition[] = [];
    for (const layer of this.renderLayers.values()) {
      if (layer.stage === stage) matched.push(layer);
    }
    if (matched.length > 1) {
      matched.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    return matched;
  }

  registerCanvasTool(tool: PluginCanvasToolDefinition): Disposable {
    this.canvasTools.set(tool.id, tool);
    return {
      dispose: () => {
        this.canvasTools.delete(tool.id);
      },
    };
  }

  getCanvasTools(): PluginCanvasToolDefinition[] {
    const list = Array.from(this.canvasTools.values());
    if (list.length > 1) {
      list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    return list;
  }

  getCanvasTool(id: string): PluginCanvasToolDefinition | undefined {
    return this.canvasTools.get(id);
  }

  registerContextMenu(item: PluginContextMenuContribution): Disposable {
    this.menuItems.set(item.id, item);
    return {
      dispose: () => {
        this.menuItems.delete(item.id);
      },
    };
  }

  getContextMenuItems(ctx: PluginMenuRuntimeContext): PluginContextMenuContribution[] {
    const matched: PluginContextMenuContribution[] = [];
    for (const item of this.menuItems.values()) {
      const targetMatch = Array.isArray(item.target) ? item.target.includes(ctx.kind) : item.target === ctx.kind;
      if (!targetMatch) continue;
      if (item.when && !item.when(ctx)) continue;
      matched.push(item);
    }
    if (matched.length > 1) {
      matched.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    return matched;
  }

  registerValidator(name: string, fn: PluginValidatorFn): Disposable {
    this.validators.set(name, fn);
    return {
      dispose: () => {
        this.validators.delete(name);
      },
    };
  }

  runValidators(doc: TopoDocument): PluginValidationIssue[] {
    const issues: PluginValidationIssue[] = [];
    for (const fn of this.validators.values()) {
      issues.push(...fn(doc));
    }
    return issues;
  }

  registerZoneResolver(name: `${string}/${string}`, fn: PluginZoneResolverFn): Disposable {
    this.zoneResolvers.set(name, fn);
    return {
      dispose: () => {
        this.zoneResolvers.delete(name);
      },
    };
  }

  getZoneResolver(name: string): PluginZoneResolverFn | undefined {
    return this.zoneResolvers.get(name);
  }

  registerFilterFn(name: string, fn: PluginFilterPredicateFn): Disposable {
    this.filterFns.set(name, fn);
    return {
      dispose: () => {
        this.filterFns.delete(name);
      },
    };
  }

  getFilterFn(name: string): PluginFilterPredicateFn | undefined {
    return this.filterFns.get(name);
  }

  registerBindingMapper(name: string, fn: BindingMapperFn): Disposable {
    this.bindingMappers.set(name, fn);
    return {
      dispose: () => {
        this.bindingMappers.delete(name);
      },
    };
  }

  getBindingMapper(name: string): BindingMapperFn | undefined {
    return this.bindingMappers.get(name);
  }

  registerLocalTxHook(id: string, hook: PluginLocalTxHook): Disposable {
    this.localTxHooks.set(id, hook);
    return {
      dispose: () => {
        this.localTxHooks.delete(id);
      },
    };
  }

  runLocalTxHooks(ctxOrBuilder: LocalTxHookContext | ((hookId: string) => LocalTxHookContext)): void {
    for (const [hookId, hook] of this.localTxHooks.entries()) {
      const ctx = typeof ctxOrBuilder === 'function' ? ctxOrBuilder(hookId) : ctxOrBuilder;
      hook(ctx);
    }
  }

  loadAll(entries: readonly PluginRegistration[]): void {
    const normalized = entries.map((e, idx) =>
      Array.isArray(e) ? { plugin: e[0], options: e[1], order: idx } : { plugin: e, options: undefined, order: idx }
    );

    const byName = new Map(normalized.map((item) => [item.plugin.name, item]));

    // 1. 校验缺失依赖
    for (const { plugin } of normalized) {
      for (const dep of plugin.dependsOn ?? []) {
        if (!byName.has(dep) && !this.activePlugins.has(dep)) {
          throw new Error(`E_PLUGIN: Plugin "${plugin.name}" missing dependency "${dep}"`);
        }
      }
    }

    // 2. Kahn 拓扑排序 + enforce 优先级稳定排序
    const inDegree = new Map<string, number>();
    const dependents = new Map<string, string[]>();
    for (const { plugin } of normalized) {
      inDegree.set(plugin.name, 0);
      dependents.set(plugin.name, []);
    }
    for (const { plugin } of normalized) {
      for (const dep of plugin.dependsOn ?? []) {
        if (byName.has(dep)) {
          inDegree.set(plugin.name, (inDegree.get(plugin.name) ?? 0) + 1);
          dependents.get(dep)!.push(plugin.name);
        }
      }
    }

    const ready = normalized
      .filter((it) => (inDegree.get(it.plugin.name) ?? 0) === 0)
      .sort((a, b) => {
        const ra = ENFORCE_RANK[a.plugin.enforce ?? 'normal'];
        const rb = ENFORCE_RANK[b.plugin.enforce ?? 'normal'];
        return ra !== rb ? ra - rb : a.order - b.order;
      });

    const sorted: typeof normalized = [];
    while (ready.length > 0) {
      const cur = ready.shift()!;
      sorted.push(cur);
      for (const nextName of dependents.get(cur.plugin.name) ?? []) {
        const deg = (inDegree.get(nextName) ?? 1) - 1;
        inDegree.set(nextName, deg);
        if (deg === 0) {
          ready.push(byName.get(nextName)!);
          ready.sort((a, b) => {
            const ra = ENFORCE_RANK[a.plugin.enforce ?? 'normal'];
            const rb = ENFORCE_RANK[b.plugin.enforce ?? 'normal'];
            return ra !== rb ? ra - rb : a.order - b.order;
          });
        }
      }
    }

    if (sorted.length !== normalized.length) {
      const stuck = normalized
        .filter((it) => !sorted.includes(it))
        .map((it) => it.plugin.name)
        .join(' -> ');
      throw new Error(`E_PLUGIN: Cyclic plugin dependency detected: ${stuck}`);
    }

    // 3. 按序激活，若 setup 抛错则逆序回收该插件已注册的所有扩展
    for (const { plugin, options } of sorted) {
      const pluginDisposers: Array<() => void> = [];
      const track = (d: Disposable): Disposable => {
        pluginDisposers.push(() => d.dispose());
        return d;
      };
      const ctx: PluginSetupContext = {
        templates: {
          registerNode: (def) => track(this.registerNodeTemplate(def)),
          registerEdge: (def) => track(this.registerEdgeTemplate(def)),
          registerCustomPrimitive: (def) => track(this.registerCustomPrimitive(def)),
        },
        icons: {
          register: (def) => track(this.registerIcon(def)),
          get: (name) => this.getIcon(name),
        },
        commands: {
          register: (def) => track(this.registerCommand(def)),
          execute: (id, payload) => this.executeCommand(id, payload),
        },
        layouts: {
          register: (name, runner) => track(this.registerLayout(name, runner)),
          get: (name) => this.getLayout(name),
        },
        renderLayers: {
          register: (layer) => track(this.registerRenderLayer(layer)),
        },
        canvasTools: {
          register: (tool) => track(this.registerCanvasTool(tool)),
        },
        contextMenu: {
          register: (item) => track(this.registerContextMenu(item)),
        },
        validators: {
          register: (name, fn) => track(this.registerValidator(name, fn)),
        },
        zoneResolvers: {
          register: (name, fn) => track(this.registerZoneResolver(name, fn)),
          get: (name) => this.getZoneResolver(name),
        },
        filterFns: {
          register: (name, fn) => track(this.registerFilterFn(name, fn)),
          get: (name) => this.getFilterFn(name),
        },
        bindingMappers: {
          register: (name, fn) => track(this.registerBindingMapper(name, fn)),
          get: (name) => this.getBindingMapper(name),
        },
        txHooks: {
          registerLocal: (id, hook) => track(this.registerLocalTxHook(id, hook)),
        },
        getEngine: () => this.getEngine(),
        getPluginApi: (name) => this.getApi(name),
        onDispose: (fn) => {
          pluginDisposers.push(fn);
        },
      };

      try {
        const api = plugin.setup(ctx, options);
        this.activePlugins.set(plugin.name, plugin);
        this.activeApis.set(plugin.name, api);
        this.cleanups.set(plugin.name, pluginDisposers);
      } catch (err) {
        for (let i = pluginDisposers.length - 1; i >= 0; i--) {
          pluginDisposers[i]!();
        }
        throw err;
      }
    }
  }

  unload(name: string): void {
    const plugin = this.activePlugins.get(name);
    if (!plugin) return;
    try {
      plugin.teardown?.();
    } finally {
      const disposers = this.cleanups.get(name) ?? [];
      for (let i = disposers.length - 1; i >= 0; i--) disposers[i]!();
      this.cleanups.delete(name);
      this.activeApis.delete(name);
      this.activePlugins.delete(name);
    }
  }

  dispose(): void {
    const names = Array.from(this.activePlugins.keys()).reverse();
    for (const n of names) this.unload(n);
    this.nodeTemplates.clear();
    this.edgeTemplates.clear();
    this.customPrimitives.clear();
    this.icons.clear();
    this.commands.clear();
    this.layouts.clear();
    this.renderLayers.clear();
    this.canvasTools.clear();
    this.menuItems.clear();
    this.validators.clear();
    this.zoneResolvers.clear();
    this.filterFns.clear();
    this.bindingMappers.clear();
    this.localTxHooks.clear();
    this.boundEngine = undefined;
  }
}
