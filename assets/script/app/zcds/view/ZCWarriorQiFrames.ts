import type { SpriteFrame } from 'cc';

/**
 * 「战士通用剑气」12 帧序列帧的**持有者**。
 * 与 `ZCIceSlamFrames` 同一套口径：这条特效走战斗事件池（`ZCCombatEffectView` 会被池化复用），
 * 把 12 张帧塞进每个 View 实例既浪费又难同步；全局只有这一套帧，加载完一次性写进来。
 * 🔴 空数组 = 还没到货 ⇒ 视图**静默不画**，不要退回 prefab 里那格占位帧：
 * 一张不动的剑气比没有更让人以为技能卡住了。
 */
let frames: readonly SpriteFrame[] = [];

export function setZCWarriorQiFrames(next: readonly SpriteFrame[] | null | undefined): void {
    frames = next && next.length ? next : [];
}

/** 已加载的帧（按目录名排序，`070-1-Skill_1_23` → `_34`）。*/
export function zcWarriorQiFrames(): readonly SpriteFrame[] {
    return frames;
}

/** 取第 `index` 帧；越界夹到首尾，拿不到返回 null（调用方据此关掉 sprite）。*/
export function zcWarriorQiFrameAt(index: number): SpriteFrame | null {
    if (!frames.length) return null;
    const clamped = Math.max(0, Math.min(frames.length - 1, Math.round(index)));
    return frames[clamped] ?? null;
}
