# 05. 实时告警遥测、链路流转与 Diff 对比

**适用场景**：运维大屏需要以 2Hz 频率实时刷新设备 CPU / 告警状态而不污染撤销栈；同时支持播放请求/攻击链路的逐跳流转动画，以及对比“发布前基线 vs 当前拓扑”的结构差异并高亮变更节点。

## 在线交互演示

<demo vue="MonitoringFlowDemo.vue" title="2Hz 实时遥测、链路流转动画与 Diff 基线对比" description="点击“启动 2Hz 实时遥测”观察 CPU 进度条与告警边框高频跳动；点击“播放链路流转”体验分阶段光点动画与步骤序号徽章。" />

## 核心知识点

- `engine.liveMetrics.batchUpdate(...)`：零历史旁路遥测通道，完全绕过事务栈与撤销栈。
- `flowAnimation` Prop：驱动多阶段流转动画，自动标注进行中、已完成与待执行步骤徽章。
- `diffDocuments(baseline, current)`：结构化拓扑 Diff，直接生成 `highlightedIds` 高亮集合。
