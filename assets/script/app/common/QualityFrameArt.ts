import { FRAME_ART_ROOT, spriteFramePath } from '../ArtPaths';

export const QUALITY_FRAME_ROOT = FRAME_ART_ROOT;

/** 品质颜色档（1 灰白 / 2 绿 / 3 蓝 / 4 紫 / 5 金 / 6 红 / 7 彩）。 */
export const QUALITY_FRAME_LEVELS = 7;

/** 蓝湖切图按颜色编号（01 金 / 02 紫 / 03 绿 / 04 蓝 / 05 灰白 / 06 红 / 07 彩），不是品质顺序。 */
const QUALITY_FRAME_NAME_BY_LEVEL: readonly string[] = Object.freeze([
    'common_img_pzk_05',
    'common_img_pzk_03',
    'common_img_pzk_04',
    'common_img_pzk_02',
    'common_img_pzk_01',
    'common_img_pzk_06',
    'common_img_pzk_07',
]);

/** 预加载与缓存值域：全部 7 张切图文件（按文件编号 01..07）。 */
export const QUALITY_FRAME_NAMES: readonly string[] = Object.freeze([
    'common_img_pzk_01',
    'common_img_pzk_02',
    'common_img_pzk_03',
    'common_img_pzk_04',
    'common_img_pzk_05',
    'common_img_pzk_06',
    'common_img_pzk_07',
]);

export function qualityFrameNameOfLevel(level: number): string {
    const safe = Number.isFinite(level) ? level : 1;
    const index = Math.min(QUALITY_FRAME_LEVELS, Math.max(1, Math.floor(safe))) - 1;
    return QUALITY_FRAME_NAME_BY_LEVEL[index];
}

export function qualityFrameLevel(quality: number): number {
    const n = Number.isFinite(quality) ? Math.floor(quality) : 1;
    return Math.min(QUALITY_FRAME_LEVELS, Math.max(1, n));
}

export function qualityFrameName(quality: number): string {
    return qualityFrameNameOfLevel(qualityFrameLevel(quality));
}

export function qualityFramePath(quality: number): string {
    return spriteFramePath(QUALITY_FRAME_ROOT, qualityFrameName(quality));
}