import { VIEW_KEY_NONE, type EdgeRecord, type NodeRecord, type TopoDocument } from '@kaiyangjs/core';
import { createItNetDemoDocument } from '@kaiyangjs/preset-itnet';
import {
  createMacroConstellationDemoDocument,
  createMacroConstellationIconDemoDocument,
} from './macro-constellation-scenario';
import { createV3CapabilitiesDemoDocument } from './v3-capabilities-scenario';

export type DemoScenarioId =
  | 'itnet-default'
  | 'v3-capabilities'
  | 'advanced-features'
  | 'macro-constellation'
  | 'macro-constellation-icon';

export interface DemoScenarioMeta {
  id: DemoScenarioId;
  label: string;
  description: string;
}

export const DEMO_SCENARIOS: DemoScenarioMeta[] = [
  {
    id: 'itnet-default',
    label: 'IT 网络拓扑 (默认)',
    description: '标准 IT 网络分层与安全域示例',
  },
  {
    id: 'v3-capabilities',
    label: '高级编辑与动画综合演示',
    description: '端口绑定 · 节点旋转 · 对齐分布 · 竖排四向分组 · 语义状态角标 · 同边双标签 · 多线回流动画',
  },
  {
    id: 'advanced-features',
    label: '高级交互与聚合演示',
    description: '分组下钻 · 18连线高扇出 · 多尺寸与图片角标 · 嵌套拖动 · 聚合数量',
  },
  {
    id: 'macro-constellation',
    label: '宏观星图 (2,000+ 节点)',
    description: '大规模渲染 · L0 星云聚簇气泡 · 跨簇边捆绑 · 视觉逃逸 · L0~L3 平滑 LOD',
  },
  {
    id: 'macro-constellation-icon',
    label: '宏观星图 · 圆形图标 (2,000+)',
    description: '圆形图标+外置底标样式 · 主节点红角标 · L0 星云聚簇 · 大小簇极限对比',
  },
];

// 演示用内联 SVG Data URI 图片角标（离线可用，清晰展示圆形图片裁切渲染）
const BADGE_IMG_SHIELD =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs><rect width="64" height="64" rx="32" fill="url(#g1)"/><path d="M32 13l15 6v12c0 10.2-6.4 18.6-15 21-8.6-2.4-15-10.8-15-21V19l15-6z" fill="#ffffff" fill-opacity="0.92"/><path d="M26 32l4.5 4.5L39 27" fill="none" stroke="#0284c7" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  );

const BADGE_IMG_CLOUD =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#10b981"/><stop offset="100%" stop-color="#0d9488"/></linearGradient></defs><rect width="64" height="64" rx="32" fill="url(#g2)"/><path d="M22 42h21a9 9 0 0 0 1.4-17.9A12 12 0 0 0 21.5 22a8.5 8.5 0 0 0 .5 20z" fill="#ffffff"/></svg>'
  );

const BADGE_IMG_WARN =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="#f59e0b"/><path d="M32 14L50 46H14L32 14z" fill="#ffffff"/><rect x="30" y="25" width="4" height="11" rx="2" fill="#d97706"/><circle cx="32" cy="41" r="2.4" fill="#d97706"/></svg>'
  );

/**
 * 构建用于演示 6 项新特性的综合拓扑场景：
 * 1. 分组下钻（保留外部连线）+ 右上角图标展开/收起
 * 2. 高扇出核心交换机（单节点连接 18 条连线，四边自动均匀扇出 + 高密度渐进降噪 + 悬停/选中聚焦高亮）
 * 3. 图层层级（置顶/置底/上一级/下一级）
 * 4. 嵌套分组（父分组内拖动子分组，支持拖出/拖入）
 * 5. 节点/分组拖入目标分组强视觉反馈（游离节点可直接拖入测试）
 * 6. 聚合节点（叠层底卡 + ×N 聚合数量徽章）与折叠分组聚合卡片
 */
