import { ZCGameStatus } from '../model/ZCGameTypes';

/**
 * 结算「胜负 UI 特效」的样式口径（零 `cc` 运行时依赖）。需求：「判定出胜负时，地块翻转的结算动画同步播放，胜利 / 失败播对应 UI，
 * 特效匹配屏宽 720、填充整个宽度，持续时间和地块翻转结算动画一致」。
 * 尺寸 / 时长 / 居中的换算在 `ZCUISpineBannerStyle`（与「开局对战」共用），这里只留结算独有的：播哪一段、播多久。
 * 「地块翻转的结算动画」= `ZCVictorySweep` 三段式扫场，总时长由 `victorySweepDuration(stepCount)` 给；**不复制**那段公式。
 */

/**
 * 特效中心相对屏幕中心的竖直偏移（逻辑 px，正数 = 上移）。 
 * 0 = 屏幕正中。胜负横幅是整屏通报，压在正中比贴顶更符合「结算演出」的观感； 真要挪位置只改这一个数，别去改视图里的锚点计算。
 */
export const ZC_OUTCOME_EFFECT_CENTER_OFFSET_Y = 0;

/**
 * 胜利 / 失败的动画名。
 * 来自 `胜利失败UI特效/ddz_sgfc_sl_ani` 骨架本身：`.skel` 里只有 `ddz_sgfc_sl_ani` / `ddz_sgfc_sb_ani` 两段，
 * 与 atlas 的 `sl`（shengli）/ `sb`（shibai）两个 slot 对应。**不是**按文件名猜的。
 */
export const ZC_OUTCOME_WIN_ANIMATION = 'ddz_sgfc_sl_ani';
export const ZC_OUTCOME_LOSE_ANIMATION = 'ddz_sgfc_sb_ani';

/** 结算画面状态 → 播哪一段；非胜负态（平局 / 还在打）返回空串 = 不播。 */
export function zcOutcomeAnimationOf(status: string | null | undefined): string {
    if (status === ZCGameStatus.Victory) return ZC_OUTCOME_WIN_ANIMATION;
    if (status === ZCGameStatus.Defeat) return ZC_OUTCOME_LOSE_ANIMATION;
    return '';
}

/**
 * 结算胜负特效的时长（秒）：就是地块翻转那段。 
 * 抽成函数只为让「时长必须来自扫场」这条在用例里能直接断言，不另存一份数字。 `sweepSeconds <= 0`（扫场没播 / 整盘无可染格子）返回 0 = 调用方不播。
 */
export function zcOutcomeEffectSeconds(sweepSeconds: number): number {
    return Number.isFinite(sweepSeconds) && sweepSeconds > 0 ? sweepSeconds : 0;
}
