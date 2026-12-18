import {
    CHAT_ART_ROOT,
    COMMON_ART_ROOT,
    FRIEND_ART_ROOT,
    spriteFramePath,
} from '../ArtPaths';
import { COMMON_SPRITE_TYPE, COMMON_TINT } from '../common/CommonArt';

export const CHAT_ART = {
    emojiPrefix: 'ct_emoji_',
    blackBox: 'ct_black_box',
    inputBg: 'ct_input_bg',
    recruitBg: 'ct_recruit_bg',
    bubbleBg: 'ct_bubble_bg',
    joinBtn: 'ui/button/cu_ty_btn21',
    headBoxRoot: COMMON_ART_ROOT,
    headBoxName: 'ui/panel/cu_frame_zhikuang06',
    popupBgRoot: COMMON_ART_ROOT,
    popupBgName: 'ui/panel/cu_panel_window_01_9gong',
    headFrameName: 'img_Touxiang_01',
    titleBgRoot: COMMON_ART_ROOT,
    titleBgName: 'ui/panel/cu_title_brown',
    tabRoot: FRIEND_ART_ROOT,
    tabOn: 'fd_tab_on',
    tabOffRoot: COMMON_ART_ROOT,
    tabOff: 'ui/button/cu_ty_btn23',
    sendRoot: COMMON_ART_ROOT,
    sendName: 'ui/button/cu_ty_btn06',
} as const;

export const CHAT_ART_DIRS: Readonly<Record<string, string>> = Object.freeze({
    [CHAT_ART.bubbleBg]: CHAT_ART_ROOT,
    [CHAT_ART.blackBox]: CHAT_ART_ROOT,
    [CHAT_ART.inputBg]: CHAT_ART_ROOT,
    [CHAT_ART.recruitBg]: CHAT_ART_ROOT,
    [CHAT_ART.joinBtn]: COMMON_ART_ROOT,
    [CHAT_ART.headBoxName]: CHAT_ART.headBoxRoot,
    [CHAT_ART.popupBgName]: CHAT_ART.popupBgRoot,
    [CHAT_ART.sendName]: CHAT_ART.sendRoot,
    [CHAT_ART.titleBgName]: CHAT_ART.titleBgRoot,
});

export const CHAT_ART_SLICED: ReadonlySet<string> = new Set(Object.keys(CHAT_ART_DIRS));

export function chatSpriteType(artName: string): number {
    return CHAT_ART_SLICED.has(artName) ? COMMON_SPRITE_TYPE.SLICED : COMMON_SPRITE_TYPE.SIMPLE;
}

export function emojiArtName(index: number): string {
    return `${CHAT_ART.emojiPrefix}${index}`;
}

export function emojiRichSrc(index: number): string {
    return spriteFramePath(CHAT_ART_ROOT, emojiArtName(index));
}

export function chatTint(gray: boolean): readonly [number, number, number] {
    return gray ? COMMON_TINT.GRAY : COMMON_TINT.NORMAL;
}
