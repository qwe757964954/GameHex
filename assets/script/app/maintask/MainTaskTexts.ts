/** 主线任务与「10级领取」HUD 的全部文案（唯一出口，静态文案与 FGUI 原稿一致）。 */

/** 「10级领取」HUD（prefab `ui/MainTask/GetHeroEntry`）。 */
export const GET_HERO_TEXTS = {
    /** 角标文案。 */
    entryLabel: '10级领取',
    /** 进度文案模板；拼接走 `MainTaskTable.progressTextOf`。 */
    progress: '({0}/{1})',
    /** 领奖成功。 */
    claimed: '领取成功',
    /** 领奖失败（服务端拒绝 / 网络异常）。 */
    claimFailed: '领取失败',
    /** 未连接服务器：一个包都没发，不能混用「领取失败」。 */
    offlineWarn: '尚未连接服务器',
    /** 表里没配 `targetType = 99` 时的控制台日志（界面直接隐藏）。 */
    noTaskWarn: '[MainTask] taskMain 表里没有 targetType = 99 的行，「10级领取」隐藏',
    /** 表里有任务但服务端还没推 `CmdTask` 时的日志。 */
    noCmdWarn: '[MainTask] CmdTask 缓存里没有英雄任务，按未完成（0 进度）显示',
} as const;

/**
 * 主线任务详情弹窗（`MainTaskDetail`）与主界面入口（`MainTaskEntry`）的文案。
 * 领奖三态与「10级领取」共用同一份字面量（同一协议、同一失败分类），不要各写一遍。
 */
export const MAIN_TASK_TEXTS = {
    /** 主界面左侧任务按钮。 */
    entryLabel: '任务',
    /** 弹窗标题（FGUI `popBg` 的 `title`）。 */
    detailTitle: '任务详情',
    /** 「前往」按钮文字（FGUI `btn_go` 的 `Button title`）。 */
    goBtn: '前往',

    /**
     * 「前往」点击后的提示。
     * 旧版按 taskId 分派跳转；本工程未接 `CtrlJumpView`（同礼包 / 征收），只留接线口。
     */
    jumpNotWired: '跳转未接入',
    /** 领奖成功（`CmdTakeMainTaskRewardRspMsg` 回来）。 */
    claimed: GET_HERO_TEXTS.claimed,
    /** 领奖失败（服务端拒绝 / 网络异常）。 */
    claimFailed: GET_HERO_TEXTS.claimFailed,
    /** 未连接服务器（`GameNet.isConnected === false` ⇒ 一个包都没发）。 */
    offlineWarn: GET_HERO_TEXTS.offlineWarn,
    /** 找不到可展示的主线任务（全表已领完 / 缓存未到）时打给控制台的日志。 */
    noTaskWarn: '[MainTask] 没有可展示的主线任务（已全部领取，或 CmdTask 缓存未到）',
    /** 表里有任务但缓存里没有该 `resId` 行时的日志。 */
    noCmdWarn: '[MainTask] CmdTask 缓存里没有这条主线任务，入口隐藏',
} as const;
