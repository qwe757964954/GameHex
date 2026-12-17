import {
    HEX_GRID_LOGICAL_COLUMN_STEP,
    HEX_GRID_LOGICAL_ROW_STEP,
    HEX_GRID_VIEW_COLUMN_SPACING,
    HEX_GRID_VIEW_ROW_SPACING,
} from '../../../core/hex/HexGridLayout';
import { assembleBigMapWorld, buildBigMapTiles } from './BigMapWorld';
import { type IBigMapBaseSite, type IBigMapCitySite, type IBigMapConfig, type IBigMapMonsterSite, type IBigMapWorld, BigMapTerrain } from './BigMapTypes';

export const BIGMAP_LAYOUT_KIND = 'bigmapWorld';

const BIGMAP_LAYOUT_VERSION = 1;

const TERRAINS: readonly BigMapTerrain[] = [BigMapTerrain.Plain, BigMapTerrain.Forest, BigMapTerrain.Rock, BigMapTerrain.Water];

export const BIGMAP_EDITOR_TO_VIEW_SCALE = {
    x: HEX_GRID_VIEW_COLUMN_SPACING / HEX_GRID_LOGICAL_COLUMN_STEP,
    y: HEX_GRID_VIEW_ROW_SPACING / HEX_GRID_LOGICAL_ROW_STEP,
} as const;

export interface IBigMapLayoutTerrainOverride {
    readonly hexId: number;
    readonly terrain: BigMapTerrain;
}

export interface IBigMapLayoutCity {
    readonly cityId: number;
    readonly anchorHexId: number;
    readonly hexIds: readonly number[];

    readonly ring: number;

    readonly rangeHex: readonly number[];

    readonly adjacentCityIds: readonly number[];

    readonly label: string;
}

export interface IBigMapSpawnZone {
    readonly zoneId: number;

    readonly cityId: number;
    readonly cells: readonly number[];
    readonly capacity: number;
}

export interface IBigMapLayoutPoint {
    readonly pointId: number;

    readonly pointType: number;
    readonly hexIds: readonly number[];
    readonly openCron: string;
}

export interface IBigMapLayoutMonster {
    readonly instanceId: number;
    readonly monsterId: number;
    readonly level: number;
    readonly anchorHexId: number;
    readonly hexIds: readonly number[];
}

export interface IBigMapLayoutBase {
    readonly baseId: string;
    readonly name: string;
    readonly isPlayer: boolean;
    readonly hexId: number;
    readonly ring: number;
    readonly power: number;
}

export interface IBigMapLayout {
    readonly kind: typeof BIGMAP_LAYOUT_KIND;
    readonly version: number;

    readonly layoutVersion: number;
    readonly worldId: number;
    readonly worldName: string;
    readonly rows: number;
    readonly columns: number;

    readonly terrainSeed: number;
    readonly terrainOverrides: readonly IBigMapLayoutTerrainOverride[];
    readonly cities: readonly IBigMapLayoutCity[];
    readonly monsters: readonly IBigMapLayoutMonster[];

    readonly bases: readonly IBigMapLayoutBase[];

    readonly blocked: readonly number[];
    readonly spawnZones: readonly IBigMapSpawnZone[];
    readonly points: readonly IBigMapLayoutPoint[];

    readonly background: string;
}

export interface IBigMapExportOptions {
    readonly layoutVersion?: number;

    readonly terrainOverrides?: readonly IBigMapLayoutTerrainOverride[];

    readonly base?: IBigMapLayout;
}

function fail(message: string): never {
    throw new Error(`BigMap 布局非法：${message}`);
}

function readInt(value: unknown, field: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value)) fail(`${field} 必须是整数，收到 ${String(value)}`);
    return value;
}

function readIntIn(value: unknown, field: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
    const int = readInt(value, field);
    if (int < min || int > max) {
        if (max === Number.MAX_SAFE_INTEGER) fail(`${field} 必须是 ≥ ${min} 的整数，收到 ${int}`);
        fail(`${field} 必须是 ${min}..${max} 内的整数，收到 ${int}`);
    }
    return int;
}

function readHexId(value: unknown, field: string, total: number): number {
    const hexId = readInt(value, field);
    if (hexId < 0 || hexId >= total) fail(`${field}=${hexId} 越界（合法范围 0..${total - 1}）`);
    return hexId;
}

