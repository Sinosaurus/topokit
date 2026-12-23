import type { Disposable } from '../../../spec/topo-protocol';

type Handler<T> = (payload: T) => void;

export class EventBus<EventMap extends object> {
  private listeners = new Map<keyof EventMap, Set<Handler<unknown>>>();

  on<K extends keyof EventMap>(event: K, handler: Handler<EventMap[K]>): Disposable {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as Handler<unknown>);
    return {
      dispose: () => {
        set?.delete(handler as Handler<unknown>);
      },
    };
  }

  off<K extends keyof EventMap>(event: K, handler?: Handler<EventMap[K]>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    if (!handler) {
      this.listeners.delete(event);
      return;
    }
    set.delete(handler as Handler<unknown>);
  }

  once<K extends keyof EventMap>(event: K, handler: Handler<EventMap[K]>): Disposable {
    let sub: Disposable | null = null;
    const wrapped: Handler<EventMap[K]> = (payload) => {
      sub?.dispose();
      sub = null;
      handler(payload);
    };
    sub = this.on(event, wrapped);
    return sub;
  }

  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
