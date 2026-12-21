export const FEATURE_LOCK_REFRESH_INTERVAL_MS = 1000;

export interface FeatureLockRefreshPlan {
    readonly runNow: boolean;
    readonly trailingSeconds: number;
}

export function planFeatureLockRefresh(
    now: number,
    lastAt: number,
    intervalMs: number = FEATURE_LOCK_REFRESH_INTERVAL_MS,
): FeatureLockRefreshPlan {
    const waitMs = lastAt + intervalMs - now;
    if (waitMs > 0) return { runNow: false, trailingSeconds: waitMs / 1000 };
    return { runNow: true, trailingSeconds: 0 };
}
