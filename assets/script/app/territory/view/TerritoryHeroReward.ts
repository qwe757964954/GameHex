/** 奖励飞向英雄按钮与英雄碎片进度长满的纯函数真源。 */

import { easing } from 'cc';
import { isTerritoryWalletResId } from './TerritoryResourceGain';

// ── ① 判据：哪些奖励要飞向英雄按钮 ──

/** 「碎片 / 经验类」奖励 = 非钱包类（非 `resId 7` 银币 / `9` 体力）且 id 合法。 */
export function isTerritoryHeroRewardResId(resId: unknown): boolean {
    const id = Number(resId);
    return Number.isFinite(id) && id > 0 && !isTerritoryWalletResId(id);
}

/** 从一批奖励里挑出要飞向英雄按钮的部分（保序；脏值 / 非正数丢掉）。 */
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

// ── ② 随机格：从格心飞到英雄按钮的时间轴 ──

/** 一次飞行最多几枚图标（与固定格 Fly 层「按奖励量分档」同义，但随机格只补一段轻动画）。 */
export const TERRITORY_HERO_FLIGHT_MAX_COUNT = 8;

/** 一次飞行最少几枚（一格只掉 1 种奖励也别只飞孤零零一枚）。 */
export const TERRITORY_HERO_FLIGHT_MIN_COUNT = 2;

/** 单枚飞行的时长（秒）。比开箱那套 2.3~3.2s 短得多：随机格本来就有喷发 + 读数。 */
export const TERRITORY_HERO_FLIGHT_SECONDS = 0.62;

/** 相邻两枚的错峰（秒）。 */
export const TERRITORY_HERO_FLIGHT_STAGGER = 0.055;

/** 二次贝塞尔控制点的拱高系数（乘 |dy|）。 */
const TERRITORY_HERO_FLIGHT_ARC_RATIO = 0.42;

/** 这一批飞几枚：按「奖励种类」放大一点点（一格只给 1 种经验也别只飞孤零零一枚） */
export function territoryHeroFlightCountOf(entryCount: number): number {
    const kinds = Math.max(1, Math.floor(Number(entryCount) || 1));
    return Math.max(TERRITORY_HERO_FLIGHT_MIN_COUNT, Math.min(TERRITORY_HERO_FLIGHT_MAX_COUNT, kinds * 2));
}

/** 本批飞行的硬上限（秒）：最后一枚落地即整批收工。 */
export function territoryHeroFlightTotalSeconds(count: number): number {
    const n = Math.max(1, Math.min(TERRITORY_HERO_FLIGHT_MAX_COUNT, Math.floor(count) || 1));
    return TERRITORY_HERO_FLIGHT_SECONDS + (n - 1) * TERRITORY_HERO_FLIGHT_STAGGER;
}

/** 第 `index` 枚的落地时刻（用于「本批只通知按钮抖动一次」）。 */
export function territoryHeroFlightArriveAt(index: number, count: number): number {
    const n = Math.max(1, Math.min(TERRITORY_HERO_FLIGHT_MAX_COUNT, Math.floor(count) || 1));
    const i = Math.max(0, Math.min(n - 1, Math.floor(index)));
    return i * TERRITORY_HERO_FLIGHT_STAGGER + TERRITORY_HERO_FLIGHT_SECONDS;
}

export interface ITerritoryHeroFlightFrame {
    /** 0→1 的贝塞尔进度（已做 easeOutQuad，落地前沿最慢）。 */
    readonly progress: number;
    /** 控制点拱高系数，逐帧略降 ⇒ 尾段贴着目标落下。 */
    readonly arcRatio: number;
    /** 图标缩放：出场 0.7 → 0.18s 长到 1。 */
    readonly scale: number;
    /** 0→1；落地前 18% 快速淡出。 */
    readonly opacity: number;
}

/** {@link ITerritoryHeroFlightFrame} 的**可写**版本：视图逐帧复用同一块对象，不在 `update` 里 new。 */
export interface ITerritoryHeroFlightFxSink {
    progress: number;
    arcRatio: number;
    scale: number;
    opacity: number;
}

