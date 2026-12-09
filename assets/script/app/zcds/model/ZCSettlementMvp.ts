/**
 * 对局结算页 MVP 卡片纯计算逻辑（不依赖引擎运行时）。
 *
 * 只在**本机玩家自己**的阵容里选输出最高的卡（与谁赢无关：打输了也评自己的输出王），
 * 计算其输出与承伤占全场总和的整数百分比，并以缩写格式整理输出文本。
 *
 * 玩家翻出了牌但**完全没有战绩（0 伤害且 0 承伤）**时，改用翻出的牌站台，多张按
 * **品阶 → 等级 → 兵种 id 降序**挑最靠前的一张；玩家一张牌都没翻（连 `playedCards` 都没有）
 * 才用阵容第一张卡兜底，输出/承伤按 0 展示。
 */
import { formatSettlementAmount } from '../../../core/math/CompactNumber';
import { ZCOwner } from './ZCMapConfig';

/** 参与评选的一张卡（同一张卡的多只兵已在模型侧合并成一行）。*/
export interface IZCSettlementMvpCard {
    readonly owner: ZCOwner;
    /** 兵种 id（= `pvpCard.id`，模型 prefab 与数值都按它查）。*/
    readonly unitId: string;
    readonly cardId: string;
    readonly name: string;
    /** 骨骼模型 prefab 路径（`resources` 相对路径）；空串 = 只出文案不出模型。*/
    readonly prefabPath: string;
    /** 立绘位用的等比缩放（`pvpCard.gameEndPrefabSize`，已按结算上限收敛过）。*/
    readonly prefabSize: number;
    /**
     * 卡牌品阶（`ZCCardRarity`：金 4 / 紫 3 / 蓝 2 / 绿 1）。
     * 只在「翻出牌无战绩（0 伤害 0 承伤）」的并列筛选里用；查不到按 0（最低）算。
     */
    readonly rarity: number;
    readonly damage: number;
    readonly damageTaken: number;
    /** 卡牌等级（源自服务端英雄等级）；不大于 0 时表示未知，界面不显示等级行。 */
    readonly level: number;
}

/** 渲染层需要的全部文案与进度（视图不再自己算数）。*/
export interface IZCSettlementMvp {
    readonly owner: ZCOwner;
    readonly unitId: string;
    readonly cardId: string;
    readonly name: string;
    readonly prefabPath: string;
    /** 立绘位用的等比缩放（已收敛到 `gameEndPrefabSize`；见 `IZCSettlementMvpCard`）。*/
    readonly prefabSize: number;
    /** `Lv.15`；空串 = 本行不显示（本地局拿不到英雄等级）。*/
    readonly levelText: string;
    readonly dealtText: string;
    readonly dealtRate: number;
    readonly dealtRateText: string;
    readonly takenText: string;
    readonly takenRate: number;
    readonly takenRateText: string;
}

export { formatSettlementAmount } from '../../../core/math/CompactNumber';

/** 将比值裁剪到 0 到 1 之间，分母为 0 时返回 0 以防止出现 NaN。 */
function rateOf(part: number, total: number): number {
    if (total <= 0) return 0;
    return Math.max(0, Math.min(1, part / total));
}

function percentText(rate: number): string {
    return `${Math.round(rate * 100)}%`;
}

/** 兵种 id 的排序权重：纯数字按数值比，非数字 / 空串排最后（返回 `-Infinity`）。*/
function unitIdWeight(unitId: string): number {
    const value = Number(unitId);
    return unitId.trim() !== '' && Number.isFinite(value) ? value : -Infinity;
}

/**
 * 「翻出牌完全没有战绩」（0 伤害 **且** 0 承伤）时的并列筛选：
 * 品阶降序 → 等级降序 → 兵种 id 数值降序。
 *
 * 只要有一项非 0（打出过输出，或挨过打记了承伤）就属于「有战绩」，不适用本规则 ——
 * 那种情况仍按原来的输出优先 / 先出现收口。
 *
 * 返回负数表示 `a` 更靠前（Array#sort 口径），同分返回 0 —— 调用方用稳定排序 / 首次出现顺序收口。
 * id 不能按字典序比：`'9'` 字典序大于 `'81'`，但配表里 81 是新卡，数值降序才符合「id 大的优先」。
 */
