import { toCount } from '../../../core/value/Coerce';

export interface IChapterCollectRewardConfig {
    readonly process: number;
    readonly rewardId: number;
    readonly rewardNum: number;
}

export interface IChapterNameCollectRow {
    readonly chapterId: number;
    readonly chapterTitle: string;
    readonly chapterName: string;
    readonly chapterCollectReward: readonly IChapterCollectRewardConfig[];
}

export enum ChapterCollectTierState {
    Unreached = 'unreached',
    Claimable = 'claimable',
    Claimed = 'claimed',
}

export interface IChapterCollectTierView {
    readonly index: number;
    readonly process: number;
    readonly target: number;
    readonly rewardId: number;
    readonly rewardNum: number;
    readonly state: ChapterCollectTierState;
}

export interface IChapterCollectProgressState {
    readonly chapterId: number;
    readonly chapterTitle: string;
    readonly chapterName: string;
    readonly displayTitle: string;
    readonly valid: boolean;
    readonly totalCells: number;
    readonly passedCells: number;
    readonly completionRatio: number;
    readonly claimedIndexes: readonly number[];
    readonly tiers: readonly IChapterCollectTierView[];
    readonly claimableIndexes: readonly number[];
    readonly lowestClaimableTier: IChapterCollectTierView | null;
    readonly hasClaimable: boolean;
    readonly allClaimed: boolean;
    /** 收起态按已达成宝箱数（可领和已领）统计。 */
    readonly collapsedNumerator: number;
    readonly collapsedDenominator: number;
    readonly collapsedRatio: number;
    readonly expandedTier: IChapterCollectTierView | null;
    readonly expandedNumerator: number;
    readonly expandedDenominator: number;
    readonly expandedRatio: number;
}

export enum ChapterCollectAnimPhase {
    Collapsed = 'collapsed',
    Expanding = 'expanding',
    Holding = 'holding',
    Collapsing = 'collapsing',
}

export interface IChapterCollectAnimSample {
    readonly phase: ChapterCollectAnimPhase;
    readonly plateScaleX: number;
    readonly iconScale: number;
    readonly smallBarOpacity: number;
    readonly contentOpacity: number;
    readonly done: boolean;
}

export interface IChapterCollectFlightSample {
    readonly x: number;
    readonly y: number;
    readonly t: number;
    readonly scale: number;
    readonly distance: number;
    readonly phase: ChapterCollectFlightPhase;
    readonly done: boolean;
}

/** 白色拖尾四边形（旧「条件气泡飞行」同款三角白拖尾：3 段从宽到尖收窄）。 */
export interface IChapterCollectTrailQuad {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    cx: number;
    cy: number;
    dx: number;
    dy: number;
    alpha: number;
}

export enum ChapterCollectFlightPhase {
    BurstFast = 'burst-fast',
    BurstSlow = 'burst-slow',
    Cruise = 'cruise',
    Done = 'done',
}

export interface IChapterCollectIconShakeSample {
    readonly offsetX: number;
    readonly angleDeg: number;
    readonly done: boolean;
}

export interface IChapterCollectPlateFlashSample {
    readonly intensity: number;
    readonly done: boolean;
}

