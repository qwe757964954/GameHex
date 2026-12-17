import { readConfigNumber } from '../config/ConfigValue';

export type IRow = Record<string, unknown>;

export function asRow(raw: unknown): IRow | null {
    if (!raw || typeof raw !== 'object') return null;
    return raw as IRow;
}

export function collectParsed<T>(
    rows: readonly unknown[],
    build: (row: IRow) => T | null,
): T[] {
    const out: T[] = [];
    for (const raw of rows ?? []) {
        const row = asRow(raw);
        if (!row) continue;
        const value = build(row);
        if (value !== null) out.push(value);
    }
    return out;
}

export function parseRows<T>(
    values: unknown,
    build: (row: IRow) => T | null,
): T[] {
    return Array.isArray(values) ? collectParsed(values, build) : [];
}

export function parseRowsToMap<T>(
    rows: readonly unknown[],
    build: (row: IRow) => T | null,
    keyOf: (value: T) => number,
    options: { readonly keep: 'first' | 'last' },
): Map<number, T> {
    const map = new Map<number, T>();
    for (const raw of rows ?? []) {
        const row = asRow(raw);
        if (!row) continue;
        const value = build(row);
        if (value === null) continue;
        const key = keyOf(value);
        if (!options || options.keep === 'last' || !map.has(key)) {
            map.set(key, value);
        }
    }
    return map;
}

export function parsePrefabSize(value: unknown, field: string): number {
    if (value === null || value === undefined || value === '') return 1;
    const parsed = readConfigNumber(value, field);
    if (parsed <= 0) {
        throw new Error(`${field} 必须是大于 0 的数字，收到 ${parsed}`);
    }
    return parsed;
}
