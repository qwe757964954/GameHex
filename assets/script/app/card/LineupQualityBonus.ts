import {
    ZCCardRarity, type ZCDeckCard, rarityDisplayName,
} from '../zcds/model/ZCCombatCatalog';
import {
    countBarracksRarities,
    ZC_PVP_QUALITY_BONUS_RARITIES,
    type ZCPvpQualityBonusRule,
} from '../zcds/model/ZCPvpQualityBonus';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';

/**
 * 品质加成弹窗的展示数据（纯 TS，无 cc 依赖）。
 *
 * 两个入口（阵容页 TopBar / 布阵页 Footer）打开同一个弹窗，各自把「当前展示的上阵卡」
 * 交给本模块组装成 view；弹窗只负责按 view 填 Label，不再读配置、不再统计数量。
 */

export interface ICardQualityBonusTierView {
    readonly requireCount: number;
    readonly bonusRate: number;
    /** 展示用百分比整数：0.5 → 50。 */
    readonly bonusPercent: number;
    readonly text: string;
    readonly reached: boolean;
    /** 徽章进度文案里的当前值：`min(上阵数, requireCount)`（2/3 的 2）。 */
    readonly progressCurrent: number;
    /** 徽章进度条比例（0..1，按 requireCount 封顶）。 */
    readonly progress: number;
}

export interface ICardQualityBonusGroupView {
    readonly rarity: ZCCardRarity;
    /** 品质名（史诗 / 传说），来自 `cardUiArtRarity.name`。 */
    readonly name: string;
    /** 卡片标题（史诗兵种 / 传说兵种）。 */
    readonly title: string;
    /** 当前上阵兵营卡中该品质的数量。 */
    readonly count: number;
    readonly tiers: readonly ICardQualityBonusTierView[];
}

export interface ICardQualityBonusView {
    readonly groups: readonly ICardQualityBonusGroupView[];
}

export function qualityBonusPercent(bonusRate: number): number {
    return Math.round(bonusRate * 100);
}

function fillTemplate(template: string, n: number, name: string, percent: number): string {
    return template
        .split('{n}').join(String(n))
        .split('{name}').join(name)
        .split('{percent}').join(String(percent));
}

/**
 * 上阵阵容 + 档位配置 → 弹窗展示数据。
 *
 * 只统计兵营卡（`countBarracksRarities`）；每个品质内档位按 `sort` 升序，
 * 首档文案用「提升」，后续档用「累计提升」。未配置档位的品质不出卡片。
 */
export function buildLineupQualityBonusView(
    deck: readonly ZCDeckCard[],
    rules: readonly ZCPvpQualityBonusRule[],
): ICardQualityBonusView {
    const counts = countBarracksRarities(deck);
    const groups: ICardQualityBonusGroupView[] = [];
    for (const rarity of ZC_PVP_QUALITY_BONUS_RARITIES) {
        const tiers = rules
            .filter((rule) => rule.rarity === rarity)
            .slice()
            .sort((left, right) => left.sort - right.sort || left.requireCount - right.requireCount);
        if (tiers.length === 0) continue;
        const name = rarityDisplayName(rarity);
        const count = counts[rarity] ?? 0;
        groups.push({
            rarity,
            name,
            title: name + CARD_LINEUP_TEXTS.qualityBonusTroop,
            count,
            tiers: tiers.map((tier, index) => {
                const percent = qualityBonusPercent(tier.bonusRate);
                const template = index === 0
                    ? CARD_LINEUP_TEXTS.qualityBonusTierGain
                    : CARD_LINEUP_TEXTS.qualityBonusTierCumulative;
                const progressCurrent = Math.min(count, tier.requireCount);
                return {
                    requireCount: tier.requireCount,
                    bonusRate: tier.bonusRate,
                    bonusPercent: percent,
                    text: fillTemplate(template, tier.requireCount, name, percent),
                    reached: count >= tier.requireCount,
                    progressCurrent,
                    progress: tier.requireCount > 0 ? progressCurrent / tier.requireCount : 0,
                };
            }),
        });
    }
    return { groups };
}
