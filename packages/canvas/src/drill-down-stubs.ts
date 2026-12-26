import type { ElementId, TopoEngineInstance, projectVisibleGraph } from '@kaiyangjs/core';
import type { PickableNode } from '@kaiyangjs/scene';
import type { DrillDownOptions } from './canvas-types';
import { EXTERNAL_STUB_PREFIX } from './geometry-helpers';

export type VisibleEdgeItem = ReturnType<typeof projectVisibleGraph>['visibleEdges'][number];

/** 外部直连节点数 ≤ 6 且跨界边数 ≤ 12 时保留 1:1 外部节点存根；超出时自动按外部所属分组聚合，防止万级拓扑下钻被外部存根与连线淹没 */
export const DIRECT_EXTERNAL_NODE_LIMIT = 6;
export const DIRECT_EXTERNAL_EDGE_LIMIT = 12;
export const MAX_STUBS_PER_SIDE = 4;
export const MAX_SELECTED_STUB_REVEAL_EDGES = 24;

type StubSide = 'left' | 'right' | 'top' | 'bottom';

interface CrossEdgeRef {
  ve: VisibleEdgeItem;
  internalId: ElementId;
  extRawId: ElementId;
  internalIsSource: boolean;
}

interface AggBucket {
  key: string;
  targetId: ElementId;
  label: string;
  isGroupTarget: boolean;
  peerIds: Set<ElementId>;
  edges: CrossEdgeRef[];
  sumX: number;
  sumY: number;
  posCount: number;
  overflowGroupCount?: number;
}

export interface BuildDrillDownExternalStubsParams {
  engine: TopoEngineInstance;
  activeDrillId: ElementId;
  visibleEdges: readonly VisibleEdgeItem[];
  nodes: PickableNode[];
  nodeById: Map<ElementId, PickableNode>;
  positions: Record<string, [number, number]>;
  effectivePositions: Record<string, [number, number]>;
  selectedSet: ReadonlySet<ElementId>;
  options?: DrillDownOptions | null;
}

function resolveSide(dx: number, dy: number, halfW: number, halfH: number): StubSide {
  if (Math.abs(dx) / halfW >= Math.abs(dy) / halfH) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'bottom' : 'top';
}

function buildCompactAggLabel(bucket: AggBucket): string {
  const peerCount = bucket.peerIds.size;
  const edgeCount = bucket.edges.length;
  if (bucket.overflowGroupCount && bucket.overflowGroupCount > 0) {
    return `其他 ${bucket.overflowGroupCount} 组 · ${edgeCount} 链路`;
  }
  if (peerCount > 1) {
    return `${bucket.label} (${peerCount}点·${edgeCount}线)`;
  }
  return `${bucket.label} (${edgeCount}线)`;
}

/**
 * 构建分组下钻视图的外部代理存根节点与跨界连线：
 * - 少量外部连接（≤6 外部节点且 ≤12 条跨界边）：保持 1:1 外部节点存根与原始跨界边；
 * - 高密/万级拓扑下钻：按外部节点所属分组自动聚合，每侧上限 4 个紧凑入口卡，默认以单条「分组边框→外部入口」汇总主干边替代毛线团；
 *   选中任意组内节点或外部入口卡时，按需透出对应的精确跨界连线。
 */
