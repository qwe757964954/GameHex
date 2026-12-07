/**
 * 奖励飞向英雄按钮与英雄碎片进度长满的纯函数真源。
 *
 * 非钱包类奖励飞向底部英雄按钮并在落地时触发受击抖动；碎片与经验累计满时，
 * 英雄按钮上方播放进度徽标，按优先级逐个进行。
 * 模型只放判据与接口，不碰节点、不读配置。
 */

import { easing } from 'cc';
import { isTerritoryWalletResId } from './TerritoryResourceGain';

// ============================================================
// ① 判据：哪些奖励要飞向英雄按钮
// ============================================================

/**
 * 「碎片 / 经验类」奖励 = **非钱包类**（非 `resId 7` 银币 / `9` 体力）且 id 合法。
 *
 * 不是按 `18xxx 碎片 / 16xxx 经验` 白名单判：固定格奖励组里还有 `10010` 随机兵种卷轴、
 * `19xxx` 专属道具，它们同样没有资源栏落点，用户要的是「那些现在堆在屏幕顶部中央的图标」
 * 整体改道。`7 / 9` 的真源在 `TerritoryIdleReward`，这里只复用 `isTerritoryWalletResId`。
 */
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

// ============================================================
// ② 随机格：从格心飞到英雄按钮的时间轴
// ============================================================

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

/**
 * 这一批飞几枚：按「奖励种类」放大一点点（一格只给 1 种经验也别只飞孤零零一枚），
 * 再钳到上限。随机格本来就有一把喷发 + 一条读数，飞行只是补一段，不需要按数量分三档。
 */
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

/**
 * 第 `index` 枚在 `elapsed` 秒时的帧；`null` = 还没出发 / 已落地。
 *
 * 与 `TerritoryGainBurst` / `TerritorySilverChestOpen` 同一套路：**纯函数 + `elapsed`**，
 * 不建 tween（节点池化，tween 回收后还会继续写），非法值一律 `null` 而不是抛错。
 */
export function territoryHeroFlightFx(
    elapsed: number,
    index: number,
    count: number,
): ITerritoryHeroFlightFrame | null {
    const frame: ITerritoryHeroFlightFxSink = { progress: 0, arcRatio: 0, scale: 0, opacity: 0 };
    return writeTerritoryHeroFlightFx(elapsed, index, count, frame) ? frame : null;
}

/**
 * {@link territoryHeroFlightFx} 的**零分配**版本：把这一帧原地写进调用方给的 `out`。
 *
 * 视图每帧对每枚图标调它，复用同一块 `out` —— 帧循环里不产生临时对象；
 * 两个入口共用这一份算式（`territoryHeroFlightFx` 只是替调用方 new 一块再转发），
 * 单测仍可直接测带返回值的那个。
 *
 * @returns `true` = 这一帧有画面（已写进 `out`）；`false` = 还没出发 / 已落地，`out` 保持原样。
 */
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

// ============================================================
// ③ 英雄按钮上的「碎片进度长满」徽标
// ============================================================

/** 进度从 `from` 长到 1 的时长（秒）。 */
export const TERRITORY_HERO_BADGE_GROW_SECONDS = 0.7;
/** 长满后停一下再消失（秒）。 */
export const TERRITORY_HERO_BADGE_HOLD_SECONDS = 0.2;
/** 整个徽标淡出时长（秒）。 */
export const TERRITORY_HERO_BADGE_FADE_SECONDS = 0.25;
/**
 * 进度条刷光时长（秒，2026-11-20）：**正好等于 hold + fade**。
 * 长满那一刻起一道白光横扫整条绿填充，扫完徽标也淡出收工，不额外拖时长。
 */
export const TERRITORY_HERO_BADGE_SHINE_SECONDS =
    TERRITORY_HERO_BADGE_HOLD_SECONDS + TERRITORY_HERO_BADGE_FADE_SECONDS;
/**
 * 单个英雄一次表演的总时长（秒）；播完才能轮到下一个。
 * 🔴 必须写成 `grow + 刷光时长`（而不是 `grow + hold + fade`）：两个浮点加法顺序不同会差
 *    1 ulp，`shineFrame` 与 `badgeFrame` 的收尾边界就会错开一帧（光带永远收不干净）。
 */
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

/**
 * 满进度刷光在 `elapsed` 秒时的帧；`null` = 还没长满 / 已经扫完。
 *
 * 纯函数 + `elapsed`，不建 tween（徽标池化复用，tween 回收后还会继续写节点）；
 * `sin(πk)` 让光带两端淡入淡出，不会在条边缘硬切一刀。
 * 徽标只在「这一级已经凑满、能升级」时才演 ⇒ `from` 常常直接是 1（已有的卡再喂料），
 * 那一种没有增长段、进度条一上来就满格，所以刷光对两者都成立（每场都有）。
 */
export function territoryHeroBadgeShineFrame(elapsed: number): ITerritoryHeroBadgeShineFrame | null {
    if (!Number.isFinite(elapsed) || elapsed >= TERRITORY_HERO_BADGE_TOTAL_SECONDS) return null;
    const t = elapsed - TERRITORY_HERO_BADGE_GROW_SECONDS;
    if (t < 0) return null;
    const k = Math.min(1, t / TERRITORY_HERO_BADGE_SHINE_SECONDS);
    return { offset: k, opacity: easing.sineOut(2 * k) };
}

