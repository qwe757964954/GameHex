import { hexGridNeighborIds } from '../../../core/hex/HexGridLayout';
import {
    BigMapQueueState,
    BigMapRejectCode,
    BIGMAP_BUILD_RES,
    BigMapResType,
    type IBigMapActionResult,
    type IBigMapBuildingInstance,
    type IBigMapConfig,
    type IBigMapBaseState,
    type IBigMapMissingRes,
    type IBigMapQueueSlot,
    type IBigMapReject,
} from './BigMapTypes';
import { bigMapBuildingUnlock, bigMapUpgradeUnlock, type IBigMapUnlockContext } from './BigMapUnlock';

export function bigMapPlotHexId(row: number, column: number, plotCols: number): number {
    return row * plotCols + column;
}

export function bigMapPlotCenterHexId(plotRows: number, plotCols: number): number {
    return Math.floor(plotRows / 2) * plotCols + Math.floor(plotCols / 2);
}

export function bigMapPlotNeighbors(hexId: number, plotRows: number, plotCols: number): readonly number[] {
    return hexGridNeighborIds(hexId, plotRows, plotCols);
}

function emptyRes(): Record<BigMapResType, number> {
    return {
        [BigMapResType.Grain]: 0,
        [BigMapResType.Wood]: 0,
        [BigMapResType.Iron]: 0,
        [BigMapResType.Coin]: 0,
        [BigMapResType.Stamina]: 0,
    };
}

export function createBigMapBaseState(config: IBigMapConfig, now: number): IBigMapBaseState {
    const res = emptyRes();
    for (const item of config.resources.values()) res[item.resType] = item.startAmount;
    const center = bigMapPlotCenterHexId(config.queue.plotRows, config.queue.plotCols);
    const main: IBigMapBuildingInstance = {
        instanceId: 1,
        buildingId: config.mainBuildingId,
        level: 1,
        hexId: center,
        stored: 0,
        lastTickAt: now,
    };
    const queues: IBigMapQueueSlot[] = [];
    for (let index = 0; index < config.queue.maxBuildQueue; index += 1) {
        queues.push({
            slotIndex: index,
            state: BigMapQueueState.Idle,
            buildingId: 0,
            instanceId: 0,
            targetLevel: 0,
            startAt: 0,
            finishAt: 0,
        });
    }
    return {
        instanceSeq: 1,
        buildings: [main],
        queues,
        queueUnlocked: config.queue.initBuildQueue,
        res,
        stamina: config.stamina.staminaMax,
        staminaAt: now,
    };
}

export function bigMapMainBuilding(
    config: IBigMapConfig,
    state: IBigMapBaseState,
): IBigMapBuildingInstance | null {
    return state.buildings.find((item) => item.buildingId === config.mainBuildingId) ?? null;
}

export function bigMapMainLevel(config: IBigMapConfig, state: IBigMapBaseState): number {
    return bigMapMainBuilding(config, state)?.level ?? 0;
}

export function bigMapBuildingCount(state: IBigMapBaseState, buildingId: number): number {
    return state.buildings.filter((item) => item.buildingId === buildingId).length;
}

export function bigMapBuildingCountWithQueue(state: IBigMapBaseState, buildingId: number): number {
    const queued = state.queues.filter((slot) => (
        slot.state === BigMapQueueState.Building && slot.instanceId === 0 && slot.buildingId === buildingId
    )).length;
    return bigMapBuildingCount(state, buildingId) + queued;
}

export function bigMapResCap(config: IBigMapConfig, state: IBigMapBaseState, res: BigMapResType): number {
    if (res === BigMapResType.Stamina) return config.stamina.staminaMax;
    if (res === BigMapResType.Coin) return Number.POSITIVE_INFINITY;
    const level = bigMapMainLevel(config, state);
    const levelConfig = config.levels.get(config.mainBuildingId)?.get(level);
    return levelConfig ? levelConfig.resCap : Number.POSITIVE_INFINITY;
}

/** 建造区 5×5 共 25 格全部开放：显示范围与可放置范围一致，不再有黑灰未解锁格。 */
export const BIGMAP_BASE_INIT_UNLOCKED_CELLS = 25;

