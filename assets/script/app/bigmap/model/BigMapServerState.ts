import { BigMapQueueState, type IBigMapBaseState, type IBigMapConfig } from './BigMapTypes';
import { bigMapFootprintHexIds } from './BigMapBase';

export enum BigMapSlgResultStatus {
    Ok = 'ok',
    Rejected = 'rejected',
    Offline = 'offline',
    Loading = 'loading',
    SyncFailed = 'syncFailed',
    Busy = 'busy',
    Disposed = 'disposed',
    Invalid = 'invalid',
    Failed = 'failed',
}

export enum BigMapSlgActionKind {
    Built = 'built',
    Upgraded = 'upgraded',
    Cancelled = 'cancelled',
    Moved = 'moved',
    Collected = 'collected',
    Unlocked = 'unlocked',
}

export enum BigMapSlgRequestName {
    CmdSlgActionUpdateReqMsg = 'CmdSlgActionUpdateReqMsg',
    CmdSlgGameInfoReqMsg = 'CmdSlgGameInfoReqMsg',
    CmdSlgBuildInfoReqMsg = 'CmdSlgBuildInfoReqMsg',
    CmdSlgBuildReqMsg = 'CmdSlgBuildReqMsg',
    CmdSlgBuildUpgradeReqMsg = 'CmdSlgBuildUpgradeReqMsg',
    CmdSlgBuildCancelReqMsg = 'CmdSlgBuildCancelReqMsg',
    CmdSlgBuildMoveReqMsg = 'CmdSlgBuildMoveReqMsg',
    CmdSlgBuildCollectReqMsg = 'CmdSlgBuildCollectReqMsg',
    CmdSlgBuildUnlockQueueReqMsg = 'CmdSlgBuildUnlockQueueReqMsg',
}

export const BIGMAP_SLG_TEXT: Readonly<Record<
    Exclude<BigMapSlgResultStatus, BigMapSlgResultStatus.Ok> | BigMapSlgActionKind,
    string
>> = Object.freeze({
    [BigMapSlgResultStatus.Failed]: '服务器未确认操作，请刷新后重试',
    [BigMapSlgResultStatus.Offline]: '网络未连接，请稍后重试',
    [BigMapSlgResultStatus.Rejected]: '',
    [BigMapSlgResultStatus.Loading]: '正在同步基地信息',
    [BigMapSlgResultStatus.Busy]: '操作处理中，请稍候',

    [BigMapSlgResultStatus.SyncFailed]: '基地信息同步失败，请检查网络后重试',
    [BigMapSlgResultStatus.Disposed]: '页面已关闭',
    [BigMapSlgResultStatus.Invalid]: '操作参数无效',
    [BigMapSlgActionKind.Built]: '已提交建造',
    [BigMapSlgActionKind.Upgraded]: '已提交升级',
    [BigMapSlgActionKind.Cancelled]: '已取消建造或升级',
    [BigMapSlgActionKind.Moved]: '建筑已移动',
    [BigMapSlgActionKind.Collected]: '已领取产出',
    [BigMapSlgActionKind.Unlocked]: '建造队列已解锁',
});

export function formatBigMapSlgMessage(result: {
    readonly ok: boolean;
    readonly status?: BigMapSlgResultStatus;
    readonly action?: BigMapSlgActionKind;
}): string {
    if (result.ok) {
        return result.action ? BIGMAP_SLG_TEXT[result.action] : '';
    }
    const key = result.status && result.status !== BigMapSlgResultStatus.Ok ? result.status : BigMapSlgResultStatus.Failed;
    return BIGMAP_SLG_TEXT[key];
}

export interface IBigMapServerBuild {
    readonly instanceId: number;
    readonly buildingId: number;
    readonly position: number;
    readonly level: number;
    readonly state: number;
    readonly finishAt: number;
}

export interface IBigMapServerQueue {
    readonly queueId: number;
    readonly type: number;
    readonly instanceId: number;
}

export interface IBigMapServerBuildInfo {
    readonly builds: readonly IBigMapServerBuild[];
    readonly queues: readonly IBigMapServerQueue[];
    readonly unlockQueue: number;
}

export interface IBigMapServerGameInfo {
    readonly maxMonsterLevel: number;
    readonly campId: number;
}

export function normalizeBigMapGameInfo(value: unknown): IBigMapServerGameInfo | null {
    const row = bigMapServerRecord(value);
    if (!row) return null;
    const maxMonsterLevel = bigMapServerUint(row.maxMonsterLevel);
    const campId = bigMapServerUint(row.toCampId);
    if (maxMonsterLevel === null || campId === null) return null;
    return { maxMonsterLevel, campId };
}

export function bigMapServerRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}

export function bigMapServerUint(value: unknown): number | null {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff ? value : null;
}

export function bigMapServerInstanceId(value: unknown): number | null {
    const id = bigMapServerUint(value);
    return id !== null && id > 0 ? id : null;
}

