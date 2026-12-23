import {
  VIEW_KEY_NONE,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type TopoDocument,
} from '@nova-cbb/topo-core';
import { createItNetDemoDocument } from '@nova-cbb/topo-preset-itnet';

interface ClusterSpec {
  id: string;
  label: string;
  secZone: string;
  cx: number;
  cy: number;
  count: number;
  color: string;
  deviceMix: readonly string[];
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// device-card 默认尺寸为 164×64；保留充足水平/垂直留白确保 L1~L3 放大后 0 重叠、高可读
const NODE_CELL_W = 208;
const NODE_CELL_H = 104;
const MACRO_PITCH_X = 2760;
const MACRO_PITCH_Y = 2160;

/**
 * 构建 2,400 节点 / ~3,600 连线的「宏观星图」大规模拓扑演示场景：
 * - 6 大业务域 × 3 子集群 = 18 个星云聚簇，按 4-5-5-4 交错星图排布，簇间保留 >450px 走廊零重叠；
 * - 簇内采用「核心枢纽置顶 + 规整网格矩阵」（208×104 节距，严格大于 164×64 卡片尺寸），放大至 L1/L2/L3 后任意节点 0 叠压；
 * - 含高连接度核心骨干枢纽、Critical 故障告警节点与 Degraded 警告节点，用于验证 L0 视觉逃逸与防重叠标签；
 * - 含跨簇主干连线（L0/L1 呈现二次贝塞尔星轨捆绑）与簇内互联（L0 自动降噪，L1->L2 渐进显现）。
 */
export function createMacroConstellationDemoDocument(): TopoDocument {
  const base = createItNetDemoDocument();
  const baseView = base.views[VIEW_KEY_NONE]!;
  const rand = seededRand(20260417);

  const clusterDefs: Array<{
    zone: string;
    label: string;
    count: number;
    color: string;
    deviceMix: readonly string[];
  }> = [
    // Row 0 (4 clusters): 公网边界 + 边缘接入
    {
      zone: 'border',
      label: '华东 BGP 出口',
      count: 140,
      color: '#818CF8',
      deviceMix: ['firewall', 'router', 'switch'],
    },
    {
      zone: 'border',
      label: '华北专线网关',
      count: 130,
      color: '#818CF8',
      deviceMix: ['firewall', 'router', 'switch'],
    },
    {
      zone: 'border',
      label: '安全清洗集群',
      count: 120,
      color: '#818CF8',
      deviceMix: ['firewall', 'switch', 'server'],
    },
    { zone: 'dmz', label: 'API 聚合入口', count: 125, color: '#2DD4BF', deviceMix: ['switch', 'firewall', 'server'] },
    // Row 1 (5 clusters): 边缘 + 核心骨干居中 + 交易
    { zone: 'dmz', label: 'CDN 边缘 POP-1', count: 145, color: '#2DD4BF', deviceMix: ['switch', 'firewall', 'server'] },
    { zone: 'core', label: '核心路由群-A', count: 120, color: '#38BDF8', deviceMix: ['router', 'switch', 'firewall'] },
    { zone: 'core', label: '核心交换群-B', count: 130, color: '#38BDF8', deviceMix: ['switch', 'router', 'firewall'] },
    { zone: 'core', label: '骨干汇聚群-C', count: 115, color: '#38BDF8', deviceMix: ['router', 'switch', 'firewall'] },
    { zone: 'app', label: '支付核心区', count: 165, color: '#34D399', deviceMix: ['server', 'switch', 'server'] },
    // Row 2 (5 clusters): 边缘 + 交易 + 数据湖仓
    { zone: 'dmz', label: 'IoT 接入网关', count: 135, color: '#2DD4BF', deviceMix: ['switch', 'firewall', 'server'] },
    { zone: 'app', label: '撮合计算区', count: 155, color: '#34D399', deviceMix: ['server', 'switch', 'server'] },
    { zone: 'app', label: '实时风控区', count: 135, color: '#34D399', deviceMix: ['server', 'switch', 'server'] },
    { zone: 'data', label: '分布式主库群', count: 145, color: '#A78BFA', deviceMix: ['server', 'server', 'switch'] },
    { zone: 'data', label: '向量检索群', count: 130, color: '#A78BFA', deviceMix: ['server', 'server', 'switch'] },
    // Row 3 (4 clusters): 数据湖仓 + 异地灾备
    { zone: 'data', label: '冷备对象存储', count: 125, color: '#A78BFA', deviceMix: ['server', 'server', 'switch'] },
    { zone: 'dr', label: '同城双活区', count: 130, color: '#60A5FA', deviceMix: ['server', 'router', 'switch'] },
    { zone: 'dr', label: '异地冷备区', count: 125, color: '#60A5FA', deviceMix: ['server', 'router', 'switch'] },
    { zone: 'dr', label: '演练沙箱区', count: 115, color: '#60A5FA', deviceMix: ['server', 'router', 'switch'] },
  ];

  // 4-5-5-4 交错星图排布，整体 16:10 视觉均衡且每簇间保留宽敞走廊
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
    const memberCount = c.count - 1;
    // 10 列布局：单簇宽 ~2080px，高 ~1560px，L2/L3 放大后卡片完全不重叠且视野规整
    const cols = Math.min(10, Math.max(8, Math.ceil(Math.sqrt(memberCount * (NODE_CELL_H / NODE_CELL_W)) * 1.15)));
    const memberRows = Math.ceil(memberCount / cols);
    const totalGridH = (memberRows + 1) * NODE_CELL_H;
    const topY = c.cy - totalGridH * 0.5 + NODE_CELL_H * 0.5;

    for (let i = 0; i < c.count; i++) {
      const nid = `mc-n-${cIdx}-${i}`;
      ids.push(nid);

      const isHub = i === 0;
      const isCritical = !isHub && ((cIdx % 3 === 0 && i === 4) || (cIdx === 8 && i === 9));
      const isWarn = !isHub && !isCritical && (i === 11 || (cIdx % 2 === 1 && i === 23));

      let px: number;
      let py: number;
      if (isHub) {
        // 核心枢纽居中置顶，与下方网格保持 1.25 倍行距
        px = Math.round(c.cx);
        py = Math.round(topY);
      } else {
        const mIdx = i - 1;
        const row = Math.floor(mIdx / cols);
        const col = mIdx % cols;
        const itemsInThisRow = row === memberRows - 1 ? memberCount - row * cols : cols;
        const rowWidth = (itemsInThisRow - 1) * NODE_CELL_W;
        px = Math.round(c.cx - rowWidth * 0.5 + col * NODE_CELL_W);
        py = Math.round(topY + (row + 1.25) * NODE_CELL_H);
      }
      positions[nid] = [px, py];

      const devType = isHub ? c.deviceMix[0]! : c.deviceMix[i % c.deviceMix.length]!;
      const label = isHub
        ? `${c.label}·核心枢纽`
        : isCritical
          ? `${c.label}·故障节点-${i}`
          : isWarn
            ? `${c.label}·高负载-${i}`
            : `${c.secZone.toUpperCase()}-${cIdx + 1}-${String(i).padStart(3, '0')}`;

      nodes.push({
        id: nid,
        type: 'device-card',
        label,
        groupId: c.id,
        zIndex: isHub ? 30 : isCritical ? 28 : 10,
        attrs: {
          deviceType: devType,
          mgmtIp: `10.${10 + cIdx}.${Math.floor(i / 250)}.${(i % 250) + 1}`,
          secZone: c.secZone,
          status: isCritical ? 'down' : isWarn ? 'degraded' : 'up',
          severity: isCritical ? 'critical' : isWarn ? 'warning' : 'normal',
          alarmCount: isCritical ? 2 + (cIdx % 4) : 0,
          isHub,
          metrics: {
            cpu: isCritical ? 96 : isWarn ? 84 : 18 + Math.floor(rand() * 52),
          },
        },
      });

      // 簇内分层树形上联（枢纽 -> 第一排汇聚节点 -> 下方各排节点），避免所有线乱穿中心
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

    clusterHubIds.push(ids[0]!);
    clusterNodeIds.push(ids);
  });

  // 跨簇主干动脉（每个簇与核心骨干簇 + 相邻业务簇建立多条跨簇连线，供 L0/L1 边捆绑形成清晰光束）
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
      for (let k = 0; k < 7; k++) {
        const sNode = srcIds[1 + Math.floor(rand() * (srcIds.length - 1))]!;
        const tNode = tgtIds[1 + Math.floor(rand() * (tgtIds.length - 1))]!;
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

  return {
    ...base,
    id: 'demo-macro-constellation',
    meta: {
      ...base.meta,
      title: '宏观星图 (2,400+ 节点 LOD 演进)',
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

function colIsNotEdge(mIdx: number, cols: number): boolean {
  return mIdx % cols !== 0;
}
