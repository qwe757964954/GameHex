export const ART_ROOT = 'image';
export const MAIN_ART_ROOT = `${ART_ROOT}/main`;
export const MAIN_HUD_ART_ROOT = `${MAIN_ART_ROOT}/hud`;
export const MAIN_CHEST_ART_ROOT = `${MAIN_ART_ROOT}/chest`;
export const ROLE_ART_ROOT = `${ART_ROOT}/role`;
export const HANG_ART_ROOT = `${ART_ROOT}/hang`;
export const CHAT_ART_ROOT = `${ART_ROOT}/chat`;
export const LEAGUE_ART_ROOT = `${ART_ROOT}/league`;
export const FRIEND_ART_ROOT = `${ART_ROOT}/friend`;
export const ACTIVITY_ART_ROOT = `${ART_ROOT}/activity`;
export const SEVEN_DAY_ART_ROOT = `${ART_ROOT}/sevenDay`;
export const MAIN_ICON_ART_ROOT = `icons/main`;
export const MAIN_CITY_ART_ROOT = `${MAIN_ART_ROOT}/city`;
export const RESOURCE_ICON_ART_ROOT = `icons/resource`;
export const COMMON_ICON_ART_ROOT = `icons/common`;
export const EQUIP_ICON_ART_ROOT = `icons/equip`;
export const CARD_ART_ROOT = `${ART_ROOT}/card`;
export const CARD_DETAIL_ART_ROOT = `${ART_ROOT}/carddetail`;
export const ICON_ART_ROOT = `icons/card`;
export const SKILL_ICON_ART_ROOT = `icons/skillArt`;
export const FRAME_ART_ROOT = `${ART_ROOT}/frame`;
export const COMMON_ART_ROOT = `${ART_ROOT}/common`;
export const COMMON_UI_ART_ROOT = `${COMMON_ART_ROOT}/ui`;
export const UI_BUTTON_ART_ROOT = `${COMMON_UI_ART_ROOT}/button`;
export const UI_PANEL_ART_ROOT = `${COMMON_UI_ART_ROOT}/panel`;
export const TABBAR_ART_ROOT = `${ART_ROOT}/tabbar`;
export const SHOW_REWARD_ART_ROOT = `${ART_ROOT}/showReward`;
export const MATCH_ART_ROOT = `${ART_ROOT}/matching`;

export const MATCH_SLOT_BARS: readonly string[] = Object.freeze(['zdpp_dik_01', 'zdpp_dik_02', 'zdpp_dik_03', 'zdpp_dik_04']);
export const MATCH_SLOT_PILLS: readonly string[] = Object.freeze(['frame_01', 'frame_02', 'frame_03', 'frame_04']);
export const MATCH_SEARCH_BARS: readonly string[] = Object.freeze(['search_bar_01', 'search_bar_02', 'search_bar_03', 'search_bar_04']);

export const MATCH_SLOT_TINTS = [
    [44, 76, 132],
    [122, 40, 40],
    [105, 82, 167],
    [132, 74, 18],
] as const;

export const MATCH_CARD_FRAME_ART: Readonly<Record<'gold' | 'purple' | 'blue' | 'green', string>> = Object.freeze({
    gold: 'card_frame_gold',
    purple: 'card_frame_purple',
    blue: 'card_frame_blue',
    green: 'card_frame_green',
});

export const CARD_ROLE_ICON_BY_CLASS: Readonly<Record<string, string>> = Object.freeze({
    archer: 'yx_zhiye_ss',
    warrior: 'yx_zhiye_zs',
    mage: 'yx_zhiye_fs',
    tank: 'yx_zhiye_tk',
});

export const ARTIFACT_ART_ROOT = `${ART_ROOT}/artifact`;
export const MAP_RESOURCE_ART_ROOT = `${ART_ROOT}/map-resource`;
export const SPAWN_REGION_ART_ROOT = `${ART_ROOT}/spawn-region`;
export const HEAD_ART_ROOT = `icons/head`;
export const CARD_HEAD_ART_ROOT = `icons/cardHead`;
export const ACTIVITY_ICON_ART_ROOT = `${ART_ROOT}/activityIcon`;

export const ICON_PACKAGE_ART_ROOT: Readonly<Record<string, string>> = Object.freeze({
    '图标_兵种_头像': CARD_HEAD_ART_ROOT,
    '图标_武将': HEAD_ART_ROOT,
    '图标': HEAD_ART_ROOT,
    '图标_主界面': ACTIVITY_ICON_ART_ROOT,
});

