import { COMMON_TEXTS } from '../common/CommonTexts';

export const STORE_TEXTS = {
    offline: '尚未连接服务器，请先登录游戏',
    requestFailed: COMMON_TEXTS.requestFailed,
    keyNotEnough: '金钥匙不足',
    costNotEnough: '货币不足',
    soldOut: '已售罄',
    coolingDown: '冷却中，请稍后再试',
    gachaTip: '是否花费{0}钻石进行抽奖？',
    probabilityTitle: '概率说明',
    probabilityMustHeading: '必得奖励',
    probabilityRareHeading: '稀有奖励',
    probabilityGuaranteeHeading: '保底说明',
    probabilityConfirm: '确定',
    probabilityEmpty: '该宝箱未配置奖励',
    adNotReady: '广告暂不可用，请稍后再试',
    adUsedUp: '今日观看次数已用完',
} as const;

export const STORE_GIFT_FREE_UNAVAILABLE =
    '免费领奖需要 RequestRoleGuanKaGiftGetFree 协议，本端尚未生成该协议';

export const STORE_GIFT_PAGING_UNAVAILABLE = '礼包翻页尚未接入（本端礼包段目前只落了 1 档）';

export function formatRate(rate: number): string {
    const value = Number.isFinite(rate) ? rate : 0;
    const text = value.toFixed(4).replace(/\.?0+$/, '');
    return `${text === '' ? '0' : text}%`;
}

export function formatProbabilityPercent(share: number): string {
    const value = Number.isFinite(share) && share > 0 ? share : 0;
    const percent = Number((value * 100).toFixed(2));
    return `${Number.isFinite(percent) ? percent : 0}%`;
}