export const CHAPTER_COLLECT_ANIM = {
    expandSeconds: 0.30,
    holdSeconds: 2.50,
    collapseSeconds: 0.25,
    iconMaxScale: 1.20,
    /** 队列间隔预算参考（真实飞行时长按 660px/s 由路径几何决定） */
    flightSeconds: 0.12,
    flightIntervalSeconds: 0.10,
    flightQueueMaxSpanSeconds: 2.0,
    /** 通过地块后粒子炸飞：0.1s 冲 100px，再 0.1s 缓行 5px */
    burstFastPx: 100,
    burstFastSeconds: 0.10,
    burstSlowPx: 5,
    burstSlowSeconds: 0.10,
    /** 炸飞结束后匀速飞向章节按钮（沿贝塞尔弧长 660px/s = 原 300px/s 的 2.2 倍） */
    cruiseSpeedPxPerSecond: 660,
    /** 白色拖尾：沿用旧飞行三角白拖尾参数（末段占进度 48%、9 段、根半宽 14px、离头 16px；整体 2 倍宽、长度 3 倍） */
    trailSpanRatio: 0.48,
    trailSegments: 9,
    trailRootHalfWidthPx: 14,
    trailGapPx: 16,
    trailAlpha: 0.9,
    flightEndScale: 0.60,
    arrivalBounceSeconds: 0.15,
    arrivalBounceMaxScale: 1.12,
    /** 到达反馈：入口底框亮起闪烁 1 次 + icon 收集抖动 */
    plateFlashSeconds: 0.30,
    iconShakeSeconds: 0.24,
    iconShakeOffsetPx: 4,
    iconShakeAngleDeg: 10,
} as const;

const EMPTY_TIERS: readonly IChapterCollectTierView[] = Object.freeze([]);
const EMPTY_INDEXES: readonly number[] = Object.freeze([]);

function clamp01(value: number): number {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return value >= 1 ? 1 : value;
}

function easeOutCubic(t: number): number {
    const u = 1 - clamp01(t);
    return 1 - u * u * u;
}

function easeInCubic(t: number): number {
    const x = clamp01(t);
    return x * x * x;
}

export function readChapterNameCollectRow(
    rows: readonly unknown[] | null | undefined,
    chapterId: number,
): IChapterNameCollectRow | null {
    const normalizedChapter = Math.floor(Number(chapterId));
    if (!Array.isArray(rows) || !Number.isFinite(normalizedChapter) || normalizedChapter < 1) {
        return null;
    }
    for (let i = 0; i < rows.length; i++) {
        const raw = rows[i];
        if (!raw || typeof raw !== 'object') continue;
        const record = raw as {
            chapterId?: unknown;
            chapterTitle?: unknown;
            chapterName?: unknown;
            chapterCollectReward?: unknown;
        };
        if (Math.floor(Number(record.chapterId)) !== normalizedChapter) continue;
        const chapterTitle = typeof record.chapterTitle === 'string' ? record.chapterTitle.trim() : '';
        const chapterName = typeof record.chapterName === 'string' ? record.chapterName.trim() : '';
        const rawTiers = Array.isArray(record.chapterCollectReward) ? record.chapterCollectReward : [];
        const tiers: IChapterCollectRewardConfig[] = [];
        for (let j = 0; j < rawTiers.length; j++) {
            const entry = rawTiers[j];
            if (!entry || typeof entry !== 'object') {
                tiers.push({ process: NaN, rewardId: 0, rewardNum: 0 });
                continue;
            }
            const item = entry as { process?: unknown; rewardId?: unknown; rewardNum?: unknown };
            tiers.push(Object.freeze({
                process: Number(item.process),
                rewardId: toCount(item.rewardId),
                rewardNum: toCount(item.rewardNum),
            }));
        }
        return Object.freeze({
            chapterId: normalizedChapter,
            chapterTitle,
            chapterName,
            chapterCollectReward: Object.freeze(tiers),
        });
    }
    return null;
}

export function formatChapterCollectTitle(chapterTitle: string, chapterName: string, chapterId: number): string {
    const title = chapterTitle.trim();
    const name = chapterName.trim();
    if (title && name) return `${title} ${name}`;
    if (name) return name;
    if (title) return title;
    return chapterId > 0 ? `第${chapterId}章` : '';
}

export function computeChapterCollectTarget(totalCells: number, processPercent: number): number {
    if (!Number.isFinite(totalCells) || totalCells <= 0) return 0;
    if (!Number.isFinite(processPercent) || processPercent <= 0 || processPercent > 100) return 0;
    return Math.ceil((totalCells * processPercent) / 100);
}

