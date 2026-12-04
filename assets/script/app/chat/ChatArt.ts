/**
 * 「聊天」美术资源的唯一入口 —— 资源名与九宫格口径都从这里取。
 *
 * 目录 `assets/resources/image/chat/`，模块前缀 `ct_`（与 `fd_` / `ml_` / `gf_` 同套）。
 * 本文件保持引擎无关（不 import `cc`），真正的 `resources.load` 在页面类里。
 *
 * 复用外模块的图不再存第二份：好友的头像框 / 弹窗底 / 页签两态 / 金色按钮、
 * 登录的关闭按钮、通用头像底与标题带都直接引各自目录。
 */

import {
    CHAT_ART_ROOT,
    COMMON_ART_ROOT,
    FRIEND_ART_ROOT,
    spriteFramePath,
} from '../ArtPaths';
import { COMMON_SPRITE_TYPE, COMMON_TINT } from '../common/CommonArt';

/** 聊天模块美术与跨模块复用图路径。 */
export const CHAT_ART = {
    /** 表情图名前缀（`ct_emoji_<n>`）。 */
    emojiPrefix: 'ct_emoji_',
    /** 输入条黑框底（页签 0/2/4）。 */
    blackBox: 'ct_black_box',
    /** 输入框底：公共 / 私聊两个输入条共用。 */
    inputBg: 'ct_input_bg',
    /** 招募项底板。 */
    recruitBg: 'ct_recruit_bg',
    /** 左右气泡底。 */
    bubbleBg: 'ct_bubble_bg',
    /** 招募项「点击加入」按钮底图。 */
    joinBtn: 'ui/button/cu_ty_btn21',
    /** 复用外模块的图（目录 + 图名分开给，加载时要两个参数）。 */
    headBoxRoot: COMMON_ART_ROOT,
    headBoxName: 'ui/panel/cu_frame_zhikuang06',
    popupBgRoot: COMMON_ART_ROOT,
    popupBgName: 'ui/panel/cu_panel_window_01_9gong',
    headFrameName: 'img_Touxiang_01',
    titleBgRoot: COMMON_ART_ROOT,
    titleBgName: 'ui/panel/cu_title_brown',
    /** 页签两态底图：与好友模块同一张图，页签组件类也复用 `FriendTabButton`。 */
    tabRoot: FRIEND_ART_ROOT,
    tabOn: 'fd_tab_on',
    tabOffRoot: COMMON_ART_ROOT,
    tabOff: 'ui/button/cu_ty_btn23',
    /** 「发送」按钮底图：复用好友模块的金色按钮。 */
    sendRoot: COMMON_ART_ROOT,
    sendName: 'ui/button/cu_ty_btn06',
} as const;

/** 九宫格图名 → 所在目录（要按图名去核 `.png.meta` 的边框）。 */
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

/**
 * 需要九宫格渲染的图（prefab 里 `cc.Sprite._type` 必须是 `SLICED`）—— 由 `CHAT_ART_DIRS` 派生。
 *
 * | 图名 | FGUI 源 | LRTB |
 * |---|---|---|
 * | `ct_bubble_bg` | `frame_01_9gong` | 160,153,127,115 |
 * | `ct_black_box` | `末日_公用_九宫格_黑色框` | 10,10,10,10 |
 * | `ct_input_bg` | 输入框底（原稿未记档） | 19,12,18,10 |
 * | `ct_recruit_bg` | `biaoq_BG` | 167,136,145,130 |
 * | `ui/button/cu_ty_btn21` | `TY_btn21` | 56,56,19,22 |
 * | `ui/panel/cu_frame_zhikuang06` | `frame_Zhikuang06` | 12,13,12,11 |
 * | `ui/panel/cu_panel_window_01_9gong` | `panel_window_01_9gong` | 129,142,128,143 |
 * | `ui/button/cu_ty_btn06` | `TY_btn06` | 14,11,66,54 |
 * | `ui/panel/cu_title_brown` | `title_brown` | 171,16,20,40 |
 *
 * 非九宫：44 张 emoji、`ct_at_btn`、`ct_bq_btn`、`ct_close_02`、`img_Touxiang_01`。
 */
export const CHAT_ART_SLICED: ReadonlySet<string> = new Set(Object.keys(CHAT_ART_DIRS));

/** 按资源名给出该用的 `cc.Sprite._type`。 */
export function chatSpriteType(artName: string): number {
    return CHAT_ART_SLICED.has(artName) ? COMMON_SPRITE_TYPE.SLICED : COMMON_SPRITE_TYPE.SIMPLE;
}

/** 表情图名（`0 <= index < EMOJI_COUNT`）。 */
export function emojiArtName(index: number): string {
    return `${CHAT_ART.emojiPrefix}${index}`;
}

/**
 * 富文本 `<img src='...'/>` 用的路径。
 *
 * 必须是完整资源路径（`resources` 相对路径），裸图名会让 `cc.RichText` 静默不渲染。
 */
export function emojiRichSrc(index: number): string {
    return spriteFramePath(CHAT_ART_ROOT, emojiArtName(index));
}

// ============================================================
// 置灰（口径同 `FriendArt`）
// ============================================================

/** 按是否置灰取 tint（唯一入口，避免各处写魔数）。 */
export function chatTint(gray: boolean): readonly [number, number, number] {
    return gray ? COMMON_TINT.GRAY : COMMON_TINT.NORMAL;
}
