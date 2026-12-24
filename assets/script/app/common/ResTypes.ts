import {
    COMMON_ICON_ART_ROOT,
    EQUIP_ICON_ART_ROOT,
    RESOURCE_ICON_ART_ROOT,
    spriteFramePath,
    spriteFramePathOf,
} from '../ArtPaths';
import { toCount } from '../../core/value/Coerce';
import { asRow, parseRowsToMap } from '../../core/table/RowParse';
import type { IResGoodsInfo } from '../../core/types/Reward';

export type { IResGoodsInfo };

export const RES_BAR_MAX_SLOTS = 5;

export enum ResBarEvent {
    SlotClick = 'ResBar.SlotClick',
    /** 某资源不足（如领地银币不足）：对应那一格的数字闪红 + 跳动。 */
    Shortage = 'ResBar.Shortage',
}

export interface IResBarSlotClickEvent {
    readonly key: string;
}

export interface IResBarShortageEvent {
    readonly key: string;
}

const MAX_PRE_DEPTH = 8;

export interface IResPropertyRow {
    readonly resId?: unknown;
    readonly key?: unknown;
    readonly name?: unknown;
    readonly icon?: unknown;
    readonly quality?: unknown;
}

export interface IOpenRefRow {
    readonly refId?: unknown;
    readonly resShowType?: unknown;
    readonly preResId?: unknown;
    readonly url?: unknown;
}

export const FALLBACK_RES_ICON_ART: Readonly<Record<string, string>> = Object.freeze({
    gold: '图标_铜币',
    gem: '图标_灵石',
    end: '图标_体力',
    coin: '图标_钻石',
    exp: '图标_经验值',
});

export const ROLE_PROPERTY_ICON_ROOT_OVERRIDE: Readonly<Record<string, string>> = Object.freeze({
    '图标_联盟贡献': COMMON_ICON_ART_ROOT,
    '图标_补天神石': COMMON_ICON_ART_ROOT,
});

export function resIconRoot(name: string): string {
    return ROLE_PROPERTY_ICON_ROOT_OVERRIDE[name] ?? RESOURCE_ICON_ART_ROOT;
}

export function parseResKeys(text: string): readonly string[] {
    if (!text) return [];
    return text
        .split(',')
        .map((one) => one.trim())
        .filter((one) => one !== '');
}

