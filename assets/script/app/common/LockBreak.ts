/**
 * 「锁消失」的小演出：蓄力摇晃 → 撑开 → 淡出，给**功能解锁**那一拍用
 * （底栏页签 / 角色页导航 / 挑战页卡片）。
 *
 * 与卡牌详情的技能解锁（`CardDetailHexSlot.playUnlock`：锁碎成 7 片 + 白环）是同一套节奏，
 * 但**不铺碎片**：那边锁体 35×46 且独占一整格，碎片看得清；底栏锁只有 31×40、下面压着图标，
 * 碎成 7 片在这个尺寸上就是噪点。所以这里只保留「先摇后炸」的骨架，靠缩放 + 旋转 + 透明度收尾。
 *
 * 曲线在 `lockBreakAt` 这个纯函数里：宿主只负责在 `update` 里把 `player.update()` 叫一下，
 * 数值可以在 Node 里直接钉（见 `tests/lock-break.test.ts`）。
 */

import { Node, UIOpacity } from 'cc';

/** 整段时长（秒）。比技能解锁的 1.0s 短一半：底栏锁是顺手反馈，不该占住注意力。 */
export const LOCK_BREAK_SECONDS = 0.42;

/** 蓄力段占比：到这里为止只有摇晃，其后撑开并淡出（与 `LOCK_SHATTER_AT` 同节奏）。 */
export const LOCK_BREAK_SHATTER_AT = 0.34;

/** 摇晃幅度（度）与来回次数。 */
const SHAKE_DEGREES = 9;
const SHAKE_TURNS = 3;
/** 蓄力结束时的缩放（先撑一下再炸开）。 */
const CHARGE_SCALE_PEAK = 1.16;
/** 淡出结束时的缩放 —— 边放大边消失，读作「炸开」而不是「缩没了」。 */
const BURST_SCALE_PEAK = 1.44;
/** 淡出段的额外旋转（度）。 */
const BURST_SPIN_DEGREES = 26;

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return value > 0 ? (value >= 1 ? 1 : value) : 0;
}

/**
 * 进度（0~1）→ 锁的缩放 / 旋转角度 / 不透明度。
 *
 * 摇晃用「正弦 × 剩余量」衰减，`t = 1` 时角度恰好回到 0 —— 与淡出段衔接处不会跳一下。
 */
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

/**
 * 把一个「锁节点」按上面的曲线演一遍。
 *
 * 宿主侧三行（三个宿主完全一样，不各写一套状态机）：
 * ```ts
 * private readonly lockBreak = new LockBreakPlayer();
 * if (解锁这一拍) this.lockBreak.play(this.lockIcon);
 * update(): void { this.lockBreak.update(); }
 * ```
 *
 * 自己补 `UIOpacity`（prefab 的锁节点没挂），演完把锁节点 `active = false`。
 * 任何一步拿不到节点 / 组件都静默跳过 —— 这层只做表现，不许带崩页面。
 */
export class LockBreakPlayer {
    private lock: Node | null = null;
    private opacity: UIOpacity | null = null;
    /** 锁节点原本的透明度（演完还原，别把下一态演成半透明）。 */
    private baseOpacity = 255;
    /** 已演时长（秒）—— 由宿主 `dt` 累加，不在 `update` 里读墙钟（帧率 / 断点都不影响判据）。 */
    private elapsed = 0;
    private running = false;
    /** 上一帧的墙钟时刻：宿主没给 `dt` 时按差值兜底。 */
    private lastAt = 0;

    /** 是否正在演。 */
    get playing(): boolean { return this.running; }

    /** 起播。锁节点为空 / 已销毁 ⇒ 什么都不做。 */
    play(lock: Node | null | undefined): void {
        if (!lock || !lock.isValid) return;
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

    /**
     * 每帧推进（宿主 `update(dt)` 里调，是否在演由它自己判）。
     *
     * `dt` 缺省时退化成「按墙钟差值」—— 宿主忘了传也不会卡住，但**测试请显式传**，
     * 不然一帧只有几微秒，断言永远等不到结束。
     */
    update(dt?: number): void {
        if (!this.running) return;
        const lock = this.lock;
        if (!lock || !lock.isValid) {
            this.stop();
            return;
        }
        const now = performance.now();
        const step = Number.isFinite(dt) && (dt as number) > 0 ? (dt as number) : Math.max(0, (now - this.lastAt) / 1000);
        this.lastAt = now;
        this.elapsed += step;
        if (this.elapsed >= LOCK_BREAK_SECONDS) {
            this.stop();
            return;
        }
        this.applyAt(this.elapsed / LOCK_BREAK_SECONDS);
    }

    /** 收尾 / 中断：锁复位并藏起来（解锁了就不该再看见锁）。 */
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

    /** prefab 的锁节点没挂 `UIOpacity` ⇒ 运行时补一个；补不上就只演缩放 / 旋转。 */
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
