/**
 * 巡逻宝箱「胜利结算读条」的比例与档位（纯 TS、零 `cc`、可在 Node 下单测）。
 *
 * ## 用户口径（2026-11-30）
 *
 * > 进度条的 100% 值 = 奖励内容里 pro 权重 10000 的实际数量池（itemboxpro 里数量最大的项目数）
 * > + 奖励内容里 pro 权重 5000 的实际数量池；比例值 < 100 显示「不错」（绿），
 * > ≥ 100 显示「大奖」（黄），> 500 显示「超级大奖」（红）。
 *
 * ## 落成公式
 *
 * ```
 * 100% 值 = 保底档最肥的那一条（number × 该箱道具条数）
 *         + 第二档最肥的那一条（同口径）
 * 实际值  = Σ 这一局真正拿到的每条（amount × 该箱道具条数）
 * 比例    = round(实际值 ÷ 100% 值 × 100)        // 原样可 > 100，条本身封顶 100%
 * ```
 *
 * 三条都是踩过的口径，改之前先把它们读懂：
 *
 * 1. **分母只算「保底档 + 第二档」两条**，不是整池。整池一加，比例恒 > 100%，三档全废；
 *    只算保底这两档时，「只吃到保底」的比例恒为 **50%** —— 正好是参考图那一格。
 * 2. **两档都要乘「该箱道具条数」**（`itemBoxPro` 里这个 `boxResId` 有几行）。
 *    奖励池给的常常是**道具箱**（`10010` 这种），一盘开 4 件 ⇒ 数量池必须换算成件数，
 *    否则「100 个箱子」和「100 枚金币」在同一个分母里等价，读起来毫无意义。
 * 3. **第二档按「实际配的权重」取**，不写死 5000：`chapter_01` 配的是 5000，
 *    `chapter_02~07`（120 行）配的是 **3000**。写死 5000 会让后面六章的分母只剩保底档，
 *    比例整体翻倍失真。
 *
 * ## 档位（三档，边界含两端都按用户原话）
 *
 * | 比例 | 档位 | 颜色 |
 * | --- | --- | --- |
 * | `< 100` | 不错 | 绿 |
 * | `100 ~ 500`（含 500） | 大奖 | 黄 |
 * | `> 500` | 超级大奖 | 红 |
 *
 * 判档用**四舍五入后的整数比例**，与玩家看到的数字同源 ——
 * 否则会出现「写着 100%、却按 99.6% 判成不错」这种自相矛盾。
 */

/** 读条常量。 */
export const TERRITORY_MONSTER_BOX_SETTLE = {
    /** 保底档的权重（万分比）。配表缺这一档时按「池里最高的那一档」兜底。 */
    basePro: 10000,
    /** 「大奖」下界（含）：比例 ≥ 它即黄色。 */
    greatPercent: 100,
    /** 「超级大奖」下界（不含）：比例 > 它才是红色。 */
    superPercent: 500,
    /**
     * 读条时长（秒）。
     *
     * 与开箱表演的箱子弹出段同量级：条要在「箱子开盖」那一拍读到位，
     * 太长会把后续的飞图标顶掉，太短读不出「在读」。
     */
    readSeconds: 1.1,
} as const;

/** 三档。 */
export const TERRITORY_MONSTER_BOX_SETTLE_TIER = {
    good: 'good',
    great: 'great',
    super: 'super',
} as const;

export type TerritoryMonsterBoxSettleTier =
    typeof TERRITORY_MONSTER_BOX_SETTLE_TIER[keyof typeof TERRITORY_MONSTER_BOX_SETTLE_TIER];

/** 三档文案（读条下方那一行）。 */
export const TERRITORY_MONSTER_BOX_SETTLE_LABEL: Readonly<Record<TerritoryMonsterBoxSettleTier, string>> = {
    good: '不错',
    great: '大奖',
    super: '超级大奖',
};

/**
 * 三档颜色（RGB 0~255）。
 *
 * 绿直接取 `chest_time_fill.png` 中心像素的实测色 **148/240/76** —— 读条要跟
 * 「战斗掉落宝箱」那条进度条长得一样，色值偏一点就不像同一套 UI 了。
 * 黄 / 红是同明度的邻近色（保持饱和度与亮度一致），三档一眼能分出高低。
 * Model 不引 `cc`，所以这里给纯数组，由视图自己转 `Color`。
 */
