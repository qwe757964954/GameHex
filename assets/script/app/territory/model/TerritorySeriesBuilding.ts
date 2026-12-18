export interface ITerritorySeriesBuildingSpec {
    readonly prefab: string;
    readonly tapLoops: number;
}

export const TERRITORY_SERIES_BUILDINGS: Readonly<Record<number, ITerritorySeriesBuildingSpec>> = Object.freeze({
    69006: Object.freeze({ prefab: 'ui/territory/TerritoryYymm', tapLoops: 2 }),
    69009: Object.freeze({ prefab: 'ui/territory/TerritoryCampfire', tapLoops: 0 }),
});

export const TERRITORY_SERIES_BUILDING_PREFABS: Readonly<Record<number, string>> = Object.freeze(
    Object.keys(TERRITORY_SERIES_BUILDINGS).reduce<Record<number, string>>((acc, key) => {
        acc[Number(key)] = TERRITORY_SERIES_BUILDINGS[Number(key)].prefab;
        return acc;
    }, {}),
);

export function territorySeriesBuildingPrefabPath(buildId: number): string | null {
    if (!Number.isFinite(buildId)) return null;
    return TERRITORY_SERIES_BUILDING_PREFABS[buildId] ?? null;
}

export function territorySeriesBuildingTapLoops(buildId: number): number {
    if (!Number.isFinite(buildId)) return 0;
    const spec = TERRITORY_SERIES_BUILDINGS[buildId];
    if (!spec) return 0;
    const loops = spec.tapLoops;
    return Number.isFinite(loops) && loops > 0 ? Math.floor(loops) : 0;
}

export interface ITerritorySeriesFrameBox {
    readonly nodeHeight: number;
    readonly canvasHeight: number;
    readonly offsetY: number;
    readonly trimHeight: number;
}

export function territorySeriesBottomInset(box: ITerritorySeriesFrameBox): number {
    const { nodeHeight, canvasHeight, offsetY, trimHeight } = box;
    if (!(nodeHeight > 0) || !(canvasHeight > 0) || !Number.isFinite(offsetY) || !(trimHeight > 0)) return 0;
    return (canvasHeight / 2 + offsetY - trimHeight / 2) * (nodeHeight / canvasHeight);
}

export function territorySeriesBottomLift(
    icon: ITerritorySeriesFrameBox,
    series: ITerritorySeriesFrameBox,
): number {
    if (!isCompleteFrameBox(icon) || !isCompleteFrameBox(series)) return 0;
    const lift = (series.nodeHeight - icon.nodeHeight) / 2
        + territorySeriesBottomInset(icon)
        - territorySeriesBottomInset(series);
    return Number.isFinite(lift) ? lift : 0;
}

function isCompleteFrameBox(box: ITerritorySeriesFrameBox): boolean {
    return box.nodeHeight > 0 && box.canvasHeight > 0 && box.trimHeight > 0 && Number.isFinite(box.offsetY);
}

