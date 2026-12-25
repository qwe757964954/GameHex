import {
    artKey,
    CHAT_ART_ROOT,
    COMMON_ART_ROOT,
    FRIEND_ART_ROOT,
    LEAGUE_ART_ROOT,
    RESOURCE_ICON_ART_ROOT,
    UI_BUTTON_ART_ROOT,
    UI_PANEL_ART_ROOT,
} from '../ArtPaths';
import { qualityFrameLevel } from '../common/QualityFrameArt';
import { COMMON_SHARED_ART, COMMON_SPRITE_TYPE } from '../common/CommonArt';
import { resolveRewardIconRef } from '../common/RewardIcon';
import { rewardGoodsOf, type IResGoodsInfo as IActivityGoodsInfo } from '../common/ResTypes';
import { MAIL_ART_ROOT } from '../mail/MailArt';
import { LeagueTaskBoxState } from './LeagueTable';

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

const EMBLEM_ARTS = [
    'league_entry_emblem_01_cactus',
    'league_entry_emblem_02_sprout',
    'league_entry_emblem_03_nut',
    'league_entry_emblem_04_sunflower',
    'league_entry_emblem_05_mushroom',
] as const;

const CREATE_FLAG_ARTS = [
    'league_create_flag_01_star_blue',
    'league_create_flag_02_frost_teal',
    'league_create_flag_03_lotus_indigo',
    'league_create_flag_04_flame_red',
    'league_create_flag_05_leaf_green',
    'league_create_flag_06_shield_orange',
    'league_create_flag_07_bolt_purple',
    'league_create_flag_08_crown_black',
] as const;

const SLICED_ART_NAMES: ReadonlySet<string> = new Set<string>([
    'bar_bg_01',
    'white_jiao8',
    'shaixuan_dikuang',
    'bg',
    'frame_tan',
    'chip_cream',
    'common/ui/button/btn_primary_yellow',
    'common/ui/button/btn_cancel_blue',
]);

export const LEAGUE_MAIN_ART = {
    bannerFrame: 'img_Qizhi_02',
    bannerBase: 'icon_lm07',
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
    btnCreate: { root: UI_BUTTON_ART_ROOT, name: 'btn_cancel_blue' },
    btnQuickJoin: { root: UI_BUTTON_ART_ROOT, name: 'btn_primary_yellow' },
    emblemArts: EMBLEM_ARTS,
    emblemCount: EMBLEM_ARTS.length,
} as const;

export const LEAGUE_CREATE_ART = {
    panel: { root: UI_PANEL_ART_ROOT, name: 'bg' },
    titlePlate: { root: UI_PANEL_ART_ROOT, name: 'title' },
    contentBoard: { root: MAIL_ART_ROOT, name: 'bg_list_content' },
    closeButton: { root: COMMON_ART_ROOT, name: 'ui/close/btn_close_red' },
    dividerDot: { root: LEAGUE_ART_ROOT, name: 'league_create_divider_dot' },
    flagFrame: { root: LEAGUE_ART_ROOT, name: 'league_create_frame_flag_selected' },
    flagBadge: { root: LEAGUE_ART_ROOT, name: 'league_create_badge_flag_selected' },
    nameInput: { root: CHAT_ART_ROOT, name: 'bg_input_field' },
    checkboxChecked: { root: LEAGUE_ART_ROOT, name: 'league_create_checkbox_checked' },
    checkboxUnchecked: { root: LEAGUE_ART_ROOT, name: 'league_create_checkbox_unchecked' },
    costBar: { root: FRIEND_ART_ROOT, name: 'bg_summary_bar' },
    costIcon: { root: LEAGUE_ART_ROOT, name: 'league_create_icon_diamond_purple' },
    submitButton: { root: COMMON_ART_ROOT, name: 'ui/button/btn_primary_yellow' },
    flags: CREATE_FLAG_ARTS,
    flagCount: CREATE_FLAG_ARTS.length,
} as const;

export const LEAGUE_HALL_ART = {
    scene: 'league_hall_scene',
    chatBg: 'league_hall_chat_bg',
    labelHq: 'league_hall_label_hq',
    labelDuel: 'league_hall_label_duel',
    labelDuelIdle: 'league_hall_label_duel_idle',
    labelShop: 'league_hall_label_shop',
    labelDonate: 'league_hall_label_donate',
    labelQuest: 'league_hall_label_quest',
    labelHelp: 'league_hall_label_help',
    copy: 'lm_btn01',
    back: 'common/ui/button/btn_back',
    progressBg: 'bar_bg_01',
    progressFill: 'bar_bg_01_hong',
    sliced: SLICED_ART_NAMES,
} as const;