export const TERRITORY_MONSTER_BOX_SETTLE_RGB: Readonly<Record<TerritoryMonsterBoxSettleTier, readonly [number, number, number]>> = {
    good: [148, 240, 76],
    great: [255, 199, 61],
    super: [255, 92, 84],
};

/**
 * 读条**底槽**的图：`image/main/chest/chest_time_bg`（`resources` 相对路径，不含 `/spriteFrame`）。
 *
 * 与战斗掉落宝箱那条进度条是**同一张**底 —— 用户要的「样式一致」就是它；
 * 填充色也取自同一条的 `chest_time_fill`（见 {@link TERRITORY_MONSTER_BOX_SETTLE_RGB}）。
 * 页面加载后经 `TerritoryMapView.setSettleBarArt` 注入；拿不到只是没有槽底，填充与文字照画。
 */
export const TERRITORY_MONSTER_BOX_SETTLE_TRACK_ART = 'image/main/chest/chest_time_bg';

/** 一条奖励：配置池用 `number`、发放结果用 `amount`，这里统一成 `amount`。 */export interface ITerritoryMonsterBoxSettleEntry {
    readonly resId: number;
    readonly amount: number;
    /** 万分比权重；发放结果没有这一列时给 0。 */
    readonly pro: number;
}

/** `resId → 该道具箱开出几件`；不是箱子的资源由实现方回 `1`。 */
export type TerritoryMonsterBoxItemCountOf = (resId: number) => number;

function readCount(value: unknown): number {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.floor(num);
}

/**
 * `itemBoxPro` 表行 → `boxResId → 道具条数`。
 *
 * 「条数」按**行**数，不按 `resId` 去重：同一种道具可以在一只箱子里出现两行
 * （不同权重两段），那确实会开出两堆，算成一件就把分母做小了。
 * 脏行（`boxResId` 非正数）直接丢 —— 少一条箱子只影响那一条的换算，不该拖垮整张表。
 */
export function readTerritoryItemBoxItemCounts(raw: unknown): Map<number, number> {
    const rows = Array.isArray(raw) ? raw : [];
    const counts = new Map<number, number>();
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i] as { boxResId?: unknown } | null;
        const boxResId = readCount(row?.boxResId);
        if (boxResId <= 0) continue;
        counts.set(boxResId, (counts.get(boxResId) ?? 0) + 1);
    }
    return counts;
}

/** 道具条数查表（非箱子 ⇒ 1 件）。 */
export function territoryMonsterBoxItemCountsMapper(
    counts: ReadonlyMap<number, number> | null | undefined,
): TerritoryMonsterBoxItemCountOf {
    if (!counts) return () => 1;
    return (resId: number): number => {
        const value = counts.get(resId);
        return value !== undefined && value > 0 ? value : 1;
    };
}

/**
 * 配置池里**某一档权重**最肥的那一条折算成件数。
 *
 * 同一档可能配了好几条（不同资源），取 `amount × 道具条数` 最大的那条 ——
 * 它是「这一档理论上最多能给多少」，也正是用户说的「实际数量池」。
 */
function tierPoolOf(
    pool: readonly ITerritoryMonsterBoxSettleEntry[],
    pro: number,
    countOf: TerritoryMonsterBoxItemCountOf,
): number {
    let best = 0;
    for (let i = 0; i < pool.length; i++) {
        const entry = pool[i];
        if (entry.pro !== pro) continue;
        const value = Math.max(0, entry.amount) * countOf(entry.resId);
        if (value > best) best = value;
    }
    return best;
}

/**
 * 进度条的 **100% 值**（分母，件数口径）。
 *
 * = 保底档最肥的一条 + 第二档最肥的一条。池子为空 / 权重全 0 ⇒ `0`
 * （调用方据此**不播读条**，只播开箱 —— 分母不知道就谈不上比例）。
 */
