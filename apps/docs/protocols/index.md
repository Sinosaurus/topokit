# 外部协议接入与自定义 Adapter

TopoKit 保持内核（`@nova-cbb/topo-core`）与视图层（`@nova-cbb/topo-vue`）的协议纯净，所有第三方图引擎或业务私有 JSON 协议均通过**独立适配器包（Adapter）**在数据边界完成双向转换：

- **渲染期零转换开销**：外部数据在加载时一次性转换为原生 `TopoDocument`，之后的 60fps WebGL2/Canvas2D 渲染、空间拾取、拖拽缩放、语义 LOD、撤销栈与协同编辑全部走 TopoKit 原生热路径。
- **按需引入、零包体积污染**：不使用某外部协议的项目无需打包任何转换代码。
- **统一接入契约**：通过标准接口 `TopoProtocolAdapter<TInput, TOutput, TOptions>`，可将 AntV X6、AntV G6、Cytoscape.js、GoJS、Mermaid 或任意后端 CMDB/业务拓扑 JSON 接入 TopoKit。

## 协议接入架构

```text
  外部协议数据（X6 / G6 / Cytoscape / 业务私有 JSON）
                    │
        adapter.fromProtocol(data)       ← 仅在加载边界转换
                    ▼
          TopoDocument（原生协议）
                    │
   ┌────────────────┴────────────────┐
   ▼                                 ▼
TopoEngineInstance             <TopoView />
(事务 / 撤销栈 / 分组 / 协同)    (WebGL2 / Canvas2D 渲染)
   │
   └─▶ adapter.toProtocol(doc)           ← 仅在保存/导出边界转换
                    ▼
          外部协议数据（回写后端）
```

## 通用协议适配器契约（`TopoProtocolAdapter`）

`@nova-cbb/topo-adapter-x6` 导出了通用协议契约 `TopoProtocolAdapter` 以及通用加载/导出工具函数：

```ts
export interface TopoProtocolAdapter<TInput = unknown, TOutput = TInput, TOptions = Record<string, unknown>> {
  /** 协议适配器唯一标识（如 'antv-x6'、'antv-g6'、'cytoscape'） */
  readonly id: string;
  /** 适配器展示名称 */
  readonly name: string;
  /** 将外部协议数据转换为原生 TopoDocument */
  fromProtocol(data: TInput, options?: TOptions): TopoDocument;
  /** 将原生 TopoDocument 导出回外部协议格式 */
  toProtocol(doc: TopoDocument): TOutput;
  /** 可选：判断未知输入是否属于该协议（便于多协议自动路由） */
  canHandle?(data: unknown): data is TInput;
}
```

### 通用加载与导出函数

```ts
import { createTopoEngine } from '@nova-cbb/topo-core';
import { x6ProtocolAdapter, loadWithProtocolAdapter, exportWithProtocolAdapter } from '@nova-cbb/topo-adapter-x6';

const engine = createTopoEngine();

// 使用任意协议适配器加载数据
loadWithProtocolAdapter(engine, x6ProtocolAdapter, x6Data);

// 将编辑后的文档导出回目标协议格式
const exported = exportWithProtocolAdapter(engine, x6ProtocolAdapter);
```

## 编写自定义协议适配器（以 AntV G6 / 业务 JSON 为例）

只需实现 `fromProtocol` 与 `toProtocol` 两个纯函数，即可让任意外部数据直接接入 `<TopoView>` 与 `TopoEngineInstance`：