function textOf(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

export function resKeyOfRefId(rows: readonly IResPropertyRow[] | null | undefined, refId: unknown): string {
    const want = toCount(refId);
    if (!rows || want <= 0) return '';
    for (const row of rows) {
        if (!row) continue;
        if (toCount(row.resId) === want) return textOf(row.key);
    }
    return '';
}

export function resIconOfKey(rows: readonly IResPropertyRow[] | null | undefined, key: unknown): string {
    const want = textOf(key);
    if (!rows || want === '') return '';
    for (const row of rows) {
        if (!row) continue;
        if (textOf(row.key) === want) return textOf(row.icon);
    }
    return '';
}

export function resRefIdOfKey(rows: readonly IResPropertyRow[] | null | undefined, key: unknown): number {
    const want = textOf(key);
    if (!rows || want === '') return 0;
    for (const row of rows) {
        if (!row) continue;
        if (textOf(row.key) === want) return toCount(row.resId);
    }
    return 0;
}

export function resIconArt(key: unknown, rows?: readonly IResPropertyRow[] | null): string {
    const name = textOf(key);
    if (name === '') return '';
    return resIconOfKey(rows, name) || FALLBACK_RES_ICON_ART[name] || '';
}

export function openRowOfRefId(
    openRows: readonly IOpenRefRow[] | null | undefined,
    refId: unknown,
): IOpenRefRow | null {
    const want = toCount(refId);
    if (!openRows || want <= 0) return null;
    for (const row of openRows) {
        if (!row) continue;
        if (toCount(row.refId) === want) return row;
    }
    return null;
}

export function resShowTypeOf(row: IOpenRefRow | null | undefined): readonly number[] {
    const raw = row?.resShowType;
    if (!Array.isArray(raw)) return [];
    const out: number[] = [];
    for (const one of raw) {
        const id = toCount(one);
        if (id > 0) out.push(id);
    }
    return out;
}

export function resolveResBarRefIds(
    refId: unknown,
    openRows: readonly IOpenRefRow[] | null | undefined,
): readonly number[] {
    let current = toCount(refId);
    for (let depth = 0; depth < MAX_PRE_DEPTH && current > 0; depth++) {
        const row = openRowOfRefId(openRows, current);
        if (!row) return [];
        const showType = resShowTypeOf(row);
        if (showType.length > 0) return showType;
        current = toCount(row.preResId);
    }
    return [];
}

export interface IItemRefRow {
    readonly resId?: unknown;
    readonly name?: unknown;
    readonly icon?: unknown;
    readonly quality?: unknown;
}

export function parseItemRows(rows: readonly unknown[]): Map<number, IResGoodsInfo> {
    const parsed = parseRowsToMap(rows, (row) => {
        const resId = toCount(row.resId);
        if (resId <= 0) return null;
        return {
            resId,
            info: {
                name: typeof row.name === 'string' ? row.name : '',
                quality: toCount(row.quality),
                icon: typeof row.icon === 'string' ? row.icon : '',
                iconIsPath: true,
            },
        };
    }, (one) => one.resId, { keep: 'last' });
    const map = new Map<number, IResGoodsInfo>();
    for (const one of parsed.values()) map.set(one.resId, one.info);
    return map;
}

export function parseRolePropertyRows(rows: readonly unknown[]): Map<number, IResGoodsInfo> {
    const map = new Map<number, IResGoodsInfo>();
    for (const raw of rows ?? []) {
        const row = asRow(raw);
        if (!row) continue;
        const resId = toCount(row.resId);
        if (resId <= 0) continue;
        map.set(resId, {
            name: typeof row.name === 'string' ? row.name : '',
            quality: toCount(row.quality),
            icon: typeof row.icon === 'string' ? row.icon : '',
            iconIsPath: false,
        });
    }
    return map;
}

export function equipIconArtPath(icon: unknown): string {
    const name = typeof icon === 'string' ? icon.trim() : '';
    return name ? `${EQUIP_ICON_ART_ROOT}/${name}` : '';
}

export function parseEquipRows(rows: readonly unknown[]): Map<number, IResGoodsInfo> {
    const out = new Map<number, IResGoodsInfo>();
    for (const raw of rows ?? []) {
        const row = asRow(raw);
        if (!row) continue;
        const resId = toCount(row.resId);
        if (resId <= 0) continue;
        out.set(resId, {
            name: typeof row.name === 'string' ? row.name : '',
            quality: toCount(row.quality),
            icon: equipIconArtPath(row.icon),
            iconIsPath: true,
        });
    }
    return out;
}

/** 旧版 / 配表遗留奖励 id → 当前装备表 resId。 */
const REWARD_RES_ID_ALIASES: Readonly<Record<number, number>> = {
    14001: 401116,
};

export function normalizeRewardResId(resId: number): number {
    return REWARD_RES_ID_ALIASES[resId] ?? resId;
}

export function rewardGoodsOf(
    resId: number,
    items: ReadonlyMap<number, IResGoodsInfo>,
    resources: ReadonlyMap<number, IResGoodsInfo>,
): IResGoodsInfo | null {
    return items.get(resId) ?? resources.get(resId) ?? null;
}
export enum ResBarCell {
    RoleProperty = 'roleProperty',
    Item = 'item',
    Unknown = 'unknown',
}

export interface IResBarCell {
    readonly refId: number;
    readonly kind: ResBarCell.RoleProperty | ResBarCell.Item | ResBarCell.Unknown;
    readonly key: string;
    readonly icon: string;
    readonly iconIsPath: boolean;
    readonly name: string;
}

export function itemRowOfResId(
    rows: readonly IItemRefRow[] | null | undefined,
    resId: unknown,
): IItemRefRow | null {
    const want = toCount(resId);
    if (!rows || want <= 0) return null;
    for (const row of rows) {
        if (!row) continue;
        if (toCount(row.resId) === want) return row;
    }
    return null;
}

export function resBarCellOfRefId(
    refId: number,
    propRows: readonly IResPropertyRow[] | null | undefined,
    itemRows?: readonly IItemRefRow[] | null,
): IResBarCell {
    const prop = propRows?.find((row) => row && toCount(row.resId) === refId);
    if (prop) {
        return {
            refId,
            kind: ResBarCell.RoleProperty,
            key: textOf(prop.key),
            icon: textOf(prop.icon),
            iconIsPath: false,
            name: textOf(prop.name),
        };
    }
    const item = itemRowOfResId(itemRows, refId);
    if (item) {
        return {
            refId,
            kind: ResBarCell.Item,
            key: '',
            icon: textOf(item.icon),
            iconIsPath: true,
            name: textOf(item.name),
        };
    }
    return { refId, kind: ResBarCell.Unknown, key: '', icon: '', iconIsPath: false, name: '' };
}

export function resBarIconSpritePath(cell: IResBarCell | null | undefined): string {
    const name = textOf(cell?.icon);
    if (!name) return '';
    return cell?.iconIsPath
        ? spriteFramePathOf(name)
        : spriteFramePath(resIconRoot(name), name);
}

export function resolveResBarCells(
    refId: unknown,
    openRows: readonly IOpenRefRow[] | null | undefined,
    propRows: readonly IResPropertyRow[] | null | undefined,
    itemRows?: readonly IItemRefRow[] | null,
): readonly IResBarCell[] {
    const seen = new Set<number>();
    const cells: IResBarCell[] = [];
    for (const id of resolveResBarRefIds(refId, openRows)) {
        if (seen.has(id)) continue;
        seen.add(id);
        cells.push(resBarCellOfRefId(id, propRows, itemRows));
    }
    return cells;
}

export function unknownResIds(cells: readonly IResBarCell[]): readonly number[] {
    return cells.filter((cell) => cell.kind === ResBarCell.Unknown).map((cell) => cell.refId);
}