function readHexIds(value: unknown, field: string, total: number): number[] {
    if (!Array.isArray(value) || value.length === 0) fail(`${field} 必须是非空数组`);
    const hexIds = value.map((item, index) => readHexId(item, `${field}[${index}]`, total));
    if (new Set(hexIds).size !== hexIds.length) fail(`${field} 内有重复格子`);
    return hexIds;
}

function readHexIdSet(value: unknown, field: string, total: number): number[] {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) fail(`${field} 必须是数组`);
    const seen = new Set<number>();
    value.forEach((item, index) => seen.add(readHexId(item, `${field}[${index}]`, total)));
    return [...seen];
}

function readIntSet(value: unknown, field: string): number[] {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) fail(`${field} 必须是数组`);
    const seen = new Set<number>();
    value.forEach((item, index) => seen.add(readIntIn(item, `${field}[${index}]`, 1)));
    return [...seen].sort((a, b) => a - b);
}

function readString(value: unknown, field: string): string {
    if (typeof value !== 'string') fail(`${field} 必须是字符串`);
    return value;
}

export function parseBigMapLayout(raw: unknown): IBigMapLayout {
    if (!raw || typeof raw !== 'object') fail('顶层必须是对象');
    const src = raw as Record<string, unknown>;
    if (src.kind !== BIGMAP_LAYOUT_KIND) fail(`kind 必须是 "${BIGMAP_LAYOUT_KIND}"，收到 ${String(src.kind)}`);

    const version = readInt(src.version, 'version');
    if (version !== BIGMAP_LAYOUT_VERSION) fail(`version=${version} 不受支持（当前 ${BIGMAP_LAYOUT_VERSION}）`);

    const rows = readIntIn(src.rows, 'rows', 1, 200);
    const columns = readIntIn(src.columns, 'columns', 1, 200);
    const total = rows * columns;

    const overridesRaw = src.terrainOverrides ?? [];
    if (!Array.isArray(overridesRaw)) fail('terrainOverrides 必须是数组');
    const seenOverride = new Set<number>();
    const terrainOverrides = overridesRaw.map((item, index): IBigMapLayoutTerrainOverride => {
        if (!item || typeof item !== 'object') fail(`terrainOverrides[${index}] 必须是对象`);
        const entry = item as Record<string, unknown>;
        const hexId = readHexId(entry.hexId, `terrainOverrides[${index}].hexId`, total);
        const terrain = entry.terrain as BigMapTerrain;
        if (!TERRAINS.includes(terrain)) fail(`terrainOverrides[${index}].terrain=${String(terrain)} 不是合法地形`);
        if (seenOverride.has(hexId)) fail(`terrainOverrides 里格 ${hexId} 重复`);
        seenOverride.add(hexId);
        return { hexId, terrain };
    });

    const citiesRaw = src.cities ?? [];
    if (!Array.isArray(citiesRaw)) fail('cities 必须是数组');
    const cityIds = new Set<number>();
    const cities = citiesRaw.map((item, index): IBigMapLayoutCity => {
        if (!item || typeof item !== 'object') fail(`cities[${index}] 必须是对象`);
        const entry = item as Record<string, unknown>;
        const cityId = readIntIn(entry.cityId, `cities[${index}].cityId`, 1);
        if (cityIds.has(cityId)) fail(`城池 ${cityId} 重复`);
        cityIds.add(cityId);
        const hexIds = readHexIds(entry.hexIds, `cities[${index}].hexIds`, total);
        const anchorHexId = readHexId(entry.anchorHexId, `cities[${index}].anchorHexId`, total);
        if (!hexIds.includes(anchorHexId)) fail(`城池 ${cityId} 的锚点 ${anchorHexId} 不在自己的 hexIds 里`);
        return {
            cityId,
            anchorHexId,
            hexIds,
            ring: readIntIn(entry.ring, `cities[${index}].ring`, 0),
            rangeHex: readHexIdSet(entry.rangeHex, `cities[${index}].rangeHex`, total),
            adjacentCityIds: readIntSet(entry.adjacentCityIds, `cities[${index}].adjacentCityIds`),
            label: typeof entry.label === 'string' ? entry.label
                : typeof entry.label === 'number' ? String(entry.label)
                    : String(cityId),
        };
    });

    const monstersRaw = src.monsters ?? [];
    if (!Array.isArray(monstersRaw)) fail('monsters 必须是数组');
    const instanceIds = new Set<number>();
    const monsters = monstersRaw.map((item, index): IBigMapLayoutMonster => {
        if (!item || typeof item !== 'object') fail(`monsters[${index}] 必须是对象`);
        const entry = item as Record<string, unknown>;
        const instanceId = readIntIn(entry.instanceId, `monsters[${index}].instanceId`, 1);
        if (instanceIds.has(instanceId)) fail(`野怪实例 ${instanceId} 重复`);
        instanceIds.add(instanceId);
        const hexIds = readHexIds(entry.hexIds, `monsters[${index}].hexIds`, total);
        const anchorHexId = readHexId(entry.anchorHexId, `monsters[${index}].anchorHexId`, total);
        if (!hexIds.includes(anchorHexId)) fail(`野怪 ${instanceId} 的锚点 ${anchorHexId} 不在自己的 hexIds 里`);
        return {
            instanceId,
            monsterId: readIntIn(entry.monsterId, `monsters[${index}].monsterId`, 1),
            level: readIntIn(entry.level, `monsters[${index}].level`, 1),
            anchorHexId,
            hexIds,
        };
    });

    const basesRaw = src.bases ?? [];
    if (!Array.isArray(basesRaw)) fail('bases 必须是数组');
    const baseIds = new Set<string>();
    const bases = basesRaw.map((item, index): IBigMapLayoutBase => {
        if (!item || typeof item !== 'object') fail(`bases[${index}] 必须是对象`);
        const entry = item as Record<string, unknown>;
        const baseId = readString(entry.baseId, `bases[${index}].baseId`);
        if (!baseId) fail(`bases[${index}].baseId 不能为空`);
        if (baseIds.has(baseId)) fail(`基地 ${baseId} 重复`);
        baseIds.add(baseId);
        const hexId = readHexId(entry.hexId, `bases[${index}].hexId`, total);
        return {
            baseId,
            name: readString(entry.name, `bases[${index}].name`),
            isPlayer: entry.isPlayer === true,
            hexId,
            ring: readIntIn(entry.ring, `bases[${index}].ring`, 0),
            power: readIntIn(entry.power ?? 0, `bases[${index}].power`, 0),
        };
    });
    if (bases.filter((base) => base.isPlayer).length > 1) fail('玩家基地最多 1 个');

    const blocked = readHexIdSet(src.blocked, 'blocked', total);

    const zonesRaw = src.spawnZones ?? [];
    if (!Array.isArray(zonesRaw)) fail('spawnZones 必须是数组');
    const zoneIds = new Set<number>();
    const spawnZones = zonesRaw.map((item, index): IBigMapSpawnZone => {
        if (!item || typeof item !== 'object') fail(`spawnZones[${index}] 必须是对象`);
        const entry = item as Record<string, unknown>;
        const zoneId = readIntIn(entry.zoneId, `spawnZones[${index}].zoneId`, 1);
        if (zoneIds.has(zoneId)) fail(`出生区块 ${zoneId} 重复`);
        zoneIds.add(zoneId);
        const cells = readHexIdSet(entry.cells, `spawnZones[${index}].cells`, total);
        if (cells.length === 0) fail(`出生区块 ${zoneId} 的 cells 不能为空`);
        return {
            zoneId,
            cityId: readIntIn(entry.cityId ?? 0, `spawnZones[${index}].cityId`, 0),
            cells,
            capacity: readIntIn(entry.capacity ?? 0, `spawnZones[${index}].capacity`, 0),
        };
    });

    const pointsRaw = src.points ?? [];
    if (!Array.isArray(pointsRaw)) fail('points 必须是数组');
    const pointIds = new Set<number>();
    const points = pointsRaw.map((item, index): IBigMapLayoutPoint => {
        if (!item || typeof item !== 'object') fail(`points[${index}] 必须是对象`);
        const entry = item as Record<string, unknown>;
        const pointId = readIntIn(entry.pointId, `points[${index}].pointId`, 1);
        if (pointIds.has(pointId)) fail(`据点 ${pointId} 重复`);
        pointIds.add(pointId);
        const pointType = readInt(entry.pointType, `points[${index}].pointType`);
        if (pointType < 1 || pointType > 3) fail(`points[${index}].pointType=${pointType} 只能是 1~3`);
        return {
            pointId,
            pointType,
            hexIds: readHexIds(entry.hexIds, `points[${index}].hexIds`, total),
            openCron: typeof entry.openCron === 'string' ? entry.openCron : '',
        };
    });

    const occupied = new Map<number, string>();
    const claim = (hexId: number, tag: string): void => {
        const previous = occupied.get(hexId);
        if (previous !== undefined) fail(`格 ${hexId} 被 ${previous} 和 ${tag} 同时占用`);
        occupied.set(hexId, tag);
    };
    for (const hexId of blocked) claim(hexId, '障碍');
    for (const city of cities) city.hexIds.forEach((hexId) => claim(hexId, `城池${city.cityId}`));
    for (const monster of monsters) monster.hexIds.forEach((hexId) => claim(hexId, `野怪${monster.instanceId}`));
    for (const base of bases) claim(base.hexId, `基地${base.baseId}`);
    for (const point of points) point.hexIds.forEach((hexId) => claim(hexId, `据点${point.pointId}`));

    const layoutVersion = readIntIn(src.layoutVersion ?? BIGMAP_LAYOUT_VERSION, 'layoutVersion', 1);
    const worldId = readIntIn(src.worldId, 'worldId', 1);
    const terrainSeed = readIntIn(src.terrainSeed, 'terrainSeed', 0);

    return {
        kind: BIGMAP_LAYOUT_KIND,
        version,
        layoutVersion,
        worldId,
        worldName: readString(src.worldName, 'worldName'),
        rows,
        columns,
        terrainSeed,
        terrainOverrides,
        cities,
        monsters,
        bases,
        blocked,
        spawnZones,
        points,
        background: typeof src.background === 'string' ? src.background : '',
    };
}

