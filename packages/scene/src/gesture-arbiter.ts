import type { HitTarget, HitTargetKind, Point } from '@nova-cbb/topo-core';

export interface PointerInput {
  screen: Point;
  world: Point;
  button: 'primary' | 'secondary' | 'middle';
  pointerType?: 'mouse' | 'touch' | 'pen';
  modifiers: { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean };
  hit: HitTarget;
}

export interface BehaviorTrigger {
  buttons?: ReadonlyArray<'primary' | 'secondary' | 'middle'>;
  modifiers?: ReadonlyArray<'shift' | 'ctrl' | 'alt' | 'meta'>;
  targets?: ReadonlyArray<HitTargetKind>;
  allowReadonly?: boolean;
}

export interface GestureBehavior {
  readonly name: string;
  /** 数值越大优先级越高 */
  readonly priority: number;
  readonly trigger: BehaviorTrigger;
  onPointerDown(e: PointerInput): 'claim' | 'maybe' | 'ignore';
  onPointerMove?(e: PointerInput): void;
  onPointerUp?(e: PointerInput): void;
  onClick?(e: PointerInput): void;
  onCancel?(): void;
}

/**
 * 阶段 1 §6.5：高密度场景确定性手势仲裁器（零 DOM 依赖，支持 Node 单测）
 * - pointerdown 按 trigger 预过滤后按 priority 降序询问：首个 claim 立即独占，否则收集 maybe 竞争池；
 * - pointermove 超过拖拽阈值（鼠标 3 px / 触控 8 px）时，maybe 池最高优先级胜出，其余全部触发 onCancel；
 * - 未超过阈值即 pointerup 视为点击，通知最高优先级候选的 onClick。
 */
export class GestureArbiter {
  private behaviors: GestureBehavior[] = [];
  private activeWinner: GestureBehavior | null = null;
  private maybeCandidates: GestureBehavior[] = [];
  private downEvent: PointerInput | null = null;
  private readonly = false;

  setReadonly(ro: boolean): void {
    this.readonly = ro;
  }

  register(behavior: GestureBehavior): () => void {
    this.behaviors.push(behavior);
    this.behaviors.sort((a, b) => b.priority - a.priority);
    return () => {
      this.behaviors = this.behaviors.filter(b => b !== behavior);
    };
  }

  get activeBehaviorName(): string | null {
    return this.activeWinner?.name ?? null;
  }

  pointerDown(e: PointerInput): string | null {
    this.cancel();
    this.downEvent = e;
    const maybe: GestureBehavior[] = [];

    for (const b of this.behaviors) {
      if (!this.matchesTrigger(b.trigger, e)) continue;
      const verdict = b.onPointerDown(e);
      if (verdict === 'claim') {
        for (const loser of maybe) loser.onCancel?.();
        this.activeWinner = b;
        this.maybeCandidates = [];
        return b.name;
      }
      if (verdict === 'maybe') {
        maybe.push(b);
      }
    }

    this.maybeCandidates = maybe;
    return null;
  }

  pointerMove(e: PointerInput): string | null {
    if (this.activeWinner) {
      this.activeWinner.onPointerMove?.(e);
      return this.activeWinner.name;
    }

    if (!this.downEvent || this.maybeCandidates.length === 0) return null;

    const threshold = e.pointerType === 'touch' ? 8 : 3;
    const dist = Math.hypot(
      e.screen.x - this.downEvent.screen.x,
      e.screen.y - this.downEvent.screen.y
    );
    if (dist < threshold) return null;

    // 超过拖拽阈值：maybe 池最高优先级胜出，其余收到 onCancel
    const [winner, ...losers] = this.maybeCandidates;
    for (const loser of losers) loser.onCancel?.();
    this.maybeCandidates = [];
    this.activeWinner = winner ?? null;
    this.activeWinner?.onPointerMove?.(e);
    return this.activeWinner?.name ?? null;
  }

  pointerUp(e: PointerInput): void {
    if (this.activeWinner) {
      const winner = this.activeWinner;
      this.activeWinner = null;
      this.downEvent = null;
      winner.onPointerUp?.(e);
      return;
    }

    if (this.maybeCandidates.length > 0) {
      const [clickWinner, ...others] = this.maybeCandidates;
      for (const o of others) o.onCancel?.();
      clickWinner?.onClick?.(e);
    }
    this.maybeCandidates = [];
    this.downEvent = null;
  }

  cancel(): void {
    if (this.activeWinner) {
      this.activeWinner.onCancel?.();
      this.activeWinner = null;
    }
    for (const m of this.maybeCandidates) m.onCancel?.();
    this.maybeCandidates = [];
    this.downEvent = null;
  }

  private matchesTrigger(t: BehaviorTrigger, e: PointerInput): boolean {
    if (this.readonly && !t.allowReadonly) return false;
    if (t.buttons && !t.buttons.includes(e.button)) return false;
    if (t.targets && !t.targets.includes(e.hit.kind)) return false;
    if (t.modifiers) {
      for (const mod of t.modifiers) {
        if (!e.modifiers[mod]) return false;
      }
    }
    return true;
  }
}
