import {
    compileZCTowerPassivePlans, resolveZCTowerPassiveBonuses, selectZCTowerPassivePlans,
    type ZCModifierCatalogs,
} from '../zcds/model/ZCModifierRuntime';

export const TOWER_SLOTS = [1, 2] as const;
export type TowerSlot = (typeof TOWER_SLOTS)[number];
/** 防御塔可执行动作。 */
export enum TowerAction {
    Activate = 'activate',
    Level = 'level',
    Grade = 'grade',
    Remove = 'remove',
    Deploy = 'deploy',
}

export interface TowerConfig {
    readonly id: number;
    readonly guardsName: string;
    readonly sortId: number;
    readonly piece: number;
    readonly number: number;
    readonly qualityID: number;
    readonly towerSprite: string;
}

export interface TowerLevel {
    readonly level: number;
    readonly costItemId: number;
    readonly costNum: number;
    readonly costGold: number;
}

export interface TowerGrade {
    readonly id: number;
    readonly qualityLevel: number;
    readonly cost: number;
}

export interface TowerCardState {
    readonly id: number;
    readonly name: string;
    readonly frame: string;
    readonly level: number;
    readonly stars: number;
    readonly slot: number;
    readonly pieces: number;
    readonly activationCost: number;
    readonly skill: string;
    readonly effect: string;
    readonly canActivate: boolean;
    readonly upgrade: TowerLevel | undefined;
    readonly gradeCost: number | undefined;
}

export interface TowerViewState {
    readonly cards: readonly TowerCardState[];
    readonly selected: TowerCardState;
    readonly slots: readonly (TowerCardState | undefined)[];
    readonly items: ReadonlyMap<string, number>;
    readonly gold: number;
}

export function buildTowerView(
    configs: readonly TowerConfig[], levels: readonly TowerLevel[], grades: readonly TowerGrade[],
    catalog: ZCModifierCatalogs, towers: readonly Readonly<CmdTowerDefence>[], selectedId: number,
    items: ReadonlyMap<string, number>, gold: number,
): TowerViewState {
    const cards = configs.map(config => {
        const owned = towers.find(tower => tower.id === config.id && tower.level > 0);
        const level = owned?.level ?? 0;
        const stars = owned?.curQuality ?? 0;
        const pieces = items.get(String(config.piece)) ?? 0;
        const plans = compileZCTowerPassivePlans(config.id, catalog.adapters.skillPlans);
        const bonuses = resolveZCTowerPassiveBonuses(selectZCTowerPassivePlans(plans, { level }));
        const skill = catalog.adapters.skillPlans.find(row => row.modifierId === plans[0]?.modifierId)?.skillName ?? '';
        const effect = bonuses.maxHpRate ? percent('生命', bonuses.maxHpRate)
            : bonuses.attackRate ? percent('攻击', bonuses.attackRate)
                : bonuses.damageRate ? percent('伤害', bonuses.damageRate)
                    : plans.length ? `${plans[0].unlockHeroLevel} 级解锁` : '';
        const upgrade = owned && levels.some(row => row.level === level + 1)
            ? levels.find(row => row.level === level) : undefined;
        const gradeCost = owned && grades.some(row => row.id === config.qualityID && row.qualityLevel === stars + 1)
            ? grades.find(row => row.id === config.qualityID && row.qualityLevel === stars)?.cost : undefined;
        return {
            id: config.id, name: config.guardsName, frame: config.towerSprite, level, stars,
            slot: owned?.battle ?? 0, pieces, activationCost: config.number, skill, effect,
            canActivate: !owned && pieces >= config.number, upgrade, gradeCost,
        };
    });
    const selected = cards.find(card => card.id === selectedId) ?? cards.find(card => card.slot === 1) ?? cards[0];
    return { cards, selected, slots: TOWER_SLOTS.map(slot => cards.find(card => card.slot === slot)), items, gold };
}

function percent(label: string, rate: number): string {
    return `${label} +${Number((rate * 100).toFixed(2))}%`;
}

export function canPerformTowerAction(state: TowerViewState, action: TowerAction, slot?: TowerSlot): boolean {
    const tower = state.selected;
    switch (action) {
        case TowerAction.Activate: return tower.canActivate;
        case TowerAction.Level: {
            const cost = tower.upgrade;
            return !!cost && (state.items.get(String(cost.costItemId)) ?? 0) >= cost.costNum && state.gold >= cost.costGold;
        }
        case TowerAction.Grade: return tower.gradeCost !== undefined && tower.pieces >= tower.gradeCost;
        case TowerAction.Remove: return tower.slot > 0;
        case TowerAction.Deploy: return tower.level > 0 && slot !== undefined && !state.slots[slot - 1];
    }
}
