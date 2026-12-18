# 删除节点与连线前二次确认弹框

演示通过 `<TopoView :confirm-delete="..." />` 在用户按下 `Delete` / `Backspace` 键或调用 `topoRef.requestDelete(ids?)` 删除节点、连线前弹出二次确认弹框，防止误删关键拓扑元素，并完整支持内置弹框、自定义文案配置以及接入外部异步 UI 弹框（如 Element Plus / Ant Design Vue）。

<demo
  vue="DeleteConfirmDemo.vue"
  title="删除节点与连线前二次确认弹框"
  description="切换三种确认模式（内置默认弹框 / 自定义动态文案 / 外部异步确认回调），选中节点或连线按 Delete 键或点击工具栏按钮体验拦截、取消与撤销恢复。"
/>

## 三种配置方式

1. **内置默认弹框**：传入 `:confirm-delete="true"`，自动统计待删除的节点数与连线数，支持 `Esc` 取消、`Enter` 确认与明暗主题自适应。
2. **自定义标题与动态文案**：传入 `DeleteConfirmConfig` 对象（`{ title, message, confirmText, cancelText }`），`message` 支持函数 `(payload: DeleteConfirmPayload) => string`。
3. **接入外部异步 UI 弹框**：传入 `(payload: DeleteConfirmPayload) => boolean | Promise<boolean>`，返回 `true` 放行删除，返回 `false` 取消并触发 `@delete-cancel` 事件。