/** 「联盟子页」改版（2026-12-23 效果图）：`alliance_hall_*` 720 基准切片，全部 SIMPLE。 */
export const LEAGUE_HALL_V2_ART = {
    panelBg: 'alliance_hall_panel_bg',
    infoCardBg: 'alliance_hall_info_card_bg',
    infoLvBg: 'alliance_hall_info_lv_bg',
    noticeBox: 'alliance_hall_notice_box',
    xpBg: 'alliance_hall_xp_bg',
    xpFill: 'alliance_hall_xp_fill',
    btnBack: 'alliance_hall_btn_back',
    btnHelp: 'alliance_hall_btn_help',
    btnCopy: 'alliance_hall_btn_copy',
    btnSet: 'alliance_hall_btn_set',
    btnManage: 'alliance_hall_btn_manage',
    tabDetailUp: 'alliance_hall_tab_detail_normal',
    tabDetailDown: 'alliance_hall_tab_detail_active',
    tabLogUp: 'alliance_hall_tab_log_normal',
    tabLogDown: 'alliance_hall_tab_log_active',
    tabRankUp: 'alliance_hall_tab_rank_normal',
    tabRankDown: 'alliance_hall_tab_rank_active',
    memberHeader: 'alliance_hall_member_header',
    memberCardBg: 'alliance_hall_member_card_bg',
    avatarFrame: 'alliance_hall_avatar_frame',
    badgeRound: 'alliance_hall_badge_round',
    powerBar: 'alliance_hall_power_bar',
    tagLeader: 'alliance_hall_tag_leader',
    tagVice: 'alliance_hall_tag_vice',
    logFilterBar: 'alliance_hall_log_filter_bar',
    logDateDivider: 'alliance_hall_log_date_divider',
    logCardBg: 'alliance_hall_log_card_bg',
    logTagJoin: 'alliance_hall_log_tag_join',
    logTagLeave: 'alliance_hall_log_tag_leave',
    rankCardArts: [
        'alliance_hall_rank_card_1',
        'alliance_hall_rank_card_2',
        'alliance_hall_rank_card_3',
        'alliance_hall_rank_card_n',
    ],
    rankMedalArts: ['alliance_hall_rank_medal_1', 'alliance_hall_rank_medal_2', 'alliance_hall_rank_medal_3'],
    rankBadgeRound: 'alliance_hall_badge_round',
    rankLevelPill: 'alliance_hall_level_pill',
    rankPowerRibbon: 'alliance_hall_power_ribbon',
    rankBtnSearch: 'alliance_hall_rank_btn_search',
    rankBtnView: 'alliance_hall_rank_btn_view',
    rankSearchInputBg: 'alliance_hall_search_input_bg',
    rankMemberIcon: 'alliance_hall_icon_member_dark',
    myBarBg: 'alliance_hall_my_bar_bg',
    myMemberIcon: 'alliance_hall_icon_member_light',
    /** 默认（无联盟 / 占位）旗帜：创建联盟 8 面旗里的「翡翠叶」 */
    defaultFlagIndex: 4,
} as const;

export const LEAGUE_HUD_V2_ART = {
    nameplate: 'hud_nameplate_wood_metal',
    helpScroll: 'btn_help_scroll',
    levelBadge: 'hud_level_badge',
    memberStrip: 'hud_member_strip',
    memberIcon: 'icon_member_small',
    defaultFlag: CREATE_FLAG_ARTS[4],
    sliced: new Set<string>([
        'hud_nameplate_wood_metal',
        'hud_level_badge',
        'hud_member_strip',
    ]),
} as const;

