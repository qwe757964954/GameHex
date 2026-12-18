import { Color } from 'cc';
import { RecruitItemTone } from './TowerRecruitModel';

export const TOWER_RECRUIT_COLORS = Object.freeze({
    progressReady: Object.freeze(new Color(86, 224, 78, 255)),
    progressDefault: Object.freeze(new Color(74, 184, 246, 255)),
    tagOnField: Object.freeze(new Color(214, 58, 52, 255)),
    tagActivate: Object.freeze(new Color(188, 72, 46, 255)),
    skillLocked: Object.freeze(new Color(214, 198, 172, 255)),
    skillActive: Object.freeze(new Color(126, 244, 118, 255)),
    hintReady: Object.freeze(new Color(240, 255, 224, 255)),
    hintDefault: Object.freeze(new Color(236, 212, 178, 255)),
    qualityUncommon: Object.freeze(new Color(52, 168, 92, 255)),
    qualityRare: Object.freeze(new Color(62, 144, 228, 255)),
    qualityEpic: Object.freeze(new Color(156, 82, 218, 255)),
    qualityLegend: Object.freeze(new Color(224, 138, 38, 255)),
    qualityMythic: Object.freeze(new Color(218, 66, 62, 255)),
});

export const TOWER_FORMATION_COLORS = Object.freeze({
    skillLocked: Object.freeze(new Color(206, 216, 232, 255)),
    skillUnlocked: Object.freeze(new Color(126, 244, 118, 255)),
    deployedGreen: Object.freeze(new Color(81, 224, 108, 255)),
    pieceShort: Object.freeze(new Color(255, 76, 76, 255)),
    qualityFine: Object.freeze(new Color(82, 184, 255, 255)),
    qualityGood: Object.freeze(new Color(104, 232, 100, 255)),
    qualityEpic: Object.freeze(new Color(200, 123, 255, 255)),
    qualityLegend: Object.freeze(new Color(255, 168, 38, 255)),
    qualityMythic: Object.freeze(new Color(255, 89, 89, 255)),
});

/** 仅收运行时动态切色的值；标题/正文等静态字色写在 GrowthPopup 各 Label 上，塔名按品质取色。 */
export const TOWER_GROWTH_COLORS = Object.freeze({
    tabSelected: Object.freeze(new Color(84, 42, 0, 255)),
    tabUnselected: Object.freeze(new Color(145, 148, 170, 255)),
    countShort: Object.freeze(new Color(255, 80, 84, 255)),
    countEnough: Object.freeze(new Color(81, 209, 115, 255)),
    qualityFine: Object.freeze(new Color(82, 172, 255, 255)),
    qualityGood: Object.freeze(new Color(132, 218, 38, 255)),
    qualityEpic: Object.freeze(new Color(208, 112, 244, 255)),
    qualityLegend: Object.freeze(new Color(255, 189, 13, 255)),
});

/** 升品/升级弹窗塔名字色：精良蓝、优秀绿、史诗紫、传说/绝世金，与品质框分档一致。 */
export function towerGrowthQualityColor(quality: number): Readonly<Color> {
    if (quality >= 5) return TOWER_GROWTH_COLORS.qualityLegend;
    if (quality === 4) return TOWER_GROWTH_COLORS.qualityEpic;
    if (quality === 3) return TOWER_GROWTH_COLORS.qualityGood;
    return TOWER_GROWTH_COLORS.qualityFine;
}

export function towerQualityColor(quality: number): Readonly<Color> {
    switch (quality) {
        case 2:
            return TOWER_RECRUIT_COLORS.qualityUncommon;
        case 3:
            return TOWER_RECRUIT_COLORS.qualityRare;
        case 4:
            return TOWER_RECRUIT_COLORS.qualityEpic;
        case 5:
            return TOWER_RECRUIT_COLORS.qualityLegend;
        case 6:
            return TOWER_RECRUIT_COLORS.qualityMythic;
        default:
            return TOWER_RECRUIT_COLORS.qualityUncommon;
    }
}

export const TOWER_MODAL_TONES: Readonly<Record<RecruitItemTone, {
    readonly row: Readonly<Color>;
    readonly card: Readonly<Color>;
    readonly puzzle: Readonly<Color>;
}>> = Object.freeze({
    [RecruitItemTone.Gold]: Object.freeze({
        row: Object.freeze(new Color(238, 186, 62, 255)),
        card: Object.freeze(new Color(224, 168, 54, 255)),
        puzzle: Object.freeze(new Color(246, 206, 86, 255)),
    }),
    [RecruitItemTone.Blueprint]: Object.freeze({
        row: Object.freeze(new Color(70, 152, 224, 255)),
        card: Object.freeze(new Color(62, 134, 204, 255)),
        puzzle: Object.freeze(new Color(98, 178, 242, 255)),
    }),
    [RecruitItemTone.Gray]: Object.freeze({
        row: Object.freeze(new Color(146, 136, 126, 255)),
        card: Object.freeze(new Color(128, 120, 112, 255)),
        puzzle: Object.freeze(new Color(168, 158, 146, 255)),
    }),
    [RecruitItemTone.Green]: Object.freeze({
        row: Object.freeze(new Color(88, 178, 86, 255)),
        card: Object.freeze(new Color(68, 158, 76, 255)),
        puzzle: Object.freeze(new Color(114, 208, 102, 255)),
    }),
    [RecruitItemTone.Purple]: Object.freeze({
        row: Object.freeze(new Color(158, 84, 204, 255)),
        card: Object.freeze(new Color(138, 68, 186, 255)),
        puzzle: Object.freeze(new Color(184, 110, 228, 255)),
    }),
    [RecruitItemTone.Orange]: Object.freeze({
        row: Object.freeze(new Color(226, 136, 48, 255)),
        card: Object.freeze(new Color(214, 122, 38, 255)),
        puzzle: Object.freeze(new Color(242, 162, 72, 255)),
    }),
});

export function towerFormationQualityColor(quality: number): Readonly<Color> {
    switch (quality) {
        case 2:
            return TOWER_FORMATION_COLORS.qualityFine;
        case 3:
            return TOWER_FORMATION_COLORS.qualityGood;
        case 4:
            return TOWER_FORMATION_COLORS.qualityEpic;
        case 5:
            return TOWER_FORMATION_COLORS.qualityLegend;
        case 6:
            return TOWER_FORMATION_COLORS.qualityMythic;
        default:
            return TOWER_FORMATION_COLORS.qualityFine;
    }
}
