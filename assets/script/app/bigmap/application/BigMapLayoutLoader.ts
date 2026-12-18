import { devLog } from '../../../framework/log/DevLog';
import { JsonAsset } from 'cc';
import type { AssetLoadOptions, AssetService } from '../../../core/asset/AssetService';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import { resolveBigMapLayout, withBigMapLayoutWorldSize, type IBigMapLayout } from '../model/BigMapLayout';
import type { IBigMapConfig } from '../model/BigMapTypes';
import { completeBigMapCampLayout } from '../model/BigMapCampWorld';

const BIGMAP_LAYOUT_DIR = 'config/bigmap-maps';

export function bigMapLayoutPath(worldId: number): string {
    return worldId === 1 ? `${BIGMAP_LAYOUT_DIR}/bigMap`
        : `${BIGMAP_LAYOUT_DIR}/world_${String(worldId).padStart(2, '0')}`;
}

export async function loadBigMapLayout(
    assets: AssetService,
    config: IBigMapConfig,
    options?: AssetLoadOptions,
): Promise<IBigMapLayout | null> {
    const path = bigMapLayoutPath(config.world.worldId);
    try {

        if (!(await assets.has(path, JsonAsset, options))) {
            devLog(`[BigMap] 没有布局文件，按种子生成世界：${path}`);
            return null;
        }
        const asset = await assets.load(path, JsonAsset, options);

        const resolved = resolveBigMapLayout(asset.json, config);
        if (!resolved.layout) {
            console.warn(`[BigMap] ${resolved.reason}，回退种子生成：${path}`);
            return null;
        }

        return completeBigMapCampLayout(withBigMapLayoutWorldSize(config, resolved.layout), resolved.layout);
    } catch (error) {
        if (isResourceLoadCancelled(error)) throw error;
        console.warn(`[BigMap] 布局加载失败，回退种子生成：${path}`, error);
        return null;
    }
}
