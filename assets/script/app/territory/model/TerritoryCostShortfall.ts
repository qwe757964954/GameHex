import type { TerritoryWallet } from './TerritorySaveStore';


export function territoryCostShort(balance: number | undefined, cost: number | undefined): boolean {
    if (typeof cost !== 'number' || !Number.isFinite(cost) || cost <= 0) return false;
    if (typeof balance !== 'number' || !Number.isFinite(balance)) return false;
    return balance < cost;
}

interface ITerritoryUnlockCost {
    readonly silverCost: number;
    readonly staminaCost: number;
}

export interface ITerritoryUnlockShortfall {
    readonly silver: boolean;
    readonly stamina: boolean;
}

export function territoryUnlockShortfall(
    wallet: Readonly<TerritoryWallet> | null | undefined,
    cost: ITerritoryUnlockCost | null | undefined,
): ITerritoryUnlockShortfall {
    return {
        silver: territoryCostShort(wallet?.silver, cost?.silverCost),
        stamina: territoryCostShort(wallet?.stamina, cost?.staminaCost),
    };
}
