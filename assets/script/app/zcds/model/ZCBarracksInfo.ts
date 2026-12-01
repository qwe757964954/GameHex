import { computeDetailStats, type ZCUnitGrowthRow } from '../../card/CardDetailStats';
import { resolveCardLevelAttrsPair } from '../../card/CardLevelAttr';
import type { ZCCardLevelUpTable } from '../../card/CardUpgradeCost';
import type { ZCDeckCard, ZCUnitDefinition } from './ZCCombatCatalog';
import { getZCModifierCatalogs, type ZCModifierCatalogs } from './ZCModifierRuntime';
import type { ZCSkillPlanRecord } from './ZCStatSchema';

/** 兵营信息面板的一行六维属性。 */
export interface IZCBarracksStatInfo {
    value: string;
    /** 升到下一级时这项属性的增量（`+160`）；无成长数据或增量为 0 时为空串。*/
    gain: string;
}

/** 兵营信息面板的一个技能格。 */
export interface IZCBarracksSkillInfo {
    skillId: number;
    name: string;
    description: string;
    unlocked: boolean;
    /** 未解锁时的英雄等级门槛；已解锁为 0。*/
    unlockLevel: number;
    /** 数值被动（设计稿六边形下面的「被动」蓝标）。*/
    passive: boolean;
    /** 这张卡没有第 N 个技能时的占位格（面板显示空六边形）。*/
    empty: boolean;
}

export interface IZCBarracksInfoPresentation {
    cardId: string;
    name: string;
    stats: readonly IZCBarracksStatInfo[];
    skills: readonly IZCBarracksSkillInfo[];
}

function trimNumber(value: number, digits = 0): string {
    return value.toFixed(digits).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

function gainText(value: number, digits = 0): string {
    if (!Number.isFinite(value) || value <= 0) return '';
    return `+${trimNumber(value, digits)}`;
}

/** 建筑外观名 `barracks-金发老板` 的后半段就是设计稿名牌；没有时退回卡名。*/
function displayNameOf(card: ZCDeckCard): string {
    const tail = card.buildIcon?.split('-').slice(1).join('-').trim();
    return tail || card.name;
}

function buildStats(
    card: ZCDeckCard,
    definition: ZCUnitDefinition,
    level: number,
    catalogs: ZCModifierCatalogs,
    cardLevels?: ZCCardLevelUpTable,
): IZCBarracksStatInfo[] {
    const unitId = String(definition.unitId);
    const current = catalogs.adapters.growth.get(`${unitId}:${level}`);
    const next = catalogs.adapters.growth.get(`${unitId}:${level + 1}`);
    const growthRows: ZCUnitGrowthRow[] = [];
    if (current) growthRows.push(current);
    if (next) growthRows.push(next);
    const attrs = cardLevels ? resolveCardLevelAttrsPair(cardLevels, card.id, level) : null;
    const stats = computeDetailStats({
        unitMaxHp: definition.maxHp,
        unitAttack: definition.attack,
        unitMoveSpeed: definition.moveSpeed,
        unitAttackRange: definition.attackRange,
        spawnSeconds: card.cycleSeconds,
        baseHp: card.baseHp,
    }, growthRows, unitId, level, attrs?.current, attrs?.next);
    return [
        { value: trimNumber(Math.round(stats.unitHp.value)), gain: gainText(stats.unitHp.gain) },
        { value: trimNumber(Math.round(stats.unitAttack.value)), gain: gainText(stats.unitAttack.gain) },
        { value: trimNumber(definition.attackInterval, 2), gain: '' },
        { value: trimNumber(stats.spawnSeconds), gain: '' },
        { value: trimNumber(Math.round(stats.attackRange.value)), gain: gainText(stats.attackRange.gain) },
        { value: trimNumber(Math.round(stats.moveSpeed.value)), gain: gainText(stats.moveSpeed.gain, 1) },
    ];
}

function activePlanOf(
    rows: readonly ZCSkillPlanRecord[],
    heroLevel: number,
): ZCSkillPlanRecord | null {
    if (!rows.length) return null;
    const sorted = [...rows].sort((a, b) => a.skillLevel - b.skillLevel);
    const unlocked = sorted.filter(row => heroLevel >= row.unlockHeroLevel);
    return unlocked[unlocked.length - 1] ?? sorted[0];
}

const EMPTY_SKILL: IZCBarracksSkillInfo = {
    skillId: 0, name: '', description: '', unlocked: false, unlockLevel: 0, passive: false, empty: true,
};

function buildSkill(
    skillId: number,
    heroLevel: number,
    plans: readonly ZCSkillPlanRecord[],
): IZCBarracksSkillInfo {
    const rows = plans.filter(row => row.enabled && row.skillChainId === skillId);
    const active = activePlanOf(rows, heroLevel);
    if (!active) {
        return { ...EMPTY_SKILL, skillId, empty: true };
    }
    const unlocked = heroLevel >= active.unlockHeroLevel;
    return {
        skillId,
        name: active.skillName ?? '',
        description: active.description ?? '',
        unlocked,
        unlockLevel: unlocked ? 0 : active.unlockHeroLevel,
        passive: active.skillKind === 'passive_stat',
        empty: false,
    };
}

/**
 * 兵营点击面板的唯一数据装配口（纯函数，不碰节点/资源）。
 *
 * 属性及升级增量复用卡牌详情的等级口径。攻击间隔、产兵间隔取基础配置。
*/
export function buildZCBarracksInfo(
    card: ZCDeckCard,
    definition: ZCUnitDefinition,
    heroLevel: number,
    cardLevels?: ZCCardLevelUpTable,
    catalogs: ZCModifierCatalogs = getZCModifierCatalogs(),
): IZCBarracksInfoPresentation {
    const level = Math.max(1, Math.round(heroLevel) || 1);
    const plans = catalogs.adapters.skillPlans.filter(row => row.unitId === String(card.unitId));
    const ids = (card.skillIds ?? []).slice(0, 4);
    const skills = ids.map(id => buildSkill(id, level, plans));
    while (skills.length < 4) skills.push(EMPTY_SKILL);
    return {
        cardId: card.id,
        name: displayNameOf(card),
        stats: buildStats(card, definition, Math.max(0, Math.floor(heroLevel) || 0), catalogs, cardLevels),
        skills,
    };
}
