export const TERRITORY_BUILDING_BEFORE_ART: Readonly<Record<number, string>> = Object.freeze({
    69004: 'image/territory/buildings/territory_outpost_v1_before',
});

export function territoryBuildingBeforeArt(buildId: number): string | null {
    if (!Number.isFinite(buildId)) return null;
    const art = TERRITORY_BUILDING_BEFORE_ART[buildId];
    return typeof art === 'string' && art ? art : null;
}

export const TERRITORY_BUILDING_HEIGHT_FIT_IDS: readonly number[] = Object.freeze([69004]);

export function territoryBuildingHeightFit(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_BUILDING_HEIGHT_FIT_IDS.includes(buildId);
}
