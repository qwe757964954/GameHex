/**
 * 弹体飞行途中绕自身 Z 轴持续自转（纯逻辑，不 import cc）。
 * 篮球天才普攻、运动霸破阵术的弹体转（1 秒 2 圈）；爆锤莲王破阵术只换弹体不转，所以按弹体登记，不做全局开关。
 * 放在模型层而不是 prefab Animation：相位跟事件的 startedAt，池化复用的节点挂 Animation 会接着上一颗的角度；
 * 工程约定用 startedAt + 纯函数算进度，视图不累加 dt；纯函数也能直接单测。
 * 角度 = -360 × 圈数 × 秒数（负值顺时针）：Node 的 Z 欧拉角正值逆时针，球往右飞应顺时针滚。走线性不取模。
 */

/** 一条弹体的自转配置；不登记 = 不转（绝大多数弹体）。*/
export interface IZCBulletSpin {
    /** 每秒转几圈。用户口径「1 秒转 2 圈」⇒ 2。*/
    readonly turnsPerSecond: number;
}

/** 一整圈的角度。 */
export const ZC_BULLET_SPIN_DEGREES_PER_TURN = 360;

/**
 * 第 elapsedSeconds 秒的 Z 欧拉角（度，负值顺时针）。
 * 三个兜底都按「不转」处理：turnsPerSecond 非正 / 非数字 ⇒ 0；elapsedSeconds 非数字 / 负数 ⇒ 0；结果非有限 ⇒ 0。
 * 视图把它写进 setRotationFromEuler，Infinity 会让矩阵变 NaN，子弹消失且无报错。
 */
export function zcBulletSpinDegrees(
    spin: IZCBulletSpin | null | undefined,
    elapsedSeconds: number,
): number {
    if (!spin) return 0;
    const turns = spin.turnsPerSecond;
    if (!Number.isFinite(turns) || turns <= 0) return 0;
    const seconds = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0;
    const degrees = -ZC_BULLET_SPIN_DEGREES_PER_TURN * turns * seconds;
    return Number.isFinite(degrees) ? degrees : 0;
}

/** 转了多少个整圈（测试与调试用；视图不读它）。*/
export function zcBulletSpinTurns(spin: IZCBulletSpin | null | undefined, elapsedSeconds: number): number {
    if (!spin) return 0;
    const turns = spin.turnsPerSecond;
    if (!Number.isFinite(turns) || turns <= 0) return 0;
    const seconds = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0;
    const value = turns * seconds;
    return Number.isFinite(value) ? value : 0;
}
