/**
 * 「晃一下、停 3 秒、再晃」的**常驻提示摇晃**曲线（纯函数，零 `cc`）。
 *
 * 需求（2026-12-03，领地系统表现）：
 * · 「涉及体力消耗的气泡按钮增加摇晃动画循环播放，间歇停止 3s，再接下一个循环动画」；
 * · 「当战斗掉落宝箱有可打开（不是可解锁）的宝箱时，宝箱播放抖动动画，间歇停止 3s」。
 *
 * 两处要的是**同一条时间轴**，所以曲线只留这一份：视图各自决定写哪条通道
 * （气泡写 x 偏移、主城宝箱入口写角度），时间结构不许各抄一遍 —— 抄一份就会出现
 * 「气泡每 3 秒晃一次、宝箱每 2 秒晃一次」这种谁都说不清的偏差。
 *
 * ## 为什么不是「匀速摆到底」
 *
 * 一次循环 = `0.3s 摇晃 + 3s 静止`：
 *   · 摇晃段用**阻尼正弦** `sin(π·H·t)·(1−t)`（与 `model/TerritoryTapShake` 的点击抖动同形）：
 *     起手最大、越摆越小，读作「被提醒了一下」而不是「这玩意儿一直在震」；
 *   · `t=0` 与 `t=1` 恰好过零 ⇒ 收尾**不需要**补一帧归位，停表那一刻节点就在原位；
 *   · 静止段**恒返回 0**，调用方据此连节点都不写（一秒 60 次的空写会把整层标脏）。
 *
 * 起点也必须是 0 号相位：池化复用 / 重新显隐时从 `0` 起表，别接着上一段的尾巴。
 */

/** 单次摇晃的时长（秒）。与点击抖动同一档，读起来是「晃两下」。 */
export const UI_IDLE_SHAKE_SECONDS = 0.3;

/** 两次摇晃之间的静止时长（秒）—— 需求原话的「间歇停止 3s」。 */
export const UI_IDLE_SHAKE_PAUSE_SECONDS = 3;

/** 一轮循环（晃 + 停）的总时长（秒）。 */
export const UI_IDLE_SHAKE_CYCLE_SECONDS = UI_IDLE_SHAKE_SECONDS + UI_IDLE_SHAKE_PAUSE_SECONDS;

/** 半周期数：5 ⇒ 2.5 个完整来回（左→右→左→右→左）。 */
export const UI_IDLE_SHAKE_HALF_CYCLES = 5;

/** 「算作 0」的容差：小于它的因子一律归零（浮点残余，见 {@link uiIdleShakeFactor}）。 */
export const UI_IDLE_SHAKE_EPSILON = 1e-6;

/**
 * `elapsed` 秒时的**归一化摇晃因子**，取值 `[-1, 1]`；静止段恒 `0`。
 *
 * 入参是「从开始提示算起的总秒数」，内部自己取模 —— 调用方只管累加 `dt`，
 * 不要在外面写 `clock % CYCLE`（两处取模迟早有一处忘了）。
 *
 * 非有限 / 负数入参返回 `0`：`setPosition(NaN)` 会让节点整块消失且控制台零报错。
 */
export function uiIdleShakeFactor(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    const phase = elapsed % UI_IDLE_SHAKE_CYCLE_SECONDS;
    if (phase >= UI_IDLE_SHAKE_SECONDS) return 0;
    const t = phase / UI_IDLE_SHAKE_SECONDS;
    const value = Math.sin(Math.PI * UI_IDLE_SHAKE_HALF_CYCLES * t) * (1 - t);
    // 两端过零是「浮点过零」（末拍会剩 1e-16 量级的尾巴）⇒ 绝对值小于 1e-6 一律归 0。
    // 两个调用方都靠「这一拍的值和上一拍相同就 return」省掉空写：留个 4.6e-30 会让
    // 静止段的第一帧仍然去写一次节点（4e-30 度的角度），判据与日志都会莫名其妙。
    return Math.abs(value) < UI_IDLE_SHAKE_EPSILON ? 0 : value;
}

/** 这一拍是不是正处于**静止段**（用例与调参用；视图不需要它）。 */
export function uiIdleShakePaused(elapsed: number): boolean {
    if (!Number.isFinite(elapsed) || elapsed < 0) return true;
    return elapsed % UI_IDLE_SHAKE_CYCLE_SECONDS >= UI_IDLE_SHAKE_SECONDS;
}