/** 已全量开放，不再随已建建筑数递增。 */
export const BIGMAP_BASE_UNLOCK_PER_BUILDING = 0;

export function bigMapFootprintHexIds(
    plotRows: number,
    plotCols: number,
    occupyHex: number,
    anchorHexId: number,
): readonly number[] {
    const size = Math.max(1, Math.round(occupyHex) || 1);
    const rows = Math.max(1, Math.round(plotRows) || 1);
    const total = rows * Math.max(1, Math.round(plotCols) || 1);
    if (size === 1) return [anchorHexId];
    const cells: number[] = [];
    const queue: number[] = [anchorHexId];
    const seen = new Set<number>();
    for (let head = 0; head < queue.length && cells.length < size; head += 1) {
        const hexId = queue[head];
        if (seen.has(hexId) || hexId < 0 || hexId >= total) continue;
        seen.add(hexId);
        cells.push(hexId);
        for (const neighbor of bigMapPlotNeighbors(hexId, rows, plotCols)) queue.push(neighbor);
    }
    return cells;
}

function occupyCells(
    config: IBigMapConfig,
    buildingId: number,
    anchorHexId: number,
): readonly number[] {
    const configBuilding = config.buildings.get(buildingId);
    return bigMapFootprintHexIds(
        config.queue.plotRows,
        config.queue.plotCols,
        configBuilding?.occupyHex ?? 1,
        anchorHexId,
    );
}

export function bigMapUnlockedPlotHexIds(
    config: IBigMapConfig,
    state: IBigMapBaseState,
): readonly number[] {
    const rows = config.queue.plotRows;
    const cols = config.queue.plotCols;
    const total = rows * cols;
    const built = state.buildings.length;
    const wanted = BIGMAP_BASE_INIT_UNLOCKED_CELLS
        + BIGMAP_BASE_UNLOCK_PER_BUILDING * Math.max(0, built - 1);
    const count = Math.max(0, Math.min(total, wanted));
    const center = bigMapPlotCenterHexId(rows, cols);
    const cells: number[] = [];
    const seen = new Set<number>([center]);
    const queue: number[] = [center];
    for (let head = 0; head < queue.length && cells.length < count; head += 1) {
        const hexId = queue[head];
        cells.push(hexId);
        for (const neighbor of bigMapPlotNeighbors(hexId, rows, cols)) {
            if (seen.has(neighbor)) continue;
            seen.add(neighbor);
            queue.push(neighbor);
        }
    }
    return cells;
}

export interface IBigMapPlotFootprint {
    readonly hexId: number;
    readonly anchorHexId: number;
    readonly instanceId: number;
    readonly buildingId: number;
}

export function bigMapPlotFootprints(
    config: IBigMapConfig,
    state: IBigMapBaseState,
): ReadonlyMap<number, IBigMapPlotFootprint> {
    const map = new Map<number, IBigMapPlotFootprint>();
    for (const item of state.buildings) {
        for (const hexId of occupyCells(config, item.buildingId, item.hexId)) {
            map.set(hexId, {
                hexId, anchorHexId: item.hexId, instanceId: item.instanceId, buildingId: item.buildingId,
            });
        }
    }
    for (const queue of state.queues) {
        if (queue.state !== BigMapQueueState.Building || queue.instanceId !== 0 || queue.anchorHexId === undefined) continue;
        for (const hexId of occupyCells(config, queue.buildingId, queue.anchorHexId)) {
            if (map.has(hexId)) continue;
            map.set(hexId, {
                hexId, anchorHexId: queue.anchorHexId, instanceId: 0, buildingId: queue.buildingId,
            });
        }
    }
    return map;
}

export interface IBigMapBaseIndex {
    readonly footprints: ReadonlyMap<number, IBigMapPlotFootprint>;
    readonly footprintCells: ReadonlyMap<number, readonly number[]>;
    readonly unlockedHexIds: readonly number[];
    readonly unlocked: ReadonlySet<number>;
    readonly occupied: ReadonlySet<number>;
}

