import { COMMON_TEXTS } from '../common/CommonTexts';

export const BT_TYPE_SIGN_IN = 2;
export const BT_TYPE_LEVEL_FUND = 3;
export const BT_TYPE_PASS = 4;
export const BT_TYPE_LOTTERY1 = 5;
export const BT_TYPE_LOTTERY2 = 6;

export const BT_TEXTS = {
    tabLevelFund: '等级基金',
    tabSignIn: '七日登录',
    tabEnd: '通行证',
    tabPass: '过关令',

    countdownPrefix: '活动倒计时:',
    activityEnd: '活动已结束',

    consumedLabel: '已消耗：',
    expValuePrefix: '',

    unlockTitle: '激活战令',
    unlockHintBasic: '激活基础战令，预计可以获得奖励:',
    unlockHintAdvanced: '激活豪华战令，预计可以获得奖励:',

    freeTitle: '今日福利',

    needMoney: '￥{0}',

    alreadyOpen: '指挥官已经开通该档位了，不能重复开通哦~',

    errAlreadyOpen: '该战令已购买',
    errNotOpen: '战令未开启',
    errNotMaxLevel: '战令未达最大等级',
    errRewardNotAllTaken: '战令奖励未全部领取',
    errAlreadyRewarded: '战令奖励已领取',
    errLevelNotCondition: '战令等级不满足条件',

    offlineTip: '网络未连接',
    failedTip: COMMON_TEXTS.requestFailed,
} as const;
export function btFormat(template: string, ...args: readonly (string | number)[]): string {
    let out = template;
    for (let i = 0; i < args.length; i++) {
        out = out.replace(`{${i}}`, `${args[i]}`);
    }
    return out;
}

export function btMoneyText(rmb: number): string {
    return btFormat(BT_TEXTS.needMoney, rmb);
}

export function btCountdownText(remainText: string): string {
    return `${BT_TEXTS.countdownPrefix}${remainText}`;
}

export function btUnlockHint(isAdvanced: boolean): string {
    return isAdvanced ? BT_TEXTS.unlockHintAdvanced : BT_TEXTS.unlockHintBasic;
}

const TAB_LABEL_BY_TYPE: Readonly<Record<number, string>> = Object.freeze({
    [BT_TYPE_LEVEL_FUND]: BT_TEXTS.tabLevelFund,
    [BT_TYPE_SIGN_IN]: BT_TEXTS.tabSignIn,
    [BT_TYPE_PASS]: BT_TEXTS.tabPass,
});

export function btTabLabel(type: number): string {
    return TAB_LABEL_BY_TYPE[type] ?? BT_TEXTS.tabEnd;
}
