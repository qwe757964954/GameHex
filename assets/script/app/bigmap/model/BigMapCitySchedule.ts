import { SECONDS_PER_DAY } from '../../../core/time/TimeMs';
import { BigMapCityState } from './BigMapTypes';

export enum BigMapCityPhase {
    Closed = 'closed',
    Prepare = 'prepare',
    Locked = 'locked',
    Settling = 'settling',
}

export interface IBigMapCitySchedule {

    readonly utcOffsetSeconds: number;

    readonly openAt: number;

    readonly lockAt: number;

    readonly settleAt: number;

    readonly snapshotAt: number;

    readonly crossDayStopMinutes: number;
}

export const DEFAULT_BIGMAP_CITY_SCHEDULE: IBigMapCitySchedule = Object.freeze({
    utcOffsetSeconds: 8 * 3600,
    openAt: 9 * 3600,
    lockAt: 21 * 3600,
    settleAt: 21 * 3600 + 10 * 60,
    snapshotAt: 21 * 3600 + 30 * 60,
    crossDayStopMinutes: 60,
});

const BIGMAP_CITY_PHASE_LABEL: Readonly<Record<BigMapCityPhase, string>> = Object.freeze({
    [BigMapCityPhase.Closed]: '休战',
    [BigMapCityPhase.Prepare]: '可攻打',
    [BigMapCityPhase.Locked]: '已锁榜',
    [BigMapCityPhase.Settling]: '结算中',
});

const BIGMAP_CITY_ATTACK_BLOCK_TEXT: Readonly<Record<BigMapCityState, string>> = Object.freeze({
    [BigMapCityState.Unavailable]: '联盟 / 战盟玩法本期未开放',
    [BigMapCityState.Locked]: '尚未解锁',
    [BigMapCityState.Open]: '',
    [BigMapCityState.Occupied]: '已占领',
    [BigMapCityState.Breached]: '已攻破，等待结算',
});

const BIGMAP_CITY_CROSS_DAY_TEXT = '跨天排行结算中，暂不可攻城';

export interface IBigMapCityTimeline {
    readonly phase: BigMapCityPhase;

    readonly secondsOfDay: number;

    readonly remainSeconds: number;

    readonly canAttack: boolean;

    readonly canScore: boolean;

    readonly crossDayLock: boolean;
}

export function validateBigMapCitySchedule(schedule: IBigMapCitySchedule): void {
    if (!Number.isFinite(schedule.utcOffsetSeconds)) {
        throw new Error(`[BigMap] 攻城日程时区偏移非法：${schedule.utcOffsetSeconds}`);
    }

    if (!Number.isFinite(schedule.crossDayStopMinutes)
        || schedule.crossDayStopMinutes < 0 || schedule.crossDayStopMinutes >= 720) {
        throw new Error(`[BigMap] 跨天禁攻分钟非法（0~719）：${schedule.crossDayStopMinutes}`);
    }
    const marks: readonly (readonly [string, number])[] = [
        ['openAt', schedule.openAt],
        ['lockAt', schedule.lockAt],
        ['settleAt', schedule.settleAt],
        ['snapshotAt', schedule.snapshotAt],
    ];
    let previous = 0;
    let previousName = '';
    for (const [name, value] of marks) {
        if (!Number.isFinite(value) || value < 0 || value >= SECONDS_PER_DAY) {
            throw new Error(`[BigMap] 攻城日程 ${name} 必须落在 [0, 86400) 内：${value}`);
        }
        if (previousName !== '' && value < previous) {
            throw new Error(`[BigMap] 攻城日程倒挂：${name}(${value}) 早于 ${previousName}(${previous})`);
        }
        previous = value;
        previousName = name;
    }
}

export function parseBigMapClockTime(text: string, field = 'time'): number {
    const matched = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
    if (!matched) throw new Error(`[BigMap] 攻城日程 ${field} 不是 HH:MM 格式：${JSON.stringify(text)}`);
    const hour = Number(matched[1]);
    const minute = Number(matched[2]);
    if (hour > 23 || minute > 59) {
        throw new Error(`[BigMap] 攻城日程 ${field} 超出 00:00~23:59：${text}`);
    }
    return hour * 3600 + minute * 60;
}

function wrapDay(seconds: number): number {
    const rest = seconds % SECONDS_PER_DAY;
    return rest < 0 ? rest + SECONDS_PER_DAY : rest;
}

