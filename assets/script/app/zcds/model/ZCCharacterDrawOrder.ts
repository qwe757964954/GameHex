export type ZCCharacterTier = 0 | 1 | 2;

export const ZC_CHARACTER_TIER_SUMMON: ZCCharacterTier = 0;
export const ZC_CHARACTER_TIER_GROUND: ZCCharacterTier = 1;
export const ZC_CHARACTER_TIER_AIR: ZCCharacterTier = 2;

export function zcCharacterTierOf(input: {
    readonly summon?: boolean;
    readonly flying?: boolean;
    readonly monster?: boolean;
}): ZCCharacterTier {
    if (input.summon === true) return ZC_CHARACTER_TIER_SUMMON;
    if (input.monster === true || input.flying === true) return ZC_CHARACTER_TIER_AIR;
    return ZC_CHARACTER_TIER_GROUND;
}

export interface IZCCharacterDrawOrder {
    readonly tier: ZCCharacterTier;
    readonly y: number;
    readonly id: number;
}

export function zcCharacterDrawOrder(a: IZCCharacterDrawOrder, b: IZCCharacterDrawOrder): number {
    if (a.tier !== b.tier) return a.tier - b.tier;

    const ay = Number.isFinite(a.y) ? a.y : 0;
    const by = Number.isFinite(b.y) ? b.y : 0;
    if (ay !== by) return by - ay;
    return a.id - b.id;
}
