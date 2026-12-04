/**
 *内存存档结构 —— 纯数据 + 纯函数，不碰 `sys.localStorage`。
 *
 *联机态服务端是唯一真源，端上只把它当会话内状态容器；
 *保留 `normalizeBigMapSave` 是为了单测 / 编辑器预览读旧内存快照时能修脏档。
 */
import {
    BigMapQueueState,
    BIGMAP_RES_ORDER,
    type IBigMapBaseState,
    type IBigMapBuildingInstance,
    type IBigMapConfig,
    type IBigMapQueueSlot,
} from './BigMapTypes';
import { bigMapClampQueueUnlocked, bigMapPlotCenterHexId, createBigMapBaseState } from './BigMapBase';
import { createBigMapBattleProgress, type IBigMapBattleProgress } from './BigMapBattle';
import type { IBigMapCityDayScore, IBigMapDaySnapshot } from './BigMapSnapshot';

/** 存档版本：结构变更时 +1；旧档缺的字段由 `normalizeBigMapSave` 统一补默认值（v2 加当日快照）。 */
const BIGMAP_SAVE_VERSION = 2;

export interface IBigMapSaveData {
    readonly version: number;
    readonly base: IBigMapBaseState;
    readonly battle: IBigMapBattleProgress;
    /** 上次保存的逻辑秒（离线产出按它算）。 */
    readonly savedAt: number;
    /** 最近一次当日战绩快照（22:00 定格）；没出过就是 `null`。 */
    readonly snapshot: IBigMapDaySnapshot | null;
}

export function createBigMapSave(config: IBigMapConfig, now: number): IBigMapSaveData {
    return {
        version: BIGMAP_SAVE_VERSION,
        base: createBigMapBaseState(config, now),
        battle: createBigMapBattleProgress(),
        savedAt: now,
        snapshot: null,
    };
}

/**
 *快照清洗：结构不对就整份丢掉（快照只是展示用，丢了不影响玩法进度）。
 *
 *注意别「部分保留」：半份快照会让「昨日战绩」出现缺城或名次错位，比没有更容易误导。
 */
function sanitizeSnapshot(raw: unknown): IBigMapDaySnapshot | null {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Partial<IBigMapDaySnapshot>;
    const day = Number(item.day);
    const at = Number(item.at);
    const totalWarScore = Number(item.totalWarScore);
    if (!Number.isFinite(day) || !Number.isFinite(at) || !Number.isFinite(totalWarScore)) return null;
    const rawCities = item.cities;
    if (!rawCities || typeof rawCities !== 'object') return null;
    const cities: Record<string, IBigMapCityDayScore> = {};
    for (const [key, value] of Object.entries(rawCities as Record<string, unknown>)) {
        if (!Number.isFinite(Number(key)) || !value || typeof value !== 'object') continue;
        const score = value as Partial<IBigMapCityDayScore>;
        const rank = Number(score.rank);
        const warScore = Number(score.warScore);
        if (!Number.isFinite(rank) || !Number.isFinite(warScore)) continue;
        cities[key] = { rank: Math.max(1, Math.round(rank)), warScore: Math.round(warScore) };
    }
    return { day: Math.round(day), at, totalWarScore: Math.max(0, Math.round(totalWarScore)), cities };
}

/** 读档取数：`Number()` 只算一次，非有限值一律回退（字符串数字照常转数字）。 */
function finiteNumber(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

/** 脏档里的键值表：只留有限数字键值，负数夹到 0，避免字符串 / NaN 流进战斗公式。 */
function finiteRecord(raw: unknown): Readonly<Record<number, number>> {
    if (!raw || typeof raw !== 'object') return {};
    const record: Record<number, number> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        const id = Number(key);
        const number = Number(value);
        if (!Number.isFinite(id) || !Number.isFinite(number)) continue;
        record[id] = Math.max(0, number);
    }
    return record;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, Math.round(parsed)));
}

