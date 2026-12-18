import { formatPlaceholders } from '../../core/text/Placeholder';
import { COMMON_TEXTS } from '../common/CommonTexts';

export const GIFT_TEXTS = {
    free: '免费',
    empty: '暂无可购买的商品',
    offline: '网络未连接，请稍后再试',
    failed: COMMON_TEXTS.requestFailed,
    buyOk: '购买成功',
    limitSale: '限购 {0}/{1}',
    discount: '{0}折',
    currency: '幻灵玉',
    payMissing: '支付功能尚未接入',
} as const;

export const RECHARGE_TEXTS = {
    tabTotal: '累计充值',
    tabAdvanced: '充值好礼',
    tabDailyRound1: '60档',
    tabDailyRound2: '300档',

    totalRowTitle: '充值{0}元 ({1}/{0})',
    progressText: '{0}/{1}',
    btnClaim: COMMON_TEXTS.claim,
    btnGoto: '前往',
    taken: '已领取',

    dailyRowTitle: '第{0}天充值获取{1}金币',
    dailyAccDay: '累计{0}天',
    dailyLocked: '未解锁',
    dailyGoto: '去充值',
} as const;

export function formatText(template: string, ...args: readonly (string | number)[]): string {
    return formatPlaceholders(template, args, { missing: 'keep', nullish: 'string' });
}
