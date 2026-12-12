export * from '../../../spec/topo-protocol';
export { EventBus } from './event-bus';
export { HistoryStack } from './history';
export {
  PluginHost,
  validateNodeTemplateBudget,
  type PluginRegistration,
  type PluginSetupContext,
  type TopoPluginDefinition,
} from './plugin-host';
export {
  createTopoEngine,
  type CreateEngineOptions,
  type DomainPackDefinition,
  type TopoEngineInstance,
} from './engine';
export { clonePlain, createTransactionEngine, type TransactionEngine, type TransactionRunContext } from './transaction';
export { assertSafeRegex, evaluateFilterExpr, validateDocumentSemantic, type SemanticValidationResult } from './validation';
export { computeZoneProjection, readAttrPath, resolveZoneOverlapsVpsc, type ZonePushResult } from './zone';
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
export { migrateDocument, verifyDocumentRoundTrip, type MigrationResult } from './migration';
export {
  compressDocumentGzip,
  decompressDocumentGzip,
  deserializeDocument,
  serializeDocumentCanonical,
  supportsGzipStream,
} from './io';

export class NotImplementedError extends Error {
  constructor(symbol: string) {
    super(`[TDD-RED] ${symbol} is not implemented yet`);
    this.name = 'NotImplementedError';
  }
}
