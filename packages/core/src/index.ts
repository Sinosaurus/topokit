export * from '../../../spec/topo-protocol';
export { EventBus } from './event-bus';
export { HistoryStack } from './history';
export {
  CommandVetoError,
  PluginHost,
  validateNodeTemplateBudget,
  type LocalTxHookContext,
  type PluginCommandDefinition,
  type PluginContextMenuContribution,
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
  edgeRecordToX6,
  fromX6JSON,
  isX6EdgeMetadata,
  nodeRecordToX6,
  normalizeX6Edge,
  normalizeX6Node,
  toX6JSON,
  type NormalizedX6EdgeResult,
  type NormalizedX6NodeResult,
  type X6CellMetadata,
  type X6EdgeEndpoint,
  type X6EdgeLabelMetadata,
  type X6EdgeMetadata,
  type X6GraphData,
  type X6NodeMetadata,
  type X6PortItem,
  type X6PortsConfig,
} from './x6-protocol';
export {
  createX6GraphMethods,
  type ConnectedEdgesOptions,
  type TopoCellRecord,
  type TopoX6GraphMethods,
} from './x6-graph-methods';
export {
  createX6CellProxy,
  createX6EdgeProxy,
  createX6NodeProxy,
  type X6CellProxy,
  type X6EdgeProxy,
  type X6NodeProxy,
} from './x6-cell-proxy';

export class NotImplementedError extends Error {
  constructor(symbol: string) {
    super(`[TDD-RED] ${symbol} is not implemented yet`);
    this.name = 'NotImplementedError';
  }
}