export function validateChapterCollectTiers(
    totalCells: number,
    configs: readonly IChapterCollectRewardConfig[] | null | undefined,
): { readonly valid: boolean; readonly targets: readonly number[] } {
    if (!Number.isFinite(totalCells) || totalCells <= 0 || !configs || configs.length === 0) {
        return { valid: false, targets: EMPTY_INDEXES };
    }
    const targets: number[] = [];
    let prevProcess = 0;
    let prevTarget = 0;
    for (let i = 0; i < configs.length; i++) {
        const process = configs[i].process;
        if (!Number.isFinite(process) || process <= 0 || process > 100 || process <= prevProcess) {
            return { valid: false, targets: EMPTY_INDEXES };
        }
        const target = computeChapterCollectTarget(totalCells, process);
        if (target <= 0 || target > totalCells || target < prevTarget) {
            return { valid: false, targets: EMPTY_INDEXES };
        }
        prevProcess = process;
        prevTarget = target;
        targets.push(target);
    }
    return { valid: true, targets };
}

export interface IChapterCollectProgressInput {
    readonly chapterId: number;
    readonly chapterTitle?: string;
    readonly chapterName?: string;
    readonly totalCells: number;
    readonly passedCells: number;
    readonly configs: readonly IChapterCollectRewardConfig[] | null | undefined;
    readonly claimedIndexes: readonly number[] | null | undefined;
}

export function buildTerritoryChapterCollectProgress(
    input: IChapterCollectProgressInput,
): IChapterCollectProgressState {
    const chapterId = Math.max(0, Math.floor(Number(input.chapterId) || 0));
    const chapterTitle = (input.chapterTitle ?? '').trim();
    const chapterName = (input.chapterName ?? '').trim();
    const displayTitle = formatChapterCollectTitle(chapterTitle, chapterName, chapterId);
    const totalCells = Math.max(0, Math.floor(Number(input.totalCells) || 0));
    const passedCells = Math.max(0, Math.floor(Number(input.passedCells) || 0));
    const completionRatio = totalCells > 0 ? clamp01(passedCells / totalCells) : 0;
    const checked = validateChapterCollectTiers(totalCells, input.configs);

    if (!checked.valid || !input.configs) {
        return Object.freeze({
            chapterId,
            chapterTitle,
            chapterName,
            displayTitle,
            valid: false,
            totalCells,
            passedCells,
            completionRatio,
            claimedIndexes: EMPTY_INDEXES,
            tiers: EMPTY_TIERS,
            claimableIndexes: EMPTY_INDEXES,
            lowestClaimableTier: null,
            hasClaimable: false,
            allClaimed: false,
            collapsedNumerator: 0,
            collapsedDenominator: 0,
            collapsedRatio: 0,
            expandedTier: null,
            expandedNumerator: 0,
            expandedDenominator: 0,
            expandedRatio: 0,
        });
    }

    const tierCount = input.configs.length;
    const claimedSet = new Set<number>();
    if (input.claimedIndexes) {
        for (let i = 0; i < input.claimedIndexes.length; i++) {
            const idx = Math.floor(Number(input.claimedIndexes[i]));
            if (Number.isSafeInteger(idx) && idx >= 1 && idx <= tierCount) claimedSet.add(idx);
        }
    }
    const claimedIndexes = Object.freeze(Array.from(claimedSet).sort((a, b) => a - b));

    const tiers: IChapterCollectTierView[] = [];
    const claimableIndexes: number[] = [];
    let lowestClaimableTier: IChapterCollectTierView | null = null;
    let firstUnreachedUnclaimed: IChapterCollectTierView | null = null;

    for (let i = 0; i < tierCount; i++) {
        const index = i + 1;
        const cfg = input.configs[i];
        const target = checked.targets[i];
        let state: ChapterCollectTierState;
        if (claimedSet.has(index)) {
            state = ChapterCollectTierState.Claimed;
        } else if (passedCells >= target) {
            state = ChapterCollectTierState.Claimable;
        } else {
            state = ChapterCollectTierState.Unreached;
        }
        const tier: IChapterCollectTierView = Object.freeze({
            index,
            process: cfg.process,
            target,
            rewardId: cfg.rewardId,
            rewardNum: cfg.rewardNum,
            state,
        });
        tiers.push(tier);
        if (state === ChapterCollectTierState.Claimable) {
            claimableIndexes.push(index);
            if (!lowestClaimableTier) lowestClaimableTier = tier;
        } else if (state === ChapterCollectTierState.Unreached && !firstUnreachedUnclaimed) {
            firstUnreachedUnclaimed = tier;
        }
    }

    const allClaimed = claimedSet.size === tierCount;
    const collapsedDenominator = tierCount;
    const collapsedNumerator = claimedSet.size + claimableIndexes.length;
    const collapsedRatio = collapsedNumerator / collapsedDenominator;

    // 展开态聚焦档：优先最低可领档，其次下一待达成档，最后兜底末档。
    const expandedTier = lowestClaimableTier ?? firstUnreachedUnclaimed ?? tiers[tiers.length - 1] ?? null;
    const expandedDenominator = expandedTier ? expandedTier.target : 0;
    const expandedNumerator = expandedTier ? passedCells : 0;
    const expandedRatio = expandedDenominator > 0 ? clamp01(expandedNumerator / expandedDenominator) : 0;

    return Object.freeze({
        chapterId,
        chapterTitle,
        chapterName,
        displayTitle,
        valid: true,
        totalCells,
        passedCells,
        completionRatio,
        claimedIndexes,
        tiers: Object.freeze(tiers),
        claimableIndexes: Object.freeze(claimableIndexes),
        lowestClaimableTier,
        hasClaimable: claimableIndexes.length > 0,
        allClaimed,
        collapsedNumerator,
        collapsedDenominator,
        collapsedRatio,
        expandedTier,
        expandedNumerator,
        expandedDenominator,
        expandedRatio,
    });
}

