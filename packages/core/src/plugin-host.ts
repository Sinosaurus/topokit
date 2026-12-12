import type {
  Disposable,
  EdgeTemplateDefinition,
  NodeTemplateDefinition,
  TEMPLATE_BUDGET as TemplateBudgetConst,
} from '../../../spec/topo-protocol';
import { TEMPLATE_BUDGET } from '../../../spec/topo-protocol';

export interface TopoPluginDefinition<Options = unknown, Api = unknown> {
  readonly name: string;
  readonly version: string;
  readonly dependsOn?: readonly string[];
  readonly enforce?: 'pre' | 'normal' | 'post';
  setup(ctx: PluginSetupContext, options: Options): Api;
  teardown?(): void;
}

export type PluginRegistration =
  | TopoPluginDefinition<any, any>
  | [TopoPluginDefinition<any, any>, unknown];

export interface PluginSetupContext {
  readonly templates: {
    registerNode(def: NodeTemplateDefinition): Disposable;
    registerEdge(def: EdgeTemplateDefinition): Disposable;
  };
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
        throw new Error(`E_TEMPLATE_BUDGET: Template "${def.type}" text "${prim.id}" exceeds maxTextLines (${budget.maxTextLines})`);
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
 * 阶段 1 §6.3：插件宿主（Kahn DAG 拓扑依赖排序、环检测、enforce 分级与故障自动回收）
 */
export class PluginHost {
  private nodeTemplates = new Map<string, NodeTemplateDefinition>();
  private edgeTemplates = new Map<string, EdgeTemplateDefinition>();
  private activeApis = new Map<string, unknown>();
  private cleanups = new Map<string, Array<() => void>>();
  private activePlugins = new Map<string, TopoPluginDefinition<any, any>>();

  getNodeTemplate(type: string): NodeTemplateDefinition | undefined {
    return this.nodeTemplates.get(type);
  }

  getEdgeTemplate(type: string): EdgeTemplateDefinition | undefined {
    return this.edgeTemplates.get(type);
  }

  getApi<T = unknown>(name: string): T | undefined {
    return this.activeApis.get(name) as T | undefined;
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

  loadAll(entries: readonly PluginRegistration[]): void {
    const normalized = entries.map((e, idx) =>
      Array.isArray(e) ? { plugin: e[0], options: e[1], order: idx } : { plugin: e, options: undefined, order: idx }
    );

    const byName = new Map(normalized.map(item => [item.plugin.name, item]));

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
      .filter(it => (inDegree.get(it.plugin.name) ?? 0) === 0)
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
        .filter(it => !sorted.includes(it))
        .map(it => it.plugin.name)
        .join(' -> ');
      throw new Error(`E_PLUGIN: Cyclic plugin dependency detected: ${stuck}`);
    }

    // 3. 按序激活，若 setup 抛错则逆序回收该插件已注册的所有扩展
    for (const { plugin, options } of sorted) {
      const pluginDisposers: Array<() => void> = [];
      const ctx: PluginSetupContext = {
        templates: {
          registerNode: def => {
            const d = this.registerNodeTemplate(def);
            pluginDisposers.push(() => d.dispose());
            return d;
          },
          registerEdge: def => {
            const d = this.registerEdgeTemplate(def);
            pluginDisposers.push(() => d.dispose());
            return d;
          },
        },
        getPluginApi: name => this.getApi(name),
        onDispose: fn => {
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
    plugin.teardown?.();
    const disposers = this.cleanups.get(name) ?? [];
    for (let i = disposers.length - 1; i >= 0; i--) disposers[i]!();
    this.cleanups.delete(name);
    this.activeApis.delete(name);
    this.activePlugins.delete(name);
  }

  dispose(): void {
    const names = Array.from(this.activePlugins.keys()).reverse();
    for (const n of names) this.unload(n);
    this.nodeTemplates.clear();
    this.edgeTemplates.clear();
  }
}