export function normalizeBigMapBuild(value: unknown): IBigMapServerBuild | null {
    const row = bigMapServerRecord(value);
    if (!row) return null;
    const instanceId = bigMapServerInstanceId(row.buildInstId);
    const buildingId = bigMapServerUint(row.buildingId);
    const position = bigMapServerUint(row.position);
    const level = bigMapServerUint(row.level);
    const state = bigMapServerUint(row.state);
    const finishAt = bigMapServerUint(row.finishTime ?? 0);
    if (!instanceId || !buildingId || position === null || level === null || state === null || state > 2
        || finishAt === null || (state === 0 && level === 0) || (state !== 0 && finishAt === 0)) return null;
    return { instanceId, buildingId, position, level, state, finishAt };
}

export function normalizeBigMapBuildQueue(value: unknown): IBigMapServerQueue | null {
    const row = bigMapServerRecord(value);
    if (!row) return null;
    const queueId = bigMapServerUint(row.queueId);
    const type = bigMapServerUint(row.type);
    const instanceId = bigMapServerInstanceId(row.buildInstId);
    if (!queueId || (type !== 1 && type !== 2) || !instanceId) return null;
    return { queueId, type, instanceId };
}

export function normalizeBigMapBuildInfo(value: unknown): IBigMapServerBuildInfo | null {
    const row = bigMapServerRecord(value);
    if (!row) return null;
    const unlockQueue = bigMapServerUint(row.unlockQueue);

    if (unlockQueue === null || !Array.isArray(row.builds) || !Array.isArray(row.queues)) return null;
    const builds: IBigMapServerBuild[] = [];
    const queues: IBigMapServerQueue[] = [];
    const ids = new Set<number>();
    const positions = new Set<number>();
    for (const item of row.builds) {
        const build = normalizeBigMapBuild(item);
        if (!build || ids.has(build.instanceId) || positions.has(build.position)) return null;
        ids.add(build.instanceId);
        positions.add(build.position);
        builds.push(build);
    }
    const queueIds = new Set<number>();
    const queuedBuilds = new Set<number>();
    for (const item of row.queues) {
        const queue = normalizeBigMapBuildQueue(item);
        const build = queue ? builds.find((entry) => entry.instanceId === queue.instanceId) : null;
        if (!queue || !build || queue.queueId > unlockQueue || queueIds.has(queue.queueId)
            || queuedBuilds.has(queue.instanceId) || build.state !== queue.type) return null;
        queueIds.add(queue.queueId);
        queuedBuilds.add(queue.instanceId);
        queues.push(queue);
    }
    if (builds.some((build) => build.state !== 0 && !queuedBuilds.has(build.instanceId))) return null;
    return { builds, queues, unlockQueue };
}

const BIGMAP_SERVER_POSITION_BASE = 1001;

export function bigMapServerCellIndex(position: number, cellCount: number): number {
    if (!Number.isInteger(position) || position < 0 || !Number.isInteger(cellCount) || cellCount <= 0) return -1;
    if (position < cellCount) return position;
    const shifted = position - BIGMAP_SERVER_POSITION_BASE;
    return shifted >= 0 && shifted < cellCount ? shifted : -1;
}

export function projectBigMapServerBase(
    info: IBigMapServerBuildInfo, config: IBigMapConfig, now: number,
): IBigMapBaseState | null {
    const cellCount = config.queue.plotRows * config.queue.plotCols;
    if (info.unlockQueue > config.queue.maxBuildQueue) return null;
    const occupiedCells = new Set<number>();
    for (const build of info.builds) {
        const building = config.buildings.get(build.buildingId);
        const anchorHexId = bigMapServerCellIndex(build.position, cellCount);
        if (!building || anchorHexId < 0
            || !config.levels.get(build.buildingId)?.has(Math.max(1, build.level))) return null;
        const footprint = bigMapFootprintHexIds(
            config.queue.plotRows, config.queue.plotCols, building.occupyHex, anchorHexId,
        );
        if (footprint.some((hexId) => occupiedCells.has(hexId))) return null;
        for (const hexId of footprint) occupiedCells.add(hexId);
    }
    const buildings = info.builds.filter((build) => build.state !== 1).map((build) => ({
        instanceId: build.instanceId, buildingId: build.buildingId, level: build.level,
        hexId: bigMapServerCellIndex(build.position, cellCount), stored: 0, lastTickAt: now,
    }));
    const queues = Array.from({ length: config.queue.maxBuildQueue }, (_, slotIndex) => {

        const queue = info.queues.find((entry) => entry.queueId === slotIndex + 1);
        const build = queue ? info.builds.find((entry) => entry.instanceId === queue.instanceId) : null;
        const targetLevel = build ? (build.state === 1 ? Math.max(1, build.level) : build.level + 1) : 0;
        const duration = build ? config.levels.get(build.buildingId)?.get(targetLevel)?.buildTime ?? 0 : 0;
        return {
            slotIndex, state: build ? BigMapQueueState.Building : BigMapQueueState.Idle,
            buildingId: build?.buildingId ?? 0, instanceId: build && build.state !== 1 ? build.instanceId : 0,
            targetLevel, anchorHexId: build ? bigMapServerCellIndex(build.position, cellCount) : undefined,
            startAt: build ? build.finishAt - duration : 0, finishAt: build?.finishAt ?? 0,
        };
    });
    return { instanceSeq: info.builds.reduce((max, build) => Math.max(max, build.instanceId), 0), buildings, queues, queueUnlocked: info.unlockQueue,
        res: { grain: 0, wood: 0, iron: 0, coin: 0, stamina: 0 }, stamina: 0, staminaAt: now };
}