export function buildDrillDownExternalStubs(params: BuildDrillDownExternalStubsParams): VisibleEdgeItem[] {
  const { engine, activeDrillId, visibleEdges, nodes, nodeById, positions, effectivePositions, selectedSet, options } =
    params;
  const externalMode = options?.externalMode ?? 'aggregate';
  const maxStubsPerSide = Math.max(1, Math.floor(options?.maxStubsPerSide ?? MAX_STUBS_PER_SIDE));
  const aggNodeLimit = Math.max(0, Math.floor(options?.aggregateNodeThreshold ?? DIRECT_EXTERNAL_NODE_LIMIT));
  const aggEdgeLimit = Math.max(0, Math.floor(options?.aggregateEdgeThreshold ?? DIRECT_EXTERNAL_EDGE_LIMIT));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.bounds.x);
    minY = Math.min(minY, n.bounds.y);
    maxX = Math.max(maxX, n.bounds.x + n.bounds.width);
    maxY = Math.max(maxY, n.bounds.y + n.bounds.height);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 320;
    maxY = 200;
  }
  const drillCx = (minX + maxX) * 0.5;
  const drillCy = (minY + maxY) * 0.5;
  const halfW = Math.max(160, (maxX - minX) * 0.5);
  const halfH = Math.max(110, (maxY - minY) * 0.5);

  const internalVisibleIds = new Set<ElementId>(nodeById.keys());
  const internalEdges: VisibleEdgeItem[] = [];
  const crossEdges: CrossEdgeRef[] = [];
  const uniqueExternalPeers = new Set<ElementId>();

  for (const ve of visibleEdges) {
    const sIn = internalVisibleIds.has(ve.source);
    const tIn = internalVisibleIds.has(ve.target);
    if (sIn && tIn) {
      internalEdges.push(ve);
    } else if (sIn !== tIn) {
      const extRawId = sIn ? ve.target : ve.source;
      const internalId = sIn ? ve.source : ve.target;
      uniqueExternalPeers.add(extRawId);
      crossEdges.push({ ve, internalId, extRawId, internalIsSource: sIn });
    }
  }

  if (crossEdges.length === 0 || externalMode === 'hidden') {
    return internalEdges;
  }

  const useAggregatedMode =
    externalMode !== 'direct' && (uniqueExternalPeers.size > aggNodeLimit || crossEdges.length > aggEdgeLimit);

  if (!useAggregatedMode) {
    return buildDirectStubs({
      engine,
      internalEdges,
      crossEdges,
      nodes,
      nodeById,
      positions,
      effectivePositions,
      minX,
      minY,
      maxX,
      maxY,
      drillCx,
      drillCy,
      halfW,
      halfH,
    });
  }

  // 1) 按外部所属分组聚合（优先取外部节点的直接分组；若本身是分组则直接取该分组；无分组则归入 __ungrouped__）
  const buckets = new Map<string, AggBucket>();
  for (const ce of crossEdges) {
    const rawNode = engine.state.getNode(ce.extRawId);
    const rawGroup = engine.state.getGroup(ce.extRawId);
    const ownerGroupId = rawGroup ? rawGroup.id : (rawNode?.groupId ?? null);
    const key = ownerGroupId ? `grp:${ownerGroupId}` : '__ungrouped__';
    let bucket = buckets.get(key);
    if (!bucket) {
      const grpRec = ownerGroupId ? engine.state.getGroup(ownerGroupId) : undefined;
      bucket = {
        key,
        targetId: ownerGroupId ?? '__ungrouped__',
        label: grpRec?.label ?? (ownerGroupId ? ownerGroupId : '外部游离节点'),
        isGroupTarget: Boolean(ownerGroupId),
        peerIds: new Set<ElementId>(),
        edges: [],
        sumX: 0,
        sumY: 0,
        posCount: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.peerIds.add(ce.extRawId);
    bucket.edges.push(ce);
    const rp = positions[ce.extRawId];
    if (rp) {
      bucket.sumX += rp[0];
      bucket.sumY += rp[1];
      bucket.posCount += 1;
    }
  }

  // 2) 按质心方位分配至四侧，并在每侧按连线数降序截断（超出 MAX_STUBS_PER_SIDE 时折叠为 1 个“其他外部区域”汇总卡）
  const bucketsBySide: Record<StubSide, AggBucket[]> = { left: [], right: [], top: [], bottom: [] };
  for (const b of buckets.values()) {
    const cx = b.posCount > 0 ? b.sumX / b.posCount : drillCx + halfW + 180;
    const cy = b.posCount > 0 ? b.sumY / b.posCount : drillCy;
    const side = resolveSide(cx - drillCx, cy - drillCy, halfW, halfH);
    bucketsBySide[side].push(b);
  }

  const finalStubs: Array<{ side: StubSide; stubId: ElementId; bucket: AggBucket; cx: number; cy: number }> = [];
  const stubW = 164;
  const stubH = 44;
  const marginX = 168;
  const marginY = 114;

  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    const rawList = bucketsBySide[side];
    if (rawList.length === 0) continue;
    rawList.sort((a, b) => b.edges.length - a.edges.length);

    let list: AggBucket[];
    if (rawList.length > maxStubsPerSide) {
      const kept = rawList.slice(0, maxStubsPerSide - 1);
      const overflow = rawList.slice(maxStubsPerSide - 1);
      const merged: AggBucket = {
        key: `__other__:${side}`,
        targetId: `__other__:${side}`,
        label: '其他外部区域',
        isGroupTarget: false,
        peerIds: new Set<ElementId>(),
        edges: [],
        sumX: 0,
        sumY: 0,
        posCount: 0,
        overflowGroupCount: overflow.length,
      };
      for (const ob of overflow) {
        for (const pid of ob.peerIds) merged.peerIds.add(pid);
        for (const ed of ob.edges) merged.edges.push(ed);
        merged.sumX += ob.sumX;
        merged.sumY += ob.sumY;
        merged.posCount += ob.posCount;
      }
      list = [...kept, merged];
    } else {
      list = rawList;
    }

    if (side === 'left' || side === 'right') {
      const spacing = 64;
      const startY = drillCy - (list.length - 1) * spacing * 0.5;
      const px = side === 'right' ? maxX + marginX : minX - marginX;
      list.forEach((bucket, idx) => {
        const py = startY + idx * spacing;
        const stubId = `${EXTERNAL_STUB_PREFIX}${bucket.targetId}`;
        finalStubs.push({ side, stubId, bucket, cx: px, cy: py });
      });
    } else {
      const spacing = 186;
      const startX = drillCx - (list.length - 1) * spacing * 0.5;
      const py = side === 'bottom' ? maxY + marginY : minY - marginY;
      list.forEach((bucket, idx) => {
        const px = startX + idx * spacing;
        const stubId = `${EXTERNAL_STUB_PREFIX}${bucket.targetId}`;
        finalStubs.push({ side, stubId, bucket, cx: px, cy: py });
      });
    }
  }

  // 3) 写入紧凑外部存根卡片，并生成「分组边框 → 外部入口」单条汇总主干边；若选中组内节点或外部卡，则按需透出精确连线
  const keptEdges: VisibleEdgeItem[] = [...internalEdges];
  const hasSelectedInternal = Array.from(selectedSet).some((id) => internalVisibleIds.has(id));

  for (const { stubId, bucket, cx, cy } of finalStubs) {
    effectivePositions[stubId] = [cx, cy];
    const stubNode: PickableNode = {
      id: stubId,
      bounds: { x: cx - stubW * 0.5, y: cy - stubH * 0.5, width: stubW, height: stubH },
      shape: 'round-rect',
      cornerRadius: 22,
      zIndex: 1,
      pickable: true,
      isExternalStub: true,
      externalTargetId: bucket.targetId,
      externalLabel: buildCompactAggLabel(bucket),
    };
    nodes.push(stubNode);
    nodeById.set(stubId, stubNode);

    const isStubSelected = selectedSet.has(stubId);
    let revealedCount = 0;
    const revealedPairs = new Set<string>();

    if (isStubSelected || hasSelectedInternal) {
      for (const ce of bucket.edges) {
        if (!isStubSelected && !selectedSet.has(ce.internalId)) continue;
        const pairKey = `${ce.internalId}|${ce.internalIsSource ? 'out' : 'in'}`;
        if (revealedPairs.has(pairKey)) continue;
        if (isStubSelected && !selectedSet.has(ce.internalId) && revealedCount >= MAX_SELECTED_STUB_REVEAL_EDGES) {
          continue;
        }
        revealedPairs.add(pairKey);
        revealedCount += 1;
        keptEdges.push({
          ...ce.ve,
          source: ce.internalIsSource ? ce.internalId : stubId,
          target: ce.internalIsSource ? stubId : ce.internalId,
        });
      }
    }

    // 默认在分组外框与外部入口之间绘制 1 条干净的汇总主干边（不穿透组内节点）
    if (revealedCount === 0) {
      const sample = bucket.edges[0]!;
      keptEdges.push({
        id: `agg:ext:${stubId}`,
        source: sample.internalIsSource ? activeDrillId : stubId,
        target: sample.internalIsSource ? stubId : activeDrillId,
        directed: true,
        type: sample.ve.type,
        aggregatedCount: bucket.edges.length,
      } as VisibleEdgeItem);
    }
  }

  return keptEdges;
}

