# 多人协同与高清导出

企业级拓扑工具通常需要在团队间共享编辑，并把成品高清导出到运维报告、汇报 PPT 或架构评审文档中。TopoKit 通过 `@nova-cbb/topo-collab-yjs`、`@nova-cbb/topo-export-svg` 与 `@nova-cbb/topo-export-png` 分别提供生产级方案。

## Yjs CRDT 多人实时协同（`@nova-cbb/topo-collab-yjs`）

`@nova-cbb/topo-collab-yjs` 基于 HLC（混合逻辑时钟）与字段级 CRDT 单元格，将本地引擎事务与远端协同通道双向同步，同时提供在线成员光标（Presence）与元素编辑租约锁：

```ts
import {
  InMemoryCollabHub,
  YjsCollabAdapter,
  attachCollabToEngine,
  type CollabTransport,
} from '@nova-cbb/topo-collab-yjs';
import type { TopoEngineInstance } from '@nova-cbb/topo-core';

// 本地联调或双屏演示可直接用内存 Hub；生产环境替换为 WebSocket / y-websocket Transport
const hub = new InMemoryCollabHub();
const transport: CollabTransport = hub.createTransport('user-alice');

const adapter = new YjsCollabAdapter({
  clientId: 'user-alice',
  user: { id: 'alice', name: 'Alice', color: '#38bdf8' },
  role: 'editor', // 支持 'owner' | 'editor' | 'viewer'
  conflictPolicy: 'soft-lock',
  transport,
});

// 1. 挂载到引擎并建立双向同步
const detach = attachCollabToEngine(engine, adapter);

// 2. 发起连接（进入 'live' 状态后开始收发 CRDT 增量）
await adapter.connect(engine.serialize());

// 3. 监听远端成员在线状态与光标/选区
const unsubPresence = adapter.presence.onChange(peers => {
  console.log('当前在线协作者:', peers);
});

// 组件销毁时解绑并释放协同通道
unsubPresence.dispose();
detach();
adapter.dispose();
```

协同内置的关键保障：
- **远端变更不污染本地撤销栈**：远端同步下来的事务标记为 `origin: 'remote'`，按 `Ctrl+Z` 只会撤销你自己的操作。
- **租约锁与角色控制**：`viewer` 角色自动拒绝本地写入；编辑态拖拽节点时自动广播短租约，降低并发冲突概率。

## 矢量 SVG 导出（`@nova-cbb/topo-export-svg`）

`@nova-cbb/topo-export-svg` 零 DOM 依赖，既可在浏览器中一键下载，也可部署在 Node.js 服务端批量生成架构图。导出的 SVG 具备：

- `<defs>` 统一复用箭头与标记符号；
- 语义化四层分组：`layer-zones` / `layer-groups` / `layer-edges` / `layer-nodes`（方便导入 Figma / Illustrator 二次编辑）；
- 全部节点标题、标签与水印均经过 `escapeXml` 严格转义，杜绝存储型 XSS。

```ts
import { exportDocumentToSvg } from '@nova-cbb/topo-export-svg';

export function downloadSvg(engine: TopoEngineInstance) {
  const svgString = exportDocumentToSvg(
    engine.getDocument(),
    engine.theme.getCurrent(),
    {
      padding: 48,
      collapsedGroups: engine.groups.getCollapsedIds(),
      watermark: 'TopoKit · 内部架构图',
    }
  );

  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'topology.svg';
  a.click();
  URL.revokeObjectURL(url);
}
```

## 高清分块流式 PNG 导出（`@nova-cbb/topo-export-png`）

对于包含数千节点、总尺寸超过 8000×6000 px 的超大图，直接创建一张超大离屏 Canvas 会瞬间触发浏览器 OOM 或单边上限崩溃。

`<TopoView>` 内置的 `exportFullGraphPng()` 底层调用 `@nova-cbb/topo-export-png` 的 **水平条带 + 列切片流式编码器**：

- 峰值仅占用单个水平条带（默认 512px 高）的像素缓冲；
- 所有分块汇入单个连续 RFC 1950 zlib 流并写入标准 `pHYs` 打印 DPI 元数据；
- 单边超过 `32,767 px` 或总像素超过 64MP 预算时自动安全钳位缩放倍率。

```ts
async function downloadFullPng() {
  const result = await topoRef.value?.exportFullGraphPng({
    scale: 2, // 2x Retina 高清（144/192 DPI）
    padding: 48,
    watermark: 'TopoKit Export',
  });
  if (!result) return;

  const blob = new Blob([result.png], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `topology-${result.plan.width}x${result.plan.height}.png`;
  a.click();
  URL.revokeObjectURL(url);
}
```
