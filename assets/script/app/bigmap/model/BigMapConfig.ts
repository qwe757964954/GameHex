import {
    readConfigArray, readConfigInteger, readConfigObject,
} from '../../../core/config/ConfigValue';
import {
    BigMapBuildingKind,
    BIGMAP_RES_ORDER,
    BigMapResType,
    type IBigMapBuildingConfig,
    type IBigMapBuildingLevelConfig,
    type IBigMapCityConfig,
    type IBigMapCampConfig,
    type IBigMapCityLevelConfig,
    type IBigMapConfig,
    type IBigMapMonsterConfig,
    type IBigMapDrop,
    type IBigMapProduceConfig,
    type IBigMapQueueConfig,
    type IBigMapRankConfig,
    type IBigMapResConfig,
    type IBigMapScoreRuleConfig,
    type IBigMapStaminaConfig,
    type IBigMapWorldConfig,
} from './BigMapTypes';
import {
    parseBigMapClockTime,
    validateBigMapCitySchedule,
    type IBigMapCitySchedule,
} from './BigMapCitySchedule';
import { buildBigMapCampCities, type IBigMapLegacyCityFallback } from './BigMapCampCityConfig';

export interface IBigMapParseOptions {

    readonly citySource?: 'legacy' | 'camp';
}

export enum BIGMAP_TABLE {
    World = 'bigmapWorld',
    Schedule = 'bigmapSchedule',
    Building = 'baseBuilding',
    BuildingLevel = 'baseBuildingLevel',
    Produce = 'bigmapBuildingProduce',
    Resource = 'bigmapResource',
    Queue = 'bigmapQueue',
    City = 'bigmapCity',
    Camp = 'bigMapCamp',
    CityLevel = 'bigmapCityLevel',
    Rank = 'bigmapRank',
    ScoreRule = 'bigmapScoreRule',
    Monster = 'bigmapMonster',
    Stamina = 'bigmapStamina',
}

export type BigMapTableName = BIGMAP_TABLE;

export type BigMapRawTables = Readonly<Record<string, unknown>>;

export type BigMapRow = Readonly<Record<string, unknown>>;

export function decompressBigMapRows(payload: unknown): readonly BigMapRow[] {
    if (Array.isArray(payload)) {
        return payload.filter((row): row is BigMapRow => !!row && typeof row === 'object');
    }
    if (!payload || typeof payload !== 'object') return [];
    const keys = (payload as { k?: unknown }).k;
    const values = (payload as { v?: unknown }).v;
    if (!Array.isArray(keys) || !Array.isArray(values)) return [];
    const names = keys.map((key) => String(key));
    const rows: BigMapRow[] = [];
    for (const value of values) {
        if (!Array.isArray(value)) continue;
        const row: Record<string, unknown> = {};
        for (let index = 0; index < names.length; index += 1) row[names[index]] = value[index];
        rows.push(row);
    }
    return rows;
}

function table(tables: BigMapRawTables, name: BigMapTableName): readonly BigMapRow[] {
    const rows = decompressBigMapRows(tables[name]);
    if (rows.length === 0) throw new Error(`[BigMap] 配置表缺失或为空：${name}`);
    return rows;
}

function finiteNumber(value: unknown, path: string): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
        throw new Error(`${path} 必须是有限数字，收到 ${String(value)}`);
    }
    return parsed;
}

function requiredNumber(value: unknown, path: string): number {
    if (value === null || value === undefined || value === '') {
        throw new Error(`${path} 缺失`);
    }
    return finiteNumber(value, path);
}

function requiredInteger(value: unknown, path: string): number {
    return Math.round(requiredNumber(value, path));
}

function num(row: BigMapRow, field: string): number {
    return finiteNumber(row[field],
        `[BigMap] 字段 ${field}（id=${row.id ?? row.worldId ?? row.cityId ?? row.monsterId ?? '-'}，原值=${String(row[field])}）`);
}

function int(row: BigMapRow, field: string): number {
    return Math.round(num(row, field));
}

function text(row: BigMapRow, field: string): string {
    const value = row[field];
    return value === null || value === undefined ? '' : String(value);
}

function flag(row: BigMapRow, field: string): boolean {
    return int(row, field) !== 0;
}

function pickInt(row: BigMapRow, primary: string, fallback: string, defaultValue: number): number {
    for (const field of [primary, fallback]) {
        const value = row[field];
        if (value === undefined || value === null || value === '') continue;
        return int(row, field);
    }
    return defaultValue;
}

