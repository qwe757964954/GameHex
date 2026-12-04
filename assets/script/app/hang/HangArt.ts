/**
 * 挂机模块美术路径与图名表。
 *
 * 2026-11 蓝湖稿把弹窗整套切图（`hj_ui_*`）按设计尺寸直接烘进 `Hang.prefab`，运行时不再
 * 按名加载；本表只保留仍被 prefab 引用的 3 张旧 FGUI 图，做对账用。
 * 所有路径都相对 resources，加载前确认大小写。
 */

import {
    COMMON_ART_ROOT,
    FRIEND_ART_ROOT,
    HANG_ART_ROOT as ART_HANG_ROOT,
    RESOURCE_ICON_ART_ROOT as ART_RESOURCE_ICON_ROOT,
    spriteFramePath,
} from '../ArtPaths';
import { COMMON_SHARED_ART, COMMON_SPRITE_TYPE } from '../common/CommonArt';

/** 征收自有图目录（运行时相对 `resources` 的路径）。 */
export const HJ_ART_ROOT = ART_HANG_ROOT;

/**
 * 仍被 `Hang.prefab` 引用的旧 FGUI 图（`key` → 文件名，不含扩展名）。
 *
 * 其余旧切图（头部底图 / 进度条 / 月卡条 / 奖励区 / 主界面入口…）已随蓝湖稿下线删除；
 * 新稿切图是 `hj_ui_*`，按设计尺寸烘在 prefab 里，不做九宫拉伸。
 */
export const HJ_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    /** 「看视频」小图标 39×28（FGUI `公用0/图片/散件_img/img_video.png`），挂在 `SweepBtn/AdIcon`（恒隐藏）。 */
    ad: 'hj_ad',
    /** 倍率切换上的小箭头 34×36（FGUI `公用0/图片/装饰_texture/zhek_2.png`），挂在 `GearSwitch/Arrow/Icon`。 */
    gearIcon: 'hj_gear_icon',
    /** 「MAX」角标 44×21（FGUI `公用0/图片/标签_tag/tag_ZiTi_MAX.png`），挂在 `MaxBadge`（到顶时点亮）。 */
    tagMax: 'hj_tag_max',
});

/** 自有图的 key 类型。 */
export type HangArtKey = keyof typeof HJ_ART_NAMES;

/**
 * `cc.Sprite._type` 的取值（生成器 / 页面共用，避免各处写魔数）。
 *
 * `SIMPLE = 0`；`_sizeMode` 恒为 `CUSTOM = 0`（被渲染组件会回写 `contentSize` 的坑）。
 * 蓝湖稿切图全部按设计尺寸直出，没有九宫（`SLICED = 1`）。
 */
export const HJ_SPRITE_SIMPLE = COMMON_SPRITE_TYPE.SIMPLE;

/** 自有图的 `resources.load` 路径（带 `/spriteFrame`）。 */
export function hjArtPath(key: HangArtKey): string {
    return spriteFramePath(HJ_ART_ROOT, HJ_ART_NAMES[key]);
}

/** 自有图的 `{ root, name }` 形态（给统一装配函数用）。 */
export function hjArtRef(key: HangArtKey): { root: string; name: string } {
    return { root: HJ_ART_ROOT, name: HJ_ART_NAMES[key] };
}

// 跨模块复用（md5 同源，不另存第二份）

/** 弹窗底板 626×903（九宫 `129,128,123,36`）。 */
export const HJ_SHARED_PANEL_BG = { root: COMMON_ART_ROOT, name: 'ui/panel/cu_panel_window_01_9gong' } as const;
/** 弹窗标题底条 344×81（九宫 `171,20,16,40`，居中挂在弹窗顶部、上半截露在弹窗外面）。 */
export const HJ_SHARED_PANEL_TITLE = COMMON_SHARED_ART.panelTitleBrown;
/** 「快速征收」按钮底图 224×79（**非**九宫；FGUI `TY_btn23` 没有 `scale9grid`）。 */
export const HJ_SHARED_BTN_SWEEP = { root: COMMON_ART_ROOT, name: 'ui/button/cu_ty_btn23' } as const;
/** 「领取」按钮底图（`颜色=1` 橙，九宫 `14,11,4,12`）。 */
export const HJ_SHARED_BTN_GOLD = { root: COMMON_ART_ROOT, name: 'ui/button/cu_ty_btn06' } as const;
/** 「领取」按钮底图（`颜色=0` 蓝，九宫 `15,11,4,9`）—— 本轮用不到，留着备切换。 */
export const HJ_SHARED_BTN_DARK = { root: FRIEND_ART_ROOT, name: 'fd_btn_dark' } as const;
/** 弹窗关闭键 60×60（**非**九宫）。 */
export const HJ_SHARED_CLOSE = { root: COMMON_ART_ROOT, name: 'ui/close/cu_btn_close_01' } as const;
/** 普通红点（圆点）。 */
export const HJ_SHARED_RED_DOT = COMMON_SHARED_ART.redDot;
/** 数字红点（椭圆底 + 数字）。 */
export const HJ_SHARED_RED_DOT_NUM = COMMON_SHARED_ART.redDotNum;
/** 「新」角标红点。 */
export const HJ_SHARED_RED_DOT_NEW = COMMON_SHARED_ART.redDotNew;

/** 复用的 `{root,name}` → `resources.load` 路径。 */
export function hjSharedPath(ref: { root: string; name: string }): string {
    return spriteFramePath(ref.root, ref.name);
}

// 货币图标（`roleProperty`，`iconIsPath = false`）

/**
 * `roleProperty` 图标目录（FGUI 裸组件名 → 落这里）。
 *
 * 值转发 `ArtPaths.RESOURCE_ICON_ART_ROOT`（**唯一真源**）：这个字面量曾在
 * `LayerActivityArt` / 本模块 / `gift` 注释里各写一份，改目录时要同时改多处。
 */
export const HJ_RESOURCE_ICON_ROOT = ART_RESOURCE_ICON_ROOT;

/**
 * 快速征收按钮上那个体力小图标的资源名。
 *
 * `roleProperty.end = 9`，`icon` 存的是 FGUI 裸名 **`图标_体力`**（不是路径）
 * ⇒ 只能落 `icons/resource/`。这张图是**追加迁移**进来的（按「用到的表」
 * 逐条对账时最容易漏的一张）—— 漏了不报错、按钮上永远留一块白。
 */
export const HJ_COST_ICON_NAME = '图标_体力';

/** 体力图标的加载路径。 */
export const HJ_COST_ICON_PATH = spriteFramePath(HJ_RESOURCE_ICON_ROOT, HJ_COST_ICON_NAME);

// 品质框（与七日 / 礼包 / 活动 / 战令同一套）

/** 品质框统一在 `common/QualityFrameArt`，这里只转发，不重算。 */
export {
    QUALITY_FRAME_ROOT,
    QUALITY_FRAME_NAMES,
    qualityFrameLevel,
    qualityFrameName,
    qualityFramePath,
} from '../common/QualityFrameArt';

/**
 * 奖励图标的两支分流真源在 `common/RewardIcon`：
 *
 * 奖励里混着两类东西：
 *
 * | 来源 | `icon` 存的是 | 怎么解析 |
 * |---|---|---|
 * | `item` 表（`iconIsPath = true`） | 相对 `resources` 的路径 `icons/item/xxx` | 直通，只认 `icons/` 前缀 |
 * | `roleProperty` 表（`iconIsPath = false`） | FGUI 裸组件名 `图标_体力` | 落 `icons/resource/<name>` |
 *
 * 调用方直接 import `common/RewardIcon`；本文件不再保留图标转发。
 */
