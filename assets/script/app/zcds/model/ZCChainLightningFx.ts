import { ZC_EFFECT_BEHAVIOR_KEYS, ZC_EFFECT_PATHS, zcEffectPathsForBehavior } from './ZCEffectCatalog';
import { ZC_EFFECT_TUNING } from './ZCEffectTuning';

export const ZC_CHAIN_BEHAVIOR_KEY = ZC_EFFECT_BEHAVIOR_KEYS.chainDamage;

export const ZC_CHAIN_EFFECT_PREFAB_PATH = ZC_EFFECT_PATHS.chainArc;

export const ZC_CHAIN_EFFECT_SECONDS = ZC_EFFECT_TUNING.chainSeconds;

const ZC_CHAIN_FADE_STEP = ZC_EFFECT_TUNING.chainFadeStep;

export const ZC_CHAIN_FADE_FLOOR = ZC_EFFECT_TUNING.chainFadeFloor;

export const ZC_CHAIN_SCREEN_PER_WORLD = 2.5625;

export const ZC_CHAIN_SEGMENT_SCREEN_LENGTH = 186.666;

export const ZC_CHAIN_SEGMENT_LEADING_GAP_SCREEN_LENGTH = 1;

export const ZC_CHAIN_SEGMENT_VISIBLE_SCREEN_LENGTH
    = ZC_CHAIN_SEGMENT_SCREEN_LENGTH - ZC_CHAIN_SEGMENT_LEADING_GAP_SCREEN_LENGTH;

const ZC_CHAIN_SEGMENT_OVERLAP_SCREEN_LENGTH = 2;

export const ZC_CHAIN_SEGMENT_WORLD_LENGTH
    = ZC_CHAIN_SEGMENT_SCREEN_LENGTH / ZC_CHAIN_SCREEN_PER_WORLD;

export const ZC_CHAIN_SEGMENT_LEADING_GAP_WORLD_LENGTH
    = ZC_CHAIN_SEGMENT_LEADING_GAP_SCREEN_LENGTH / ZC_CHAIN_SCREEN_PER_WORLD;

export const ZC_CHAIN_SEGMENT_COVER_WORLD_LENGTH
    = (ZC_CHAIN_SEGMENT_VISIBLE_SCREEN_LENGTH - ZC_CHAIN_SEGMENT_OVERLAP_SCREEN_LENGTH)
        / ZC_CHAIN_SCREEN_PER_WORLD;

export const ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES = -90;

export interface ZCChainArcPieceLayout {

    readonly count: number;

    readonly stepX: number;
    readonly stepY: number;

    readonly offsetX: number;
    readonly offsetY: number;

    readonly stretch: number;

    readonly angleDegrees: number;
}

export function zcChainArcPieceLayout(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    fallbackRadians = 0,
    pieceCount?: number,
): ZCChainArcPieceLayout {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const span = Math.hypot(dx, dy);

    const dirX = span > 1e-6 ? dx / span : Math.cos(fallbackRadians);
    const dirY = span > 1e-6 ? dy / span : Math.sin(fallbackRadians);
    const count = Math.max(
        1,
        Math.round(pieceCount ?? Math.ceil(span / ZC_CHAIN_SEGMENT_WORLD_LENGTH - 1e-6)),
    );
    const step = span / count;
    return {
        count,
        stepX: dirX * step,
        stepY: dirY * step,
        offsetX: -dirX * ZC_CHAIN_SEGMENT_LEADING_GAP_WORLD_LENGTH,
        offsetY: -dirY * ZC_CHAIN_SEGMENT_LEADING_GAP_WORLD_LENGTH,
        stretch: step > 1e-6 ? step / ZC_CHAIN_SEGMENT_COVER_WORLD_LENGTH : 1,
        angleDegrees: Math.atan2(dirY, dirX) * 180 / Math.PI + ZC_CHAIN_SEGMENT_ANGLE_OFFSET_DEGREES,
    };
}

export function zcChainEffectAlpha(index: number): number {
    if (!(index > 0)) return 1;
    return Math.max(ZC_CHAIN_FADE_FLOOR, 1 - ZC_CHAIN_FADE_STEP * index);
}

export function zcChainLightningEffectPaths(behaviorKey: string | null | undefined): readonly string[] {
    return behaviorKey === ZC_CHAIN_BEHAVIOR_KEY ? zcEffectPathsForBehavior(behaviorKey) : [];
}
