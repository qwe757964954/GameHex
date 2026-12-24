
import { easing } from 'cc';
import { isTerritoryWalletResId } from './TerritoryResourceGain';


export function isTerritoryHeroRewardResId(resId: unknown): boolean {
    const id = Number(resId);
    return Number.isFinite(id) && id > 0 && !isTerritoryWalletResId(id);
}

export function collectTerritoryHeroRewards<T extends { readonly resId: number; readonly amount: number }>(
    rewards: readonly T[],
): T[] {
    const picked: T[] = [];
    for (const reward of rewards ?? []) {
        if (!reward || !isTerritoryHeroRewardResId(reward.resId)) continue;
        if (!Number.isFinite(Number(reward.amount)) || Number(reward.amount) <= 0) continue;
        picked.push(reward);
    }
    return picked;
}


export const TERRITORY_HERO_FLIGHT_MAX_COUNT = 8;

export const TERRITORY_HERO_FLIGHT_MIN_COUNT = 2;

export const TERRITORY_HERO_FLIGHT_SECONDS = 0.62;

export const TERRITORY_HERO_FLIGHT_STAGGER = 0.055;

/**
 * 关卡首通奖励（空格展示的图标）通过后飞向底栏角色 icon 的固定速度（设计像素/秒）。
 * 单枚时长 = 起点→终点直线距离 ÷ 320，沿直线匀速前进（2026-12-24 用户口径「粒子以 320px 速度飞向角色 icon」）。
 */
export const TERRITORY_STAGE_REWARD_FLIGHT_SPEED_PX = 320;

const TERRITORY_HERO_FLIGHT_ARC_RATIO = 0.42;

export function territoryHeroFlightCountOf(entryCount: number): number {
    const kinds = Math.max(1, Math.floor(Number(entryCount) || 1));
    return Math.max(TERRITORY_HERO_FLIGHT_MIN_COUNT, Math.min(TERRITORY_HERO_FLIGHT_MAX_COUNT, kinds * 2));
}

/** 两点直线距离（设计像素）；脏值按 0 处理。 */
export function territoryHeroFlightDistance(
    from: { readonly x: number; readonly y: number },
    to: { readonly x: number; readonly y: number },
): number {
    const dx = Number(to?.x) - Number(from?.x);
    const dy = Number(to?.y) - Number(from?.y);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0;
    return Math.sqrt(dx * dx + dy * dy);
}

/** 按速度算单枚飞行时长（秒）；距离或速度非法时回退旧固定时长 0.62s。 */
export function territoryHeroFlightSecondsAtSpeed(
    distance: number,
    speedPx: number = TERRITORY_STAGE_REWARD_FLIGHT_SPEED_PX,
): number {
    const gap = Number(distance);
    const speed = Number(speedPx);
    if (!Number.isFinite(gap) || gap <= 0 || !Number.isFinite(speed) || speed <= 0) {
        return TERRITORY_HERO_FLIGHT_SECONDS;
    }
    return gap / speed;
}

export function territoryHeroFlightTotalSeconds(count: number, seconds: number = TERRITORY_HERO_FLIGHT_SECONDS): number {
    const n = Math.max(1, Math.min(TERRITORY_HERO_FLIGHT_MAX_COUNT, Math.floor(count) || 1));
    const duration = Number.isFinite(seconds) && seconds > 0 ? seconds : TERRITORY_HERO_FLIGHT_SECONDS;
    return duration + (n - 1) * TERRITORY_HERO_FLIGHT_STAGGER;
}

export function territoryHeroFlightArriveAt(
    index: number,
    count: number,
    seconds: number = TERRITORY_HERO_FLIGHT_SECONDS,
): number {
    const n = Math.max(1, Math.min(TERRITORY_HERO_FLIGHT_MAX_COUNT, Math.floor(count) || 1));
    const i = Math.max(0, Math.min(n - 1, Math.floor(index)));
    const duration = Number.isFinite(seconds) && seconds > 0 ? seconds : TERRITORY_HERO_FLIGHT_SECONDS;
    return i * TERRITORY_HERO_FLIGHT_STAGGER + duration;
}

export interface ITerritoryHeroFlightFrame {
    readonly progress: number;
    readonly arcRatio: number;
    readonly scale: number;
    readonly opacity: number;
}

export interface ITerritoryHeroFlightFxSink {
    progress: number;
    arcRatio: number;
    scale: number;
    opacity: number;
}

export function territoryHeroFlightFx(
    elapsed: number,
    index: number,
    count: number,
    seconds: number = TERRITORY_HERO_FLIGHT_SECONDS,
): ITerritoryHeroFlightFrame | null {
    const frame: ITerritoryHeroFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    return writeTerritoryHeroFlightFx(elapsed, index, count, frame, seconds) ? frame : null;
}

export function writeTerritoryHeroFlightFx(
    elapsed: number,
    index: number,
    count: number,
    out: ITerritoryHeroFlightFxSink,
    seconds: number = TERRITORY_HERO_FLIGHT_SECONDS,
): boolean {
    if (!Number.isFinite(elapsed) || elapsed < 0) return false;
    const n = Math.max(1, Math.min(TERRITORY_HERO_FLIGHT_MAX_COUNT, Math.floor(count) || 1));
    const i = Math.floor(index);
    if (i < 0 || i >= n) return false;
    const duration = Number.isFinite(seconds) && seconds > 0 ? seconds : TERRITORY_HERO_FLIGHT_SECONDS;
    const t = elapsed - i * TERRITORY_HERO_FLIGHT_STAGGER;
    if (t < 0 || t >= duration) return false;
    const k = t / duration;
    out.progress = easing.quadOut(k);
    out.arcRatio = TERRITORY_HERO_FLIGHT_ARC_RATIO * (1 - k * 0.35);
    out.scale = 0.7 + 0.3 * Math.min(1, k / 0.18);
    // 用户 2026-12-24 口径：粒子不透明度全程 100%，落地即收起（不再做尾段淡出）。
    out.opacity = 1;
    return true;
}