export function buildBigMapBaseIndex(
    config: IBigMapConfig,
    state: IBigMapBaseState,
): IBigMapBaseIndex {
    const footprints = bigMapPlotFootprints(config, state);
    const cellsByAnchor = new Map<number, number[]>();
    for (const [hexId, footprint] of footprints) {
        const cells = cellsByAnchor.get(footprint.anchorHexId);
        if (cells) cells.push(hexId);
        else cellsByAnchor.set(footprint.anchorHexId, [hexId]);
    }
    const unlockedHexIds = bigMapUnlockedPlotHexIds(config, state);
    return {
        footprints,
        footprintCells: cellsByAnchor,
        unlockedHexIds,
        unlocked: new Set(unlockedHexIds),
        occupied: new Set(footprints.keys()),
    };
}

function occupiedWithoutInstance(index: IBigMapBaseIndex, instanceId: number): ReadonlySet<number> {
    if (instanceId === 0) return index.occupied;
    const cells = new Set<number>();
    for (const [hexId, footprint] of index.footprints) {
        if (footprint.instanceId !== instanceId) cells.add(hexId);
    }
    return cells;
}

export function bigMapClampQueueUnlocked(config: IBigMapConfig, value: unknown): number {
    const parsed = Math.round(Number(value));
    if (!Number.isFinite(parsed)) return config.queue.initBuildQueue;
    return Math.min(config.queue.maxBuildQueue, Math.max(config.queue.initBuildQueue, parsed));
}

export interface IBigMapQueueUnlockCheck {
    readonly current: number;
    readonly max: number;

    readonly cost: number;
    readonly reject: IBigMapReject | null;
}

export interface IBigMapQueueUnlockResult {
    readonly ok: boolean;
    readonly reject: IBigMapReject | null;
    readonly cost: number;
    readonly state: IBigMapBaseState | null;
}

export function bigMapQueueUnlockCheck(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    checkCoin = true,
): IBigMapQueueUnlockCheck {
    const current = bigMapClampQueueUnlocked(config, state.queueUnlocked);
    const max = config.queue.maxBuildQueue;
    if (current >= max) {
        return { current, max, cost: 0, reject: { code: BigMapRejectCode.QueueFull } };
    }
    const cost = current <= 1 ? config.queue.queueUnlockCost2 : config.queue.queueUnlockCost3;
    if (!Number.isFinite(cost) || cost <= 0) {
        return {
            current, max, cost: 0,
            reject: { code: BigMapRejectCode.Internal, detail: '下一条建造队列未配置价格' },
        };
    }
    if (checkCoin && state.res.coin < cost) {
        return {
            current, max, cost,
            reject: { code: BigMapRejectCode.CoinNotEnough, need: Math.round(cost) },
        };
    }
    return { current, max, cost, reject: null };
}

export function bigMapUnlockQueue(
    config: IBigMapConfig,
    state: IBigMapBaseState,
): IBigMapQueueUnlockResult {
    const check = bigMapQueueUnlockCheck(config, state);
    if (check.reject) return { ok: false, reject: check.reject, cost: check.cost, state: null };
    return {
        ok: true,
        reject: null,
        cost: check.cost,
        state: {
            ...state,
            queueUnlocked: check.current + 1,
            res: { ...state.res, coin: state.res.coin - check.cost },
        },
    };
}

function occupiedPlotCells(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    ignoreInstanceId = 0,
): Set<number> {
    const cells = new Set<number>();
    for (const [hexId, footprint] of bigMapPlotFootprints(config, state)) {
        if (footprint.instanceId === ignoreInstanceId && ignoreInstanceId !== 0) continue;
        cells.add(hexId);
    }
    return cells;
}

export function bigMapFreeQueueSlot(state: IBigMapBaseState): IBigMapQueueSlot | null {
    for (let index = 0; index < state.queueUnlocked; index += 1) {
        const slot = state.queues[index];
        if (slot && slot.state === BigMapQueueState.Idle) return slot;
    }
    return null;
}

