import type { ElementId } from '../../../spec/topo-protocol';

export interface LiveMetricsPatch {
  nodes?: Record<ElementId, Record<string, unknown>>;
  edges?: Record<ElementId, Record<string, unknown>>;
}

export interface LiveMetricsChangeEvent {
  readonly version: number;
  readonly nodeIds: readonly ElementId[];
  readonly edgeIds: readonly ElementId[];
  readonly cleared: boolean;
}

export type LiveMetricsListener = (event: LiveMetricsChangeEvent) => void;

/**
 * 零历史高频瞬态遥测通道：
 * 面向实时监控指标（1~60Hz 推送）的独立内存覆盖层，
 * 完全旁路 Undo/Redo 历史栈与文档版本号，不污染持久化文档。
 */
export class LiveMetricsChannel {
  private readonly nodeMetrics = new Map<ElementId, Record<string, unknown>>();
  private readonly edgeMetrics = new Map<ElementId, Record<string, unknown>>();
  private readonly listeners = new Set<LiveMetricsListener>();
  private version = 0;

  hasData(): boolean {
    return this.nodeMetrics.size > 0 || this.edgeMetrics.size > 0;
  }

  getVersion(): number {
    return this.version;
  }

  getNode(id: ElementId): Readonly<Record<string, unknown>> | undefined {
    return this.nodeMetrics.get(id);
  }

  getEdge(id: ElementId): Readonly<Record<string, unknown>> | undefined {
    return this.edgeMetrics.get(id);
  }

  /**
   * 合并静态节点属性与实时遥测覆盖值；无实时数据时零拷贝直接返回原 attrs。
   */
  resolveNodeAttrs(node: {
    readonly id: ElementId;
    readonly attrs: Readonly<Record<string, unknown>>;
  }): Record<string, unknown> {
    const live = this.nodeMetrics.get(node.id);
    if (!live) return node.attrs as Record<string, unknown>;
    return { ...node.attrs, ...live };
  }

  /**
   * 合并静态边属性与实时遥测覆盖值；无实时数据时零拷贝直接返回原 attrs。
   */
  resolveEdgeAttrs(edge: {
    readonly id: ElementId;
    readonly attrs: Readonly<Record<string, unknown>>;
  }): Record<string, unknown> {
    const live = this.edgeMetrics.get(edge.id);
    if (!live) return edge.attrs as Record<string, unknown>;
    return { ...edge.attrs, ...live };
  }

  setNode(id: ElementId, metrics: Record<string, unknown>): number {
    return this.patch({ nodes: { [id]: metrics } });
  }

  setEdge(id: ElementId, metrics: Record<string, unknown>): number {
    return this.patch({ edges: { [id]: metrics } });
  }

  patch(input: LiveMetricsPatch): number {
    const changedNodes: ElementId[] = [];
    const changedEdges: ElementId[] = [];

    if (input.nodes) {
      for (const [id, patch] of Object.entries(input.nodes)) {
        if (!patch || typeof patch !== 'object') continue;
        const prev = this.nodeMetrics.get(id);
        this.nodeMetrics.set(id, prev ? { ...prev, ...patch } : { ...patch });
        changedNodes.push(id);
      }
    }

    if (input.edges) {
      for (const [id, patch] of Object.entries(input.edges)) {
        if (!patch || typeof patch !== 'object') continue;
        const prev = this.edgeMetrics.get(id);
        this.edgeMetrics.set(id, prev ? { ...prev, ...patch } : { ...patch });
        changedEdges.push(id);
      }
    }

    if (changedNodes.length === 0 && changedEdges.length === 0) {
      return this.version;
    }

    this.version += 1;
    this.emit({
      version: this.version,
      nodeIds: changedNodes,
      edgeIds: changedEdges,
      cleared: false,
    });
    return this.version;
  }

  clearNodes(ids?: readonly ElementId[]): number {
    const removed: ElementId[] = [];
    if (!ids) {
      if (this.nodeMetrics.size === 0) return this.version;
      for (const id of this.nodeMetrics.keys()) removed.push(id);
      this.nodeMetrics.clear();
    } else {
      for (const id of ids) {
        if (this.nodeMetrics.delete(id)) removed.push(id);
      }
    }
    if (removed.length === 0) return this.version;
    this.version += 1;
    this.emit({ version: this.version, nodeIds: removed, edgeIds: [], cleared: true });
    return this.version;
  }

  clearEdges(ids?: readonly ElementId[]): number {
    const removed: ElementId[] = [];
    if (!ids) {
      if (this.edgeMetrics.size === 0) return this.version;
      for (const id of this.edgeMetrics.keys()) removed.push(id);
      this.edgeMetrics.clear();
    } else {
      for (const id of ids) {
        if (this.edgeMetrics.delete(id)) removed.push(id);
      }
    }
    if (removed.length === 0) return this.version;
    this.version += 1;
    this.emit({ version: this.version, nodeIds: [], edgeIds: removed, cleared: true });
    return this.version;
  }

  pruneRemoved(nodeIds: readonly ElementId[], edgeIds: readonly ElementId[]): number {
    const removedNodes: ElementId[] = [];
    const removedEdges: ElementId[] = [];
    for (const id of nodeIds) {
      if (this.nodeMetrics.delete(id)) removedNodes.push(id);
    }
    for (const id of edgeIds) {
      if (this.edgeMetrics.delete(id)) removedEdges.push(id);
    }
    if (removedNodes.length === 0 && removedEdges.length === 0) return this.version;
    this.version += 1;
    this.emit({ version: this.version, nodeIds: removedNodes, edgeIds: removedEdges, cleared: true });
    return this.version;
  }

  clearAll(): number {
    if (!this.hasData()) return this.version;
    const nodeIds = Array.from(this.nodeMetrics.keys());
    const edgeIds = Array.from(this.edgeMetrics.keys());
    this.nodeMetrics.clear();
    this.edgeMetrics.clear();
    this.version += 1;
    this.emit({ version: this.version, nodeIds, edgeIds, cleared: true });
    return this.version;
  }

  subscribe(listener: LiveMetricsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.nodeMetrics.clear();
    this.edgeMetrics.clear();
    this.listeners.clear();
  }

  private emit(ev: LiveMetricsChangeEvent): void {
    for (const listener of this.listeners) {
      listener(ev);
    }
  }
}
