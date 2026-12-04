/**
 * 装饰建筑（推土机 `69023` / 添加门 `69024` / 放大门 `69025`）被点击时的**横向抖动**。
 *
 * 需求原话：「点击添加门，放大门，推土机 增加一个抖动的动画反馈」。
 *
 * ## 为什么是「位移抖动」而不是复用现成的 `playBuildingShake`
 *
 * `TerritoryStationView.playBuildingShake` 是**生成抖动**：`spawnShakeScaleX/Y` 那条
 * 「Y 拉 120% → X 拉 120%」的挤压脉冲。它套在**缩放**通道上，语义是「这栋楼刚长出来」；
 * 点击反馈要的是「被碰了一下、晃两下」——那是**位移**通道。两者混用会互相覆盖
 * （同一条 `buildingShakeX/Y` 因子），且连点时后半段会把生成脉冲打断。
 *
 * 所以这里单开一条：只算 `Icon` 的 X 偏移（`writeIconPosition` 里加在基准 X 上），
 * **不碰缩放** ⇒ 与 `iconBaseScale`（归一 × buildSize）、`buildingShakeX/Y`（生成）、
 * `silverChestPopScale`（宝箱退场）四个缩放因子完全正交。
 *
 * ## 形状
 *
 * `x(t) = A · sin(π·HALF_CYCLES·t) · (1 − t)`，`t = elapsed / SECONDS ∈ [0,1]`：
 *   · 起手 `t=0` 与收尾 `t=1` 都**恰好是 0**（sin 在整数半周期处过零）⇒ 收完不需要「补一帧归位」；
 *   · `(1−t)` 让第一次摆幅最大、后面越来越小 = 阻尼，读作「被点了一下」而不是「一直在震」；
 *   · `HALF_CYCLES = 5` ⇒ 2.5 个完整来回，0.3s 里左右左，够看出是抖、又不至于像卡帧。
 *
 * 单位是**地图像素**（与 `TERRITORY_BUILDING_LIFT_PX`、`TERRITORY_BOTTOM_ANCHOR_DROP_PX`
 * 同一把尺子），不乘任何缩放系数。
 */

/** 一次点击抖动的总时长（秒）。与气泡弹跳（`TERRITORY_DECORATION_BUBBLE_SECONDS` 之外的 0.3s）同档。 */
export const TERRITORY_TAP_SHAKE_SECONDS = 0.3;

/** 抖动幅度（地图像素，单边）。`±4` 在 84px 宽的图上约 5%，看得见但不散架。 */
export const TERRITORY_TAP_SHAKE_AMPLITUDE_PX = 4;

/** 半周期数：5 ⇒ 2.5 个完整来回（左→右→左→右→左）。 */
export const TERRITORY_TAP_SHAKE_HALF_CYCLES = 5;

/**
 * `elapsed` 秒后 `Icon` 的横向偏移（地图像素，右为正）。
 *
 * 区间外一律 `0`：没在抖的时候**不许**留一个非零偏移，否则池化复用会把这一格的位置带给下一格。
 * 非有限入参也回 `0` —— `setPosition(NaN)` 会让整栋楼从画面消失，且控制台零报错。
 */
export function territoryTapShakeOffsetX(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed >= TERRITORY_TAP_SHAKE_SECONDS) return 0;
    const t = elapsed / TERRITORY_TAP_SHAKE_SECONDS;
    return TERRITORY_TAP_SHAKE_AMPLITUDE_PX * Math.sin(Math.PI * TERRITORY_TAP_SHAKE_HALF_CYCLES * t) * (1 - t);
}