export function bigMapCityTimeline(
    schedule: IBigMapCitySchedule,
    nowSeconds: number,
): IBigMapCityTimeline {
    if (!Number.isFinite(nowSeconds)) {
        throw new Error(`[BigMap] 攻城时间轴收到非法时刻：${nowSeconds}`);
    }
    validateBigMapCitySchedule(schedule);
    const secondsOfDay = wrapDay(nowSeconds + schedule.utcOffsetSeconds);

    let phase: BigMapCityPhase;
    let nextAt: number;
    if (secondsOfDay < schedule.openAt) {
        phase = BigMapCityPhase.Closed;
        nextAt = schedule.openAt;
    } else if (secondsOfDay < schedule.lockAt) {
        phase = BigMapCityPhase.Prepare;
        nextAt = schedule.lockAt;
    } else if (secondsOfDay < schedule.settleAt) {
        phase = BigMapCityPhase.Locked;
        nextAt = schedule.settleAt;
    } else if (secondsOfDay < schedule.snapshotAt) {
        phase = BigMapCityPhase.Settling;
        nextAt = schedule.snapshotAt;
    } else {
        phase = BigMapCityPhase.Closed;
        nextAt = schedule.openAt + SECONDS_PER_DAY;
    }

    const stopHalf = Math.max(0, schedule.crossDayStopMinutes) * 60;
    const crossDayLock = stopHalf > 0
        && (secondsOfDay < stopHalf || secondsOfDay >= SECONDS_PER_DAY - stopHalf);

    return {
        phase,
        secondsOfDay,
        remainSeconds: nextAt - secondsOfDay,
        canAttack: (phase === BigMapCityPhase.Prepare || phase === BigMapCityPhase.Locked) && !crossDayLock,
        canScore: phase === BigMapCityPhase.Prepare,
        crossDayLock,
    };
}

export interface IBigMapCityAttackGate {
    readonly canAttack: boolean;
    readonly reason: string;
}

export function bigMapCityAttackGate(
    state: BigMapCityState,
    timeline: IBigMapCityTimeline,
): IBigMapCityAttackGate {
    const blocked = BIGMAP_CITY_ATTACK_BLOCK_TEXT[state];
    if (blocked !== '') return { canAttack: false, reason: blocked };

    if (timeline.crossDayLock) return { canAttack: false, reason: BIGMAP_CITY_CROSS_DAY_TEXT };
    if (!timeline.canAttack) {
        return { canAttack: false, reason: `${BIGMAP_CITY_PHASE_LABEL[timeline.phase]}，无法攻城` };
    }
    return { canAttack: true, reason: '' };
}

export function parseBigMapClockPair(value: unknown): number | null {
    if (Array.isArray(value) && value.length >= 2) {
        const hour = Number(value[0]);
        const minute = Number(value[1]);
        if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
        return hour * 3600 + minute * 60;
    }
    if (typeof value === 'string') {
        try {
            return parseBigMapClockTime(value, 'gameConfig');
        } catch {
            return null;
        }
    }
    return null;
}

export function parseBigMapStopMinutes(value: unknown): number | null {
    const minutes = typeof value === 'string' ? Number(value.trim()) : value;
    if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return null;
    if (minutes < 0 || minutes >= 720) return null;
    return Math.floor(minutes);
}

export function applyBigMapScheduleOverrides(
    schedule: IBigMapCitySchedule,
    gameConfigRows: readonly unknown[] | null | undefined,
): IBigMapCitySchedule {
    if (!gameConfigRows || gameConfigRows.length === 0) return schedule;
    const byKey = new Map<string, unknown>();
    for (const row of gameConfigRows) {
        if (!row || typeof row !== 'object') continue;
        const { key, value } = row as { key?: unknown; value?: unknown };
        if (typeof key === 'string' && key !== '') byKey.set(key, value);
    }
    const settleAt = parseBigMapClockPair(byKey.get('bigMapStartCountRankTime'));
    const snapshotAt = parseBigMapClockPair(byKey.get('bigMapRankRewardTime'));
    const stopMinutes = parseBigMapStopMinutes(byKey.get('bigMapReFreshRankStopTime'));
    if (settleAt === null && snapshotAt === null && stopMinutes === null) return schedule;
    const next: IBigMapCitySchedule = {
        ...schedule,
        settleAt: settleAt ?? schedule.settleAt,
        snapshotAt: snapshotAt ?? schedule.snapshotAt,
        crossDayStopMinutes: stopMinutes ?? schedule.crossDayStopMinutes,
    };
    try {
        validateBigMapCitySchedule(next);
        return next;
    } catch (error) {
        console.warn('[BigMap] gameConfig 攻城时间覆盖非法，已退回 bigmapSchedule 表值', error);
        return schedule;
    }
}