export const LEAGUE_POPUP_ART = {
    popupArtRoot: COMMON_ART_ROOT,
    popupBoard: 'bg',
    popupBoardRoot: UI_PANEL_ART_ROOT,
    popupTitleBg: 'ui/panel/title',
    popupClose: 'ui/close/btn_close_red',
    btnOk: 'common/ui/button/btn_primary_yellow',
    btnCancel: 'common/ui/button/btn_cancel_blue',
    levelRowBg: 'frame_tan',
    levelRowTitleBar: 'chip_cream',
    levelRowCtxBar: 'white_jiao8',
    levelRowCtxBarTint: [0xcb, 0xaa, 0x85],
    levelRowCtxBarAlpha: 102,
    levelRowTitleBarAlpha: 128,
    memberHeadFrame: 'img_Touxiang_01',
    memberPowerBar: 'zx_zl_pic01',
    memberLevelBadge: 'lt_pic07',
    opsBtn: 'common/ui/button/btn_cancel_blue',
    applyRowBg: 'frame_tan',
    applyRowPowerDeco: 'bb_pic13',
    applyRowHeadFrame: 'img_Touxiang_01',
    applyRowLevelBadge: 'lt_pic07',
    applyRowPowerBar: 'zx_zl_pic01',
    applyRowRejectBtn: 'common/ui/button/btn_cancel_blue',
    applyRowAgreeBtn: 'common/ui/button/btn_primary_yellow',
    checkBg: 'shaixuan_dikuang',
    sharedCheckRoot: COMMON_SHARED_ART.checkMark.root,
    sharedCheckName: COMMON_SHARED_ART.checkMark.name,
    checkMarkRoot: COMMON_SHARED_ART.checkMark.root,
    checkMark: COMMON_SHARED_ART.checkMark.name,
    infoBannerBg: 'white_jiao8',
    infoBannerBgTint: [0xcb, 0xaa, 0x85],
    infoBannerBgAlpha: 102,
    noticeBoxBg: 'frame_tan',
    noticeBoxTitleBar: 'chip_cream',
    btnCreate: 'TY_btn23',
    btnQuickJoin: 'TY_btn20',
    costBarTint: [0x66, 0x66, 0x66],
    costBarAlpha: 102,
    // 2026-12-23 新版创建页：浅色胶囊底 ⇒ 够用时深棕字，不足时红字
    costEnoughColor: [0x4d, 0x2a, 0x15],
    costEnoughStroke: [0x18, 0x16, 0x14],
    costShortColor: [0xea, 0x43, 0x32],
    costShortStroke: [0x16, 0x0e, 0x08],
    costIconRoot: RESOURCE_ICON_ART_ROOT,
} as const;

/** 联盟信息弹窗（2026-12-23 效果图改版）：图名来自 mail / friend / league 三个目录，由 Prefab 直绑。 */
export const LEAGUE_INFO_ART = {
    popupFrame: 'bg',
    titleWood: 'title',
    closeRed: 'common/ui/close/btn_close_red',
    itemCard: 'bg_item_card',
    bannerBase: 'alliance_banner_base',
    emblem: 'alliance_emblem_star',
    levelBadge: 'badge_alliance_level',
    crown: 'icon_crown_leader',
    listContent: 'bg_list_content',
    divider: 'divider_section_dot',
    manifestoBox: 'bg_manifesto_box',
    summaryBar: 'bg_summary_bar',
    friendsGroup: 'icon_friends_group',
    greenPrimary: 'common/ui/button/btn_secondary_green',
    sliced: new Set<string>([
        'bg',
        'bg_item_card',
        'bg_list_content',
        'bg_manifesto_box',
        'badge_alliance_level',
        'bg_summary_bar',
        'common/ui/button/btn_secondary_green',
    ]),
} as const;

/** 联盟捐赠弹窗（2026-12-23 效果图改版）：图名来自 resources/common/ui、mail/friend/league，由 Prefab 直绑。 */
export const LEAGUE_DONATE_ART = {
    popupFrame: 'bg',
    titleWood: 'title',
    closeRed: 'common/ui/close/btn_close_red',
    rewardContainer: 'bg_list_content',
    rewardCard: 'alliance_donate_card_reward_cream',
    slotFrameYellow: 'alliance_donate_slot_frame_yellow',
    slotFramePurple: 'alliance_donate_slot_frame_purple',
    iconAllianceCoin: 'alliance_donate_icon_alliance_coin',
    iconAllianceContrib: 'alliance_donate_icon_alliance_contrib',
    iconAdVideo: 'alliance_donate_icon_ad_video',
    iconDiamondPurple: 'alliance_donate_icon_diamond_purple',
    summaryBar: 'bg_summary_bar',
    greenPrimary: 'common/ui/button/btn_secondary_green',
    yellowPrimary: 'common/ui/button/btn_primary_yellow',
    sliced: new Set<string>([
        'bg',
        'bg_list_content',
        'alliance_donate_card_reward_cream',
        'alliance_donate_slot_frame_yellow',
        'alliance_donate_slot_frame_purple',
        'bg_summary_bar',
        'common/ui/button/btn_secondary_green',
        'common/ui/button/btn_primary_yellow',
    ]),
} as const;

