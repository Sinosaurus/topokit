export interface LruCache<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  clear(): void;
  readonly size: number;
}

/** 轻量真 LRU 缓存：基于 Map 插入序，避免超限 .clear() 引发缓存雪崩抖动 */
export function createLruCache<K, V>(maxSize: number): LruCache<K, V> {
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
        map.delete(key);
      } else if (map.size >= maxSize) {
        const oldestKey = map.keys().next().value;
        if (oldestKey !== undefined) map.delete(oldestKey);
      }
      map.set(key, value);
    },
    clear(): void {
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

const BADGE_IMAGE_CACHE = createLruCache<string, CanvasImageCacheEntry>(256);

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