/**
 * 一次通过可能跨越多档；按 §7.4 返回最低的「新达成且未领取」档位（只展开一次）。
 */
export function resolveNewlyReachedCollectTier(
    prevPassed: number,
    nextPassed: number,
    tiers: readonly IChapterCollectTierView[],
    claimedIndexes: readonly number[],
): IChapterCollectTierView | null {
    if (!Number.isFinite(prevPassed) || !Number.isFinite(nextPassed) || nextPassed <= prevPassed) {
        return null;
    }
    const claimed = new Set(claimedIndexes);
    for (let i = 0; i < tiers.length; i++) {
        const tier = tiers[i];
        if (claimed.has(tier.index)) continue;
        if (prevPassed < tier.target && nextPassed >= tier.target) return tier;
    }
    return null;
}

/**
 * 展开态多档进度条分段填充比例（0..1，节点等距分布）。
 */
export function computeChapterCollectSegmentedRatio(
    passedCells: number,
    tiers: readonly IChapterCollectTierView[],
): number {
    const count = tiers.length;
    if (count === 0) return 0;
    const passed = Math.max(0, passedCells);
    if (count === 1) {
        return tiers[0].target > 0 ? clamp01(passed / tiers[0].target) : 0;
    }
    if (passed >= tiers[count - 1].target) return 1;
    let prevTarget = 0;
    for (let i = 0; i < count; i++) {
        const target = tiers[i].target;
        if (passed <= target) {
            const span = target - prevTarget;
            const local = span > 0 ? clamp01((passed - prevTarget) / span) : 1;
            return clamp01((i + local) / count);
        }
        prevTarget = target;
    }
    return 1;
}

export function chapterCollectAnimTotalSeconds(): number {
    return CHAPTER_COLLECT_ANIM.expandSeconds
        + CHAPTER_COLLECT_ANIM.holdSeconds
        + CHAPTER_COLLECT_ANIM.collapseSeconds;
}

