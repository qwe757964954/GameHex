/**
 * 「好友」美术资源的唯一入口 —— 资源名、九宫格口径都从这里取。
 *
 * 目录 `assets/resources/image/friend/`，模块前缀 `fd_`（与礼包 `gf_` / 七日 `sd_` 同套命名）。
 *
 * 本文件保持引擎无关（不 import `cc`），`tests/friend.test.ts` 直接 import 它断言资源名与
 * 九宫格口径；真正的 `resources.load` 在页面类里走 `loadArt(name, FRIEND_ART_ROOT)`。
 *
 * 12 张图取自老端 FGUI `好友` 包引用的公共图。不复用新端已有的同名图：那几张是别的版本的
 * 美术，而好友的几何按 FGUI 原稿算，换图会让九宫格拉伸后的边框宽度对不上。只有 3 张与新端
 * 完全一致、导入设置也不需要改的直接复用。
 *
 * `FRIEND_ART_SLICED` 是「prefab 里必须 `_type = 1`」的真源：Cocos 的九宫格边框只存在
 * SpriteFrame 资源上（写在各 `.png.meta` 里），`.prefab` 里表达不了，所以 `cc.Sprite._type`
 * 必须写 1 才用得上它。漏写的症状是图照样显示、不报错，只是整张被拉伸 ——
 * 底板从 394×307 拉到 626×882 时四角会被拉成细长条。
 *
 * `fd_input_v2` 是 v2 好友搜索框自己的主题底图（米黄底 + 深棕描边），不复用 `login/input_box`：
 * 登录界面已把那张 30×30 的图当 `_type = 1` 且边框为 0 用着，给它配边框会顺手改掉登录界面。
 */

import {
    MAIN_CHEST_ART_ROOT,
    MAIN_HUD_ART_ROOT,
    ROLE_ART_ROOT,
    UI_PANEL_ART_ROOT,
} from '../ArtPaths';
import { COMMON_SPRITE_TYPE, COMMON_TINT } from '../common/CommonArt';

/** 「好友」模块静态美术与跨模块复用图（目录 + 图名 + 置灰参数）。 */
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
    /** 主按钮底图（main 图集金色小按钮）。 */
    btnGold: 'chest_btn_gold',
    btnGoldRoot: MAIN_CHEST_ART_ROOT,
    /** 次按钮底图（main 图集蓝色小按钮）。 */
    btnBlue: 'chest_btn_blue',
    btnBlueRoot: MAIN_CHEST_ART_ROOT,
    /** 置灰主按钮（沿用旧深色图，避免运行时再生成灰度材质）。 */
    btnDark: 'fd_btn_dark',
    tabOn: 'btn_04',
    tabOnRoot: ROLE_ART_ROOT,
    tabOff: '',
    /** 勾选框底框与输入条。 */
    checkBg: 'fd_check_bg',
    inputBg: 'fd_input_v2',
} as const;

/**
 * 需要九宫格渲染的图（prefab 里挂 `cc.Sprite` 且 `_type` 必须 = 1）。
 * 与 FGUI `package.xml` 里带 `scale="9grid"` 的图一一对应。
 */
export const FRIEND_ART_SLICED: ReadonlySet<string> = new Set<string>([
    FRIEND_ART.rowBg,
    FRIEND_ART.btnGold,
    FRIEND_ART.btnDark,
    FRIEND_ART.checkBg,
    FRIEND_ART.inputBg,
]);

/**
 * 按钮「颜色」语义 → 底图名。
 *
 * 别按图名直觉猜：FGUI 里 `颜色,1`（Orange）指向 `TY_btn06`（金色），
 * `颜色,0`（Bule）指向 `TY_btn07`（深色）—— 与 `TY_btn0N` 的编号顺序相反。
 */
export enum FriendButtonColor {
    Dark = 'dark',
    Gold = 'gold',
}

export function friendButtonArt(color: FriendButtonColor): string {
    return color === FriendButtonColor.Gold ? FRIEND_ART.btnGold : FRIEND_ART.btnBlue;
}

/** 按资源名给出该图应使用的 `cc.Sprite._type`。 */
export function friendSpriteType(artName: string): number {
    return FRIEND_ART_SLICED.has(artName) ? COMMON_SPRITE_TYPE.SLICED : COMMON_SPRITE_TYPE.SIMPLE;
}

/** 页签两态底图名（FGUI `组件_弹窗_页签` 的 `button` controller：常态 `TY_btn23` / 选中 `TY_btn20`）。 */
export function friendTabArt(selected: boolean): string {
    return selected ? FRIEND_ART.tabOn : FRIEND_ART.tabOff;
}

// ============================================================
// 置灰
// ============================================================

/** 按是否置灰取 tint（默认取值的唯一入口，避免各处写魔数）。 */
export function friendTint(gray: boolean): readonly [number, number, number] {
    return gray ? COMMON_TINT.GRAY : COMMON_TINT.NORMAL;
}