function optionalInt(row: BigMapRow, field: string, defaultValue = 0): number {
    const value = row[field];
    if (value === undefined || value === null || value === '') return defaultValue;
    return int(row, field);
}

function optionalFinite(row: BigMapRow, field: string, defaultValue: number, min: number, max: number): number {
    const value = row[field];
    if (value === undefined || value === null || value === '') return defaultValue;
    const parsed = finiteNumber(value, `[BigMap] 字段 ${field}（id=${row.id ?? '-'}）`);
    return Math.max(min, Math.min(max, parsed));
}

function parsePreBuild(value: unknown): readonly { readonly id: number; readonly level: number }[] {
    let raw = value;
    if (typeof raw === 'string') {
        if (!raw.trim()) return [];
        try { raw = JSON.parse(raw); } catch { return []; }
    }
    if (!Array.isArray(raw)) return [];
    const result: { id: number; level: number }[] = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== 'object') continue;
        const record = entry as { buildId?: unknown; buildLevel?: unknown };
        const id = Number(record.buildId);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        const level = Number(record.buildLevel);
        result.push({ id, level: Number.isSafeInteger(level) && level > 0 ? level : 1 });
    }
    return result;
}

function resType(row: BigMapRow): BigMapResType {
    const value = text(row, 'resType') as BigMapResType;
    if (!BIGMAP_RES_ORDER.includes(value)) {
        throw new Error(`[BigMap] 未知资源类型：${value}`);
    }
    return value;
}

export function parseBigMapConfig(tables: BigMapRawTables, options?: IBigMapParseOptions): IBigMapConfig {
    const citySource = options?.citySource ?? 'legacy';
    const world = parseWorld(table(tables, BIGMAP_TABLE.World)[0]);
    const schedule = parseBigMapCitySchedule(table(tables, BIGMAP_TABLE.Schedule)[0]);
    const buildingRows = table(tables, BIGMAP_TABLE.Building);
    const buildings = new Map<number, IBigMapBuildingConfig>();
    let mainBuildingId = 0;
    for (const row of buildingRows) {
        const item = parseBuilding(row);
        if (buildings.has(item.id)) throw new Error(`[BigMap] 建筑 id 重复：${item.id}`);
        buildings.set(item.id, item);
        if (item.kind === BigMapBuildingKind.Main) {
            if (mainBuildingId !== 0) throw new Error('[BigMap] 主城建筑只能有一个');
            mainBuildingId = item.id;
        }
    }
    if (mainBuildingId === 0) throw new Error('[BigMap] 缺少 baseBuildType = 1 的主城建筑');

    const levelRows = table(tables, BIGMAP_TABLE.BuildingLevel);
    const levels = parseBuildingLevels(levelRows, buildings);

    const resources = new Map<BigMapResType, IBigMapResConfig>();
    for (const row of table(tables, BIGMAP_TABLE.Resource)) {
        const item = parseResource(row);
        resources.set(item.resType, item);
    }
    for (const res of BIGMAP_RES_ORDER) {
        if (!resources.has(res)) throw new Error(`[BigMap] 资源定义缺 ${res}`);
    }

    const produce = parseProduce(levelRows, table(tables, BIGMAP_TABLE.Produce), buildings, resources);

    const queue = parseQueue(table(tables, BIGMAP_TABLE.Queue)[0]);
    const cityLevels = new Map<number, IBigMapCityLevelConfig>();
    for (const row of table(tables, BIGMAP_TABLE.CityLevel)) {
        const item = parseCityLevel(row);
        if (cityLevels.has(item.level)) throw new Error(`[BigMap] 城池等级重复：${item.level}`);
        cityLevels.set(item.level, item);
    }

    const camps = new Map<number, IBigMapCampConfig>();
    for (const row of table(tables, BIGMAP_TABLE.Camp)) {
        const item = parseCamp(row);
        if (camps.has(item.campId)) throw new Error(`[BigMap] 据点 campId 重复：${item.campId}`);
        camps.set(item.campId, item);
    }

    let cities: Map<number, IBigMapCityConfig>;
    if (citySource === 'camp') {

        const fallback = parseLegacyCityFallback(table(tables, BIGMAP_TABLE.City), cityLevels, camps);
        cities = buildBigMapCampCities(camps, cityLevels, fallback);
    } else {
        cities = new Map<number, IBigMapCityConfig>();
        for (const row of table(tables, BIGMAP_TABLE.City)) {
            const item = parseCity(row, cityLevels);
            if (cities.has(item.cityId)) throw new Error(`[BigMap] 城池 id 重复：${item.cityId}`);
            cities.set(item.cityId, item);
        }
        for (const city of cities.values()) {
            if (city.prevCityId !== 0 && !cities.has(city.prevCityId)) {
                throw new Error(`[BigMap] 城池 ${city.cityId} 的前置城池 ${city.prevCityId} 不存在`);
            }
            if (city.slotCount <= 0 || city.slot < 0 || city.slot >= city.slotCount) {
                throw new Error(`[BigMap] 城池 ${city.cityId} 的 slot/slotCount 越界`);
            }
        }
    }

    const ranks = parseRanks(table(tables, BIGMAP_TABLE.Rank));
    const scoreRule = parseScoreRule(table(tables, BIGMAP_TABLE.ScoreRule)[0]);

    const monsters = new Map<number, IBigMapMonsterConfig>();
    for (const row of table(tables, BIGMAP_TABLE.Monster)) {
        const item = parseMonster(row);
        if (monsters.has(item.id)) throw new Error(`[BigMap] 野怪 id 重复：${item.id}`);
        monsters.set(item.id, item);
    }

    const stamina = parseStamina(table(tables, BIGMAP_TABLE.Stamina)[0]);

    return {
        world, schedule, buildings, levels, produce, resources, queue,
        cities, camps, cityLevels, ranks, scoreRule, monsters, stamina, mainBuildingId,

        resourceIcons: new Map(),
    };
}

