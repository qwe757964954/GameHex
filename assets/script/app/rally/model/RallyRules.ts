import { RALLY_MAX_PARTY_SIZE, type IRallyListFilter, type IRallyTargetConfig } from './RallyTypes';

export interface IRallyDamageBonusTier {
    readonly memberCount: number;
    readonly pct: number;
}

export interface IRallyAutoJoinCountInput {
    readonly maxCount: number;
    readonly staminaCap: number;
    readonly singleCost: number;
    readonly stamina: number;
}

function finiteInt(value: number, fallback = 0): number {
    return Number.isFinite(value) ? Math.floor(value) : fallback;
}

export function rallyEntryOpen(monsterRallyOpen: boolean, target: IRallyTargetConfig | undefined): boolean {
    if (target && target.openRally >= 0) return target.openRally === 1;
    return monsterRallyOpen;
}

export function rallyCapacity(monsterRallyNum: number, target: IRallyTargetConfig | undefined, globalTeamSize: number): number {
    const configured = target && target.teamSize > 0
        ? target.teamSize
        : monsterRallyNum > 0 ? monsterRallyNum : globalTeamSize;
    if (!Number.isFinite(configured)) return 1;
    return Math.min(RALLY_MAX_PARTY_SIZE, Math.max(1, Math.floor(configured)));
}

export function rallyStaminaCost(monsterStaminaCost: number, target: IRallyTargetConfig | undefined): number {
    if (target && target.staminaCostOverride > 0) return target.staminaCostOverride;
    return Math.max(0, finiteInt(monsterStaminaCost));
}

export function rallyCountdownSeconds(globalSeconds: number, target: IRallyTargetConfig | undefined): number {
    if (target && target.rallyCountdownSeconds >= 0) return target.rallyCountdownSeconds;
    return Math.max(0, finiteInt(globalSeconds));
}

export function rallyManualJoinOpen(target: IRallyTargetConfig | undefined): boolean {
    return !!target && target.allowManualJoin;
}

export function rallyAutoJoinOpen(target: IRallyTargetConfig | undefined): boolean {
    return !!target && target.allowAutoJoin;
}

export function rallyJoinSlots(capacity: number): number {
    return Math.max(0, finiteInt(capacity) - 1);
}

export function rallyCountdownRemain(countdownEndAt: number, nowSeconds: number): number {
    if (!Number.isFinite(countdownEndAt) || countdownEndAt <= 0) return 0;
    return Math.max(0, Math.ceil(countdownEndAt - nowSeconds));
}

export function rallyDamageBonusFor(
    tiers: readonly IRallyDamageBonusTier[],
    memberCount: number,
    fallbackPct: number,
): number {
    if (!Array.isArray(tiers) || tiers.length === 0) return fallbackPct;
    let exact: number | null = null;
    let highestCount = Number.NEGATIVE_INFINITY;
    let highestPct = fallbackPct;
    for (const tier of tiers) {
        if (!tier || !Number.isFinite(tier.memberCount) || !Number.isFinite(tier.pct)) continue;
        if (tier.memberCount === memberCount) exact = tier.pct;
        if (tier.memberCount > highestCount || (tier.memberCount === highestCount && tier.pct > highestPct)) {
            highestCount = tier.memberCount;
            highestPct = tier.pct;
        }
    }
    if (exact !== null) return exact;
    if (highestCount !== Number.NEGATIVE_INFINITY && memberCount > highestCount) return highestPct;
    return fallbackPct;
}

export function rallyAutoJoinMaxCount(input: IRallyAutoJoinCountInput): number {
    const singleCost = finiteInt(input.singleCost);
    if (singleCost <= 0) return 0;
    const maxCount = Math.max(0, finiteInt(input.maxCount));
    const capBound = input.staminaCap === 0 ? maxCount : Math.floor(Math.max(0, finiteInt(input.staminaCap)) / singleCost);
    const staminaBound = Math.floor(Math.max(0, finiteInt(input.stamina)) / singleCost);
    return Math.max(0, Math.min(maxCount, capBound, staminaBound));
}

export function rallyAutoJoinPrepaid(count: number, singleCost: number, cap: number): number {
    const total = Math.max(0, finiteInt(count)) * Math.max(0, finiteInt(singleCost));
    if (total <= 0) return 0;
    return cap === 0 ? total : Math.min(total, Math.max(0, finiteInt(cap)));
}

export function rallyAutoJoinUnitPrice(prepaid: number, totalCount: number): number {
    if (!Number.isFinite(prepaid) || prepaid <= 0) return 0;
    const total = finiteInt(totalCount);
    if (total <= 0) return 0;
    return Math.floor(prepaid / total);
}

export function rallyAutoJoinRefund(prepaid: number, usedCount: number, totalCount: number): number {
    if (!Number.isFinite(prepaid) || prepaid <= 0) return 0;
    const total = finiteInt(totalCount);
    if (total <= 0) return 0;
    const used = Math.min(Math.max(0, finiteInt(usedCount)), total);
    return used === total ? 0 : Math.max(0, prepaid - used * rallyAutoJoinUnitPrice(prepaid, total));
}

const RALLY_FILTER_LEVEL_CAP = 99;

function stepLevelBound(value: number, delta: number): number {
    const current = Math.max(0, finiteInt(value));
    if (delta > 0) return current <= 0 ? 1 : Math.min(RALLY_FILTER_LEVEL_CAP, current + 1);
    if (delta < 0) return current <= 1 ? 0 : Math.min(RALLY_FILTER_LEVEL_CAP, current - 1);
    return current;
}

export function stepRallyListFilter(filter: IRallyListFilter, field: 'min' | 'max', delta: number): IRallyListFilter {
    const levelMin = Math.max(0, finiteInt(filter.levelMin));
    const levelMax = Math.max(0, finiteInt(filter.levelMax));
    if (field === 'min') {
        const nextMin = stepLevelBound(levelMin, delta);
        const clamped = levelMax > 0 && nextMin > levelMax ? levelMax : nextMin;
        return clamped === levelMin && levelMax === filter.levelMax ? filter : { levelMin: clamped, levelMax };
    }
    const nextMax = stepLevelBound(levelMax, delta);
    const clamped = nextMax > 0 && nextMax < levelMin ? levelMin : nextMax;
    return levelMin === filter.levelMin && clamped === levelMax ? filter : { levelMin, levelMax: clamped };
}