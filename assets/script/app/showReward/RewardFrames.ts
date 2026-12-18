import type { IControllerResources } from '../../framework/controller/ControllerBase';
import type { ConfigService } from '../../core/config/ConfigService';
import { bundleForPath } from '../../core/asset/BundleCatalog';
import { spriteFramePathOf } from '../ArtPaths';
import { itemQualityFrameRelPath, loadItemIconArt, loadItemQualityFrame } from '../itemdetail/ItemDetailArtLoader';
import { SpriteFrame } from 'cc';
import { RefUtil } from '../../framework/ref/RefUtil';
import { parseItemRows, parseRolePropertyRows, type IResGoodsInfo as IActivityGoodsInfo } from '../common/ResTypes';
import { parseCmdGoodsList, rewardEntryOf, sortRewardEntries, type IShowRewardEntry as IRewardEntry } from '../common/RewardEntries';
import {
    GEM_QUALITY_TABLE,
    GEM_TABLE,
    parseGemQualityRows,
    parseGemRows,
    type IGemTables,
} from '../common/GemReward';
import { ROLE_PROPERTY_TABLE, ITEM_TABLE } from '../../core/config/TableNames';

export interface IRewardFrames {
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
}

export interface IRewardGoodsTables {
    readonly items: Map<number, IActivityGoodsInfo>;
    readonly resources: Map<number, IActivityGoodsInfo>;
    readonly gems: IGemTables;
}

export async function loadRewardGoodsTables(configs?: ConfigService): Promise<IRewardGoodsTables> {
    const [itemRows, resourceRows, gemRows, gemQualityRows] = await Promise.all([
        configs ? configs.getTable(ITEM_TABLE) : RefUtil.instance.getRefAllAsync(ITEM_TABLE),
        configs ? configs.getTable(ROLE_PROPERTY_TABLE) : RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE),
        configs ? configs.getTable(GEM_TABLE) : RefUtil.instance.getRefAllAsync(GEM_TABLE),
        configs ? configs.getTable(GEM_QUALITY_TABLE) : RefUtil.instance.getRefAllAsync(GEM_QUALITY_TABLE),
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

async function loadControllerRewardFrame(resources: IControllerResources, path: string): Promise<SpriteFrame | null> {
    try {
        return await resources.assets.load(spriteFramePathOf(path), SpriteFrame, { bundle: bundleForPath(path) });
    } catch (error) {
        if (!resources.scope.disposed) console.warn(`[RewardFrames] 奖励图加载失败：${path}`, error);
        return null;
    }
}

export async function loadRewardFramesOf(entry: IRewardEntry, resources?: IControllerResources): Promise<IRewardFrames> {
    const qualityFrameRel = itemQualityFrameRelPath(entry.quality);
    const [qualityFrame, iconFrame] = await Promise.all([
        resources ? loadControllerRewardFrame(resources, qualityFrameRel) : loadItemQualityFrame(entry.quality),
        entry.iconPath ? (resources ? loadControllerRewardFrame(resources, entry.iconPath) : loadItemIconArt(entry.iconPath)) : Promise.resolve(null),
    ]);
    return { qualityFrame, iconFrame };
}

export function loadRewardFrames(entries: readonly IRewardEntry[], resources?: IControllerResources): Promise<IRewardFrames[]> {
    return Promise.all(entries.map((entry) => loadRewardFramesOf(entry, resources)));
}

export async function resolveCmdGoodsFrames(
    raw: unknown,
    resources?: IControllerResources,
): Promise<{ entry: IRewardEntry; frames: IRewardFrames }[]> {
    const goods = parseCmdGoodsList(raw);
    if (!goods.length) return [];
    const tables = await loadRewardGoodsTables(resources?.configs);
    const entries = sortRewardEntries(goods.map((one) => rewardEntryOf(one, tables.items, tables.resources, tables.gems)));
    const frames = await loadRewardFrames(entries, resources);
    return entries.map((entry, index) => ({ entry, frames: frames[index] }));
}
