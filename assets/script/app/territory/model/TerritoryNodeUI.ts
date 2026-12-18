import { TERRITORY_SITE_TYPE, type TerritorySite } from './TerritoryMapConfig';
import { territoryPatrolAnchorByCell } from './TerritoryMonsterPatrol';


const NODE_SITE_TYPES: readonly TERRITORY_SITE_TYPE[] = [
    TERRITORY_SITE_TYPE.Stage,
    TERRITORY_SITE_TYPE.Boss,
    TERRITORY_SITE_TYPE.AsyncPvp,
];

export function isTerritoryNodeSite(site: TerritorySite): boolean {
    return NODE_SITE_TYPES.includes(site.type);
}

function hasBuilding(site: TerritorySite): boolean {
    return typeof site.buildingId === 'string' && site.buildingId.trim() !== '';
}

function nodeGroups(sites: readonly TerritorySite[]): Map<string, TerritorySite[]> {
    const groups = new Map<string, TerritorySite[]>();
    for (const site of sites) {
        if (!isTerritoryNodeSite(site)) continue;
        const key = (site.configId ?? '').trim();
        if (key === '') continue;
        const list = groups.get(key);
        if (list) list.push(site);
        else groups.set(key, [site]);
    }
    return groups;
}

export function territoryNodeCarrierByCell(sites: readonly TerritorySite[]): ReadonlyMap<number, number> {
    const out = new Map<number, number>();
    for (const list of nodeGroups(sites).values()) {
        let carrier: number | null = null;
        for (let i = 0; i < list.length; i++) {
            if (hasBuilding(list[i])) {
                carrier = list[i].cellId;
                break;
            }
        }
        for (const site of list) {
            const target = carrier ?? site.cellId;
            out.set(site.cellId, target);
            for (const cell of site.footprint) out.set(cell, target);
        }
    }
    for (const [cell, anchor] of territoryPatrolAnchorByCell(sites)) out.set(cell, anchor);
    return out;
}

export function territoryNodeStateCellByCell(
    sites: readonly TerritorySite[],
): ReadonlyMap<number, number> {
    const out = new Map<number, number>();
    for (const list of nodeGroups(sites).values()) {
        const carriers: TerritorySite[] = [];
        for (let i = 0; i < list.length; i++) {
            if (hasBuilding(list[i])) carriers.push(list[i]);
        }
        if (carriers.length > 1) continue;
        const anchor = carriers.length === 1 ? carriers[0].cellId : list[0].cellId;
        for (const site of list) {
            out.set(site.cellId, anchor);
            for (const cell of site.footprint ?? []) out.set(cell, anchor);
        }
    }
    return out;
}

export function territoryNodeGreyCells(
    sites: readonly TerritorySite[],
    blocked: ReadonlySet<number>,
): ReadonlySet<number> {
    const out = new Set<number>();
    for (const list of nodeGroups(sites).values()) {
        let buildingCount = 0;
        for (let i = 0; i < list.length; i++) {
            if (hasBuilding(list[i])) {
                buildingCount += 1;
                if (buildingCount > 1) break;
            }
        }
        if (buildingCount > 1) continue;
        const cells = new Set<number>();
        for (const site of list) {
            cells.add(site.cellId);
            for (const cell of site.footprint ?? []) cells.add(cell);
        }
        let anyBlocked = false;
        for (const cell of cells) {
            if (blocked.has(cell)) { anyBlocked = true; break; }
        }
        if (!anyBlocked) continue;
        for (const cell of cells) {
            if (!blocked.has(cell)) out.add(cell);
        }
    }
    return out;
}

export function territoryNodeLockCells(
    sites: readonly TerritorySite[],
    lockedCells: readonly number[] | undefined,
): ReadonlySet<number> {
    const out = new Set<number>();
    if (!lockedCells || lockedCells.length === 0) return out;
    const carrier = territoryNodeCarrierByCell(sites);
    for (const cellId of lockedCells) out.add(carrier.get(cellId) ?? cellId);
    return out;
}

export function territoryNodeMutedCells(sites: readonly TerritorySite[]): ReadonlySet<number> {
    const muted = new Set<number>();
    if (!sites.length) return muted;
    for (const list of nodeGroups(sites).values()) {
        if (list.length < 2) continue;
        const carriers: TerritorySite[] = [];
        for (let i = 0; i < list.length; i++) {
            if (hasBuilding(list[i])) carriers.push(list[i]);
        }
        if (carriers.length === 0 || carriers.length === list.length) continue;
        const carrierCells = new Set<number>();
        for (const site of carriers) {
            carrierCells.add(site.cellId);
            for (const cell of site.footprint) carrierCells.add(cell);
        }
        for (const site of list) {
            if (carriers.includes(site)) continue;
            const cells = site.footprint.length ? site.footprint : [site.cellId];
            for (const cell of cells) {
                if (carrierCells.has(cell)) continue;
                muted.add(cell);
            }
        }
    }
    for (const [cell, anchor] of territoryPatrolAnchorByCell(sites)) {
        if (cell !== anchor) muted.add(cell);
    }
    return muted;
}
