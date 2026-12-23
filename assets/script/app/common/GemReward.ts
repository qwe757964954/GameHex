const GEM_ICON_ROOT = 'icons/gem';

export const GEM_TABLE = 'gem';

export const GEM_QUALITY_TABLE = 'gemQuality';

export interface IGemRow {
    readonly resId: number;
    readonly name: string;
}

export interface IGemQualityRow {
    readonly quality: number;
    readonly name: string;
    readonly icon: string;
}

export interface IGemTables {
    readonly gems: ReadonlyMap<number, IGemRow>;
    readonly qualities: ReadonlyMap<number, IGemQualityRow>;
}

export interface IGemRewardInfo {
    readonly quality: number;
    readonly iconPath: string;
}

export function parseGemRows(rows: readonly unknown[] | null | undefined): Map<number, IGemRow> {
    const map = new Map<number, IGemRow>();
    for (const raw of rows ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = Math.floor(Number(row.resId) || 0);
        if (resId <= 0) continue;
        map.set(resId, { resId, name: typeof row.desc === 'string' ? row.desc : '' });
    }
    return map;
}

export function parseGemQualityRows(rows: readonly unknown[] | null | undefined): Map<number, IGemQualityRow> {
    const map = new Map<number, IGemQualityRow>();
    for (const raw of rows ?? []) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const quality = Math.floor(Number(row.quality) || 0);
        if (quality <= 0) continue;
        map.set(quality, {
            quality,
            name: typeof row.desc === 'string' ? row.desc : '',
            icon: typeof row.icon === 'string' ? row.icon : '',
        });
    }
    return map;
}

export function gemBaseResIdOf(resId: number): number {
    const value = Math.floor(Number(resId) || 0);
    if (value <= 0) return 0;
    return Math.floor(value / 10000) * 10000;
}

export function gemQualityOfResId(resId: number): number {
    const value = Math.floor(Number(resId) || 0);
    const attrId = value % 10000;
    if (attrId <= 0) return 0;
    return Math.floor(attrId / 1000) + 1;
}

export function gemQualityIconPath(icon: string): string {
    return icon ? `${GEM_ICON_ROOT}/${icon}` : '';
}

export function gemRewardOf(
    resId: number,
    quality: number | undefined,
    tables: IGemTables | null | undefined,
): IGemRewardInfo | null {
    if (!tables) return null;
    const value = Math.floor(Number(resId) || 0);
    if (value <= 0) return null;

    const exact = tables.gems.get(value);
    const base = exact ? value : gemBaseResIdOf(value);
    const gem = exact ?? (base > 0 ? tables.gems.get(base) : undefined);
    if (!gem) return null;

    const fromPayload = Math.floor(Number(quality) || 0);
    const want = fromPayload > 0 ? fromPayload : gemQualityOfResId(value);
    const qualityRow = tables.qualities.get(want) ?? tables.qualities.get(1);
    const resolvedQuality = want > 0 ? want : qualityRow ? qualityRow.quality : 1;
    const iconPath = gemQualityIconPath(qualityRow?.icon ?? '');
    return { quality: resolvedQuality, iconPath };
}
