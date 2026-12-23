import {
    COMMON_ART_ROOT,
    LEAGUE_ART_ROOT,
    MAIN_ICON_ART_ROOT,
    RESOURCE_ICON_ART_ROOT,
} from '../ArtPaths';
import { COMMON_SHARED_ART, COMMON_SPRITE_TYPE } from '../common/CommonArt';
import { resolveRewardIconRef } from '../common/RewardIcon';
import { rewardGoodsOf, type IResGoodsInfo as IActivityGoodsInfo } from '../common/ResTypes';
import { LeagueButtonColor, LeagueTaskBoxState } from './LeagueTable';

export { LeagueButtonColor };

const BANNER_COLORS = [
    { name: '绿', art: 'img_Qizhi_06' },
    { name: '蓝', art: 'img_Qizhi_11' },
    { name: '紫', art: 'img_Qizhi_07' },
    { name: '红', art: 'img_Qizhi_08' },
    { name: '橙', art: 'img_Qizhi_09' },
    { name: '黄', art: 'img_Qizhi_05' },
    { name: '金', art: 'img_Qizhi_10' },
    { name: '青', art: 'img_Qizhi_04' },
] as const;

const HALL_TAB_ARTS = [
    { up: 'lM_icon_xiangqing_1', down: 'lM_icon_xiangqing' },
    { up: 'lM_icon_dongtai_1', down: 'lM_icon_dongtai' },
    { up: 'lM_icon_QFlianmeng_1', down: 'lM_icon_QFlianmeng' },
] as const;

const EMBLEM_ARTS = [
    'league_entry_emblem_01_cactus',
    'league_entry_emblem_02_sprout',
    'league_entry_emblem_03_nut',
    'league_entry_emblem_04_sunflower',
    'league_entry_emblem_05_mushroom',
] as const;

const SLICED_ART_NAMES: ReadonlySet<string> = new Set<string>([
    'frame_Zhikuang02',
    'frame_Dikuang03',
    'lm_pic07',
    'frame_shurukuang',
    'diban_BG',
    'bar_bg_01',
    'frame_Zhikuang01',
    'white_jiao8',
    'TY_btn07',
    'panel_window_01_9gong',
    'TY_btn06',
    'shaixuan_dikuang',
    'TY_btn21',
    'frame_Dikuang01',
    'panel_window_02_9gong',
    'frame_01_9gong',
    'frame_Zhikuang05',
    'frame_Zhikuang04',
]);

export const LEAGUE_MAIN_ART = {
    bg: 'lm_bg01',
    infoBg: 'lm_pic10',
    bannerFrame: 'img_Qizhi_02',
    bannerBase: 'icon_lm07',
    help: 'zx_btn01',
    btnRed: 'TY_btn17',
    btnBrown: 'TY_btn18',
    btnBlue: 'TY_btn19',
    btnTitle: 'title_btn',
    bannerColors: BANNER_COLORS,
    bannerColorCount: BANNER_COLORS.length,
    bannerDefaultColor: 0,
} as const;

export const LEAGUE_JOIN_ART = {
    bannerBg: 'league_entry_banner_bg',
    titleBadge: 'league_entry_title_badge',
    listFrame: 'league_entry_list_frame',
    searchInput: 'league_entry_search_input',
    btnSearch: 'league_entry_btn_search',
    cardBase: 'league_entry_card_base',
    powerRibbon: 'league_entry_power_ribbon',
    btnJoin: 'league_entry_btn_join',
    btnCreate: 'league_entry_btn_create',
    btnQuickJoin: 'league_entry_btn_quick_join',
    emblemArts: EMBLEM_ARTS,
    emblemCount: EMBLEM_ARTS.length,
} as const;

export const LEAGUE_HALL_ART = {
    scene: 'league_hall_scene',
    badge: 'league_hall_badge',
    chatBg: 'league_hall_chat_bg',
    labelHq: 'league_hall_label_hq',
    labelDuel: 'league_hall_label_duel',
    labelDuelIdle: 'league_hall_label_duel_idle',
    labelShop: 'league_hall_label_shop',
    labelDonate: 'league_hall_label_donate',
    labelQuest: 'league_hall_label_quest',
    labelHelp: 'league_hall_label_help',
    hallBg: 'lm_bg02',
    hallFrame: 'lm_kj_pic08',
    noticeBg: 'frame_Zhikuang02',
    detailFrame: 'frame_Dikuang03',
    pic07: 'lm_pic07',
    inputBg: 'frame_shurukuang',
    searchBtn: 'hy_btn02',
    copy: 'lm_btn01',
    bottomBar: 'diban_BG',
    back: 'common/ui/button/cu_btn_fan_hui',
    mgrBtn: 'fyt_pic07',
    tabUp: 'TY_btn13',
    tabDown: 'TY_btn14',
    progressBg: 'bar_bg_01',
    progressFill: 'bar_bg_01_hong',
    tabIconRoot: MAIN_ICON_ART_ROOT,
    tabArts: HALL_TAB_ARTS,
    sliced: SLICED_ART_NAMES,
} as const;

