/**
 * 「生成抖动」的两段脉冲曲线（纯函数，零 `cc`）。
 *
 * 单位出生与建筑生成共用同一条；两边分属 app/zcds 与 app/territory，不能互相 import，
 * 所以曲线落在 core（同 HexFlipPresentation）。改这里会同时影响对局与领地。
 *
 * 形状：「Y 拉 1+stretch 回落 → X 拉 1+stretch 回落」，每段 SPAWN_SHAKE_PHASE_SECONDS：
 *     t ∈ [0,1] → 1 + stretch · sin(πt)   // 两端零斜率，没有尖点
 *
 * ⚠️ 段外恒 1，但调用方仍必须显式停表，否则「已用时」会一直涨。
 */

/** 单位出生抖动拉伸量：0.1（110%）。 */
export const SPAWN_SHAKE_STRETCH = 0.1;

/** 建筑类抖动拉伸量：0.2（120%）；建筑生成 / 按钮 / 宝箱落点共用。 */
export const BUILDING_SHAKE_STRETCH = 0.2;

/** 单段（Y 或 X）抖动时长（秒）。 */
export const SPAWN_SHAKE_PHASE_SECONDS = 0.12;

/** 两段总时长（秒）；超过即应复位。 */
export const SPAWN_SHAKE_TOTAL_SECONDS = SPAWN_SHAKE_PHASE_SECONDS * 2;

/** 单段脉冲：`t ∈ [0,1]` 内 `1 → 1+stretch → 1`，入参先钳到边界。 */
export function spawnShakePulse(t: number, stretch: number = SPAWN_SHAKE_STRETCH): number {
    const k = t < 0 ? 0 : t > 1 ? 1 : t;
    return 1 + stretch * Math.sin(Math.PI * k);
}

/** 前段 Y 缩放（`0~PHASE`），之后恒 1。 */
export function spawnShakeScaleY(elapsedSeconds: number, stretch: number = SPAWN_SHAKE_STRETCH): number {
    return spawnShakePulse(elapsedSeconds / SPAWN_SHAKE_PHASE_SECONDS, stretch);
}

/** 后段 X 缩放（`PHASE~2PHASE`），之前恒 1。 */
export function spawnShakeScaleX(elapsedSeconds: number, stretch: number = SPAWN_SHAKE_STRETCH): number {
    return spawnShakePulse(
        (elapsedSeconds - SPAWN_SHAKE_PHASE_SECONDS) / SPAWN_SHAKE_PHASE_SECONDS, stretch);
}