export function exportBigMapLayout(world: IBigMapWorld, options: IBigMapExportOptions = {}): IBigMapLayout {
    const base = options.base;
    const baseCityById = new Map<number, IBigMapLayoutCity>();
    for (const city of base?.cities ?? []) baseCityById.set(city.cityId, city);

    const cities = Array.from(world.cities.values())
        .sort((a, b) => a.cityId - b.cityId)
        .map((site): IBigMapLayoutCity => {
            const carried = baseCityById.get(site.cityId);
            return {
                cityId: site.cityId,
                anchorHexId: site.anchorHexId,
                hexIds: [...site.hexIds],
                ring: site.ring,

                rangeHex: [...(carried?.rangeHex ?? [])],
                adjacentCityIds: [...(carried?.adjacentCityIds ?? [])],
                label: carried?.label ?? String(site.cityId),
            };
        });

    const monsters = [...world.monsters]
        .sort((a, b) => a.instanceId - b.instanceId)
        .map((site): IBigMapLayoutMonster => ({
            instanceId: site.instanceId,
            monsterId: site.monsterId,
            level: site.level,
            anchorHexId: site.anchorHexId,
            hexIds: [...site.hexIds],
        }));

    const bases = [...world.bases].map((site): IBigMapLayoutBase => ({
        baseId: site.baseId,
        name: site.name,
        isPlayer: site.isPlayer,
        hexId: site.hexId,
        ring: site.ring,
        power: site.power,
    }));

    return {
        kind: BIGMAP_LAYOUT_KIND,
        version: BIGMAP_LAYOUT_VERSION,
        layoutVersion: options.layoutVersion ?? base?.layoutVersion ?? BIGMAP_LAYOUT_VERSION,
        worldId: world.worldId,
        worldName: world.worldName,
        rows: world.rows,
        columns: world.cols,
        terrainSeed: world.seed,
        terrainOverrides: (options.terrainOverrides ?? base?.terrainOverrides ?? []).map((entry) => ({ ...entry })),
        cities,
        monsters,
        bases,
        blocked: [...(base?.blocked ?? [])],
        spawnZones: (base?.spawnZones ?? []).map((zone) => ({ ...zone, cells: [...zone.cells] })),
        points: (base?.points ?? []).map((point) => ({ ...point, hexIds: [...point.hexIds] })),
        background: base?.background ?? '',
    };
}