export function createAdvancedFeaturesDemoDocument(): TopoDocument {
  const base = createItNetDemoDocument();
  const baseView = base.views[VIEW_KEY_NONE]!;

  // 构造高扇出核心交换机（18 条连线）及其四周 16 个外围终端节点
  const fanoutNodes: NodeRecord[] = [
    {
      id: 'hub-fanout-core',
      type: 'device-card',
      label: '高扇出核心交换机 (18连线)',
      groupId: null,
      zIndex: 40,
      attrs: { deviceType: 'switch', mgmtIp: '10.88.0.1', secZone: 'core', status: 'up', metrics: { cpu: 76 } },
    },
  ];
  const fanoutEdges: EdgeRecord[] = [
    {
      id: 'e-fanout-up-gw',
      type: 'physical-link',
      source: 'hub-fanout-core',
      target: 'hub-core-gw',
      label: '上联主干 100G',
      directed: true,
      zIndex: 30,
      attrs: {},
    },
    {
      id: 'e-fanout-up-cloud',
      type: 'logical-link',
      source: 'hub-fanout-core',
      target: 'ext-cloud',
      label: 'AWS Direct Connect 备份',
      directed: true,
      zIndex: 31,
      attrs: {},
    },
  ];
  const fanoutPositions: Record<string, [number, number]> = {
    'hub-fanout-core': [680, 930],
  };

  const fanoutSpecs: Array<{
    id: string;
    label: string;
    deviceType: string;
    ip: string;
    pos: [number, number];
    edgeLabel: string;
    reverse?: boolean;
  }> = [
    // 左侧 4 个节点（全部连向 hub-fanout-core 左侧边，触发左侧自动扇出）
    { id: 'fan-l1', label: '接入区-L1', deviceType: 'switch', ip: '10.88.1.1', pos: [200, 770], edgeLabel: 'GE0/1' },
    { id: 'fan-l2', label: '接入区-L2', deviceType: 'switch', ip: '10.88.1.2', pos: [200, 875], edgeLabel: 'GE0/2' },
    {
      id: 'fan-l3',
      label: '接入区-L3',
      deviceType: 'server',
      ip: '10.88.1.3',
      pos: [200, 980],
      edgeLabel: 'GE0/3',
      reverse: true,
    },
    {
      id: 'fan-l4',
      label: '接入区-L4',
      deviceType: 'server',
      ip: '10.88.1.4',
      pos: [200, 1085],
      edgeLabel: 'GE0/4',
      reverse: true,
    },
    // 右侧 4 个节点（触发右侧自动扇出）
    { id: 'fan-r1', label: '业务节点-R1', deviceType: 'server', ip: '10.88.2.1', pos: [1160, 770], edgeLabel: '10G-1' },
    { id: 'fan-r2', label: '业务节点-R2', deviceType: 'server', ip: '10.88.2.2', pos: [1160, 875], edgeLabel: '10G-2' },
    {
      id: 'fan-r3',
      label: '业务节点-R3',
      deviceType: 'server',
      ip: '10.88.2.3',
      pos: [1160, 980],
      edgeLabel: '10G-3',
      reverse: true,
    },
    {
      id: 'fan-r4',
      label: '业务节点-R4',
      deviceType: 'server',
      ip: '10.88.2.4',
      pos: [1160, 1085],
      edgeLabel: '10G-4',
      reverse: true,
    },
    // 上侧 4 个节点（触发顶边自动扇出）
    {
      id: 'fan-t1',
      label: '安全探针-T1',
      deviceType: 'firewall',
      ip: '10.88.3.1',
      pos: [410, 720],
      edgeLabel: 'Mirror-1',
    },
    {
      id: 'fan-t2',
      label: '流控网关-T2',
      deviceType: 'router',
      ip: '10.88.3.2',
      pos: [590, 720],
      edgeLabel: 'Mirror-2',
    },
    { id: 'fan-t3', label: '日志审计-T3', deviceType: 'server', ip: '10.88.3.3', pos: [770, 720], edgeLabel: 'Syslog' },
    { id: 'fan-t4', label: '告警中心-T4', deviceType: 'server', ip: '10.88.3.4', pos: [950, 720], edgeLabel: 'SNMP' },
    // 下侧 4 个节点（触发底边自动扇出）
    {
      id: 'fan-b1',
      label: '边缘终端-B1',
      deviceType: 'server',
      ip: '10.88.4.1',
      pos: [410, 1140],
      edgeLabel: 'Eth1/1',
    },
    {
      id: 'fan-b2',
      label: '边缘终端-B2',
      deviceType: 'server',
      ip: '10.88.4.2',
      pos: [590, 1140],
      edgeLabel: 'Eth1/2',
    },
    {
      id: 'fan-b3',
      label: '边缘终端-B3',
      deviceType: 'switch',
      ip: '10.88.4.3',
      pos: [770, 1140],
      edgeLabel: 'Eth1/3',
    },
    {
      id: 'fan-b4',
      label: '边缘终端-B4',
      deviceType: 'switch',
      ip: '10.88.4.4',
      pos: [950, 1140],
      edgeLabel: 'Eth1/4',
    },
  ];

  fanoutSpecs.forEach((spec, idx) => {
    fanoutNodes.push({
      id: spec.id,
      type: 'device-card',
      label: spec.label,
      groupId: null,
      zIndex: 41 + idx,
      attrs: {
        deviceType: spec.deviceType,
        mgmtIp: spec.ip,
        secZone: 'app',
        status: idx % 5 === 0 ? 'degraded' : 'up',
        metrics: { cpu: 25 + ((idx * 11) % 55) },
      },
    });
    fanoutEdges.push({
      id: `e-fanout-${spec.id}`,
      type: 'physical-link',
      source: spec.reverse ? spec.id : 'hub-fanout-core',
      target: spec.reverse ? 'hub-fanout-core' : spec.id,
      label: spec.edgeLabel,
      directed: true,
      zIndex: 32 + idx,
      attrs: {},
    });
    fanoutPositions[spec.id] = spec.pos;
  });

  return {
    ...base,
    id: 'demo-advanced-features',
    meta: {
      ...base.meta,
      title: '高级交互与聚合演示',
    },
    activeView: VIEW_KEY_NONE,
    groups: [
      {
        id: 'grp-dc',
        parentId: null,
        label: 'AWS us-east-1 VPC 核心区（双击下钻）',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
        zIndex: 1,
      },
      {
        id: 'grp-compute',
        parentId: 'grp-dc',
        label: 'AWS EKS 计算子网（可拖动子分组）',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
        zIndex: 2,
      },
      {
        id: 'grp-storage',
        parentId: 'grp-dc',
        label: 'AWS Aurora / EBS 存储子网（可拖动子分组）',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
        zIndex: 3,
      },
      {
        id: 'grp-dr',
        parentId: null,
        label: 'AWS us-west-2 灾备区',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
        zIndex: 4,
      },
    ],
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        // 外部核心节点（下钻到 grp-dc 时会变为外围虚线“外部连接”代理节点）
        {
          id: 'ext-wan',
          type: 'device-card',
          label: 'AWS Internet Gateway',
          groupId: null,
          zIndex: 10,
          attrs: {
            deviceType: 'firewall',
            mgmtIp: '203.0.113.1',
            secZone: 'border',
            status: 'up',
            badgeImage: BADGE_IMG_SHIELD,
            badgeSize: 'lg',
            alarmCount: 3,
            alarmBadgeSize: 'sm',
            metrics: { cpu: 42 },
          },
        },
        {
          id: 'ext-cloud',
          type: 'device-card',
          label: 'AWS eu-central-1 容灾中心',
          groupId: null,
          zIndex: 11,
          attrs: {
            deviceType: 'router',
            mgmtIp: '198.51.100.8',
            secZone: 'border',
            status: 'up',
            badgeImage: BADGE_IMG_CLOUD,
            badgeSize: 'xl',
            metrics: { cpu: 28 },
          },
        },
        // 核心区网关
        {
          id: 'hub-core-gw',
          type: 'device-card',
          label: 'AWS Transit Gateway',
          groupId: 'grp-dc',
          zIndex: 20,
          attrs: {
            deviceType: 'router',
            mgmtIp: '10.0.0.1',
            secZone: 'core',
            status: 'up',
            alarmCount: 9,
            alarmBadgeSize: 'lg',
            badgeImage: BADGE_IMG_SHIELD,
            badgeSize: 'md',
            metrics: { cpu: 68 },
          },
        },
        // 计算子集群内部节点
        {
          id: 'cmp-app-1',
          type: 'device-card',
          label: '交易引擎-01',
          groupId: 'grp-compute',
          zIndex: 21,
          attrs: {
            deviceType: 'server',
            mgmtIp: '10.10.1.11',
            secZone: 'app',
            status: 'up',
            alarmCount: 1,
            alarmBadgeSize: 'xs',
            metrics: { cpu: 55 },
          },
        },
        {
          id: 'cmp-app-2',
          type: 'device-card',
          label: '风控计算-02',
          groupId: 'grp-compute',
          zIndex: 22,
          attrs: {
            deviceType: 'server',
            mgmtIp: '10.10.1.12',
            secZone: 'app',
            status: 'up',
            alarmBadgeImage: BADGE_IMG_WARN,
            alarmBadgeSize: 'lg',
            metrics: { cpu: 47 },
          },
        },
        // 聚合节点（显示叠层底卡与 ×N 数量徽章）
        {
          id: 'agg-access-pool',
          type: 'device-card',
          label: '接入交换机集群',
          groupId: 'grp-compute',
          zIndex: 23,
          attrs: {
            deviceType: 'switch',
            mgmtIp: '10.10.2.0/24',
            secZone: 'core',
            status: 'up',
            aggregatedCount: 12,
            metrics: { cpu: 36 },
          },
        },
        // 存储子集群内部节点
        {
          id: 'sto-db-1',
          type: 'device-card',
          label: 'AWS Aurora 主库',
          groupId: 'grp-storage',
          zIndex: 24,
          attrs: { deviceType: 'server', mgmtIp: '10.20.1.10', secZone: 'app', status: 'up', metrics: { cpu: 61 } },
        },
        {
          id: 'agg-storage-pool',
          type: 'device-card',
          label: 'AWS EBS NVMe 存储池',
          groupId: 'grp-storage',
          zIndex: 25,
          attrs: {
            deviceType: 'server',
            mgmtIp: '10.20.2.0/24',
            secZone: 'app',
            status: 'up',
            aggregatedCount: 24,
            metrics: { cpu: 44 },
          },
        },
        // 游离待拖入节点（用于测试拖入分组的发光高亮反馈）
        {
          id: 'free-candidate',
          type: 'device-card',
          label: '待纳管 EC2 实例 (拖我入组)',
          groupId: null,
          zIndex: 30,
          attrs: {
            deviceType: 'server',
            mgmtIp: '10.99.0.88',
            secZone: 'dmz',
            status: 'degraded',
            metrics: { cpu: 79 },
          },
        },
        // AWS us-west-2 灾备区（初始折叠，展示折叠聚合卡片与 ×3 徽章）
        {
          id: 'dr-gw',
          type: 'device-card',
          label: 'AWS us-west-2 TGW',
          groupId: 'grp-dr',
          zIndex: 12,
          attrs: { deviceType: 'router', mgmtIp: '10.30.0.1', secZone: 'dmz', status: 'up', metrics: { cpu: 22 } },
        },
        {
          id: 'dr-node-1',
          type: 'device-card',
          label: 'AWS Aurora 只读副本-A',
          groupId: 'grp-dr',
          zIndex: 13,
          attrs: { deviceType: 'server', mgmtIp: '10.30.0.11', secZone: 'dmz', status: 'up', metrics: { cpu: 19 } },
        },
        {
          id: 'dr-node-2',
          type: 'device-card',
          label: 'AWS Aurora 只读副本-B',
          groupId: 'grp-dr',
          zIndex: 14,
          attrs: { deviceType: 'server', mgmtIp: '10.30.0.12', secZone: 'dmz', status: 'up', metrics: { cpu: 21 } },
        },
        ...fanoutNodes,
      ],
      edges: [
        // 外部跨边界连线（下钻 grp-dc 后仍保留）
        {
          id: 'e-wan-gw',
          type: 'physical-link',
          source: 'ext-wan',
          target: 'hub-core-gw',
          label: 'BGP 100G',
          directed: true,
          zIndex: 1,
          attrs: {},
        },
        {
          id: 'e-cloud-gw',
          type: 'logical-link',
          source: 'ext-cloud',
          target: 'hub-core-gw',
          label: '专线隧道',
          directed: true,
          zIndex: 2,
          attrs: {},
        },
        {
          id: 'e-gw-dr',
          type: 'logical-link',
          source: 'hub-core-gw',
          target: 'dr-gw',
          label: '跨区域复制',
          directed: true,
          zIndex: 3,
          attrs: {},
        },
        {
          id: 'e-cloud-dr',
          type: 'logical-link',
          source: 'ext-cloud',
          target: 'dr-gw',
          label: 'AWS 跨区专线',
          directed: true,
          zIndex: 4,
          attrs: {},
        },
        // 数据中心内部连线
        {
          id: 'e-gw-cmp1',
          type: 'physical-link',
          source: 'hub-core-gw',
          target: 'cmp-app-1',
          label: '40G-1',
          directed: true,
          zIndex: 5,
          attrs: {},
        },
        {
          id: 'e-gw-cmp2',
          type: 'physical-link',
          source: 'hub-core-gw',
          target: 'cmp-app-2',
          label: '40G-2',
          directed: true,
          zIndex: 6,
          attrs: {},
        },
        {
          id: 'e-gw-agg-acc',
          type: 'physical-link',
          source: 'hub-core-gw',
          target: 'agg-access-pool',
          label: 'Trunk×12',
          directed: true,
          zIndex: 7,
          attrs: {},
        },
        {
          id: 'e-gw-sto1',
          type: 'physical-link',
          source: 'hub-core-gw',
          target: 'sto-db-1',
          label: 'RDMA-1',
          directed: true,
          zIndex: 8,
          attrs: {},
        },
        {
          id: 'e-gw-agg-sto',
          type: 'physical-link',
          source: 'hub-core-gw',
          target: 'agg-storage-pool',
          label: 'NVMe-oF',
          directed: true,
          zIndex: 9,
          attrs: {},
        },
        {
          id: 'e-cmp1-gw',
          type: 'logical-link',
          source: 'cmp-app-1',
          target: 'hub-core-gw',
          label: '回程监控',
          directed: true,
          zIndex: 10,
          attrs: {},
        },
        {
          id: 'e-sto1-gw',
          type: 'logical-link',
          source: 'sto-db-1',
          target: 'hub-core-gw',
          label: '心跳检测',
          directed: true,
          zIndex: 11,
          attrs: {},
        },
        // 子集群内部互联
        {
          id: 'e-cmp1-sto1',
          type: 'logical-link',
          source: 'cmp-app-1',
          target: 'sto-db-1',
          label: '读写主库',
          directed: true,
          zIndex: 12,
          attrs: {},
        },
        {
          id: 'e-cmp2-agg',
          type: 'logical-link',
          source: 'cmp-app-2',
          target: 'agg-storage-pool',
          label: '对象读写',
          directed: true,
          zIndex: 13,
          attrs: {},
        },
        {
          id: 'e-free-gw',
          type: 'logical-link',
          source: 'free-candidate',
          target: 'hub-core-gw',
          label: '待接入',
          directed: true,
          zIndex: 14,
          attrs: {},
        },
        ...fanoutEdges,
      ],
    },
    styles: {
      ...base.styles,
      overrides: {
        'grp-dc': { fill: { literal: 'rgba(56, 189, 248, 0.08)' }, stroke: { literal: '#38bdf8' } },
        'grp-compute': { fill: { literal: 'rgba(52, 211, 153, 0.10)' }, stroke: { literal: '#34d399' } },
        'grp-storage': { fill: { literal: 'rgba(167, 139, 250, 0.10)' }, stroke: { literal: '#a78bfa' } },
        'hub-fanout-core': { stroke: { literal: '#f59e0b' }, strokeWidth: { literal: 2.4 } },
      },
    },
    views: {
      [VIEW_KEY_NONE]: {
        ...baseView,
        positions: {
          'ext-wan': [140, 180],
          'ext-cloud': [140, 380],
          'hub-core-gw': [430, 280],
          'cmp-app-1': [740, 140],
          'cmp-app-2': [740, 240],
          'agg-access-pool': [980, 190],
          'sto-db-1': [740, 400],
          'agg-storage-pool': [980, 400],
          'free-candidate': [140, 560],
          'dr-gw': [1240, 260],
          'dr-node-1': [1240, 340],
          'dr-node-2': [1240, 420],
          ...fanoutPositions,
        },
        pinned: {},
        edgeRoutes: {},
        groupFrames: {},
        groupUi: {
          'grp-dr': { state: 'collapsed' },
        },
      },
    },
  };
}

export function createDemoDocumentById(id: DemoScenarioId): TopoDocument {
  if (id === 'v3-capabilities') return createV3CapabilitiesDemoDocument();
  if (id === 'macro-constellation') return createMacroConstellationDemoDocument();
  if (id === 'macro-constellation-icon') return createMacroConstellationIconDemoDocument();
  return id === 'advanced-features' ? createAdvancedFeaturesDemoDocument() : createItNetDemoDocument();
}
