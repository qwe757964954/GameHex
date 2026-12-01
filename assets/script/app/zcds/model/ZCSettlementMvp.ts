/**
 * 对局结算页 MVP 卡片纯计算逻辑（不依赖引擎运行时）。
 * 在胜方阵营中选取造成伤害最高的卡牌（平局或撤退时取全场最高），计算其输出与承伤占全场总和的整数百分比，并以缩写格式整理输出文本；全场零输出时返回空。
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

/**
 * 由本局逐卡统计构筑 MVP 卡片数据；不满足出卡条件返回 `null`。
 *
 * @param cards 逐卡统计（同一张卡的多个实例已合并；顺序 = 席位序 + 卡表序）
 * @param winner 本局胜方；`null`（平局 / 撤退）时退化为全场最高
 */
export function buildSettlementMvp(
    cards: readonly IZCSettlementMvpCard[],
    winner: ZCOwner | null,
): IZCSettlementMvp | null {
    if (!cards.length) return null;
    let totalDealt = 0;
    let totalTaken = 0;
    for (const card of cards) {
        totalDealt += Math.max(0, card.damage);
        totalTaken += Math.max(0, card.damageTaken);
    }
    if (totalDealt <= 0) return null;

    //  胜方阵营一张卡都没打输出（0 伤）时也退化：MVP 立绘位站一个 0 输出的卡没有意义，
    //  而全场总输出 > 0 说明这一局确实有人打过伤害，展示真正的输出王更符合设计稿语义。
    const side = winner ? cards.filter(card => card.owner === winner) : [];
    const pool = side.some(card => card.damage > 0) ? side : cards;
    let best = pool[0];
    for (const card of pool) {
        // 严格大于：并列时保留先出现的那位（席位序稳定，避免每次结算换人）。
        if (card.damage > best.damage) best = card;
    }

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