export function bigMapCanPlace(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    unlock: IBigMapUnlockContext,
    buildingId: number,
    hexId: number,
    checkResources = true,
    index?: IBigMapBaseIndex,
): IBigMapActionResult {
    const building = config.buildings.get(buildingId);
    if (!building) {
        return { ok: false, reject: { code: BigMapRejectCode.Internal, detail: `建筑 ${buildingId} 不在配置里` } };
    }
    const unlocked = bigMapBuildingUnlock(building, unlock);
    if (!unlocked.unlocked) return { ok: false, reject: { code: BigMapRejectCode.Locked, reason: unlocked.reason } };
    if (bigMapBuildingCountWithQueue(state, buildingId) >= building.maxOwnNum) {
        return {
            ok: false,
            reject: { code: BigMapRejectCode.CountLimit, name: building.name, max: building.maxOwnNum },
        };
    }
    const plotSize = config.queue.plotRows * config.queue.plotCols;
    const cells = occupyCells(config, buildingId, hexId);
    if (cells.length < building.occupyHex) {
        return { ok: false, reject: { code: BigMapRejectCode.PlotSpaceShort } };
    }
    if (cells.some((cell) => cell < 0 || cell >= plotSize)) {
        return { ok: false, reject: { code: BigMapRejectCode.PlotOutOfRange } };
    }
    const unlockedCells = index ? index.unlocked : new Set(bigMapUnlockedPlotHexIds(config, state));
    if (cells.some((cell) => !unlockedCells.has(cell))) {
        return { ok: false, reject: { code: BigMapRejectCode.PlotLocked } };
    }
    const taken = index ? index.occupied : occupiedPlotCells(config, state);
    if (cells.some((cell) => taken.has(cell))) return { ok: false, reject: { code: BigMapRejectCode.PlotOccupied } };
    if (!bigMapFreeQueueSlot(state)) return { ok: false, reject: { code: BigMapRejectCode.QueueFull } };
    const cost = config.levels.get(buildingId)?.get(1);
    if (!cost) {
        return {
            ok: false,
            reject: { code: BigMapRejectCode.Internal, detail: `建筑 ${buildingId} 缺少 1 级建造配置` },
        };
    }
    if (checkResources) {
        const missing = bigMapMissingResList(config, state, cost);
        if (missing.length > 0) return { ok: false, reject: { code: BigMapRejectCode.ResourceShort, missing } };
    }
    return { ok: true, reject: null };
}

export function bigMapCanMove(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    instanceId: number,
    hexId: number,
    index?: IBigMapBaseIndex,
): IBigMapActionResult {
    const building = state.buildings.find((item) => item.instanceId === instanceId);
    if (!building) return { ok: false, reject: { code: BigMapRejectCode.BuildingMissing } };
    if (building.hexId === hexId) return { ok: false, reject: { code: BigMapRejectCode.SamePosition } };
    const plotSize = config.queue.plotRows * config.queue.plotCols;
    if (!Number.isInteger(hexId) || hexId < 0 || hexId >= plotSize) {
        return { ok: false, reject: { code: BigMapRejectCode.PlotOutOfRange } };
    }
    const size = Math.max(1, config.buildings.get(building.buildingId)?.occupyHex ?? 1);
    const cells = occupyCells(config, building.buildingId, hexId);
    if (cells.length < size) return { ok: false, reject: { code: BigMapRejectCode.PlotSpaceShort } };
    if (cells.some((cell) => cell < 0 || cell >= plotSize)) {
        return { ok: false, reject: { code: BigMapRejectCode.PlotOutOfRange } };
    }
    const unlockedCells = index ? index.unlocked : new Set(bigMapUnlockedPlotHexIds(config, state));
    if (cells.some((cell) => !unlockedCells.has(cell))) {
        return { ok: false, reject: { code: BigMapRejectCode.PlotLocked } };
    }
    const taken = index ? occupiedWithoutInstance(index, instanceId) : occupiedPlotCells(config, state, instanceId);
    if (cells.some((cell) => taken.has(cell))) return { ok: false, reject: { code: BigMapRejectCode.PlotOccupied } };
    return { ok: true, reject: null };
}

