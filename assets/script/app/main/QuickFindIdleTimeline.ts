import {
    roundedRectCapPath,
    roundedRectHalfHeightAt,
    roundedRectOf,
    roundedRectPerimeter,
    roundedRectPointAt,
} from '../../core/math/RoundedRectPath';

const QUICK_FIND_CORNER_RADIUS_PX = 13;

const QUICK_FIND_IDLE = {
    edgeTrailPx: 195,
    edgeCycleSeconds: 5.6,
    edgeInsetPx: 3,
    edgeCoreWidthPx: 15,
    edgeHaloBleedPx: 1.5,
    edgeHaloWidthPx: 18,
    edgeHaloAlpha: 0.34,
    edgeHeadRadiusPx: 3,
    rimAlpha: 0.3,
    edgeSegments: 33,

    sheenBandPx: 58,
    sheenSweepSeconds: 1.7,
    sheenRestSeconds: 2.8,
    sheenInsetPx: 11,
    sheenPeakAlpha: 0.45,
    sheenStrips: 22,
} as const;

const QUICK_FIND_SPARK = {
    count: 10,
    lifeSeconds: 0.6,
    centerBackPx: 30,
    spreadDiameterPx: 120,
    bornRadiusPx: 10,
    dotRadiusMinPx: 2.8,
    dotRadiusMaxPx: 5.6,
    bornAlpha: 0.95,
    fadePower: 1.6,
    growthPower: 0.65,
} as const;

export interface IQuickFindSpark {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly alpha: number;
    readonly progress: number;
}

export interface IQuickFindRect {
    readonly halfWidth: number;
    readonly halfHeight: number;
    readonly radius: number;
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function quickFindRimRect(width: number, height: number, inset: number): IQuickFindRect {
    return roundedRectOf(width, height, inset, QUICK_FIND_CORNER_RADIUS_PX);
}

export function quickFindPerimeterLength(rect: IQuickFindRect): number {
    return roundedRectPerimeter(rect);
}

export function quickFindPerimeterPoint(arc: number, rect: IQuickFindRect): { x: number; y: number } {
    return roundedRectPointAt(arc, rect);
}

export function quickFindEdgeHeadAt(elapsed: number, rect: IQuickFindRect): number {
    const total = quickFindPerimeterLength(rect);
    if (!(total > 0)) return 0;
    const seconds = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
    const phase = (seconds / QUICK_FIND_IDLE.edgeCycleSeconds) % 1;
    return phase * total;
}

export function quickFindEdgeAlphaAt(t: number): number {
    const k = clamp01(t);
    return Math.pow(1 - k, 1.35);
}

export function quickFindEdgeCapPath(
    head: number,
    width: number,
    rect: IQuickFindRect,
): readonly { x: number; y: number }[] {
    return roundedRectCapPath(head, width, rect, QUICK_FIND_IDLE.edgeHeadRadiusPx);
}

export function quickFindSheenProgressAt(elapsed: number): number {
    const sweep = QUICK_FIND_IDLE.sheenSweepSeconds;
    const cycle = sweep + QUICK_FIND_IDLE.sheenRestSeconds;
    if (!(cycle > 0) || !Number.isFinite(elapsed) || elapsed < 0) return -1;
    const local = elapsed % cycle;
    if (local >= sweep) return -1;
    return local / sweep;
}

export function quickFindSheenCenterX(progress: number, rect: IQuickFindRect, bandWidth: number): number {
    const band = Number.isFinite(bandWidth) && bandWidth > 0 ? bandWidth : 1;
    const p = clamp01(progress);
    const from = -rect.halfWidth - band / 2;
    const to = rect.halfWidth + band / 2;
    return from + (to - from) * p;
}

export function quickFindSheenAlphaAt(progress: number): number {
    if (!(progress >= 0)) return 0;
    const p = clamp01(progress);
    const fade = 0.18;
    return Math.min(clamp01(p / fade), clamp01((1 - p) / fade));
}

export function quickFindSheenBandAlphaAt(u: number): number {
    return Math.sin(Math.PI * clamp01(u));
}

export function quickFindRectHalfHeight(x: number, rect: IQuickFindRect): number {
    return roundedRectHalfHeightAt(x, rect);
}

export function quickFindSparkAt(
    index: number,
    elapsed: number,
    rect: IQuickFindRect,
): IQuickFindSpark | null {
    const { count, lifeSeconds, centerBackPx, spreadDiameterPx, bornRadiusPx,
        dotRadiusMinPx, dotRadiusMaxPx, bornAlpha, fadePower, growthPower } = QUICK_FIND_SPARK;
    if (!Number.isFinite(index) || !Number.isFinite(elapsed)) return null;
    if (!(count > 0) || !(lifeSeconds > 0)) return null;
    const slot = ((Math.floor(index) % count) + count) % count;

    const age = modulo(elapsed + (slot / count) * lifeSeconds, lifeSeconds);
    const progress = clamp01(age / lifeSeconds);

    const bornAt = elapsed - age;
    const cycle = QUICK_FIND_IDLE.edgeCycleSeconds;
    const safeBorn = bornAt < 0 ? bornAt + Math.ceil(-bornAt / cycle) * cycle : bornAt;
    const center = quickFindPerimeterPoint(quickFindEdgeHeadAt(safeBorn, rect) - centerBackPx, rect);

    const angle = sparkNoise(slot, 11) * Math.PI * 2;
    const reach = spreadDiameterPx * 0.5 * (0.72 + 0.28 * sparkNoise(slot, 13));
    const bornRadius = bornRadiusPx * (0.25 + 0.75 * sparkNoise(slot, 17));
    const dotRadius = dotRadiusMinPx + (dotRadiusMaxPx - dotRadiusMinPx) * sparkNoise(slot, 19);

    const distance = bornRadius + (reach - bornRadius) * Math.pow(progress, growthPower);
    return {
        x: center.x + Math.cos(angle) * distance,
        y: center.y + Math.sin(angle) * distance,
        radius: dotRadius * (1 - 0.4 * progress),
        alpha: bornAlpha * Math.pow(1 - progress, fadePower),
        progress,
    };
}

function modulo(value: number, period: number): number {
    if (!(period > 0) || !Number.isFinite(value)) return 0;
    return ((value % period) + period) % period;
}

function sparkNoise(slot: number, salt: number): number {
    let h = Math.imul(slot + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
    h = (h ^ (h >>> 15)) | 0;
    h = Math.imul(h, 0x2545f491);
    h = (h ^ (h >>> 13)) | 0;
    return (h >>> 0) / 4294967296;
}
