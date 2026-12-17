import { easing } from 'cc';
import { ZC_SKILL_ANNOUNCE_SECONDS } from '../model/ZCBattlePresentationQueue';

export interface IZCSpriteFrameSizeLike {
    readonly originalSize?: { readonly width: number; readonly height: number } | null;
    readonly rect?: { readonly width: number; readonly height: number } | null;
}

export interface IZCSkillAnnounceSkeletonLike {
    getRuntimeData?(ignore?: boolean): unknown;
}

export const ZC_SKILL_ANNOUNCE_ART_HEIGHT = 165;

export const ZC_SKILL_ANNOUNCE_NAME_SIZE = 30;

export const ZC_SKILL_ANNOUNCE_NAME_GAP = 6;

export const ZC_SKILL_ANNOUNCE_OUTLINE_WIDTH = 2;

export const ZC_SKILL_ANNOUNCE_POP_FROM = 0.72;

const ZC_SKILL_ANNOUNCE_POP_RATIO = 0.14;

export const ZC_SKILL_ANNOUNCE_FADE_RATIO = 0.28;

export const ZC_SKILL_ANNOUNCE_SPINE_SCALE = 1.35;

export const ZC_SKILL_ANNOUNCE_FALLBACK_SECONDS = ZC_SKILL_ANNOUNCE_SECONDS;

export const ZC_SKILL_ANNOUNCE_BLOCK_HEIGHT = ZC_SKILL_ANNOUNCE_ART_HEIGHT
    + ZC_SKILL_ANNOUNCE_NAME_GAP
    + ZC_SKILL_ANNOUNCE_NAME_SIZE + ZC_SKILL_ANNOUNCE_OUTLINE_WIDTH * 2;

export const ZC_SKILL_ANNOUNCE_STACK_GAP = 3;

export const ZC_SKILL_ANNOUNCE_STACK_MAX = 3;

export const ZC_SKILL_ANNOUNCE_STACK_FALLBACK_TOP_Y = 360;

export const ZC_SKILL_ANNOUNCE_STACK_FALLBACK_X = 178;

export function zcSkillAnnounceSlotCenterY(anchorTopY: number, slot: number): number {
    const step = ZC_SKILL_ANNOUNCE_BLOCK_HEIGHT + ZC_SKILL_ANNOUNCE_STACK_GAP;
    return anchorTopY - (ZC_SKILL_ANNOUNCE_BLOCK_HEIGHT / 2) - Math.max(0, slot) * step;
}

function clamp01(value: number): number {
    if (!(value > 0)) return 0;
    return value >= 1 ? 1 : value;
}

export function zcSkillAnnouncePopScale(progress: number): number {
    const k = clamp01(progress / ZC_SKILL_ANNOUNCE_POP_RATIO);
    const eased = easing.cubicOut(k);
    return ZC_SKILL_ANNOUNCE_POP_FROM + (1 - ZC_SKILL_ANNOUNCE_POP_FROM) * eased;
}

export function zcSkillAnnounceOpacity(progress: number): number {
    const fadeStart = 1 - ZC_SKILL_ANNOUNCE_FADE_RATIO;
    const fadeIn = clamp01(progress / ZC_SKILL_ANNOUNCE_POP_RATIO);
    const fadeOut = clamp01((progress - fadeStart) / ZC_SKILL_ANNOUNCE_FADE_RATIO);
    return Math.max(0, Math.min(fadeIn, 1 - fadeOut));
}

export function zcSkillAnnounceProgress(now: number, startedAt: number, durationSeconds: number): number {
    const duration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : ZC_SKILL_ANNOUNCE_FALLBACK_SECONDS;
    const elapsed = now - startedAt;
    if (!(elapsed > 0)) return 0;
    return elapsed >= duration ? 1 : elapsed / duration;
}

export function zcSkillAnnounceArtWidth(
    frame: IZCSpriteFrameSizeLike | null | undefined,
    targetHeight = ZC_SKILL_ANNOUNCE_ART_HEIGHT,
): number {
    const baseHeight = Number.isFinite(targetHeight) && targetHeight > 0 ? targetHeight : ZC_SKILL_ANNOUNCE_ART_HEIGHT;
    if (!frame) return baseHeight;
    const size = frame.originalSize ?? frame.rect;
    const height = size && size.height > 0 ? size.height : 0;
    const width = size && size.width > 0 ? size.width : 0;
    if (!height || !width) return baseHeight;
    return baseHeight * (width / height);
}

export function zcSkillAnnounceAnimationOf(data: IZCSkillAnnounceSkeletonLike | null | undefined): string {
    if (!data || typeof data.getRuntimeData !== 'function') return '';
    try {
        const runtime = data.getRuntimeData(true) as { animations?: readonly { name?: string }[] } | null;
        const name = runtime?.animations?.[0]?.name;
        return typeof name === 'string' ? name : '';
    } catch {
        return '';
    }
}

export function zcSkillAnnounceGlowScale(
    data: IZCSkillAnnounceSkeletonLike | null | undefined,
    targetHeight = ZC_SKILL_ANNOUNCE_ART_HEIGHT,
): number {
    if (!data || typeof data.getRuntimeData !== 'function') return 1;
    const baseHeight = Number.isFinite(targetHeight) && targetHeight > 0 ? targetHeight : ZC_SKILL_ANNOUNCE_ART_HEIGHT;
    let canvasHeight = 0;
    try {
        const runtime = data.getRuntimeData(true) as { height?: number } | null;
        canvasHeight = typeof runtime?.height === 'number' ? runtime.height : 0;
    } catch {
        canvasHeight = 0;
    }
    if (!(canvasHeight > 0)) return 1;
    return baseHeight * ZC_SKILL_ANNOUNCE_SPINE_SCALE / canvasHeight;
}