export function attachBigMapResourceItemIcons(
    config: IBigMapConfig,
    itemRows: readonly unknown[] | null | undefined,
): IBigMapConfig {
    const wanted = new Map<number, BigMapResType>();
    for (const res of config.resources.values()) {
        if (res.itemId > 0) wanted.set(res.itemId, res.resType);
    }
    if (wanted.size === 0 || !itemRows || itemRows.length === 0) return config;

    const byId = new Map<number, BigMapRow>();
    for (const row of itemRows) {
        if (!row || typeof row !== 'object') continue;
        const record = row as BigMapRow;
        const id = Number(record.resId);
        if (Number.isSafeInteger(id) && wanted.has(id)) byId.set(id, record);
    }

    const resourceIcons = new Map<BigMapResType, string>();
    for (const [itemId, resType] of wanted) {
        const icon = text(byId.get(itemId) ?? {}, 'icon').trim();
        if (icon) resourceIcons.set(resType, icon);
    }
    if (resourceIcons.size === 0) return config;
    return { ...config, resourceIcons };
}

export function parseBigMapCitySchedule(row: BigMapRow): IBigMapCitySchedule {
    const schedule: IBigMapCitySchedule = {
        utcOffsetSeconds: num(row, 'utcOffsetHours') * 3600,
        openAt: parseBigMapClockTime(text(row, 'openTime'), 'openTime'),
        lockAt: parseBigMapClockTime(text(row, 'lockTime'), 'lockTime'),
        settleAt: parseBigMapClockTime(text(row, 'settleTime'), 'settleTime'),
        snapshotAt: parseBigMapClockTime(text(row, 'snapshotTime'), 'snapshotTime'),

        crossDayStopMinutes: optionalInt(row, 'crossDayStopMinutes', 0),
    };
    validateBigMapCitySchedule(schedule);
    return schedule;
}

function parseWorld(row: BigMapRow): IBigMapWorldConfig {
    const world: IBigMapWorldConfig = {
        worldId: int(row, 'worldId'),
        worldName: text(row, 'worldName'),
        rows: int(row, 'rows'),
        cols: int(row, 'cols'),
        cityRing1: int(row, 'cityRing1'),
        cityRing2: int(row, 'cityRing2'),
        baseRadiusMin: int(row, 'baseRadiusMin'),
        baseRadiusMax: int(row, 'baseRadiusMax'),
        npcBaseCount: Math.max(0, int(row, 'npcBaseCount')),
        monsterRingMax: int(row, 'monsterRingMax'),
    };
    if (world.rows < 8 || world.cols < 8) throw new Error('[BigMap] 地图尺寸过小');
    if (world.cityRing1 <= 2 || world.cityRing1 >= Math.min(world.rows, world.cols) / 2) {
        throw new Error('[BigMap] cityRing1 必须落在 (2, 地图半径) 区间内');
    }
    if (world.baseRadiusMin > world.baseRadiusMax) throw new Error('[BigMap] 基地分布半径倒挂');
    return world;
}

