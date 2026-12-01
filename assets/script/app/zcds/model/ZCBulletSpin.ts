/**
 * 弹体「飞行途中绕自身 Z 轴持续自转」（纯逻辑，不 import 任何 `cc`）。
 *
 * 用户口径（2026-11-30 第 65 批）：
 *   · 篮球（篮球天才普攻）「子弹移动中带白色拖尾，篮球自身的 Z 轴会持续旋转，1 秒转 2 圈」
 *   · 橄榄球（运动霸破阵术）同上
 *   · 榴莲（爆锤莲王破阵术）只换弹体、**不转** —— 所以这是按弹体登记的可选项，不是全局开关。
 *
 * 为什么在模型层做纯函数、而不是在 prefab 里挂 Animation：
 *   ① 与抖动同一条理由 —— 相位跟的是**事件**的 `startedAt`，不是节点的时钟。
 *      池化复用的特效节点寿命比事件长，挂 Animation 会让第二颗一上来就接着上一颗的角度；
 *   ② 工程约定「动画用 `startedAt` + 纯函数计算进度」，视图不累加 `dt`；
 *   ③ 纯函数能直接单测「0.25s 正好半圈」这种算术，不需要引擎。
 *
 * 口径：角度 = −360 × 圈数 × 秒数（**负值 = 顺时针**）。
 *   `cc.Node` 的 Z 欧拉角正值是逆时针，而球往右飞时视觉上应该顺时针滚（贴着地面滚的样子），
 *   所以这里取负号。走线性（不取模）：节点只关心最终角度，取模反而会在两圈之间多算一次除法。
 */

/** 一条弹体的自转配置；不登记 = 不转（绝大多数弹体）。*/
export interface IZCBulletSpin {
    /** 每秒转几圈。用户口径「1 秒转 2 圈」⇒ 2。*/
    readonly turnsPerSecond: number;
}

/** 一整圈的角度。 */
export const ZC_BULLET_SPIN_DEGREES_PER_TURN = 360;

/**
 * 第 `elapsedSeconds` 秒的 Z 欧拉角（度，负值 = 顺时针）。
 *
 * 三个兜底，都是「不转」而不是「转歪」：
 *   · `turnsPerSecond` 非正 / 非数字 ⇒ 0（写错一个 0 不该让整颗子弹停摆或疯转）；
 *   · `elapsedSeconds` 非数字 / 负数 ⇒ 按 0 取（事件还没开始）；
 *   · 结果非有限 ⇒ 0。视图把它写进 `setRotationFromEuler`，`Infinity` 会让整个变换矩阵变成 NaN，
 *     表现是**子弹从屏幕上消失**、且一行报错都没有。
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
