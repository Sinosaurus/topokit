# 手动创建连线（拖拽端口与连线模式）

**适用场景**：在交互式拓扑编辑器中，让用户通过鼠标拖拽直接在两个节点之间新建连线，或通过编程事务动态添加连线，同时监听 `@edge-create` 完成业务校验与属性补充。

## 在线交互演示

<demo
  vue="EdgeConnectDemo.vue"
  title="三种创建连线方式：四侧端口拖拽、整节点连线模式与代码创建"
  description="默认开启端口连接能力，将鼠标悬停或单击选中任意节点，从节点四侧出现的连接端口拖向目标节点即可建边；也可切换到「整节点连线模式」直接拖拉节点建边。"
/>

## 三种创建连线方式

### 1. 节点四侧端口拖拽（推荐默认编辑器模式）

在 `<TopoView>` 上开启 `:connectable="true"`，保持默认的 `interaction-mode="select"`：

- 鼠标悬停或单选节点时，节点上 / 右 / 下 / 左四侧自动显示连接端口（`connect-handle`）；
- 从任意端口按下鼠标并拖向目标节点（目标节点会自动高亮吸附），松开即可创建连线，并自动记录起止锚点（`sourceAnchor` / `targetAnchor`）；
- 平时点击节点本体依然保留选中与拖拽移动节点的能力，互不冲突。

```vue
<TopoView
  :document="doc"
  :connectable="true"
  default-edge-type="physical-link"
  :default-edge-directed="true"
  @edge-create="onEdgeCreate"
/>
```

### 2. 整节点连线模式（批量连线场景）

将 `:interaction-mode="'connect'"` 传入 `<TopoView>`：

- 无需对准边缘小端口，直接从任意节点本体按下并拖向目标节点即可连续创建多条连线；
- 适合画布工具栏提供「选择 / 连线」模式切换按钮的场景。

### 3. 代码事务创建（`edge.add`）

通过引擎事务提交 `edge.add` 原子操作，自动纳入撤销 / 重做历史栈并同步协同端：

```ts
engine.transaction('edge:add', (apply) => {
  apply({
    op: 'edge.add',
    edge: {
      id: 'e-new-1',
      type: 'physical-link',
      source: 'fw',
      target: 'app-a',
      directed: true,
      label: 'HTTPS 10G',
      attrs: {},
    },
  });
});
```

## 相关 Props 与事件

| 名称                    | 类型                                   | 默认值            | 说明                                                                    |
| :---------------------- | :------------------------------------- | :---------------- | :---------------------------------------------------------------------- |
| `connectable`           | `boolean`                              | `false`           | 开启后在悬停或选中的节点四侧显示连接端口，允许拖拽创建连线              |
| `interaction-mode`      | `'select' \| 'pan' \| 'connect'`       | `'select'`        | 设为 `'connect'` 时，从节点本体任意位置拖拽即可直接拉出连线             |
| `default-edge-type`     | `string`                               | `'physical-link'` | 手动创建连线时使用的默认边模板类型                                      |
| `default-edge-directed` | `boolean`                              | `true`            | 手动创建连线是否默认带目标端箭头                                        |
| `@edge-create`          | `(payload: EdgeCreatePayload) => void` | —                 | 手动连线成功提交后触发，载荷包含 `{ edge, sourceNodeId, targetNodeId }` |
