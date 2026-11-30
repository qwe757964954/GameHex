import { COMMON_TEXTS } from '../common/CommonTexts';

/** 七日狂欢固定文案。带 {0} 模板由调用方 replace。 */
export const SEVEN_DAY_TEXTS = {
    title: '七日狂欢',
    timePrefix: '剩余时间:',
    pointLabel: '当前积分',
    dayPrefix: '第',
    daySuffix: '天',
    dayLocked: '未开启',
    taskUndone: '未完成',
    taskGoto: '前往',
    taskClaim: COMMON_TEXTS.claim,
    taskTaken: '已领取',
    shopFree: '免费',
    shopBuy: '购买',
    shopSoldOut: '已售空',
    taskProgress: '({0}/{1})',
    taskFight: '通关第{0}关',
    taskUnFight: '未通关',
    discount: '{0}折',
    countPrefix: 'x',
    empty: '暂无活动配置',
    offline: '未连接游戏服',
    failed: COMMON_TEXTS.requestFailed,
    gotoMissing: '该功能暂未开放',
} as const;