export function sampleChapterCollectAnim(elapsedSeconds: number): IChapterCollectAnimSample {
    const t = Math.max(0, Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0);
    const { expandSeconds, holdSeconds, collapseSeconds, iconMaxScale } = CHAPTER_COLLECT_ANIM;
    const holdEnd = expandSeconds + holdSeconds;
    const total = holdEnd + collapseSeconds;

    if (t < expandSeconds) {
        const eased = easeOutCubic(t / expandSeconds);
        return {
            phase: ChapterCollectAnimPhase.Expanding,
            plateScaleX: eased,
            iconScale: 1 + (iconMaxScale - 1) * eased,
            smallBarOpacity: Math.round((1 - eased) * 255),
            contentOpacity: Math.round(eased * 255),
            done: false,
        };
    }
    if (t < holdEnd) {
        return {
            phase: ChapterCollectAnimPhase.Holding,
            plateScaleX: 1,
            iconScale: iconMaxScale,
            smallBarOpacity: 0,
            contentOpacity: 255,
            done: false,
        };
    }
    if (t < total) {
        const progress = (t - holdEnd) / collapseSeconds;
        const eased = easeInCubic(progress);
        return {
            phase: ChapterCollectAnimPhase.Collapsing,
            plateScaleX: 1 - eased,
            iconScale: iconMaxScale - (iconMaxScale - 1) * eased,
            smallBarOpacity: Math.round(eased * 255),
            contentOpacity: Math.round((1 - eased) * 255),
            done: false,
        };
    }
    return {
        phase: ChapterCollectAnimPhase.Collapsed,
        plateScaleX: 0,
        iconScale: 1,
        smallBarOpacity: 255,
        contentOpacity: 0,
        done: true,
    };
}

export function resolveChapterCollectFlightSpacing(queueLength: number): number {
    if (queueLength <= 1) return 0;
    const defaultInterval = CHAPTER_COLLECT_ANIM.flightIntervalSeconds;
    const maxSpan = CHAPTER_COLLECT_ANIM.flightQueueMaxSpanSeconds - CHAPTER_COLLECT_ANIM.flightSeconds;
    if (maxSpan <= 0) return defaultInterval;
    const maxInterval = maxSpan / (queueLength - 1);
    return Math.min(defaultInterval, Math.max(0.02, maxInterval));
}

export interface IChapterCollectFlightInput {
    readonly startX: number;
    readonly startY: number;
    readonly endX: number;
    readonly endY: number;
}

export interface IChapterCollectFlightPath {
    readonly startX: number;
    readonly startY: number;
    readonly burstFastX: number;
    readonly burstFastY: number;
    readonly burstEndX: number;
    readonly burstEndY: number;
    readonly controlX: number;
    readonly controlY: number;
    readonly endX: number;
    readonly endY: number;
    readonly burstFastPx: number;
    readonly burstSlowPx: number;
    readonly burstSeconds: number;
    readonly cruiseSeconds: number;
    readonly totalSeconds: number;
    readonly arcLength: number;
    readonly lut: readonly number[];
}

const FLIGHT_CURVE_SEGMENTS = 32;
const FLIGHT_MIN_LIFT_PX = 12;
const FLIGHT_MAX_LIFT_PX = 56;

function quadPoint(
    fromX: number, fromY: number,
    controlX: number, controlY: number,
    toX: number, toY: number,
    t: number,
): { readonly x: number; readonly y: number } {
    const u = 1 - t;
    return {
        x: u * u * fromX + 2 * u * t * controlX + t * t * toX,
        y: u * u * fromY + 2 * u * t * controlY + t * t * toY,
    };
}

/**
 * 构造一次飞入的完整几何：先在起点沿指向终点的方向炸飞（0.1s 100px → 0.1s 5px），
 * 再从炸飞落点沿向上拱起的二次贝塞尔弧线匀速（150px/s）飞向终点。
 * 起点距终点不足 105px 时两段炸飞位移等比缩短，避免冲过终点。
 */
