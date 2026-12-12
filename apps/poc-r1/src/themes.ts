export type ThemeName = 'ops-dark' | 'light';

/** 调色板槽位索引（着色器直接通过 uint 槽位采样 256×1 RGBA 纹理，换肤 = 1 次 1KB 纹理上传） */
export const PaletteSlot = {
  CanvasBg: 0,
  ZoneBg: 1,
  ZoneBorder: 2,
  NodeSurface: 3,
  NodeBorderNormal: 4,
  NodeBorderWarning: 5,
  NodeBorderCritical: 6,
  MetricTrack: 7,
  MetricFillOk: 8,
  MetricFillWarn: 9,
  MetricFillCrit: 10,
  BadgeCrit: 11,
  EdgeDefault: 12,
  EdgeParallel: 13,
  EdgeCrit: 14,
  IconTint: 15,
  TextPrimary: 16,
  TextSecondary: 17,
  HoverHalo: 18,
  TextHalo: 19,
} as const;

export const PALETTE_SIZE = 256;

interface ThemeColors {
  canvasBgHex: string;
  entries: Record<number, [number, number, number, number]>;
}

const THEMES: Record<ThemeName, ThemeColors> = {
  'ops-dark': {
    canvasBgHex: '#0b101b',
    entries: {
      [PaletteSlot.CanvasBg]: [11, 16, 27, 255],
      [PaletteSlot.ZoneBg]: [20, 30, 48, 170],
      [PaletteSlot.ZoneBorder]: [51, 65, 85, 220],
      [PaletteSlot.NodeSurface]: [23, 33, 52, 245],
      [PaletteSlot.NodeBorderNormal]: [56, 189, 248, 220],
      [PaletteSlot.NodeBorderWarning]: [250, 204, 21, 240],
      [PaletteSlot.NodeBorderCritical]: [248, 113, 113, 255],
      [PaletteSlot.MetricTrack]: [30, 41, 59, 255],
      [PaletteSlot.MetricFillOk]: [52, 211, 153, 255],
      [PaletteSlot.MetricFillWarn]: [251, 191, 36, 255],
      [PaletteSlot.MetricFillCrit]: [248, 113, 113, 255],
      [PaletteSlot.BadgeCrit]: [239, 68, 68, 255],
      [PaletteSlot.EdgeDefault]: [100, 116, 139, 170],
      [PaletteSlot.EdgeParallel]: [56, 189, 248, 185],
      [PaletteSlot.EdgeCrit]: [248, 113, 113, 220],
      [PaletteSlot.IconTint]: [147, 197, 253, 255],
      [PaletteSlot.TextPrimary]: [241, 245, 249, 255],
      [PaletteSlot.TextSecondary]: [148, 163, 184, 255],
      [PaletteSlot.HoverHalo]: [96, 165, 250, 255],
      [PaletteSlot.TextHalo]: [11, 16, 27, 235],
    },
  },
  light: {
    canvasBgHex: '#f1f5f9',
    entries: {
      [PaletteSlot.CanvasBg]: [241, 245, 249, 255],
      [PaletteSlot.ZoneBg]: [226, 232, 240, 175],
      [PaletteSlot.ZoneBorder]: [148, 163, 184, 220],
      [PaletteSlot.NodeSurface]: [255, 255, 255, 255],
      [PaletteSlot.NodeBorderNormal]: [22, 119, 255, 220],
      [PaletteSlot.NodeBorderWarning]: [217, 119, 6, 240],
      [PaletteSlot.NodeBorderCritical]: [220, 38, 38, 255],
      [PaletteSlot.MetricTrack]: [226, 232, 240, 255],
      [PaletteSlot.MetricFillOk]: [16, 185, 129, 255],
      [PaletteSlot.MetricFillWarn]: [245, 158, 11, 255],
      [PaletteSlot.MetricFillCrit]: [239, 68, 68, 255],
      [PaletteSlot.BadgeCrit]: [220, 38, 38, 255],
      [PaletteSlot.EdgeDefault]: [100, 116, 139, 180],
      [PaletteSlot.EdgeParallel]: [37, 99, 235, 195],
      [PaletteSlot.EdgeCrit]: [220, 38, 38, 230],
      [PaletteSlot.IconTint]: [37, 99, 235, 255],
      [PaletteSlot.TextPrimary]: [15, 23, 42, 255],
      [PaletteSlot.TextSecondary]: [71, 85, 105, 255],
      [PaletteSlot.HoverHalo]: [37, 99, 235, 255],
      [PaletteSlot.TextHalo]: [255, 255, 255, 235],
    },
  },
};

export function buildPaletteRgba(theme: ThemeName): Uint8Array {
  const buf = new Uint8Array(PALETTE_SIZE * 4);
  const def = THEMES[theme];
  for (const [slotStr, rgba] of Object.entries(def.entries)) {
    const idx = Number(slotStr) * 4;
    buf[idx] = rgba[0];
    buf[idx + 1] = rgba[1];
    buf[idx + 2] = rgba[2];
    buf[idx + 3] = rgba[3];
  }
  return buf;
}

export function slotCss(theme: ThemeName, slot: number): string {
  const rgba = THEMES[theme].entries[slot] ?? [255, 0, 255, 255];
  return `rgba(${rgba[0]},${rgba[1]},${rgba[2]},${(rgba[3] / 255).toFixed(3)})`;
}

export function getCanvasBg(theme: ThemeName): [number, number, number, number] {
  const c = THEMES[theme].entries[PaletteSlot.CanvasBg]!;
  return [c[0] / 255, c[1] / 255, c[2] / 255, 1];
}
