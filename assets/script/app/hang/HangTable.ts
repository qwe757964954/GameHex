import { formatHmsMs } from '../../core/time/TimeMs';
import type { IRewardAmount } from '../../core/types/Reward';

export const HJ_MAX_IDLE_MS = 8 * 60 * 60 * 1000;

export const HJ_MIN_CLAIM_MS = 60 * 60 * 1000;

export const HJ_SWEEP_GEARS: readonly number[] = Object.freeze([1, 5, 10, 20, 50]);

export const HJ_DEFAULT_GEAR_INDEX = 0;

export const HJ_CFG_SWEEP_FREE_TIMES = 'sweepFreeTimes';

export const HJ_FALLBACK_SWEEP_FREE_TIMES = 3;

export const HJ_END_RES_ID = 9;

export const HJ_INTERACT_TYPE_AFK_BLDG = 3;

export const HJ_INTERACT_STATE_DONE = 1;

export const HJ_INSTANCE_TYPE_NORMAL = 0;

export const HJ_PERFECT_STAR = 3;

export const HJ_PASSED_STAR = 1;

export const HJ_STAR_BITS = 3;

export const HJ_MIN_CHALLENGE_LEVEL = 1;

export const HJ_FALLBACK_INCOME_LEVEL = 1;

export const HJ_SWEEP_TYPE_CHAPTER = 1;

export type IHjReward = IRewardAmount;

export function normalizeRewards(input: unknown): IHjReward[] {
    if (!Array.isArray(input)) return [];
    const out: IHjReward[] = [];
    for (const raw of input) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const r = raw as Record<string, unknown>;
        const resId = Number(r.resId);
        const number = Number(r.number);
        if (!Number.isSafeInteger(resId) || resId <= 0) continue;
        if (!Number.isFinite(number) || number <= 0) continue;
        out.push({ resId, number });
    }
    return out;
}

export function mergeRewards(base: readonly IHjReward[], extra: readonly IHjReward[]): IHjReward[] {
    const merged: { resId: number; number: number }[] = base.map((r) => ({ resId: r.resId, number: r.number }));
    for (const add of extra) {
        const hit = merged.find((m) => m.resId === add.resId);
        if (hit) hit.number += add.number;
        else merged.push({ resId: add.resId, number: add.number });
    }
    return merged;
}

export function rewardAt(list: readonly IHjReward[], index: number): IHjReward | null {
    return list[index] ?? null;
}

export function perHourText(reward: IHjReward | null): string {
    return reward ? `${reward.number}/小时` : '';
}

export interface IHjGuankaRow {
    readonly level: number;
    readonly instanceType: number;
    readonly chapter: number;
    readonly stage: number;

    readonly end: number;

    readonly idleRewards: readonly IHjReward[];
}

export function parseGuankaRow(value: unknown): IHjGuankaRow | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const r = value as Record<string, unknown>;
    const level = Number(r.level);
    if (!Number.isSafeInteger(level) || level <= 0) return null;
    return {
        level,
        instanceType: Number(r.instanceType) || 0,
        chapter: Number(r.chapter) || 0,
        stage: Number(r.stage) || 0,
        end: Number(r.end) || 0,
        idleRewards: normalizeRewards(r.idleRewards),
    };
}

export function parseGuankaRows(values: unknown): IHjGuankaRow[] {
    if (!Array.isArray(values)) return [];
    const out: IHjGuankaRow[] = [];
    for (const raw of values) {
        const row = parseGuankaRow(raw);
        if (row) out.push(row);
    }
    return out;
}

export function guankaRowOf(rows: readonly IHjGuankaRow[], level: number): IHjGuankaRow | null {
    for (const row of rows) if (row.level === level) return row;
    return null;
}

export interface IHjInteractRow {
    readonly id: number;
    readonly type: number;
    readonly rewards: readonly IHjReward[];
}

export function parseInteractRows(values: unknown): IHjInteractRow[] {
    if (!Array.isArray(values)) return [];
    const out: IHjInteractRow[] = [];
    for (const raw of values) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const r = raw as Record<string, unknown>;
        const id = Number(r.id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        out.push({ id, type: Number(r.type) || 0, rewards: normalizeRewards(r.rewards) });
    }
    return out;
}

