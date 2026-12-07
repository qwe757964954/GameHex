import { SpriteFrame } from 'cc';
import type { AssetService } from '../../../core/asset/AssetService';
import { bundleForPath } from '../../../core/asset/BundleCatalog';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { spriteFramePathOf } from '../../ArtPaths';
import {
    BIGMAP_RES_ORDER,
    type BigMapResType, type IBigMapBuildingConfig, type IBigMapCampConfig,
} from '../model/BigMapTypes';
import {
    BIGMAP_BASE_BG_ART, BIGMAP_BASE_FALLBACK_ART, BIGMAP_BASE_TILE_DIRT, BIGMAP_BASE_TILE_GRASS,
    BIGMAP_DECOR_GRASS_ART, BIGMAP_DECOR_ROCK_ART,
    BIGMAP_HUD_UI_FILES, BIGMAP_HUD_UI_KEYS, BIGMAP_LEGACY_WASTELAND_BG,
    BIGMAP_PLATE_FILES, BIGMAP_PLATE_FLAG_FILE, BIGMAP_PLATE_KEYS, BIGMAP_RES_ICON_ART,
    BIGMAP_TILED_BG_ART, BIGMAP_WORLD_CITY_ART, BIGMAP_WORLD_HOME_ART,
    BIGMAP_WORLD_MONSTER_ART, toBigMapArtPath, worldCampArtFor,
    type IBigMapHudUiKey, type IBigMapPlateKey,
} from './BigMapArtCatalog';

export interface IBigMapArt {
    readonly background: SpriteFrame | null;
    /** 世界坐标连续平铺底图；缺失时回退布局背景，地皮仍独立绘制。 */
    readonly tiledBackground: SpriteFrame | null;
    /**
     * 基地整幅背景（「主基地地图」）：有构图的 1:1 大图，以 `SIMPLE` 铺基地 `mapSize`。
     *
     * 与 {@link tiledBackground} 叠用 —— 整幅图盖住中心，平移出图的四边仍由平铺沙地兜住，
     * 否则玩家把镜头拖到边缘会看到纯色底。
     */
    readonly baseBackground: SpriteFrame | null;
    readonly ground: SpriteFrame | null;
    readonly groundVariants: readonly (SpriteFrame | null)[];
    readonly home: SpriteFrame | null;
    readonly city: SpriteFrame | null;
    readonly monster: SpriteFrame | null;
    readonly rock: SpriteFrame | null;
    readonly grass: SpriteFrame | null;
    /** 基地地皮：直接用对局白色蒙版 `hex_flat`（130×119 / 面 123×90，运行时白色 alpha 80）；泥土暂未使用。 */
    readonly baseTileGrass: SpriteFrame | null;
    readonly baseTileDirt: SpriteFrame | null;
    readonly buildings: ReadonlyMap<number, SpriteFrame | null>;
    readonly camps: ReadonlyMap<number, SpriteFrame | null>;
    /** 据点名条（按归属四选一）与「谁占着」小旗。缺图时标记退回手画角标，不影响布局。 */
    readonly plates: ReadonlyMap<IBigMapPlateKey, SpriteFrame | null>;
    readonly plateFlag: SpriteFrame | null;
    /** 领地页 HUD 同款按钮 / 模式木牌（`image/common` + `image/main/city` / `image/main/hud`）。缺图时上层退回手画底，不影响布局。 */
    readonly hud: ReadonlyMap<IBigMapHudUiKey, SpriteFrame | null>;
    readonly resources: ReadonlyMap<BigMapResType, SpriteFrame | null>;
}

/**
 *只装配表现资源；世界视图优先连续底图，缺图时回退 JSON 背景；地图坐标和规则只来自布局链。
 *
 *@param resourceIcons 资源类型 → 背包道具图标路径（`item.icon`，来自 `bigmapResource.itemId`）。
 *  有就走背包那份图，没有 / 加载失败退回 `BIGMAP_RES_ICON_ART`（`image/concept/top_*`，与顶栏同一套）。
 *@param buildingConfigs 基地建筑配置。优先用表里的 `baseBuildIcon`（`building.icon`），
 *  没配 / 加载失败才退回通用建筑图（`BIGMAP_BASE_FALLBACK_ART`）。
 *
 *   2026-11-06 之前这里写死「只按类型使用现有图片，baseBuildIcon 不接入加载」——
 *  而 `bigmapBuilding.json` 当时根本没有这一列，所以两层都退概念图，玩家看到的是
 *  同一张通用图。现在链路已经接通，策划在表里补上 `baseBuildIcon` 之后无需改代码即生效。
 */
