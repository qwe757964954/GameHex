import { SpriteFrame } from 'cc';
import type { IControllerResources } from '../../framework/controller/ControllerBase';
import { bundleForPath } from '../../core/asset/BundleCatalog';
import { spriteFramePathOf } from '../ArtPaths';
import { itemQualityFrameRelPath } from '../itemdetail/ItemDetailArtLoader';
import type { IShowRewardEntry as IRewardEntry } from './RewardEntries';

export interface IRewardFrames {
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
}

async function loadControllerRewardFrame(resources: IControllerResources, path: string): Promise<SpriteFrame | null> {
    try {
        return await resources.assets.load(spriteFramePathOf(path), SpriteFrame, { bundle: bundleForPath(path) });
    } catch (error) {
        if (!resources.scope.disposed) console.warn(`[RewardFrameLoader] 奖励图加载失败：${path}`, error);
        return null;
    }
}

export async function loadRewardFramesOf(entry: IRewardEntry, resources: IControllerResources): Promise<IRewardFrames> {
    const qualityFrameRel = itemQualityFrameRelPath(entry.quality);
    const [qualityFrame, iconFrame] = await Promise.all([
        loadControllerRewardFrame(resources, qualityFrameRel),
        entry.iconPath ? loadControllerRewardFrame(resources, entry.iconPath) : Promise.resolve(null),
    ]);
    return { qualityFrame, iconFrame };
}