export function collectInteractTaxRewards(
    rows: readonly IHjInteractRow[],
    interactedIds: ReadonlySet<number>,
): IHjReward[] {
    const merged = new Map<number, number>();
    for (const row of rows) {
        if (row.type !== HJ_INTERACT_TYPE_AFK_BLDG) continue;
        if (!interactedIds.has(row.id)) continue;
        for (const r of row.rewards) merged.set(r.resId, (merged.get(r.resId) ?? 0) + r.number);
    }
    return Array.from(merged, ([resId, number]) => ({ resId, number }));
}

export function parseGameConfigRows(values: unknown): Map<string, unknown> {
    const map = new Map<string, unknown>();
    if (!Array.isArray(values)) return map;
    for (const raw of values) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const r = raw as Record<string, unknown>;
        const key = typeof r.key === 'string' ? r.key.trim() : '';
        if (key) map.set(key, r.value);
    }
    return map;
}

export function sweepFreeTimesOf(config: ReadonlyMap<string, unknown>): number {
    const raw = config.get(HJ_CFG_SWEEP_FREE_TIMES);
    const n = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : HJ_FALLBACK_SWEEP_FREE_TIMES;
}

export function idleElapsedMs(startMs: number, nowMs: number): number {
    const start = Number.isFinite(startMs) ? startMs : 0;
    const now = Number.isFinite(nowMs) ? nowMs : 0;
    return Math.max(0, now - start);
}

export function idleCappedMs(elapsedMs: number, maxMs: number = HJ_MAX_IDLE_MS): number {
    const cap = Number.isFinite(maxMs) && maxMs > 0 ? maxMs : HJ_MAX_IDLE_MS;
    return Math.min(Math.max(0, elapsedMs), cap);
}

export const HJ_IDLE_UNIT_MS = 60 * 60 * 1000;

export function idleProgress01(elapsedMs: number, maxMs: number = HJ_MAX_IDLE_MS): number {
    return Math.min(idleCappedMs(elapsedMs, maxMs) / HJ_IDLE_UNIT_MS, 1);
}

export function idleReachedMax(elapsedMs: number, maxMs: number = HJ_MAX_IDLE_MS): boolean {
    const cap = Number.isFinite(maxMs) && maxMs > 0 ? maxMs : HJ_MAX_IDLE_MS;
    return elapsedMs >= cap;
}

export function canClaim(elapsedMs: number): boolean {
    return elapsedMs >= HJ_MIN_CLAIM_MS;
}

export function shouldTick(elapsedMs: number): boolean {
    return !idleReachedMax(elapsedMs);
}

export const formatHms = formatHmsMs;

export function sweepTimesOf(gearIndex: number = HJ_DEFAULT_GEAR_INDEX): number {
    const i = Number.isInteger(gearIndex) && gearIndex >= 0 && gearIndex < HJ_SWEEP_GEARS.length
        ? gearIndex
        : HJ_DEFAULT_GEAR_INDEX;
    return HJ_SWEEP_GEARS[i];
}

export function nextGearIndex(current: number): number {
    if (!Number.isInteger(current) || current < 0 || current >= HJ_SWEEP_GEARS.length) {
        return HJ_DEFAULT_GEAR_INDEX;
    }
    return current + 1 >= HJ_SWEEP_GEARS.length ? HJ_DEFAULT_GEAR_INDEX : current + 1;
}

export function gearLabel(times: number): string {
    return `x${times}`;
}

export function sweepCostText(end: number, times: number): string {
    const e = Number.isFinite(end) && end > 0 ? end : 0;
    const t = Number.isFinite(times) && times > 0 ? times : 1;
    return `x${e * t}`;
}

