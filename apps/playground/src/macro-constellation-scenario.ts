import {
  VIEW_KEY_NONE,
  type DomainPackDefinition,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type TopoDocument,
} from '@kaiyangjs/core';
import { computeBalancedGridColumns } from '@kaiyangjs/layout';
import { createItNetDemoDocument } from '@kaiyangjs/preset-itnet';

export const iconLabelBelowPack: DomainPackDefinition = {
  name: 'playground:icon-label-below-pack',
  version: '1.0.0',
  plugins: [
    {
      name: 'playground:icon-label-below-icons',
      version: '1.0.0',
      enforce: 'pre',
      setup(ctx) {
        ctx.icons.register({
          name: 'dot-core',
          viewBox: 24,
          svgPath: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z',
        });
        ctx.icons.register({
          name: 'net-router',
          viewBox: 24,
          svgPath: 'M4 13h16v5H4ZM7 15.5h2M11 15.5h2M15 15.5h2M8 9l4-4 4 4M12 5v8',
        });
        ctx.icons.register({
          name: 'net-shield',
          viewBox: 24,
          svgPath: 'M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3Z',
        });
        ctx.icons.register({
          name: 'net-db',
          viewBox: 24,
          svgPath: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3ZM5 12c0 1.7 3.1 3 7 3s7-1.3 7-3',
        });
        ctx.icons.register({
          name: 'net-cloud',
          viewBox: 24,
          svgPath: 'M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.2 8.8 4.2 4.2 0 0 0 7 18Z',
        });
      },
    },
  ],
  nodeTemplates: [
    {
      type: 'icon-label-below',
      size: { width: 68, height: 68 },
      shape: 'circle',
      primitives: [
        {
          kind: 'rect',
          id: 'shape',
          box: { x: 0, y: 0, w: '100%', h: '100%' },
          radius: { bind: 'attrs.shapeRadius', fallback: 9999 },
          fill: { bind: 'attrs.shapeFill', fallback: '#888888' },
          stroke: { bind: 'attrs.shapeStroke', fallback: '#1677FF' },
          strokeWidth: 2,
        },
        {
          kind: 'icon',
          id: 'icon',
          box: { x: '26%', y: '26%', w: '48%', h: '48%' },
          icon: { bind: 'attrs.iconName', fallback: 'dot-core' },
          tint: { bind: 'attrs.iconTint', fallback: '#FFFFFF' },
        },
        {
          kind: 'rect',
          id: 'labelBg',
          box: { x: '50%-62', y: '100%+6', w: 124, h: 22 },
          radius: { bind: 'attrs.labelRadius', fallback: 4 },
          fill: { bind: 'attrs.labelBg', fallback: 'transparent' },
          stroke: { bind: 'attrs.labelStroke', fallback: 'transparent' },
          strokeWidth: 1,
        },
        {
          kind: 'text',
          id: 'labelText',
          box: { x: '50%-62', y: '100%+9', w: 124, h: 16 },
          text: { bind: 'label', fallback: '文字描述' },
          font: { token: 'font.node.title' },
          color: { bind: 'attrs.labelColor', fallback: { token: 'color.text.primary' } },
          align: 'center',
          maxLines: 1,
          overflow: 'ellipsis',
        },
      ],
    },
  ],
};

