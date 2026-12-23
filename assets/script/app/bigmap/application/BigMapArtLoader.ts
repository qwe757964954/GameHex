import { Prefab, SpriteFrame } from 'cc';
import type { AssetService } from '../../../core/asset/AssetService';
import { bundleForPath } from '../../../core/asset/BundleCatalog';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { spriteFramePathOf } from '../../ArtPaths';
import { resolveRewardItemArt } from '../../common/RewardItemArt';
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

    readonly tiledBackground: SpriteFrame | null;

    readonly baseBackground: SpriteFrame | null;
    readonly ground: SpriteFrame | null;
    readonly groundVariants: readonly (SpriteFrame | null)[];
    readonly home: SpriteFrame | null;
    readonly city: SpriteFrame | null;
    readonly monster: SpriteFrame | null;
    readonly rock: SpriteFrame | null;
    readonly grass: SpriteFrame | null;

    readonly baseTileGrass: SpriteFrame | null;
    readonly baseTileDirt: SpriteFrame | null;
    readonly buildings: ReadonlyMap<number, SpriteFrame | null>;
    readonly camps: ReadonlyMap<number, SpriteFrame | null>;

    readonly plates: ReadonlyMap<IBigMapPlateKey, SpriteFrame | null>;
    readonly plateFlag: SpriteFrame | null;

    readonly hud: ReadonlyMap<IBigMapHudUiKey, SpriteFrame | null>;
    readonly resources: ReadonlyMap<BigMapResType, SpriteFrame | null>;
}

export function loadBigMapMonsterModel(assets: AssetService, scope: ResourceScope, path: string): Promise<Prefab> {
    return assets.load(path, Prefab, { scope });
}

export async function loadBigMapRewardArt(assets: AssetService, scope: ResourceScope, resId: number) {
    const art = await resolveRewardItemArt(resId, 0, '');
    if (scope.disposed) return { frame: null, icon: null };
    const load = (path: string) => path
        ? assets.load(spriteFramePathOf(path), SpriteFrame, { scope }) : Promise.resolve(null);
    const [frame, icon] = await Promise.all([load(art.framePath), load(art.iconPath)]);
    return { frame, icon };
}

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

        if (!rawPath || scope.disposed) return Promise.resolve(null);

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

        load(BIGMAP_BASE_BG_ART),
    ]);

    const missedIcons: string[] = [];
    const buildingTask = Promise.all(Array.from(buildingConfigs.values()).map(async (building) => {

        if (building.icon) {
            const frame = await load(building.icon, true);
            if (frame) return [building.id, frame] as const;
            missedIcons.push(`${building.id}:${building.icon}`);
        }

        return [building.id, await load(BIGMAP_BASE_FALLBACK_ART)] as const;
    }));
    const campTask = Promise.all(Array.from(campConfigs.values()).map(async (camp) => (

        [camp.campId, camp.iconPath ? await load(worldCampArtFor(camp.iconPath, camp.campId)) : null] as const
    )));
    const hudTask = Promise.all(BIGMAP_HUD_UI_KEYS.map(async (key) => {

        const frame = await load(BIGMAP_HUD_UI_FILES[key]);
        return [key, frame] as const;
    }));
    const resourceTask = Promise.all(BIGMAP_RES_ORDER.map(async (key) => {

        const itemIcon = resourceIcons.get(key);
        if (itemIcon) {
            const frame = await load(itemIcon);
            if (frame) return [key, frame] as const;
        }

        return [key, await load(BIGMAP_RES_ICON_ART[key])] as const;
    }));
    const baseTask = Promise.all([
        load(BIGMAP_BASE_TILE_GRASS), load(BIGMAP_BASE_TILE_DIRT),
    ]);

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
