import { FRAME_ART_ROOT, spriteFramePath } from '../ArtPaths';

export const QUALITY_FRAME_ROOT = FRAME_ART_ROOT;

const QUALITY_FRAME_LEVELS = 4;

export const QUALITY_FRAME_NAMES: readonly string[] = Object.freeze([
    'common_img_pzk_01',
    'common_img_pzk_02',
    'common_img_pzk_03',
    'common_img_pzk_04',
]);

export function qualityFrameNameOfLevel(level: number): string {
    const safe = Number.isFinite(level) ? level : 1;
    return QUALITY_FRAME_NAMES[Math.min(QUALITY_FRAME_LEVELS, Math.max(1, Math.floor(safe))) - 1];
}

export function qualityFrameLevel(quality: number): number {
    const raw = Math.floor(quality) - 1;
    return Math.min(QUALITY_FRAME_LEVELS, Math.max(1, raw > 0 ? raw : 1));
}

export function qualityFrameName(quality: number): string {
    return qualityFrameNameOfLevel(qualityFrameLevel(quality));
}

export function qualityFramePath(quality: number): string {
    return spriteFramePath(QUALITY_FRAME_ROOT, qualityFrameName(quality));
}
