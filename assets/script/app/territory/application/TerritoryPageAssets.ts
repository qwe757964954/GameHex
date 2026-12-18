import { EffectAsset, JsonAsset, Prefab, SpriteFrame, type Material, type sp } from 'cc';
import type { AssetService } from '../../../core/asset/AssetService';
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import { RefUtil } from '../../../framework/ref/RefUtil';
import { MAP_MARKER_BUBBLE_FRAME_PASSED_PATH, MAP_MARKER_BUBBLE_FRAME_PENDING_PATH } from '../../common/MapMarkerBadge';
import { TERRITORY_CHEST_BUBBLE_FRAME_PATH } from '../model/TerritoryChestBubble';
import { TERRITORY_CONDITION_BUBBLE_CHECK_PATH } from '../model/TerritoryConditionBubble';
import {
    TERRITORY_MONSTER_BOX_AURA,
    type TerritoryMonsterBoxAuraKey,
} from '../model/TerritoryMonsterBoxAura';
import { TERRITORY_DECORATION_BUBBLE_FRAME_PATH, TERRITORY_PVP_BUBBLE_AVATAR_FRAME_PATH, TERRITORY_PVP_BUBBLE_LEVEL_FRAME_PATH, TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH, TERRITORY_PVP_CLEAR_BUBBLE_ICON_PATH } from '../model/TerritoryLevelBubble';
import {
    TERRITORY_MONSTER_BOX_ART_SCALE,
    TERRITORY_MONSTER_BOX_MAX_LV,
    TERRITORY_MONSTER_BOX_MIN_LV,
    territoryMonsterBoxArtPath,
} from '../model/TerritoryMonsterBoxSpec';
import { territorySeriesBuildingPrefabPath } from '../model/TerritorySeriesBuilding';
import { territoryBuildingBeforeArt } from '../model/TerritoryBuildingVariant';
import { TERRITORY_START_BUILD_ID, TERRITORY_START_FALLBACK_ART } from '../model/TerritoryStartBuilding';
import {
    BUILDING_ART_ROOT,
    COMMON_ART_ROOT,
    RESOURCE_ICON_ART_ROOT,
    spriteFramePath,
    spriteFramePathOf,
    TERRITORY_ART_ROOT,
    TERRITORY_BUILDING_ART_ROOT,
    TERRITORY_MOWER_SMOKE_ART_ROOT,
    TERRITORY_SEA_ART_ROOT,
} from '../../ArtPaths';
import { TERRITORY_MOWER_SMOKE_FRAME_COUNT } from '../model/TerritoryMowerIdle';
import { TERRITORY_CHARACTER_EMOTE_PATHS } from '../model/TerritoryCharacterEmote';

