/**
 * 阵容战力 = 上阵卡攻击力之和 + 角色装备攻击力，纯 TS，可单测。
 *
 * 单卡攻击 =（pvpCard.unitAttack + 等级成长加成）× 成长率。
 * 这部分统一走 CardDetailStats.computeDetailStats，别在详情页和这里各算一套。
 * 主城、金矿这类建筑卡没有兵种，攻击按 0，不影响战力。
 * 装备攻击力由角色侧 `RoleEquipPower` 从穿戴装备算好传入，口径对齐老端 `ModelTeam.GetTotalAtk()` 装备支。
 */

import { computeDetailStats, type ZCCardDetailBase, type ZCUnitGrowthRow } from './CardDetailStats';
import type { ZCCardLevelAttrs } from './CardLevelAttr';

export type ZCEquipExtraAttrs = Readonly<Record<string, number>>;

const CLASS_ATTACK_ATTRS: Readonly<Record<number, string>> = {
    1: '射手职业攻击',
    2: '战士职业攻击',
    3: '法师职业攻击',
    4: '坦克职业攻击',
};

const CAMP_ATTACK_ATTRS: Readonly<Record<number, string>> = {
    1: '花果攻击',
    2: '蘑菇攻击',
    3: '盆栽攻击',
    4: '僵尸攻击',
};

/** 一张上阵卡算攻击力需要的全部输入（由调用方查表拼好）。 */
export interface ICardPowerInput {
    /** 卡牌 id（只用于排查，不参与计算）。 */
    readonly cardId: string;
    /** `pvpCard` 原始行 → 基础值。 */
    readonly base: ZCCardDetailBase;
    /** 兵种 id；建筑卡为空串（贡献 0）。 */
    readonly unitId: string;
    /** 该卡的当前等级（`heroLevels`）。 */
    readonly level: number;
    /** `cardLevelUp.attrList` 的绝对属性；没配时为 `null`（回落成长表）。 */
    readonly levelAttrs: ZCCardLevelAttrs | null;
    /** 职业 / 阵营标签，用于匹配装备的「职业攻击 / 阵营攻击」词条。 */
    readonly traits?: { readonly attack?: number; readonly camp?: number };
}

function attrValue(extras: ZCEquipExtraAttrs | undefined, name: string): number {
    const value = Number(extras?.[name] ?? 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 单卡吃到的装备附加攻击：主角攻击 + 对应职业攻击 + 对应阵营攻击。建筑卡不参与。 */
export function equipBonusAttackOf(input: ICardPowerInput, extras: ZCEquipExtraAttrs | undefined): number {
    if (!input.unitId || !extras) return 0;
    let sum = attrValue(extras, '主角攻击');
    const attackTrait = Number(input.traits?.attack ?? 0);
    const attackAttr = CLASS_ATTACK_ATTRS[attackTrait];
    if (attackAttr) sum += attrValue(extras, attackAttr);
    const campTrait = Number(input.traits?.camp ?? 0);
    const campAttr = CAMP_ATTACK_ATTRS[campTrait];
    if (campAttr) sum += attrValue(extras, campAttr);
    return sum;
}

/** 单卡攻击力（与详情页「攻击」那一格同源同式）。 */
export function cardAttackOf(
    input: ICardPowerInput,
    growthRows: readonly ZCUnitGrowthRow[],
): number {
    const stats = computeDetailStats(
        input.base,
        growthRows,
        input.unitId,
        input.level,
        input.levelAttrs,
        null,
    );
    const value = stats.unitAttack.value;
    return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export { formatPowerText } from '../../core/math/CompactNumber';

/**
 * 上阵卡攻击求和后取整。坏行按 0 计，避免 NaN；空阵容返回 0。
 */
export function lineupAttackTotal(
    inputs: readonly ICardPowerInput[],
    growthRows: readonly ZCUnitGrowthRow[],
    extras?: ZCEquipExtraAttrs,
): number {
    let sum = 0;
    for (const input of inputs) {
        const attack = cardAttackOf(input, growthRows) + equipBonusAttackOf(input, extras);
        if (Number.isFinite(attack)) sum += attack;
    }
    return Math.max(0, Math.round(sum));
}

/**
 * 阵容战力 = 上阵卡攻击力之和 + 角色装备攻击力。
 * 空阵容仍返回 0（调用方据此保留占位，不显示「战力 0」）；装备值坏数据按 0 计。
 * 装备附带的职业 / 阵营 / 主角攻击按上阵卡逐张计入。
 */
export function lineupPowerTotal(
    inputs: readonly ICardPowerInput[],
    growthRows: readonly ZCUnitGrowthRow[],
    equipAttack: number,
    extras?: ZCEquipExtraAttrs,
): number {
    if (inputs.length === 0) return 0;
    const equip = Number.isFinite(equipAttack) ? Math.max(0, Math.round(equipAttack)) : 0;
    return lineupAttackTotal(inputs, growthRows, extras) + equip;
}
