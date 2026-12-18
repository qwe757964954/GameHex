/**
 * `territory-format.js` 的类型声明。
 *
 * 工程 tsconfig 没开 `allowJs`，TS 侧 import 这个 .js 需要同名 .d.ts，
 * 否则 `tests/territory-monster-patrol.test.ts` 只能用 `@ts-ignore` 压掉 TS2307。
 */

export const TERRITORY_MAP_KIND: 'territoryChapter';
export const TERRITORY_VERSION: number;
export const TERRITORY_SITE_TYPES: readonly string[];

export class TerritoryValidationError extends Error {
    readonly issues: string[];
    readonly statusCode: number;
    constructor(issues: string[] | string);
}

export interface ITerritoryMapSite {
    readonly id: string;
    readonly type: string;
    readonly cellId: number;
    readonly footprint: readonly number[];
    readonly [key: string]: unknown;
}

export interface ITerritoryMapData {
    readonly version: number;
    readonly mapKind: string;
    readonly id: string;
    readonly name: string;
    readonly chapterId: number;
    readonly rows: number;
    readonly columns: number;
    readonly startCellId: number;
    readonly defaults: Readonly<Record<string, unknown>>;
    readonly sites: readonly ITerritoryMapSite[];
    readonly [key: string]: unknown;
}

export interface INormalizedTerritoryMap {
    readonly map: ITerritoryMapData;
    readonly warnings: readonly string[];
}

export function cellCoords(cellId: number, rows: number, columns: number): { readonly col: number; readonly row: number };
export function hexNeighbors(cellId: number, rows: number, columns: number): readonly number[];
export const cellIdAt: typeof cellCoords;
export function cellCount(rows: number, columns: number): number;
export function validateTerritoryMap(data: unknown, fallbackId?: string): readonly string[];
export function normalizeTerritoryMap(data: unknown, fallbackId?: string): INormalizedTerritoryMap;