interface ClusterSpec {
  id: string;
  label: string;
  secZone: string;
  cx: number;
  cy: number;
  count: number;
  color: string;
  deviceMix: readonly string[];
  hotspotCount: number;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// device-card 默认尺寸为 164×64；icon-label-below 主体 68×68 + 底部外置文案 124×22
const CARD_CELL_W = 208;
const CARD_CELL_H = 104;
const ICON_CELL_W = 160;
const ICON_CELL_H = 128;
const MACRO_PITCH_X = 3650;
const MACRO_PITCH_Y = 3150;

function resolveCircleIconStyle(
  devType: string,
  index: number,
  isHub: boolean,
  isHotspot: boolean,
  isCritical: boolean,
  isWarn: boolean
): Record<string, unknown> {
  const useRedDot = !isHub && !isHotspot && devType === 'switch' && index % 2 === 0;
  const iconName = useRedDot
    ? 'dot-core'
    : devType === 'router'
      ? 'net-router'
      : devType === 'firewall'
        ? 'net-shield'
        : devType === 'server'
          ? index % 3 === 0
            ? 'net-db'
            : 'net-cloud'
          : 'net-router';
  const iconTint = useRedDot ? '#FF1E1E' : '#FFFFFF';
  const shapeStroke = isCritical ? '#EF4444' : isWarn ? '#F59E0B' : '#1677FF';
  const badges =
    isHub || isHotspot
      ? [
          {
            id: 'b-main',
            text: '主',
            anchor: 'top-right',
            placement: 'border',
            shape: 'circle',
            size: 'md',
            fill: '#EF4444',
            stroke: '#FFFFFF',
            strokeWidth: 1.5,
          },
        ]
      : undefined;

  return {
    iconName,
    iconTint,
    shapeFill: '#888888',
    shapeStroke,
    shapeRadius: 9999,
    labelBg: 'transparent',
    ...(badges ? { badges } : {}),
  };
}

/**
 * 构建 2,000+ 节点 / 4,600+ 连线的「宏观星图」极限对比演示场景（以 AWS 多区域架构为背景）：
 * - 18 个星云聚簇节点规模跨度极大（8 节点极小网关簇 ~ 360 节点超大核心簇），直观验证大小分组下钻表现；
 * - 极小分组 `mc-grp-0-3`（AWS API Gateway 入口，仅 8 节点）对外扇出 60+ 条跨簇链路至 11 个外部分组，用于验证「小分组被外部毛线团淹没」的极限场景；
 * - 超大分组 `mc-grp-1-2`（AWS us-east-1b 核心交换，360 节点）与 `mc-grp-1-4`（AWS EKS 支付集群，280 节点）内置多个热点高连接度节点（单点 45~60+ 连线），用于验证组内高密边降噪、边捆绑与点击聚焦。
 */
function buildMacroConstellationDocument(nodeStyle: 'card' | 'icon-circle'): TopoDocument {
  const base = createItNetDemoDocument();
  const baseView = base.views[VIEW_KEY_NONE]!;
  const rand = seededRand(20260417);
  const cellW = nodeStyle === 'icon-circle' ? ICON_CELL_W : CARD_CELL_W;
  const cellH = nodeStyle === 'icon-circle' ? ICON_CELL_H : CARD_CELL_H;

  const clusterDefs: Array<{
    zone: string;
    label: string;
    count: number;
    color: string;
    deviceMix: readonly string[];
    hotspotCount?: number;
  }> = [
    // Row 0 (4 clusters): 差异化规模（8 ~ 160），其中 AWS API Gateway 入口为 8 节点高外联极限小簇
    {
      zone: 'border',
      label: 'AWS us-east-1 Transit GW',
      count: 28,
      color: '#818CF8',
      deviceMix: ['firewall', 'router', 'switch'],
    },
    {
      zone: 'border',
      label: 'AWS us-west-2 Direct Connect',
      count: 14,
      color: '#818CF8',
      deviceMix: ['firewall', 'router', 'switch'],
    },
    {
      zone: 'border',
      label: 'AWS Shield 清洗集群',
      count: 160,
      color: '#818CF8',
      deviceMix: ['firewall', 'switch', 'server'],
      hotspotCount: 2,
    },
    {
      zone: 'dmz',
      label: 'AWS API Gateway 入口',
      count: 8,
      color: '#2DD4BF',
      deviceMix: ['switch', 'firewall', 'server'],
    },
    // Row 1 (5 clusters): 包含 360 节点超大核心交换群与 280 节点 AWS EKS 支付集群
    {
      zone: 'dmz',
      label: 'AWS CloudFront Edge',
      count: 42,
      color: '#2DD4BF',
      deviceMix: ['switch', 'firewall', 'server'],
    },
    {
      zone: 'core',
      label: 'AWS us-east-1a VPC 路由',
      count: 96,
      color: '#38BDF8',
      deviceMix: ['router', 'switch', 'firewall'],
      hotspotCount: 2,
    },
    {
      zone: 'core',
      label: 'AWS us-east-1b 核心交换',
      count: 360,
      color: '#38BDF8',
      deviceMix: ['switch', 'router', 'firewall'],
      hotspotCount: 4,
    },
    {
      zone: 'core',
      label: 'AWS eu-central-1 骨干汇聚',
      count: 18,
      color: '#38BDF8',
      deviceMix: ['router', 'switch', 'firewall'],
    },
    {
      zone: 'app',
      label: 'AWS EKS 支付集群',
      count: 280,
      color: '#34D399',
      deviceMix: ['server', 'switch', 'server'],
      hotspotCount: 3,
    },
    // Row 2 (5 clusters): 中小到大梯度分布
    {
      zone: 'dmz',
      label: 'AWS IoT Core 网关',
      count: 64,
      color: '#2DD4BF',
      deviceMix: ['switch', 'firewall', 'server'],
    },
    {
      zone: 'app',
      label: 'AWS EC2 撮合计算区',
      count: 220,
      color: '#34D399',
      deviceMix: ['server', 'switch', 'server'],
      hotspotCount: 2,
    },
    {
      zone: 'app',
      label: 'AWS Lambda 风控区',
      count: 110,
      color: '#34D399',
      deviceMix: ['server', 'switch', 'server'],
    },
    {
      zone: 'data',
      label: 'AWS Aurora 主库群',
      count: 240,
      color: '#A78BFA',
      deviceMix: ['server', 'server', 'switch'],
      hotspotCount: 3,
    },
    {
      zone: 'data',
      label: 'AWS OpenSearch 向量群',
      count: 36,
      color: '#A78BFA',
      deviceMix: ['server', 'server', 'switch'],
    },
    // Row 3 (4 clusters): 灾备与沙箱梯度分布
    {
      zone: 'data',
      label: 'AWS S3 Glacier 冷备',
      count: 190,
      color: '#A78BFA',
      deviceMix: ['server', 'server', 'switch'],
      hotspotCount: 2,
    },
    {
      zone: 'dr',
      label: 'AWS Multi-AZ 双活区',
      count: 140,
      color: '#60A5FA',
      deviceMix: ['server', 'router', 'switch'],
    },
    {
      zone: 'dr',
      label: 'AWS ap-southeast-1 灾备',
      count: 22,
      color: '#60A5FA',
      deviceMix: ['server', 'router', 'switch'],
    },
    {
      zone: 'dr',
      label: 'AWS Sandbox 演练区',
      count: 10,
      color: '#60A5FA',
      deviceMix: ['server', 'router', 'switch'],
    },
  ];

  // 4-5-5-4 交错星图排布，预留充裕簇间走廊确保 360 节点大簇零重叠
  const rowCounts = [4, 5, 5, 4];
  const clusters: ClusterSpec[] = [];
  let defIdx = 0;
  rowCounts.forEach((colsInRow, rIdx) => {
    const rowOffsetX = (5 - colsInRow) * MACRO_PITCH_X * 0.5;
    for (let cInRow = 0; cInRow < colsInRow; cInRow++) {
      const def = clusterDefs[defIdx++]!;
      const jitterX = Math.round((rand() - 0.5) * 140);
      const jitterY = Math.round((rand() - 0.5) * 110);
      clusters.push({
        id: `mc-grp-${rIdx}-${cInRow}`,
        label: def.label,
        secZone: def.zone,
        cx: Math.round(rowOffsetX + cInRow * MACRO_PITCH_X + jitterX),
        cy: Math.round(rIdx * MACRO_PITCH_Y + jitterY),
        count: def.count,
        color: def.color,
        deviceMix: def.deviceMix,
        hotspotCount: def.hotspotCount ?? 0,
      });
    }
  });

  const groups: GroupRecord[] = [];
  const nodes: NodeRecord[] = [];
  const edges: EdgeRecord[] = [];
  const positions: Record<string, [number, number]> = {};
  const overrides: TopoDocument['styles']['overrides'] = { ...base.styles.overrides };

  const clusterHubIds: string[] = [];
  const clusterNodeIds: string[][] = [];
  const coreClusterIndices = [5, 6, 7];
  let edgeSeq = 1;

  clusters.forEach((c, cIdx) => {
    groups.push({
      id: c.id,
      parentId: null,
      label: c.label,
      type: 'default-group',
      attrs: { secZone: c.secZone },
      expandPolicy: { mode: 'manual', expandPx: 480, collapsePx: 320, manualStickiness: 'ancestor-collapse' },
      aggregateEdges: 'merge-by-type',
      emptyPolicy: 'keep',
      zIndex: cIdx + 1,
    });
    overrides[c.id] = {
      stroke: { literal: c.color },
    };

    const ids: string[] = [];
    const memberCount = Math.max(0, c.count - 1);
    const cols = computeBalancedGridColumns(Math.max(1, memberCount), cellW, cellH);
    const memberRows = Math.max(1, Math.ceil(memberCount / cols));
    const totalGridH = (memberRows + 1) * cellH;
    const topY = c.cy - totalGridH * 0.5 + cellH * 0.5;

    for (let i = 0; i < c.count; i++) {
      const nid = `mc-n-${cIdx}-${i}`;
      ids.push(nid);

      const isHub = i === 0;
      const isHotspot = !isHub && c.hotspotCount > 0 && i <= c.hotspotCount;
      const isCritical =
        !isHub && !isHotspot && ((cIdx % 3 === 0 && i === Math.min(4, c.count - 1)) || (cIdx === 8 && i === 9));
      const isWarn =
        !isHub &&
        !isCritical &&
        !isHotspot &&
        (i === Math.min(6, c.count - 1) || (cIdx % 2 === 1 && i === Math.min(13, c.count - 1)));

      let px: number;
      let py: number;
      if (isHub) {
        px = Math.round(c.cx);
        py = Math.round(topY);
      } else {
        const mIdx = i - 1;
        const row = Math.floor(mIdx / cols);
        const col = mIdx % cols;
        const itemsInThisRow = row === memberRows - 1 ? memberCount - row * cols : cols;
        const rowWidth = (itemsInThisRow - 1) * cellW;
        px = Math.round(c.cx - rowWidth * 0.5 + col * cellW);
        py = Math.round(topY + (row + 1.25) * cellH);
      }
      positions[nid] = [px, py];

      const devType = isHub || isHotspot ? c.deviceMix[0]! : c.deviceMix[i % c.deviceMix.length]!;
      const label = isHub
        ? `${c.label}·核心枢纽`
        : isHotspot
          ? `${c.label}·热点汇聚-${i}`
          : isCritical
            ? `${c.label}·故障节点-${i}`
            : isWarn
              ? `${c.label}·高负载-${i}`
              : `${c.secZone.toUpperCase()}-${cIdx + 1}-${String(i).padStart(3, '0')}`;

      const circleAttrs =
        nodeStyle === 'icon-circle' ? resolveCircleIconStyle(devType, i, isHub, isHotspot, isCritical, isWarn) : {};

      nodes.push({
        id: nid,
        type: nodeStyle === 'icon-circle' ? 'icon-label-below' : 'device-card',
        label,
        groupId: c.id,
        zIndex: isHub ? 32 : isHotspot ? 30 : isCritical ? 28 : 10,
        attrs: {
          deviceType: devType,
          mgmtIp: `10.${10 + cIdx}.${Math.floor(i / 250)}.${(i % 250) + 1}`,
          secZone: c.secZone,
          status: isCritical ? 'down' : isWarn ? 'degraded' : 'up',
          severity: isCritical ? 'critical' : isWarn ? 'warning' : 'normal',
          alarmCount: isCritical ? 2 + (cIdx % 4) : 0,
          isHub: isHub || isHotspot,
          metrics: {
            cpu: isCritical ? 96 : isWarn ? 84 : isHotspot ? 76 : 18 + Math.floor(rand() * 52),
          },
          ...circleAttrs,
        },
      });

      // 基础分层上联
      if (!isHub) {
        const mIdx = i - 1;
        const parentIdx = mIdx < cols ? 0 : 1 + (mIdx % cols);
        edges.push({
          id: `mc-e-${edgeSeq++}`,
          type: 'physical-link',
          source: ids[parentIdx]!,
          target: nid,
          directed: false,
          zIndex: 1,
          attrs: {},
        });
        if (mIdx >= cols && mIdx % 7 === 0 && colIsNotEdge(mIdx, cols)) {
          edges.push({
            id: `mc-e-${edgeSeq++}`,
            type: 'logical-link',
            source: nid,
            target: ids[i - 1]!,
            directed: false,
            zIndex: 1,
            attrs: {},
          });
        }
      }
    }

    // 热点高连接度节点（Super-Hub）：在大簇内为少数核心节点注入 40~60 条密集扇出连线，突出极端高密连线场景
    if (c.hotspotCount > 0 && ids.length > 20) {
      const fanoutPerHotspot = Math.min(60, Math.floor(ids.length * 0.22));
      for (let h = 1; h <= c.hotspotCount; h++) {
        const hotId = ids[h]!;
        const step = Math.max(2, Math.floor((ids.length - c.hotspotCount - 2) / fanoutPerHotspot));
        for (let k = 0; k < fanoutPerHotspot; k++) {
          const targetIdx = c.hotspotCount + 1 + ((k * step + h * 3) % (ids.length - c.hotspotCount - 1));
          const targetId = ids[targetIdx];
          if (!targetId || targetId === hotId) continue;
          edges.push({
            id: `mc-e-${edgeSeq++}`,
            type: k % 3 === 0 ? 'physical-link' : 'logical-link',
            source: hotId,
            target: targetId,
            directed: false,
            zIndex: 1,
            attrs: {},
          });
        }
      }
    }

    clusterHubIds.push(ids[0]!);
    clusterNodeIds.push(ids);
  });

  // 常规跨簇主干动脉
  for (let i = 0; i < clusters.length; i++) {
    const srcIds = clusterNodeIds[i]!;
    const nextIdx = (i + 1) % clusters.length;
    const coreIdx = coreClusterIndices[i % coreClusterIndices.length]!;
    const acrossIdx = (i + 4) % clusters.length;

    const targets = Array.from(new Set([nextIdx, coreIdx, acrossIdx])).filter((t) => t !== i);
    for (const tIdx of targets) {
      const tgtIds = clusterNodeIds[tIdx]!;
      edges.push({
        id: `mc-e-${edgeSeq++}`,
        type: 'physical-link',
        source: clusterHubIds[i]!,
        target: clusterHubIds[tIdx]!,
        label: '100G Trunk',
        directed: true,
        zIndex: 3,
        attrs: {},
      });
      const crossCount = Math.min(7, Math.max(2, Math.min(srcIds.length, tgtIds.length) - 1));
      for (let k = 0; k < crossCount; k++) {
        const sNode = srcIds[1 + Math.floor(rand() * Math.max(1, srcIds.length - 1))]!;
        const tNode = tgtIds[1 + Math.floor(rand() * Math.max(1, tgtIds.length - 1))]!;
        edges.push({
          id: `mc-e-${edgeSeq++}`,
          type: 'logical-link',
          source: sNode,
          target: tNode,
          directed: false,
          zIndex: 2,
          attrs: {},
        });
      }
    }
  }

  // 极限场景 A：极小分组 `API 聚合入口` (index=3, 仅 8 节点) 对外扇出 60+ 条跨分组链路至 11 个外部分组
  const tinyGatewayIdx = 3;
  const tinyIds = clusterNodeIds[tinyGatewayIdx]!;
  const tinyTargets = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 12];
  for (const tIdx of tinyTargets) {
    const tgtIds = clusterNodeIds[tIdx]!;
    const fanLinks = Math.min(6, Math.max(3, tgtIds.length - 1));
    for (let k = 0; k < fanLinks; k++) {
      const sNode = tinyIds[k % tinyIds.length]!;
      const tNode = tgtIds[(k * 3 + 1) % tgtIds.length]!;
      edges.push({
        id: `mc-e-${edgeSeq++}`,
        type: k === 0 ? 'physical-link' : 'logical-link',
        source: sNode,
        target: tNode,
        directed: true,
        zIndex: 2,
        attrs: {},
      });
    }
  }

  return {
    ...base,
    id: nodeStyle === 'icon-circle' ? 'demo-macro-constellation-icon' : 'demo-macro-constellation',
    meta: {
      ...base.meta,
      title:
        nodeStyle === 'icon-circle' ? '宏观星图 · 圆形图标 (2,000+ 节点)' : '宏观星图 (2,000+ 节点 · 大小簇极限对比)',
    },
    activeView: VIEW_KEY_NONE,
    groups,
    graph: {
      attrsPolicy: 'collab',
      nodes,
      edges,
    },
    styles: {
      ...base.styles,
      overrides,
    },
    views: {
      [VIEW_KEY_NONE]: {
        ...baseView,
        positions,
        pinned: {},
        edgeRoutes: {},
        groupFrames: {},
        groupUi: {},
      },
    },
  };
}

export function createMacroConstellationDemoDocument(): TopoDocument {
  return buildMacroConstellationDocument('card');
}

export function createMacroConstellationIconDemoDocument(): TopoDocument {
  return buildMacroConstellationDocument('icon-circle');
}

function colIsNotEdge(mIdx: number, cols: number): boolean {
  return mIdx % cols !== 0;
}