export function buildChapterCollectFlightPath(input: IChapterCollectFlightInput): IChapterCollectFlightPath {
    const startX = input.startX;
    const startY = input.startY;
    const endX = input.endX;
    const endY = input.endY;
    const dx = endX - startX;
    const dy = endY - startY;
    const dist = Math.hypot(dx, dy);
    const dirX = dist > 0 ? dx / dist : 0;
    const dirY = dist > 0 ? dy / dist : 0;
    const burstFastTarget = CHAPTER_COLLECT_ANIM.burstFastPx;
    const burstSlowTarget = CHAPTER_COLLECT_ANIM.burstSlowPx;
    const burstScale = dist > 0 ? Math.min(1, dist / (burstFastTarget + burstSlowTarget)) : 0;
    const burstFastPx = burstFastTarget * burstScale;
    const burstSlowPx = burstSlowTarget * burstScale;
    const burstFastX = startX + dirX * burstFastPx;
    const burstFastY = startY + dirY * burstFastPx;
    const burstEndX = burstFastX + dirX * burstSlowPx;
    const burstEndY = burstFastY + dirY * burstSlowPx;

    const cruiseDx = endX - burstEndX;
    const cruiseDy = endY - burstEndY;
    const cruiseDist = Math.hypot(cruiseDx, cruiseDy);
    const lift = cruiseDist > 0
        ? Math.min(FLIGHT_MAX_LIFT_PX, Math.max(FLIGHT_MIN_LIFT_PX, cruiseDist * 0.18))
        : 0;
    const controlX = (burstEndX + endX) / 2;
    const controlY = Math.max(burstEndY, endY) + lift;

    const lut: number[] = [0];
    let arcLength = 0;
    let prev = quadPoint(burstEndX, burstEndY, controlX, controlY, endX, endY, 0);
    for (let i = 1; i <= FLIGHT_CURVE_SEGMENTS; i++) {
        const t = i / FLIGHT_CURVE_SEGMENTS;
        const p = quadPoint(burstEndX, burstEndY, controlX, controlY, endX, endY, t);
        arcLength += Math.hypot(p.x - prev.x, p.y - prev.y);
        lut.push(arcLength);
        prev = p;
    }
    const cruiseSeconds = arcLength > 0 ? arcLength / CHAPTER_COLLECT_ANIM.cruiseSpeedPxPerSecond : 0;
    const burstSeconds = CHAPTER_COLLECT_ANIM.burstFastSeconds + CHAPTER_COLLECT_ANIM.burstSlowSeconds;
    return {
        startX,
        startY,
        burstFastX,
        burstFastY,
        burstEndX,
        burstEndY,
        controlX,
        controlY,
        endX,
        endY,
        burstFastPx,
        burstSlowPx,
        burstSeconds,
        cruiseSeconds,
        totalSeconds: burstSeconds + cruiseSeconds,
        arcLength,
        lut,
    };
}

function cruisePointAtDistance(path: IChapterCollectFlightPath, distance: number): { readonly x: number; readonly y: number } {
    const total = path.arcLength;
    if (total <= 0) return { x: path.endX, y: path.endY };
    const s = Math.max(0, Math.min(total, distance));
    const lut = path.lut;
    let lo = 0;
    let hi = lut.length - 1;
    while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (lut[mid] <= s) lo = mid;
        else hi = mid;
    }
    const segStart = lut[lo];
    const segEnd = lut[hi];
    const local = segEnd > segStart ? (s - segStart) / (segEnd - segStart) : 0;
    const t = (lo + local) / FLIGHT_CURVE_SEGMENTS;
    const point = quadPoint(path.burstEndX, path.burstEndY, path.controlX, path.controlY, path.endX, path.endY, t);
    return { x: point.x, y: point.y };
}