export const TERRITORY_HERO_BADGE_GROW_SECONDS = 0.7;
export const TERRITORY_HERO_BADGE_HOLD_SECONDS = 0.2;
export const TERRITORY_HERO_BADGE_FADE_SECONDS = 0.25;
export const TERRITORY_HERO_BADGE_SHINE_SECONDS =
    TERRITORY_HERO_BADGE_HOLD_SECONDS + TERRITORY_HERO_BADGE_FADE_SECONDS;
export const TERRITORY_HERO_BADGE_TOTAL_SECONDS =
    TERRITORY_HERO_BADGE_GROW_SECONDS + TERRITORY_HERO_BADGE_SHINE_SECONDS;

export interface ITerritoryHeroBadgeFrame {
    readonly progress: number;
    readonly opacity: number;
}

export interface ITerritoryHeroBadgeShineFrame {
    readonly offset: number;
    readonly opacity: number;
}

export function territoryHeroBadgeShineFrame(elapsed: number): ITerritoryHeroBadgeShineFrame | null {
    if (!Number.isFinite(elapsed) || elapsed >= TERRITORY_HERO_BADGE_TOTAL_SECONDS) return null;
    const t = elapsed - TERRITORY_HERO_BADGE_GROW_SECONDS;
    if (t < 0) return null;
    const k = Math.min(1, t / TERRITORY_HERO_BADGE_SHINE_SECONDS);
    return { offset: k, opacity: easing.sineOut(2 * k) };
}

export function territoryHeroBadgeFrame(from: number, elapsed: number): ITerritoryHeroBadgeFrame | null {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_HERO_BADGE_TOTAL_SECONDS) return null;
    const start = Number.isFinite(from) ? Math.max(0, Math.min(1, from)) : 0;
    const k = Math.min(1, elapsed / TERRITORY_HERO_BADGE_GROW_SECONDS);
    const eased = easing.cubicOut(k);
    const fadeStart = TERRITORY_HERO_BADGE_GROW_SECONDS + TERRITORY_HERO_BADGE_HOLD_SECONDS;
    const opacity = elapsed <= fadeStart
        ? 1
        : Math.max(0, 1 - (elapsed - fadeStart) / TERRITORY_HERO_BADGE_FADE_SECONDS);
    return {
        progress: start + (1 - start) * eased,
        opacity,
    };
}


export function territoryHeroBadgeFrameName(rarity: number | undefined): string {
    switch (Math.floor(Number(rarity))) {
        case 4: return 'common_img_pzk_01';
        case 3: return 'common_img_pzk_02';
        case 2: return 'common_img_pzk_04';
        default: return 'common_img_pzk_03';
    }
}

export interface ITerritoryHeroBadgeItem {
    readonly cardId: string;
    readonly priority: number;
    readonly from: number;
    readonly iconResId: number;
    readonly rarity?: number;
}

export function sortTerritoryHeroBadges(
    items: readonly ITerritoryHeroBadgeItem[],
): ITerritoryHeroBadgeItem[] {
    return (items ?? []).slice().sort((a, b) => {
        const pa = Number.isFinite(a.priority) ? a.priority : Number.MAX_SAFE_INTEGER;
        const pb = Number.isFinite(b.priority) ? b.priority : Number.MAX_SAFE_INTEGER;
        return pa - pb || String(a.cardId).localeCompare(String(b.cardId));
    });
}

export interface ITerritoryHeroUpgradeState {
    readonly cardId: string;
    readonly priority: number;
    readonly cardOwned: number;
    readonly cardNeed: number;
    readonly iconResId: number;
    readonly rarity?: number;
    readonly canUpgradeBefore: boolean;
    readonly canUpgradeAfter: boolean;
    readonly touched: boolean;
    readonly maxedOrUnconfigured: boolean;
}

export function detectTerritoryHeroBadges(
    states: readonly ITerritoryHeroUpgradeState[],
): ITerritoryHeroBadgeItem[] {
    const items: ITerritoryHeroBadgeItem[] = [];
    for (const state of states ?? []) {
        if (!state || state.maxedOrUnconfigured) continue;
        if (!state.canUpgradeAfter) continue;
        if (state.canUpgradeBefore && !state.touched) continue;
        const need = Number(state.cardNeed);
        const owned = Number(state.cardOwned);
        const from = need > 0 ? Math.max(0, Math.min(1, owned / need)) : 1;
        items.push({
            cardId: String(state.cardId),
            priority: state.priority,
            from,
            iconResId: state.iconResId,
            rarity: state.rarity,
        });
    }
    return sortTerritoryHeroBadges(items);
}

export interface ITerritoryRewardDelta {
    readonly resId: number;
    readonly amount: number;
}

export interface ITerritoryHeroProgressSource {
    newlyReady(rewards: readonly ITerritoryRewardDelta[]): Promise<readonly ITerritoryHeroBadgeItem[]>;
}
