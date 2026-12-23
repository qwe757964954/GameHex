import { RefUtil } from '../../framework/ref/RefUtil';
import { readRefRowsSafe } from '../common/TableRead';
import { normalizeRewardResId, resBarCellOfRefId, resBarIconSpritePath, equipIconArtPath } from '../common/ResTypes';
import {
    accessRefsOf,
    itemNumberTextOf,
    parseItemRows,
    parseItemRow,
    parseItemTypeRows,
    parseViewTypeRows,
    qualityNameOf,
} from './ItemDetailTable';
import type {
    IItemAccessRef,
    IItemRow,
} from './ItemDetailTable';

import { EQUIP_TABLE, GAME_CONFIG_TABLE, ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';

export interface IItemDetailSnapshot {
    readonly row: IItemRow | null;
    readonly number: number;
    readonly typeName: string;
    readonly qualityName: string;
    readonly numberText: string;
    readonly accessRefs: readonly IItemAccessRef[];
}

export interface IItemDetailRepository {
    load(resId: number, owned: number): Promise<IItemDetailSnapshot>;
    loadItemRow(resId: number): Promise<IItemRow | null>;
}

const readRows = (table: string): Promise<unknown[]> => readRefRowsSafe(RefUtil.instance, table, 'ItemDetail');

const ITEM_TYPE_TABLE = 'itemType';

async function readQualityNameCsv(): Promise<string> {
    try {
        const row = await RefUtil.instance.getRefAsync(GAME_CONFIG_TABLE, 'key', 'qualityname');
        const value = (row as { value?: unknown } | null)?.value;
        return typeof value === 'string' ? value : '';
    } catch (error) {
        console.warn('[ItemDetail] 读 gameConfig.qualityname 失败', error);
        return '';
    }
}

class ItemDetailRepositoryImpl implements IItemDetailRepository {
    async load(rawResId: number, owned: number): Promise<IItemDetailSnapshot> {
        const resId = normalizeRewardResId(rawResId);
        const [itemRows, viewTypeRows, itemTypeRows, qualityCsv] = await Promise.all([
            readRows(ITEM_TABLE),
            readRows('viewtype'),
            readRows(ITEM_TYPE_TABLE),
            readQualityNameCsv(),
        ]);

        const items = parseItemRows(itemRows);
        const viewTypes = parseViewTypeRows(viewTypeRows);
        const itemTypes = parseItemTypeRows(itemTypeRows);

        let row = items.get(resId) ?? null;
        if (!row) {
            const properties = await readRows(ROLE_PROPERTY_TABLE);
            const raw = properties.find(value => value && typeof value === 'object'
                && Number((value as Record<string, unknown>).resId) === resId);
            if (raw) {
                const property = raw as Record<string, unknown>;
                const icon = resBarIconSpritePath(resBarCellOfRefId(resId, [property]));
                row = parseItemRow({ ...property, desc: property.describe, icon, useJump: 0 });
            }
        }
        if (!row) {
            const equips = await readRows(EQUIP_TABLE);
            const raw = equips.find(value => value && typeof value === 'object'
                && Number((value as Record<string, unknown>).resId) === resId);
            if (raw) {
                const equip = raw as Record<string, unknown>;
                row = parseItemRow({ ...equip, desc: '', icon: equipIconArtPath(equip.icon), useJump: 0 });
            }
        }
        if (!row) {
            console.warn(`[ItemDetail] 物品配置缺失 resId=${resId}（item / roleProperty / equip 均未找到）`);
        }

        const ownedCount = Number.isFinite(owned) ? owned : 0;
        return {
            row,
            number: ownedCount,
            typeName: row ? itemTypes.get(row.type) ?? '' : '',
            qualityName: row ? qualityNameOf(qualityCsv, row.quality) : '',
            numberText: itemNumberTextOf(ownedCount),
            accessRefs: row ? accessRefsOf(viewTypes, row.access) : [],
        };
    }

    async loadItemRow(rawResId: number): Promise<IItemRow | null> {
        const resId = normalizeRewardResId(rawResId);
        const rows = await readRows(ITEM_TABLE);
        return parseItemRows(rows).get(resId) ?? null;
    }
}

export const itemDetailRepository: IItemDetailRepository = new ItemDetailRepositoryImpl();
