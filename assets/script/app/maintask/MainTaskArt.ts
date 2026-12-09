/** 本模块图 key → 相对 `assets/resources/image/` 的路径；公共弹窗皮复用 `common/ui/panel/`，不复制副本。 */
export const MT_ART_NAMES: Readonly<Record<string, string>> = Object.freeze({
    // 「10级领取」HUD
    /** 进度条底（九宫）。 */
    valueBg: 'maintask/mt_value_bg',
    /** 顶部挂饰（故意高出组件上沿）。 */
    pic02: 'maintask/mt_jllq_pic02',
    /** 右下标底。 */
    pic03: 'maintask/mt_jllq_pic03',
    /** 背衬。 */
    pic04: 'maintask/mt_jllq_pic04',

    // 主线任务详情弹窗
    /** 弹窗底（公共图，九宫）。 */
    panelWindow: 'common/ui/panel/bg',
    /** 木质招牌（公共图，无九宫）。 */
    titleWood: 'common/ui/panel/title',
    /** 关闭按钮（无九宫）。 */
    btnClose: 'maintask/mt_btn_close',
    /** 奖励底板（无九宫）。 */
    detailFrame: 'maintask/mt_detail_frame',
    /** 「前往」按钮底（无九宫）。 */
    btnGo: 'maintask/mt_detail_btn',

    // 主线任务入口 HUD
    /** 入口底图（整图直铺：左绿块 + 右深灰条，不是九宫）。 */
    entryBg: 'maintask/mt_entry_tab',
    /** 入口图标（笔记 + 铅笔，48×44，画在左绿块里）。 */
    entryIcon: 'maintask/mt_entry_icon',
    /** 宝箱装饰（无九宫）。 */
    chest: 'maintask/mt_chest',
});

/** 需要 `Sprite._type = SLICED` 的图（与 `.meta` border 双向对账，单测 C3）；其余整图直铺，无九宫。 */
export const MT_ART_SLICED: ReadonlySet<string> = new Set<string>([
    'valueBg',
    'panelWindow',
]);

/** 平铺图：本模块没有；空集合仍要保留（生成器内核缺这个常量会 throw）。 */
export const MT_ART_TILED: ReadonlySet<string> = new Set<string>([]);
