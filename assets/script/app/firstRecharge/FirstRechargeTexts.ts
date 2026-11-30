import { COMMON_TEXTS } from '../common/CommonTexts';

/** 首充礼包固定文案：前后缀直接拼接，不含占位符。 */
export const FIRST_RECHARGE_TEXTS = {
    title: '首充礼包',
    gainPrefix: '获得限定皮肤：',
    gainSuffix: '并且连续3天解锁额外奖励',
    dayPrefix: '第',
    daySuffix: '天',
    buyPrefix: '¥',
    claim: COMMON_TEXTS.claim,
    taken: '已领取',
    slotTaken: '已领取',
    slotLocked: '未解锁',
    slotUnbought: '待购买',
    slotClaimable: '可领取',
    countPrefix: 'x',
    empty: '暂无首充配置',
    offline: '未连接游戏服',
    failed: COMMON_TEXTS.requestFailed,
} as const;