/** 第 `index` 枚在 `elapsed` 秒时的帧；`null` = 还没出发 / 已落地。 */
export function territoryHeroFlightFx(
    elapsed: number,
    index: number,
    count: number,
): ITerritoryHeroFlightFrame | null {
    const frame: ITerritoryHeroFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    return writeTerritoryHeroFlightFx(elapsed, index, count, frame) ? frame : null;
}

/** {@link territoryHeroFlightFx} 的零分配版本：把这一帧原地写进调用方给的 `out`。 */
export function writeTerritoryHeroFlightFx(
    elapsed: number,
    index: number,
    count: number,
    out: ITerritoryHeroFlightFxSink,
): boolean {
    if (!Number.isFinite(elapsed) || elapsed < 0) return false;
    const n = Math.max(1, Math.min(TERRITORY_HERO_FLIGHT_MAX_COUNT, Math.floor(count) || 1));
    const i = Math.floor(index);
    if (i < 0 || i >= n) return false;
    const t = elapsed - i * TERRITORY_HERO_FLIGHT_STAGGER;
    if (t < 0 || t >= TERRITORY_HERO_FLIGHT_SECONDS) return false;
    const k = t / TERRITORY_HERO_FLIGHT_SECONDS;
    out.progress = easing.quadOut(k);
    out.arcRatio = TERRITORY_HERO_FLIGHT_ARC_RATIO * (1 - k * 0.35);
    out.scale = 0.7 + 0.3 * Math.min(1, k / 0.18);
    out.opacity = k > 0.82 ? Math.max(0, (1 - k) / 0.18) : 1;
    return true;
}

// ── ③ 英雄按钮上的「碎片进度长满」徽标 ──

/** 进度从 `from` 长到 1 的时长（秒）。 */
export const TERRITORY_HERO_BADGE_GROW_SECONDS = 0.7;
/** 长满后停一下再消失（秒）。 */
export const TERRITORY_HERO_BADGE_HOLD_SECONDS = 0.2;
/** 整个徽标淡出时长（秒）。 */
export const TERRITORY_HERO_BADGE_FADE_SECONDS = 0.25;
/** 进度条刷光时长：正好等于 hold + fade。 */
export const TERRITORY_HERO_BADGE_SHINE_SECONDS =
    TERRITORY_HERO_BADGE_HOLD_SECONDS + TERRITORY_HERO_BADGE_FADE_SECONDS;
/** 单个英雄一次表演的总时长（秒）；播完才能轮到下一个。 */
export const TERRITORY_HERO_BADGE_TOTAL_SECONDS =
    TERRITORY_HERO_BADGE_GROW_SECONDS + TERRITORY_HERO_BADGE_SHINE_SECONDS;

export interface ITerritoryHeroBadgeFrame {
    /** 进度条填充比：从 `from` 长到 1。 */
    readonly progress: number;
    /** 整个徽标的不透明度（1 → 0）。 */
    readonly opacity: number;
}

export interface ITerritoryHeroBadgeShineFrame {
    /** 光带中心在**绿色填充区**上的归一化位置 0→1。 */
    readonly offset: number;
    /** 光带不透明度，两端 0、中间 1。 */
    readonly opacity: number;
}

/** 满进度刷光在 `elapsed` 秒时的帧；`null` = 还没长满 / 已经扫完。 */
export function territoryHeroBadgeShineFrame(elapsed: number): ITerritoryHeroBadgeShineFrame | null {
    if (!Number.isFinite(elapsed) || elapsed >= TERRITORY_HERO_BADGE_TOTAL_SECONDS) return null;
    const t = elapsed - TERRITORY_HERO_BADGE_GROW_SECONDS;
    if (t < 0) return null;
    const k = Math.min(1, t / TERRITORY_HERO_BADGE_SHINE_SECONDS);
    return { offset: k, opacity: easing.sineOut(2 * k) };
}

/** 徽标在 `elapsed` 秒时的帧；`null` = 这一位英雄演完了（队列该出下一个）。 */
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