export function bigMapMove(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    instanceId: number,
    hexId: number,
): IBigMapActionResult {
    const check = bigMapCanMove(config, state, instanceId, hexId);
    if (!check.ok) return { ...check, state };
    return {
        ok: true,
        reject: null,
        state: {
            ...state,
            buildings: state.buildings.map((item) => (item.instanceId === instanceId ? { ...item, hexId } : item)),
        },
    };
}

export function bigMapMissingResList(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    cost: { readonly costGrain: number; readonly costWood: number; readonly costIron: number },
): readonly IBigMapMissingRes[] {
    const need: [BigMapResType, number][] = [
        [BigMapResType.Grain, cost.costGrain], [BigMapResType.Wood, cost.costWood], [BigMapResType.Iron, cost.costIron],
    ];
    const lack: IBigMapMissingRes[] = [];
    for (const [res, amount] of need) {
        const short = amount - state.res[res];
        if (short <= 0) continue;
        lack.push({ res, label: config.resources.get(res)?.name ?? res, amount: Math.ceil(short) });
    }
    return lack;
}

function payRes(
    res: Readonly<Record<BigMapResType, number>>,
    cost: { readonly costGrain: number; readonly costWood: number; readonly costIron: number },
): Record<BigMapResType, number> {
    return {
        ...res,
        grain: res.grain - cost.costGrain,
        wood: res.wood - cost.costWood,
        iron: res.iron - cost.costIron,
    };
}

export function bigMapCanUpgrade(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    unlock: IBigMapUnlockContext,
    instanceId: number,
    checkResources = true,
): IBigMapActionResult {
    const feature = bigMapUpgradeUnlock(config, unlock);
    if (!feature.unlocked) return { ok: false, reject: { code: BigMapRejectCode.Locked, reason: feature.reason } };
    const instance = state.buildings.find((item) => item.instanceId === instanceId);
    if (!instance) return { ok: false, reject: { code: BigMapRejectCode.BuildingMissing } };
    const levels = config.levels.get(instance.buildingId);
    const next = levels?.get(instance.level + 1);
    if (!next) return { ok: false, reject: { code: BigMapRejectCode.MaxLevel } };
    if (state.queues.some((queue) => queue.state === BigMapQueueState.Building
        && queue.instanceId === instanceId)) {
        return { ok: false, reject: { code: BigMapRejectCode.Upgrading } };
    }

    if (instance.buildingId !== config.mainBuildingId) {
        const mainLevel = bigMapMainLevel(config, state);
        if (instance.level + 1 > mainLevel) {

            return {
                ok: false,
                reject: {
                    code: BigMapRejectCode.MainLevelGate,
                    mainLevel,
                    targetLevel: instance.level + 1,
                },
            };
        }
    }

    for (const pre of next.preBuild) {
        const built = state.buildings.find((item) => item.buildingId === pre.id);
        if (!built || built.level < pre.level) {
            return {
                ok: false,
                reject: {
                    code: BigMapRejectCode.PreBuildGate,
                    name: config.buildings.get(pre.id)?.name ?? '',
                    level: pre.level,
                },
            };
        }
    }
    if (!bigMapFreeQueueSlot(state)) return { ok: false, reject: { code: BigMapRejectCode.QueueFull } };
    if (checkResources) {
        const missing = bigMapMissingResList(config, state, next);
        if (missing.length > 0) return { ok: false, reject: { code: BigMapRejectCode.ResourceShort, missing } };
    }
    return { ok: true, reject: null };
}

function fillQueue(
    state: IBigMapBaseState,
    slotIndex: number,
    patch: Partial<IBigMapQueueSlot>,
): IBigMapQueueSlot[] {
    return state.queues.map((slot) => (slot.slotIndex === slotIndex ? { ...slot, ...patch } : slot));
}

