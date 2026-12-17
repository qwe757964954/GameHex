export function zcNumericEnumValues<T extends number>(source: object): T[] {
    return Object.values(source).filter((value): value is T => typeof value === 'number');
}
