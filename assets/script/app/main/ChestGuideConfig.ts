/**
 * 战斗宝箱功能引导（`open` 表 701 解锁后播一次）。
 *
 * ## 为什么是旁支步
 *
 * 解锁时机由 pvp 异步据点通关决定（`open` 701 的条件是 `territoryLevel`），既不落在主线上、
 * 也可能永远不触发（没打据点的玩家），而且老号重登时早已解锁。把这两步塞进 `nextStep` 链会让
 * 「行前缀 = 已完成前缀」的游标算歪，也会把不打据点的玩家永久卡在功能提示上 ——
 * 所以按 `guideStep.triggerType = event` 的旁支步配，由主城页在解锁那一拍点名播放。
 *
 * ## 两步各自在等什么
 *
 * | 步 | 焦点 | 完成判据 | 谁上报 |
 * | --- | --- | --- | --- |
 * | `9-1` | 底栏宝箱 icon | `chestPanelOpened` | `MainPage.setChestPanelOpen(true)` |
 * | `9-2` | 宝箱栏第一颗「解锁」按钮 | `chestUnlockTapped` | `MainPage.onChestAction`（解锁路径） |
 *
 * `9-2` 的完成判据刻意用「点了栏位那颗按钮」而不是「解锁请求成功」：栏位按钮点下去会弹
 * 宝箱详情弹窗，而引导层压在弹窗之上（5-2/5-3 就是靠这个挖孔高亮卡牌页里的控件）。
 * 若等到详情里的「解锁」才算完成，光圈会留在被弹窗盖住的栏位上、孔外还不吃点击，
 * 玩家反而点不动详情 —— 所以点完栏位就把引导收掉，后面那一下交给弹窗自己。
 */

/** 引导要挖孔的两处控件（`GuideFocusAnchor.key`，锚点由视图 / 页面运行时挂上）。 */
export const CHEST_GUIDE_FOCUS = {
    /** 底栏宝箱 icon（`BottomHud/ChestEntry`）。 */
    entry: 'MainChest/Entry',
    /** 宝箱栏里第一颗待解锁槽位的按钮（`ChestBar` 每次 render 时选出来）。 */
    unlock: 'MainChest/Unlock',
} as const;

/** 两个旁支步的 stepId（与 `X-新手引导.xlsx`「新手引导步骤」一致）。 */
export const CHEST_GUIDE_STEPS = {
    open: '9-1',
    unlock: '9-2',
} as const;

/** 台词组 id（`guideDialog.group`）；`9-1` 用第一组、`9-2` 用第二组。 */
export const CHEST_GUIDE_DIALOGS = {
    open: 'D16',
    unlock: 'D17',
} as const;

/**
 * 解锁后到拉引导之间等多久（秒）。
 *
 * 宝箱入口解锁时有一段生成动画（`CHEST_ENTRY_POP_SECONDS`，0 → 1.15 → 1），动画期间节点
 * `scale` 是 0 附近，这帧挖出来的孔只有几个像素。等它落位再请引导，孔才对准 icon。
 */
export const CHEST_GUIDE_START_DELAY_SECONDS = 0.5;
