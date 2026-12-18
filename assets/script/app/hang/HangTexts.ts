export const HJ_TEXTS = {
    title: '征收奖励',

    barLabel: '已征收',

    rewardTitle: '征收奖励',

    maxTimeHint: '当天最长征收8个小时',

    levelHint: '征收最新2星及以上通关的关卡奖励',

    monthCardHint: '购买后征收不限次数',

    quickTitle: '快速征收',

    claimTitle: '领取',

    monthCardPriceFallback: '30元',

    priceTemplate: '{0}元',

    monthCardLabel: '月卡',

    monthCardTitle: '福利月卡',

    dayLeftTime: '今日剩余 ({0}/{1})',

    dayWatchTime: '今日看广告次数:{0}/{1}',

    unlimitedTime: '无限征收',

    fullOneHour: '挂机满一小时可领取',

    claimSuccess: '领取成功',

    monthCardInEffect: '月卡还在有效期内，暂不可重复购买',

    monthCardLockTip: '激活月卡后解锁功能',

    adConfirmContent: '免费扫荡次数已用完，是否观看广告增加1次扫荡机会？(每日最多加{0}/{1}次)',

    adConfirmWatch: '立即观看',

    sweepError: '当前关卡不能扫荡',

    sweepTimesEnough: '每天只能扫荡%s次',

    offlineTip: '网络未连接',

    failedTip: '操作失败，请稍后再试',

    adUnavailable: '广告暂未接入',
} as const;

export type HangTextKey = keyof typeof HJ_TEXTS;

export function hjFormat(template: string, ...args: readonly (string | number)[]): string {
    return template.replace(/\{(\d+)\}/g, (whole, index: string) => {
        const i = Number(index);
        return Number.isInteger(i) && i >= 0 && i < args.length ? String(args[i]) : whole;
    });
}

export function hjFormatPercent(template: string, ...args: readonly (string | number)[]): string {
    let i = 0;
    return template.replace(/%s/g, () => (i < args.length ? String(args[i++]) : '%s'));
}