export interface ITerritoryBattleArt {
    readonly monsterPrefabs?: ReadonlyMap<number, Prefab>;
    readonly patrolRedSkeletons?: ReadonlyMap<number, sp.SkeletonData>;
    readonly monsterPrefabSizes?: ReadonlyMap<number, number>;
    readonly heroPrefabs?: ReadonlyMap<number, Prefab>;
    readonly heroPrefabSizes?: ReadonlyMap<number, number>;
    readonly monsterOutlineMaterial?: Material | null;
    readonly background: SpriteFrame | null;
    readonly seaWaves?: {
        readonly waveA: SpriteFrame | null;
        readonly waveB: SpriteFrame | null;
        readonly effect: EffectAsset | null;
    } | null;
    readonly levelBubbleFrame?: SpriteFrame | null;
    readonly levelBubblePendingFrame?: SpriteFrame | null;
    readonly pvpBubbleAvatarFrame?: SpriteFrame | null;
    readonly pvpBubbleLevelFrame?: SpriteFrame | null;
    readonly pvpClearBubbleFrame?: SpriteFrame | null;
    readonly pvpClearBubbleIcon?: SpriteFrame | null;
    readonly characterEmoteFrames?: readonly SpriteFrame[];
    readonly chestBubbleFrame?: SpriteFrame | null;
    readonly decorationBubbleFrame?: SpriteFrame | null;
    readonly tileLocked: SpriteFrame | null;
    readonly tileCleared: SpriteFrame | null;
    readonly tileGray: SpriteFrame | null;
    readonly tileRoad?: SpriteFrame | null;
    readonly lockIcon: SpriteFrame | null;
    readonly frameBoss: SpriteFrame | null;
    readonly frameStage: SpriteFrame | null;
    readonly frameChest: SpriteFrame | null;
    readonly start: SpriteFrame | null;
    readonly stage: SpriteFrame | null;
    readonly boss: SpriteFrame | null;
    readonly asyncPvp: SpriteFrame | null;
    readonly fixedResource: SpriteFrame | null;
    readonly randomResource: SpriteFrame | null;
    readonly randomSilverIcon: SpriteFrame | null;
    readonly chestIcon: SpriteFrame | null;
    readonly staminaIcon: SpriteFrame | null;
    readonly bonus: SpriteFrame | null;
    readonly header: SpriteFrame | null;
    readonly navButton: SpriteFrame | null;
    readonly actionButton: SpriteFrame | null;
    readonly buildFrames: ReadonlyMap<number, SpriteFrame | null>;
    readonly buildBeforeFrames?: ReadonlyMap<number, SpriteFrame | null>;
    readonly buildScales: ReadonlyMap<number, number>;
    readonly patrolChestFrames: ReadonlyMap<number, SpriteFrame | null>;
    readonly patrolChestIconScale: number;
    readonly patrolChestAuras?: ReadonlyMap<TerritoryMonsterBoxAuraKey, Prefab>;
    readonly conditionBubblePrefab?: Prefab | null;
    readonly conditionBubbleCheckFrame?: SpriteFrame | null;
    readonly seriesBuildings?: ReadonlyMap<number, Prefab>;
    readonly mowerSmokeFrames?: readonly SpriteFrame[];
    readonly buildBubbles?: ReadonlyMap<number, string>;
}

export interface ITerritoryBuildRow {
    readonly buildId: number;
    readonly buildType: number;
    readonly buildresource: string;
    readonly buildSize: number;
    readonly bubbleText?: string;
}

const BUILD_TABLE_NAME = 'build';

export type TerritoryBuildTable = ReadonlyMap<number, ITerritoryBuildRow>;

export async function loadTerritoryBuildTable(): Promise<TerritoryBuildTable> {
    try {
        const rows = (await RefUtil.instance.getRefAllAsync(BUILD_TABLE_NAME)) ?? [];
        return parseTerritoryBuildTable(rows);
    } catch (error) {
        console.error(`[TerritoryPage] 建筑表加载失败：${BUILD_TABLE_NAME}`, error);
        return new Map();
    }
}

export function parseTerritoryBuildTable(raw: unknown): TerritoryBuildTable {
    const table = new Map<number, ITerritoryBuildRow>();
    let rows: unknown[] = [];
    if (Array.isArray(raw)) {
        rows = raw;
    } else if (isDenseBuildTable(raw)) {
        const keys = raw.k;
        const valuesList = raw.v;
        for (let i = 0; i < valuesList.length; i++) {
            const values = valuesList[i];
            const obj: Record<string, unknown> = {};
            for (let j = 0; j < keys.length; j++) {
                obj[keys[j]] = values[j];
            }
            rows.push(obj);
        }
    }
    for (const item of rows) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as Partial<ITerritoryBuildRow>;
        const buildId = Number(row.buildId);
        if (!Number.isFinite(buildId) || typeof row.buildresource !== 'string' || !row.buildresource) continue;
        const rawSize = Number(row.buildSize);
        const bubbleText = typeof row.bubbleText === 'string' ? row.bubbleText.trim() : '';
        table.set(buildId, {
            buildId,
            buildType: Number(row.buildType) || 0,
            buildresource: row.buildresource,
            buildSize: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 1,
            bubbleText,
        });
    }
    return table;
}

