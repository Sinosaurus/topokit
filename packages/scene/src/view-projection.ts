import type { Point, Rect } from '@nova-cbb/topo-core';

export type ViewMode = '2d' | '2.5d';

export interface View3DConfig {
  /** 视图模式：'2d'（平面）| '2.5d'（等轴测倾斜立体） */
  mode: ViewMode;
  /** 俯仰倾角（度，0 = 纯 2D 俯视，建议 20 ~ 65，默认 46） */
  pitch: number;
  /** 平面偏航旋转角（度，-60 ~ 60，默认 -22） */
  yaw: number;
  /** 节点浮空高度（世界像素，默认 14） */
  nodeElevation: number;
  /** 分组/分区立体地台厚度（世界像素，默认 12） */
  groupExtrusion: number;
  /** 跨组/高亮/流转连线 3D 飞线弧高（世界像素，默认 52） */
  arcLift: number;
  /** 是否开启立牌模式（节点卡片正对屏幕保持文字锐利，默认 true） */
  billboardNodes: boolean;
}

export type View3DConfigInput = ViewMode | Partial<View3DConfig> | null | undefined;

export const DEFAULT_VIEW_3D_CONFIG: Readonly<View3DConfig> = {
  mode: '2d',
  pitch: 46,
  yaw: -22,
  nodeElevation: 14,
  groupExtrusion: 12,
  arcLift: 52,
  billboardNodes: true,
};

export interface ViewProjectionState {
  readonly active: boolean;
  readonly mode: ViewMode;
  readonly pitchDeg: number;
  readonly yawDeg: number;
  readonly cosP: number;
  readonly sinP: number;
  readonly tanP: number;
  readonly cosY: number;
  readonly sinY: number;
  readonly tx: number;
  readonly ty: number;
  readonly zoom: number;
  readonly pivotX: number;
  readonly pivotY: number;
  /** 地面投影仿射矩阵 [a, b, c, d, e, f] */
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
  /** 在地面世界坐标系中，每向上抬升 1 世界单位高度对应的世界偏移 (-tanP*sinY, -tanP*cosY) */
  readonly upWorldX: number;
  readonly upWorldY: number;
  readonly nodeElevation: number;
  readonly groupExtrusion: number;
  readonly arcLift: number;
  readonly billboardNodes: boolean;
}

export function normalizeView3DConfig(input?: View3DConfigInput): View3DConfig {
  if (!input) return { ...DEFAULT_VIEW_3D_CONFIG };
  if (input === '2d' || input === '2.5d') {
    return { ...DEFAULT_VIEW_3D_CONFIG, mode: input };
  }
  const mode: ViewMode = input.mode === '2.5d' ? '2.5d' : '2d';
  const pitch =
    typeof input.pitch === 'number' && Number.isFinite(input.pitch)
      ? Math.max(0, Math.min(68, input.pitch))
      : DEFAULT_VIEW_3D_CONFIG.pitch;
  const yaw =
    typeof input.yaw === 'number' && Number.isFinite(input.yaw)
      ? Math.max(-60, Math.min(60, input.yaw))
      : DEFAULT_VIEW_3D_CONFIG.yaw;
  const nodeElevation =
    typeof input.nodeElevation === 'number' && Number.isFinite(input.nodeElevation)
      ? Math.max(0, Math.min(48, input.nodeElevation))
      : DEFAULT_VIEW_3D_CONFIG.nodeElevation;
  const groupExtrusion =
    typeof input.groupExtrusion === 'number' && Number.isFinite(input.groupExtrusion)
      ? Math.max(0, Math.min(36, input.groupExtrusion))
      : DEFAULT_VIEW_3D_CONFIG.groupExtrusion;
  const arcLift =
    typeof input.arcLift === 'number' && Number.isFinite(input.arcLift)
      ? Math.max(0, Math.min(160, input.arcLift))
      : DEFAULT_VIEW_3D_CONFIG.arcLift;
  return {
    mode,
    pitch,
    yaw,
    nodeElevation,
    groupExtrusion,
    arcLift,
    billboardNodes: input.billboardNodes !== false,
  };
}

/**
 * 解析当前帧的 2D / 2.5D 投影状态（零 DOM 纯数学）。
 * 当 pitchDeg 与 yawDeg 接近 0 时严格退化为恒等 2D 仿射变换，确保 2D 模式零开销、零偏移。
 */