export const LEAGUE_POPUP_ART = {
    popupArtRoot: COMMON_ART_ROOT,
    popupBoard: 'panel_window_01_9gong',
    popupBoardRoot: LEAGUE_ART_ROOT,
    popupTitleBg: 'title_01',
    popupTitleDeco: 'ui/panel/title_02',
    popupClose: 'ui/close/btn_close',
    btnOk: 'TY_btn10',
    btnCancel: 'TY_btn09',
    levelRowBg: 'frame_Zhikuang01',
    levelRowTitleBar: 'BB_img03',
    levelRowCtxBar: 'white_jiao8',
    levelRowCtxBarTint: [0xcb, 0xaa, 0x85],
    levelRowCtxBarAlpha: 102,
    levelRowTitleBarAlpha: 128,
    memberHeadFrame: 'img_Touxiang_01',
    memberPowerBar: 'zx_zl_pic01',
    memberLevelBadge: 'lt_pic07',
    opsBtn: 'TY_btn07',
    applyRowBg: 'frame_Zhikuang01',
    applyRowPowerDeco: 'bb_pic13',
    applyRowHeadFrame: 'img_Touxiang_01',
    applyRowLevelBadge: 'lt_pic07',
    applyRowPowerBar: 'zx_zl_pic01',
    applyRowRejectBtn: 'TY_btn07',
    applyRowAgreeBtn: 'TY_btn10',
    btnJoin: 'TY_btn06',
    checkBg: 'shaixuan_dikuang',
    sharedCheckRoot: COMMON_SHARED_ART.checkMark.root,
    sharedCheckName: COMMON_SHARED_ART.checkMark.name,
    checkMarkRoot: COMMON_SHARED_ART.checkMark.root,
    checkMark: COMMON_SHARED_ART.checkMark.name,
    infoBannerBg: 'white_jiao8',
    infoBannerBgTint: [0xcb, 0xaa, 0x85],
    infoBannerBgAlpha: 102,
    noticeBoxBg: 'frame_Zhikuang01',
    noticeBoxTitleBar: 'BB_img03',
    joinBg: 'lm_bg02',
    joinFrame: 'lm_kj_pic08',
    joinBoard: 'frame_Dikuang03',
    btnCreate: 'TY_btn23',
    btnQuickJoin: 'TY_btn20',
    costBtn: 'TY_btn21',
    costBarTint: [0x66, 0x66, 0x66],
    costBarAlpha: 102,
    costEnoughColor: [0xe6, 0xe5, 0xd9],
    costEnoughStroke: [0x18, 0x16, 0x14],
    costShortColor: [0xea, 0x43, 0x32],
    costShortStroke: [0x16, 0x0e, 0x08],
    createNameBg: 'frame_shurukuang',
    costIconRoot: RESOURCE_ICON_ART_ROOT,
    task: {
        headBg: 'frame_Zhikuang01',
        headTint: [0x65, 0x7d, 0x54],
        rowBg: 'frame_Zhikuang01',
        rowTitleBar: 'BB_img03',
        rowTitleBarAlpha: 128,
        progressBg: 'bar_bg_01',
        progressFill: 'bar_bg_01_hong',
        progressTextColor: [0xfc, 0xf0, 0xd6],
        progressTextStroke: [0x16, 0x0e, 0x08],
        circle: 'frame_yuan_pic02',
        countColor: [0xff, 0xd6, 0x73],
        countStroke: [0x00, 0x00, 0x00],
        adTextColor: [0xff, 0xff, 0xff],
        adTextStroke: [0x00, 0x00, 0x00],
        boxLocked: 'zb0',
        boxCanReward: 'zb1',
        boxRewarded: 'zb2',
        boxCheck: 'tag_gou',
        boxValueColor: [0xed, 0xe5, 0xae],
        boxValueStroke: [0x00, 0x00, 0x00],
        doneTag: 'common/act_taken_stamp',
        rewardBg: 'white_jiao8',
        rewardBgTint: [0x33, 0x33, 0x33],
        getBtn: 'TY_btn06',
        goBtn: 'TY_btn07',
        adBtn: 'TY_btn07',
        adBadge: 'img_video',
    },
} as const;

export const LEAGUE_STORE_ART = {
    storeRowBg: 'frame_Zhikuang01',
    storeRowTitleBar: 'BB_img03',
    storeRowTitleBarAlpha: 128,
    storeBuyBtn: 'TY_btn20',
    adBtn: 'TY_btn10',
    adBar: 'white_jiao8',
    adBarTint: [0x66, 0x66, 0x66],
    adBarAlpha: 102,
    adVideo: 'img_video',
    donateItemBg: 'frame_Zhikuang01',
    bargainBoard: 'frame_Dikuang01',
    bargainBanner: 'kjrw',
    bargainBubble: 'lm_kj__qipao',
    bargainCloud: 'lm_kj_pic01',
    bargainBtn: 'TY_btn21',
    bargainStrikeColor: [0xd8, 0x40, 0x40],
    resourceIconArtRoot: RESOURCE_ICON_ART_ROOT,
} as const;