function parseBuilding(row: BigMapRow): IBigMapBuildingConfig {

    const unlockType = optionalInt(row, 'unlockType', 1);
    const unlockParam = optionalInt(row, 'unlockParam', 0);
    const kind = num(row, 'baseBuildType');
    if (!Number.isInteger(kind) || kind < BigMapBuildingKind.Main || kind > BigMapBuildingKind.Decoration) {
        throw new Error(`[BigMap] baseBuildType 非法：${kind}`);
    }
    const rawCellId = row.basebuildPositon;
    const initialCellId = rawCellId === undefined || rawCellId === null || rawCellId === ''
        ? 0 : num(row, 'basebuildPositon');
    if (!Number.isInteger(initialCellId) || initialCellId < 0) {
        throw new Error(`[BigMap] basebuildPositon 非法：${initialCellId}`);
    }
    return {
        id: int(row, 'id'),
        name: text(row, 'baseBuildName'),
        kind,
        icon: text(row, 'baseBuildIcon').trim(),
        initialCellId: initialCellId || null,
        occupyHex: Math.max(1, pickInt(row, 'baseBuildSize', 'occupyHex', 1)),
        visualScale: optionalFinite(row, 'baseBuildVisualScale', 1, 0.5, 3),
        maxOwnNum: Math.max(1, pickInt(row, 'baseBuildMaxNum', 'maxOwnNum', 1)),

        unlockChapter: unlockType === 1 ? Math.max(0, unlockParam)
            : Math.max(0, optionalInt(row, 'unlockChapter', 0)),
        unlockType: unlockType > 0 ? unlockType : 1,
        unlockParam: Math.max(0, unlockParam),
        queueType: Math.max(1, optionalInt(row, 'queueType', 1)),
        sort: int(row, 'sort'),

        canMove: optionalInt(row, 'canMove', 1) !== 0,
        info: text(row, 'baseBuildInfo'),
    };
}

function parseBuildingLevels(
    rows: readonly BigMapRow[],
    buildings: ReadonlyMap<number, IBigMapBuildingConfig>,
): ReadonlyMap<number, ReadonlyMap<number, IBigMapBuildingLevelConfig>> {
    const byBuilding = new Map<number, Map<number, IBigMapBuildingLevelConfig>>();
    for (const row of rows) {
        const preBuildList = parsePreBuild(row.preBuild);
        const item: IBigMapBuildingLevelConfig = {
            id: int(row, 'id'),
            level: int(row, 'buildLevel'),
            costGrain: int(row, 'costGrain'),
            costWood: int(row, 'costWood'),
            costIron: int(row, 'costIron'),
            instantCost: int(row, 'instantCost'),
            preBuild: preBuildList,
            preBuildId: preBuildList[0]?.id ?? optionalInt(row, 'preBuildId', 0),
            preBuildLevel: preBuildList[0]?.level ?? optionalInt(row, 'preBuildLevel', 0),
            buildTime: int(row, 'buildTime'),
            maxOtherLevel: int(row, 'maxOtherLevel'),
            resCap: int(row, 'resCap'),

            attrBonus: Array.isArray(row.attrBonus) ? 0 : optionalInt(row, 'attrBonus', 0),
        };
        if (!buildings.has(item.id)) throw new Error(`[BigMap] 建筑升级表引用了不存在的建筑 ${item.id}`);
        let levels = byBuilding.get(item.id);
        if (!levels) { levels = new Map(); byBuilding.set(item.id, levels); }
        if (levels.has(item.level)) throw new Error(`[BigMap] 建筑 ${item.id} 等级 ${item.level} 重复`);
        if (item.buildTime < 0) throw new Error(`[BigMap] 建筑 ${item.id} 等级 ${item.level} 耗时非法`);
        levels.set(item.level, item);
    }

    for (const [id, levels] of byBuilding) {
        const max = Math.max(...levels.keys());
        for (let level = 1; level <= max; level += 1) {
            if (!levels.has(level)) throw new Error(`[BigMap] 建筑 ${id} 缺 ${level} 级配置`);
        }
    }
    return byBuilding;
}

