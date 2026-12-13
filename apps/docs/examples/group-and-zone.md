# 04. 嵌套分组折叠与安全域分区泳道

**适用场景**：数据中心和云安全架构中，既需要按“安全域 / 网段 / 设备类型”一键切换业务分区泳道，又需要允许用户把任意高可用集群编入可折叠的 UI 分组，且支持缩小时自动折叠减噪。

## 核心知识点

- `zoneDimension`：在 `null`（自由视图）、`'securityDomain'`（安全域）、`'subnet'`（IP 网段）、`'deviceType'`（设备类型）之间无缝切换，各自维护独立视图坐标。
- `group.create` / `group.collapse` / `group.expand`：动态建组与原地折叠，折叠后跨组连线自动聚合。
- `auto-group-collapse-on-zoom`：开启按缩放比自动折叠/展开分组。

## 完整代码

```vue
<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { ElementId, TopoEngineInstance } from '@topo/core';
import { TopoView } from '@topo/vue';
import { createItNetDemoDocument, itNetPack } from '@topo/preset-itnet';

const doc = createItNetDemoDocument();
const engineRef = shallowRef<TopoEngineInstance | null>(null);
const selectedIds = shallowRef<readonly ElementId[]>([]);
const zoneDimension = ref<string | null>('securityDomain');
const autoCollapse = ref(true);

const dimensions = [
  { id: null, label: '自由视图' },
  { id: 'securityDomain', label: '按安全域分区' },
  { id: 'subnet', label: '按 IP 网段分区' },
  { id: 'deviceType', label: '按设备类型分区' },
] as const;

// 将当前选中的节点编入一个新分组
function groupSelectedNodes() {
  const engine = engineRef.value;
  if (!engine || selectedIds.value.length === 0) return;
  const nodeIds = selectedIds.value.filter(id => Boolean(engine.state.getNode(id)));
  if (nodeIds.length === 0) return;

  engine.execute('group.create', {
    label: `自定义集群-${Date.now().toString().slice(-3)}`,
    memberIds: nodeIds,
  });
}

// 一键折叠或展开所有分组
function toggleAllGroups(collapse: boolean) {
  const engine = engineRef.value;
  if (!engine) return;
  for (const g of engine.getDocument().groups) {
    engine.execute(collapse ? 'group.collapse' : 'group.expand', { groupId: g.id });
  }
}
</script>

<template>
  <div class="zone-demo">
    <div class="bar">
      <button
        v-for="dim in dimensions"
        :key="String(dim.id)"
        :class="{ active: zoneDimension === dim.id }"
        @click="zoneDimension = dim.id"
      >
        {{ dim.label }}
      </button>

      <label class="toggle">
        <input v-model="autoCollapse" type="checkbox" />
        缩小时自动折叠分组
      </label>

      <button :disabled="selectedIds.length === 0" @click="groupSelectedNodes">
        选中节点建组
      </button>
      <button @click="toggleAllGroups(true)">全部折叠</button>
      <button @click="toggleAllGroups(false)">全部展开</button>
    </div>

    <div class="stage">
      <TopoView
        :document="doc"
        :engine-options="{ domainPacks: [itNetPack] }"
        :zone-dimension="zoneDimension"
        :auto-group-collapse-on-zoom="autoCollapse"
        v-model:selection="selectedIds"
        @ready="e => (engineRef = e)"
      />
    </div>
  </div>
</template>

<style scoped>
.zone-demo { display: flex; flex-direction: column; height: 580px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px; }
.bar button.active { background: #0284c7; color: #fff; border-color: #0284c7; }
.toggle { font-size: 13px; display: inline-flex; align-items: center; gap: 4px; }
.stage { flex: 1; min-height: 0; }
</style>
```

## 交互细节体验

- 在“安全域分区”下拖动节点到另一个分组框内松手，会自动显示 **`+ 释放移入「分组」`** 胶囊；若同一分组横跨多个安全域，自动呈现 `分组名 (1/2)`、`分组名 (2/2)` 跨区片段。
- 双击任意分组标题栏或点击右上角 `[−]` 按钮，即可原地折叠并自动聚合跨组连线。
