import { CHAT_ART_ROOT, FRIEND_ART_ROOT, UI_BUTTON_ART_ROOT, UI_PANEL_ART_ROOT } from '../ArtPaths';
import { COMMON_SPRITE_TYPE, COMMON_TINT } from '../common/CommonArt';
import { MAIL_ART_ROOT } from '../mail/MailArt';

export const FRIEND_ART = {
    panelBg: 'bg',
    panelBgRoot: UI_PANEL_ART_ROOT,
    titleBg: 'title',
    titleBgRoot: UI_PANEL_ART_ROOT,
    listBg: 'fd_list_bg',
    listBgRoot: FRIEND_ART_ROOT,
    rowBg: 'bg_item_card',
    rowBgRoot: MAIL_ART_ROOT,
    staminaBolt: 'icon_stamina_bolt',
    staminaBoltRoot: MAIL_ART_ROOT,
    btnBluePrimary: 'btn_cancel_blue',
    btnYellowPrimary: 'btn_primary_yellow',
    btnGreenPrimary: 'btn_secondary_green',
    btnTanSecondary: 'btn_tan_secondary',
    primaryRoot: UI_BUTTON_ART_ROOT,
    tanRoot: MAIL_ART_ROOT,
    summaryBar: 'bg_summary_bar',
    summaryBarRoot: FRIEND_ART_ROOT,
    quickChat: 'btn_quick_chat',
    deleteFriend: 'btn_delete_friend',
    blacklistIcon: 'icon_blacklist_box',
    friendsIcon: 'icon_friends_group',
    refreshIcon: 'icon_refresh',
    searchIcon: 'icon_search',
    checkBg: 'fd_check_bg',
    sep: 'fd_sep',
    scrollTrack: 'scroll_track',
    scrollThumb: 'scroll_thumb',
    tabOn: 'tab_selected',
    tabOff: 'tab_normal',
    tabRoot: CHAT_ART_ROOT,
    inputBg: 'bg_input_field',
    inputBgRoot: CHAT_ART_ROOT,
    frameBlue: 'avatar_frame_circle_blue',
    frameRed: 'avatar_frame_circle_red',
    frameGreen: 'avatar_frame_circle_green',
    frameMuted: 'avatar_frame_muted',
    frameRoot: FRIEND_ART_ROOT,
    frameMutedRoot: FRIEND_ART_ROOT,
    badgeLevel: 'badge_level',
    badgeRedDot: 'badge_red_dot',
    dotOnline: 'dot_online',
    dotOffline: 'dot_offline',
    badgeRoot: CHAT_ART_ROOT,
} as const;

export const FRIEND_ART_SLICED: ReadonlySet<string> = new Set<string>([
    FRIEND_ART.panelBg,
    FRIEND_ART.listBg,
    FRIEND_ART.rowBg,
    FRIEND_ART.btnBluePrimary,
    FRIEND_ART.btnYellowPrimary,
    FRIEND_ART.btnGreenPrimary,
    FRIEND_ART.btnTanSecondary,
    FRIEND_ART.summaryBar,
    FRIEND_ART.checkBg,
    FRIEND_ART.scrollTrack,
    FRIEND_ART.scrollThumb,
    FRIEND_ART.tabOn,
    FRIEND_ART.tabOff,
    FRIEND_ART.inputBg,
]);

export function friendSpriteType(artName: string): number {
    return FRIEND_ART_SLICED.has(artName) ? COMMON_SPRITE_TYPE.SLICED : COMMON_SPRITE_TYPE.SIMPLE;
}

export function friendTint(gray: boolean): readonly [number, number, number] {
    return gray ? COMMON_TINT.GRAY : COMMON_TINT.NORMAL;
}
