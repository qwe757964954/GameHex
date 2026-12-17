import {
    ART_ROOT, COMMON_ART_ROOT, DECOR_ART_ROOT, MAIN_ART_ROOT,
    MAIN_CITY_ART_ROOT, TERRITORY_BUILDING_ART_ROOT,
} from '../../ArtPaths';
import { BigMapResType } from '../model/BigMapTypes';

const LEGACY_BUNDLE_IMAGE_PREFIX = 'image/bigmap/';

export function toBigMapArtPath(path: string): string {

    if (!path || typeof path !== 'string') return '';
    return path.startsWith(LEGACY_BUNDLE_IMAGE_PREFIX)
        ? `image/${path.slice(LEGACY_BUNDLE_IMAGE_PREFIX.length)}`
        : path;
}

export const BIGMAP_CONCEPT_ROOT = 'image/concept';

export const BIGMAP_BASE_TILE_GRASS = 'image/buildings/hex_flat';

export const BIGMAP_BASE_TILE_DIRT = 'image/buildings/img_land_02';

export const BIGMAP_BASE_FALLBACK_ART = 'image/buildings/camp_outpost';

const BIGMAP_CONCEPT_SPRITE_ROOT = `${BIGMAP_CONCEPT_ROOT}/sprites`;

export const BIGMAP_STAMINA_ART = `${BIGMAP_CONCEPT_ROOT}/stamina`;

export const BIGMAP_RES_ICON_ART: Readonly<Record<BigMapResType, string>> = Object.freeze({
    [BigMapResType.Grain]: `${BIGMAP_CONCEPT_ROOT}/top_grain`,
    [BigMapResType.Wood]: `${BIGMAP_CONCEPT_ROOT}/top_wood`,
    [BigMapResType.Iron]: `${BIGMAP_CONCEPT_ROOT}/top_iron`,
    [BigMapResType.Coin]: `${BIGMAP_CONCEPT_ROOT}/top_coin`,
    [BigMapResType.Stamina]: BIGMAP_STAMINA_ART,
});

const BIGMAP_WORLD_CAMP_ART: Readonly<Record<number, readonly string[]>> = {
    1: ['image/buildings/camp_outpost', 'image/buildings/camp_outpost_2'],
    2: ['image/buildings/camp_mist_fort', 'image/buildings/camp_mist_fort_2'],
    3: ['image/buildings/camp_legion', 'image/buildings/camp_legion_2'],
    4: ['image/buildings/camp_abyss'],
    5: ['image/buildings/camp_rot_tower', 'image/buildings/camp_rot_tower_2'],
    6: ['image/buildings/camp_lava'],
    7: ['image/buildings/camp_sky'],
    8: ['image/buildings/camp_sun_throne'],
};

export const BIGMAP_WORLD_HOME_ART = 'image/buildings/camp_home';

export const BIGMAP_WORLD_CITY_ART = 'image/buildings/camp_legion';

export const BIGMAP_WORLD_MONSTER_ART = `${TERRITORY_BUILDING_ART_ROOT}/territory_boss_v1`;

export const BIGMAP_DECOR_ROCK_ART = `${DECOR_ART_ROOT}/wasteland/st2`;
export const BIGMAP_DECOR_GRASS_ART = `${DECOR_ART_ROOT}/wasteland/cao`;

export const BIGMAP_TILED_BG_ART = `${ART_ROOT}/bigMapBG`;

export const BIGMAP_BASE_BG_ART = `${ART_ROOT}/baseMapBG`;

export const BIGMAP_LEGACY_WASTELAND_BG = `${ART_ROOT}/wasteland_background`;

export function worldCampArtFor(iconPath: string, campId: number): string {
    const path = toBigMapArtPath(iconPath);
    if (!path.startsWith(`${BIGMAP_CONCEPT_SPRITE_ROOT}/`)) return path;

    const id = Number.isFinite(campId) ? Math.abs(Math.trunc(campId)) : 0;
    const group = BIGMAP_WORLD_CAMP_ART[Math.floor(id / 100)];
    if (!group || group.length === 0) return BIGMAP_WORLD_CITY_ART;
    return group[id % group.length] ?? BIGMAP_WORLD_CITY_ART;
}

export const BIGMAP_PLATE_KEYS = ['monster', 'city', 'self', 'other'] as const;
export type IBigMapPlateKey = typeof BIGMAP_PLATE_KEYS[number];

export const BIGMAP_PLATE_FILES = {
    monster: `${BIGMAP_CONCEPT_ROOT}/plate_monster`,
    city: `${BIGMAP_CONCEPT_ROOT}/plate_city`,
    self: `${BIGMAP_CONCEPT_ROOT}/plate_self`,
    other: `${BIGMAP_CONCEPT_ROOT}/plate_other`,
} as const satisfies Record<IBigMapPlateKey, string>;

export const BIGMAP_PLATE_FLAG_FILE = `${BIGMAP_CONCEPT_ROOT}/plate_flag`;

export const BIGMAP_COMMON_ART_ROOT = COMMON_ART_ROOT;

export const BIGMAP_MAIN_CITY_ART_ROOT = MAIN_CITY_ART_ROOT;

export const BIGMAP_MAIN_HUD_ART_ROOT = `${MAIN_ART_ROOT}/hud`;

export const BIGMAP_HUD_UI_KEYS = ['mode_frame', 'mode_base', 'mode_world', 'button'] as const;
export type IBigMapHudUiKey = typeof BIGMAP_HUD_UI_KEYS[number];

export const BIGMAP_HUD_UI_FILES = {
    mode_frame: `${BIGMAP_MAIN_HUD_ART_ROOT}/hud_task_tab`,
    mode_base: `${BIGMAP_MAIN_CITY_ART_ROOT}/nav_territory`,
    mode_world: `${BIGMAP_MAIN_HUD_ART_ROOT}/hud_mode_world`,
    button: `${BIGMAP_MAIN_CITY_ART_ROOT}/btn_quick_fight`,
} as const satisfies Record<IBigMapHudUiKey, string>;
