export const TERRITORY_BUILDING_LIFT_PX: Readonly<Record<number, number>> = Object.freeze({
    69004: 15,
    69023: 3,
    69024: 15,
    69025: 15,
});

export function territoryBuildingLift(buildId: number): number {
    if (!Number.isFinite(buildId)) return 0;
    const lift = TERRITORY_BUILDING_LIFT_PX[buildId];
    return typeof lift === 'number' && Number.isFinite(lift) ? lift : 0;
}
