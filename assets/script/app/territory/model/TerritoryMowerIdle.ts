/**
 * 领地地图上的**割草机 / 推土机装饰建筑**（`69023`，`buildresource = image/territory/buildings/extension_down`）
 * 原地间歇动画：抖动 + 浓烟飘起的序列帧。
 *
 * 用户口径（2026-12-15）：「这个割草机可以原地播放抖动和浓烟飘起的序列帧，间歇播放，循环 3s，冷却 12s」。
 * 2026-12-15 第 237 批补：用户截图是**领地章节地图**上随机格 `333` 的 `69023` 推土机 ⇒ 动画必须做在
 * `view/TerritoryStationView`（2026-12-15 第 235 批只做在战斗 `ZCHexView` 的 `extension` 中立资源上）。
 *
 * 参数与战斗推车同一套（`ZCHexView.renderMower` 的 9Hz 一拉一压 + `fx_smoke_wheel` 8 帧 @10fps）——
 * 领地视图不反向 import `zcds/view`，这里只放纯函数 / 常量，公式与战斗侧逐项一致（有测试对拍）。
 * 周期：每 15s 一个循环，前 3s 播放、后 12s 冷却回基准站姿并收起烟。
 */

/** 领地地图上会做「原地抖动 + 浓烟」的装饰建筑 id（`69023` 推土机 / 割草机）。 */
export const TERRITORY_IDLE_MOWER_BUILDING_IDS: readonly number[] = Object.freeze([69023]);

/** 这一格（按 `build.json` 的 `buildId`）是不是原地割草机。非有限值 / 没登记的 id 一律 `false`。 */
export function isTerritoryIdleMowerBuilding(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_IDLE_MOWER_BUILDING_IDS.includes(buildId);
}

/** 原地割草机一次「抖动 + 浓烟」播放多久（秒）。 */
export const TERRITORY_MOWER_IDLE_PLAY_SECONDS = 3;
/** 两次播放之间的冷却时长（秒）。 */
export const TERRITORY_MOWER_IDLE_COOLDOWN_SECONDS = 12;
/** 一个完整间歇周期（秒）= 播放 + 冷却（15s）。 */
export const TERRITORY_MOWER_IDLE_PERIOD_SECONDS = TERRITORY_MOWER_IDLE_PLAY_SECONDS + TERRITORY_MOWER_IDLE_COOLDOWN_SECONDS;

/** 「拖拉机突突」抖动频率（Hz），与战斗推车 `ZC_MOWER_RUMBLE_HZ` 同值：9Hz ≈ 0.11s 一个来回。 */
export const TERRITORY_MOWER_RUMBLE_HZ = 9;
/** 起步那一拍的拉伸量（±6%），与战斗同值。 */
export const TERRITORY_MOWER_RUMBLE_STRETCH = 0.06;
/** 起步满幅持续多久（秒）：之后收到怠速幅度。 */
export const TERRITORY_MOWER_RUMBLE_SETTLE_SECONDS = 0.8;
/** 怠速保留幅度比例（相对起步满幅 45%）。 */
export const TERRITORY_MOWER_RUMBLE_SUSTAIN = 0.45;

/** 浓烟序列帧播放帧率（`fx_smokeWheel_0..7`，10fps ⇒ 8 帧 0.8s 一圈）。 */
export const TERRITORY_MOWER_SMOKE_FPS = 10;
/** 浓烟序列帧数。 */
export const TERRITORY_MOWER_SMOKE_FRAME_COUNT = 8;

/**
 * 原地割草机此刻在不在播放窗口内（纯函数）：在播返回本次已过秒数（`[0, 3)`），
 * 冷却 `[3, 15)` / 负数 / 非有限值返回 `-1`。
 *
 * `elapsed` 视图侧用每帧累加的秒数对 15 取模即可；起播那一拍 `local = 0`
 * （`territoryMowerRumbleStretch(0) = 0`，不突然弹一下）。
 */
export function territoryMowerIdlePlayElapsed(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return -1;
    const phase = elapsed % TERRITORY_MOWER_IDLE_PERIOD_SECONDS;
    return phase < TERRITORY_MOWER_IDLE_PLAY_SECONDS ? phase : -1;
}

/**
 * 原地抖动此刻的有符号拉伸量 `d`（纯函数）：调用方写
 * `scaleX = base × (1 + d)`、`scaleY = base × (1 − d)`（一拉一压对称换，不是整体等比缩放）。
 *
 * 与战斗 `zcMowerRumbleStretch` 同一曲线：起步 `0.8s` 内从满幅 ±6% 收到怠速 45%；
 * 非有限 / `<= 0` 返回 `0`（静止帧不带抖动）。
 */
export function territoryMowerRumbleStretch(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    const settle = Math.min(1, elapsed / TERRITORY_MOWER_RUMBLE_SETTLE_SECONDS);
    const amplitude = TERRITORY_MOWER_RUMBLE_STRETCH
        * (TERRITORY_MOWER_RUMBLE_SUSTAIN + (1 - TERRITORY_MOWER_RUMBLE_SUSTAIN) * (1 - settle));
    return amplitude * Math.sin(elapsed * Math.PI * 2 * TERRITORY_MOWER_RUMBLE_HZ);
}

/** 浓烟此刻该显示第几帧（纯函数）：非法时间 / 空帧表一律 0，按实到帧数取模。 */
export function territoryMowerSmokeFrameIndex(elapsed: number, frameCount = TERRITORY_MOWER_SMOKE_FRAME_COUNT): number {
    const count = Math.floor(frameCount);
    if (!(count > 0)) return 0;
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return Math.floor(elapsed * TERRITORY_MOWER_SMOKE_FPS) % count;
}