export const LEAGUE_NORTH_ART = {
    northBg: 'lm_bg03',
    northBoard: 'panel_window_02_9gong',
    northInnerFrame: 'frame_01_9gong',
    northBoardTitle: 'zg_pic03',
    northTitleDeco: 'zg_pic02',
    northBottomBar: 'diban_BG',
    northBack: 'common/ui/button/cu_btn_fan_hui',
    northHelp: 'zx_btn01',
    northRowBg: 'frame_Zhikuang05',
    northAttrBg: 'frame_Zhikuang04',
    northRankTabIcon: 'ph',
    northRewardTabIcon: 'jl',
    northDrumBtn: 'TY_btn07',
    northChallengeBtn: 'TY_btn23',
    northSweepBtn: 'TY_btn24',
    northTabNormal: 'TY_btn23',
    northTabSelected: 'TY_btn20',
    northTabTextNormal: [0xb6, 0xaf, 0x95],
    northTabTextSelected: [0xfc, 0xf0, 0xd6],
    northTabTextStroke: [0x50, 0x20, 0x10],
    northRankRowBg: 'frame_Zhikuang01',
    northRankMineBg: 'frame_Zhikuang01',
    northRankHeadBar: 'BB_img03',
    northHeadFrame: 'img_Touxiang_01',
    northRewardRowBg: 'frame_Zhikuang01',
    northRewardRowBar: 'BB_img03',
    northRewardRowBarAlpha: 128,
    northDoneTag: 'common/act_taken_stamp',
    northProgressBg: 'bar_bg_01',
    northProgressFill: 'bar_bg_01_hong',
    northGoodsFrame: 'common_img_pzk_01',
    northRewardBtn: 'TY_btn07',
} as const;

export const LEAGUE_TINT = {
    NORMAL: [255, 255, 255, 255],
    GRAY: [132, 132, 132, 255],
} as const;

export function leagueTabIconArt(tabIndex: number, selected: boolean): string {
    const index = Number.isFinite(tabIndex) ? Math.trunc(tabIndex) : 0;
    const clamped = Math.min(Math.max(index, 0), HALL_TAB_ARTS.length - 1);
    const entry = HALL_TAB_ARTS[clamped];
    return selected ? entry.down : entry.up;
}

export function leagueButtonArt(color: LeagueButtonColor): string {
    switch (color) {
        case LeagueButtonColor.Red:
            return LEAGUE_MAIN_ART.btnRed;
        case LeagueButtonColor.Blue:
            return LEAGUE_MAIN_ART.btnBlue;
        case LeagueButtonColor.Title:
            return LEAGUE_MAIN_ART.btnTitle;
        default:
            return LEAGUE_MAIN_ART.btnBrown;
    }
}

export function leagueBannerArt(colorIndex: number): string {
    const index = Number.isFinite(colorIndex) ? Math.trunc(colorIndex) : 0;
    const clamped = Math.min(Math.max(index, 0), BANNER_COLORS.length - 1);
    return BANNER_COLORS[clamped].art;
}

export function leagueBannerColorName(colorIndex: number): string {
    const index = Number.isFinite(colorIndex) ? Math.trunc(colorIndex) : 0;
    const clamped = Math.min(Math.max(index, 0), BANNER_COLORS.length - 1);
    return BANNER_COLORS[clamped].name;
}

export function leagueEmblemIndex(iconIndex: number): number {
    const index = Number.isFinite(iconIndex) ? Math.trunc(iconIndex) : 0;
    return Math.min(Math.max(index, 0), EMBLEM_ARTS.length - 1);
}

export function leagueTaskBoxArt(state: LeagueTaskBoxState): string {
    switch (state) {
        case LeagueTaskBoxState.CanReward:
            return LEAGUE_POPUP_ART.task.boxCanReward;
        case LeagueTaskBoxState.Rewarded:
            return LEAGUE_POPUP_ART.task.boxRewarded;
        default:
            return LEAGUE_POPUP_ART.task.boxLocked;
    }
}

export function leagueSpriteType(artName: string): number {
    return SLICED_ART_NAMES.has(artName) ? COMMON_SPRITE_TYPE.SLICED : COMMON_SPRITE_TYPE.SIMPLE;
}

export function leagueRewardIconRef(
    resId: number,
    items: ReadonlyMap<number, IActivityGoodsInfo>,
    resources: ReadonlyMap<number, IActivityGoodsInfo>,
): { root: string; name: string } | null {
    return resolveRewardIconRef(rewardGoodsOf(resId, items, resources));
}

export type { IActivityGoodsInfo as ILeagueGoodsInfo };

