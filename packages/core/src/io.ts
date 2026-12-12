import type { TopoDocument } from '../../../spec/topo-protocol';

interface WebTextEncoderLike {
  encode(input: string): Uint8Array;
}

interface WebTextDecoderLike {
  decode(input: Uint8Array): string;
}

interface ByteStreamReaderLike {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
}

interface ByteStreamWriterLike {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

interface TransformByteStreamLike {
  readable: { getReader(): ByteStreamReaderLike };
  writable: { getWriter(): ByteStreamWriterLike };
}

interface IoRuntimeHost {
  TextEncoder?: new () => WebTextEncoderLike;
  TextDecoder?: new () => WebTextDecoderLike;
  CompressionStream?: new (format: 'gzip' | 'deflate' | 'deflate-raw') => TransformByteStreamLike;
  DecompressionStream?: new (format: 'gzip' | 'deflate' | 'deflate-raw') => TransformByteStreamLike;
}

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalizeValue);
  const src = value as Record<string, unknown>;
  const keys = Object.keys(src).sort();
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const v = src[k];
    if (v !== undefined) {
      out[k] = canonicalizeValue(v);
    }
  }
  return out;
}

/**
 * 阶段 4 §2.1：规范化 JSON 序列化（稳定键序，便于差异比对与持久化往返幂等校验）
 */
export function serializeDocumentCanonical(
  doc: TopoDocument,
  options?: { pretty?: boolean }
): string {
  const canonical = canonicalizeValue(doc);
  return options?.pretty ? JSON.stringify(canonical, null, 2) : JSON.stringify(canonical);
}

/**
 * 反序列化拓扑文档 JSON 字符串
 */
export function deserializeDocument(raw: string): TopoDocument {
  const parsed = JSON.parse(raw) as Partial<TopoDocument>;
  if (!parsed || typeof parsed !== 'object' || typeof parsed.protocolVersion !== 'string') {
    throw new Error('E_SCHEMA: invalid topology payload (missing protocolVersion)');
  }
  return parsed as TopoDocument;
}

export function supportsGzipStream(): boolean {
  const host = globalThis as unknown as IoRuntimeHost;
  return (
    typeof host.CompressionStream === 'function' &&
    typeof host.DecompressionStream === 'function' &&
    typeof host.TextEncoder === 'function' &&
    typeof host.TextDecoder === 'function'
  );
}

async function pumpTransformStream(
  stream: TransformByteStreamLike,
  input: Uint8Array
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const writePromise = (async () => {
    await writer.write(input);
    await writer.close();
  })();

  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      totalLen += value.byteLength;
    }
  }
  await writePromise;

  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

/**
 * 阶段 4 §2.1：使用浏览器/运行时原生 CompressionStream('gzip') 异步压缩文档（零第三方压缩依赖）
 */
export async function compressDocumentGzip(doc: TopoDocument): Promise<Uint8Array> {
  const host = globalThis as unknown as IoRuntimeHost;
  if (typeof host.CompressionStream !== 'function' || typeof host.TextEncoder !== 'function') {
    throw new Error('E_UNSUPPORTED: CompressionStream(gzip) is not available in current runtime');
  }
  const json = serializeDocumentCanonical(doc);
  const rawBytes = new host.TextEncoder().encode(json);
  const cs = new host.CompressionStream('gzip');
  return pumpTransformStream(cs, rawBytes);
}

/**
 * 阶段 4 §2.1：使用原生 DecompressionStream('gzip') 异步解压并还原 TopoDocument
 */
export async function decompressDocumentGzip(compressed: Uint8Array): Promise<TopoDocument> {
  const host = globalThis as unknown as IoRuntimeHost;
  if (typeof host.DecompressionStream !== 'function' || typeof host.TextDecoder !== 'function') {
    throw new Error('E_UNSUPPORTED: DecompressionStream(gzip) is not available in current runtime');
  }
  const ds = new host.DecompressionStream('gzip');
  const rawBytes = await pumpTransformStream(ds, compressed);
  const json = new host.TextDecoder().decode(rawBytes);
  return deserializeDocument(json);
}
