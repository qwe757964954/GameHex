import { ROLE_EQUIP_PART_COUNT, type IEquipPartRedDots, type IEquipRedDots } from './RoleTypes';

export const EQUIP_MAX_LEVEL = 100;

const EQUIP_WASH_MIN_LIB_COUNT = 2;

export interface IEquipPartCostFacts {
    readonly partId: number;
    readonly level: number;
    readonly hasNextLevel: boolean;
    readonly nextLevelGold: number;
    readonly nextLevelDrawings: number;
    readonly nextRankCost: number | null;
    readonly washLibCount: number;
    readonly washCost: number | null;
    readonly ownedGold: number;
    readonly ownedDrawings: number;
    readonly ownedMaterial: number;
}

export function canStrengthenEquip(facts: IEquipPartCostFacts): boolean {
    if (facts.level <= 0 || facts.level >= EQUIP_MAX_LEVEL || !facts.hasNextLevel) return false;
    return facts.ownedGold >= facts.nextLevelGold && facts.ownedDrawings >= facts.nextLevelDrawings;
}

export function canUpgradeEquip(facts: IEquipPartCostFacts): boolean {
    if (facts.nextRankCost === null || facts.nextRankCost <= 0) return false;
    return facts.ownedMaterial >= facts.nextRankCost;
}

export function canWashEquip(facts: IEquipPartCostFacts): boolean {
    if (facts.washLibCount < EQUIP_WASH_MIN_LIB_COUNT) return false;
    if (facts.washCost === null || facts.washCost <= 0) return false;
    return facts.ownedMaterial >= facts.washCost;
}

export function equipPartRedDots(facts: IEquipPartCostFacts): IEquipPartRedDots {
    const strengthen = canStrengthenEquip(facts);
    const upgrade = canUpgradeEquip(facts);
    const wash = canWashEquip(facts);
    return { partId: facts.partId, strengthen, upgrade, wash, any: strengthen || upgrade || wash };
}

export function buildEquipRedDots(facts: readonly IEquipPartCostFacts[]): IEquipRedDots {
    const byPart = new Map<number, IEquipPartCostFacts>();
    for (const item of facts) byPart.set(item.partId, item);
    const parts: IEquipPartRedDots[] = [];
    let strengthen = false;
    let upgrade = false;
    let wash = false;
    for (let partId = 1; partId <= ROLE_EQUIP_PART_COUNT; partId += 1) {
        const fact = byPart.get(partId);
        const dots = fact
            ? equipPartRedDots(fact)
            : { partId, strengthen: false, upgrade: false, wash: false, any: false };
        parts.push(dots);
        strengthen = strengthen || dots.strengthen;
        upgrade = upgrade || dots.upgrade;
        wash = wash || dots.wash;
    }
    return { parts, strengthen, upgrade, wash, any: strengthen || upgrade || wash };
}

export function emptyEquipRedDots(): IEquipRedDots {
    return buildEquipRedDots([]);
}
