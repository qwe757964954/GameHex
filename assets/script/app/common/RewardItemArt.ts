import type { SpriteFrame } from 'cc';
import { CARD_LEVEL_UP_TABLE, EQUIP_TABLE, ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { RefUtil } from '../../framework/ref/RefUtil';
import { itemQualityFrameRelPath } from '../itemdetail/ItemDetailArtLoader';
import { cardItemIdsOf, itemFrameQualityOf } from '../itemdetail/ItemDetailTable';
import {
    GEM_QUALITY_TABLE,
    GEM_TABLE,
    gemRewardOf,
    parseGemQualityRows,
    parseGemRows,
    type IGemTables,
} from './GemReward';
import {
    normalizeRewardResId,
    parseEquipRows,
    ResBarCell,
    resBarCellOfRefId,
    resBarIconSpritePath,
    type IItemRefRow,
    type IResPropertyRow,
} from './ResTypes';
import type { IResGoodsInfo } from '../../core/types/Reward';
import { createSessionSpriteFrameCache } from './SpriteFrameCache';

export interface IRewardItemArt {
    readonly isGem: boolean;
    readonly framePath: string;
    readonly iconPath: string;
}

const EMPTY_GEM_TABLES: IGemTables = { gems: new Map(), qualities: new Map() };

const frameCache = createSessionSpriteFrameCache('RewardItemView');

let propRows: readonly IResPropertyRow[] = [];
let itemRows: readonly IItemRefRow[] = [];
let propRowById: ReadonlyMap<number, IResPropertyRow> = new Map<number, IResPropertyRow>();
let itemRowById: ReadonlyMap<number, IItemRefRow> = new Map<number, IItemRefRow>();
let equipInfoById: ReadonlyMap<number, IResGoodsInfo> = new Map<number, IResGoodsInfo>();
let cardItemIds: ReadonlySet<number> = new Set<number>();
let gemTables: IGemTables = EMPTY_GEM_TABLES;
let tablesLoading: Promise<void> | null = null;
let tableRevision = 0;

function indexRows<T extends { readonly resId?: unknown }>(
    rows: readonly (T | null | undefined)[],
): ReadonlyMap<number, T> {
    const map = new Map<number, T>();
    for (const row of rows) {
        if (!row) continue;
        const id = Number(row.resId);
        if (Number.isFinite(id) && !map.has(id)) map.set(id, row);
    }
    return map;
}

async function loadTables(): Promise<void> {
    const revision = tableRevision;
    const [props, items, levelUp, gems, gemQualities, equips] = await Promise.all([
        RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE).catch(() => null),
        RefUtil.instance.getRefAllAsync(ITEM_TABLE).catch(() => null),
        RefUtil.instance.getRefAllAsync(CARD_LEVEL_UP_TABLE).catch(() => null),
        RefUtil.instance.getRefAllAsync(GEM_TABLE).catch(() => null),
        RefUtil.instance.getRefAllAsync(GEM_QUALITY_TABLE).catch(() => null),
        RefUtil.instance.getRefAllAsync(EQUIP_TABLE).catch(() => null),
    ]);
    if (revision !== tableRevision) return;
    if (props == null || items == null) {
        tablesLoading = null;
        return;
    }
    propRows = props as IResPropertyRow[];
    itemRows = items as IItemRefRow[];
    propRowById = indexRows(propRows);
    itemRowById = indexRows(itemRows);
    equipInfoById = parseEquipRows(equips ?? []);
    cardItemIds = cardItemIdsOf(levelUp as readonly { readonly costCardID?: unknown }[] | null);
    gemTables = {
        gems: parseGemRows(gems as readonly unknown[] | null),
        qualities: parseGemQualityRows(gemQualities as readonly unknown[] | null),
    };
}

function qualityOf(resId: number): number {
    const prop = propRowById.get(resId);
    const item = itemRowById.get(resId);
    const quality = Number(prop?.quality ?? item?.quality);
    return Number.isFinite(quality) && quality >= 1 ? Math.floor(quality) : 1;
}

export function isRewardItemGemSync(resId: number, qualityOverride: number): boolean {
    return gemRewardOf(resId, qualityOverride, gemTables) !== null;
}

export async function resolveRewardItemArt(
    rawResId: number,
    qualityOverride: number,
    iconOverride: string,
): Promise<IRewardItemArt> {
    const resId = normalizeRewardResId(rawResId);
    await (tablesLoading ??= loadTables());
    const gem = gemRewardOf(resId, qualityOverride, gemTables);
    const cell = resBarCellOfRefId(resId, propRows, itemRows);
    const equip = gem || cell.kind !== ResBarCell.Unknown ? null : equipInfoById.get(resId) ?? null;
    const quality = gem
        ? gem.quality
        : qualityOverride > 0 ? qualityOverride : equip ? equip.quality : qualityOf(resId);
    const frameQuality = itemFrameQualityOf(quality, !gem && cardItemIds.has(resId));
    const iconPath = gem?.iconPath || iconOverride || equip?.icon || resBarIconSpritePath(cell);
    return {
        isGem: gem !== null,
        framePath: itemQualityFrameRelPath(frameQuality),
        iconPath,
    };
}

export function loadRewardItemFrame(path: string): Promise<SpriteFrame | null> {
    return path ? frameCache.load(path) : Promise.resolve(null);
}

export function releaseRewardItemArt(): void {
    tableRevision += 1;
    tablesLoading = null;
    propRows = [];
    itemRows = [];
    propRowById = new Map<number, IResPropertyRow>();
    itemRowById = new Map<number, IItemRefRow>();
    equipInfoById = new Map<number, IResGoodsInfo>();
    cardItemIds = new Set<number>();
    gemTables = EMPTY_GEM_TABLES;
    frameCache.clear();
}
