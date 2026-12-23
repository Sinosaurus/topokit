import { TOPO_PROTOCOL_VERSION } from '@nova-cbb/topo-core';
import type {
  DomainPackDefinition,
  PluginIconDefinition,
  TopoDocument,
  TopoPluginDefinition,
} from '@nova-cbb/topo-core';

/** IT 基础设施领域标准 24×24 矢量图标集（通过 PluginHost 图标注册表动态注入渲染层） */
export const ITNET_ICONS: readonly PluginIconDefinition[] = [
  {
    name: 'router',
    viewBox: 24,
    svgPath: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20ZM6.5 12h11M12 6.5v11',
  },
  {
    name: 'firewall',
    viewBox: 24,
    svgPath: 'M12 2.5L20 7.2L18.8 16.5L12 21.5L5.2 16.5L4 7.2Z',
  },
  {
    name: 'switch',
    viewBox: 24,
    svgPath: 'M3 6.5h18v11H3ZM6.5 10h11M6.5 14h11',
  },
  {
    name: 'server',
    viewBox: 24,
    svgPath: 'M4 3.5h16v7.2H4ZM4 13.3h16v7.2H4Z',
  },
];

export function createItNetPlugin(): TopoPluginDefinition<void, { icons: readonly PluginIconDefinition[] }> {
  return {
    name: '@nova-cbb/topo-preset-itnet:icons',
    version: '1.0.0',
    enforce: 'pre',
    setup(ctx) {
      for (const icon of ITNET_ICONS) ctx.icons.register(icon);
      return { icons: ITNET_ICONS };
    },
  };
}

/**
 * 阶段 1 §6.7 官方 IT 基础设施 / 网络运维 / 安全拓扑 Domain Pack
 * 所有业务语义字段（deviceType / mgmtIp / subnet / secZone / alarmCount）仅存在于本包中，Core 保持 100% 业务无关。
 */
export const itNetPack: DomainPackDefinition = {
  name: '@nova-cbb/topo-preset-itnet',
  version: '1.0.0',
  icons: ITNET_ICONS,
  plugins: [createItNetPlugin()],
  nodeTemplates: [
    {
      type: 'device-card',
      size: { width: { metric: 'node.card.width' }, height: { metric: 'node.card.height' } },
      shape: 'round-rect',
      primitives: [
        {
          kind: 'rect',
          id: 'bg',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: 8,
          fill: { token: 'color.node.surface' },
          stroke: { token: 'color.node.border' },
          strokeWidth: 1.5,
        },
        {
          kind: 'icon',
          id: 'icon',
          box: { x: 10, y: 12, w: 24, h: 24 },
          icon: { bind: 'attrs.deviceType', fallback: 'generic-box' },
          tint: { token: 'color.node.icon' },
          lod: { minScreenPx: 10 },
        },
        {
          kind: 'text',
          id: 'title',
          box: { x: 42, y: 8, w: -10, h: 16 },
          text: { bind: 'label', fallback: 'Unnamed' },
          font: { token: 'font.node.title' },
          color: { token: 'color.text.primary' },
          maxLines: 1,
          overflow: 'ellipsis',
          lod: { minScreenPx: 9 },
        },
        {
          kind: 'text',
          id: 'ip',
          box: { x: 42, y: 26, w: -10, h: 14 },
          text: { bind: 'attrs.mgmtIp', fallback: '' },
          font: { token: 'font.node.caption' },
          color: { token: 'color.text.secondary' },
          maxLines: 1,
          overflow: 'ellipsis',
          lod: { minScreenPx: 8 },
        },
        {
          kind: 'bar',
          id: 'cpu',
          box: { x: 10, y: 50, w: -10, h: 5 },
          value: { bind: 'attrs.metrics.cpu', fallback: 0 },
          max: 100,
          fill: { token: 'color.level.normal' },
          track: { token: 'color.node.track' },
          lod: { minScreenPx: 4 },
        },
        {
          kind: 'badge',
          id: 'alarm',
          anchor: 'top-right',
          text: { bind: 'attrs.alarmCount', fallback: '' },
          image: { bind: 'attrs.alarmBadgeImage', fallback: '' },
          size: { bind: 'attrs.alarmBadgeSize', fallback: 'md' },
          fill: { token: 'color.level.critical' },
          lod: { minScreenPx: 6, essential: true },
        },
        {
          kind: 'badge',
          id: 'tag',
          anchor: 'top-left',
          text: { bind: 'attrs.badgeText', fallback: '' },
          image: { bind: 'attrs.badgeImage', fallback: '' },
          size: { bind: 'attrs.badgeSize', fallback: 'md' },
          fill: { bind: 'attrs.badgeFill', fallback: { token: 'color.accent' } },
          lod: { minScreenPx: 6 },
        },
      ],
      lodFallback: [
        { maxScreenSize: 8, render: 'dot' },
        { maxScreenSize: 28, render: 'shape+icon' },
      ],
    },
  ],
  edgeTemplates: [
    {
      type: 'physical-link',
      line: { width: 1.25, color: { token: 'color.edge.default' } },
      arrow: { target: 'triangle', size: 6 },
    },
    {
      type: 'logical-link',
      line: { width: 1, color: { token: 'color.edge.default' }, dash: '6,4' },
      arrow: { target: 'vee', size: 5.5 },
    },
  ],
  encodings: [
    {
      id: 'itnet-status-stroke',
      appliesTo: 'node',
      priority: 10,
      channels: {
        stroke: {
          kind: 'categorical',
          path: 'attrs.status',
          mapping: {
            up: { token: 'color.level.normal' },
            degraded: { token: 'color.level.warning' },
            down: { token: 'color.level.critical' },
          },
          fallback: { token: 'color.level.unknown' },
        },
      },
    },
  ],
  zoneDimensions: [
    {
      id: 'subnet',
      label: 'IP 网段分区',
      resolver: { resolver: 'attr-value', params: { path: 'attrs.subnet', maxZones: 64 } },
      unmatched: 'outside',
      otherZoneLabel: '未分配网段',
      multiValue: 'first',
      arrangement: { kind: 'grid', columns: 'auto' },
      innerLayout: { algorithm: 'grid' },
      padding: 32,
      gap: 48,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    },
    {
      id: 'deviceType',
      label: '设备类型分区',
      resolver: {
        resolver: 'attr-value',
        params: {
          path: 'attrs.deviceType',
          labels: { switch: '交换机区', router: '路由器区', firewall: '防火墙区', server: '计算节点区' },
        },
      },
      unmatched: 'outside',
      multiValue: 'first',
      zoneOrder: ['router', 'firewall', 'switch', 'server'],
      arrangement: { kind: 'row' },
      innerLayout: { algorithm: 'grid' },
      padding: 32,
      gap: 48,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    },
    {
      id: 'securityDomain',
      label: '安全域分区',
      resolver: {
        resolver: 'attr-value',
        params: {
          path: 'attrs.secZone',
          labels: { border: '互联网边界域', dmz: 'DMZ 隔离域', core: '核心交换域', app: '生产业务域' },
        },
      },
      unmatched: 'outside',
      multiValue: 'first',
      zoneOrder: ['border', 'dmz', 'core', 'app'],
      arrangement: { kind: 'grid', columns: 2 },
      innerLayout: { algorithm: 'dagre' },
      padding: 32,
      gap: 48,
      growAnchor: 'top-left',
      emptyPolicy: 'remove',
      compactOnShrink: false,
    },
  ],
};

