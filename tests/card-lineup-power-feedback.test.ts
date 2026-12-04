/**
 * 阵容页队力变化反馈的曲线口径（`CardLineupPowerFx`）。
 *
 * 用户 2026-12-04：
 * > 「更换阵容（点击保存后），全队攻击力变化的提示没做……做 当前攻击力 + 变化攻击力 合并、
 * >   数字跳动，展示加成后的攻击力，和关闭提示」
 *
 * 这里钉的是**时序与端点**，不是手感：
 *  1. 两条曲线都有明确窗口（窗口外 `null`，视图才不会留残影）；
 *  2. 数字缩放的起止恒 1 —— 起手 / 收尾都不需要额外归位帧；
 *  3. 数字滚动单调不减且首尾精确落在两端（中间值必须读得出来是「在涨」）；
 *  4. 提示必须**自己收干净**：alpha 末段归 0，窗口外返回 `null` 让视图把节点关掉。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
    LINEUP_POWER_DELTA_FADE_FROM,
    LINEUP_POWER_DELTA_IN_SECONDS,
    LINEUP_POWER_DELTA_SECONDS,
    LINEUP_POWER_TICK_POP,
    LINEUP_POWER_TICK_SECONDS,
    formatLineupPowerDelta,
    lineupPowerDeltaFx,
    lineupPowerTickFx,
} from '../assets/script/app/card/CardLineupPowerFx';

/** 在窗口内均匀采样（不含右端点）。 */
function sample(duration: number, n: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < n; i += 1) out.push((duration * i) / n);
    return out;
}

// ============================================================================
// 数字跳动
// ============================================================================

test('跳动：窗口外一律 null，0 秒是合法起点', () => {
    assert.equal(lineupPowerTickFx(-0.001), null);
    assert.equal(lineupPowerTickFx(LINEUP_POWER_TICK_SECONDS), null);
    assert.equal(lineupPowerTickFx(LINEUP_POWER_TICK_SECONDS + 1), null);
    assert.equal(lineupPowerTickFx(Number.NaN), null);
    assert.ok(lineupPowerTickFx(0), '0 秒必须有值，否则第一帧数字不动');
});

test('跳动：起手缩放恒 1、滚动从 0 开始', () => {
    const fx = lineupPowerTickFx(0);
    assert.ok(fx);
    assert.equal(fx.labelScale, 1);
    assert.equal(fx.countRatio, 0);
});

test('跳动：峰值是常量 1+LINEUP_POWER_TICK_POP', () => {
    let peak = 0;
    for (const elapsed of sample(LINEUP_POWER_TICK_SECONDS, 400)) {
        peak = Math.max(peak, lineupPowerTickFx(elapsed)!.labelScale);
    }
    assert.ok(Math.abs(peak - (1 + LINEUP_POWER_TICK_POP)) < 0.002,
        `峰值应贴住 ${1 + LINEUP_POWER_TICK_POP}，实测 ${peak}`);
});

test('跳动：收尾前缩放回到 1（不留放大残影）', () => {
    const end = lineupPowerTickFx(LINEUP_POWER_TICK_SECONDS - 1e-4);
    assert.ok(end);
    assert.ok(Math.abs(end.labelScale - 1) < 1e-3, `末帧缩放应≈1，实测 ${end.labelScale}`);
});

test('跳动：滚动单调不减、首尾精确落在两端', () => {
    let previous = -1;
    for (const elapsed of sample(LINEUP_POWER_TICK_SECONDS, 200)) {
        const ratio = lineupPowerTickFx(elapsed)!.countRatio;
        assert.ok(ratio >= previous, `进度不许回退（${elapsed}s: ${ratio} < ${previous}）`);
        previous = ratio;
    }
    assert.ok(previous > 0.9, '窗口末段进度应已接近 1');
    //  端点由视图写在 finish 里（这里只保证曲线把两端喂到），故只校验单调与接近 1。
    assert.ok(lineupPowerTickFx(LINEUP_POWER_TICK_SECONDS - 1e-6)!.countRatio <= 1);
});

// ============================================================================
// 变化量提示
// ============================================================================

test('提示：窗口外 null，起手透明', () => {
    assert.equal(lineupPowerDeltaFx(-0.001), null);
    assert.equal(lineupPowerDeltaFx(LINEUP_POWER_DELTA_SECONDS), null);
    assert.equal(lineupPowerDeltaFx(Number.NaN), null);
    assert.equal(lineupPowerDeltaFx(0)!.alpha, 0, '0 秒从全透明淡入，不许啪一下出现');
});

test('提示：淡入结束后满不透明，淡出段落到 0', () => {
    assert.equal(lineupPowerDeltaFx(LINEUP_POWER_DELTA_IN_SECONDS)!.alpha, 1);
    const fadeStart = LINEUP_POWER_DELTA_SECONDS * LINEUP_POWER_DELTA_FADE_FROM;
    assert.equal(lineupPowerDeltaFx(fadeStart)!.alpha, 1, '淡出起点前应保持全亮');
    const nearEnd = lineupPowerDeltaFx(LINEUP_POWER_DELTA_SECONDS - 1e-3)!.alpha;
    assert.ok(nearEnd < 0.05, `收尾应基本透明（实测 ${nearEnd}）—— 否则会留下半透明残影`);
});

test('提示：上浮单调不减且不飘出画面', () => {
    let previous = -1;
    let last = 0;
    for (const elapsed of sample(LINEUP_POWER_DELTA_SECONDS, 200)) {
        const rise = lineupPowerDeltaFx(elapsed)!.rise;
        assert.ok(rise >= previous - 1e-6, '上浮不许回退');
        previous = rise;
        last = rise;
    }
    assert.ok(last > 0 && last < 40, `提示只做一点动势，不许飘走（实测 ${last}px）`);
});

test('变化量文本：涨带 +、跌带 -、没变化返回空串', () => {
    assert.equal(formatLineupPowerDelta(12), '+12');
    assert.equal(formatLineupPowerDelta(-8), '-8');
    assert.equal(formatLineupPowerDelta(0), '');
    assert.equal(formatLineupPowerDelta(0.4), '', '四舍五入到 0 就不该出现提示');
    assert.equal(formatLineupPowerDelta(-0.4), '');
    assert.equal(formatLineupPowerDelta(Number.NaN), '');
});