function isDenseBuildTable(raw: unknown): raw is { k: string[]; v: unknown[][] } {
    if (raw === null || typeof raw !== 'object') return false;
    const table = raw as { k?: unknown; v?: unknown };
    if (!Array.isArray(table.k) || !Array.isArray(table.v)) return false;
    for (let i = 0; i < table.k.length; i += 1) {
        if (typeof table.k[i] !== 'string') return false;
    }
    for (let i = 0; i < table.v.length; i += 1) {
        if (!Array.isArray(table.v[i])) return false;
    }
    return true;
}

export function territoryMapPath(chapterId: number): string {
    return `config/territory-maps/chapter_${String(chapterId).padStart(2, '0')}`;
}

const DEFAULT_TERRITORY_BG_NAME = 'bg_sea_dark_flat_2500';

const TERRITORY_SEA_WAVE_EFFECT_PATH = 'shaders/sea-wave-tile';

export async function loadTerritoryMapJson(assets: AssetService, chapterId: number): Promise<unknown> {
    const path = territoryMapPath(chapterId);
    try {
        const asset = await assets.load(path, JsonAsset);
        return asset.json;
    } catch (error) {
        if (!isResourceLoadCancelled(error)) console.error(`[TerritoryPage] 地图资源加载失败：${path}`, error);
        return null;
    }
}

export async function loadTerritoryBattleArt(
    assets: AssetService,
    backgroundPath: string,
): Promise<ITerritoryBattleArt> {
    const [background, tileLocked, tileCleared, tileGray, tileRoad, lockIcon, frameBoss, frameChest, start, stage, boss, asyncPvp, fixedResource, randomResource, randomSilverIcon, chestIcon, bonus, header, navButton, actionButton, buildAssets, levelBubbleFrame, levelBubblePendingFrame, chestBubbleFrame, decorationBubbleFrame, staminaIcon, pvpBubbleAvatarFrame, pvpBubbleLevelFrame, pvpClearBubbleFrame, pvpClearBubbleIcon, patrolChestArt, seaWaves, conditionBubbleCheckFrame, conditionBubblePrefab, mowerSmokeFrames, characterEmoteFrames] = await Promise.all([
        backgroundPath
            ? loadFrame(assets, spriteFramePathOf(backgroundPath))
            : loadFrame(assets, spriteFramePath(TERRITORY_SEA_ART_ROOT, DEFAULT_TERRITORY_BG_NAME)),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'img_land_02')),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'img_land_01')),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'img_land_03')),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'img_land_04')),
        loadFrame(assets, spriteFramePath(TERRITORY_ART_ROOT, 'icon_lock')),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'frame_01')),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, 'fram_02')),
        loadFrame(assets, spriteFramePath(BUILDING_ART_ROOT, TERRITORY_START_FALLBACK_ART)),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_outpost_v1')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_boss_v1')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_async_pvp_v1')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_fixed_resource_v1')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_random_resource_v1')),
        loadFrame(assets, spriteFramePath(RESOURCE_ICON_ART_ROOT, '图标_铜币')),
        loadFrame(assets, spriteFramePath(TERRITORY_ART_ROOT, 'icon_baoxiang')),
        loadFrame(assets, spriteFramePath(TERRITORY_BUILDING_ART_ROOT, 'territory_bonus_v1')),
        loadFrame(assets, spriteFramePath(COMMON_ART_ROOT, 'ui/panel/cu_title_brown')),
        loadFrame(assets, spriteFramePath(COMMON_ART_ROOT, 'cu_ty_btn09')),
        loadFrame(assets, spriteFramePath(COMMON_ART_ROOT, 'cu_ty_btn13')),
        loadBuildAssets(assets),
        loadFrame(assets, MAP_MARKER_BUBBLE_FRAME_PASSED_PATH),
        loadFrame(assets, MAP_MARKER_BUBBLE_FRAME_PENDING_PATH),
        loadFrame(assets, TERRITORY_CHEST_BUBBLE_FRAME_PATH),
        loadFrame(assets, TERRITORY_DECORATION_BUBBLE_FRAME_PATH),
        loadFrame(assets, spriteFramePath(RESOURCE_ICON_ART_ROOT, '图标_体力')),
        loadFrame(assets, TERRITORY_PVP_BUBBLE_AVATAR_FRAME_PATH),
        loadFrame(assets, TERRITORY_PVP_BUBBLE_LEVEL_FRAME_PATH),
        loadFrame(assets, TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH),
        loadFrame(assets, TERRITORY_PVP_CLEAR_BUBBLE_ICON_PATH),
        loadPatrolChestArt(assets),
        loadSeaWaveArt(assets),
        loadFrame(assets, TERRITORY_CONDITION_BUBBLE_CHECK_PATH),
        assets.load('ui/territory/TerritoryConditionBubble', Prefab).catch(() => null),
        loadTerritoryMowerSmokeFrames(assets),
        loadTerritoryCharacterEmoteFrames(assets),
    ]);
    return { background, levelBubbleFrame, levelBubblePendingFrame, chestBubbleFrame, decorationBubbleFrame, staminaIcon, tileLocked, tileCleared, tileGray, tileRoad, lockIcon, frameBoss, frameStage: frameBoss, frameChest, start: buildAssets.frames.get(TERRITORY_START_BUILD_ID) ?? start, stage, boss, asyncPvp, fixedResource, randomResource, randomSilverIcon, chestIcon, bonus, header, navButton, actionButton, buildFrames: buildAssets.frames, buildBeforeFrames: buildAssets.beforeFrames, buildScales: buildAssets.scales, pvpBubbleAvatarFrame, pvpBubbleLevelFrame, pvpClearBubbleFrame, pvpClearBubbleIcon, characterEmoteFrames, patrolChestFrames: patrolChestArt.frames, patrolChestIconScale: TERRITORY_MONSTER_BOX_ART_SCALE, patrolChestAuras: new Map<TerritoryMonsterBoxAuraKey, Prefab>(), seriesBuildings: new Map<number, Prefab>(), mowerSmokeFrames, buildBubbles: buildAssets.bubbles, seaWaves, conditionBubblePrefab, conditionBubbleCheckFrame };
}

