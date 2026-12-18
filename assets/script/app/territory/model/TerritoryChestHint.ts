import { type TerritorySite, isTerritoryChestSite, TERRITORY_SITE_TYPE } from './TerritoryMapConfig';



export interface ITerritoryChestHintProgress {
    isCellUnlocked(cellId: number): boolean;
    isOwned(cellId: number): boolean;
}

export function territoryChestUnlockId(site: TerritorySite): number {
    const matched = /^(?:fixedResource|patrolChest)_(\d+)$/.exec(String(site.id));
    if (matched) return Number(matched[1]);
    const trailing = /(\d+)\s*$/.exec(String(site.id));
    return trailing ? Number(trailing[1]) : site.cellId;
}

export function territoryChestShowsHint(site: TerritorySite, progress: ITerritoryChestHintProgress): boolean {
    if (site.type !== TERRITORY_SITE_TYPE.FixedResource) return false;
    return progress.isCellUnlocked(site.cellId) && !progress.isOwned(site.cellId);
}

export function territoryChestHintCell(
    sites: readonly TerritorySite[],
    progress: ITerritoryChestHintProgress,
    revealedCells: readonly number[],
): number | null {
    const revealed = new Set(revealedCells);
    let best: { cellId: number; unlockId: number } | null = null;
    for (const site of sites) {
        if (!revealed.has(site.cellId)) continue;
        if (!territoryChestShowsHint(site, progress)) continue;
        const unlockId = territoryChestUnlockId(site);
        if (!best || unlockId > best.unlockId || (unlockId === best.unlockId && site.cellId < best.cellId)) {
            best = { cellId: site.cellId, unlockId };
        }
    }
    return best ? best.cellId : null;
}

export function territoryPrerequisiteChestCell(
    site: TerritorySite,
    sites: readonly TerritorySite[],
    progress: ITerritoryChestHintProgress,
): number | null {
    const required = site.unlock.requiredCells;
    if (!required.length) return null;

    const claimed = new Map<number, number>();   
    const fallback = new Map<number, number>();
    for (const cell of required) {
        if (progress.isOwned(cell)) continue;
        let chest: TerritorySite | null = null;
        for (let i = 0; i < sites.length; i++) {
            const candidate = sites[i];
            if (isTerritoryChestSite(candidate) && (candidate.cellId === cell || candidate.footprint.includes(cell))) {
                chest = candidate;
                break;
            }
        }
        if (!chest) continue;
        const unlockId = territoryChestUnlockId(chest);
        const claimable = progress.isCellUnlocked(chest.cellId) && !progress.isOwned(chest.cellId);
        (claimable ? claimed : fallback).set(chest.cellId, unlockId);
    }

    const pool = claimed.size > 0 ? claimed : fallback;
    let best: { cellId: number; unlockId: number } | null = null;
    for (const [cellId, unlockId] of pool) {
        if (!best || unlockId > best.unlockId || (unlockId === best.unlockId && cellId < best.cellId)) {
            best = { cellId, unlockId };
        }
    }
    return best ? best.cellId : null;
}

export const TERRITORY_CHEST_HINT_SECONDS = 1.5;
export const TERRITORY_CHEST_HINT_HOPS = 3;
export const TERRITORY_CHEST_HINT_HEIGHT = 14;
export const TERRITORY_CHEST_HINT_HOP_DECAY = 0.25;

export function territoryChestHintBounceOffset(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_CHEST_HINT_SECONDS) return 0;
    const hopSeconds = TERRITORY_CHEST_HINT_SECONDS / TERRITORY_CHEST_HINT_HOPS;
    const index = Math.floor(elapsed / hopSeconds);
    const phase = (elapsed - index * hopSeconds) / hopSeconds;
    const decay = Math.max(0, 1 - index * TERRITORY_CHEST_HINT_HOP_DECAY);
    return TERRITORY_CHEST_HINT_HEIGHT * Math.sin(phase * Math.PI) * decay;
}