function sanitizeBuilding(
    raw: unknown,
    config: IBigMapConfig,
    now: number,
    plotSize: number,
    centerHexId: number,
): IBigMapBuildingInstance | null {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Partial<IBigMapBuildingInstance>;
    const buildingId = Number(item.buildingId);
    const levels = config.levels.get(buildingId);
    //没有等级配置就没法落地，按「建筑不认识」处理；否则 `Math.max()` 会给空表返回 -Infinity。
    if (!levels || levels.size === 0) return null;
    const maxLevel = Math.max(...levels.keys());
    const level = clampInt(item.level, 1, maxLevel, 1);
    const hexId = clampInt(item.hexId, 0, plotSize - 1, centerHexId);
    const produce = config.produce.get(buildingId)?.get(level);
    const stored = produce ? Math.min(produce.produceCap, Math.max(0, finiteNumber(item.stored, 0))) : 0;
    return {
        instanceId: Math.max(1, Math.round(finiteNumber(item.instanceId, 1))),
        buildingId,
        level,
        hexId,
        stored,
        lastTickAt: finiteNumber(item.lastTickAt, now),
    };
}

/**
 *队列槽清洗：只认「建造中 + 建筑有等级配置 + 有完成时刻」的槽，其余回空闲。
 *
 *`targetLevel` 夹到该建筑的最高级：脏档写 999 会在落地时造出配置外的等级。
 */
function normalizeQueueSlot(
    slotIndex: number,
    raw: Partial<IBigMapQueueSlot> | undefined,
    config: IBigMapConfig,
    now: number,
    plotSize: number,
): IBigMapQueueSlot {
    const buildingId = Number(raw?.buildingId);
    const levels = config.buildings.has(buildingId) ? config.levels.get(buildingId) : undefined;
    const maxLevel = levels && levels.size > 0 ? Math.max(...levels.keys()) : 0;
    const building = Number(raw?.state) === BigMapQueueState.Building
        && maxLevel > 0
        && Number(raw?.finishAt) > 0;
    if (!building) {
        return {
            slotIndex,
            state: BigMapQueueState.Idle,
            buildingId: 0,
            instanceId: 0,
            targetLevel: 0,
            startAt: 0,
            finishAt: 0,
        };
    }
    const anchorHexId = clampInt(raw?.anchorHexId, 0, plotSize - 1, -1);
    return {
        slotIndex,
        state: BigMapQueueState.Building,
        buildingId,
        instanceId: Math.max(0, Math.round(finiteNumber(raw?.instanceId, 0))),
        targetLevel: clampInt(raw?.targetLevel, 1, maxLevel, 1),
        anchorHexId: anchorHexId >= 0 ? anchorHexId : undefined,
        startAt: finiteNumber(raw?.startAt, now) || now,
        finishAt: finiteNumber(raw?.finishAt, now) || now,
    };
}