export function territoryMonsterBoxSettleBaseline(
    pool: readonly ITerritoryMonsterBoxSettleEntry[] | null | undefined,
    countOf: TerritoryMonsterBoxItemCountOf = () => 1,
): number {
    if (!pool || pool.length === 0) return 0;
    const pros: number[] = [];
    for (let i = 0; i < pool.length; i++) {
        const pro = pool[i].pro;
        if (pro > 0 && !pros.includes(pro)) pros.push(pro);
    }
    if (pros.length === 0) return 0;
    pros.sort((a, b) => b - a);
    // 保底档：配了 10000 就用 10000，没配就用池里最高的那一档（不猜、不改表）。
    const basePro = pros.includes(TERRITORY_MONSTER_BOX_SETTLE.basePro) ? TERRITORY_MONSTER_BOX_SETTLE.basePro : pros[0];
    const restPros = pros.filter((pro) => pro !== basePro);
    const secondPro = restPros.length > 0 ? restPros[0] : 0;
    return tierPoolOf(pool, basePro, countOf) + (secondPro > 0 ? tierPoolOf(pool, secondPro, countOf) : 0);
}

/** 这一局真正拿到的件数（发放结果没有权重列，全部计入）。 */
export function territoryMonsterBoxSettleAmount(
    gained: readonly { readonly resId?: unknown; readonly amount?: unknown }[] | null | undefined,
    countOf: TerritoryMonsterBoxItemCountOf = () => 1,
): number {
    if (!gained || gained.length === 0) return 0;
    let total = 0;
    for (let i = 0; i < gained.length; i++) {
        const row = gained[i];
        const resId = Number(row?.resId);
        const amount = Number(row?.amount);
        if (!Number.isFinite(resId) || resId <= 0) continue;
        if (!Number.isFinite(amount) || amount <= 0) continue;
        total += Math.floor(amount) * countOf(resId);
    }
    return total;
}

/** 比例（整数百分比）。分母非正 ⇒ `0`。 */
export function territoryMonsterBoxSettlePercent(gained: number, baseline: number): number {
    if (!Number.isFinite(gained) || !Number.isFinite(baseline) || baseline <= 0) return 0;
    return Math.round((Math.max(0, gained) / baseline) * 100);
}

/** 比例 → 档位（边界：100 归「大奖」、500 归「大奖」、501 起「超级大奖」）。 */
export function territoryMonsterBoxSettleTierOf(percent: number): TerritoryMonsterBoxSettleTier {
    const value = Number.isFinite(percent) ? percent : 0;
    if (value > TERRITORY_MONSTER_BOX_SETTLE.superPercent) return TERRITORY_MONSTER_BOX_SETTLE_TIER.super;
    if (value >= TERRITORY_MONSTER_BOX_SETTLE.greatPercent) return TERRITORY_MONSTER_BOX_SETTLE_TIER.great;
    return TERRITORY_MONSTER_BOX_SETTLE_TIER.good;
}

/** 读条要画成什么样（视图只读它，不自己判档）。 */
export interface ITerritoryMonsterBoxSettleReadout {
    /** 比例（整数百分比，**原样**可以 > 100）。 */
    readonly percent: number;
    /** 百分比文案（`50%` / `627%`）。 */
    readonly text: string;
    readonly tier: TerritoryMonsterBoxSettleTier;
    /** 档位文案（不错 / 大奖 / 超级大奖）。 */
    readonly label: string;
    readonly rgb: readonly [number, number, number];
    /** 条填充 0~1（**封顶 1**：超过 100% 之后靠颜色和文案区分，不再拉长）。 */
    readonly fill: number;
}

/**
 * 一次结算的读条数据；分母算不出来（池子缺失）返回 `null` ⇒ 页面只播开箱、不画条。
 */
export function territoryMonsterBoxSettleReadoutOf(
    gained: readonly { readonly resId?: unknown; readonly amount?: unknown }[] | null | undefined,
    pool: readonly ITerritoryMonsterBoxSettleEntry[] | null | undefined,
    countOf: TerritoryMonsterBoxItemCountOf = () => 1,
): ITerritoryMonsterBoxSettleReadout | null {
    const baseline = territoryMonsterBoxSettleBaseline(pool, countOf);
    if (baseline <= 0) return null;
    const amount = territoryMonsterBoxSettleAmount(gained, countOf);
    const percent = territoryMonsterBoxSettlePercent(amount, baseline);
    const tier = territoryMonsterBoxSettleTierOf(percent);
    return {
        percent,
        text: `${percent}%`,
        tier,
        label: TERRITORY_MONSTER_BOX_SETTLE_LABEL[tier],
        rgb: TERRITORY_MONSTER_BOX_SETTLE_RGB[tier],
        fill: Math.min(1, Math.max(0, percent / 100)),
    };
}
