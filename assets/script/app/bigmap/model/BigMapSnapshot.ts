import type { IBigMapBattleProgress } from './BigMapBattle';
import { bigMapCityTimeline, type IBigMapCitySchedule, BigMapCityPhase } from './BigMapCitySchedule';
import { SECONDS_PER_DAY } from '../../../core/time/TimeMs';

export interface IBigMapCityDayScore {

    readonly rank: number;
    readonly warScore: number;
}

export interface IBigMapDaySnapshot {

    readonly day: number;

    readonly at: number;

    readonly totalWarScore: number;

    readonly cities: Readonly<Record<string, IBigMapCityDayScore>>;
}

export function bigMapLocalDay(schedule: IBigMapCitySchedule, nowSeconds: number): number {
    if (!Number.isFinite(nowSeconds)) {
        throw new Error(`[BigMap] 快照收到非法时刻：${nowSeconds}`);
    }
    return Math.floor((nowSeconds + schedule.utcOffsetSeconds) / SECONDS_PER_DAY);
}

export function bigMapSnapshotDay(schedule: IBigMapCitySchedule, nowSeconds: number): number {
    const timeline = bigMapCityTimeline(schedule, nowSeconds);
    const day = bigMapLocalDay(schedule, nowSeconds);
    const beforeOpen = timeline.phase === BigMapCityPhase.Closed && timeline.secondsOfDay < schedule.openAt;
    return beforeOpen ? day - 1 : day;
}

export function bigMapSnapshotDue(
    schedule: IBigMapCitySchedule,
    nowSeconds: number,
    last: IBigMapDaySnapshot | null,
): boolean {
    const timeline = bigMapCityTimeline(schedule, nowSeconds);
    if (timeline.phase !== BigMapCityPhase.Closed) return false;
    const passedSnapshot = timeline.secondsOfDay >= schedule.snapshotAt;
    const beforeOpen = timeline.secondsOfDay < schedule.openAt;
    if (!passedSnapshot && !beforeOpen) return false;
    return !last || last.day !== bigMapSnapshotDay(schedule, nowSeconds);
}

export function buildBigMapDaySnapshot(
    schedule: IBigMapCitySchedule,
    nowSeconds: number,
    progress: IBigMapBattleProgress,
    rankOf: (cityId: number, warScore: number) => number,
): IBigMapDaySnapshot {
    const cities: Record<string, IBigMapCityDayScore> = {};
    for (const [key, rawScore] of Object.entries(progress.cityWarScore)) {
        const cityId = Number(key);
        const warScore = Math.round(Number(rawScore) || 0);

        if (!Number.isFinite(cityId) || warScore <= 0) continue;
        cities[key] = { rank: Math.max(1, Math.round(rankOf(cityId, warScore))), warScore };
    }
    return {
        day: bigMapSnapshotDay(schedule, nowSeconds),
        at: nowSeconds,
        totalWarScore: Math.round(progress.totalWarScore),
        cities,
    };
}

export function sortSnapshotScores(
    snapshot: IBigMapDaySnapshot,
): readonly (readonly [number, IBigMapCityDayScore])[] {
    return Object.entries(snapshot.cities)
        .map(([key, score]) => [Number(key), score] as const)
        .sort((a, b) => b[1].warScore - a[1].warScore);
}
