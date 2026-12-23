import type { TopoDocument, TopoEngineInstance } from '@nova-cbb/topo-core';
import {
  fromX6JSON,
  toX6JSON,
  type X6CellMetadata,
  type X6EdgeMetadata,
  type X6GraphData,
  type X6NodeMetadata,
} from './x6-protocol';
import { createX6GraphMethods, type TopoX6GraphMethods } from './x6-graph-methods';

/**
 * TopoKit 通用外部协议接入契约。
 * 任意第三方图协议（AntV X6 / G6 / Cytoscape / GoJS / Mermaid / 业务私有 JSON）
 * 只需实现 `fromProtocol` 与 `toProtocol`，即可零侵入接入 TopoKit 内核与渲染管线。
 */
export interface TopoProtocolAdapter<TInput = unknown, TOutput = TInput, TOptions = Record<string, unknown>> {
  /** 协议适配器唯一标识（如 'antv-x6'、'antv-g6'、'cytoscape'） */
  readonly id: string;
  /** 适配器展示名称 */
  readonly name: string;
  /** 将外部协议数据转换为原生 TopoDocument */
  fromProtocol(data: TInput, options?: TOptions): TopoDocument;
  /** 将原生 TopoDocument 导出回外部协议格式 */
  toProtocol(doc: TopoDocument): TOutput;
  /** 可选：判断未知输入是否属于该协议 */
  canHandle?(data: unknown): data is TInput;
}

export interface X6ProtocolOptions {
  title?: string;
  defaultNodeType?: string;
  defaultEdgeType?: string;
}

export interface X6SerializedOutput {
  cells: X6CellMetadata[];
  nodes: X6NodeMetadata[];
  edges: X6EdgeMetadata[];
}

/** 内置 AntV X6 协议适配器实例 */
export const x6ProtocolAdapter: TopoProtocolAdapter<X6GraphData, X6SerializedOutput, X6ProtocolOptions> = {
  id: 'antv-x6',
  name: 'AntV X6 Protocol Adapter',
  fromProtocol: (data, options) => fromX6JSON(data, options),
  toProtocol: (doc) => toX6JSON(doc),
  canHandle(data): data is X6GraphData {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const obj = data as Record<string, unknown>;
    return Array.isArray(obj.cells) || Array.isArray(obj.nodes) || Array.isArray(obj.edges);
  },
};

/** 使用任意协议适配器将外部数据加载到 TopoEngineInstance */
export function loadWithProtocolAdapter<TInput, TOutput, TOptions>(
  engine: TopoEngineInstance,
  adapter: TopoProtocolAdapter<TInput, TOutput, TOptions>,
  data: TInput,
  options?: TOptions
): TopoDocument {
  const doc = adapter.fromProtocol(data, options);
  engine.load(doc);
  return doc;
}

/** 使用任意协议适配器将 TopoEngineInstance 当前文档导出为目标协议 */
export function exportWithProtocolAdapter<TInput, TOutput, TOptions>(
  engine: TopoEngineInstance,
  adapter: TopoProtocolAdapter<TInput, TOutput, TOptions>
): TOutput {
  return adapter.toProtocol(engine.getDocument());
}

export interface X6GraphAdapter extends TopoX6GraphMethods {
  readonly engine: TopoEngineInstance;
  readonly protocol: typeof x6ProtocolAdapter;
}

/**
 * 为指定 TopoEngineInstance 创建独立的 AntV X6 Graph API 适配器，
 * 不修改底层 engine 实例，完全按需引入。
 */
export function createX6GraphAdapter(engine: TopoEngineInstance): X6GraphAdapter {
  const methods = createX6GraphMethods(engine);
  return {
    engine,
    protocol: x6ProtocolAdapter,
    ...methods,
  };
}
