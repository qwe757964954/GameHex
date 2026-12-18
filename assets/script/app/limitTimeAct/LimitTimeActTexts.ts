import { COMMON_TEXTS } from '../common/CommonTexts';

export const LIMIT_TIME_TEXTS = {
    title: '限时活动',
    tabTask: '每日任务',
    tabDayGift: '每日礼包',
    tabLimitBuy: '限购',
    tabTaskDesc: '完成任务即可领取丰富奖励',
    tabDayGiftDesc: '每日限购超值礼包',
    tabLimitBuyDesc: '限时折扣，售完即止',
    taskGoto: '前往',
    taskClaim: COMMON_TEXTS.claim,
    taskTaken: '已领取',
    taskUndone: '未完成',
    goodsBuy: '购买',
    goodsSoldout: '售罄',
    limitSale: '限购 {0}/{1}',
    discount: '{0} 折',
    remainTime: '剩余时间 {0}',
    actEnd: '活动已结束',
    notOpen: '活动暂未开启',
    offline: '未连接游戏服',
    failed: COMMON_TEXTS.requestFailed,
} as const;