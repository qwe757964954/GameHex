import { HEX_GRID_LOGICAL_ROW_STEP } from '../../../core/hex/HexGridLayout';
import { ZC_EFFECT_PATHS } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

/**
 * 战斗兜底默认值与按技能覆盖参数（表缺列时兜底；表有配以表为准）。
 */
export const ZC_COMBAT_DEFAULTS = {
    /** 覆盖 `pvpSkill.projectileSpeed` / `attackProfile.projectileSpeed`。 */
    projectileSpeed: ZC_EFFECT_TUNING.defaultProjectileSpeed,
    /** 非弹道攻击的默认飞行表现时长（秒）。 */
    defaultAttackTravelSeconds: ZC_EFFECT_TUNING.defaultAttackTravelSeconds,
    /** 投枪（破阵术）缺省参数，对应 `pvpSkillPlan.lance*`。 */
    lance: {
        damageRate: 0.7,
        pierceFalloff: 0.35,
        pierceCount: 3,
        speed: 700,
        effectPrefabPath: ZC_EFFECT_PATHS.lanceArrow,
    },
    /** 技能缺列覆盖：按 skillId 提供默认穿透格数（`pvpSkill.penetrateRange` 优先）。 */
    skillOverrides: {
        30845: { penetrateRangeHex: 18, suppressBulletSplit: true },
    } as Readonly<Record<number, {
        readonly penetrateRangeHex?: number;
        /** 这一击不参与「分裂弹」（`pvpAttrMap.bulletNum` 的额外弹）。 */
        readonly suppressBulletSplit?: boolean;
    }>>,
} as const;

/** 根据 `ZC_COMBAT_DEFAULTS.skillOverrides` 计算技能默认穿透距离（逻辑 px）。 */
export function zcSkillDefaultPenetrateRange(skillId: number): number | undefined {
    const hexes = ZC_COMBAT_DEFAULTS.skillOverrides[skillId]?.penetrateRangeHex;
    return hexes !== undefined ? hexes * HEX_GRID_LOGICAL_ROW_STEP : undefined;
}

/**
 * 这一击**不吃分裂弹**（`pvpAttrMap.bulletNum` 灌进来的额外弹）。
 *
 * 2026-11-30 用户口径：镭射死光 30845「技能不受被动的影响，只是沿用了普通攻击的特效」——
 * 它借的确实是普攻那张光束美术，但机制是设计案第 51 行写死的「单根贯穿全场
 * 200% / 260% / 320%」。分裂是「孢群弹幕 101001」这个**普攻被动**的效果，不该跟着技能走。
 *
 * 🔴 判据只能写成**按技能号的名单**（本表就是），不能改成「有没有配某个参数」「有没有
 * 穿透」这类顺带条件：一旦那条判据的输入没到，整段分裂会静默关掉或静默打开，零日志
 * （第 82 条）。名单制的代价只是「新卡要记得登记一行」，收益是行为可读、可测。
 */
export function zcSkillSuppressesBulletSplit(skillId: number): boolean {
    return ZC_COMBAT_DEFAULTS.skillOverrides[skillId]?.suppressBulletSplit === true;
}

/**
 * 按候选中固定主城与自选主城数量计算 select 图抽样权重，使两者命中总概率接近 50%。
 */
export function computeSpawnSelectionWeight(fixedCount: number, selectCount: number): number {
    if (!(fixedCount > 0) || !(selectCount > 0)) return 1;
    return Math.max(1, fixedCount / selectCount);
}
