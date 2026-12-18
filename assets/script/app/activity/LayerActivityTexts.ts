import { COMMON_TEXTS } from '../common/CommonTexts';

export const ACTIVITY_TEXTS = {
    title: '每日任务',
    coinLabel: '周活跃',
    taskUndone: '未完成',
    taskGoto: '前往',
    taskClaim: COMMON_TEXTS.claim,
    taskTaken: '已领取',
    taskProgress: '({0}/{1})',
    empty: '暂无活动配置',
    offline: '未连接游戏服',
    failed: COMMON_TEXTS.requestFailed,
    notOpen: '活动暂未开启',
    boxMissing: '进度数据未同步',
    boxRewardEmpty: '该宝箱暂无奖励',
} as const;
