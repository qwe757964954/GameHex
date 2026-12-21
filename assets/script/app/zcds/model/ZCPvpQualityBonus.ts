import {
    ZCCardRarity, ZCCardType, type ZCDeckCard,
} from './ZCCombatCatalog';

/**
 * 上阵品质加成（2026-12-21）。
 *
 * 规则（`PVP-地块.xlsx / 品质加成` 分页导出 `pvpQualityBonus.json`）：
 *   - 只统计「已保存的 8 个上阵位」里的兵营卡（`ZCCardType.Barracks`），
 *     金矿 / 主城 / 防御塔等非兵营卡不计；
 *   - 史诗（紫，rarity=3）达到 3 / 5 张时，紫色出现概率 +50% / 累计 +100%；
 *   - 传说（金，rarity=4）达到 2 / 4 张时，金色出现概率 +100% / 累计 +200%；
 *   - 同一品质取「已达到的最高档」，两品质独立触发、可同时生效。
 *
 * 本文件只负责「数上阵卡、取加成率」，纯 TS 无引擎依赖；权重扣减在
 * `ZCPvpTileRules.applyPvpQualityBonus`。
 */

/** 一行档位配置：某品质上阵达到 `requireCount` 张时概率加成 `bonusRate`（0.5 = +50%）。 */
export interface ZCPvpQualityBonusRule {
    readonly rarity: ZCPvpQualityBonusRarity;
    readonly requireCount: number;
    readonly bonusRate: number;
    /** 弹窗展示顺序（同品质内升序）。 */
    readonly sort: number;
}

/** 只有史诗（紫）与传说（金）两档参与品质加成。 */
export type ZCPvpQualityBonusRarity = ZCCardRarity.Purple | ZCCardRarity.Gold;

export const ZC_PVP_QUALITY_BONUS_RARITIES: readonly ZCPvpQualityBonusRarity[] = Object.freeze([
    ZCCardRarity.Purple, ZCCardRarity.Gold,
]);

/** 每个品质的上阵兵营卡数量（按 `ZCDeckCard.rarity` 统计）。 */
export type ZCPvpQualityBonusCounts = Readonly<Record<ZCCardRarity, number>>;

/** 生效中的加成率：`{ 3: 0.5 }` = 紫色概率 +50%；`null` = 未触发任何档位。 */
export type ZCPvpQualityBonusRates = Readonly<Partial<Record<ZCCardRarity, number>>>;

export function emptyPvpQualityBonusCounts(): Record<ZCCardRarity, number> {
    return {
        [ZCCardRarity.Green]: 0,
        [ZCCardRarity.Blue]: 0,
        [ZCCardRarity.Purple]: 0,
        [ZCCardRarity.Gold]: 0,
    };
}

/**
 * 统计上阵兵营卡的各品质数量。
 *
 * 只认兵营卡：金矿/主城不占上阵位，防御塔等其它类型也不计入「上阵兵种」。
 * 传入的 deck 应是本局实际出战的牌库（已保存阵容 + 系统卡），系统卡会在这里被过滤。
 */
export function countBarracksRarities(deck: readonly ZCDeckCard[]): ZCPvpQualityBonusCounts {
    const counts = emptyPvpQualityBonusCounts();
    for (const card of deck) {
        if (card.type !== ZCCardType.Barracks) continue;
        if (card.rarity in counts) counts[card.rarity] += 1;
    }
    return counts;
}

/** 取某品质已达到的最高档；未达任何档返回 0。 */
export function resolvePvpQualityBonusRateFor(
    rarity: ZCPvpQualityBonusRarity,
    count: number,
    rules: readonly ZCPvpQualityBonusRule[],
): number {
    let bestCount = 0;
    let bestRate = 0;
    for (const rule of rules) {
        if (rule.rarity !== rarity) continue;
        if (!Number.isFinite(rule.bonusRate) || rule.bonusRate <= 0) continue;
        if (count < rule.requireCount) continue;
        // 取最高已达档；同档重复配置由编译期拒绝，这里不处理并列。
        if (rule.requireCount >= bestCount) {
            bestCount = rule.requireCount;
            bestRate = rule.bonusRate;
        }
    }
    return bestRate;
}

/**
 * 上阵品质计数 + 档位配置 → 生效的加成率。
 * 两品质都未达标时返回 `null`（抽卡侧保持原权重对象，不额外分配）。
 */
export function resolvePvpQualityBonusRates(
    counts: ZCPvpQualityBonusCounts,
    rules: readonly ZCPvpQualityBonusRule[],
): ZCPvpQualityBonusRates | null {
    let rates: Partial<Record<ZCCardRarity, number>> | null = null;
    for (const rarity of ZC_PVP_QUALITY_BONUS_RARITIES) {
        const rate = resolvePvpQualityBonusRateFor(rarity, counts[rarity] ?? 0, rules);
        if (rate <= 0) continue;
        rates ??= {};
        rates[rarity] = rate;
    }
    return rates;
}
