/**
 * 布阵「一键上阵」评分与选卡 —— 纯 TS，可单测。
 *
 * 评分口径：生命值 1 分 + 攻击力 2 分（按当前等级与详情页同一套属性口径计算）。
 * 选卡口径：绿 / 蓝 / 紫 / 金 每个品质保底 1 张（该品质评分最高者），
 * 剩余名额按评分从高到低补齐，最多选满 8 张（`slotLimit` 由调用方传入）。
 */
import { computeDetailStats, type ZCCardDetailBase, type ZCUnitGrowthRow } from './CardDetailStats';
import type { ZCCardLevelAttrs } from './CardLevelAttr';
import { ZCCardRarity } from '../zcds/model/ZCCombatCatalog';
import type { ZCDeckCard } from './CardLineupTypes';

/** 一键上阵的默认上阵数（与布阵站台数一致）。 */
export const AUTO_DEPLOY_SLOT_COUNT = 8;

export const AUTO_DEPLOY_HP_WEIGHT = 1;

export const AUTO_DEPLOY_ATTACK_WEIGHT = 2;

/** 保底品质：绿 / 蓝 / 紫 / 金 各至少 1 张。 */
export const AUTO_DEPLOY_GUARANTEED_RARITIES: readonly ZCCardRarity[] = Object.freeze([
    ZCCardRarity.Green,
    ZCCardRarity.Blue,
    ZCCardRarity.Purple,
    ZCCardRarity.Gold,
]);

/** 单卡评分：生命值 1 分、攻击力 2 分；非法数值按 0 计。 */
export function autoDeployScore(hp: number, attack: number): number {
    const safeHp = Number.isFinite(hp) && hp > 0 ? hp : 0;
    const safeAttack = Number.isFinite(attack) && attack > 0 ? attack : 0;
    return safeHp * AUTO_DEPLOY_HP_WEIGHT + safeAttack * AUTO_DEPLOY_ATTACK_WEIGHT;
}

/** 单卡评分的属性输入（与详情页共用 `computeDetailStats`）。 */
export interface IAutoDeployScoreInput {
    readonly base: ZCCardDetailBase;
    readonly growthRows: readonly ZCUnitGrowthRow[];
    readonly unitId: string;
    readonly level: number;
    /** `cardLevelUp.attrList` 的当前级绝对值；没配时为 `null`（回落成长表）。 */
    readonly levelAttrs: ZCCardLevelAttrs | null;
}

/** 按当前等级算单卡评分（生命值 1 分 + 攻击力 2 分）。 */
export function autoDeployCardScore(input: IAutoDeployScoreInput): number {
    const stats = computeDetailStats(
        input.base,
        input.growthRows,
        input.unitId,
        input.level,
        input.levelAttrs,
        null,
    );
    return autoDeployScore(stats.unitHp.value, stats.unitAttack.value);
}

function rarityValue(rarity: ZCCardRarity | undefined): number {
    return typeof rarity === 'number' && Number.isFinite(rarity) ? rarity : 0;
}

/**
 * 从卡池里选出最多 `slotCount` 张卡：
 *   1. 绿 / 蓝 / 紫 / 金 各取评分最高的一张（保底）；
 *   2. 其余名额按评分从高到低补齐（可继续选任意品质）；
 *   3. 结果按「评分降序 → 品质降序 → 卡池原序」排列。
 * 卡池缺某品质时跳过该保底；卡池不足 `slotCount` 张时全选。
 */
export function pickAutoDeployCards(
    pool: readonly ZCDeckCard[],
    scores: ReadonlyMap<string, number>,
    slotCount = AUTO_DEPLOY_SLOT_COUNT,
): ZCDeckCard[] {
    const limit = Math.max(0, Math.floor(slotCount) || 0);
    if (limit === 0) return [];
    const unique: ZCDeckCard[] = [];
    const seen = new Set<string>();
    for (const card of pool) {
        if (!card || seen.has(card.id)) continue;
        seen.add(card.id);
        unique.push(card);
    }
    const ranked = unique.map((card, order) => {
        const raw = scores.get(card.id);
        const score = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
        return { card, order, score };
    }).sort((a, b) => b.score - a.score
        || rarityValue(b.card.rarity) - rarityValue(a.card.rarity)
        || a.order - b.order);

    const pickedIds = new Set<string>();
    for (const rarity of AUTO_DEPLOY_GUARANTEED_RARITIES) {
        if (pickedIds.size >= limit) break;
        const choice = ranked.find(entry => !pickedIds.has(entry.card.id) && entry.card.rarity === rarity);
        if (choice) pickedIds.add(choice.card.id);
    }
    for (const entry of ranked) {
        if (pickedIds.size >= limit) break;
        pickedIds.add(entry.card.id);
    }
    return ranked.filter(entry => pickedIds.has(entry.card.id)).map(entry => entry.card);
}