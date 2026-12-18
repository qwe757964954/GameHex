export const EQUIP_DECOMPOSE_MAX = 99;

export const EQUIP_DECOMPOSE_QUALITY_MAX = 7;

export const EQUIP_DECOMPOSE_DEFAULT_GAIN_PER = 70;

export interface IEquipDecomposeFacts {
    readonly uniqueId: string;
    readonly rank: number;
    readonly quality: number;
    readonly decompose: number;
    readonly equipped: boolean;
}

export interface IEquipDecomposeFilter {
    readonly rank: number;
    readonly quality: number;
}

export function equipDecomposeGain(
    rankDecompose: number,
    costNum: number,
    gainPer: number = EQUIP_DECOMPOSE_DEFAULT_GAIN_PER,
): number {
    const base = Math.max(0, Math.floor(rankDecompose) || 0);
    const invested = Math.max(0, Math.floor(costNum) || 0);
    const per = Number.isFinite(gainPer) && gainPer > 0 ? gainPer : EQUIP_DECOMPOSE_DEFAULT_GAIN_PER;
    return base + Math.floor(invested * per / 100);
}

export function decomposeFitsFilter(
    rank: number,
    quality: number,
    filter: IEquipDecomposeFilter,
): boolean {
    const rankLimit = Number.isFinite(filter.rank) ? filter.rank : -1;
    const qualityLimit = Number.isFinite(filter.quality) ? filter.quality : -1;
    if (rankLimit >= 0 && rank > rankLimit) return false;
    if (qualityLimit >= 0 && quality > qualityLimit) return false;
    return true;
}

export function decomposeRankOptions(entries: readonly IEquipDecomposeFacts[]): number[] {
    const ranks = new Set<number>();
    for (const entry of entries) {
        if (entry.equipped || !entry.uniqueId) continue;
        const rank = Math.floor(entry.rank);
        if (Number.isFinite(rank) && rank > 0) ranks.add(rank);
    }
    return [...ranks].sort((a, b) => a - b);
}

export function autoSelectDecompose(
    entries: readonly IEquipDecomposeFacts[],
    filter: IEquipDecomposeFilter,
    limit: number = EQUIP_DECOMPOSE_MAX,
): string[] {
    const max = Math.max(1, Math.floor(limit) || EQUIP_DECOMPOSE_MAX);
    const out: string[] = [];
    for (const entry of entries) {
        if (entry.equipped || !entry.uniqueId) continue;
        if (!decomposeFitsFilter(entry.rank, entry.quality, filter)) continue;
        out.push(entry.uniqueId);
        if (out.length >= max) break;
    }
    return out;
}

export interface IDecomposeToggleResult {
    readonly selected: readonly string[];
    readonly rejected: 'limit' | null;
}

export function toggleDecomposeSelection(
    selected: readonly string[],
    uniqueId: string,
    limit: number = EQUIP_DECOMPOSE_MAX,
): IDecomposeToggleResult {
    const id = String(uniqueId ?? '');
    if (!id) return { selected: selected.slice(), rejected: null };
    const next = selected.slice();
    const index = next.indexOf(id);
    if (index >= 0) {
        next.splice(index, 1);
        return { selected: next, rejected: null };
    }
    const max = Math.max(1, Math.floor(limit) || EQUIP_DECOMPOSE_MAX);
    if (next.length >= max) return { selected: next, rejected: 'limit' };
    next.push(id);
    return { selected: next, rejected: null };
}

export interface IDecomposeSummary {
    readonly ids: readonly string[];
    readonly count: number;
    readonly gain: number;
}

export function summarizeDecompose(
    entries: readonly IEquipDecomposeFacts[],
    selectedIds: readonly string[],
    limit: number = EQUIP_DECOMPOSE_MAX,
): IDecomposeSummary {
    const wanted = new Set(selectedIds.map(id => String(id ?? '')).filter(Boolean));
    const max = Math.max(1, Math.floor(limit) || EQUIP_DECOMPOSE_MAX);
    const ids: string[] = [];
    let gain = 0;
    for (const entry of entries) {
        if (entry.equipped || !entry.uniqueId || !wanted.has(entry.uniqueId)) continue;
        ids.push(entry.uniqueId);
        gain += Math.max(0, Math.floor(entry.decompose) || 0);
        if (ids.length >= max) break;
    }
    return { ids, count: ids.length, gain };
}

export function normalizeDecomposeIds(
    ids: readonly (string | number)[],
    limit: number = EQUIP_DECOMPOSE_MAX,
): string[] {
    const max = Math.max(1, Math.floor(limit) || EQUIP_DECOMPOSE_MAX);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of ids) {
        const id = String(raw ?? '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
        if (out.length >= max) break;
    }
    return out;
}

export function decomposeMissingIds(
    requested: readonly string[],
    removed: readonly string[],
): string[] {
    const removedSet = new Set(removed.map(id => String(id ?? '')).filter(Boolean));
    return requested.filter(id => !removedSet.has(String(id ?? '')));
}
