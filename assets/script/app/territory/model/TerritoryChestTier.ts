
export enum TERRITORY_CHEST_TIER {
    Weak = 'weak',
    Medium = 'medium',
    Strong = 'strong',
}

export const TERRITORY_CHEST_WEAK_BELOW = 100;

export const TERRITORY_CHEST_MEDIUM_MAX = 1000;

export interface ITerritoryChestRewardLike {
    readonly resId?: number;
    readonly amount?: number;
}

export function territoryChestTotal(rewards: readonly ITerritoryChestRewardLike[] | null | undefined): number {
    if (!rewards || rewards.length === 0) return 0;
    let total = 0;
    for (const reward of rewards) {
        if (!reward) continue;
        const amount = Number(reward.amount);
        if (!Number.isFinite(amount) || amount <= 0) continue;
        total += amount;
    }
    return total;
}

export function territoryChestTierOf(total: number): TERRITORY_CHEST_TIER {
    if (!Number.isFinite(total)) return TERRITORY_CHEST_TIER.Weak;
    if (total < TERRITORY_CHEST_WEAK_BELOW) return TERRITORY_CHEST_TIER.Weak;
    if (total <= TERRITORY_CHEST_MEDIUM_MAX) return TERRITORY_CHEST_TIER.Medium;
    return TERRITORY_CHEST_TIER.Strong;
}

export function territoryChestTierOfRewards(
    rewards: readonly ITerritoryChestRewardLike[] | null | undefined,
): TERRITORY_CHEST_TIER | null {
    if (!rewards || rewards.length === 0) return null;
    const total = territoryChestTotal(rewards);
    if (total <= 0) return null;
    return territoryChestTierOf(total);
}

const TERRITORY_FIXED_TILE_SOUND_LARGE_ABOVE = 1000;

export function territoryFixedTileSoundIsLarge(
    rewards: readonly ITerritoryChestRewardLike[] | null | undefined,
): boolean {
    return territoryChestTotal(rewards) > TERRITORY_FIXED_TILE_SOUND_LARGE_ABOVE;
}
