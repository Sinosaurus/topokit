import type { ElementId, LayoutAlgorithmName, TelemetrySnapshot, ZoneInstance } from '@nova-cbb/topo-core';
import type { TiledPngExportResult } from '@nova-cbb/topo-export-png';
import type { ActiveRenderBackend, RendererPreference } from '@nova-cbb/topo-vue';
import type { UiIconName } from './UiIcon.vue';

export type UiEdgeStyle = 'auto-curve' | 'straight' | 'orthogonal' | 'sharp-polyline';
export type ToolbarMenuId = 'layout' | 'edit' | 'analyze' | 'export' | 'settings';

export type ContextMenuKind = 'node' | 'edge' | 'group' | 'canvas';

export interface ContextMenuGroupOption {
  id: ElementId;
  label: string;
}

export interface ContextMenuState {
  visible: boolean;
  kind: ContextMenuKind;
  targetId: ElementId | null;
  targetLabel: string;
  clientX: number;
  clientY: number;
  worldX: number;
  worldY: number;
  selectedNodeCount: number;
  isPinned: boolean;
  hasGroup: boolean;
  isGroupCollapsed: boolean;
  hasParentGroup: boolean;
  edgeMode: string;
  edgeAnchorMode: 'edge' | 'center';
  isFlowHighlighted: boolean;
  isFixedLod: boolean;
  snapToGrid: boolean;
  canUndo: boolean;
  canRedo: boolean;
  readonly: boolean;
  hiddenCount: number;
  availableGroups: ContextMenuGroupOption[];
  pluginItems?: Array<{ id: string; label: string; icon?: UiIconName; disabled?: boolean }>;
}

export interface ContextMenuActionPayload {
  action: string;
  value?: string | number;
}

export interface CommandPaletteItem {
  id: string;
  label: string;
  source: 'plugin' | 'workbench';
  shortcut?: string;
  hint?: string;
}

export interface TopoViewExposed {
  activeBackend?: ActiveRenderBackend;
  fitView?: (opts?: { animate?: boolean; durationMs?: number }) => void;
  focusNode?: (id: ElementId, zoom?: number, opts?: { animate?: boolean; durationMs?: number }) => void;
  setCamera?: (next: { tx?: number; ty?: number; zoom?: number }) => void;
  zoomToCenter?: (targetZoom: number) => void;
  setRenderer?: (pref: RendererPreference) => void;
  readonly drillDownGroupId?: ElementId | null;
  drillDownGroup?: (groupId: ElementId | null) => void;
  exitDrillDown?: () => void;
  setElementsVisible?: (ids: readonly ElementId[], visible: boolean) => void;
  hideElements?: (ids: readonly ElementId[]) => void;
  showElements?: (ids: readonly ElementId[]) => void;
  showAllElements?: () => void;
  getHiddenElementIds?: () => { nodes: ElementId[]; groups: ElementId[] };
  openContextMenuAt?: (clientX: number, clientY: number) => void;
  getSceneMetrics?: () => {
    canvasWidth: number;
    canvasHeight: number;
    camera: { tx: number; ty: number; zoom: number };
    positions: Record<string, [number, number]>;
    zones: ZoneInstance[];
  } | null;
  worldToScreen?: (worldPt: { x: number; y: number }) => { x: number; y: number };
  getTelemetrySnapshot?: () => TelemetrySnapshot;
  captureRgbaSnapshot?: () => { width: number; height: number; rgba: Uint8Array } | null;
  exportFullGraphPng?: (opts?: {
    scale?: number;
    padding?: number;
    bandHeight?: number;
    maxTileWidth?: number;
    watermark?: string;
  }) => Promise<TiledPngExportResult | null>;
}

export const LAYOUT_OPTIONS: Array<{ value: LayoutAlgorithmName; label: string }> = [
  { value: 'dagre', label: '分层布局 (自顶向下)' },
  { value: 'elk-layered', label: '分层布局 (自左向右)' },
  { value: 'force', label: '力导向布局' },
  { value: 'concentric', label: '同心圆布局 (按度数)' },
  { value: 'radial', label: '辐射树布局' },
  { value: 'circular', label: '环形布局' },
  { value: 'grid', label: '网格布局' },
];
