/**
 * 「一直上下浮动」的常驻提示曲线（`framework/ui/IdleFloat`）。
 *
 * 需求原话（2026-12-08，卡库可升级箭头）：
 * > 箭头一直连续浮动，Q弹一点，速度缓慢一点。
 *
 * 判据就是这三句：
 * · **一直连续**：一整轮里没有静止段 —— 任意相邻采样都在变（老曲线有 3s 恒 0 的停表段）；
 * · **Q 弹**：不是对称的正弦呼吸 —— 起手最快、到顶缓住、落到底还带速度（触底即弹），
 *   并且顶点偏前（上升 42%）；
 * · **缓慢**：一轮 2.4s，比原来 0.3s 的摇晃段慢一个量级。
 *
 * 另外钉住两条工程约束：只往上（`[0,1]`，往下会出卡框）、不跳格（60fps 单帧变化有上限）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
    UI_IDLE_FLOAT_RISE_RATIO,
    UI_IDLE_FLOAT_SECONDS,
    uiIdleFloatFactor,
} from '../assets/script/framework/ui/IdleFloat';

/** 采样步长：0.005s（一轮 480 个点，单调性与连续性都够看）。 */
const STEP = 0.005;

/** 一帧（60fps）。 */
const FRAME = 1 / 60;

function samples(seconds: number): number[] {
    const out: number[] = [];
    for (let t = 0; t < seconds - 1e-9; t += STEP) out.push(uiIdleFloatFactor(t));
    return out;
}

test('★口径：一轮 2.4s、无静止段、顶点偏前（上升 42%）', () => {
    assert.equal(UI_IDLE_FLOAT_SECONDS, 2.4, '要比原来 0.3s 的摇晃段慢一个量级（需求：速度缓慢一点）');
    assert.equal(UI_IDLE_FLOAT_RISE_RATIO, 0.42, '上升占不到一半 ⇒ 弹上去快、落下来慢，读起来才 Q');
});

test('★形状：只往上、峰值 1 在顶点、两端归 0', () => {
    const values = samples(UI_IDLE_FLOAT_SECONDS);
    assert.ok(values.every((value) => value >= 0), '不许出现负值：往下抬会探出卡框（见常量注释）');
    assert.ok(values.every((value) => value <= 1 + 1e-9), `归一化因子不许超过 1（实测 ${Math.max(...values)}）`);

    assert.equal(uiIdleFloatFactor(0), 0, 't=0 在原位：箭头显形那一拍不能凭空跳一截');
    assert.equal(uiIdleFloatFactor(UI_IDLE_FLOAT_SECONDS), 0, '一轮结束回到原位，直接接下一轮');

    // 峰值必须落在顶点（上升段收尾），且真的到顶 —— 否则「抬 15px」名不副实。
    const peakAt = (UI_IDLE_FLOAT_SECONDS * UI_IDLE_FLOAT_RISE_RATIO);
    assert.ok(Math.abs(uiIdleFloatFactor(peakAt) - 1) < 1e-9, '顶点处应恰好是 1');
    const around = [peakAt - STEP, peakAt + STEP].map(uiIdleFloatFactor);
    assert.ok(around.every((value) => value < 1), '顶点是单峰：两侧都要比它低（别出现双峰抖动）');
});

test('★★一直连续：没有静止段，任意相邻采样都在动', () => {
    const values = samples(UI_IDLE_FLOAT_SECONDS);
    // 老曲线（IdleShake）在 0.3s 之后恒 0 —— 这里最慢的一拍也必须还在变。
    const smallest = Math.min(...values.slice(1).map((value, index) => Math.abs(value - values[index])));
    assert.ok(smallest > 0, `存在一拍完全没有位移（${smallest}）—— 说明又回到「晃一下停一下」了`);
    assert.ok(values.some((value) => value > 0.9), '一轮里要真的浮到高点');
    assert.ok(values.some((value) => value < 0.1), '一轮里也要落回低位，否则就是「停在高处」');
});

test('★★Q 弹：快上、缓到顶、加速落，触底速度不为 0（砸下即弹）', () => {
    const rise = samples(UI_IDLE_FLOAT_SECONDS * UI_IDLE_FLOAT_RISE_RATIO);
    const fall = samples(UI_IDLE_FLOAT_SECONDS).slice(rise.length);

    // 单调：上升段只增、落下段只减 —— 中间不允许回抖（回抖读作「抽搐」而不是「弹」）。
    for (let index = 1; index < rise.length; index++) {
        assert.ok(rise[index] >= rise[index - 1] - 1e-12, `上升段在 t≈${(index * STEP).toFixed(2)} 回退了`);
    }
    for (let index = 1; index < fall.length; index++) {
        assert.ok(fall[index] <= fall[index - 1] + 1e-12, `落下段在 t≈${(index * STEP).toFixed(2)} 回升了`);
    }

    // 起手比落尾快（约 2 倍）：低位那一下是「被弹起来」，这就是 Q 弹的手感来源。
    const startSpeed = uiIdleFloatFactor(0.02) - uiIdleFloatFactor(0);
    const endSpeed = uiIdleFloatFactor(UI_IDLE_FLOAT_SECONDS - 0.02) - uiIdleFloatFactor(UI_IDLE_FLOAT_SECONDS);
    assert.ok(startSpeed > Math.abs(endSpeed) * 1.5,
        `起手速度应明显大于落尾速度（${startSpeed.toFixed(4)} vs ${Math.abs(endSpeed).toFixed(4)}）`);

    // 顶点附近要「缓住」：跨过顶点的两帧位移都很小（不是 V 形尖顶）。
    const atPeak = UI_IDLE_FLOAT_SECONDS * UI_IDLE_FLOAT_RISE_RATIO;
    const nearPeak = [atPeak - STEP, atPeak + STEP].map(uiIdleFloatFactor);
    assert.ok(nearPeak.every((value) => value > 1 - 0.01), '顶点两侧应贴着 1（缓到顶），不能是尖角');
});

test('★不跳格：60fps 下单帧位移不超过幅度的 8%', () => {
    let maxStep = 0;
    for (let frame = 0; frame < Math.round(UI_IDLE_FLOAT_SECONDS / FRAME); frame++) {
        const before = uiIdleFloatFactor(frame * FRAME);
        const after = uiIdleFloatFactor((frame + 1) * FRAME);
        maxStep = Math.max(maxStep, Math.abs(after - before));
    }
    assert.ok(maxStep <= 0.08, `单帧变化 ${(maxStep * 100).toFixed(1)}% 偏大 —— 15px 幅度下会看出跳格`);
});

test('★循环：一轮之后同相位，多轮不漂', () => {
    const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
    for (const t of [0.02, 0.3, 0.9, 1.6, 2.2]) {
        assert.ok(near(uiIdleFloatFactor(UI_IDLE_FLOAT_SECONDS + t), uiIdleFloatFactor(t)),
            `第 2 轮 ${t}s 应与第 1 轮同值（内部取模，调用方只管累加 dt）`);
    }
    assert.ok(near(uiIdleFloatFactor(UI_IDLE_FLOAT_SECONDS * 10 + 1.1), uiIdleFloatFactor(1.1)), '多轮之后不漂');
});

test('★入参兜底：NaN / 负数一律 0（写进 setPosition 会把节点弄没，且零报错）', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, -0.5]) {
        assert.equal(uiIdleFloatFactor(value), 0);
    }
});