export function sampleChapterCollectFlight(
    path: IChapterCollectFlightPath,
    elapsedSeconds: number,
): IChapterCollectFlightSample {
    const elapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
    const { burstFastSeconds, burstSlowSeconds, flightEndScale } = CHAPTER_COLLECT_ANIM;
    const burstEndSeconds = burstFastSeconds + burstSlowSeconds;
    const total = path.totalSeconds;
    const t = total > 0 ? clamp01(elapsed / total) : 1;
    const scale = 1 + (flightEndScale - 1) * t;

    if (elapsed < burstFastSeconds) {
        const local = burstFastSeconds > 0 ? elapsed / burstFastSeconds : 1;
        const travel = path.burstFastPx * local;
        return {
            x: path.startX + (path.burstFastX - path.startX) * local,
            y: path.startY + (path.burstFastY - path.startY) * local,
            t,
            scale,
            distance: travel,
            phase: ChapterCollectFlightPhase.BurstFast,
            done: false,
        };
    }
    if (elapsed < burstEndSeconds) {
        const local = burstSlowSeconds > 0 ? (elapsed - burstFastSeconds) / burstSlowSeconds : 1;
        return {
            x: path.burstFastX + (path.burstEndX - path.burstFastX) * local,
            y: path.burstFastY + (path.burstEndY - path.burstFastY) * local,
            t,
            scale,
            distance: path.burstFastPx + path.burstSlowPx * local,
            phase: ChapterCollectFlightPhase.BurstSlow,
            done: false,
        };
    }
    if (elapsed < total && path.cruiseSeconds > 0) {
        const cruise = elapsed - burstEndSeconds;
        const arcTravel = Math.min(path.arcLength, cruise * CHAPTER_COLLECT_ANIM.cruiseSpeedPxPerSecond);
        const point = cruisePointAtDistance(path, arcTravel);
        return {
            x: point.x,
            y: point.y,
            t,
            scale,
            distance: path.burstFastPx + path.burstSlowPx + arcTravel,
            phase: ChapterCollectFlightPhase.Cruise,
            done: false,
        };
    }
    return {
        x: path.endX,
        y: path.endY,
        t: 1,
        scale: flightEndScale,
        distance: path.burstFastPx + path.burstSlowPx + path.arcLength,
        phase: ChapterCollectFlightPhase.Done,
        done: true,
    };
}

const TRAIL_SAMPLE_X = new Float32Array(CHAPTER_COLLECT_ANIM.trailSegments + 1);
const TRAIL_SAMPLE_Y = new Float32Array(CHAPTER_COLLECT_ANIM.trailSegments + 1);

/**
 * 飞行白色三角拖尾（与领地条件气泡飞行的白拖尾同一几何写法）：
 * 在飞行进度末 trailSpanRatio（≤已飞进度）窗口内沿同一飞行路径采 trailSegments+1 个点，
 * 逐段生成从根半宽线性收窄到尖端的白色四边形，头部留 trailGapPx 空隙、透明度向尾端衰减。
 */