export function bigMapStartBuild(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    unlock: IBigMapUnlockContext,
    buildingId: number,
    hexId: number,
    now: number,
): IBigMapActionResult {
    const check = bigMapCanPlace(config, state, unlock, buildingId, hexId);
    if (!check.ok) return check;
    const slot = bigMapFreeQueueSlot(state);
    if (!slot) return { ok: false, reject: { code: BigMapRejectCode.QueueFull } };
    const levels = config.levels.get(buildingId);
    const cost = levels ? levels.get(1) : undefined;
    if (!cost) return { ok: false, reject: { code: BigMapRejectCode.BuildingMissing } };
    return {
        ok: true,
        reject: null,
        state: {
            ...state,
            res: payRes(state.res, cost),
            queues: fillQueue(state, slot.slotIndex, {
                state: BigMapQueueState.Building,
                buildingId,
                instanceId: 0,
                targetLevel: 1,
                anchorHexId: hexId,
                startAt: now,
                finishAt: now + cost.buildTime,
            }),
        },
    };
}

export function bigMapStartUpgrade(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    unlock: IBigMapUnlockContext,
    instanceId: number,
    now: number,
): IBigMapActionResult {
    const check = bigMapCanUpgrade(config, state, unlock, instanceId);
    if (!check.ok) return check;
    const instance = state.buildings.find((item) => item.instanceId === instanceId);
    if (!instance) return { ok: false, reject: { code: BigMapRejectCode.BuildingMissing } };
    const slot = bigMapFreeQueueSlot(state);
    if (!slot) return { ok: false, reject: { code: BigMapRejectCode.QueueFull } };
    const levels = config.levels.get(instance.buildingId);
    const next = levels ? levels.get(instance.level + 1) : undefined;
    if (!next) return { ok: false, reject: { code: BigMapRejectCode.MaxLevel } };
    return {
        ok: true,
        reject: null,
        state: {
            ...state,
            res: payRes(state.res, next),
            queues: fillQueue(state, slot.slotIndex, {
                state: BigMapQueueState.Building,
                buildingId: instance.buildingId,
                instanceId,
                targetLevel: instance.level + 1,
                anchorHexId: instance.hexId,
                startAt: now,
                finishAt: now + next.buildTime,
            }),
        },
    };
}

export function bigMapCancelQueue(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    slotIndex: number,
): IBigMapActionResult {
    const slot = state.queues.find((item) => item.slotIndex === slotIndex);
    if (!slot || slot.state !== BigMapQueueState.Building) {
        return { ok: false, reject: { code: BigMapRejectCode.QueueIdle } };
    }
    const cost = config.levels.get(slot.buildingId)?.get(slot.targetLevel);
    const rate = config.queue.cancelReturnRate;
    const res = { ...state.res };
    if (cost) {
        res.grain += Math.floor(cost.costGrain * rate);
        res.wood += Math.floor(cost.costWood * rate);
        res.iron += Math.floor(cost.costIron * rate);
    }
    return {
        ok: true,
        reject: null,
        state: {
            ...state,
            res,
            queues: fillQueue(state, slotIndex, {
                state: BigMapQueueState.Idle,
                buildingId: 0,
                instanceId: 0,
                targetLevel: 0,
                anchorHexId: undefined,
                startAt: 0,
                finishAt: 0,
            }),
        },
    };
}