// ── ④ 新达成英雄的徽标队列 ──

/**
 * 品级 → 通用品质框名（`image/frame/common_img_pzk_0N`），`common_img_pzk_01..04` 不带扩展名。
 *
 * 卡表 `pvpCard.rarity` 是 **1 绿 / 2 蓝 / 3 紫 / 4 金**，而美术编号是
 * **01 金 / 02 紫 / 03 绿 / 04 蓝** —— 两套顺序不一样，映射只写这一份
 * （与 `CardArtProvider.LINEUP_SLOT_GLOW` 同序）。缺字段 / 越界 ⇒ 绿框兜底，不阻断表演。
 */
export function territoryHeroBadgeFrameName(rarity: number | undefined): string {
    switch (Math.floor(Number(rarity))) {
        case 4: return 'common_img_pzk_01';
        case 3: return 'common_img_pzk_02';
        case 2: return 'common_img_pzk_04';
        default: return 'common_img_pzk_03';
    }
}

/** 一位要演「进度长满」的英雄。字段全部是**展示数据**，由组合层注入，视图不查表。 */
export interface ITerritoryHeroBadgeItem {
    readonly cardId: string;
    /** 排序优先级：数值越小越先播（真源是卡库 `sortLineupCards` 的下标）。 */
    readonly priority: number;
    /** 进度条起点 = 当前碎片 `owned / need`，已钳到 `[0,1]`。 */
    readonly from: number;
    /** 碎片道具的 `resId`（`cardLevelUp.costCardID`）。页面用现成的 `ensureRewardIcon` 加载 */
    readonly iconResId: number;
    /** 这张卡的品级（`pvpCard.rarity`），决定小卡牌用哪张品级框；缺省按绿框。 */
    readonly rarity?: number;
}

/** 按排序优先级排好队列；优先级相同时用 `cardId` 兜底，保证多英雄逐个播放的顺序稳定。 */
export function sortTerritoryHeroBadges(
    items: readonly ITerritoryHeroBadgeItem[],
): ITerritoryHeroBadgeItem[] {
    return (items ?? []).slice().sort((a, b) => {
        const pa = Number.isFinite(a.priority) ? a.priority : Number.MAX_SAFE_INTEGER;
        const pb = Number.isFinite(b.priority) ? b.priority : Number.MAX_SAFE_INTEGER;
        return pa - pb || String(a.cardId).localeCompare(String(b.cardId));
    });
}

/** 一位英雄「领奖前 / 领奖后（叠加本次增量）」的升级判定摘要。 */
export interface ITerritoryHeroUpgradeState {
    readonly cardId: string;
    readonly priority: number;
    /** 领奖前持有的碎片数（进度条起点用）。 */
    readonly cardOwned: number;
    /** 这一级需要的碎片数。 */
    readonly cardNeed: number;
    readonly iconResId: number;
    /** 这张卡的品级（`pvpCard.rarity`）：决定小卡牌用哪张品级框（见 `territoryHeroBadgeFrameName`）。 */
    readonly rarity?: number;
    readonly canUpgradeBefore: boolean;
    readonly canUpgradeAfter: boolean;
    /** 本次奖励增量命中这张卡自己的碎片（`costCardID`）。 */
    readonly touched: boolean;
    /** 已满级 / 没配升级行 ⇒ 不存在「这一级刚好凑满」，不演。 */
    readonly maxedOrUnconfigured: boolean;
}

/** 谁入队 */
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

/** 一次领奖的增量（用于「领奖前 → 领奖后」预测，不依赖服务端缓存何时刷新）。 */
export interface ITerritoryRewardDelta {
    readonly resId: number;
    readonly amount: number;
}

/** 依赖倒置**：英雄状态由组合层（`app/bootstrap/main`）注入，领地页面不反向 import `app/card`。 */
export interface ITerritoryHeroProgressSource {
    newlyReady(rewards: readonly ITerritoryRewardDelta[]): Promise<readonly ITerritoryHeroBadgeItem[]>;
}
