# 节点与分组显隐控制

**适用场景**：运维排查、局部演示或分阶段展示时，按需隐藏/显示指定节点与分组（支持分组级联隐藏、自动裁剪隐藏选区、撤销/重做，以及与 Zone 分区投影、路径分析、动态图例、布局引擎全链路联动）。

## 在线交互演示

<demo vue="NodeVisibilityDemo.vue" title="节点与分组显隐全链路控制" description="使用左侧清单或顶部按钮隐藏/恢复节点与分组；隐藏节点自动从当前选区剔除，且支持一键全部显示。" />

## 核心知识点

- **核心 API**：`engine.visibility.hide(ids)`、`show(ids)`、`setVisible(ids, visible)`、`showAll()`、`isNodeVisible(id)`、`isGroupVisible(id)`、`getHiddenIds()`。
- **Vue 组件快捷方法**：通过模板引用直接调用 `topoRef.hideElements(ids)` / `showElements(ids)` / `setElementsVisible(ids, visible)` / `showAllElements()` / `getHiddenElementIds()`。
- **语义全链路一致**：被隐藏的节点/分组默认从渲染、命中测试、Tab 键盘遍历、Zone 分区投影、路径分析、图例统计与布局算法中排除（分析/布局 API 均支持 `includeHidden?: boolean` 显式放开）。
- **事务边界自动清理选区**：隐藏已选中元素时自动从选区剔除；若正在下钻的分组被隐藏，自动退出下钻回到全图。

完整方法签名详见 [API 参考：显隐控制](/api/topo-view#2-5d-立体视角与显隐快捷控制)。
