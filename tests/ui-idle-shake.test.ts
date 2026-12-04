/**
 * 「晃一下、停 3 秒、再晃」的常驻提示摇晃曲线（`framework/ui/IdleShake`）。
 *
 * 需求原话（2026-12-03 领地系统表现）：
 * > ① 涉及体力消耗的气泡按钮增加摇晃动画循环播放，间歇停止 3s，再接下一个循环动画；
 * > ② 当战斗掉落宝箱有可打开（不是可解锁）的宝箱时，宝箱播放抖动动画，间歇停止 3s。
 *
 * 两处共用这一份时间轴，所以这条曲线的判据只有三个：
 * · **摇晃段**（0~0.3s）左右都摆到、幅度不超过 1（调用方乘自己的幅度）；
 * · **静止段**（0.3~3.3s）恒 0 —— 视图据此连节点都不写；
 * · **循环**：3.3s 处与 0s 同相位（`factor(3.3+Δ) === factor(Δ)`），且起收两端都是 0
 *   （收尾不需要补一帧归位）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
    UI_IDLE_SHAKE_CYCLE_SECONDS,
    UI_IDLE_SHAKE_HALF_CYCLES,
    UI_IDLE_SHAKE_PAUSE_SECONDS,
    UI_IDLE_SHAKE_SECONDS,
    uiIdleShakeFactor,
    uiIdleShakePaused,
} from '../assets/script/framework/ui/IdleShake';

/** 采样步长：0.005s（0.3s 里 60 个点，足够看出左右摆与被阻尼收小）。 */
const STEP = 0.005;

function samples(seconds: number): number[] {
    const out: number[] = [];
    for (let t = 0; t < seconds - 1e-9; t += STEP) out.push(uiIdleShakeFactor(t));
    return out;
}

test('★★口径：一次循环 = 晃 0.3s + 停 3s（需求原话的「间歇停止 3s」）', () => {
    assert.equal(UI_IDLE_SHAKE_SECONDS, 0.3, '摇晃时长与点击抖动同档（0.3s 读作「晃两下」）');
    assert.equal(UI_IDLE_SHAKE_PAUSE_SECONDS, 3, '静止段就是需求里的 3 秒，别改成 2 或 5');
    assert.equal(UI_IDLE_SHAKE_CYCLE_SECONDS, 3.3, '周期 = 晃 + 停');
    assert.ok(UI_IDLE_SHAKE_HALF_CYCLES % 2 === 1,
        '半周期数是奇数 ⇒ 末帧恰好过零（偶数会停在峰值一侧，收尾得补一帧归位）');
});

test('★★摇晃段：起手就是 0、左右都摆到、阻尼收小、末帧过零', () => {
    assert.equal(uiIdleShakeFactor(0), 0, 't=0 必须在原位：节点是从静止开始晃的');

    const values = samples(UI_IDLE_SHAKE_SECONDS);
    const peak = Math.max(...values.map((value) => Math.abs(value)));
    assert.ok(peak <= 1 + 1e-9, `归一化因子不许超过 1（实测峰值 ${peak.toFixed(3)}）`);
    assert.ok(peak > 0.5, `摆幅太小看不出来（实测峰值 ${peak.toFixed(3)}）`);
    assert.ok(values.some((value) => value > 0.1), '要往右摆');
    assert.ok(values.some((value) => value < -0.1), '要往左摆 —— 只往一边是「推了一下」，不是「晃」');

    // 阻尼：第一个来回的峰值一定比最后一个大（正弦乘 (1−t)）。
    const firstPeak = Math.max(...samples(0.1).map(Math.abs));
    const lastPeak = Math.max(...samples(UI_IDLE_SHAKE_SECONDS).slice(-12).map(Math.abs));
    assert.ok(firstPeak > lastPeak * 2, `阻尼要明显：首个来回 ${firstPeak.toFixed(2)} vs 收尾 ${lastPeak.toFixed(2)}`);

    // 末帧：正好落在 0.3s 上 ⇒ 静止段的第一拍就是原位，不存在「停在半路」。
    assert.equal(uiIdleShakeFactor(UI_IDLE_SHAKE_SECONDS), 0);
});

test('★★静止段：0.3s ~ 3.3s 恒 0（视图在这一段一次都不写节点）', () => {
    for (let t = UI_IDLE_SHAKE_SECONDS; t < UI_IDLE_SHAKE_CYCLE_SECONDS; t += 0.05) {
        assert.equal(uiIdleShakeFactor(t), 0, `t=${t.toFixed(2)} 还在晃 —— 静止段必须恒 0`);
        assert.equal(uiIdleShakePaused(t), true);
    }
    assert.equal(uiIdleShakeFactor(UI_IDLE_SHAKE_SECONDS + 0.001), 0);
    assert.equal(uiIdleShakeFactor(UI_IDLE_SHAKE_CYCLE_SECONDS - 0.001), 0);
});

test('★★循环：3.3s 处与 0s 同相位，直接接下一个循环', () => {
    // 3.3 + Δ 在浮点里不是精确的 Δ ⇒ 用容差比，不用严格相等（差的只是 1e-16）。
    const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
    for (const t of [0.02, 0.08, 0.15, 0.22]) {
        assert.ok(near(uiIdleShakeFactor(UI_IDLE_SHAKE_CYCLE_SECONDS + t), uiIdleShakeFactor(t)),
            `第 2 轮 ${t}s 应与第 1 轮同值（内部取模，调用方只管累加 dt）`);
    }
    assert.equal(uiIdleShakePaused(UI_IDLE_SHAKE_CYCLE_SECONDS + 0.1), false, '第 2 轮的摇晃段要重新开始');
    // 多轮之后仍然稳定（不是「只对前两轮成立」的巧合）。
    assert.ok(near(uiIdleShakeFactor(UI_IDLE_SHAKE_CYCLE_SECONDS * 10 + 0.15), uiIdleShakeFactor(0.15)));
});

test('★入参兜底：NaN / 负数一律 0（写进 setPosition / angle 会把节点弄没，且零报错）', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, -0.5]) {
        assert.equal(uiIdleShakeFactor(value), 0);
        assert.equal(uiIdleShakePaused(value), true);
    }
});
