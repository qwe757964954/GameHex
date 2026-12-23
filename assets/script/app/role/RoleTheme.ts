import { Color } from 'cc';

export const ROLE_THEME_COLORS = Object.freeze({
    white: Object.freeze(new Color(255, 255, 255, 255)),
    costEnough: Object.freeze(new Color(81, 209, 115)),
    costLack: Object.freeze(new Color(255, 80, 84)),
    talentNode: Object.freeze({
        locked: Object.freeze(new Color(128, 128, 128)),
        unlocked: Object.freeze(new Color(255, 255, 255)),
        current: Object.freeze(new Color(255, 255, 255)),
    }),
    bagTabIdle: Object.freeze(new Color(255, 255, 255, 255)),
    bagTabSelected: Object.freeze(new Color(255, 255, 255, 255)),
    bagTabOutline: Object.freeze(new Color(0, 0, 0, 255)),
    gemLockedTint: Object.freeze(new Color(255, 210, 120, 255)),
    gemSocketViewedBg: Object.freeze(new Color(255, 242, 220, 255)),
    equipCream: Object.freeze(new Color(255, 248, 232, 255)),
    equipInk: Object.freeze(new Color(74, 46, 26, 255)),
    equipChipPart: Object.freeze(new Color(235, 207, 162, 255)),
    equipChipGreen: Object.freeze(new Color(179, 213, 142, 255)),
    equipChipGray: Object.freeze(new Color(183, 176, 163, 255)),
} as const);

export const ROLE_EQUIP_QUALITY_COLORS: Readonly<Record<number, Color>> = Object.freeze({
    1: Object.freeze(new Color(183, 176, 163, 255)),
    2: Object.freeze(new Color(110, 198, 108, 255)),
    3: Object.freeze(new Color(111, 168, 214, 255)),
    4: Object.freeze(new Color(185, 137, 201, 255)),
    5: Object.freeze(new Color(230, 161, 92, 255)),
    6: Object.freeze(new Color(217, 122, 108, 255)),
    7: Object.freeze(new Color(217, 180, 94, 255)),
});

export const ROLE_STAT_TONE_COLORS = Object.freeze({
    normal: Object.freeze(new Color(78, 51, 32, 255)),
    attack: Object.freeze(new Color(224, 134, 36, 255)),
    life: Object.freeze(new Color(58, 158, 71, 255)),
    defense: Object.freeze(new Color(77, 143, 176, 255)),
    gem: Object.freeze(new Color(140, 93, 158, 255)),
    muted: Object.freeze(new Color(122, 104, 88, 255)),
} as const);

export const ROLE_SKIN_THEME_COLORS = Object.freeze({
    white: Object.freeze(new Color(255, 255, 255, 255)),
    actionOutlineEquipped: Object.freeze(new Color(22, 74, 18, 255)),
    actionOutlineIdle: Object.freeze(new Color(96, 54, 10, 255)),
    actionDisabledTint: Object.freeze(new Color(150, 150, 150, 255)),
    cardEquipped: Object.freeze(new Color(124, 232, 84, 255)),
    cardOwned: Object.freeze(new Color(255, 236, 200, 255)),
    cardProgress: Object.freeze(new Color(198, 198, 206, 255)),
} as const);
