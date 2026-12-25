export * from '../../../spec/topo-protocol';
export { EventBus } from './event-bus';
export { HistoryStack, nextHistoryActionSeq } from './history';
export {
  CommandVetoError,
  PluginHost,
  validateNodeTemplateBudget,
  type CustomPrimitiveEvalPayload,
  type LocalTxHookContext,
  type PluginCanvasKeyEvent,
  type PluginCanvasPointerEvent,
  type PluginCanvasRenderContext,
  type PluginCanvasToolDefinition,
  type PluginCanvasToolHost,
  type PluginCommandDefinition,
  type PluginContextMenuContribution,
  type PluginCustomPrimitiveDefinition,
  type PluginIconDefinition,
  type PluginLayoutRunner,
  type PluginLocalTxHook,
  type PluginMenuRuntimeContext,
  type PluginMenuTargetKind,
  type PluginRegistration,
  type PluginRenderFrameContext,
  type PluginRenderLayerDefinition,
  type PluginRenderStage,
  type PluginSetupContext,
  type PluginValidationIssue,
  type PluginValidatorFn,
  type TopoPluginDefinition,
} from './plugin-host';
export {
  applyBindingTransform,
  formatNumberDeclarative,
  interpolateTemplateString,
  readBindingTargetPath,
  type BindingEvalTarget,
  type BindingMapperFn,
} from './binding-operators';
export {
  composeVisualLenses,
  createHighlightLens,
  EMPTY_COMPOSED_LENS_STATE,
  RuntimeLensManager,
  type ComposedLensState,
  type ResolvedLensBadge,
  type ResolvedLensEdgeFlow,
} from './lens';
export {
  createTopoEngine,
  type CreateEngineOptions,
  type DomainPackDefinition,
  type TopoEngineInstance,
} from './engine';
export { clonePlain, createTransactionEngine, type TransactionEngine, type TransactionRunContext } from './transaction';
export {
  assertSafeRegex,
  evaluateFilterExpr,
  validateDocumentSemantic,
  type FilterEvalContext,
  type FilterPredicateLookup,
  type PluginFilterPredicateFn,
  type SemanticValidationResult,
} from './validation';
export {
  computeEffectiveHiddenSets,
  computeZoneProjection,
  readAttrPath,
  resolveZoneOverlapsVpsc,
  type PluginZoneResolverFn,
  type PluginZoneResolverResult,
  type ZoneProjectionOptions,
  type ZonePushResult,
} from './zone';
export {
  normalizeGroupForest,
  planDropIntoGroup,
  projectVisibleGraph,
  stepGroupZoomState,
  type GroupZoomStepInput,
  type NormalizedGroupForest,
  type VisibleProjection,
} from './group';
export { contrastRatioHex, resolveElementStyle, resolveTheme, type ResolvedElementStyle } from './theme';
export {
  createI18nProvider,
  EN_US_MESSAGES,
  ZH_CN_MESSAGES,
  type BuiltinLocaleId,
  type I18nProvider,
  type LocaleDictionary,
  type TopoMessageKey,
} from './i18n';
export {
  TelemetryCollector,
  type MetricQuantileSummary,
  type PerfWarningPayload,
  type TelemetryMetricName,
  type TelemetryOptions,
  type TelemetrySnapshot,
} from './telemetry';
export {
  LiveMetricsChannel,
  type LiveMetricsChangeEvent,
  type LiveMetricsListener,
  type LiveMetricsPatch,
} from './live-metrics';
export {
  createTopologyDiffPlugin,
  diffDocuments,
  type DiffDocumentsOptions,
  type DiffStatus,
  type ElementDiffEntry,
  type TopologyDiffPluginApi,
  type TopologyDiffResult,
  type TopologyDiffSummary,
} from './diff';
export { migrateDocument, verifyDocumentRoundTrip, type MigrationResult } from './migration';
export {
  compressDocumentGzip,
  decompressDocumentGzip,
  deserializeDocument,
  serializeDocumentCanonical,
  supportsGzipStream,
} from './io';
export {
  computeAlignedPositions,
  computeDistributedPositions,
  DEFAULT_ALIGN_NODE_SIZE,
  type AlignableItem,
} from './align';
export {
  defaultTopoClipboard,
  TOPO_CLIPBOARD_STORAGE_KEY,
  TopoClipboard,
  type TopoClipboardEngineLike,
  type TopoClipboardPasteOptions,
  type TopoClipboardPasteResult,
  type TopoClipboardPayload,
  type TopoClipboardStorage,
} from './clipboard';
export class NotImplementedError extends Error {
  constructor(symbol: string) {
    super(`[TDD-RED] ${symbol} is not implemented yet`);
    this.name = 'NotImplementedError';
  }
}