export function resolveViewProjection(
  cam: { tx: number; ty: number; zoom: number },
  cssW: number,
  cssH: number,
  angles: {
    pitchDeg: number;
    yawDeg: number;
    nodeElevation?: number;
    groupExtrusion?: number;
    arcLift?: number;
    billboardNodes?: boolean;
  }
): ViewProjectionState {
  const pitchDeg = Math.max(0, Math.min(68, Number.isFinite(angles.pitchDeg) ? angles.pitchDeg : 0));
  const yawDeg = Math.max(-60, Math.min(60, Number.isFinite(angles.yawDeg) ? angles.yawDeg : 0));
  const active = pitchDeg > 0.25 || Math.abs(yawDeg) > 0.25;
  const pivotX = cssW * 0.5;
  const pivotY = cssH * 0.5;
  const zoom = Math.max(cam.zoom, 1e-4);

  if (!active) {
    return {
      active: false,
      mode: '2d',
      pitchDeg: 0,
      yawDeg: 0,
      cosP: 1,
      sinP: 0,
      tanP: 0,
      cosY: 1,
      sinY: 0,
      tx: cam.tx,
      ty: cam.ty,
      zoom,
      pivotX,
      pivotY,
      a: zoom,
      b: 0,
      c: 0,
      d: zoom,
      e: cam.tx,
      f: cam.ty,
      upWorldX: 0,
      upWorldY: 0,
      nodeElevation: 0,
      groupExtrusion: 0,
      arcLift: 0,
      billboardNodes: false,
    };
  }

  const pRad = (pitchDeg * Math.PI) / 180;
  const yRad = (yawDeg * Math.PI) / 180;
  const cosP = Math.max(0.25, Math.cos(pRad));
  const sinP = Math.sin(pRad);
  const tanP = sinP / cosP;
  const cosY = Math.cos(yRad);
  const sinY = Math.sin(yRad);

  const dx = cam.tx - pivotX;
  const dy = cam.ty - pivotY;
  const a = zoom * cosY;
  const b = zoom * sinY * cosP;
  const c = -zoom * sinY;
  const d = zoom * cosY * cosP;
  const e = pivotX + dx * cosY - dy * sinY;
  const f = pivotY + (dx * sinY + dy * cosY) * cosP;

  return {
    active: true,
    mode: '2.5d',
    pitchDeg,
    yawDeg,
    cosP,
    sinP,
    tanP,
    cosY,
    sinY,
    tx: cam.tx,
    ty: cam.ty,
    zoom,
    pivotX,
    pivotY,
    a,
    b,
    c,
    d,
    e,
    f,
    upWorldX: -tanP * sinY,
    upWorldY: -tanP * cosY,
    nodeElevation: angles.nodeElevation ?? DEFAULT_VIEW_3D_CONFIG.nodeElevation,
    groupExtrusion: angles.groupExtrusion ?? DEFAULT_VIEW_3D_CONFIG.groupExtrusion,
    arcLift: angles.arcLift ?? DEFAULT_VIEW_3D_CONFIG.arcLift,
    billboardNodes: angles.billboardNodes !== false,
  };
}

/** 将世界坐标 (wx, wy, wz) 投影到画布 CSS 屏幕坐标 */
export function projectWorldToScreen(proj: ViewProjectionState, wx: number, wy: number, wz = 0): Point {
  if (!proj.active) {
    return { x: wx * proj.zoom + proj.tx, y: wy * proj.zoom + proj.ty };
  }
  return {
    x: proj.a * wx + proj.c * wy + proj.e,
    y: proj.b * wx + proj.d * wy + proj.f - wz * proj.zoom * proj.sinP,
  };
}

/** 将画布 CSS 屏幕坐标反投影到地面 (z = 0) 世界坐标 */
export function unprojectScreenToWorld(proj: ViewProjectionState, sx: number, sy: number): Point {
  if (!proj.active) {
    return { x: (sx - proj.tx) / proj.zoom, y: (sy - proj.ty) / proj.zoom };
  }
  const rx = sx - proj.pivotX;
  const ry = (sy - proj.pivotY) / proj.cosP;
  const u = rx * proj.cosY + ry * proj.sinY;
  const v = -rx * proj.sinY + ry * proj.cosY;
  return {
    x: (u + proj.pivotX - proj.tx) / proj.zoom,
    y: (v + proj.pivotY - proj.ty) / proj.zoom,
  };
}

/** 将屏幕拖拽增量转换为保持鼠标下地面点不漂移的相机 (tx, ty) 增量 */
export function screenDeltaToCameraDelta(proj: ViewProjectionState, dx: number, dy: number): Point {
  if (!proj.active) return { x: dx, y: dy };
  const ry = dy / proj.cosP;
  return {
    x: dx * proj.cosY + ry * proj.sinY,
    y: -dx * proj.sinY + ry * proj.cosY,
  };
}