export const BUILDING_ART_ROOT = `${ART_ROOT}/buildings`;
export const TERRITORY_BUILDING_ART_ROOT = `${ART_ROOT}/territory/buildings`;
export const TERRITORY_ART_ROOT = `${ART_ROOT}/territory`;
export const TERRITORY_SEA_ART_ROOT = `${TERRITORY_ART_ROOT}/sea`;
export const TERRITORY_CHEST_ART_ROOT = `${ART_ROOT}/territory/chest`;
export const TERRITORY_CHEST_OPEN_ART_ROOT = `${ART_ROOT}/territory/chest_open`;
export const TERRITORY_CHEST_OPEN_BG_ART_ROOT = ART_ROOT;

export const TERRITORY_CHEST_OPEN_ARTS = {
    bg: 'bg_chest_open',
    chest: 'chest_open_chest',
    band: 'chest_open_card_band',
    frameOrange: 'chest_open_card_01',
    framePurple: 'chest_open_card_02',
    frameGreen: 'chest_open_card_03',
    frameBlue: 'chest_open_card_04',
} as const;

export const HERO_OBTAIN_ART_ROOT = `${ART_ROOT}/hero_obtain`;
export const HERO_OBTAIN_BG_ART_ROOT = ART_ROOT;

export const HERO_OBTAIN_ARTS = {
    bg: 'bg_hero_obtain',
    rays: 'hdyx_guang',
    title: 'hdyx_title',
    plate: 'hdyx_xxk_di',
    shard: 'hdyx_icon_suipian',
    barBg: 'hdyx_progress_bg',
    barFill: 'hdyx_progress_01',
} as const;

export function heroObtainArtPathOf(name: typeof HERO_OBTAIN_ARTS[keyof typeof HERO_OBTAIN_ARTS]): string {
    return name === HERO_OBTAIN_ARTS.bg
        ? `${HERO_OBTAIN_BG_ART_ROOT}/${name}`
        : `${HERO_OBTAIN_ART_ROOT}/${name}`;
}

export const TERRITORY_CLOUD_ART_ROOT = `${ART_ROOT}/territory/cloud`;
export const TERRITORY_RANDOM_GAIN_READOUT_ART = 'icons/item/种族经验球_随机';

export const TERRITORY_CARD_FRAGMENT_FX_ARTS: readonly string[] = Object.freeze([
    'icons/item/卡牌碎片_绿色',
    'icons/item/卡牌碎片_蓝色',
    'icons/item/卡牌碎片_紫色',
    'icons/item/卡牌碎片_金色',
]);

export const HEX_GROUND_GLOW_ART_ROOT = `${ART_ROOT}/effects/hex_ground_glow`;
export const HEX_FLIP_PULSE_ART_ROOT = `${ART_ROOT}/effects/hex_pulse_seq`;
export const MOWER_SMOKE_ART_ROOT = `${ART_ROOT}/effects/fx_smoke_wheel`;
export const TERRITORY_MOWER_SMOKE_ART_ROOT = `${ART_ROOT}/territory/mower_smoke`;
export const ARTIFACT_CLAIM_BURST_ART_ROOT = `${ART_ROOT}/effects/artifact_claim_burst`;
export const ARTIFACT_FLY_FX_ART_ROOT = `${ART_ROOT}/effects/artifact_fly_fx`;
export const MONTHCARD_ART_ROOT = `${ART_ROOT}/monthcard`;
export const GAMEUI_ART_ROOT = `${ART_ROOT}/gameui`;
export const NEUTRAL_RESOURCE_UNKNOWN_ICON_NAME = 'whh';
export const GAME_RANK_ART_ROOT = `${ART_ROOT}/GameRank`;
export const DECOR_ART_ROOT = `${ART_ROOT}/decor`;

export function spriteFramePath(root: string, name: string): string {
    return `${root}/${name}/spriteFrame`;
}

export function decorFramePath(art: string): string {
    return `${art}/spriteFrame`;
}

export function spriteFramePathOf(artPath: string): string {
    return artPath.endsWith('/spriteFrame') ? artPath : `${artPath}/spriteFrame`;
}

export function artKey(root: string, name: string): string {
    return `${root}/${name}`;
}
