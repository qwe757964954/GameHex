import {
    COMMON_ART_ROOT,
    FRIEND_ART_ROOT,
    HANG_ART_ROOT as ART_HANG_ROOT,
    RESOURCE_ICON_ART_ROOT as ART_RESOURCE_ICON_ROOT,
    spriteFramePath,
} from '../ArtPaths';
import { COMMON_SHARED_ART, COMMON_SPRITE_TYPE } from '../common/CommonArt';

export const HJ_ART_ROOT = ART_HANG_ROOT;

export const HJ_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    ad: 'hj_ad',

    gearIcon: 'hj_gear_icon',

    tagMax: 'hj_tag_max',
});

export type HangArtKey = keyof typeof HJ_ART_NAMES;

export const HJ_SPRITE_SIMPLE = COMMON_SPRITE_TYPE.SIMPLE;

export function hjArtPath(key: HangArtKey): string {
    return spriteFramePath(HJ_ART_ROOT, HJ_ART_NAMES[key]);
}

export function hjArtRef(key: HangArtKey): { root: string; name: string } {
    return { root: HJ_ART_ROOT, name: HJ_ART_NAMES[key] };
}

export const HJ_SHARED_PANEL_BG = { root: COMMON_ART_ROOT, name: 'ui/panel/cu_panel_window_01_9gong' } as const;

export const HJ_SHARED_PANEL_TITLE = COMMON_SHARED_ART.panelTitleBrown;

export const HJ_SHARED_BTN_SWEEP = { root: COMMON_ART_ROOT, name: 'ui/button/cu_ty_btn23' } as const;

export const HJ_SHARED_BTN_GOLD = { root: COMMON_ART_ROOT, name: 'ui/button/cu_ty_btn06' } as const;

export const HJ_SHARED_BTN_DARK = { root: FRIEND_ART_ROOT, name: 'fd_btn_dark' } as const;

export const HJ_SHARED_CLOSE = { root: COMMON_ART_ROOT, name: 'ui/close/cu_btn_close_01' } as const;

export const HJ_SHARED_RED_DOT = COMMON_SHARED_ART.redDot;

export const HJ_SHARED_RED_DOT_NUM = COMMON_SHARED_ART.redDotNum;

export const HJ_SHARED_RED_DOT_NEW = COMMON_SHARED_ART.redDotNew;

export function hjSharedPath(ref: { root: string; name: string }): string {
    return spriteFramePath(ref.root, ref.name);
}

export const HJ_RESOURCE_ICON_ROOT = ART_RESOURCE_ICON_ROOT;

export const HJ_COST_ICON_NAME = '图标_体力';

export const HJ_COST_ICON_PATH = spriteFramePath(HJ_RESOURCE_ICON_ROOT, HJ_COST_ICON_NAME);

export {
    QUALITY_FRAME_ROOT,
    QUALITY_FRAME_NAMES,
    qualityFrameLevel,
    qualityFrameName,
    qualityFramePath,
} from '../common/QualityFrameArt';
