export const GET_HERO_TEXTS = {
    entryLabel: '10级领取',
    progress: '({0}/{1})',
    claimed: '领取成功',
    claimFailed: '领取失败',
    offlineWarn: '尚未连接服务器',
    noTaskWarn: '[MainTask] taskMain 表里没有 targetType = 99 的行，「10级领取」隐藏',
    noCmdWarn: '[MainTask] CmdTask 缓存里没有英雄任务，按未完成（0 进度）显示',
} as const;

export const MAIN_TASK_TEXTS = {
    entryLabel: '任务',
    detailTitle: '任务详情',
    goBtn: '前往',

    claimed: GET_HERO_TEXTS.claimed,
    claimFailed: GET_HERO_TEXTS.claimFailed,
    offlineWarn: GET_HERO_TEXTS.offlineWarn,
    noTaskWarn: '[MainTask] 没有可展示的主线任务（已全部领取，或 CmdTask 缓存未到）',
    noCmdWarn: '[MainTask] CmdTask 缓存里没有这条主线任务，入口隐藏',
} as const;
