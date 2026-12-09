/**
 * 「一直上下浮动」的常驻提示曲线（纯函数，零 `cc`）。
 *
 * 需求（2026-12-08，卡库可升级箭头）：
 * · 「箭头一直连续浮动，Q弹一点，速度缓慢一点」。
 *
 * 与 `framework/ui/IdleShake` 的「晃 0.3s、停 3s」是**两条不同**的时间轴，别混：
 * 那边要的是「提醒你一下」（体力气泡、主城宝箱入口），这边要的是「一直在动」（卡面角标）。
 * 箭头原来借的是 IdleShake —— 那 3 秒静止正是这次要去掉的东西。
 *
 * ## 形状
 *
 * 取值 `[0, 1]`：`0` = 原位，`1` = 最高点。曲线只往上（调用方也是加在 y 上），
 * 因为卡框半高 115、箭头原位 y=−88、半高 16，往下抬会探出卡框底边。
 *
 * 一轮 = 上升 42% + 落下 58%：
 *   · 上升 `1 − (1−u)³`：起手最快、接近顶点减速 ⇒ 读作「被弹上去」；
 *   · 落下 `1 − u²`：顶点起步缓、越落越快 ⇒ 落到低位还带着速度。
 * 两段在顶点处导数同为 0（C¹ 连续，看不出接缝）；在**底部**速度不为 0 ——
 * 这一轮落地的冲量正好接下一轮的起弹，就是 Q 弹的「砸下即弹」。
 *
 * 比正弦 `sin(πt)` 多出来的就是这个非对称：正弦上下各占一半、两端都缓，
 * 读作「匀速呼吸」；这里「快上、缓到顶、加速落、底部弹起」才像一颗弹着的球。
 */

/** 一轮浮动的时长（秒）。原来 IdleShake 的摇晃段只有 0.3s，这里慢一个量级。 */
export const UI_IDLE_FLOAT_SECONDS = 2.4;

/** 上升段占一轮的比例；剩下的都在落下（顶点偏前，读起来更「弹」）。 */
export const UI_IDLE_FLOAT_RISE_RATIO = 0.42;

/** 「算作 0」的容差：浮点残余（末拍会剩 1e-16 量级）一律归零。 */
export const UI_IDLE_FLOAT_EPSILON = 1e-6;

/**
 * `elapsed` 秒时的浮动因子，取值 `[0, 1]`；**没有静止段**，每一拍都在动。
 *
 * 入参是「从开始提示算起的总秒数」，内部自己取模 —— 调用方只管累加 `dt`，
 * 不要在外面写 `elapsed % UI_IDLE_FLOAT_SECONDS`。
 *
 * 非有限 / 负数入参返回 `0`：`setPosition(NaN)` 会让节点整块消失且控制台零报错。
 */
export function uiIdleFloatFactor(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
    const phase = (elapsed % UI_IDLE_FLOAT_SECONDS) / UI_IDLE_FLOAT_SECONDS;
    const value = phase < UI_IDLE_FLOAT_RISE_RATIO
        ? riseFactor(phase / UI_IDLE_FLOAT_RISE_RATIO)
        : fallFactor((phase - UI_IDLE_FLOAT_RISE_RATIO) / (1 - UI_IDLE_FLOAT_RISE_RATIO));
    // 两端（0 与 1）是「浮点过零」，abs 小于容差一律归 0；否则调用方「这一拍没变就 return」
    // 的省写判据会被 4e-30 的残值打破。
    return Math.abs(value) < UI_IDLE_FLOAT_EPSILON ? 0 : value;
}

/** 上升段：`u∈[0,1]` → `[0,1]`，起手快、到顶缓（ease-out cubic）。 */
function riseFactor(u: number): number {
    const inverse = 1 - u;
    return 1 - inverse * inverse * inverse;
}

/** 落下段：`u∈[0,1]` → `[1,0]`，起步慢、到底快（ease-in quadratic）。 */
function fallFactor(u: number): number {
    return 1 - u * u;
}
