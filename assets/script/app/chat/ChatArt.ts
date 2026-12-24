import { CHAT_ART_ROOT, UI_BUTTON_ART_ROOT, UI_PANEL_ART_ROOT, spriteFramePath } from '../ArtPaths';
import { COMMON_SPRITE_TYPE, COMMON_TINT } from '../common/CommonArt';

export const CHAT_ART = {
    emojiPrefix: 'ct_emoji_',
    headFrameName: 'img_Touxiang_01',
    panelBg: 'bg',
    headerWood: 'title',
    contentBg: 'bg_chat_content',
    cardBg: 'bg_chat_card',
    cardPlain: 'bg_chat_card_plain',
    emojiPanelBody: 'bg_emoji_panel_body',
    emojiPanelTail: 'bg_emoji_panel_tail',
    popoverMenu: 'bg_popover_menu',
    bubbleOther: 'bubble_other',
    bubbleSelf: 'bubble_self',
    tabOn: 'tab_selected',
    tabOff: 'tab_normal',
    backBtn: 'btn_back',
    yellowBtn: 'btn_primary_yellow',
    greenBtn: 'btn_secondary_green',
    tanBtn: 'btn_tan_secondary',
    inputBg: 'bg_input_field',
    emojiBtnOff: 'btn_emoji_normal',
    emojiBtnOn: 'btn_emoji_active',
    atBtn: 'btn_at',
    infoBtn: 'btn_info',
    lockIcon: 'icon_lock',
    avatarBlue: 'avatar_frame_blue',
    avatarRed: 'avatar_frame_red',
    avatarGreen: 'avatar_frame_green',
    levelBadge: 'badge_level',
    redDot: 'badge_red_dot',
    dotOnline: 'dot_online',
    dotOffline: 'dot_offline',
    tagServer: 'tag_server_blue',
    tagRecruit: 'tag_recruit_orange',
    tagRecruitPurple: 'tag_recruit_purple',
} as const;

const CHAT_ART_NAMES: readonly string[] = Object.freeze(
    Object.values(CHAT_ART).filter((name) => name !== CHAT_ART.emojiPrefix && name !== CHAT_ART.headFrameName),
);

export const CHAT_ART_DIRS: Readonly<Record<string, string>> = Object.freeze(
    CHAT_ART_NAMES.reduce<Record<string, string>>((acc, name) => {
        if (name === CHAT_ART.panelBg || name === CHAT_ART.headerWood) {
            acc[name] = UI_PANEL_ART_ROOT;
        } else if (name === CHAT_ART.yellowBtn || name === CHAT_ART.greenBtn) {
            acc[name] = UI_BUTTON_ART_ROOT;
        } else {
            acc[name] = CHAT_ART_ROOT;
        }
        return acc;
    }, {}),
);

export const CHAT_ART_SLICED: ReadonlySet<string> = new Set(Object.freeze([
    CHAT_ART.panelBg,
    CHAT_ART.contentBg,
    CHAT_ART.cardBg,
    CHAT_ART.cardPlain,
    CHAT_ART.emojiPanelBody,
    CHAT_ART.popoverMenu,
    CHAT_ART.bubbleOther,
    CHAT_ART.bubbleSelf,
    CHAT_ART.tabOn,
    CHAT_ART.tabOff,
    CHAT_ART.backBtn,
    CHAT_ART.yellowBtn,
    CHAT_ART.greenBtn,
    CHAT_ART.tanBtn,
    CHAT_ART.inputBg,
    CHAT_ART.tagServer,
    CHAT_ART.tagRecruit,
    CHAT_ART.tagRecruitPurple,
]));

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