function parseProduce(
    levelRows: readonly BigMapRow[],
    legacyRows: readonly BigMapRow[],
    buildings: ReadonlyMap<number, IBigMapBuildingConfig>,
    resources: ReadonlyMap<BigMapResType, IBigMapResConfig>,
): ReadonlyMap<number, ReadonlyMap<number, IBigMapProduceConfig>> {
    const byBuilding = new Map<number, Map<number, IBigMapProduceConfig>>();
    const resTypeByItemId = new Map<number, BigMapResType>();
    for (const res of resources.values()) {
        if (res.itemId > 0) resTypeByItemId.set(res.itemId, res.resType);
    }

    const push = (item: IBigMapProduceConfig): void => {
        if (!buildings.has(item.id)) throw new Error(`[BigMap] 产出配置引用了不存在的建筑 ${item.id}`);
        if (item.produceCap < item.producePerHour) {
            throw new Error(`[BigMap] 建筑 ${item.id} 等级 ${item.level} 的累积上限小于每小时产量`);
        }
        let levels = byBuilding.get(item.id);
        if (!levels) { levels = new Map(); byBuilding.set(item.id, levels); }
        levels.set(item.level, item);
    };

    for (const row of levelRows) {
        const itemId = optionalInt(row, 'resType', 0);
        if (itemId <= 0) continue;
        const type = resTypeByItemId.get(itemId);
        if (!type) {
            throw new Error(`[BigMap] baseBuildingLevel.resType=${itemId} 对不上任何资源的 itemId`);
        }
        push({
            id: int(row, 'id'),
            level: int(row, 'buildLevel'),
            resType: type,
            producePerHour: num(row, 'producePerHour'),
            produceCap: num(row, 'produceCap'),
        });
    }
    if (byBuilding.size > 0) return byBuilding;

    for (const row of legacyRows) {
        push({
            id: int(row, 'id'),
            level: int(row, 'buildLevel'),
            resType: resType(row),
            producePerHour: num(row, 'producePerHour'),
            produceCap: num(row, 'produceCap'),
        });
    }
    return byBuilding;
}

const BIGMAP_RESOURCE_ITEM_IDS: Readonly<Record<BigMapResType, number>> = {
    [BigMapResType.Grain]: 18501,
    [BigMapResType.Wood]: 18502,
    [BigMapResType.Iron]: 18503,
    [BigMapResType.Coin]: 18504,
    [BigMapResType.Stamina]: 18505,
};

function parseResource(row: BigMapRow): IBigMapResConfig {
    const type = resType(row);
    const itemId = row.itemId === undefined || row.itemId === null
        ? BIGMAP_RESOURCE_ITEM_IDS[type] : int(row, 'itemId');
    return {
        resType: type,
        name: text(row, 'resName'),
        startAmount: Math.max(0, int(row, 'startAmount')),
        itemId: Number.isSafeInteger(itemId) && itemId > 0 ? itemId : 0,
    };
}

const BIGMAP_QUEUE_CLIENT_DEFAULTS = { offlineMaxHours: 8, plotRows: 5, plotCols: 5 } as const;

function queueClientInt(row: BigMapRow, field: keyof typeof BIGMAP_QUEUE_CLIENT_DEFAULTS): number {
    if (!(field in row)) return BIGMAP_QUEUE_CLIENT_DEFAULTS[field];
    return readConfigInteger(row[field], `[BigMap] ${BIGMAP_TABLE.Queue}.${field}`, 0);
}

function parseQueue(row: BigMapRow): IBigMapQueueConfig {
    const queue: IBigMapQueueConfig = {
        maxBuildQueue: Math.max(1, int(row, 'maxBuildQueue')),
        initBuildQueue: Math.max(1, int(row, 'initBuildQueue')),
        queueUnlockCost2: Math.max(0, int(row, 'queueUnlockCost2')),
        queueUnlockCost3: Math.max(0, int(row, 'queueUnlockCost3')),
        cancelReturnRate: Math.min(1, Math.max(0, num(row, 'cancelReturnRate'))),
        offlineMaxHours: queueClientInt(row, 'offlineMaxHours'),
        upgradeUnlockChapter: Math.max(1, int(row, 'upgradeUnlockChapter')),
        plotRows: queueClientInt(row, 'plotRows'),
        plotCols: queueClientInt(row, 'plotCols'),
    };
    if (queue.initBuildQueue > queue.maxBuildQueue) throw new Error('[BigMap] 初始队列数大于上限');
    if (queue.plotRows < 3 || queue.plotCols < 3
        || queue.plotRows > 20 || queue.plotCols > 20) {
        throw new Error('[BigMap] 建造区行列必须在3～20之间');
    }
    return queue;
}

function parseCityLevel(row: BigMapRow): IBigMapCityLevelConfig {
    return {
        level: int(row, 'cityLevel'),
        warScoreRate: num(row, 'warScoreRate'),
        occupyScore: int(row, 'occupyScore'),
        powerThreshold: int(row, 'powerThreshold'),
        cityLevelCoeff: num(row, 'cityLevelCoeff'),
        staminaCost: int(row, 'staminaCost'),
        minOccupyWarScore: int(row, 'minOccupyWarScore'),
        defenseHp: int(row, 'defenseHp'),
    };
}

