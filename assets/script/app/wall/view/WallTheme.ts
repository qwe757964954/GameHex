import { Color } from 'cc';

export const WALL_THEME = Object.freeze({
    stageDefault: Object.freeze(new Color(255, 255, 255, 255)),
    stageLava: Object.freeze(new Color(255, 224, 202, 255)),
    stageIce: Object.freeze(new Color(208, 240, 255, 255)),
    nameplateOwned: Object.freeze(new Color(252, 211, 77, 255)),
    nameplateLocked: Object.freeze(new Color(186, 230, 253, 255)),
    costOk: Object.freeze(new Color(255, 255, 255, 255)),
    costShort: Object.freeze(new Color(255, 77, 79, 255)),
    skillIconUnlocked: Object.freeze(new Color(255, 255, 255, 255)),
    skillIconLocked: Object.freeze(new Color(224, 228, 238, 255)),
    skillBadgeUnlocked: Object.freeze(new Color(74, 222, 128, 255)),
    skillBadgeLocked: Object.freeze(new Color(251, 146, 60, 255)),
    cardBadgeEquipped: Object.freeze(new Color(74, 222, 128, 255)),
    cardBadgeActivate: Object.freeze(new Color(245, 158, 11, 255)),
    cardBadgeTextDark: Object.freeze(new Color(20, 24, 34, 255)),
    cardTitleSelected: Object.freeze(new Color(255, 255, 255, 255)),
    cardTitleNormal: Object.freeze(new Color(218, 224, 236, 255)),
});
