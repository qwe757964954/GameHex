/**
 *基地建造与资源产出 —— 纯规则，零 `cc` 依赖。
 *
 *覆盖文档「建造系统」一~七条 + 「玩家基地系统」的资源口径：
 *- 六边建造区按格摆放、不可重叠（`occupyHex` 支持多格建筑）；
 *- 建筑解锁只来自冒险章节（判定在 `BigMapUnlock`，这里只消费结果）；
 *- 建造队列（默认 1、最多 3），队列里同一时间只能有一个动作；
 *- 升级前置（`preBuildId` / `preBuildLevel`）与主城等级上限（`maxOtherLevel`）；
 *- 资源田主动收获、累积上限 `produceCap`、资源栏上限受主城 `resCap` 控制；
 *- 离线结算按 `offlineMaxHours` 截断，避免离线一个月回来爆仓。
 *
 *所有写操作都是 state in → new state out（不改入参），这样 Presenter 可以先算一遍
 *预览值再决定要不要提交，也方便单测。
 */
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

/** 建造区格 id：`row * plotCols + column`，与大地图格 id 分开编号。 */
export function bigMapPlotHexId(row: number, column: number, plotCols: number): number {
    return row * plotCols + column;
}

/** 建造区中心格（主城默认位置）。行列是奇数，中心格唯一。 */
export function bigMapPlotCenterHexId(plotRows: number, plotCols: number): number {
    return Math.floor(plotRows / 2) * plotCols + Math.floor(plotCols / 2);
}

/** 建造区内的邻居（复用对局的六边拓扑，保证与大地图观感一致）。 */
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

/** 新号初始状态：资源取 `startAmount`，主城自动落在中心格（避免开局空场地寸步难行）。 */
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

//------------------------------------------------------------------ 查询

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

/**
 *含排队中的数量上限口径。
 *
 *只数 `buildings` 会漏掉「3 个队列同时排 3 座同名建筑」的情况：
 *上限是 1 的建筑（主城）会被排成 3 座，等落地时才炸。
 */
export function bigMapBuildingCountWithQueue(state: IBigMapBaseState, buildingId: number): number {
    const queued = state.queues.filter((slot) => (
        slot.state === BigMapQueueState.Building && slot.instanceId === 0 && slot.buildingId === buildingId
    )).length;
    return bigMapBuildingCount(state, buildingId) + queued;
}

/** 资源栏上限：主城 `resCap` 控制建造三种资源；货币与行动力各有自己的上限。 */
export function bigMapResCap(config: IBigMapConfig, state: IBigMapBaseState, res: BigMapResType): number {
    if (res === BigMapResType.Stamina) return config.stamina.staminaMax;
    if (res === BigMapResType.Coin) return Number.POSITIVE_INFINITY;
    const level = bigMapMainLevel(config, state);
    const levelConfig = config.levels.get(config.mainBuildingId)?.get(level);
    return levelConfig ? levelConfig.resCap : Number.POSITIVE_INFINITY;
}

function occupyCells(
    config: IBigMapConfig,
    buildingId: number,
    anchorHexId: number,
): readonly number[] {
    const configBuilding = config.buildings.get(buildingId);
    const size = Math.max(1, configBuilding?.occupyHex ?? 1);
    const rows = config.queue.plotRows;
    const cols = config.queue.plotCols;
    if (size === 1) return [anchorHexId];
    //多格建筑从锚点向外 BFS 扩张；越界格由调用方按建造区尺寸拦掉。
    const cells: number[] = [];
    const queue: number[] = [anchorHexId];
    const seen = new Set<number>();
    while (queue.length > 0 && cells.length < size) {
        const hexId = queue.shift();
        if (seen.has(hexId) || hexId < 0 || hexId >= rows * cols) continue;
        seen.add(hexId);
        cells.push(hexId);
        for (const neighbor of bigMapPlotNeighbors(hexId, rows, cols)) queue.push(neighbor);
    }
    return cells;
}