/** 生成开箱即用的交互演示 IT 网络拓扑文档（含跨分区嵌套分组、双链路平行边与手工拐点） */
export function createItNetDemoDocument(): TopoDocument {
  return {
    protocolVersion: TOPO_PROTOCOL_VERSION,
    id: 'doc-itnet-demo',
    meta: {
      title: '数据中心核心网与安全边界拓扑',
      createdAt: '2026-12-08T08:00:00Z',
      updatedAt: '2026-12-08T08:00:00Z',
      domainPacks: [{ name: itNetPack.name, version: itNetPack.version }],
      revision: 1,
    },
    graph: {
      attrsPolicy: 'collab',
      nodes: [
        {
          id: 'rt-wan-01',
          type: 'device-card',
          label: '核心出口路由-01',
          groupId: null,
          attrs: {
            deviceType: 'router',
            mgmtIp: '10.0.0.1',
            subnet: '10.0.0.0/24',
            secZone: 'border',
            status: 'up',
            alarmCount: 0,
            metrics: { cpu: 34 },
          },
        },
        {
          id: 'fw-dmz-01',
          type: 'device-card',
          label: '边界防火墙-主',
          groupId: 'grp-ha-fw',
          attrs: {
            deviceType: 'firewall',
            mgmtIp: '10.0.1.1',
            subnet: '10.0.1.0/24',
            secZone: 'dmz',
            status: 'up',
            alarmCount: 0,
            metrics: { cpu: 48 },
          },
        },
        {
          id: 'fw-dmz-02',
          type: 'device-card',
          label: '边界防火墙-备',
          groupId: 'grp-ha-fw',
          attrs: {
            deviceType: 'firewall',
            mgmtIp: '10.0.1.2',
            subnet: '10.0.1.0/24',
            secZone: 'dmz',
            status: 'degraded',
            alarmCount: 2,
            metrics: { cpu: 79 },
          },
        },
        {
          id: 'sw-core-01',
          type: 'device-card',
          label: '核心交换机-A',
          groupId: 'grp-core-fabric',
          attrs: {
            deviceType: 'switch',
            mgmtIp: '10.10.1.1',
            subnet: '10.10.1.0/24',
            secZone: 'core',
            status: 'up',
            alarmCount: 0,
            metrics: { cpu: 29 },
          },
        },
        {
          id: 'sw-core-02',
          type: 'device-card',
          label: '核心交换机-B',
          groupId: 'grp-core-fabric',
          attrs: {
            deviceType: 'switch',
            mgmtIp: '10.10.1.2',
            subnet: '10.10.1.0/24',
            secZone: 'core',
            status: 'up',
            alarmCount: 0,
            metrics: { cpu: 31 },
          },
        },
        {
          id: 'srv-k8s-01',
          type: 'device-card',
          label: 'K8s 计算节点-01',
          groupId: 'grp-app-pool',
          attrs: {
            deviceType: 'server',
            mgmtIp: '10.20.1.11',
            subnet: '10.20.1.0/24',
            secZone: 'app',
            status: 'up',
            alarmCount: 0,
            metrics: { cpu: 62 },
          },
        },
        {
          id: 'srv-k8s-02',
          type: 'device-card',
          label: 'K8s 计算节点-02',
          groupId: 'grp-app-pool',
          attrs: {
            deviceType: 'server',
            mgmtIp: '10.20.1.12',
            subnet: '10.20.1.0/24',
            secZone: 'app',
            status: 'down',
            alarmCount: 4,
            metrics: { cpu: 96 },
          },
        },
        {
          id: 'srv-db-01',
          type: 'device-card',
          label: '主数据库集群-01',
          groupId: null,
          attrs: {
            deviceType: 'server',
            mgmtIp: '10.20.2.10',
            subnet: '10.20.2.0/24',
            secZone: 'app',
            status: 'up',
            alarmCount: 0,
            metrics: { cpu: 55 },
          },
        },
      ],
      edges: [
        {
          id: 'e-wan-fw1',
          type: 'physical-link',
          source: 'rt-wan-01',
          target: 'fw-dmz-01',
          directed: true,
          label: '40G-POS-1',
          attrs: {},
        },
        {
          id: 'e-wan-fw2',
          type: 'physical-link',
          source: 'rt-wan-01',
          target: 'fw-dmz-02',
          directed: true,
          label: '40G-POS-2',
          attrs: {},
        },
        {
          id: 'e-fw-ha-1',
          type: 'logical-link',
          source: 'fw-dmz-01',
          target: 'fw-dmz-02',
          directed: false,
          label: 'HRP心跳主',
          attrs: {},
        },
        {
          id: 'e-fw-ha-2',
          type: 'logical-link',
          source: 'fw-dmz-02',
          target: 'fw-dmz-01',
          directed: false,
          label: 'HRP心跳备',
          attrs: {},
        },
        {
          id: 'e-fw1-sw1',
          type: 'physical-link',
          source: 'fw-dmz-01',
          target: 'sw-core-01',
          directed: true,
          label: '100G-Uplink',
          attrs: {},
        },
        {
          id: 'e-fw2-sw2',
          type: 'physical-link',
          source: 'fw-dmz-02',
          target: 'sw-core-02',
          directed: true,
          label: '100G-Uplink',
          attrs: {},
        },
        {
          id: 'e-sw-peer1',
          type: 'physical-link',
          source: 'sw-core-01',
          target: 'sw-core-02',
          directed: false,
          label: 'M-LAG-Peer-A',
          attrs: {},
        },
        {
          id: 'e-sw-peer2',
          type: 'physical-link',
          source: 'sw-core-01',
          target: 'sw-core-02',
          directed: false,
          label: 'M-LAG-Peer-B',
          attrs: {},
        },
        {
          id: 'e-sw1-srv1',
          type: 'physical-link',
          source: 'sw-core-01',
          target: 'srv-k8s-01',
          directed: true,
          label: '25G-ToR',
          attrs: {},
        },
        {
          id: 'e-sw2-srv2',
          type: 'physical-link',
          source: 'sw-core-02',
          target: 'srv-k8s-02',
          directed: true,
          label: '25G-ToR',
          attrs: {},
        },
        {
          id: 'e-srv1-db',
          type: 'logical-link',
          source: 'srv-k8s-01',
          target: 'srv-db-01',
          directed: true,
          label: 'JDBC-3306',
          attrs: {},
        },
      ],
    },
    zoneDimensions: itNetPack.zoneDimensions ? [...itNetPack.zoneDimensions] : [],
    activeView: '__none__',
    groups: [
      {
        id: 'grp-ha-fw',
        parentId: null,
        label: '双机热备防火墙组',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'auto', expandPx: 420, collapsePx: 240, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
      {
        id: 'grp-core-fabric',
        parentId: null,
        label: '核心 M-LAG 交换矩阵',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'auto', expandPx: 420, collapsePx: 240, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
      {
        id: 'grp-app-pool',
        parentId: null,
        label: '容器计算资源池',
        type: 'default-group',
        attrs: {},
        expandPolicy: { mode: 'auto', expandPx: 420, collapsePx: 240, manualStickiness: 'ancestor-collapse' },
        aggregateEdges: 'merge-by-type',
        emptyPolicy: 'keep',
      },
    ],
    views: {
      __none__: {
        viewKey: '__none__',
        positions: {
          'rt-wan-01': [220, 140],
          'fw-dmz-01': [560, 110],
          'fw-dmz-02': [560, 230],
          'sw-core-01': [220, 410],
          'sw-core-02': [220, 530],
          'srv-k8s-01': [580, 390],
          'srv-k8s-02': [580, 500],
          'srv-db-01': [830, 445],
        },
        pinned: {},
        edgeRoutes: {
          'e-srv1-db': {
            mode: 'manual-bends',
            bends: [{ t: 0.5, n: -36, smooth: true }],
          },
        },
        layoutSpec: {
          root: { algorithm: 'grid' },
          incremental: {
            neighborhoodHops: 1,
            maxDisplacement: 120,
            stability: 0.85,
            fullRelayoutRatio: 0.3,
            compactOnRemove: false,
          },
        },
        layoutSeed: 42,
        settings: {
          crossZoneGroup: 'fragment',
          zoneDropPolicy: 'clamp',
          autoPinOnDrag: true,
          snapToGrid: true,
          gridSize: 10,
          maxParallelEdges: 8,
        },
      },
    },
    styles: {
      classes: [],
      encodings: itNetPack.encodings ? [...itNetPack.encodings] : [],
      classAssignments: {},
      overrides: {},
    },
    theme: {
      themeId: 'dark',
      densityId: 'comfortable',
      overridePolicy: 'auto-contrast',
    },
  };
}

/**
 * IT 网络运维领域包双语词典（图例、设备类型、状态、链路类型、分区维度）
 */
export const ITNET_I18N_MESSAGES: Readonly<Record<'zh-CN' | 'en-US', Readonly<Record<string, string>>>> = {
  'zh-CN': {
    'node:attrs.status:up': '正常 (在线)',
    'node:attrs.status:degraded': '降级 (告警)',
    'node:attrs.status:down': '故障 (离线)',
    'node:attrs.status:unknown': '未知状态',
    'edge:type:physical-link': '物理链路',
    'edge:type:logical-link': '逻辑链路',
    'status.up': '正常',
    'status.degraded': '降级',
    'status.down': '故障',
    'status.unknown': '未知',
    'edgeType.physical-link': '物理链路',
    'edgeType.logical-link': '逻辑链路',
    'deviceType.router': '路由器',
    'deviceType.firewall': '防火墙',
    'deviceType.switch': '交换机',
    'deviceType.server': '服务器',
    'deviceType.generic-box': '通用设备',
  },
  'en-US': {
    'node:attrs.status:up': 'Up (Healthy)',
    'node:attrs.status:degraded': 'Degraded',
    'node:attrs.status:down': 'Down (Offline)',
    'node:attrs.status:unknown': 'Unknown',
    'edge:type:physical-link': 'Physical Link',
    'edge:type:logical-link': 'Logical Link',
    'status.up': 'Up',
    'status.degraded': 'Degraded',
    'status.down': 'Down',
    'status.unknown': 'Unknown',
    'edgeType.physical-link': 'Physical Link',
    'edgeType.logical-link': 'Logical Link',
    'deviceType.router': 'Router',
    'deviceType.firewall': 'Firewall',
    'deviceType.switch': 'Switch',
    'deviceType.server': 'Server',
    'deviceType.generic-box': 'Generic Device',
  },
};

function normalizeItNetLocale(locale: string): 'zh-CN' | 'en-US' {
  return locale.toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN';
}

export function getItNetLegendLabels(locale: string = 'zh-CN'): Readonly<Record<string, string>> {
  return ITNET_I18N_MESSAGES[normalizeItNetLocale(locale)];
}

export function getItNetStatusLabel(status: string, locale: string = 'zh-CN'): string {
  const dict = ITNET_I18N_MESSAGES[normalizeItNetLocale(locale)];
  return dict[`status.${status}`] ?? status;
}

export function getItNetEdgeTypeLabel(edgeType: string, locale: string = 'zh-CN'): string {
  const dict = ITNET_I18N_MESSAGES[normalizeItNetLocale(locale)];
  return dict[`edgeType.${edgeType}`] ?? edgeType;
}

export function getItNetDeviceTypeLabel(deviceType: string, locale: string = 'zh-CN'): string {
  const dict = ITNET_I18N_MESSAGES[normalizeItNetLocale(locale)];
  return dict[`deviceType.${deviceType}`] ?? deviceType;
}
