import {
    BigMapQueueState,
    BIGMAP_RES_ORDER,
    type IBigMapBaseState,
    type IBigMapBuildingInstance,
    type IBigMapConfig,
    type IBigMapQueueSlot,
} from './BigMapTypes';
import { bigMapClampQueueUnlocked, bigMapFootprintHexIds, bigMapPlotCenterHexId, createBigMapBaseState } from './BigMapBase';
import { createBigMapBattleProgress, type IBigMapBattleProgress } from './BigMapBattle';
import type { IBigMapCityDayScore, IBigMapDaySnapshot } from './BigMapSnapshot';

const BIGMAP_SAVE_VERSION = 2;

export interface IBigMapSaveData {
    readonly version: number;
    readonly base: IBigMapBaseState;
    readonly battle: IBigMapBattleProgress;

    readonly savedAt: number;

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

function finiteNumber(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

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
    const candidates = rawBuildings
        .map((item) => sanitizeBuilding(item, config, now, plotSize, centerHexId))
        .filter((item): item is IBigMapBuildingInstance => item !== null);
    const mainFootprint = bigMapFootprintHexIds(
        config.queue.plotRows,
        config.queue.plotCols,
        config.buildings.get(config.mainBuildingId)?.occupyHex ?? 1,
        centerHexId,
    );
    const hasMain = candidates.some((item) => item.buildingId === config.mainBuildingId);
    const reservedMainCells = hasMain ? null : new Set(mainFootprint);
    const prioritized = hasMain
        ? [...candidates.filter((item) => item.buildingId === config.mainBuildingId),
            ...candidates.filter((item) => item.buildingId !== config.mainBuildingId)]
        : candidates;
    const usedCells = new Set<number>();
    const usedIds = new Set<number>();
    const accepted = new Set<IBigMapBuildingInstance>();
    let instanceSeq = 1;
    for (const sanitized of prioritized) {
        const footprint = bigMapFootprintHexIds(
            config.queue.plotRows,
            config.queue.plotCols,
            config.buildings.get(sanitized.buildingId)?.occupyHex ?? 1,
            sanitized.hexId,
        );
        if (footprint.some((hexId) => usedCells.has(hexId)
            || (reservedMainCells !== null && reservedMainCells.has(hexId)))
            || usedIds.has(sanitized.instanceId)) continue;
        for (const hexId of footprint) usedCells.add(hexId);
        usedIds.add(sanitized.instanceId);
        accepted.add(sanitized);
        instanceSeq = Math.max(instanceSeq, sanitized.instanceId);
    }
    const buildings = candidates.filter((item) => accepted.has(item));
    if (!hasMain) {
        instanceSeq += 1;
        buildings.push({
            instanceId: instanceSeq,
            buildingId: config.mainBuildingId,
            level: 1,
            hexId: centerHexId,
            stored: 0,
            lastTickAt: now,
        });
        for (const hexId of mainFootprint) usedCells.add(hexId);
    }

    const rawQueues = Array.isArray(baseRaw.queues) ? baseRaw.queues : [];
    const queueUnlocked = bigMapClampQueueUnlocked(config, baseRaw.queueUnlocked);
    const queues: IBigMapQueueSlot[] = [];
    const occupiedQueueCells = new Set(usedCells);
    const upgradeTargets = new Set<number>();
    const idleSlot = (slotIndex: number): IBigMapQueueSlot => normalizeQueueSlot(slotIndex, undefined, config, now, plotSize);
    for (let index = 0; index < config.queue.maxBuildQueue; index += 1) {
        const rawSlot = rawQueues.find((slot) => Number(slot?.slotIndex) === index);
        const slot = normalizeQueueSlot(index, rawSlot, config, now, plotSize);
        if (index >= queueUnlocked) {
            queues.push(idleSlot(index));
            continue;
        }
        if (slot.state !== BigMapQueueState.Building) {
            queues.push(slot);
            continue;
        }
        if (slot.instanceId > 0) {
            const target = buildings.find((item) => item.instanceId === slot.instanceId && item.buildingId === slot.buildingId);
            if (!target) {
                queues.push(idleSlot(index));
                continue;
            }
            if (upgradeTargets.has(slot.instanceId)) {
                queues.push(idleSlot(index));
                continue;
            }
            if (slot.targetLevel <= target.level) {
                queues.push(idleSlot(index));
                continue;
            }
            upgradeTargets.add(slot.instanceId);
            queues.push(slot);
            continue;
        }
        if (slot.anchorHexId === undefined) {
            queues.push(idleSlot(index));
            continue;
        }
        const footprint = bigMapFootprintHexIds(
            config.queue.plotRows,
            config.queue.plotCols,
            config.buildings.get(slot.buildingId)?.occupyHex ?? 1,
            slot.anchorHexId,
        );
        if (footprint.some((hexId) => occupiedQueueCells.has(hexId))) {
            queues.push(idleSlot(index));
            continue;
        }
        for (const hexId of footprint) occupiedQueueCells.add(hexId);
        queues.push(slot);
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

        queueUnlocked,
        res,
        stamina: clampInt(baseRaw.stamina, 0, config.stamina.staminaMax, config.stamina.staminaMax),
        staminaAt: finiteNumber(baseRaw.staminaAt, now),
    };

    const battleRaw: Partial<IBigMapBattleProgress> = source.battle ?? {};
    const battle: IBigMapBattleProgress = {
        cityHp: finiteRecord(battleRaw.cityHp),
        cityWarScore: finiteRecord(battleRaw.cityWarScore),
        monsterWarScore: finiteRecord(battleRaw.monsterWarScore),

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
