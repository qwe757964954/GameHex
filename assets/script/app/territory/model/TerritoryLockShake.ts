/**
 * 锁 icon 的「放大缩小摇晃」—— 点了**被前置卡住**的地块时，让那颗锁自己说话。
 *
 * ## 为什么单独一条曲线
 *
 * 同一颗锁身上已经有两条曲线，语义各不同，**不能复用**：
 *
 * | 曲线 | 什么时候播 | 形态 |
 * | :-- | :-- | :-- |
 * | `lockPops`（`TerritoryMapView`） | 过场放开、锁**刚长出来** | `0.55 → 1.12 → 1`（只放大一次） |
 * | `unlockTransitions` | 前置满足、锁**正在消失** | `1 → 1.2 → 0`（放大后缩没） |
 * | **本条** | 玩家**点了它**、但前置没满足 | `1 → 1.18 → 0.92 → …`（来回摆，末帧回 1） |
 *
 * 前两条都是"单向一次"，拿来当点击反馈会读成"这格好像解锁了"—— 恰恰是最不能给错的信号。
 *
 * ## 为什么不用 tween
 *
 * 锁节点是 `hexLocks` 里池化复用的：`applyHexLock` 每秒都会对每格走一遍，发现"没在播"
 * 就把缩放掰回 1。用 tween 会在被掰回之后继续跑（两套写同一颗节点），只能每帧采样。
 */

/** 摇晃总时长（秒）。三次来回，读起来是"摇一摇"，不是"抖一下"。 */
export const TERRITORY_LOCK_SHAKE_SECONDS = 0.55;

/** 这段时间里来回几次（整数；半次会让末帧停在峰值一侧）。 */
export const TERRITORY_LOCK_SHAKE_HOPS = 3;

/** 峰值相对 1 的幅度（`0.18` ⇒ 最大 1.18、最小 0.82）。 */
export const TERRITORY_LOCK_SHAKE_AMPLITUDE = 0.18;

/**
 * `elapsed` 秒时的缩放系数。
 *
 * 包络 `1 − t` 让摇摆幅度线性收敛，末帧**正好**回到 1 —— 没有 tween 收尾，
 * 曲线自己必须在终点落在 1 上，否则那颗锁会永远停在小一圈或大一圈（池化复用后
 * 下一把锁会以错尺寸长出来）。
 *
 * 非法入参返回 1（调用方直接写节点缩放，NaN 会把整颗锁弄没）。
 */
export function territoryLockShakeScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= TERRITORY_LOCK_SHAKE_SECONDS) return 1;
    const t = elapsed / TERRITORY_LOCK_SHAKE_SECONDS;
    const envelope = 1 - t;
    const wave = Math.sin(2 * Math.PI * TERRITORY_LOCK_SHAKE_HOPS * t);
    return 1 + TERRITORY_LOCK_SHAKE_AMPLITUDE * envelope * wave;
}

/** 是否还在摇（视图据此决定要不要继续占着这颗节点）。 */
export function territoryLockShakeActive(elapsed: number): boolean {
    return Number.isFinite(elapsed) && elapsed >= 0 && elapsed < TERRITORY_LOCK_SHAKE_SECONDS;
}

/** 峰值缩放（首帧之后的最大值），给用例与调参用。 */
export const TERRITORY_LOCK_SHAKE_PEAK = 1 + TERRITORY_LOCK_SHAKE_AMPLITUDE;