async function loadTerritoryCharacterEmoteFrames(assets: AssetService): Promise<readonly SpriteFrame[]> {
    const frames = await Promise.all(
        TERRITORY_CHARACTER_EMOTE_PATHS.map((path) => loadFrame(assets, path)),
    );
    return frames.filter((frame): frame is SpriteFrame => frame !== null);
}

async function loadTerritoryMowerSmokeFrames(assets: AssetService): Promise<readonly SpriteFrame[]> {
    const names = Array.from({ length: TERRITORY_MOWER_SMOKE_FRAME_COUNT }, (_, index) => `fx_smokeWheel_${index}`);
    const frames = await Promise.all(
        names.map((name) => loadFrame(assets, spriteFramePath(TERRITORY_MOWER_SMOKE_ART_ROOT, name))),
    );
    return frames.filter((frame): frame is SpriteFrame => frame !== null);
}

async function loadSeaWaveArt(assets: AssetService): Promise<{
    waveA: SpriteFrame | null;
    waveB: SpriteFrame | null;
    effect: EffectAsset | null;
}> {
    const [waveA, waveB, effect] = await Promise.all([
        loadFrame(assets, spriteFramePath(TERRITORY_SEA_ART_ROOT, 'tile_wave_lines_512')),
        loadFrame(assets, spriteFramePath(TERRITORY_SEA_ART_ROOT, 'tile_sea_shimmer_512')),
        loadTerritorySeaWaveEffect(assets),
    ]);
    return { waveA, waveB, effect };
}

async function loadTerritorySeaWaveEffect(assets: AssetService): Promise<EffectAsset | null> {
    try {
        return await assets.load(TERRITORY_SEA_WAVE_EFFECT_PATH, EffectAsset) ?? null;
    } catch (error) {
        if (!isResourceLoadCancelled(error)) console.warn(`[TerritoryPage] 海面波光 shader 加载失败，本次只有静态底图：`
            + TERRITORY_SEA_WAVE_EFFECT_PATH, error);
        return null;
    }
}

