import type { ElementId, Point, Rect } from '@nova-cbb/topo-core';

export interface MinimapInput {
  minimapWidth: number;
  minimapHeight: number;
  padding?: number;
  canvasWidth: number;
  canvasHeight: number;
  camera: { tx: number; ty: number; zoom: number };
  nodes: ReadonlyArray<{ id: ElementId; x: number; y: number; width?: number; height?: number }>;
  zones?: ReadonlyArray<{ key: string; frame: Rect }>;
  /** 是否将当前视口矩形纳入 worldBounds 计算（默认 true；关闭后平移/缩放时节点坐标保持稳定，零 SVG 重排） */
  includeViewportInBounds?: boolean;
}

export interface MinimapProjection {
  worldBounds: Rect;
  scale: number;
  offsetX: number;
  offsetY: number;
  nodes: Array<{ id: ElementId; rect: Rect }>;
  zones: Array<{ key: string; rect: Rect }>;
  viewportRect: Rect;
}

/**
 * 阶段 4 §1.4：零 DOM 缩略导航器等比投影计算
 */
export function computeMinimapProjection(input: MinimapInput): MinimapProjection {
  const pad = input.padding ?? 10;
  const zoom = Math.max(0.05, input.camera.zoom);
  const vpWorld: Rect = {
    x: -input.camera.tx / zoom,
    y: -input.camera.ty / zoom,
    width: input.canvasWidth / zoom,
    height: input.canvasHeight / zoom,
  };

  let minX = input.includeViewportInBounds === false ? Infinity : vpWorld.x;
  let minY = input.includeViewportInBounds === false ? Infinity : vpWorld.y;
  let maxX = input.includeViewportInBounds === false ? -Infinity : vpWorld.x + vpWorld.width;
  let maxY = input.includeViewportInBounds === false ? -Infinity : vpWorld.y + vpWorld.height;

  for (const n of input.nodes) {
    const hw = (n.width ?? 164) * 0.5;
    const hh = (n.height ?? 64) * 0.5;
    minX = Math.min(minX, n.x - hw);
    minY = Math.min(minY, n.y - hh);
    maxX = Math.max(maxX, n.x + hw);
    maxY = Math.max(maxY, n.y + hh);
  }
  for (const z of input.zones ?? []) {
    minX = Math.min(minX, z.frame.x);
    minY = Math.min(minY, z.frame.y);
    maxX = Math.max(maxX, z.frame.x + z.frame.width);
    maxY = Math.max(maxY, z.frame.y + z.frame.height);
  }
  if (!Number.isFinite(minX)) {
    minX = vpWorld.x;
    minY = vpWorld.y;
    maxX = vpWorld.x + vpWorld.width;
    maxY = vpWorld.y + vpWorld.height;
  }

  const worldW = Math.max(200, maxX - minX);
  const worldH = Math.max(150, maxY - minY);
  const availW = Math.max(40, input.minimapWidth - pad * 2);
  const availH = Math.max(30, input.minimapHeight - pad * 2);
  const scale = Math.min(availW / worldW, availH / worldH);
  const offsetX = (input.minimapWidth - worldW * scale) * 0.5 - minX * scale;
  const offsetY = (input.minimapHeight - worldH * scale) * 0.5 - minY * scale;

  const mapRect = (r: Rect): Rect => ({
    x: r.x * scale + offsetX,
    y: r.y * scale + offsetY,
    width: Math.max(2, r.width * scale),
    height: Math.max(2, r.height * scale),
  });

  return {
    worldBounds: { x: minX, y: minY, width: worldW, height: worldH },
    scale,
    offsetX,
    offsetY,
    nodes: input.nodes.map((n) => {
      const w = n.width ?? 164;
      const h = n.height ?? 64;
      return {
        id: n.id,
        rect: mapRect({ x: n.x - w * 0.5, y: n.y - h * 0.5, width: w, height: h }),
      };
    }),
    zones: (input.zones ?? []).map((z) => ({ key: z.key, rect: mapRect(z.frame) })),
    viewportRect: mapRect(vpWorld),
  };
}

/**
 * 将缩略图上的点击/拖拽坐标 (mx, my) 反向映射为主画布相机平移量 { tx, ty }（使视口中心对齐点击处）
 */
export function minimapPointToCamera(
  minimapPt: Point,
  proj: MinimapProjection,
  canvasWidth: number,
  canvasHeight: number,
  zoom: number
): { tx: number; ty: number } {
  const worldX = (minimapPt.x - proj.offsetX) / proj.scale;
  const worldY = (minimapPt.y - proj.offsetY) / proj.scale;
  return {
    tx: canvasWidth * 0.5 - worldX * zoom,
    ty: canvasHeight * 0.5 - worldY * zoom,
  };
}
