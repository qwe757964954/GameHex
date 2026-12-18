import {
    MAIN_CHEST_ART_ROOT,
    MAIN_HUD_ART_ROOT,
    ROLE_ART_ROOT,
    UI_PANEL_ART_ROOT,
} from '../ArtPaths';
import { COMMON_SPRITE_TYPE, COMMON_TINT } from '../common/CommonArt';

export const FRIEND_ART = {
    rowBg: 'fd_row_v2',
    headFrame: 'hud_avatar_frame',
    headFrameRoot: MAIN_HUD_ART_ROOT,
    lvTag: 'hud_level_bg',
    lvTagRoot: MAIN_HUD_ART_ROOT,
    panelBg: 'bg',
    panelBgRoot: UI_PANEL_ART_ROOT,
    titleBg: 'title',
    titleBgRoot: UI_PANEL_ART_ROOT,
    btnGold: 'chest_btn_gold',
    btnGoldRoot: MAIN_CHEST_ART_ROOT,
    btnBlue: 'chest_btn_blue',
    btnBlueRoot: MAIN_CHEST_ART_ROOT,
    btnDark: 'fd_btn_dark',
    tabOn: 'btn_04',
    tabOnRoot: ROLE_ART_ROOT,
    tabOff: '',
    checkBg: 'fd_check_bg',
    inputBg: 'fd_input_v2',
} as const;

export const FRIEND_ART_SLICED: ReadonlySet<string> = new Set<string>([
    FRIEND_ART.rowBg,
    FRIEND_ART.btnGold,
    FRIEND_ART.btnDark,
    FRIEND_ART.checkBg,
    FRIEND_ART.inputBg,
]);

export enum FriendButtonColor {
    Dark = 'dark',
    Gold = 'gold',
}

export function friendButtonArt(color: FriendButtonColor): string {
    return color === FriendButtonColor.Gold ? FRIEND_ART.btnGold : FRIEND_ART.btnBlue;
}

export function friendSpriteType(artName: string): number {
    return FRIEND_ART_SLICED.has(artName) ? COMMON_SPRITE_TYPE.SLICED : COMMON_SPRITE_TYPE.SIMPLE;
}

export function friendTabArt(selected: boolean): string {
    return selected ? FRIEND_ART.tabOn : FRIEND_ART.tabOff;
}

export function friendTint(gray: boolean): readonly [number, number, number] {
    return gray ? COMMON_TINT.GRAY : COMMON_TINT.NORMAL;
}