/** 计算以屏幕坐标 (sx, sy) 为锚点缩放到 nextZoom 后的相机 (tx, ty) */
export function computeZoomCameraTarget(
  proj: ViewProjectionState,
  sx: number,
  sy: number,
  nextZoom: number
): { tx: number; ty: number } {
  if (!proj.active) {
    const ratio = nextZoom / proj.zoom;
    return {
      tx: sx - (sx - proj.tx) * ratio,
      ty: sy - (sy - proj.ty) * ratio,
    };
  }
  const worldPt = unprojectScreenToWorld(proj, sx, sy);
  const rx = sx - proj.pivotX;
  const ry = (sy - proj.pivotY) / proj.cosP;
  const u = rx * proj.cosY + ry * proj.sinY;
  const v = -rx * proj.sinY + ry * proj.cosY;
  return {
    tx: proj.pivotX + u - worldPt.x * nextZoom,
    ty: proj.pivotY + v - worldPt.y * nextZoom,
  };
}

/** 计算 2.5D 视口在世界坐标系下的外接裁剪包围盒 */
export function computeProjectedWorldBounds(
  proj: ViewProjectionState,
  cssW: number,
  cssH: number,
  padWorld: number
): { minX: number; minY: number; maxX: number; maxY: number } {
  const c0 = unprojectScreenToWorld(proj, 0, 0);
  const c1 = unprojectScreenToWorld(proj, cssW, 0);
  const c2 = unprojectScreenToWorld(proj, cssW, cssH);
  const c3 = unprojectScreenToWorld(proj, 0, cssH);
  return {
    minX: Math.min(c0.x, c1.x, c2.x, c3.x) - padWorld,
    minY: Math.min(c0.y, c1.y, c2.y, c3.y) - padWorld,
    maxX: Math.max(c0.x, c1.x, c2.x, c3.x) + padWorld,
    maxY: Math.max(c0.y, c1.y, c2.y, c3.y) + padWorld,
  };
}

/**
 * 闭式求解 2D / 2.5D 视口自适应相机目标（fitView）：
 * 同时考虑偏航角旋转（yaw）、俯仰角纵向压缩（cosP）与节点浮空高度（nodeElevation），
 * 确保旋转后的倾斜拓扑在视口中心完美居中且不被裁切。
 */
export function computeProjectedFitCamera(
  worldBounds: Rect,
  cssW: number,
  cssH: number,
  padding: number,
  angles: {
    pitchDeg: number;
    yawDeg: number;
    nodeElevation?: number;
  },
  zoomBounds: { min: number; max: number }
): { tx: number; ty: number; zoom: number } {
  const pitchDeg = Math.max(0, Math.min(68, Number.isFinite(angles.pitchDeg) ? angles.pitchDeg : 0));
  const yawDeg = Math.max(-60, Math.min(60, Number.isFinite(angles.yawDeg) ? angles.yawDeg : 0));
  const active = pitchDeg > 0.25 || Math.abs(yawDeg) > 0.25;
  const availW = Math.max(40, cssW - padding * 2);
  const availH = Math.max(40, cssH - padding * 2);

  if (!active) {
    const bw = Math.max(1, worldBounds.width);
    const bh = Math.max(1, worldBounds.height);
    const zoom = Math.max(
      zoomBounds.min,
      Math.min(zoomBounds.max, Math.min(availW / bw, availH / bh))
    );
    const cx = worldBounds.x + worldBounds.width * 0.5;
    const cy = worldBounds.y + worldBounds.height * 0.5;
    return {
      tx: cssW * 0.5 - cx * zoom,
      ty: cssH * 0.5 - cy * zoom,
      zoom,
    };
  }

  const pRad = (pitchDeg * Math.PI) / 180;
  const yRad = (yawDeg * Math.PI) / 180;
  const cosP = Math.max(0.25, Math.cos(pRad));
  const sinP = Math.sin(pRad);
  const cosY = Math.cos(yRad);
  const sinY = Math.sin(yRad);
  const maxZ = Math.max(0, angles.nodeElevation ?? DEFAULT_VIEW_3D_CONFIG.nodeElevation);

  const xs = [worldBounds.x, worldBounds.x + Math.max(1, worldBounds.width)];
  const ys = [worldBounds.y, worldBounds.y + Math.max(1, worldBounds.height)];
  const zs = maxZ > 0 ? [0, maxZ] : [0];

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const wx of xs) {
    for (const wy of ys) {
      const u = cosY * wx - sinY * wy;
      const baseV = cosP * (sinY * wx + cosY * wy);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      for (const wz of zs) {
        const v = baseV - sinP * wz;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
  }

  const spanU = Math.max(1, maxU - minU);
  const spanV = Math.max(1, maxV - minV);
  const zoom = Math.max(
    zoomBounds.min,
    Math.min(zoomBounds.max, Math.min(availW / spanU, availH / spanV))
  );

  const midU = (minU + maxU) * 0.5;
  const midV = (minV + maxV) * 0.5;
  const ru = -zoom * midU;
  const rv = (-zoom * midV) / cosP;
  const dx = ru * cosY + rv * sinY;
  const dy = -ru * sinY + rv * cosY;
  return {
    tx: cssW * 0.5 + dx,
    ty: cssH * 0.5 + dy,
    zoom,
  };
}