/** 修档：不认识的东西一律丢，认识的字段一律夹到合法区间。 */
export function normalizeBigMapSave(
    raw: unknown,
    config: IBigMapConfig,
    now: number,
): IBigMapSaveData {
    const fallback = createBigMapSave(config, now);
    if (!raw || typeof raw !== 'object') return fallback;
    const source = raw as Partial<IBigMapSaveData>;
    const baseRaw = source.base;
    if (!baseRaw || typeof baseRaw !== 'object') return fallback;

    const plotSize = config.queue.plotRows * config.queue.plotCols;
    const centerHexId = bigMapPlotCenterHexId(config.queue.plotRows, config.queue.plotCols);
    const rawBuildings = Array.isArray(baseRaw.buildings) ? baseRaw.buildings : [];
    const buildings: IBigMapBuildingInstance[] = [];
    const usedCells = new Set<number>();
    const usedIds = new Set<number>();
    let instanceSeq = 1;
    for (const item of rawBuildings) {
        const sanitized = sanitizeBuilding(item, config, now, plotSize, centerHexId);
        if (!sanitized) continue;
        //同格重复 / 同 id 重复都丢掉 —— 这两种脏数据会直接让建造区渲染错位。
        if (usedCells.has(sanitized.hexId) || usedIds.has(sanitized.instanceId)) continue;
        usedCells.add(sanitized.hexId);
        usedIds.add(sanitized.instanceId);
        instanceSeq = Math.max(instanceSeq, sanitized.instanceId);
        buildings.push(sanitized);
    }
    //没有主城就补一座（否则整条建造链都点不动）。
    if (!buildings.some((item) => item.buildingId === config.mainBuildingId) && !usedCells.has(centerHexId)) {
        instanceSeq += 1;
        buildings.push({
            instanceId: instanceSeq,
            buildingId: config.mainBuildingId,
            level: 1,
            hexId: centerHexId,
            stored: 0,
            lastTickAt: now,
        });
    }

    const rawQueues = Array.isArray(baseRaw.queues) ? baseRaw.queues : [];
    const queues: IBigMapQueueSlot[] = [];
    for (let index = 0; index < config.queue.maxBuildQueue; index += 1) {
        const rawSlot = rawQueues.find((slot) => Number(slot?.slotIndex) === index);
        queues.push(normalizeQueueSlot(index, rawSlot, config, now, plotSize));
    }

    const res = { ...fallback.base.res };
    const rawRes = (baseRaw.res ?? {}) as Record<string, unknown>;
    for (const type of BIGMAP_RES_ORDER) {
        const value = Number(rawRes[type]);
        res[type] = Number.isFinite(value) && value >= 0 ? value : res[type];
    }

    const base: IBigMapBaseState = {
        instanceSeq,
        buildings,
        queues,
        //队列数量是存档权威（文档口径：付费解锁，不来自建筑），只夹到合法区间。
        queueUnlocked: bigMapClampQueueUnlocked(config, baseRaw.queueUnlocked),
        res,
        stamina: clampInt(baseRaw.stamina, 0, config.stamina.staminaMax, config.stamina.staminaMax),
        staminaAt: finiteNumber(baseRaw.staminaAt, now),
    };

    const battleRaw: Partial<IBigMapBattleProgress> = source.battle ?? {};
    const battle: IBigMapBattleProgress = {
        cityHp: finiteRecord(battleRaw.cityHp),
        cityWarScore: finiteRecord(battleRaw.cityWarScore),
        monsterWarScore: finiteRecord(battleRaw.monsterWarScore),
        //只保留配置里存在的城池，防止删表后残留脏 id 卡住解锁链。
        occupiedCityIds: (Array.isArray(battleRaw.occupiedCityIds) ? battleRaw.occupiedCityIds : [])
            .map((id) => Number(id))
            .filter((id) => config.cities.has(id)),
        monsterHp: finiteRecord(battleRaw.monsterHp),
        monsterRespawnAt: finiteRecord(battleRaw.monsterRespawnAt),
        clearedMonsterLevel: clampInt(battleRaw.clearedMonsterLevel, 0, 99, 0),
        totalWarScore: Math.max(0, finiteNumber(battleRaw.totalWarScore, 0)),
    };

    return {
        version: BIGMAP_SAVE_VERSION,
        base,
        battle,
        savedAt: finiteNumber(source.savedAt, now),
        snapshot: sanitizeSnapshot(source.snapshot),
    };
}

/** 序列化：只写必要字段，避免把整份配置/世界塞进存档。 */
export function serializeBigMapSave(save: IBigMapSaveData): string {
    return JSON.stringify({
        version: save.version,
        savedAt: save.savedAt,
        base: {
            instanceSeq: save.base.instanceSeq,
            queueUnlocked: save.base.queueUnlocked,
            res: save.base.res,
            stamina: save.base.stamina,
            staminaAt: save.base.staminaAt,
            buildings: save.base.buildings.map((item) => ({
                instanceId: item.instanceId,
                buildingId: item.buildingId,
                level: item.level,
                hexId: item.hexId,
                stored: item.stored,
                lastTickAt: item.lastTickAt,
            })),
            queues: save.base.queues.map((slot) => ({
                slotIndex: slot.slotIndex,
                state: slot.state,
                buildingId: slot.buildingId,
                instanceId: slot.instanceId,
                targetLevel: slot.targetLevel,
                anchorHexId: slot.anchorHexId,
                startAt: slot.startAt,
                finishAt: slot.finishAt,
            })),
        },
        battle: save.battle,
        snapshot: save.snapshot,
    });
}

/** 反序列化：解析失败或结构不可用都退回新档，绝不抛错到界面；版本号由 `normalizeBigMapSave` 统一改写为当前版本。 */
export function parseBigMapSave(
    text: string | null | undefined,
    config: IBigMapConfig,
    now: number,
): { save: IBigMapSaveData; fresh: boolean } {
    if (!text) return { save: createBigMapSave(config, now), fresh: true };
    try {
        const parsed = JSON.parse(text);
        return { save: normalizeBigMapSave(parsed, config, now), fresh: false };
    } catch {
        return { save: createBigMapSave(config, now), fresh: true };
    }
}