/**
 * 徽标在 `elapsed` 秒时的帧；`null` = 这一位英雄演完了（队列该出下一个）。
 *
 * · 起点是当前真实进度 `from`（不是 0）—— 用户 选的口径；
 * · `from` 脏值 / 越界钳到 `[0,1]`；已满是 1 时也能演「保持满 → 消失」；
 * · 增长段 `easeOutCubic`，尾段淡出线性；**缩到 0 即整个 UI 消失**，不叠第二套动画。
 */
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

// ============================================================
// ④ 新达成英雄的徽标队列
// ============================================================

/** 一位要演「进度长满」的英雄。字段全部是**展示数据**，由组合层注入，视图不查表。 */
export interface ITerritoryHeroBadgeItem {
    readonly cardId: string;
    /** 排序优先级：数值越小越先播（真源是卡库 `sortLineupCards` 的下标）。 */
    readonly priority: number;
    /** 进度条起点 = 当前碎片 `owned / need`，已钳到 `[0,1]`。 */
    readonly from: number;
    /**
     * 碎片道具的 `resId`（`cardLevelUp.costCardID`）。页面用现成的 `ensureRewardIcon` 加载，
     * 查不到图只是空图标、徽标退化成「只有进度条」。`<= 0` = 这一档没配碎片。
     */
    readonly iconResId: number;
}

/**
 * 按排序优先级排好队列；优先级相同时用 `cardId` 兜底，保证**多英雄逐个播放**的顺序稳定。
 *
 * 不改入参（`slice().sort`），与 `sortLineupCards` 同一口径。
 */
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
    readonly canUpgradeBefore: boolean;
    readonly canUpgradeAfter: boolean;
    /**
     * 本次奖励增量**命中这张卡自己的碎片**（`costCardID`）。
     *
     * 用来区分「本来就能升级、这次又掉了它的碎片」与「本来就能升级、这次奖励跟它没关系」：
     * 前者要再提示一次（用户 2026-12-07 口径），后者不播 —— 否则任何一格碎片掉下来
     * 都会把所有老的「可升级」卡连播一遍。
     *
     * 🔴 **种族经验不触发**（同日追加口径「只有碎片触发」）：经验是通用的，一批经验会让
     * 所有「碎片够、只差经验」的卡同时可升级，全弹一遍太吵；金矿（`costCoinID`）也不算。
     */
    readonly touched: boolean;
    /** 已满级 / 没配升级行 ⇒ 不存在「这一级刚好凑满」，不演。 */
    readonly maxedOrUnconfigured: boolean;
}

/**
 * 谁入队（选的口径，2026-12-07 扩过一次）：
 *
 * ```
 * 入队 ⇔ !maxedOrUnconfigured
 *      && canUpgradeAfter
 *      && (!canUpgradeBefore || touched)
 * ```
 *
 * · **本次新达成**（`!before && after`）：进度从 `owned / need` 长满到 100%，原有的那套；
 * · **本来就够、这次又掉了它的碎片**（`before && after && touched`）：再演一次 —— 这是用户
 *   2026-12-07 的补充口径「每次播放碎片粒子动画，检查到卡牌可以升级时，
 *   同步播放碎片 + 进度提示」。这种卡通常已经不是 0% 起长（碎片够了才会 `canUpgrade`），
 *   所以 `from` 常常就是 **1**：进度条定格满格、只留刷光与淡出，**不做进度变化动画**。
 *   🔴 **种族经验不触发**（同日追加口径）：`touched` 只认碎片专属 id —— 经验是通用的，
 *   一批经验会让所有「碎片够、只差经验」的卡同时可升级，全弹一遍太吵。
 * · **本来就够、这次跟它没关系**（`before && after && !touched`）：不播，不然任何一格
 *   碎片都会把一堆老「可升级」卡连播一遍。
 * · 满级 / 没配升级行、以及本次没凑齐的一律不播。
 *
 * 进度条起点 = `cardOwned / cardNeed`（钳到 `[0,1]`），不是 0。
 * 返回值已经按优先级排好，视图直接串行消费。
 */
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
        });
    }
    return sortTerritoryHeroBadges(items);
}

/** 一次领奖的增量（用于「领奖前 → 领奖后」预测，不依赖服务端缓存何时刷新）。 */
export interface ITerritoryRewardDelta {
    readonly resId: number;
    readonly amount: number;
}

/**
 * **依赖倒置**：英雄状态由组合层（`app/bootstrap/main`）注入，领地页面不反向 import `app/card`。
 *
 * `newlyReady` 只返回「本次新达成」的英雄，且必须已经按优先级排好；
 * 拿不到数据 / 读表失败一律返回空数组 —— 徽标是纯表现，绝不阻断发奖。
 */
export interface ITerritoryHeroProgressSource {
    newlyReady(rewards: readonly ITerritoryRewardDelta[]): Promise<readonly ITerritoryHeroBadgeItem[]>;
}