export function bigMapTick(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    now: number,
): { state: IBigMapBaseState; completed: readonly IBigMapBuildingInstance[] } {
    const elapsed = Math.max(0, now - state.staminaAt);
    let next: IBigMapBaseState = state;

    const completed: IBigMapBuildingInstance[] = [];
    let buildings = next.buildings;
    let instanceSeq = next.instanceSeq;
    const queues = next.queues.map((slot) => {
        if (slot.state !== BigMapQueueState.Building || slot.finishAt > now) return slot;
        if (slot.instanceId === 0) {
            instanceSeq += 1;
            const created: IBigMapBuildingInstance = {
                instanceId: instanceSeq,
                buildingId: slot.buildingId,
                level: slot.targetLevel,
                hexId: slot.anchorHexId ?? bigMapPlotCenterHexId(config.queue.plotRows, config.queue.plotCols),
                stored: 0,
                lastTickAt: slot.finishAt,
            };
            buildings = [...buildings, created];
            completed.push(created);
        } else {
            buildings = buildings.map((item) => {
                if (item.instanceId !== slot.instanceId) return item;
                const upgraded: IBigMapBuildingInstance = { ...item, level: slot.targetLevel, lastTickAt: slot.finishAt };
                completed.push(upgraded);
                return upgraded;
            });
        }
        return {
            ...slot,
            state: BigMapQueueState.Idle,
            buildingId: 0,
            instanceId: 0,
            targetLevel: 0,
            anchorHexId: undefined,
            startAt: 0,
            finishAt: 0,
        };
    });

    const maxOffline = config.queue.offlineMaxHours * 3600;
    const fields = buildings.map((item) => {
        const produce = config.produce.get(item.buildingId)?.get(item.level);
        if (!produce) return item;
        const span = Math.min(maxOffline, Math.max(0, now - item.lastTickAt));
        if (span <= 0) return { ...item, lastTickAt: now };
        const gained = produce.producePerHour * span / 3600;
        return {
            ...item,
            stored: Math.min(produce.produceCap, item.stored + gained),
            lastTickAt: now,
        };
    });

    const regen = Math.floor(elapsed / config.stamina.recoverInterval);
    const stamina = Math.min(config.stamina.staminaMax, next.stamina + regen);
    const staminaAt = regen > 0
        ? next.staminaAt + regen * config.stamina.recoverInterval
        : next.staminaAt;

    next = {
        ...next,
        buildings: fields,
        queues,
        instanceSeq,
        stamina,
        staminaAt,
    };
    return { state: next, completed };
}

export function bigMapHarvest(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    instanceId: number,
): { state: IBigMapBaseState; resType: BigMapResType | null; amount: number; capped: boolean } {
    const instance = state.buildings.find((item) => item.instanceId === instanceId);
    const produce = instance ? config.produce.get(instance.buildingId)?.get(instance.level) : undefined;
    if (!instance || !produce || instance.stored <= 0) {
        return { state, resType: null, amount: 0, capped: false };
    }
    const cap = bigMapResCap(config, state, produce.resType);
    const room = Math.max(0, cap - state.res[produce.resType]);
    const amount = Math.floor(Math.min(room, instance.stored));
    const capped = amount < Math.floor(instance.stored);
    const res = { ...state.res, [produce.resType]: state.res[produce.resType] + amount };
    return {
        state: {
            ...state,
            res,
            buildings: state.buildings.map((item) => (
                item.instanceId === instanceId ? { ...item, stored: item.stored - amount } : item
            )),
        },
        resType: produce.resType,
        amount,
        capped,
    };
}

export function bigMapHarvestAll(
    config: IBigMapConfig,
    state: IBigMapBaseState,
): { state: IBigMapBaseState; gained: Readonly<Record<BigMapResType, number>> } {
    const gained = emptyRes();
    let next = state;
    for (const instance of [...state.buildings]) {
        const result = bigMapHarvest(config, next, instance.instanceId);
        if (result.resType && result.amount > 0) gained[result.resType] += result.amount;
        next = result.state;
    }
    return { state: next, gained };
}

export function bigMapProducePerHour(
    config: IBigMapConfig,
    state: IBigMapBaseState,
): Readonly<Record<BigMapResType, number>> {
    const total = emptyRes();
    for (const instance of state.buildings) {
        const produce = config.produce.get(instance.buildingId)?.get(instance.level);
        if (produce) total[produce.resType] += produce.producePerHour;
    }
    return total;
}

export function bigMapPendingHarvest(
    config: IBigMapConfig,
    state: IBigMapBaseState,
): Readonly<Record<BigMapResType, number>> {
    const pending = emptyRes();
    for (const instance of state.buildings) {
        const produce = config.produce.get(instance.buildingId)?.get(instance.level);
        if (produce) pending[produce.resType] += instance.stored;
    }
    return pending;
}

export function bigMapCanAfford(
    state: IBigMapBaseState,
    cost: { readonly costGrain: number; readonly costWood: number; readonly costIron: number },
): boolean {
    return BIGMAP_BUILD_RES.every((res) => {
        if (res === BigMapResType.Grain) return state.res.grain >= cost.costGrain;
        if (res === BigMapResType.Wood) return state.res.wood >= cost.costWood;
        return state.res.iron >= cost.costIron;
    });
}