/** 联盟商店（2026-12-23 效果图改版）：公共件来自 resources/common/ui 与 mail，其余为 alliance_shop_* 增量切片。 */
export const LEAGUE_STORE_ART = {
    popupFrame: 'bg',
    titleWood: 'title',
    closeRed: 'common/ui/close/btn_close_red',
    innerRecessed: 'bg_list_content',
    itemCard: 'alliance_shop_item_card_bg',
    currencyCapsule: 'alliance_shop_currency_capsule_bg',
    coinSilver: 'alliance_shop_icon_coin_silver',
    coinGold: 'alliance_shop_icon_coin_gold',
    limitTagDaily: 'alliance_shop_limit_tag_daily_bg',
    limitTagWeekly: 'alliance_shop_limit_tag_weekly_bg',
    scrollTrack: 'alliance_shop_scrollbar_track',
    scrollThumb: 'alliance_shop_scrollbar_thumb',
    slotFrameBlue: 'alliance_shop_slot_frame_blue',
    slotFrameLavender: 'alliance_shop_slot_frame_lavender',
    slotFramePurple: 'alliance_shop_slot_frame_purple',
    slotFrameGold: 'alliance_shop_slot_frame_gold',
    /** 品质档 → 新槽位框（1 灰白=浅紫蓝 / 3 蓝 / 4 紫 / 5 金）；其余档回退公共 `common_img_pzk_*`。 */
    slotFrames: [
        { level: 1, root: LEAGUE_ART_ROOT, name: 'alliance_shop_slot_frame_lavender' },
        { level: 3, root: LEAGUE_ART_ROOT, name: 'alliance_shop_slot_frame_blue' },
        { level: 4, root: LEAGUE_ART_ROOT, name: 'alliance_shop_slot_frame_purple' },
        { level: 5, root: LEAGUE_ART_ROOT, name: 'alliance_shop_slot_frame_gold' },
    ],
    buyButton: 'common/ui/button/btn_primary_yellow',
    sliced: new Set<string>([
        'bg',
        'bg_list_content',
        'alliance_shop_currency_capsule_bg',
        'alliance_shop_item_card_bg',
        'alliance_shop_limit_tag_daily_bg',
        'alliance_shop_limit_tag_weekly_bg',
        'alliance_shop_scrollbar_track',
        'alliance_shop_scrollbar_thumb',
        'common/ui/button/btn_primary_yellow',
    ]),
    adBtn: 'common/ui/button/btn_primary_yellow',
    adBar: 'white_jiao8',
    adBarTint: [0x66, 0x66, 0x66],
    adBarAlpha: 102,
    bargainStrikeColor: [0xd8, 0x40, 0x40],
    resourceIconArtRoot: RESOURCE_ICON_ART_ROOT,
} as const;

/** 商店物品格（公共 `RewardItemView`）的品质框覆写路径；未覆盖档返回 `undefined` 走公共品质框。 */
export function leagueStoreSlotFramePath(quality: number): string | undefined {
    const level = qualityFrameLevel(quality);
    const frame = LEAGUE_STORE_ART.slotFrames.find((slot) => slot.level === level);
    return frame ? artKey(frame.root, frame.name) : undefined;
}

/** 联盟砍价弹窗（2026-12-23 效果图改版）：公共底板/木牌/关闭钮/内凹底框/黄色按钮 + alliance_bargain_* 增量切片。 */
export const LEAGUE_DISCOUNT_ART = {
    popupFrame: 'bg',
    titleWood: 'title',
    closeRed: 'common/ui/close/btn_close_red',
    mascotCactus: 'alliance_bargain_mascot_cactus',
    speechBubble: 'alliance_bargain_speech_bubble',
    cardBg: 'alliance_help_panel_inner',
    priceBurst: 'alliance_bargain_price_burst',
    sectionDivider: 'alliance_help_section_divider',
    rowBg: 'alliance_help_panel_inner',
    tipBubble: 'alliance_bargain_tip_bubble',
    diamondIcon: 'alliance_donate_icon_diamond_purple',
    silverCoinIcon: 'alliance_shop_icon_coin_silver',
    actionButton: 'common/ui/button/btn_primary_yellow',
    clockIcon: 'alliance_bargain_icon_clock',
    sliced: new Set<string>([
        'bg',
        'alliance_help_panel_inner',
        'common/ui/button/btn_primary_yellow',
    ]),
} as const;

