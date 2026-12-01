import type { ZCDefenceWaveProgress } from '../model/ZCGameModel';

/**
 * 塔防模式首领波来袭预警特效样式配置（不依赖引擎运行时）。
 * 预制体按导出画布尺寸等比缩放以铺满 720 屏幕宽度，确保动画最宽帧恰好契合屏幕边缘；运行时仅负责播完销毁。
 */

/** 预警骨骼动画片段名称，需与骨骼数据文件内建动画名严格一致。 */
export const ZC_BOSS_WARNING_ANIMATION = 'ddz_jinggao_ani';

/**
 * 特效中心相对屏幕中心的竖直偏移（逻辑 px，正数 = 上移）。
 *
 * 0 = 屏幕正中。这条横幅是「警告」，压正中比贴顶更有存在感；而且 BOSS 波的首领血条
 * 在左上角（`ZCHudBossPanel`），正中不挡它。要挪位置只改这一个数。
 */
export const ZC_BOSS_WARNING_CENTER_OFFSET_Y = 0;

/** 无法读取动画片段时长时的兜底存活时间（秒），避免节点滞留在界面上。 */
export const ZC_BOSS_WARNING_FALLBACK_SECONDS = 3;

/**
 * 判断当前帧是否应当触发首领波预警：
 * 1. 当前对局为塔防模式且存在波次进度；
 * 2. 当前波次标记为首领波；
 * 3. 本波次编号尚未播放过预警（按 waveId 去重，避免同帧重播或多首领波漏播）。
 */
export function zcShouldPlayBossWarning(
    progress: Pick<ZCDefenceWaveProgress, 'currentWaveId' | 'currentWaveIsBoss'> | null | undefined,
    playedWaveId: number | null,
): boolean {
    if (!progress || progress.currentWaveIsBoss !== true) return false;
    const waveId = progress.currentWaveId;
    if (typeof waveId !== 'number' || !Number.isFinite(waveId)) return false;
    return waveId !== playedWaveId;
}
