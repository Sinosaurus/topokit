export interface LruCache<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  clear(): void;
  readonly size: number;
}

/** 主动缩减离屏 Canvas 显存/后备缓冲，避免大量精灵被淘汰后等待 GC 回收 */
export function disposeOffscreenCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 1;
  canvas.height = 1;
}

/** 轻量真 LRU 缓存：基于 Map 插入序，避免超限 .clear() 引发缓存雪崩抖动 */
export function createLruCache<K, V>(maxSize: number, onEvict?: (value: V) => void): LruCache<K, V> {
  const map = new Map<K, V>();
  return {
    get(key: K): V | undefined {
      const val = map.get(key);
      if (val === undefined) return undefined;
      map.delete(key);
      map.set(key, val);
      return val;
    },
    set(key: K, value: V): void {
      if (map.has(key)) {
        const prev = map.get(key);
        map.delete(key);
        if (onEvict && prev !== undefined && prev !== value) onEvict(prev);
      } else if (map.size >= maxSize) {
        const oldestKey = map.keys().next().value;
        if (oldestKey !== undefined) {
          const prev = map.get(oldestKey);
          map.delete(oldestKey);
          if (onEvict && prev !== undefined) onEvict(prev);
        }
      }
      map.set(key, value);
    },
    clear(): void {
      if (onEvict) {
        for (const val of map.values()) onEvict(val);
      }
      map.clear();
    },
    get size(): number {
      return map.size;
    },
  };
}

export interface CanvasImageCacheEntry {
  status: 'loading' | 'loaded' | 'error';
  img: HTMLImageElement;
  listeners: Set<() => void>;
}

const BADGE_IMAGE_CACHE = createLruCache<string, CanvasImageCacheEntry>(256, (entry) => {
  entry.listeners.clear();
});

export function clearCanvasImageCache(): void {
  BADGE_IMAGE_CACHE.clear();
}

export function getOrLoadCanvasImage(src: string, onLoaded?: () => void): CanvasImageCacheEntry | null {
  if (!src || typeof Image === 'undefined') return null;
  let entry = BADGE_IMAGE_CACHE.get(src);
  if (!entry) {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    const listeners = new Set<() => void>();
    entry = { status: 'loading', img, listeners };
    BADGE_IMAGE_CACHE.set(src, entry);
    img.onload = () => {
      entry!.status = 'loaded';
      const cbs = Array.from(entry!.listeners);
      entry!.listeners.clear();
      for (const cb of cbs) cb();
    };
    img.onerror = () => {
      entry!.status = 'error';
      entry!.listeners.clear();
    };
    img.src = src;
  }
  if (entry.status === 'loading' && onLoaded) {
    entry.listeners.add(onLoaded);
  }
  return entry;
}
