import { parseRowsToMap } from '../../core/table/RowParse';
import { toCount } from '../../core/value/Coerce';

export const QUALITY_NAME_FALLBACK = '普通,精良,优秀,史诗,传说,绝世,神话';

export function qualityNameOf(csv: string | null | undefined, quality: number): string {
    const names = (typeof csv === 'string' && csv.length > 0 ? csv : QUALITY_NAME_FALLBACK).split(',');
    const n = Math.floor(quality);
    if (!Number.isFinite(n)) return names[0] ?? '';
    const index = Math.max(n - 1, 0);
    return names[index] ?? '';
}

export const TITLE_ART_STEPS = ['gray', 'green', 'blue', 'purple', 'yellow', 'red', 'caise'] as const;

export function qualityTitleStepOf(quality: number): string {
    const n = Math.floor(quality);
    if (!Number.isFinite(n) || n < 1 || n > TITLE_ART_STEPS.length) return TITLE_ART_STEPS[0];
    return TITLE_ART_STEPS[n - 1];
}

/** 品质框档数：与 QualityFrameArt.QUALITY_FRAME_LEVELS 一致的 7 档（1 灰白..7 彩）。 */
export const QUALITY_FRAME_COUNT = 7;

export function qualityFrameStepOf(quality: number): number {
    const n = Math.floor(quality);
    if (!Number.isFinite(n) || n < 1) return 1;
    return Math.min(n, QUALITY_FRAME_COUNT);
}

export function qualityFrameSuffixOf(quality: number): string {
    const step = qualityFrameStepOf(quality);
    return step < 10 ? `0${step}` : String(step);
}

export const CARD_ITEM_FRAME_STEP_SHIFT = 1;

export const CARD_ITEM_FRAME_STEP_MAX = 5;

export const BASE_CARD_ITEM_IDS: readonly number[] = Object.freeze([18001, 18002]);

export function cardItemIdsOf(
    rows: readonly { readonly costCardID?: unknown }[] | null | undefined,
): ReadonlySet<number> {
    const ids = new Set<number>(BASE_CARD_ITEM_IDS);
    for (const row of rows ?? []) {
        const resId = Number(row?.costCardID);
        if (Number.isSafeInteger(resId) && resId > 0) ids.add(resId);
    }
    return ids;
}

export function itemFrameQualityOf(quality: number, isCardItem: boolean): number {
    const n = Math.floor(quality);
    const grade = Number.isFinite(n) && n >= 1 ? n : 1;
    if (!isCardItem) return grade;
    return Math.min(grade + CARD_ITEM_FRAME_STEP_SHIFT, CARD_ITEM_FRAME_STEP_MAX);
}

export function itemNumberTextOf(number: number): string {
    if (!Number.isFinite(number) || Math.floor(number) === 0) return '';
    return String(Math.floor(number));
}

export interface IItemRow {
    readonly resId: number;
    readonly name: string;
    readonly desc: string;
    readonly type: number;
    readonly useType: number;
    readonly quality: number;
    readonly icon: string;
    readonly access: readonly number[];
    readonly itemBox: readonly number[];
    readonly useJump: number;
}

function str(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function numList(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    const out: number[] = [];
    for (const item of value) {
        const n = Number(item);
        if (Number.isFinite(n) && n > 0) out.push(n);
    }
    return out;
}

export function parseItemRow(raw: unknown): IItemRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const resId = toCount(row.resId);
    if (resId <= 0) return null;
    return {
        resId,
        name: str(row.name),
        desc: str(row.desc),
        type: toCount(row.type),
        useType: toCount(row.useType),
        quality: Number.isFinite(Number(row.quality)) && Number(row.quality) >= 1 ? toCount(row.quality) : 1,
        icon: str(row.icon),
        access: numList(row.access),
        itemBox: numList(row.itemBox),
        useJump: toCount(row.useJump),
    };
}

export function parseItemRows(rows: readonly unknown[]): Map<number, IItemRow> {
    return parseRowsToMap(rows, parseItemRow, (one) => one.resId, { keep: 'last' });
}

export interface IViewTypeRow {
    readonly resId: number;
    readonly value: string;
}

export function parseItemTypeRows(rows: readonly unknown[]): Map<number, string> {
    const out = new Map<number, string>();
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const type = toCount(row.type);
        const name = str(row.name);
        if (type <= 0 || !name) continue;
        out.set(type, name);
    }
    return out;
}

export function parseViewTypeRows(rows: readonly unknown[]): Map<number, IViewTypeRow> {
    const out = new Map<number, IViewTypeRow>();
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as Record<string, unknown>;
        const resId = toCount(row.resId);
        if (resId <= 0) continue;
        out.set(resId, { resId, value: str(row.value) });
    }
    return out;
}

export interface IItemAccessRef {
    readonly resId: number;
    readonly text: string;
}

export function accessRefsOf(
    viewTypes: ReadonlyMap<number, IViewTypeRow>,
    access: readonly number[],
): IItemAccessRef[] {
    const out: IItemAccessRef[] = [];
    for (const id of access) {
        const row = viewTypes.get(id);
        if (row && row.value) out.push({ resId: id, text: row.value });
    }
    return out;
}

export function accessTextsOf(viewTypes: ReadonlyMap<number, IViewTypeRow>, access: readonly number[]): string[] {
    return accessRefsOf(viewTypes, access).map((ref) => ref.text);
}
