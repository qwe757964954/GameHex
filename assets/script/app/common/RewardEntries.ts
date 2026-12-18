import type { ConfigService } from '../../core/config/ConfigService';
import { ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { toCount } from '../../core/value/Coerce';
import type { IRewardAmount, IResGoodsInfo } from '../../core/types/Reward';
import { GEM_QUALITY_TABLE, GEM_TABLE, gemRewardOf, parseGemQualityRows, parseGemRows, type IGemTables } from './GemReward';
import { parseItemRows, parseRolePropertyRows, rewardGoodsOf } from './ResTypes';
import { resolveRewardIconRef } from './RewardIcon';

export interface ICmdGoodsLike extends IRewardAmount {
    readonly quality?: number;
}

export interface IShowRewardEntry {
    readonly resId: number;
    readonly number: number;
    readonly quality: number;
    readonly iconPath: string;
}

export function toCmdGoods(raw: unknown): ICmdGoodsLike | null {
    if (!raw || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    const resId = toCount(row.resId);
    if (resId <= 0) return null;
    const quality = toCount(row.quality);
    return quality > 0
        ? { resId, number: toCount(row.number), quality }
        : { resId, number: toCount(row.number) };
}

export function parseCmdGoodsList(raw: unknown): ICmdGoodsLike[] {
    const out: ICmdGoodsLike[] = [];
    if (!Array.isArray(raw)) return out;
    for (const one of raw) {
        const goods = toCmdGoods(one);
        if (goods) out.push(goods);
    }
    return out;
}

export function sortRewardEntries(entries: readonly IShowRewardEntry[]): IShowRewardEntry[] {
    return [...entries].sort((a, b) => (b.quality - a.quality) || (a.resId - b.resId));
}

export function rewardIconPathOf(info: IResGoodsInfo | null): string {
    const ref = resolveRewardIconRef(info);
    return ref ? `${ref.root}/${ref.name}` : '';
}

export interface IRewardGoodsTables {
    readonly items: Map<number, IResGoodsInfo>;
    readonly resources: Map<number, IResGoodsInfo>;
    readonly gems: IGemTables;
}

const rewardGoodsTablesCache = new WeakMap<ConfigService, Promise<IRewardGoodsTables>>();

export function loadRewardGoodsTables(configs: ConfigService): Promise<IRewardGoodsTables> {
    const cached = rewardGoodsTablesCache.get(configs);
    if (cached) return cached;
    const task = loadRewardGoodsTablesUncached(configs).catch((error) => {
        if (rewardGoodsTablesCache.get(configs) === task) rewardGoodsTablesCache.delete(configs);
        throw error;
    });
    rewardGoodsTablesCache.set(configs, task);
    return task;
}

async function loadRewardGoodsTablesUncached(configs: ConfigService): Promise<IRewardGoodsTables> {
    const [itemRows, resourceRows, gemRows, gemQualityRows] = await Promise.all([
        configs.getTable(ITEM_TABLE),
        configs.getTable(ROLE_PROPERTY_TABLE),
        configs.getTable(GEM_TABLE),
        configs.getTable(GEM_QUALITY_TABLE),
    ]);
    return {
        items: parseItemRows(itemRows ?? []),
        resources: parseRolePropertyRows(resourceRows ?? []),
        gems: {
            gems: parseGemRows(gemRows ?? []),
            qualities: parseGemQualityRows(gemQualityRows ?? []),
        },
    };
}

export async function resolveCmdGoodsEntries(raw: unknown, configs: ConfigService): Promise<IShowRewardEntry[]> {
    const goods = parseCmdGoodsList(raw);
    if (goods.length === 0) return [];
    const tables = await loadRewardGoodsTables(configs);
    return sortRewardEntries(goods.map((one) => rewardEntryOf(one, tables.items, tables.resources, tables.gems)));
}

export function rewardEntryOf(
    goods: ICmdGoodsLike,
    items: ReadonlyMap<number, IResGoodsInfo>,
    resources: ReadonlyMap<number, IResGoodsInfo>,
    gems?: IGemTables | null,
): IShowRewardEntry {
    const gem = gemRewardOf(goods.resId, goods.quality, gems);
    if (gem) {
        return { resId: goods.resId, number: goods.number, quality: gem.quality, iconPath: gem.iconPath };
    }
    const info = rewardGoodsOf(goods.resId, items, resources);
    return {
        resId: goods.resId,
        number: goods.number,
        quality: info ? info.quality : 1,
        iconPath: rewardIconPathOf(info),
    };
}