export async function loadTerritoryPatrolChestAura(
    assets: AssetService,
    key: TerritoryMonsterBoxAuraKey,
    forMap = false,
): Promise<Prefab | null> {
    const path = forMap
        ? TERRITORY_MONSTER_BOX_AURA.mapPrefabPath[key]
        : TERRITORY_MONSTER_BOX_AURA.prefabPath[key];
    try {
        return await assets.load(path, Prefab) ?? null;
    } catch (error) {
        if (!isResourceLoadCancelled(error)) console.warn(`[TerritoryPage] 巡逻宝箱光环预制体加载失败，跳过光环：${path}`, error);
        return null;
    }
}

export async function loadTerritorySeriesBuilding(
    assets: AssetService,
    buildId: number,
): Promise<Prefab | null> {
    const path = territorySeriesBuildingPrefabPath(buildId);
    if (!path) return null;
    try {
        return await assets.load(path, Prefab) ?? null;
    } catch (error) {
        if (!isResourceLoadCancelled(error)) console.warn(`[TerritoryPage] 序列帧建筑预制体加载失败，退回静态图：${path}`, error);
        return null;
    }
}

async function loadPatrolChestArt(assets: AssetService): Promise<{
    frames: ReadonlyMap<number, SpriteFrame | null>;
}> {
    const levels: number[] = [];
    for (let lv = TERRITORY_MONSTER_BOX_MIN_LV; lv <= TERRITORY_MONSTER_BOX_MAX_LV; lv += 1) {
        levels.push(lv);
    }
    const closed = await Promise.all(levels.map(lv => loadFrame(assets, territoryMonsterBoxArtPath(lv))));
    const frames = new Map<number, SpriteFrame | null>();
    for (let i = 0; i < levels.length; i += 1) {
        frames.set(levels[i], closed[i]);
    }
    return { frames };
}

async function loadBuildAssets(assets: AssetService): Promise<{
    frames: ReadonlyMap<number, SpriteFrame | null>;
    beforeFrames: ReadonlyMap<number, SpriteFrame | null>;
    scales: ReadonlyMap<number, number>;
    bubbles: ReadonlyMap<number, string>;
}> {
    const table = await loadTerritoryBuildTable();
    const frames = new Map<number, SpriteFrame | null>();
    const beforeFrames = new Map<number, SpriteFrame | null>();
    const scales = new Map<number, number>();
    const bubbles = new Map<number, string>();
    const loadPromises: Promise<void>[] = [];
    for (const row of table.values()) {
        scales.set(row.buildId, row.buildSize);
        if (row.bubbleText) bubbles.set(row.buildId, row.bubbleText);
        loadPromises.push(
            loadFrame(assets, spriteFramePathOf(row.buildresource)).then((frame) => {
                frames.set(row.buildId, frame);
            }),
        );
        const beforeArt = territoryBuildingBeforeArt(row.buildId);
        if (beforeArt) {
            loadPromises.push(
                loadFrame(assets, spriteFramePathOf(beforeArt)).then((frame) => {
                    beforeFrames.set(row.buildId, frame);
                }),
            );
        }
    }
    await Promise.all(loadPromises);
    return { frames, beforeFrames, scales, bubbles };
}

async function loadFrame(assets: AssetService, path: string): Promise<SpriteFrame | null> {
    try {
        return await assets.load(path, SpriteFrame);
    } catch (error) {
        if (isResourceLoadCancelled(error)) return null;
        let indexed = true;
        try {
            indexed = await assets.has(path, SpriteFrame);
        } catch {
            indexed = false;
        }
        console.warn(`[TerritoryPage] 战斗美术加载失败，使用矢量兜底：${path}`
            + `${indexed ? '' : '（bundle 索引也未登记此路径）'}`, error);
        return null;
    }
}