export function compareNoRecordMvpCards(a: IZCSettlementMvpCard, b: IZCSettlementMvpCard): number {
    const rarity = (b.rarity || 0) - (a.rarity || 0);
    if (rarity !== 0) return rarity;
    const level = (b.level || 0) - (a.level || 0);
    if (level !== 0) return level;
    const weightA = unitIdWeight(a.unitId);
    const weightB = unitIdWeight(b.unitId);
    if (weightA !== weightB) {
        if (weightA === -Infinity) return 1;
        if (weightB === -Infinity) return -1;
        return weightB - weightA;
    }
    if (a.unitId === b.unitId) return 0;
    return a.unitId < b.unitId ? 1 : -1;
}

/** 从候选里挑品阶 / 等级 / id 最高的那张（同分保留先出现者）；空数组返回 null。*/
export function pickNoRecordMvpCard(
    cards: readonly IZCSettlementMvpCard[],
): IZCSettlementMvpCard | null {
    let best: IZCSettlementMvpCard | null = null;
    for (const card of cards) {
        if (!best || compareNoRecordMvpCards(card, best) < 0) best = card;
    }
    return best;
}

/**
 * 由本局逐卡统计构筑 MVP 卡片数据；不满足出卡条件返回 null。
 *
 * cards 为逐卡统计（多实例已合并，顺序 = 首次产生伤害的先后 / 玩家翻出牌的落地先后）；
 * `fallbackCard` 是**本机玩家阵容第一张卡**：玩家一张牌都没翻（cards 里没有玩家行）时用它兜底，
 * 输出 / 承伤都按 0 展示 —— 失败结束也要有卡站台，不能把 MVP 整块藏掉。
 *
 * 玩家有牌但**完全没有战绩**（0 伤害且 0 承伤：翻出来就被秒、或只是站着没人碰）时，
 * 不退回阵容第一张，而是在这些翻出的牌里按品阶 → 等级 → 兵种 id 降序挑一张
 * （见 `compareNoRecordMvpCards`）。只要有一项非 0 就算有战绩，仍按输出优先 / 先出现收口。
 *
 * 百分比分母仍是**全场所有卡**合计（不是玩家一方），与设计稿的「总输出 16%」口径一致。
 */
export function buildSettlementMvp(
    cards: readonly IZCSettlementMvpCard[],
    fallbackCard?: IZCSettlementMvpCard | null,
): IZCSettlementMvp | null {
    let totalDealt = 0;
    let totalTaken = 0;
    for (const card of cards) {
        totalDealt += Math.max(0, card.damage);
        totalTaken += Math.max(0, card.damageTaken);
    }

    // 只看自己这一席：赢了评自己打得最狠的，输了也一样（MVP 是「本局我的最佳」，
    // 不能因为对面赢了就把敌方输出王搬到自己结算页上）。
    let best: IZCSettlementMvpCard | null = null;
    const candidates: IZCSettlementMvpCard[] = [];
    for (const card of cards) {
        if (card.owner !== ZCOwner.Player) continue;
        candidates.push(card);
        // 严格大于：并列时保留先出现的那位（首次出伤顺序稳定，避免每次结算换人）。
        if (!best || card.damage > best.damage) best = card;
    }
    // 翻出的牌**完全没战绩**（0 伤害且 0 承伤）⇒ 按品阶 / 等级 / id 挑最靠前的一张，
    // 别拿阵容里根本没上过场的卡顶替（那样结算页会站一张本局没出现过的兵）。
    // 只要有输出或挨过打（记了承伤）就算「有战绩」，仍按输出优先 / 先出现收口。
    const noRecord = candidates.length > 0
        && candidates.every(card => Math.max(0, card.damage) <= 0 && Math.max(0, card.damageTaken) <= 0);
    if (noRecord) best = pickNoRecordMvpCard(candidates) ?? best;
    // 玩家一个卡都没翻（地块一次没抽到兵卡、兵一张没落地）⇒ 阵容第一张卡站台。
    if (!best) best = fallbackCard ?? null;
    if (!best) return null;

    const dealt = Math.max(0, best.damage);
    const taken = Math.max(0, best.damageTaken);
    const dealtRate = rateOf(dealt, totalDealt);
    const takenRate = rateOf(taken, totalTaken);
    return {
        owner: best.owner,
        unitId: best.unitId,
        cardId: best.cardId,
        name: best.name || best.cardId,
        prefabPath: best.prefabPath,
        prefabSize: best.prefabSize > 0 ? best.prefabSize : 1,
        levelText: best.level >= 1 ? `Lv.${Math.floor(best.level)}` : '',
        dealtText: formatSettlementAmount(dealt),
        dealtRate,
        dealtRateText: percentText(dealtRate),
        takenText: formatSettlementAmount(taken),
        takenRate,
        takenRateText: percentText(takenRate),
    };
}
