export type TelemetryMetricName = 'frameMs' | 'hitTestMs' | 'layoutMs' | 'exportMs';

export interface MetricQuantileSummary {
  count: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  mean: number;
}

export interface PerfWarningPayload {
  kind: 'frame-budget' | 'hit-test-budget' | 'memory-watermark' | 'context-lost';
  value: number;
  threshold: number;
  message: string;
}

export interface TelemetrySnapshot {
  metrics: Record<TelemetryMetricName, MetricQuantileSummary>;
  counters: {
    contextLostCount: number;
    backendFallbackCount: number;
    warningCount: number;
  };
  lastMemoryBytes: number;
}

export interface TelemetryOptions {
  /** 每个指标环形窗口采样容量（默认 256） */
  windowSize?: number;
  /** 单帧告警阈值（默认 33.3 ms，即 < 30fps） */
  frameWarnMs?: number;
  /** 单次拾取告警阈值（默认 2.0 ms） */
  hitTestWarnMs?: number;
  /** 内存水位告警阈值（默认 280 MB，低于 350 MB SLA 硬红线） */
  memoryWarnBytes?: number;
  onWarning?: (warning: PerfWarningPayload) => void;
}

class RingMetricBuffer {
  private readonly buf: Float64Array;
  private cursor = 0;
  private filled = 0;
  private totalCount = 0;

  constructor(capacity: number) {
    this.buf = new Float64Array(Math.max(16, capacity));
  }

  push(val: number): void {
    if (!Number.isFinite(val) || val < 0) return;
    this.buf[this.cursor] = val;
    this.cursor = (this.cursor + 1) % this.buf.length;
    if (this.filled < this.buf.length) this.filled += 1;
    this.totalCount += 1;
  }

  summarize(): MetricQuantileSummary {
    if (this.filled === 0) {
      return { count: 0, p50: 0, p95: 0, p99: 0, max: 0, mean: 0 };
    }
    const slice = Array.from(this.buf.subarray(0, this.filled)).sort((a, b) => a - b);
    const pick = (q: number) => {
      const idx = Math.min(slice.length - 1, Math.max(0, Math.ceil(q * slice.length) - 1));
      return Math.round((slice[idx] ?? 0) * 1000) / 1000;
    };
    const sum = slice.reduce((acc, v) => acc + v, 0);
    return {
      count: this.totalCount,
      p50: pick(0.5),
      p95: pick(0.95),
      p99: pick(0.99),
      max: Math.round((slice[slice.length - 1] ?? 0) * 1000) / 1000,
      mean: Math.round((sum / slice.length) * 1000) / 1000,
    };
  }

  clear(): void {
    this.cursor = 0;
    this.filled = 0;
    this.totalCount = 0;
  }
}

/**
 * 阶段 4 §2.3：零 DOM 可观测性遥测采集器（帧耗时 / 拾取 / 布局 / 导出分位统计与内存水位告警）
 */
export class TelemetryCollector {
  private readonly buffers: Record<TelemetryMetricName, RingMetricBuffer>;
  private readonly frameWarnMs: number;
  private readonly hitTestWarnMs: number;
  private readonly memoryWarnBytes: number;
  private readonly onWarning?: (warning: PerfWarningPayload) => void;

  private contextLostCount = 0;
  private backendFallbackCount = 0;
  private warningCount = 0;
  private lastMemoryBytes = 0;

  constructor(opts?: TelemetryOptions) {
    const cap = opts?.windowSize ?? 256;
    this.buffers = {
      frameMs: new RingMetricBuffer(cap),
      hitTestMs: new RingMetricBuffer(cap),
      layoutMs: new RingMetricBuffer(cap),
      exportMs: new RingMetricBuffer(cap),
    };
    this.frameWarnMs = opts?.frameWarnMs ?? 33.3;
    this.hitTestWarnMs = opts?.hitTestWarnMs ?? 2.0;
    this.memoryWarnBytes = opts?.memoryWarnBytes ?? 280 * 1024 * 1024;
    this.onWarning = opts?.onWarning;
  }

  record(metric: TelemetryMetricName, durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    this.buffers[metric].push(durationMs);
    if (metric === 'frameMs' && durationMs > this.frameWarnMs) {
      this.emitWarning({
        kind: 'frame-budget',
        value: durationMs,
        threshold: this.frameWarnMs,
        message: `Frame time ${durationMs.toFixed(2)}ms exceeded ${this.frameWarnMs}ms budget`,
      });
    } else if (metric === 'hitTestMs' && durationMs > this.hitTestWarnMs) {
      this.emitWarning({
        kind: 'hit-test-budget',
        value: durationMs,
        threshold: this.hitTestWarnMs,
        message: `Hit-test time ${durationMs.toFixed(2)}ms exceeded ${this.hitTestWarnMs}ms budget`,
      });
    }
  }

  recordContextLost(): void {
    this.contextLostCount += 1;
    this.emitWarning({
      kind: 'context-lost',
      value: this.contextLostCount,
      threshold: 1,
      message: `GPU context lost (count=${this.contextLostCount})`,
    });
  }

  recordBackendFallback(): void {
    this.backendFallbackCount += 1;
  }

  checkMemoryWatermark(approxBytes: number): boolean {
    this.lastMemoryBytes = approxBytes;
    if (approxBytes > this.memoryWarnBytes) {
      this.emitWarning({
        kind: 'memory-watermark',
        value: approxBytes,
        threshold: this.memoryWarnBytes,
        message: `Memory usage ${approxBytes} bytes exceeded watermark ${this.memoryWarnBytes}`,
      });
      return true;
    }
    return false;
  }

  snapshot(): TelemetrySnapshot {
    return {
      metrics: {
        frameMs: this.buffers.frameMs.summarize(),
        hitTestMs: this.buffers.hitTestMs.summarize(),
        layoutMs: this.buffers.layoutMs.summarize(),
        exportMs: this.buffers.exportMs.summarize(),
      },
      counters: {
        contextLostCount: this.contextLostCount,
        backendFallbackCount: this.backendFallbackCount,
        warningCount: this.warningCount,
      },
      lastMemoryBytes: this.lastMemoryBytes,
    };
  }

  reset(): void {
    for (const buf of Object.values(this.buffers)) buf.clear();
    this.contextLostCount = 0;
    this.backendFallbackCount = 0;
    this.warningCount = 0;
    this.lastMemoryBytes = 0;
  }

  private emitWarning(w: PerfWarningPayload): void {
    this.warningCount += 1;
    this.onWarning?.(w);
  }
}
