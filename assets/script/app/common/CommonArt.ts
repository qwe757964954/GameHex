import {
    COMMON_ART_ROOT,
    SEVEN_DAY_ART_ROOT,
    UI_PANEL_ART_ROOT,
} from '../ArtPaths';

export const COMMON_SPRITE_TYPE = {
    SIMPLE: 0,
    SLICED: 1,
} as const;

export const COMMON_TINT = {
    NORMAL: [255, 255, 255] as readonly [number, number, number],
    GRAY: [132, 132, 132] as readonly [number, number, number],
} as const;

export const COMMON_SHARED_ART = {
    closeBtn: { root: COMMON_ART_ROOT, name: 'ui/close/btn_close_red' },
    checkMark: { root: SEVEN_DAY_ART_ROOT, name: 'sd_check' },
    redDot: { root: COMMON_ART_ROOT, name: 'cm_red_dot' },
    redDotNum: { root: COMMON_ART_ROOT, name: 'cm_red_dot_num' },
    panelBg: { root: UI_PANEL_ART_ROOT, name: 'bg' },
    panelTitle: { root: UI_PANEL_ART_ROOT, name: 'title' },
    panelTitleBrown: { root: UI_PANEL_ART_ROOT, name: 'title' },
} as const;