export function isBigMapLayoutCompatible(layout: IBigMapLayout, config: IBigMapConfig): boolean {
    return layout.rows === config.world.rows && layout.columns === config.world.cols;
}

const BIGMAP_LAYOUT_SIZED_WORLD_ID = 1;

export function withBigMapLayoutWorldSize(config: IBigMapConfig, layout: IBigMapLayout): IBigMapConfig {
    if (config.world.worldId !== BIGMAP_LAYOUT_SIZED_WORLD_ID) return config;
    if (config.world.rows === layout.rows && config.world.cols === layout.columns) return config;
    return { ...config, world: { ...config.world, rows: layout.rows, cols: layout.columns } };
}

export interface IBigMapLayoutResolution {
    readonly layout: IBigMapLayout | null;

    readonly reason: string;
}

export function resolveBigMapLayout(raw: unknown, config: IBigMapConfig): IBigMapLayoutResolution {
    if (raw === null || raw === undefined) return { layout: null, reason: '没有布局文件' };
    let layout: IBigMapLayout;
    try {
        layout = parseBigMapLayout(raw);
    } catch (error) {
        return { layout: null, reason: `布局不合法：${(error as Error).message}` };
    }
    if (layout.worldId !== config.world.worldId) {
        return {
            layout: null,
            reason: `布局世界 ID ${layout.worldId} 与配置 ${config.world.worldId} 不一致`,
        };
    }
    const sizedConfig = withBigMapLayoutWorldSize(config, layout);
    if (!isBigMapLayoutCompatible(layout, sizedConfig)) {
        return {
            layout: null,
            reason: `布局尺寸 ${layout.rows}×${layout.columns} 与配置 ${sizedConfig.world.rows}×${sizedConfig.world.cols} 不一致`,
        };
    }
    return { layout, reason: '' };
}