/** 联盟任务弹窗（2026-12-23 效果图改版）：公共弹窗/木牌/关闭钮/内凹底框/黄色按钮 + 商店卡片/滚动条/品质框 + alliance_task_* 增量切片。 */
export const LEAGUE_TASK_ART = {
    popupFrame: 'bg',
    titleWood: 'title',
    closeRed: 'common/ui/close/btn_close_red',
    innerRecessed: 'bg_list_content',
    milestonePanel: 'alliance_task_progress_panel_bg',
    progressBadge: 'alliance_task_progress_badge_circle',
    milestoneTrack: 'alliance_task_milestone_bar_track',
    milestoneFill: 'alliance_task_milestone_bar_fill',
    milestonePill: 'alliance_task_milestone_num_pill_bg',
    itemCard: 'alliance_shop_item_card_bg',
    scrollTrack: 'alliance_shop_scrollbar_track',
    scrollThumb: 'alliance_shop_scrollbar_thumb',
    progressTrack: 'alliance_task_progress_track',
    progressFill: 'alliance_task_progress_fill',
    adButton: 'alliance_task_btn_green_ad',
    adIconWhite: 'alliance_task_icon_video_white',
    adIconBrown: 'alliance_task_icon_video_brown',
    footerPill: 'alliance_task_footer_notice_pill_bg',
    actionButton: 'common/ui/button/btn_primary_yellow',
    doneTag: 'common/act_taken_stamp',
    checkMark: 'tag_gou',
    /** 三级宝箱的「关闭 / 打开」双态（打开态 = 已领取；108×108 画布，建议显示 86×86）。 */
    chestTiers: [
        { closed: 'alliance_task_chest_tier1_closed', open: 'alliance_task_chest_tier1_open' },
        { closed: 'alliance_task_chest_tier2_closed', open: 'alliance_task_chest_tier2_open' },
        { closed: 'alliance_task_chest_tier3_closed', open: 'alliance_task_chest_tier3_open' },
    ],
    /** 弹窗 / 行内奖励格共用商店同款品质框覆写（`alliance_shop_slot_frame_*`）。 */
    slotFrames: LEAGUE_STORE_ART.slotFrames,
    sliced: new Set<string>([
        'bg',
        'bg_list_content',
        'alliance_shop_item_card_bg',
        'alliance_shop_scrollbar_track',
        'alliance_shop_scrollbar_thumb',
        'alliance_task_progress_panel_bg',
        'alliance_task_milestone_bar_track',
        'alliance_task_milestone_bar_fill',
        'alliance_task_milestone_num_pill_bg',
        'alliance_task_progress_track',
        'alliance_task_progress_fill',
        'alliance_task_btn_green_ad',
        'alliance_task_footer_notice_pill_bg',
        'common/ui/button/btn_primary_yellow',
    ]),
} as const;

/** 任务奖励格（公共 `RewardItemView`）的品质框覆写路径：与商店共用 `alliance_shop_slot_frame_*`。 */
export function leagueTaskSlotFramePath(quality: number): string | undefined {
    return leagueStoreSlotFramePath(quality);
}

/** 联盟等级预览弹窗（2026-12-23 效果图改版）：公共弹窗件 + 已有卡片/滚动条/内凹底框 + alliance_level_* 增量切片。 */
export const LEAGUE_LEVEL_PREVIEW_ART = {
    popupFrame: 'bg',
    titleWood: 'title',
    closeRed: 'common/ui/close/btn_close_red',
    summaryPanel: 'alliance_task_progress_panel_bg',
    innerRecessed: 'alliance_help_panel_inner',
    rowCard: 'alliance_shop_item_card_bg',
    currentRowCard: 'alliance_level_level_card_current_bg',
    currentTag: 'alliance_level_tag_current_ribbon',
    bonusPill: 'alliance_level_bonus_pill_bg',
    bonusPillCurrent: 'alliance_level_bonus_pill_current_bg',
    memberIcon: 'alliance_level_icon_member_group',
    scrollTrack: 'alliance_shop_scrollbar_track',
    scrollThumb: 'alliance_shop_scrollbar_thumb',
    /** 分级盾徽：1 绿叶 / 2~3 青铜 / 4~5 银 / 6 及以上金冠（4 档，超界取末档）。 */
    shields: [
        'alliance_level_shield_tier1_leaf',
        'alliance_level_shield_tier2_bronze',
        'alliance_level_shield_tier3_silver',
        'alliance_level_shield_tier4_gold_crown',
    ],
    sliced: new Set<string>([
        'bg',
        'alliance_task_progress_panel_bg',
        'alliance_help_panel_inner',
        'alliance_shop_item_card_bg',
        'alliance_level_level_card_current_bg',
        'alliance_level_tag_current_ribbon',
        'alliance_level_bonus_pill_bg',
        'alliance_level_bonus_pill_current_bg',
        'alliance_shop_scrollbar_track',
        'alliance_shop_scrollbar_thumb',
    ]),
} as const;