export async function loadBigMapArt(
    assets: AssetService,
    scope: ResourceScope,
    background = '',
    resourceIcons: ReadonlyMap<BigMapResType, string> = new Map(),
    buildingConfigs: ReadonlyMap<number, IBigMapBuildingConfig> = new Map(),
    campConfigs: ReadonlyMap<number, IBigMapCampConfig> = new Map(),
): Promise<IBigMapArt> {
    const fetchFrame = async (path: string, quiet = false): Promise<SpriteFrame | null> => {
        try {
            const framePath = spriteFramePathOf(path);
            const options = { scope, bundle: bundleForPath(path) };
            if (scope.disposed) return null;
            // 这里原来 `has()` 为 false 时静默 return null，日志里什么都看不到 ——
            //排查「美术没显示」时会被误导成「加载没问题」。未命中必须留痕。
            //
            //`quiet` 只给表驱动且可能整列未入库的入口用（`baseBuildIcon`）：那一列现在
            //23 座建筑都还没出图，逐条 warn 会在每次进大地图刷一屏、把真正的缺失淹掉。
            //这类「配了但图还没进库」属于预期状态，静默回退概念图即可。
            const exists = await assets.has(framePath, SpriteFrame, options);
            if (scope.disposed) return null;
            if (!exists) {
                if (!quiet) console.warn(`[BigMap] 资源未命中（has=false）：${framePath} bundle=${options.bundle}`);
                return null;
            }
            const frame = await assets.load(framePath, SpriteFrame, options);
            return scope.disposed ? null : frame;
        } catch (error) {
            if (!scope.disposed && !quiet) console.warn(`[BigMap] 美术加载失败，保留地形和标记兜底：${path}`, error);
            return null;
        }
    };
    const requests = new Map<string, Promise<SpriteFrame | null>>();
    const load = (rawPath: string, quiet = false): Promise<SpriteFrame | null> => {
        //空路径只可能是上游数据漏字段；这里直接落 null，别让它拼成 `/spriteFrame` 再打一条误导性的未命中日志。
        if (!rawPath || scope.disposed) return Promise.resolve(null);
        //归一化放在去重之前：同一张图新旧两种写法只加载一次。
        const path = toBigMapArtPath(rawPath);
        const existing = requests.get(path);
        if (existing) return existing;
        const request = fetchFrame(path, quiet);
        requests.set(path, request);
        return request;
    };
    const terrainTask = Promise.all([
        background && toBigMapArtPath(background) !== BIGMAP_LEGACY_WASTELAND_BG
            ? load(background) : Promise.resolve(null),
        load(BIGMAP_WORLD_HOME_ART),
        load(BIGMAP_WORLD_CITY_ART),
        load(BIGMAP_WORLD_MONSTER_ART),
        load(BIGMAP_DECOR_ROCK_ART),
        load(BIGMAP_DECOR_GRASS_ART),
        load(BIGMAP_TILED_BG_ART),
        //基地整幅背景缺失不致命（`BigMapBaseView` 会隐藏该层、退回只有平铺沙地的老观感），
        //但**不能静默**：少一层装饰背景只有肉眼看得出来，日志干净就等于排查从零开始。
        load(BIGMAP_BASE_BG_ART),
    ]);
    /**
     *表里配了 `baseBuildIcon` 但没加载到的（建筑 id:路径）。
     *
     * 单条未命中走 `quiet` 不打日志（整列没入库时 23 条会把真问题淹掉），
     *但必须汇总留一条：否则「读表了但全回退概念图」这种状态在日志里完全不可见，
     *排查时只能靠猜（2026-11-06 就是踩了这个 —— 用户说"还是旧资源"，而日志一片干净）。
     */
    const missedIcons: string[] = [];
    const buildingTask = Promise.all(Array.from(buildingConfigs.values()).map(async (building) => {
        //① 表里的 `baseBuildIcon` 优先：它才是「这座建筑长什么样」的唯一真源。
        //   路径口径与 `campIcon` 一致（相对 resources / bundle 内路径），统一过 `load`
        //   ⇒ 旧前缀归一、按 bundle 路由、命中检查都在一处，不另写一套加载分支。
        if (building.icon) {
            const frame = await load(building.icon, true);
            if (frame) return [building.id, frame] as const;
            missedIcons.push(`${building.id}:${building.icon}`);
        }
        //② 没配 / 图还没入库 ⇒ 退回一张通用建筑图。
        //   2026-11-12 删掉了按 `baseBuildType` 对 8 张概念图的旧兜底（那 8 张已随新美术删库），
        //   现在只有 71017 会走到这里。
        return [building.id, await load(BIGMAP_BASE_FALLBACK_ART)] as const;
    }));
    const campTask = Promise.all(Array.from(campConfigs.values()).map(async (camp) => (
        //`campIcon` 现在还是概念占位图（8 张），按据点段换成新美术；
        //换成真实图名后 `worldCampArtFor` 原样返回，不用再动这里。
        [camp.campId, camp.iconPath ? await load(worldCampArtFor(camp.iconPath, camp.campId)) : null] as const
    )));
    const hudTask = Promise.all(BIGMAP_HUD_UI_KEYS.map(async (key) => {
        //按钮的九宫边 / 圆角走各自 `.png.meta` 的导入设置，不在这里覆写 ——
        //覆写会和导入设置打架，改一次图就错一次（`btn_quick_fight` 本来就没有九宫边）。
        const frame = await load(BIGMAP_HUD_UI_FILES[key]);
        return [key, frame] as const;
    }));
    const resourceTask = Promise.all(BIGMAP_RES_ORDER.map(async (key) => {
        //背包道具图标优先：`item.icon` 是相对 resources 的路径（`icons/item/xxx`），
        //`load` 补 `/spriteFrame`，bundle 由 `BundleCatalog` 路由到 `main-pages`。
        const itemIcon = resourceIcons.get(key);
        if (itemIcon) {
            const frame = await load(itemIcon);
            if (frame) return [key, frame] as const;
        }
        //没配 itemId / 表还没导 / 图缺失 ⇒ 退回同一套顶栏图标（`concept/top_*`），绝不留空图标。
        //2026-11-26 起 item 表 18501-18504 已改指这套图，兜底与正式配置同源，不会两套观感。
        return [key, await load(BIGMAP_RES_ICON_ART[key])] as const;
    }));
    const baseTask = Promise.all([
        load(BIGMAP_BASE_TILE_GRASS), load(BIGMAP_BASE_TILE_DIRT),
    ]);
    //名条是整条原尺寸贴图，走自己的加载分支、不参与任何九宫覆写（见 `BIGMAP_PLATE_KEYS` 注释）。
    const plateTask = Promise.all(BIGMAP_PLATE_KEYS.map(async (key) => (
        [key, await load(BIGMAP_PLATE_FILES[key])] as const
    )));
    const plateFlagTask = load(BIGMAP_PLATE_FLAG_FILE);
    const [[backdrop, home, city, monster, rock, grass, tiledBackground, baseBackground], buildingEntries,
        hudEntries, resourceEntries, [baseTileGrass, baseTileDirt], campEntries,
        plateEntries, plateFlag] = await Promise.all([
        terrainTask, buildingTask, hudTask, resourceTask, baseTask, campTask, plateTask, plateFlagTask,
    ]);
    const buildings = new Map(buildingEntries);
    if (!scope.disposed && missedIcons.length > 0) {
        const sample = missedIcons.slice(0, 4).join('、');
        console.warn(`[BigMap] ${missedIcons.length} 座建筑的 baseBuildIcon 没加载到，已回退通用建筑图：${sample}`
            + `${missedIcons.length > 4 ? ' …' : ''}（检查路径是否在 resources / 对应 bundle 下）`);
    }
    return { background: backdrop, tiledBackground, baseBackground, ground: null,
        groundVariants: [], home: home ?? buildings.get(71001) ?? null, city, monster,
        rock, grass,
        baseTileGrass, baseTileDirt, buildings,
        camps: new Map(campEntries.map(([id, frame]) => [id, frame ?? city])),
        hud: new Map(hudEntries), plates: new Map(plateEntries), plateFlag,
        resources: new Map(resourceEntries) };
}