/**
 *队列容量：把存档里的 `queueUnlocked` 收口到 `[initBuildQueue, maxBuildQueue]`。
 *
 *老存档 / 脏数据可能写出越界值；容量的真源只有存档字段，由 `bigMapUnlockQueue` 推进。
 */
export function bigMapClampQueueUnlocked(config: IBigMapConfig, value: unknown): number {
    const parsed = Math.round(Number(value));
    if (!Number.isFinite(parsed)) return config.queue.initBuildQueue;
    return Math.min(config.queue.maxBuildQueue, Math.max(config.queue.initBuildQueue, parsed));
}

export interface IBigMapQueueUnlockCheck {
    readonly current: number;
    readonly max: number;
    /** 下一条的价格；已满或配表缺价时为 0。 */
    readonly cost: number;
    readonly reject: IBigMapReject | null;
}

export interface IBigMapQueueUnlockResult {
    readonly ok: boolean;
    readonly reject: IBigMapReject | null;
    readonly cost: number;
    readonly state: IBigMapBaseState | null;
}

/**
 *队列解锁预检：`BigMapModel.queueUnlockInfo`（只读展示）与 `bigMapUnlockQueue`（提交）
 *共用一份判定，价格缺失 / 已满 / 货币不足三处不再各写一遍。
 *
 *`checkCoin = false` 给联机基地用：扣费在服务端，本地余额不足不代表不能解锁。
 */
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

/**
 *花货币解锁下一条建造队列（1→2 收 `queueUnlockCost2`，2→3 收 `queueUnlockCost3`）。
 *
 * 文档口径（`docs/design/bigmap-系统落地方案.md` §2「建造 · 队列」）：3 队列、付费解锁。
 *所以队列数量不来自建筑 —— 历史上是「建成 71007 建造队列就 +1」，与文档冲突，已移除；
 *存档 `queueUnlocked` 是唯一真源，只由这里改。
 */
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

/** 建造区占位检查：返回被占用的格（含自己，升级时用 `ignoreInstanceId` 排除）。 */
function occupiedPlotCells(state: IBigMapBaseState, ignoreInstanceId = 0): Set<number> {
    const cells = new Set<number>();
    for (const item of state.buildings) {
        if (item.instanceId === ignoreInstanceId) continue;
        cells.add(item.hexId);
    }
    //建造中的队列也占位（防止排队时同一格被摆两次）。
    for (const queue of state.queues) {
        if (queue.state === BigMapQueueState.Building && queue.instanceId === 0) {
            cells.add(queue.anchorHexId ?? -1);
        }
    }
    cells.delete(-1);
    return cells;
}

export function bigMapFreeQueueSlot(state: IBigMapBaseState): IBigMapQueueSlot | null {
    for (let index = 0; index < state.queueUnlocked; index += 1) {
        const slot = state.queues[index];
        if (slot && slot.state === BigMapQueueState.Idle) return slot;
    }
    return null;
}