```ts
import { TOPO_PROTOCOL_VERSION, type TopoDocument } from '@nova-cbb/topo-core';
import type { TopoProtocolAdapter } from '@nova-cbb/topo-adapter-x6';

interface CustomGraphData {
  nodes: Array<{ id: string; name: string; x: number; y: number; category?: string }>;
  links: Array<{ id?: string; from: string; to: string; bandwidth?: string }>;
}

export const customProtocolAdapter: TopoProtocolAdapter<CustomGraphData> = {
  id: 'custom-cmdb',
  name: 'CMDB Topology Adapter',

  canHandle(data): data is CustomGraphData {
    return Boolean(
      data &&
      typeof data === 'object' &&
      Array.isArray((data as CustomGraphData).nodes) &&
      Array.isArray((data as CustomGraphData).links)
    );
  },

  fromProtocol(input): TopoDocument {
    const positions: Record<string, [number, number]> = {};
    const nodes = input.nodes.map((n) => {
      positions[n.id] = [n.x, n.y];
      return {
        id: n.id,
        type: n.category ?? 'device-card',
        label: n.name,
        attrs: { category: n.category ?? 'default' },
        groupId: null,
      };
    });

    const edges = input.links.map((l, idx) => ({
      id: l.id ?? `edge-${idx + 1}`,
      type: 'physical-link',
      source: l.from,
      target: l.to,
      directed: true,
      label: l.bandwidth,
      attrs: l.bandwidth ? { bandwidth: l.bandwidth } : {},
    }));

    return {
      protocolVersion: TOPO_PROTOCOL_VERSION,
      revision: 0,
      meta: { id: 'custom-doc', title: 'CMDB Topology' },
      graph: { nodes, edges, groups: [] },
      views: {
        __none__: {
          positions,
          pins: {},
          edgeRoutes: {},
          groupFrames: {},
          zoneOffsets: {},
          camera: { x: 0, y: 0, zoom: 1 },
          settings: {
            edgeAnchorMode: 'edge',
            maxParallelEdges: 4,
            gridSnap: false,
            gridSize: 16,
          },
        },
      },
      activeView: '__none__',
      styles: { classes: {}, overrides: {} },
    };
  },

  toProtocol(doc): CustomGraphData {
    const view = doc.views[doc.activeView] ?? Object.values(doc.views)[0];
    return {
      nodes: doc.graph.nodes.map((n) => {
        const pos = view?.positions[n.id] ?? [0, 0];
        return {
          id: n.id,
          name: n.label ?? n.id,
          x: pos[0],
          y: pos[1],
          category: n.type,
        };
      }),
      links: doc.graph.edges.map((e) => ({
        id: e.id,
        from: e.source,
        to: e.target,
        bandwidth: e.label,
      })),
    };
  },
};
```

### 多协议自动识别加载

当系统同时存在历史 X6 数据、业务私有 JSON 与原生 TopoKit 文档时，可利用 `canHandle` 做统一路由：

```ts
import { x6ProtocolAdapter, loadWithProtocolAdapter } from '@nova-cbb/topo-adapter-x6';
import { customProtocolAdapter } from './custom-adapter';

const adapters = [x6ProtocolAdapter, customProtocolAdapter];

export function loadAnyTopology(engine: TopoEngineInstance, payload: unknown) {
  if (payload && typeof payload === 'object' && 'protocolVersion' in payload) {
    engine.load(payload as TopoDocument);
    return;
  }
  const matched = adapters.find((a) => a.canHandle?.(payload));
  if (!matched) throw new Error('Unsupported topology protocol');
  loadWithProtocolAdapter(engine, matched as never, payload as never);
}
```

## 官方与推荐协议适配器清单

| 协议 / 来源                                    | 包名 / 方式                                       | 说明                                                                                                             |
| :--------------------------------------------- | :------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------- |
| **AntV X6**                                    | [`@nova-cbb/topo-adapter-x6`](/protocols/antv-x6) | 官方独立适配器包：包含 X6 协议双向转换、`createX6GraphAdapter`、`createX6ViewAdapter` 与轻量 Cell/Node/Edge 代理 |
| **AntV G6 / Cytoscape / GoJS / 业务私有 JSON** | 实现 `TopoProtocolAdapter`                        | 按上方模板 50 行代码即可接入，零侵入复用 TopoKit 全部渲染、布局与协同能力                                        |