function parseCity(row: BigMapRow, cityLevels: ReadonlyMap<number, IBigMapCityLevelConfig>): IBigMapCityConfig {
    const cityLevel = int(row, 'cityLevel');
    const level = cityLevels.get(cityLevel);
    if (!level) throw new Error(`[BigMap] 城池等级 ${cityLevel} 未配置`);
    const available = flag(row, 'available');
    const layer = int(row, 'layer');

    if (available && layer !== 1) {
        throw new Error(`[BigMap] 城池 ${int(row, 'cityId')} 开放但层级不是个人层（本期未做联盟/战盟）`);
    }
    return {
        cityId: int(row, 'cityId'),
        name: text(row, 'cityName'),
        layer,
        available,
        cityLevel,
        unlockChapter: int(row, 'unlockChapter'),
        openDay: int(row, 'openDay'),

        staminaCost: int(row, 'staminaCost') || level.staminaCost,
        defenseHp: int(row, 'defenseHp') || level.defenseHp,
        radiateCapacity: Math.max(1, int(row, 'radiateCapacity')),
        cityLevelCoeff: num(row, 'cityLevelCoeff') || level.cityLevelCoeff,
        prevCityId: int(row, 'prevCityId'),
        rewardCoin: Math.max(0, int(row, 'rewardCoin')),
        desc: text(row, 'cityDesc'),
        slot: int(row, 'slot'),
        slotCount: int(row, 'slotCount'),
    };
}

function parseLegacyCityFallback(
    rows: readonly BigMapRow[],
    cityLevels: ReadonlyMap<number, IBigMapCityLevelConfig>,
    camps: ReadonlyMap<number, IBigMapCampConfig>,
): Map<number, IBigMapLegacyCityFallback> {
    const fallback = new Map<number, IBigMapLegacyCityFallback>();
    for (const row of rows) {
        const cityId = optionalInt(row, 'cityId', 0);
        if (!camps.has(cityId)) continue;
        const level = cityLevels.get(optionalInt(row, 'cityLevel', 0));
        const coeffValue = row.cityLevelCoeff;
        const coeff = coeffValue === undefined || coeffValue === null || coeffValue === ''
            ? 0 : Number(coeffValue);
        fallback.set(cityId, {
            defenseHp: optionalInt(row, 'defenseHp', 0) || level?.defenseHp || 0,
            radiateCapacity: Math.max(1, optionalInt(row, 'radiateCapacity', 0)),
            cityLevelCoeff: Number.isFinite(coeff) && coeff !== 0 ? coeff : level?.cityLevelCoeff ?? 1,
        });
    }
    return fallback;
}

function parseRanks(rows: readonly BigMapRow[]): readonly IBigMapRankConfig[] {
    const ranks = rows
        .map((row) => ({ rank: int(row, 'rank'), coeffPct: num(row, 'coeffPct') }))
        .sort((a, b) => a.rank - b.rank);
    ranks.forEach((item, index) => {
        if (item.rank !== index + 1) throw new Error('[BigMap] 名次系数必须从 1 开始连续');
        if (item.coeffPct <= 0) throw new Error('[BigMap] 名次系数必须为正');
    });
    if (ranks.length === 0) throw new Error('[BigMap] 名次系数表为空');
    return ranks;
}

function parseScoreRule(row: BigMapRow): IBigMapScoreRuleConfig {
    const rule: IBigMapScoreRuleConfig = {
        marginalDamageCap: Math.max(1, int(row, 'marginalDamageCap')),
        rankExtendStepPct: Math.max(0, num(row, 'rankExtendStepPct')),
        rankExtendMinPct: Math.max(0, num(row, 'rankExtendMinPct')),
        crowdBase: num(row, 'crowdBase'),
        crowdK: num(row, 'crowdK'),
        offRangeDamageCutPct: num(row, 'offRangeDamageCutPct'),
        npcScoreRatio: Math.max(0, num(row, 'npcScoreRatio')),
    };
    if (rule.rankExtendMinPct > 100) throw new Error('[BigMap] 名次系数下限超过 100%');
    return rule;
}

function campInt(row: BigMapRow, field: string, min: number, max = 0xFFFFFFFF): number {
    const path = `[BigMap] ${BIGMAP_TABLE.Camp}[campId=${row.campId}].${field}`;
    const value = requiredInteger(row[field], path);
    if (value < min || value > max) {
        throw new Error(`${path} 必须是 ${min}~${max} 的整数，收到 ${String(row[field])}`);
    }
    return value;
}

