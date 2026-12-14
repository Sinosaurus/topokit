# 高清分块 PNG / SVG 导出与双屏协同

**适用场景**：既要让团队成员在浏览器中多人实时协同编辑同一张拓扑图，又要支持把编辑好的拓扑图一键导出为可二次编辑的矢量 SVG 或 2x 高清打印级 PNG。

## 在线交互演示

<demo vue="ExportCollabDemo.vue" title="双屏 CRDT 实时协同与 SVG / 2x PNG 导出" description="在左右任一画布拖动节点、折叠分组或修改路由，另一侧实时同步；点击顶部按钮可直接下载矢量 SVG 或 2x 高清分块 PNG。" />

## 核心知识点

- **Yjs CRDT 双屏协同**：通过 `InMemoryCollabHub` + `attachCollabToEngine` 演示双端同步；生产环境仅需替换 `transport` 为 WebSocket 实现，远端变更自动标记 `origin: 'remote'` 不污染本地撤销栈。
- **矢量 SVG 导出**：按需懒加载 `@nova-cbb/topo-export-svg`，输出带 `<defs>` 复用与四层语义分组的防 XSS SVG。
- **分块流式 PNG 导出**：调用 `topoRef.exportFullGraphPng({ scale: 2 })`，水平条带流式编码并写入 `pHYs` DPI 元数据，防止大图 OOM。
