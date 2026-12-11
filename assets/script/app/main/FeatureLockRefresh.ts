/**
 * 「功能解锁锁态重算」的节拍规则（底栏 `MainTabsComposition` 与领地页 `MainPageComposition` 共用）。
 *
 * 触发源是领地派发的 `TerritoryViewEvent.Render`：一次交互（点格子、切章、收地）会连发好几次，
 * 每次都读一遍领地存档（localStorage）+ 重判整排入口太重，所以按 1 秒节流。
 *
 * 🔴 节流必须是**尾部**的，不能「窗口内直接丢弃」。
 * 从战斗回城时，本地存档渲染 → 服务端快照合并 → 结算落账（`markLevelsPassed`）会在 1 秒内
 * 连发 2~3 次 `Render`，而「刚通关的那一关」正是在**最后一次**里被 `MainPage` 落进存档的。
 * 丢掉那一拍，下一次 `Render` 要等到收地探索结算或其它交互 —— 表现就是
 * 「打赢 1-3 回到领地，商店还锁着；点开任务领完奖励关掉弹窗，它才解锁」。
 */

/** 两次重算的最小间隔（毫秒）：晚一秒解开玩家察觉不到。 */
export const FEATURE_LOCK_REFRESH_INTERVAL_MS = 1000;

export interface FeatureLockRefreshPlan {
    /** 这一拍立刻重算。 */
    readonly runNow: boolean;
    /** 窗口内 ⇒ 隔多少秒补一拍（0 表示不用补）。 */
    readonly trailingSeconds: number;
}

/**
 * 这一拍该立刻重算、还是排一次尾部补拍。
 *
 * `lastAt` 为 0（从没算过）⇒ 立刻算；窗口内 ⇒ 给出补拍延迟，由调用方用组件时钟排一次。
 */
export function planFeatureLockRefresh(
    now: number,
    lastAt: number,
    intervalMs: number = FEATURE_LOCK_REFRESH_INTERVAL_MS,
): FeatureLockRefreshPlan {
    const waitMs = lastAt + intervalMs - now;
    if (waitMs > 0) return { runNow: false, trailingSeconds: waitMs / 1000 };
    return { runNow: true, trailingSeconds: 0 };
}