function campNumber(row: BigMapRow, field: string): number {
    const path = `[BigMap] ${BIGMAP_TABLE.Camp}[campId=${row.campId}].${field}`;
    const value = requiredNumber(row[field], path);
    if (value < 0) {
        throw new Error(`${path} 必须为非负有限数值，收到 ${String(row[field])}`);
    }
    return value;
}

function campIds(row: BigMapRow, field: string): readonly number[] {
    let value = row[field];
    if (typeof value === 'string') {
        try { value = JSON.parse(value); }
        catch { throw new Error(`[BigMap] 据点字段 ${field} 不是有效 JSON`); }
    }
    const path = `[BigMap] ${BIGMAP_TABLE.Camp}[campId=${row.campId}].${field}`;
    return readConfigArray(value, path).map((id, index) => {
        const itemPath = `${path}[${index}]`;
        const parsed = requiredInteger(id, itemPath);
        if (parsed < 1) {
            throw new Error(`${itemPath} 必须是正整数，收到 ${String(id)}`);
        }
        return parsed;
    });
}

function campEffects(row: BigMapRow, field: string): readonly Readonly<Record<string, number>>[] {
    const path = `[BigMap] ${BIGMAP_TABLE.Camp}[campId=${row.campId}].${field}`;
    return readConfigArray(row[field], path).map((effect, index) => {
        const itemPath = `${path}[${index}]`;
        return Object.fromEntries(Object.entries(readConfigObject(effect, itemPath)).map(([stat, value]) => [
            stat, requiredNumber(value, `${itemPath}.${stat}`),
        ]));
    });
}

function parseCamp(row: BigMapRow): IBigMapCampConfig {
    return {
        campId: campInt(row, 'campId', 1),
        battleId: campInt(row, 'campBattleId', 1),
        name: text(row, 'campName'),
        staminaCost: campInt(row, 'staminaCost', 0),
        desc: text(row, 'campDesc'),
        chapter: campInt(row, 'chapter', 1),
        gateNo: campInt(row, 'gateNo', 1),
        occupyType: campInt(row, 'occupyType', 1, 4),
        rallyOpen: campInt(row, 'rallyOpen', 0, 1) === 1,
        campSize: campInt(row, 'campSize', 1),
        adjacentCampIds: campIds(row, 'adjacentcampIds'),
        openDay: campInt(row, 'openDay', 0),
        dailyBattleLimit: campInt(row, 'dailyBattleLimit', 0),
        rankMinScore: campInt(row, 'rankMinScore', 0, Number.MAX_SAFE_INTEGER),
        warScoreRate: campNumber(row, 'warScoreRate'),
        singleDamageScoreMax: campInt(row, 'singleDamageScoreMax', 0, Number.MAX_SAFE_INTEGER),
        maxScoreConfig: campNumber(row, 'maxScoreConfig'),
        occupyScore: campInt(row, 'occupyScore', 0),
        minOccupyScore: campInt(row, 'minOccupyScore', 0, Number.MAX_SAFE_INTEGER),
        rankResetTime: campInt(row, 'rankResetTime', 0),
        warScoreReset: campInt(row, 'warScoreReset', 0, Number.MAX_SAFE_INTEGER),
        buffGroupIds: campIds(row, 'buffGroupId'),
        occupyBuffEffectId: campEffects(row, 'occupyBuffEffectId'),
        campDefenceEffect: campEffects(row, 'campDefenceEffect'),

        firstReward: parseDropList(row, 'firstReward', BIGMAP_TABLE.Camp),
        occupyReward: parseDropList(row, 'occupyReward', BIGMAP_TABLE.Camp),
        buffConNum: campInt(row, 'buffConNum', 0),
        buffReduceRate: campNumber(row, 'buffReduceRate'),
        buffInflucenRate: campNumber(row, 'buffInflucenRate'),
        iconPath: text(row, 'campIcon').trim(),
    };
}