/** 等级 → 盾徽档位下标：1 绿叶 / 2~3 青铜 / 4~5 银 / 6 及以上金冠。 */
export function leagueLevelShieldTier(level: number): number {
    const value = Number.isFinite(level) ? Math.trunc(level) : 1;
    if (value <= 1) return 0;
    if (value <= 3) return 1;
    if (value <= 5) return 2;
    return 3;
}

export function leagueLevelShieldArt(level: number): string {
    return LEAGUE_LEVEL_PREVIEW_ART.shields[leagueLevelShieldTier(level)];
}

export const LEAGUE_NORTH_ART = {
    northBoard: 'bg',
    northBack: 'common/ui/button/btn_back',
    northDrumBtn: 'common/ui/button/btn_cancel_blue',
    northChallengeBtn: 'TY_btn23',
    northTabNormal: 'TY_btn23',
    northTabSelected: 'TY_btn20',
    northTabTextNormal: [0xb6, 0xaf, 0x95],
    northTabTextSelected: [0xfc, 0xf0, 0xd6],
    northTabTextStroke: [0x50, 0x20, 0x10],
    northRankRowBg: 'frame_tan',
    northRankMineBg: 'frame_tan',
    northRankHeadBar: 'chip_cream',
    northHeadFrame: 'img_Touxiang_01',
    northRewardRowBg: 'frame_tan',
    northRewardRowBar: 'chip_cream',
    northRewardRowBarAlpha: 128,
    northDoneTag: 'common/act_taken_stamp',
    northProgressBg: 'bar_bg_01',
    northProgressFill: 'bar_bg_01_hong',
    northGoodsFrame: 'common_img_pzk_01',
    northRewardBtn: 'common/ui/button/btn_primary_yellow',
} as const;

export const LEAGUE_TINT = {
    NORMAL: [255, 255, 255, 255],
    GRAY: [132, 132, 132, 255],
} as const;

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

export function leagueCreateFlagArt(flagIndex: number): string {
    const index = Number.isFinite(flagIndex) ? Math.trunc(flagIndex) : 0;
    const clamped = Math.min(Math.max(index, 0), CREATE_FLAG_ARTS.length - 1);
    return CREATE_FLAG_ARTS[clamped];
}

/** 排行卡 4 档底色：1 金 / 2 银 / 3 铜 / 其余米色。 */
export function leagueHallRankCardArt(rank: number): string {
    const index = Number.isFinite(rank) ? Math.trunc(rank) : 0;
    const arts = LEAGUE_HALL_V2_ART.rankCardArts;
    if (index >= 1 && index <= 3) return arts[index - 1];
    return arts[arts.length - 1];
}

/** 排行前 3 名勋章贴图；4 名及以后返回 null（用圆牌 + 数字 Label）。 */
export function leagueHallRankMedalArt(rank: number): string | null {
    const index = Number.isFinite(rank) ? Math.trunc(rank) : 0;
    if (index >= 1 && index <= LEAGUE_HALL_V2_ART.rankMedalArts.length) {
        return LEAGUE_HALL_V2_ART.rankMedalArts[index - 1];
    }
    return null;
}

/** 分级宝箱贴图：`tierIndex` 0/1/2 对应里程碑 3/5/8；关闭态 = 未打开（含可领取），打开态 = 已领取。 */
export function leagueTaskBoxArt(state: LeagueTaskBoxState, tierIndex = 0): string {
    const tiers = LEAGUE_TASK_ART.chestTiers;
    const index = Number.isFinite(tierIndex) ? Math.trunc(tierIndex) : 0;
    const tier = tiers[Math.min(Math.max(index, 0), tiers.length - 1)];
    return state === LeagueTaskBoxState.Rewarded ? tier.open : tier.closed;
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

