import { computeDetailStats, type ZCUnitGrowthRow } from '../../card/CardDetailStats';
import { resolveCardLevelAttrsPair } from '../../card/CardLevelAttr';
import type { ZCCardLevelUpTable } from '../../card/CardUpgradeCost';
import type { ZCDeckCard, ZCUnitDefinition } from './ZCCombatCatalog';
import { getZCModifierCatalogs, type ZCModifierCatalogs } from './ZCModifierRuntime';
import type { ZCSkillPlanRecord } from './ZCStatSchema';

export interface IZCBarracksStatInfo {
    value: string;

    gain: string;
}

export interface IZCBarracksSkillInfo {
    skillId: number;
    name: string;
    description: string;
    unlocked: boolean;

    unlockLevel: number;

    passive: boolean;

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
    const base = {
        unitMaxHp: definition.maxHp,
        unitAttack: definition.attack,
        unitMoveSpeed: definition.moveSpeed,
        unitAttackRange: definition.attackRange,
        spawnSeconds: card.cycleSeconds,
        baseHp: card.baseHp,
    };
    const stats = computeDetailStats(base, growthRows, unitId, level, attrs?.current, attrs?.next);

    const growthStats = attrs?.current ? computeDetailStats(base, growthRows, unitId, level) : null;
    const gainOf = (picked: number, grown: number): number => (picked > 0 ? picked : grown);
    return [
        { value: trimNumber(Math.round(stats.unitHp.value)), gain: gainText(gainOf(stats.unitHp.gain, growthStats?.unitHp.gain ?? 0)) },
        { value: trimNumber(Math.round(stats.unitAttack.value)), gain: gainText(gainOf(stats.unitAttack.gain, growthStats?.unitAttack.gain ?? 0)) },
        { value: trimNumber(definition.attackInterval, 2), gain: '' },
        { value: trimNumber(stats.spawnSeconds), gain: '' },
        { value: trimNumber(Math.round(stats.attackRange.value)), gain: gainText(gainOf(stats.attackRange.gain, growthStats?.attackRange.gain ?? 0)) },
        { value: trimNumber(Math.round(stats.moveSpeed.value)), gain: gainText(gainOf(stats.moveSpeed.gain, growthStats?.moveSpeed.gain ?? 0), 1) },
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

        stats: buildStats(card, definition, Math.max(1, Math.floor(heroLevel) || 1), catalogs, cardLevels),
        skills,
    };
}