/** 摆放合法性：解锁 → 数量上限 → 建造区边界 → 占位 → 空闲队列 → 资源。 */
export function bigMapCanPlace(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    unlock: IBigMapUnlockContext,
    buildingId: number,
    hexId: number,
    checkResources = true,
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
    const taken = occupiedPlotCells(state);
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

/**
 *搬移合法性：建筑存在 → 目标格在建造区 → 目标格没被别的建筑 / 在建占位。
 *
 *与 `bigMapCanPlace` 的区别：不查解锁章节、数量上限、空闲队列和资源。
 *协议 `CmdSlgBuildMoveReqMsg` 只带 `buildInstId + position`，服务端即时搬、不收费、
 *不占建造队列，客户端别自己加一套规矩；本地兜底（未登录预览）按同一口径走。
 */
export function bigMapCanMove(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    instanceId: number,
    hexId: number,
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
    const taken = occupiedPlotCells(state, instanceId);
    if (cells.some((cell) => taken.has(cell))) return { ok: false, reject: { code: BigMapRejectCode.PlotOccupied } };
    return { ok: true, reject: null };
}

/**
 *搬移：只换 `hexId`，等级 / 存量 / 上次结算时刻原样带走 —— 搬一下不白送产出。
 *校验不过时把原状态原样返回（`ok=false`），调用方不必再判空。
 */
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

/**
 *建造 / 升级缺哪些资源、各差多少。
 *
 * 2026-11-11 之前这里直接拼 `` `${res} 差 ${n}` ``，
 *于是 `grain` / `wood` / `iron` 这些英文 key 会漏到玩家界面（`bigMapCanUpgrade`
 *的 `reason` 原样进详情正文）。现在统一走 `config.resources` 的中文名；
 *要一句话的场景由 `application/BigMapActionText.bigMapMissingText` 拼。
 */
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

/** 升级合法性：功能未解锁 → 满级 → 前置建筑等级 → 主城等级上限 → 资源 → 队列。 */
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
    //主城之外：不得超过主城当前等级，也不得低于前置建筑等级。
    if (instance.buildingId !== config.mainBuildingId) {
        const mainLevel = bigMapMainLevel(config, state);
        if (instance.level + 1 > mainLevel) {
            //说清「卡在哪一级」，别只丢一句「受主城等级限制」。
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
    //前置建筑是列表（策划表 `baseBuildingLevel.preBuild`）：主城升 2 级就要求
    //「木材田-1 + 铁矿田-1 都到 1 级」。以前只认单个 `preBuildId`，多前置会漏判。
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

//------------------------------------------------------------------ 提交动作

function fillQueue(
    state: IBigMapBaseState,
    slotIndex: number,
    patch: Partial<IBigMapQueueSlot>,
): IBigMapQueueSlot[] {
    return state.queues.map((slot) => (slot.slotIndex === slotIndex ? { ...slot, ...patch } : slot));
}

/** 排队建造。扣资源在下单瞬间完成（取消只退 `cancelReturnRate`）。 */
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
    const cost = config.levels.get(buildingId).get(1);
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

/** 排队升级。 */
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
    const slot = bigMapFreeQueueSlot(state);
    const next = config.levels.get(instance.buildingId).get(instance.level + 1);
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

/** 取消建造：按 `cancelReturnRate` 返还（配置 1.0 = 全退，本期就是全退）。 */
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

//------------------------------------------------------------------ 结算

/**
 *时间推进：结算资源田累积 + 完成到期的建造队列。
 *
 *`now` 是逻辑秒（`Date.now()/1000` 或测试假的时钟），离线返回时直接传真实时间即可，
 *中间的小时差由各资源田的 `produceCap` 与 `offlineMaxHours` 共同封顶。
 */
export function bigMapTick(
    config: IBigMapConfig,
    state: IBigMapBaseState,
    now: number,
): { state: IBigMapBaseState; completed: readonly IBigMapBuildingInstance[] } {
    const elapsed = Math.max(0, now - state.staminaAt);
    let next: IBigMapBaseState = state;

    //1) 队列：到期即落地（新建 → 生成实例；升级 → 提升等级）。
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

    //2) 资源田：按秒累积，封顶 `produceCap`（离线再久也不会超过单块上限）。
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

    //3) 行动力恢复：每 `recoverInterval` 秒 1 点，封顶 `staminaMax`。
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

/** 收获一块资源田（`stored → res`，并受资源栏上限截断）。 */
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

/** 一键收获全部资源田（顶栏「收取」按钮）。 */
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

/** 基地总产出（每小时），给界面显示「+x/时」。 */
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

/** 未收取的资源总量（顶栏红点用）。 */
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

/** 建造资源是否够付某个等级的钱（界面置灰用，不产生副作用）。 */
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
