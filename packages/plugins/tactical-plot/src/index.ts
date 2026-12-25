export {
  createTacticalPlotId,
  DEFAULT_TACTICAL_PLOT_EXTENSION_KEY,
  getDefaultTacticalLabel,
  resolveTacticalFactionTheme,
  TACTICAL_FACTION_PALETTE,
  TACTICAL_PLOT_PLUGIN_NAME,
  type TacticalFaction,
  type TacticalFactionTheme,
  type TacticalLabelResolver,
  type TacticalMarkerIcon,
  type TacticalPlotDblClickPayload,
  type TacticalPlotDraft,
  type TacticalPlotHit,
  type TacticalPlotItem,
  type TacticalPlotKind,
  type TacticalPlotStyle,
  type TacticalPlotTool,
} from './types';
export {
  computeAttackArrowControlPoint,
  distToSegment,
  evalQuadBezier,
  evalQuadBezierTangent,
  getTacticalPlotBounds,
  getTacticalPlotHandles,
  getTacticalPlotsWorldBounds,
  hitTestTacticalPlots,
  translateTacticalPlot,
  updateTacticalPlotHandle,
  type HitTestTacticalPlotsOptions,
} from './geometry';
export {
  colorWithAlpha,
  renderTacticalPlots,
  renderTacticalPlotsToSvg,
  type RenderTacticalPlotsArgs,
  type TacticalCanvas2DLike,
} from './render';
export {
  cloneTacticalPlots,
  createTacticalPlotController,
  deserializeTacticalPlotsFromDoc,
  serializeTacticalPlotsToAttrValue,
  type TacticalPlotControllerDeps,
} from './controller';
export {
  createTacticalPlotPlugin,
  type TacticalPlotPluginApi,
  type TacticalPlotPluginOptions,
  type TacticalPlotPluginStateSnapshot,
} from './plugin';
