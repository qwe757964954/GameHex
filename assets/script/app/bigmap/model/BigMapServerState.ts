import { BigMapQueueState, type IBigMapBaseState, type IBigMapConfig } from './BigMapTypes';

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

/** SLG 基地操作结果文案（`rejected` 由服务端 `CmdTips` 提示，客户端留空以避免二次弹 Toast）。 */
export const BIGMAP_SLG_TEXT: Readonly<Record<
    Exclude<BigMapSlgResultStatus, BigMapSlgResultStatus.Ok> | BigMapSlgActionKind,
    string
>> = Object.freeze({
    [BigMapSlgResultStatus.Failed]: '服务器未确认操作，请刷新后重试',
    [BigMapSlgResultStatus.Offline]: '网络未连接，请稍后重试',
    [BigMapSlgResultStatus.Rejected]: '',
    [BigMapSlgResultStatus.Loading]: '正在同步基地信息',
    [BigMapSlgResultStatus.Busy]: '操作处理中，请稍候',
    /**
     *首帧同步确实失败过（不是还在路上）时的文案。
     *
     *只用 `loading` 的话，玩家看到的是「正在同步基地信息」，等十秒也没变化，
     *既不知道是不是卡死、也不知道该不该重试 —— 2026-11-11 用户反馈的正是这个。
     */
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

/**
 *游戏信息（`CmdSlgGameInfoRspMsg.info` / `SlgGameInfo`）—— 服务器权威的玩家宏观状态。
 *
 *2026-10-23 后端补的字段，客户端不再自己算：
 *- `campId`（协议 `toCampId`）：我所处的城池 id。0 = 尚未归属任何城池。
 *  「基地在不在城池势力范围内」以后只认它，不再用 `radiateCapacity` 距离猜。
 *- `monsterLevel`（协议 `maxMonsterLevel`）：已击杀的最高野怪等级，喂野怪逐级解锁。
 */
export interface IBigMapServerGameInfo {
    readonly maxMonsterLevel: number;
    readonly campId: number;
}

/** 边界归一化：两个字段都是 `required uint32`，缺一个就整包作废（不回退成 0 冒充成功）。 */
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

/** 协议实例ID是正数uint32；边界拒绝旧Long/字符串和越界值，避免编码时静默截断。 */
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
    // `0` 是合法值（还没解锁任何建造队列），不能拿 `!unlockQueue` 当"字段缺失"。
    //之前写成 `!unlockQueue` 时，服务端首次下发 `unlockQueue = 0` 会让整包被拒 ⇒
    //`info` 永远 null ⇒ `ready` 永远 false ⇒ 建造请求一帧都不发，界面只剩
    //「正在同步基地信息」（2026-11-11 用户反馈）。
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

/** 策划表 `baseBuilding.basebuildPositon` 的起始值（1001 起，共 23 个「初始位置 id」）。 */
const BIGMAP_SERVER_POSITION_BASE = 1001;

/**
 *服务端 `position` → 客户端格索引。
 *
 *两套坐标系：
 *- 客户端布局是 `0 .. plotRows*plotCols-1`（`buildBigMapBaseLayout` 按行列算出，5×5=25 格）；
 *- 策划表 `baseBuilding.basebuildPositon` 是 `1001 ~ 1023` 的「初始位置 id」。
 *
 *2026-11-11 实测服务端下发的是后者：`buildingId=71001 position=1001` ⇒
 *`position >= 25` ⇒ `projectBigMapServerBase` 整份快照被拒 ⇒ `ready` 永远 false ⇒
 *建造请求一帧都不发（界面只显示「正在同步基地信息」）。
 *
 *这里在协议边界做一次归一：`< cellCount` 原样用，`>= 1001` 的减 1001。
 * 正解是服务端改成下发格索引 —— `CmdSlgBuildReqMsg.position` 本来就是 0..24，
 *两端必须同一套；服务端改完后 `position < cellCount` 直接命中，这段自然不再生效。
 *返回 `-1` 表示越界（既不是格索引也不是合法位置 id），调用方按坏数据处理。
 */
export function bigMapServerCellIndex(position: number, cellCount: number): number {
    if (!Number.isInteger(position) || position < 0 || !Number.isInteger(cellCount) || cellCount <= 0) return -1;
    if (position < cellCount) return position;
    const shifted = position - BIGMAP_SERVER_POSITION_BASE;
    return shifted >= 0 && shifted < cellCount ? shifted : -1;
}

/** uint32实例ID直接用于展示；联机基地不写入离线存档。 */
export function projectBigMapServerBase(
    info: IBigMapServerBuildInfo, config: IBigMapConfig, now: number,
): IBigMapBaseState | null {
    const cellCount = config.queue.plotRows * config.queue.plotCols;
    if (info.unlockQueue > config.queue.maxBuildQueue || info.builds.some((build) =>
        !config.buildings.has(build.buildingId) || bigMapServerCellIndex(build.position, cellCount) < 0
        || !config.levels.get(build.buildingId)?.has(Math.max(1, build.level)))) return null;
    const buildings = info.builds.filter((build) => build.state !== 1).map((build) => ({
        instanceId: build.instanceId, buildingId: build.buildingId, level: build.level,
        hexId: bigMapServerCellIndex(build.position, cellCount), stored: 0, lastTickAt: now,
    }));
    const queues = Array.from({ length: config.queue.maxBuildQueue }, (_, slotIndex) => {
        //协议队列编号 1 起，视图槽位下标 0 起；所有转换集中在这里。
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
