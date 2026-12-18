import { COMMON_TEXTS } from '../common/CommonTexts';
import { formatRemain } from './MonthCardGiftTable';

export const MONTHCARD_TEXTS = {
    remainPrefix: '剩余',
    remainSuffix: '天',
    descPrefix: '购买有效期持续',
    descSuffix: '天',
    gainLabel: '立即获得',
    dayLabel: '每日领取',
    buyPrefix: '￥',
    renewPrefix: '续费',
    claim: COMMON_TEXTS.claim,
    taken: '已领取',
    dailyNotTaken: '请先领取每日奖励',
    buySuccess: '购买成功',
    empty: '暂无月卡配置',
    offline: '未连接游戏服',
    activityUnavailable: '活动状态未同步，请稍后重试',
    failed: COMMON_TEXTS.requestFailed,
    entryLoadFailed: '月卡内容加载失败',
} as const;

export function remainText(remainMs: number): string {
    const { day, isDayUnit } = formatRemain(remainMs);
    const suffix = isDayUnit ? MONTHCARD_TEXTS.remainSuffix : '';
    return `${MONTHCARD_TEXTS.remainPrefix}${day}${suffix}`;
}