function parseMonster(row: BigMapRow): IBigMapMonsterConfig {
    const common = {
        id: int(row, 'monsterId'),
        name: text(row, 'monsterName'),
        level: int(row, 'monsterLevel'),
        staminaCost: Math.max(0, int(row, 'staminaCost')),
    };
    if ('monsterBattle' in row || 'monsterSize' in row) {
        return {
            ...common,
            occupyHex: monsterInt(row, 'monsterSize', 1),
            battle: {
                battleId: monsterInt(row, 'monsterBattle', 1),
                recommendAttack: monsterInt(row, 'recommendAttack', 0),
                unlockType: monsterInt(row, 'unlockType', 0),
                unlockValue: monsterInt(row, 'unlockValue', 0),
                rallyOpen: monsterInt(row, 'rallyOpen', 0, 1) === 1,
                rallyNum: monsterInt(row, 'rallyNum', 0),
                rallyDamageBonusTiers: parseRallyDamageBonusTiers(row),
                firstKillDrops: parseDropList(row, 'firstKillDropId', BIGMAP_TABLE.Monster),
                normalDrops: parseDropList(row, 'normalDropId', BIGMAP_TABLE.Monster),
                iconPath: text(row, 'monsterHeaIcon'),
                modelPath: text(row, 'monsterModel'),
            },
            offlineBattle: null,
        };
    }

    return {
        ...common,
        occupyHex: Math.max(1, int(row, 'occupyHex')),
        battle: null,
        offlineBattle: {
            preLevel: Math.max(0, int(row, 'preLevel')),
            warScore: Math.max(0, int(row, 'warScore')),
            defenseHp: Math.max(1, int(row, 'defenseHp')),
            respawnSeconds: Math.max(0, int(row, 'respawnSeconds')),
            rewardGrain: Math.max(0, int(row, 'rewardGrain')),
            rewardWood: Math.max(0, int(row, 'rewardWood')),
            rewardIron: Math.max(0, int(row, 'rewardIron')),
            rewardCoin: Math.max(0, int(row, 'rewardCoin')),
        },
    };
}

function parseRallyDamageBonusTiers(row: BigMapRow): readonly { readonly memberCount: number; readonly pct: number }[] {
    const rawValue = row.rallyDamageBonusTiers;
    const path = `[BigMap] ${BIGMAP_TABLE.Monster}[monsterId=${String(row.monsterId)}].rallyDamageBonusTiers`;
    if (rawValue === undefined || rawValue === null || rawValue === '') return [];
    let parsed: unknown = rawValue;
    if (typeof parsed === 'string') {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            console.warn(`${path} 不是有效 JSON，已降级为全局 rallyDamageBonusPct`);
            return [];
        }
    }
    const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : null;
    if (!list) {
        console.warn(`${path} 结构非法，已降级为全局 rallyDamageBonusPct`);
        return [];
    }
    const tiers: { memberCount: number; pct: number }[] = [];
    for (const entry of list) {
        if (!entry || typeof entry !== 'object') {
            console.warn(`${path} 存在非法档位，已降级为全局 rallyDamageBonusPct`);
            return [];
        }
        const record = entry as { memberCount?: unknown; pct?: unknown };
        const memberCount = Number(record.memberCount);
        const pct = Number(record.pct);
        if (!Number.isInteger(memberCount) || memberCount < 1 || !Number.isFinite(pct) || pct < 0) {
            console.warn(`${path} 存在非法档位，已降级为全局 rallyDamageBonusPct`);
            return [];
        }
        tiers.push({ memberCount, pct });
    }
    return tiers;
}

function monsterInt(row: BigMapRow, field: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
    const path = `[BigMap] ${BIGMAP_TABLE.Monster}[monsterId=${row.monsterId}].${field}`;
    const value = requiredInteger(row[field], path);
    if (value < min || value > max) {
        throw new Error(`${path} 必须是 ${min}~${max} 的整数，收到 ${String(row[field])}`);
    }
    return value;
}

function parseDropList(row: BigMapRow, field: string, tableName: BigMapTableName): readonly IBigMapDrop[] {
    const path = `[BigMap] ${tableName}[id=${row.campId ?? row.monsterId}].${field}`;
    const drops = readConfigArray(row[field], path);
    return drops.map((drop, index) => {
        const itemPath = `${path}[${index}]`;
        const item = readConfigObject(drop, itemPath);
        const resId = requiredInteger(item.resId, itemPath + '.resId');
        const number = requiredInteger(item.number, itemPath + '.number');
        const pro = requiredInteger(item.pro, itemPath + '.pro');
        if (resId < 1) throw new Error(`${itemPath}.resId 必须是正整数，收到 ${String(item.resId)}`);
        if (number < 0) throw new Error(`${itemPath}.number 必须为非负整数，收到 ${String(item.number)}`);
        if (pro < 0 || pro > 10000) throw new Error(`${itemPath}.pro 必须是 0~10000 的整数，收到 ${String(item.pro)}`);
        return { resId, number, pro };
    });
}

function parseStamina(row: BigMapRow): IBigMapStaminaConfig {
    const stamina: IBigMapStaminaConfig = {
        staminaMax: Math.max(1, int(row, 'staminaMax')),
        recoverInterval: Math.max(1, int(row, 'recoverInterval')),
        buyTimesDaily: Math.max(0, int(row, 'buyTimesDaily')),
    };
    return stamina;
}