export function buildBigMapWorldFromLayout(config: IBigMapConfig, layout: IBigMapLayout): IBigMapWorld {
    if (!isBigMapLayoutCompatible(layout, config)) {
        throw new Error(
            `BigMap 布局与配置表尺寸不一致：布局 ${layout.rows}×${layout.columns}，`
            + `配置 ${config.world.rows}×${config.world.cols}`,
        );
    }

    const overrideMap = new Map<number, BigMapTerrain>();
    for (const entry of layout.terrainOverrides) overrideMap.set(entry.hexId, entry.terrain);
    const { tiles, tileById, ringCounts, centerHexId } = buildBigMapTiles(
        layout.rows,
        layout.columns,
        layout.terrainSeed,
        overrideMap,
    );

    const cities = new Map<number, IBigMapCitySite>();
    const cityByHex = new Map<number, number>();
    for (const city of layout.cities) {
        if (!config.cities.has(city.cityId)) {
            throw new Error(`BigMap 布局里的城池 ${city.cityId} 不在 bigmapCity 中（配置与布局不同步）`);
        }
        const site: IBigMapCitySite = {
            cityId: city.cityId,
            anchorHexId: city.anchorHexId,
            hexIds: city.hexIds,
            ring: city.ring,

            rangeHex: city.rangeHex.length > 0 ? city.rangeHex : city.hexIds,
            adjacentCityIds: city.adjacentCityIds,
        };
        cities.set(city.cityId, site);
        for (const hexId of city.hexIds) cityByHex.set(hexId, city.cityId);
    }

    const monsters: IBigMapMonsterSite[] = layout.monsters.map((monster) => {
        if (!config.monsters.has(monster.monsterId)) {
            throw new Error(`BigMap 布局里的野怪 ${monster.monsterId} 不在 bigmapMonster 中（配置与布局不同步）`);
        }
        return {
            instanceId: monster.instanceId,
            monsterId: monster.monsterId,
            level: monster.level,
            anchorHexId: monster.anchorHexId,
            hexIds: monster.hexIds,
        };
    });
    const monsterByHex = new Map<number, number>();
    for (const monster of monsters) {
        for (const hexId of monster.hexIds) monsterByHex.set(hexId, monster.instanceId);
    }

    const bases: IBigMapBaseSite[] = layout.bases.map((base) => ({
        baseId: base.baseId,
        name: base.name,
        isPlayer: base.isPlayer,
        hexId: base.hexId,
        ring: base.ring,
        power: base.power,
    }));

    return assembleBigMapWorld({
        worldId: layout.worldId,
        worldName: layout.worldName,
        rows: layout.rows,
        cols: layout.columns,
        seed: layout.terrainSeed,
        centerHexId,
        tiles,
        tileById,
        ringCounts,
        cities,
        cityByHex,
        monsters,
        monsterByHex,
        bases,
    });
}