export function writeChapterCollectTrailQuads(
    path: IChapterCollectFlightPath,
    elapsedSeconds: number,
    out: IChapterCollectTrailQuad[],
): number {
    const segments = CHAPTER_COLLECT_ANIM.trailSegments;
    const elapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
    const total = path.totalSeconds;
    if (elapsed <= 0 || total <= 0) return 0;
    const p = clamp01(elapsed / total);
    const span = Math.min(CHAPTER_COLLECT_ANIM.trailSpanRatio, p);
    if (span <= 1e-4) return 0;
    for (let i = 0; i <= segments; i++) {
        const sample = sampleChapterCollectFlight(path, elapsed - total * span * (i / segments));
        TRAIL_SAMPLE_X[i] = sample.x;
        TRAIL_SAMPLE_Y[i] = sample.y;
    }
    let dx = TRAIL_SAMPLE_X[0] - TRAIL_SAMPLE_X[1];
    let dy = TRAIL_SAMPLE_Y[0] - TRAIL_SAMPLE_Y[1];
    const headLength = Math.hypot(dx, dy);
    if (!(headLength > 1e-4)) return 0;
    const gap = Math.min(CHAPTER_COLLECT_ANIM.trailGapPx, headLength * 0.9);
    TRAIL_SAMPLE_X[0] -= (dx / headLength) * gap;
    TRAIL_SAMPLE_Y[0] -= (dy / headLength) * gap;

    let count = 0;
    for (let i = 0; i < segments; i++) {
        const x0 = TRAIL_SAMPLE_X[i];
        const y0 = TRAIL_SAMPLE_Y[i];
        const x1 = TRAIL_SAMPLE_X[i + 1];
        const y1 = TRAIL_SAMPLE_Y[i + 1];
        let tx = x0 - x1;
        let ty = y0 - y1;
        const length = Math.hypot(tx, ty);
        if (!(length > 1e-4)) continue;
        tx /= length;
        ty /= length;
        const nx = -ty;
        const ny = tx;
        const w0 = CHAPTER_COLLECT_ANIM.trailRootHalfWidthPx * (1 - i / segments);
        const w1 = CHAPTER_COLLECT_ANIM.trailRootHalfWidthPx * (1 - (i + 1) / segments);
        const alpha = CHAPTER_COLLECT_ANIM.trailAlpha * (1 - (i + 0.5) / segments);
        const quad = out[i] ?? (out[i] = { ax: 0, ay: 0, bx: 0, by: 0, cx: 0, cy: 0, dx: 0, dy: 0, alpha: 0 });
        quad.ax = x0 + nx * w0;
        quad.ay = y0 + ny * w0;
        quad.bx = x1 + nx * w1;
        quad.by = y1 + ny * w1;
        quad.cx = x1 - nx * w1;
        quad.cy = y1 - ny * w1;
        quad.dx = x0 - nx * w0;
        quad.dy = y0 - ny * w0;
        quad.alpha = clamp01(alpha);
        out[i] = quad;
        count = i + 1;
    }
    return count;
}

/** 到达反馈：入口底框亮起再回落（闪 1 次）。intensity 0→1→0。 */
export function sampleChapterCollectPlateFlash(elapsedSeconds: number): IChapterCollectPlateFlashSample {
    const raw = clamp01(elapsedSeconds / CHAPTER_COLLECT_ANIM.plateFlashSeconds);
    if (raw >= 1) return { intensity: 0, done: true };
    const intensity = raw < 0.4 ? raw / 0.4 : (1 - raw) / 0.6;
    return { intensity: clamp01(intensity), done: false };
}

/** 到达反馈：按钮 icon 收集抖动（左右衰减摆动 + 轻微旋转）。 */
export function sampleChapterCollectIconShake(elapsedSeconds: number): IChapterCollectIconShakeSample {
    const raw = clamp01(elapsedSeconds / CHAPTER_COLLECT_ANIM.iconShakeSeconds);
    if (raw >= 1) return { offsetX: 0, angleDeg: 0, done: true };
    const decay = 1 - raw;
    const wave = Math.sin(raw * Math.PI * 4) * decay;
    return {
        offsetX: wave * CHAPTER_COLLECT_ANIM.iconShakeOffsetPx,
        angleDeg: wave * CHAPTER_COLLECT_ANIM.iconShakeAngleDeg,
        done: false,
    };
}

export function sampleChapterCollectArrivalBounce(elapsedSeconds: number): { readonly scale: number; readonly done: boolean } {
    const duration = CHAPTER_COLLECT_ANIM.arrivalBounceSeconds;
    const raw = clamp01(elapsedSeconds / duration);
    if (raw >= 1) return { scale: 1, done: true };
    const half = raw < 0.5 ? raw * 2 : (1 - raw) * 2;
    return {
        scale: 1 + (CHAPTER_COLLECT_ANIM.arrivalBounceMaxScale - 1) * half,
        done: false,
    };
}
