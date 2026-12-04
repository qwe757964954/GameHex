import { JsonAsset } from 'cc';
import type { AssetService } from '../../../core/asset/AssetService';
import { resolveBigMapLayout, withBigMapLayoutWorldSize, type IBigMapLayout } from '../model/BigMapLayout';
import type { IBigMapConfig } from '../model/BigMapTypes';
import { completeBigMapCampLayout } from '../model/BigMapCampWorld';

/**
 *大地图布局文件的加载器（唯一允许碰 `cc` 的布局入口）。
 *
 *与 `TerritoryChapterLoader` 同一套口径：`AssetService` 加载、拿不到就返回 `null`，
 *由调用方（`BigMapModel`）回退种子生成。任何异常都不向外抛 —— 策划把图配错
 *最多是「回到默认地图」，不能把大世界整个打不开。
 *
 *世界 1 使用策划布局 `config/bigmap-maps/bigMap`，尺寸以该布局为准。
 *其余世界沿用 `config/bigmap-maps/world_<worldId 两位>`。
 *不走配置表额外加列：多一列就多一处「导表漏填导致整图不见」的静默失效点。
 */
const BIGMAP_LAYOUT_DIR = 'config/bigmap-maps';

export function bigMapLayoutPath(worldId: number): string {
    return worldId === 1 ? `${BIGMAP_LAYOUT_DIR}/bigMap`
        : `${BIGMAP_LAYOUT_DIR}/world_${String(worldId).padStart(2, '0')}`;
}

export async function loadBigMapLayout(
    assets: AssetService,
    config: IBigMapConfig,
): Promise<IBigMapLayout | null> {
    const path = bigMapLayoutPath(config.world.worldId);
    try {
        //`has` 先探一下：Cocos 对未进构建索引的路径抛的是
        //「Bundle resources doesn't contain xxx」，很容易被当成「资源丢了」去查半天。
        if (!(await assets.has(path, JsonAsset))) {
            console.log(`[BigMap] 没有布局文件，按种子生成世界：${path}`);
            return null;
        }
        const asset = await assets.load(path, JsonAsset);
        //解析、世界 ID、尺寸都走同一条纯函数判据，别再在 loader 里手写一份。
        const resolved = resolveBigMapLayout(asset.json, config);
        if (!resolved.layout) {
            console.warn(`[BigMap] ${resolved.reason}，回退种子生成：${path}`);
            return null;
        }
        //bigMap 的 100×100 是正式地图尺寸；补齐城池也必须使用同一坐标系。
        return completeBigMapCampLayout(withBigMapLayoutWorldSize(config, resolved.layout), resolved.layout);
    } catch (error) {
        console.warn(`[BigMap] 布局加载失败，回退种子生成：${path}`, error);
        return null;
    }
}
