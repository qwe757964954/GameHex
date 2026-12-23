import { Node, UIOpacity } from 'cc';

export const LOCK_BREAK_SECONDS = 0.42;

export const LOCK_BREAK_SHATTER_AT = 0.34;

const SHAKE_DEGREES = 9;
const SHAKE_TURNS = 3;
const CHARGE_SCALE_PEAK = 1.16;
const BURST_SCALE_PEAK = 1.44;
const BURST_SPIN_DEGREES = 26;

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return value > 0 ? (value >= 1 ? 1 : value) : 0;
}

export function lockBreakAt(progress: number): { scale: number; degrees: number; alpha: number } {
    const p = clamp01(progress);
    if (p < LOCK_BREAK_SHATTER_AT) {
        const t = p / LOCK_BREAK_SHATTER_AT;
        const degrees = Math.sin(t * Math.PI * 2 * SHAKE_TURNS) * (1 - t) * SHAKE_DEGREES;
        return { scale: 1 + (CHARGE_SCALE_PEAK - 1) * t, degrees, alpha: 1 };
    }
    const t = (p - LOCK_BREAK_SHATTER_AT) / (1 - LOCK_BREAK_SHATTER_AT);
    const eased = 1 - (1 - t) * (1 - t);
    return {
        scale: CHARGE_SCALE_PEAK + (BURST_SCALE_PEAK - CHARGE_SCALE_PEAK) * eased,
        degrees: BURST_SPIN_DEGREES * eased,
        alpha: 1 - eased,
    };
}

export class LockBreakPlayer {
    private lock: Node | null = null;
    private opacity: UIOpacity | null = null;
    private baseOpacity = 255;
    private elapsed = 0;
    private running = false;
    private lastAt = 0;

    get playing(): boolean { return this.running; }

    play(lock: Node | null | undefined): void {
        if (!lock || !lock.isValid) return;
        // 同一条锁已在播（底栏锁态重算重复 setEnabled(true)）：不重置进度，别让抖动忽停忽起。
        if (this.running && this.lock === lock) return;
        this.stop();
        this.lock = lock;
        this.opacity = this.resolveOpacity(lock);
        this.baseOpacity = this.opacity ? this.opacity.opacity : 255;
        lock.active = true;
        this.elapsed = 0;
        this.lastAt = performance.now();
        this.running = true;
        this.applyAt(0);
    }

    update(dt?: number): void {
        if (!this.running) return;
        const lock = this.lock;
        if (!lock || !lock.isValid) {
            this.stop();
            return;
        }
        const now = performance.now();
        const hasDt = typeof dt === 'number' && Number.isFinite(dt);
        const step = hasDt ? Math.max(0, dt) : Math.max(0, (now - this.lastAt) / 1000);
        this.lastAt = now;
        this.elapsed += step;
        if (this.elapsed >= LOCK_BREAK_SECONDS) {
            this.stop();
            return;
        }
        this.applyAt(this.elapsed / LOCK_BREAK_SECONDS);
    }

    stop(): void {
        const lock = this.lock;
        this.running = false;
        this.elapsed = 0;
        this.lock = null;
        if (!lock || !lock.isValid) return;
        lock.active = false;
        lock.setScale(1, 1, 1);
        lock.angle = 0;
        if (this.opacity?.isValid) this.opacity.opacity = this.baseOpacity;
    }

    private applyAt(progress: number): void {
        const lock = this.lock;
        if (!lock || !lock.isValid) return;
        const value = lockBreakAt(progress);
        lock.setScale(value.scale, value.scale, 1);
        lock.angle = value.degrees;
        if (this.opacity?.isValid) this.opacity.opacity = Math.round(this.baseOpacity * value.alpha);
    }

    private resolveOpacity(lock: Node): UIOpacity | null {
        const existing = lock.getComponent(UIOpacity);
        if (existing) return existing;
        try {
            return lock.addComponent(UIOpacity);
        } catch {
            return null;
        }
    }
}