export function levelStarCount(starMask: number): number {
    const mask = Number.isFinite(starMask) ? Math.floor(starMask) : 0;
    if (mask <= 0) return 0;
    return (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
}

export function deriveMaxChallengeLevel(
    rows: readonly IHjGuankaRow[],
    isPassed: (level: number) => boolean,
): number {
    const normal = rows.filter((r) => r.instanceType === HJ_INSTANCE_TYPE_NORMAL);
    let maxLevel = HJ_MIN_CHALLENGE_LEVEL;
    for (const row of normal) {
        if (isPassed(row.level)) maxLevel++;
        else break;
    }
    return Math.min(maxLevel, normal.length);
}

export function deriveSweetLevel(
    rows: readonly IHjGuankaRow[],
    starOf: (level: number) => number,
    hasChapter: (chapter: number) => boolean,
): number | null {
    const normal = rows.filter((r) => r.instanceType === HJ_INSTANCE_TYPE_NORMAL);
    let sweet: number | null = null;
    for (const row of normal) {
        if (!hasChapter(row.chapter)) break;
        if (starOf(row.level) >= HJ_PERFECT_STAR) sweet = row.level;
    }
    return sweet;
}

export function incomeLevelOf(maxChallengeLevel: number): number {
    const n = Math.floor(Number.isFinite(maxChallengeLevel) ? maxChallengeLevel : HJ_MIN_CHALLENGE_LEVEL);
    return Math.max(HJ_FALLBACK_INCOME_LEVEL, n - 1);
}

export function sweepLevelOf(sweetLevel: number | null): number {
    return Number.isFinite(sweetLevel as number) && (sweetLevel as number) > 0 ? (sweetLevel as number) : 0;
}

export interface IHjSnapshotView {
    readonly hasUnlimited: boolean;

    readonly sweepFreeTimes: number;

    readonly sweepEnd: number;

    readonly now: number;

    readonly role: {
        readonly lastIdleRewardTimeMs: number;
        readonly sweepTimes: number;
    } | null;

    readonly monthCard: { readonly rmb: number } | null;
}

export function elapsedMsOf(snapshot: IHjSnapshotView): number {
    const start = snapshot.role ? snapshot.role.lastIdleRewardTimeMs : 0;
    return idleElapsedMs(start, snapshot.now);
}

export function cappedElapsedMsOf(snapshot: IHjSnapshotView): number {
    const start = snapshot.role ? snapshot.role.lastIdleRewardTimeMs : 0;
    if (!(start > 0)) return 0;
    return idleCappedMs(idleElapsedMs(start, snapshot.now));
}

export function progressOf(snapshot: IHjSnapshotView): number {
    return idleProgress01(cappedElapsedMsOf(snapshot));
}

export function reachedMaxOf(snapshot: IHjSnapshotView): boolean {
    return idleReachedMax(cappedElapsedMsOf(snapshot));
}

export function claimableOf(snapshot: IHjSnapshotView): boolean {
    return canClaim(cappedElapsedMsOf(snapshot));
}

export function costTextOf(snapshot: IHjSnapshotView, gearIndex: number = HJ_DEFAULT_GEAR_INDEX): string {
    return sweepCostText(snapshot.sweepEnd, sweepTimesOf(gearIndex));
}

export function sweepUsedOf(snapshot: IHjSnapshotView): number {
    return snapshot.role ? snapshot.role.sweepTimes : 0;
}

export enum HJAdCountBranch {
    Unlimited = 'unlimited',
    Watch = 'watch',
    Left = 'left',
}

export function adCountBranchOf(snapshot: IHjSnapshotView): HJAdCountBranch {
    if (snapshot.hasUnlimited) return HJAdCountBranch.Unlimited;
    return sweepUsedOf(snapshot) >= snapshot.sweepFreeTimes ? HJAdCountBranch.Watch : HJAdCountBranch.Left;
}

export function adLeftOf(snapshot: IHjSnapshotView): number {
    return Math.max(0, snapshot.sweepFreeTimes - sweepUsedOf(snapshot));
}

export function freePageOf(snapshot: IHjSnapshotView): number {
    if (snapshot.hasUnlimited) return 1;
    return sweepUsedOf(snapshot) >= snapshot.sweepFreeTimes ? 0 : 1;
}

export function monthCardBarVisibleOf(snapshot: IHjSnapshotView): boolean {
    return !snapshot.hasUnlimited;
}

export interface IHjLocalBox {
    bottom: number;

    top: number;
}

export function contentCenterOffsetY(boxes: readonly IHjLocalBox[]): number {
    if (boxes.length === 0) return 0;
    let top = Number.NEGATIVE_INFINITY;
    let bottom = Number.POSITIVE_INFINITY;
    for (const b of boxes) {
        if (b.top > top) top = b.top;
        if (b.bottom < bottom) bottom = b.bottom;
    }
    return (top + bottom) / 2;
}
