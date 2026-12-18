import { COMMON_TEXTS } from '../common/CommonTexts';

export const CL_TEXTS = {
    detailButton: '详细排名>',
    goBuildButton: '前往提升>',
    colRank: '排名',
    colReward: '基础奖励',
    colConditionFallback: '战力要求',
    powerLabelFallback: '战斗力:',
    myRankLabel: '我的名次:',
    footerTip: '排行榜奖励将于多钱活动结束后次日0：00通过邮件发放',
    soldOut: '已售罄',
    detailColRank: '排名',
    detailColPlayer: '玩家信息',
    detailColPower: '战力',

    countdownSuffix: '后刷新',
    positionTemplate: '第{0}名',
    notInRank: '未上榜',
    limitSaleTemplate: '限购{0}/{1}',
    conditionTitle: '要求',
    conditionText0: '{0}达到{1}',
    conditionText1: '{0}达{1}',
    discountSuffix: '折',

    offlineTip: '网络未连接',
    failedTip: COMMON_TEXTS.requestFailed,
    claimSuccess: '领取成功',
    notReachedTip: '尚未达到领取条件',
    alreadyClaimedTip: '该奖励已领取',
    payUnavailable: '支付暂未接入',
    helpUnavailable: '帮助说明暂未接入',
} as const;
