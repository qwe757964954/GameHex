import type { SpriteFrame } from 'cc';

/**
 * 「冰山陨落」序列帧的**持有者**（2026-11-27 第 62 批）。
 *
 * 为什么不像 HUD 水浪那样挂在组件上：这条特效走的是战斗事件池（`ZCCombatEffectView`
 * 会被池化复用、每个 prefab 一份），把 25 张帧塞进每个 View 实例既浪费又难同步。
 * 全局只有这一套帧，加载完一次性写进来，视图按路径取即可。
 *
 * 🔴 空数组 = 还没到货 ⇒ 视图**静默不画**，不要退回 prefab 里那格占位首帧：
 * 一张不动的冰山比没有更让人以为技能卡住了。
 */
let frames: readonly SpriteFrame[] = [];

export function setZCIceSlamFrames(next: readonly SpriteFrame[] | null | undefined): void {
    frames = next && next.length ? next : [];
}

/** 已加载的帧（按目录名排序，`197_00` → `197_28`）。*/
export function zcIceSlamFrames(): readonly SpriteFrame[] {
    return frames;
}

/** 取第 `index` 帧；越界夹到首尾，拿不到返回 null（调用方据此关掉 sprite）。*/
export function zcIceSlamFrameAt(index: number): SpriteFrame | null {
    if (!frames.length) return null;
    const clamped = Math.max(0, Math.min(frames.length - 1, Math.round(index)));
    return frames[clamped] ?? null;
}
