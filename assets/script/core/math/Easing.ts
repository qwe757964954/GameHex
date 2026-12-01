/**
 * 缓动公共件（与 `cc.easing` 同名同值，但**零 `cc` 依赖**）。
 *
 * ## 为什么要单独一份
 *
 * `model/` 与 `core/` 的纯逻辑会被 node 侧用例直接 `import`（`tests/helpers/*` 直连真源，
 * 不走 `cc` 桩）。只要有一处 `import { easing } from 'cc'`，整条依赖链上的用例都会
 * `Cannot find module 'cc'` —— 而这类失败和「算法算错了」长得一模一样，很容易被误判成逻辑 bug。
 *
 * 所以表现层算曲线一律走这里，**`tween` / `Tween<Vec3>` 那类才留在视图层**。
 *
 * ## 与 `cc.easing` 的等价性
 *
 * 逐条手抄 `cc.easing` 的**同一写法**（不是化简后的等价式），保证浮点末位也一致。
 * 首帧 `f(0) === 0` 全部精确成立；末帧 `f(1) === 1` 除 `sineIn` 外也精确成立 ——
 * `sineIn(1) = 1 − cos(π/2)`，而 `cos(π/2)` 在 IEEE 下是 `6.1e-17` 不是 0，
 * 所以它落在 `0.9999999999999999`。**别为此在 `k >= 1` 处夹紧**：`sineOut(2·phase)`、
 * `sineInOut(2·k)` 这类呼吸曲线就是靠参数越界往返的，一夹就抹平振荡。
 * 越界不夹紧 —— 夹不夹是调用方的事（`clamp01` / `clamp01Finite` 见 `./Scalar`）。
 */

/** 匀速。`linear(k) = k` */
export function linear(k: number): number {
    return k;
}

/** 二次缓入（前慢）。`k²` */
export function quadIn(k: number): number {
    return k * k;
}

/** 二次缓出（后慢）。`k·(2−k)`，末帧正好 1。 */
export function quadOut(k: number): number {
    return k * (2 - k);
}

/** 三次缓入（前极慢）。`k³` */
export function cubicIn(k: number): number {
    return k * k * k;
}

/** 三次缓出（后极慢）。`(k−1)³ + 1`，与 `1 − (1−k)³` 逐位相等（符号翻转在 IEEE 下精确）。 */
export function cubicOut(k: number): number {
    const m = k - 1;
    return m * m * m + 1;
}

/** 正弦缓入。`1 − cos(k·π/2)`，首帧正好 0。 */
export function sineIn(k: number): number {
    return 1 - Math.cos(k * Math.PI / 2);
}

/** 正弦缓出。`sin(k·π/2)`，末帧正好 1。 */
export function sineOut(k: number): number {
    return Math.sin(k * Math.PI / 2);
}

/**
 * 正弦进出。`0.5·(1 − cos(k·π))`
 *
 * 注意和「正弦缓出取 2 倍相位」的区别：`sineOut(2k) = sin(k·π)` 会**先增后减**，
 * 常被用来做「往返呼吸」；`sineInOut` 是单调的 S 形。两者别互相替换。
 */
export function sineInOut(k: number): number {
    return 0.5 * (1 - Math.cos(k * Math.PI));
}

/** 平滑阶跃（smoothstep）。`k²·(3 − 2k)`，两端导数为 0。 */
export function smooth(k: number): number {
    return k * k * (3 - 2 * k);
}