function buildDirectStubs(params: {
  engine: TopoEngineInstance;
  internalEdges: VisibleEdgeItem[];
  crossEdges: CrossEdgeRef[];
  nodes: PickableNode[];
  nodeById: Map<ElementId, PickableNode>;
  positions: Record<string, [number, number]>;
  effectivePositions: Record<string, [number, number]>;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  drillCx: number;
  drillCy: number;
  halfW: number;
  halfH: number;
}): VisibleEdgeItem[] {
  const {
    engine,
    internalEdges,
    crossEdges,
    nodes,
    nodeById,
    positions,
    effectivePositions,
    minX,
    minY,
    maxX,
    maxY,
    drillCx,
    drillCy,
    halfW,
    halfH,
  } = params;

  const keptEdges: VisibleEdgeItem[] = [...internalEdges];
  const externalNodesNeeded = new Map<ElementId, { extId: ElementId; realPos: [number, number] }>();

  for (const ce of crossEdges) {
    const stubId = `${EXTERNAL_STUB_PREFIX}${ce.extRawId}`;
    if (!externalNodesNeeded.has(stubId)) {
      const rp = positions[ce.extRawId] ?? [drillCx + halfW + 180, drillCy];
      externalNodesNeeded.set(stubId, { extId: ce.extRawId, realPos: rp });
    }
    keptEdges.push({
      ...ce.ve,
      source: ce.internalIsSource ? ce.internalId : stubId,
      target: ce.internalIsSource ? stubId : ce.internalId,
    });
  }

  const stubsBySide: Record<StubSide, Array<{ stubId: ElementId; extId: ElementId; realPos: [number, number] }>> = {
    left: [],
    right: [],
    top: [],
    bottom: [],
  };
  for (const [stubId, info] of externalNodesNeeded) {
    const side = resolveSide(info.realPos[0] - drillCx, info.realPos[1] - drillCy, halfW, halfH);
    stubsBySide[side].push({ stubId, ...info });
  }

  const stubW = 148;
  const stubH = 44;
  const margin = 130;
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    const list = stubsBySide[side];
    if (list.length === 0) continue;
    if (side === 'left' || side === 'right') {
      list.sort((a, b) => a.realPos[1] - b.realPos[1]);
      const spacing = 64;
      const startY = drillCy - (list.length - 1) * spacing * 0.5;
      const px = side === 'right' ? maxX + margin : minX - margin;
      list.forEach((item, idx) => {
        const py = startY + idx * spacing;
        effectivePositions[item.stubId] = [px, py];
        const rawRec = engine.state.getNode(item.extId) ?? engine.state.getGroup(item.extId);
        const stubNode: PickableNode = {
          id: item.stubId,
          bounds: { x: px - stubW * 0.5, y: py - stubH * 0.5, width: stubW, height: stubH },
          shape: 'round-rect',
          cornerRadius: 22,
          zIndex: 1,
          pickable: true,
          isExternalStub: true,
          externalTargetId: item.extId,
          externalLabel: rawRec?.label ?? item.extId,
        };
        nodes.push(stubNode);
        nodeById.set(item.stubId, stubNode);
      });
    } else {
      list.sort((a, b) => a.realPos[0] - b.realPos[0]);
      const spacing = 172;
      const startX = drillCx - (list.length - 1) * spacing * 0.5;
      const py = side === 'bottom' ? maxY + margin * 0.85 : minY - margin * 0.85;
      list.forEach((item, idx) => {
        const px = startX + idx * spacing;
        effectivePositions[item.stubId] = [px, py];
        const rawRec = engine.state.getNode(item.extId) ?? engine.state.getGroup(item.extId);
        const stubNode: PickableNode = {
          id: item.stubId,
          bounds: { x: px - stubW * 0.5, y: py - stubH * 0.5, width: stubW, height: stubH },
          shape: 'round-rect',
          cornerRadius: 22,
          zIndex: 1,
          pickable: true,
          isExternalStub: true,
          externalTargetId: item.extId,
          externalLabel: rawRec?.label ?? item.extId,
        };
        nodes.push(stubNode);
        nodeById.set(item.stubId, stubNode);
      });
    }
  }

  return keptEdges;
}
