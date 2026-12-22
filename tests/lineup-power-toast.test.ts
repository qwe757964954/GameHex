/**
 * 「阵容战力变化」缎带横幅。
 *
 * 用户 2026-12-10 第 181 批：
 * > 「当游戏内养成（宝石，装备，天赋），卡牌升级，上下阵容 影响到阵容内攻击力数值变化时，
 * >   在屏幕中间弹出提示框提示玩家，类似通用提示条的效果，展示 3s，
 * >   同步播放类似战斗中的边缘呼吸脉冲光线（色系和底框相近，边缘粗细约 5px），
 * >   数字动画为当前数值加变化值，数值跳动成最终值（增加时加号 + 绿色，减少时负号 + 红色）」
 *
 * 2026-12-16 第 259 批（参考录屏《何为仙·战力增加特效》）：
 * > 「根据视频战力增加的效果，优化游戏中 攻击力增加变化的提示动画」
 *
 * 判据分三层：
 * 1. **曲线**：弹出 / 入场爆闪 / 落定爆闪 / 跳数 / 星芒 / 光带 / 右上角「+N」弹出 / 火星（纯函数）；
 * 2. **监听**：只在真值变了才播、首帧不播、连点合并成一条；
 * 3. **结构**：prefab 用 `zhanli_bg`，光效节点贴图 / 层级 / 组件绑定，根节点 1×1 不吃点击。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
    LINEUP_POWER_ART_CENTER_Y,
    LINEUP_POWER_BURST_PEAK_ALPHA,
    LINEUP_POWER_BURST_SECONDS,
    LINEUP_POWER_BURST_TO,
    LINEUP_POWER_BURST_FROM,
    LINEUP_POWER_COUNT_END,
    LINEUP_POWER_COUNT_POP,
    LINEUP_POWER_COUNT_START,
    LINEUP_POWER_COUNT_STEPS,
    LINEUP_POWER_COUNT_STEP_SECONDS,
    LINEUP_POWER_DELTA_ANCHOR_X,
    LINEUP_POWER_DELTA_ANCHOR_Y,
    LINEUP_POWER_DELTA_DELAY,
    LINEUP_POWER_DELTA_POP_FROM,
    LINEUP_POWER_DELTA_POP_SECONDS,
    LINEUP_POWER_EMBER_COUNT,
    LINEUP_POWER_FX_SCALE,
    LINEUP_POWER_LAND_BURST_SECONDS,
    LINEUP_POWER_LAND_POP,
    LINEUP_POWER_LAND_PULSE_SECONDS,
    LINEUP_POWER_POP_FADE_SECONDS,
    LINEUP_POWER_POP_FROM,
    LINEUP_POWER_POP_SECONDS,
    LINEUP_POWER_STREAK_TAIL_SECONDS,
    LINEUP_POWER_TOAST_SECONDS,
    LINEUP_POWER_TOAST_UI_SCALE,
    LINEUP_POWER_STREAK_GAP,
    LINEUP_POWER_TEXT_START_X,
    lineupPowerCountFx,
    lineupPowerDeltaPopFx,
    lineupPowerDeltaRgb,
    lineupPowerDeltaText,
    lineupPowerEmberFx,
    lineupPowerGlowFx,
    lineupPowerLandBurstFx,
    lineupPowerPopBurstFx,
    lineupPowerPopFx,
    lineupPowerStreakFx,
    lineupPowerTextCenter,
} from '../assets/script/app/common/LineupPowerToastFx';
import { createLineupPowerWatch, LINEUP_POWER_EVENTS } from '../assets/script/app/card/LineupPowerWatch';
import { EventBus } from '../assets/script/framework/event/EventBus';
import { CardLineupEvent, type ILineupPowerChangedPayload } from '../assets/script/app/card/CardLineupEvents';
import { RoleEvent } from '../assets/script/app/role/RoleEvents';

const TOAST = 'assets/script/app/common/LineupPowerToast.ts';
const PREFAB = 'assets/resources/ui/common/LineupPowerToast.prefab';
const REPO = 'assets/script/app/card/CardRepository.ts';
const BOOTSTRAP = 'assets/script/app/bootstrap/ProcedureBootstrap.ts';
const TALENT = 'assets/script/app/role/MilitiaTalentPage.ts';

const src = (path: string): string => readFileSync(path, 'utf8');
/** 去掉注释再断言，避免「注释里写了就算接线」。 */
const body = (path: string): string => src(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// ① 曲线
// ---------------------------------------------------------------------------

test('曲线：弹出 0.2s 整条横幅从 0.42 倍快速弹到满大，带轻微过冲', () => {
    assert.equal(LINEUP_POWER_TOAST_SECONDS, 3, '停留 3s 是用户口径，不许动');
    assert.equal(LINEUP_POWER_POP_SECONDS, 0.2);
    assert.equal(LINEUP_POWER_POP_FROM, 0.42);
    assert.equal(LINEUP_POWER_POP_FADE_SECONDS, 0.06);

    const start = lineupPowerPopFx(0);
    assert.ok(start);
    assert.equal(start.scale, LINEUP_POWER_POP_FROM, '第一帧就是小号横幅');
    assert.equal(start.alpha, 0, '同帧全透明');

    const faded = lineupPowerPopFx(LINEUP_POWER_POP_FADE_SECONDS);
    assert.ok(faded);
    assert.equal(faded.alpha, 1, '0.06s 内就要完全显出');
    assert.ok(faded.scale > LINEUP_POWER_POP_FROM && faded.scale < 1.05, '同拍已在从小长到大');

    const peak = lineupPowerPopFx(LINEUP_POWER_POP_SECONDS * 0.55);
    assert.ok(peak);
    assert.ok(peak.scale > 1.05 && peak.scale < 1.16, `过冲要看得见但不过头，实际 ${peak.scale}`);

    assert.equal(lineupPowerPopFx(LINEUP_POWER_POP_SECONDS), null, '到点交还调用方落定满大');
    const dirty = lineupPowerPopFx(Number.NaN);
    assert.ok(dirty);
    assert.equal(dirty.scale, LINEUP_POWER_POP_FROM, '脏时间退回起手，不许抛');
    assert.equal(dirty.alpha, 0);
});

test('曲线：入场爆闪由小炸大、透明度与底图加热同时衰减；落定再补一次弱一点的', () => {
    assert.equal(LINEUP_POWER_BURST_SECONDS, 0.42);
    assert.equal(LINEUP_POWER_BURST_PEAK_ALPHA, 0.95);
    assert.ok(LINEUP_POWER_BURST_TO > 1, '要炸到比原图大');

    const start = lineupPowerPopBurstFx(0);
    assert.ok(start);
    assert.equal(start.scale, LINEUP_POWER_BURST_FROM, '起手最小');
    assert.equal(start.alpha, LINEUP_POWER_BURST_PEAK_ALPHA, '起手就是最亮');
    assert.equal(start.heat, 1, '起手底图最热');

    const mid = lineupPowerPopBurstFx(LINEUP_POWER_BURST_SECONDS * 0.5);
    assert.ok(mid);
    assert.ok(mid.scale > start.scale && mid.scale < LINEUP_POWER_BURST_TO, '放射光在长大');
    assert.ok(mid.alpha > 0 && mid.alpha < start.alpha, '亮度在衰减');
    assert.ok(mid.heat > 0 && mid.heat < 1, '底图加热在退');

    assert.equal(lineupPowerPopBurstFx(LINEUP_POWER_BURST_SECONDS), null, '到点交还');
    assert.equal(lineupPowerPopBurstFx(-1), null, '负时间不炸');
    assert.equal(lineupPowerPopBurstFx(Number.NaN), null, '脏时间不炸');

    // 落定爆闪：只在跳数结束后才出现
    assert.equal(lineupPowerLandBurstFx(LINEUP_POWER_COUNT_END - 0.01), null, '还没跳完不许落定爆闪');
    const land = lineupPowerLandBurstFx(LINEUP_POWER_COUNT_END);
    assert.ok(land);
    assert.ok(land.alpha < start.alpha, '落定爆闪要比入场弱一档');
    assert.ok(land.alpha > 0.5);
    const landMid = lineupPowerLandBurstFx(LINEUP_POWER_COUNT_END + LINEUP_POWER_LAND_BURST_SECONDS * 0.5);
    assert.ok(landMid);
    assert.ok(landMid.alpha < land.alpha, '落定爆闪同样衰减');
    assert.equal(lineupPowerLandBurstFx(LINEUP_POWER_COUNT_END + LINEUP_POWER_LAND_BURST_SECONDS), null);
});

test('曲线：当前数字分 5 步快速跳数（每步顶一下），落定时再顶更大一下', () => {
    assert.equal(LINEUP_POWER_COUNT_START, 0.1);
    assert.equal(LINEUP_POWER_COUNT_STEPS, 5);
    assert.equal(LINEUP_POWER_COUNT_STEP_SECONDS, 0.085);
    assert.ok(Math.abs(LINEUP_POWER_COUNT_END - (0.1 + 5 * 0.085)) < 1e-9);

    const before = lineupPowerCountFx(LINEUP_POWER_COUNT_START, 332, 337);
    assert.equal(before.value, 332, '起跳前显示旧值');
    assert.equal(before.scale, 1);
    assert.equal(before.counting, false);
    assert.equal(before.stepIndex, -1);

    // 5 步每步换一个整数，且每步中点缩放顶到 1 + POP
    const shown: number[] = [332];
    for (let step = 0; step < LINEUP_POWER_COUNT_STEPS; step++) {
        const at = LINEUP_POWER_COUNT_START + (step + 0.5) * LINEUP_POWER_COUNT_STEP_SECONDS;
        const fx = lineupPowerCountFx(at, 332, 337);
        assert.equal(fx.counting, true);
        assert.equal(fx.stepIndex, step);
        assert.ok(fx.value > 332 && fx.value <= 337, `第 ${step} 步显示整数且在旧值到最终值之间，实际 ${fx.value}`);
        assert.ok(Math.abs(fx.scale - (1 + LINEUP_POWER_COUNT_POP)) < 1e-9, '每步正中顶到峰值');
        shown.push(fx.value);
    }
    assert.deepEqual(shown, [332, 333, 334, 335, 336, 337], '恰好 5 步从 332 跳到 337');
    const stepStart = lineupPowerCountFx(LINEUP_POWER_COUNT_START + 1e-4, 332, 337);
    assert.equal(stepStart.value, 333, '第一步一起手就换到下一个整数，不显示小数');

    const landed = lineupPowerCountFx(LINEUP_POWER_COUNT_END, 332, 337);
    assert.equal(landed.value, 337, '跳完落定最终值');
    assert.equal(landed.counting, false);
    assert.equal(landed.scale, 1, '落定脉冲从 1 起');
    const landPeak = lineupPowerCountFx(
        LINEUP_POWER_COUNT_END + LINEUP_POWER_LAND_PULSE_SECONDS * 0.35,
        332,
        337,
    );
    assert.ok(landPeak.scale > 1 + LINEUP_POWER_LAND_POP * 0.7, `落定要顶得比普通一步明显，实际 ${landPeak.scale}`);
    const settled = lineupPowerCountFx(
        LINEUP_POWER_COUNT_END + LINEUP_POWER_LAND_PULSE_SECONDS,
        332,
        337,
    );
    assert.equal(settled.value, 337);
    assert.equal(settled.scale, 1, '落定后归 1');
    assert.equal(settled.stepIndex, LINEUP_POWER_COUNT_STEPS);

    // 下跌同样按 5 步落到负数侧，不倒着跳
    const downMid = lineupPowerCountFx(LINEUP_POWER_COUNT_START + 0.5 * LINEUP_POWER_COUNT_STEP_SECONDS, 337, 332);
    assert.equal(downMid.value, 336, '下跌第一步 337 → 336');

    // 脏值兜底
    const dirty = lineupPowerCountFx(Number.NaN, 332, 337);
    assert.deepEqual(dirty, { value: 332, scale: 1, counting: false, stepIndex: -1 });
    const badTarget = lineupPowerCountFx(0.2, 332, Number.NaN);
    assert.equal(badTarget.value, 332, '目标非数时停在旧值，不写 NaN');
});

test('曲线：每跳一步星芒亮一下、右侧光带甩出去，落定那下最亮', () => {
    assert.equal(lineupPowerGlowFx(0).alpha, 0, '开播瞬间星芒不可见');
    assert.equal(lineupPowerStreakFx(0).alpha, 0, '开播瞬间光带不可见');

    // 步内：刚起步时最亮，越往后越淡；星芒越炸越大，光带越甩越长
    const early = lineupPowerGlowFx(LINEUP_POWER_COUNT_START + LINEUP_POWER_COUNT_STEP_SECONDS * 0.15);
    const late = lineupPowerGlowFx(LINEUP_POWER_COUNT_START + LINEUP_POWER_COUNT_STEP_SECONDS * 0.85);
    assert.ok(early.alpha > 0.5 && early.alpha < 1, `步首星芒要亮，实际 ${early.alpha}`);
    assert.ok(late.alpha < early.alpha, '步尾星芒已经衰减');
    assert.ok(late.scale > early.scale, '星芒边淡边炸大');

    const streakEarly = lineupPowerStreakFx(LINEUP_POWER_COUNT_START + LINEUP_POWER_COUNT_STEP_SECONDS * 0.25);
    const streakLate = lineupPowerStreakFx(LINEUP_POWER_COUNT_START + LINEUP_POWER_COUNT_STEP_SECONDS * 0.85);
    assert.ok(streakEarly.alpha > 0.4 && streakEarly.alpha <= 1, `光带要看得见，实际 ${streakEarly.alpha}`);
    assert.ok(streakLate.scaleX > streakEarly.scaleX, '光带向右越甩越长');
    assert.ok(streakLate.alpha < streakEarly.alpha, '同一步内逐渐变淡');

    // 每一步重新甩出：下一步起手 scaleX 回小
    const nextStep = lineupPowerStreakFx(LINEUP_POWER_COUNT_START + (1 + 0.05) * LINEUP_POWER_COUNT_STEP_SECONDS);
    assert.ok(nextStep.scaleX < streakLate.scaleX, '下一步光带重新从短甩出');

    // 落定：星芒再次满亮
    const landGlow = lineupPowerGlowFx(LINEUP_POWER_COUNT_END);
    assert.ok(landGlow.alpha > 0.9, '落定星芒要最亮');
    const landStreak = lineupPowerStreakFx(LINEUP_POWER_COUNT_END + 0.02);
    assert.ok(landStreak.alpha > 0 && landStreak.alpha < 0.5, '落定后光带拖尾渐隐');

    // 拖尾结束全部归零
    const afterGlow = lineupPowerGlowFx(LINEUP_POWER_COUNT_END + LINEUP_POWER_LAND_PULSE_SECONDS);
    assert.equal(afterGlow.alpha, 0);
    assert.equal(lineupPowerStreakFx(LINEUP_POWER_COUNT_END + LINEUP_POWER_STREAK_TAIL_SECONDS).alpha, 0);
    assert.equal(lineupPowerGlowFx(Number.NaN).alpha, 0);
    assert.equal(lineupPowerStreakFx(Number.NaN).alpha, 0);
});

test('曲线：右上角「+N」延迟 0.07s 从三成半弹大过冲再落定，之后常驻', () => {
    assert.equal(LINEUP_POWER_DELTA_DELAY, 0.07);
    assert.equal(LINEUP_POWER_DELTA_POP_SECONDS, 0.24);
    assert.equal(LINEUP_POWER_DELTA_POP_FROM, 0.35);

    const before = lineupPowerDeltaPopFx(LINEUP_POWER_DELTA_DELAY);
    assert.equal(before.alpha, 0, '到点前不可见');
    assert.equal(before.scale, LINEUP_POWER_DELTA_POP_FROM);

    const start = lineupPowerDeltaPopFx(LINEUP_POWER_DELTA_DELAY + 0.01);
    assert.ok(start.alpha > 0 && start.alpha < 1, '弹出同时由透明变实');
    assert.ok(start.scale > LINEUP_POWER_DELTA_POP_FROM, '已经在长大');

    const peak = lineupPowerDeltaPopFx(LINEUP_POWER_DELTA_DELAY + LINEUP_POWER_DELTA_POP_SECONDS * 0.55);
    assert.ok(peak.scale > 1.05 && peak.scale < 1.3, `要看到过冲，实际 ${peak.scale}`);
    assert.equal(peak.alpha, 1, '过冲时已经完全不透明');

    const done = lineupPowerDeltaPopFx(LINEUP_POWER_DELTA_DELAY + LINEUP_POWER_DELTA_POP_SECONDS);
    assert.equal(done.scale, 1);
    assert.equal(done.alpha, 1);
    assert.deepEqual(lineupPowerDeltaPopFx(1.2), { scale: 1, alpha: 1 }, '之后常驻，不退场');

    const dirty = lineupPowerDeltaPopFx(Number.NaN);
    assert.equal(dirty.alpha, 0);
    assert.equal(dirty.scale, LINEUP_POWER_DELTA_POP_FROM);
});

test('曲线：8 颗火星错开上浮、位置有界、确定性不打 Math.random', () => {
    assert.equal(LINEUP_POWER_EMBER_COUNT, 8);
    assert.deepEqual(lineupPowerEmberFx(0, 0), { x: 0, y: 0, scale: 0, alpha: 0 }, '起播前全隐藏');

    let alive = 0;
    for (let i = 0; i < LINEUP_POWER_EMBER_COUNT; i++) {
        const a = lineupPowerEmberFx(0.6, i);
        const b = lineupPowerEmberFx(0.6, i);
        assert.deepEqual(a, b, '同一 index / 时间必须完全确定');
        assert.ok(a.x >= -230 * LINEUP_POWER_FX_SCALE && a.x <= 240 * LINEUP_POWER_FX_SCALE,
            `火星 x 要在放大后的缎带附近，实际 ${a.x}`);
        assert.ok(a.y >= -45 * LINEUP_POWER_FX_SCALE && a.y <= 100 * LINEUP_POWER_FX_SCALE,
            `火星 y 要在放大后的缎带上方，实际 ${a.y}`);
        assert.ok(a.scale >= 0.5 && a.scale <= 1.25, `火星大小要有界，实际 ${a.scale}`);
        assert.ok(a.alpha >= 0 && a.alpha <= 0.95, `火星透明度要有界，实际 ${a.alpha}`);
        if (a.alpha > 0.05) alive++;
    }
    assert.ok(alive >= 2, `任意时刻至少有 2 颗看得见（错开相位），实际 ${alive}`);

    // 不同种子位置不同（不是叠在一个点上）
    const first = lineupPowerEmberFx(0.6, 0);
    const second = lineupPowerEmberFx(0.6, 1);
    assert.notEqual(`${first.x.toFixed(2)},${first.y.toFixed(2)}`, `${second.x.toFixed(2)},${second.y.toFixed(2)}`);

    // 乱序 index / 脏时间兜底
    const wrapped = lineupPowerEmberFx(0.6, LINEUP_POWER_EMBER_COUNT + 0);
    assert.deepEqual(wrapped, first, 'index 按 8 取模');
    assert.deepEqual(lineupPowerEmberFx(Number.NaN, 0), { x: 0, y: 0, scale: 0, alpha: 0 });
});

test('曲线：变化值文本带符号、用绝对值；无变化返回空串', () => {
    assert.equal(lineupPowerDeltaText(402), '+402');
    assert.equal(lineupPowerDeltaText(-402), '-402');
    assert.equal(lineupPowerDeltaText(0), '', '没变化就不该有这条横幅');
    assert.equal(lineupPowerDeltaText(0.4), '', '四舍五入到 0 也不播');
    assert.equal(lineupPowerDeltaText(-0.6), '-1');
    assert.equal(lineupPowerDeltaText(Number.NaN), '');
    // 不会出现 `+-402` 这种（调用方传负数也只会得到一个符号）
    assert.ok(!lineupPowerDeltaText(-402).includes('+-'));
});

test('曲线：上涨绿、下跌红，0 按上涨处理（横幅本身不会为 0）', () => {
    const gain = lineupPowerDeltaRgb(402);
    const loss = lineupPowerDeltaRgb(-402);
    assert.deepEqual(gain, [126, 226, 90]);
    assert.deepEqual(loss, [255, 96, 84]);
    assert.ok(gain[1] > gain[0], '上涨色偏绿');
    assert.ok(loss[0] > loss[1], '下跌色偏红');
    assert.deepEqual(lineupPowerDeltaRgb(0), gain);
});

test('起点：数字左缘固定贴红框（-5），变宽向右长；只有起点被手动推过安全线才兜住', () => {
    // 用户 2026-12-16（截图红框）：红框在橙区中点 67.6 往左约 72.6 ⇒ 数字起点 x = -5；拳套安全线 = -108.8
    assert.equal(LINEUP_POWER_TEXT_START_X, -5, '用户 2026-12-16：「数字的起点挪到红框位置」');
    const START = LINEUP_POWER_TEXT_START_X;
    const SAFE_LEFT = -540 * 0.5 + 540 * 0.28 + 10;
    const near = (actual: number, expected: number, message: string): void => {
        assert.ok(Math.abs(actual - expected) < 1e-6, `${message}：期望 ${expected}，实际 ${actual}`);
    };

    near(lineupPowerTextCenter(120, 540), START + 60, '数字块中心 = 起点 + 块宽/2');
    near(lineupPowerTextCenter(0, 540), START, '空宽度时中心就在起点');
    near(lineupPowerTextCenter(300, 540), START + 150, '变宽只往右长，起点不动');
    near(lineupPowerTextCenter(420, 540), START + 210, '再宽起点也不动（不会反向推右）');
    // 左缘 = 返回值 - 块宽/2 恒等于起点
    for (const block of [60, 120, 300, 420]) {
        near(lineupPowerTextCenter(block, 540) - block / 2, START, `块宽 ${block} 左缘应固定红框`);
    }

    // 手调：相对红框起点的偏移
    near(lineupPowerTextCenter(120, 540, 40), START + 40 + 60, '正数右移');
    near(lineupPowerTextCenter(120, 540, -30), START - 30 + 60, '负数左移');
    near(lineupPowerTextCenter(160, 540, -200) - 80, SAFE_LEFT, '左移过头被拳套安全线兜住');
    near(lineupPowerTextCenter(420, 540, -200) - 210, SAFE_LEFT, '超宽 + 左移，仍被安全线兜住');
    near(lineupPowerTextCenter(420, 540, -200), SAFE_LEFT + 210, '兜住后中心随块宽');

    // 脏值兜底：缎带宽度没读到按 540，块宽 / 偏移非数按 0
    near(lineupPowerTextCenter(0, 0, Number.NaN), START, '宽 / 偏移脏值退回默认');
    near(lineupPowerTextCenter(Number.NaN, 540, 0), START, '块宽脏值按 0');
});

// ---------------------------------------------------------------------------
// ② 监听：真值变了才播
// ---------------------------------------------------------------------------

function watchWith(power: () => number, baseline: number | null): {
    bus: EventBus<string>;
    shown: Array<readonly [number, number]>;
    watch: { dispose(): void };
} {
    const bus = new EventBus<string>();
    const shown: Array<readonly [number, number]> = [];
    const watch = createLineupPowerWatch({
        refresh: async () => power(),
        baseline: () => baseline,
        show: (from, to) => shown.push([from, to]),
        events: bus,
    });
    return { bus, shown, watch };
}

/** 等监听器里的那条 async 链跑完（refresh 是 await 的，两拍足够）。 */
const settle = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
};

test('监听：真值变了才播，没变什么都不做', async () => {
    let power = 12050;
    const { bus, shown, watch } = watchWith(() => power, 12050);

    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(shown, [], '战力没变不该弹');

    power = 12452;
    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(shown, [[12050, 12452]], '变了就弹一条旧值 → 新值');

    power = 12452;
    bus.emit(CardLineupEvent.DeckSaved);
    await settle();
    assert.equal(shown.length, 1, '同值重刷不重复弹');
    watch.dispose();
});

test('监听：真值变化时派发 LineupPowerChanged，让顶栏 / 角色页同步', async () => {
    let power = 12050;
    const { bus, shown, watch } = watchWith(() => power, 12050);
    const changed: ILineupPowerChangedPayload[] = [];
    bus.on(CardLineupEvent.LineupPowerChanged, (payload?: ILineupPowerChangedPayload) => {
        if (payload) changed.push(payload);
    });

    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(changed, [], '同值重刷不派发');

    power = 12100;
    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(changed, [{ from: 12050, to: 12100 }]);
    assert.deepEqual(shown, [[12050, 12100]]);
    watch.dispose();
});

test('监听：首次只建基线不播（进游戏时快照 → 真值那次不算玩家操作）', async () => {
    let power = 9;
    const { bus, shown, watch } = watchWith(() => power, null);
    bus.emit(RoleEvent.EquipChanged);
    await settle();
    assert.deepEqual(shown, [], '基线为 null 时第一次落定只建基线');

    power = 250;
    bus.emit(RoleEvent.EquipChanged);
    await settle();
    assert.deepEqual(shown, [[9, 250]], '第二次才播');
    watch.dispose();
});

test('监听：连点合并成一条，数字直接从旧值跳到最终值', async () => {
    let power = 100;
    let release: (() => void) | null = null;
    const bus = new EventBus<string>();
    const shown: Array<readonly [number, number]> = [];
    let pendingGate: Promise<void> | null = null;
    const watch = createLineupPowerWatch({
        refresh: async () => {
            if (pendingGate) await pendingGate;
            return power;
        },
        baseline: () => 100,
        show: (from, to) => shown.push([from, to]),
        events: bus,
    });

    // 第一轮：refresh 卡住
    pendingGate = new Promise<void>((resolve) => { release = resolve; });
    power = 140;
    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(shown, [], '第一轮还没算完');

    // 期间又点了两下：只打标记，不再叠一轮
    power = 180;
    bus.emit(CardLineupEvent.HeroUpgraded);
    power = 200;
    bus.emit(CardLineupEvent.HeroUpgraded);
    pendingGate = null;
    release?.();
    await settle();
    await settle();

    assert.equal(shown.length, 1, '连点只弹一条');
    assert.deepEqual(shown[0], [100, 200], '直接到最终值，不播 140 / 180 这两个中间态');
    watch.dispose();
});

test('监听：dispose 后不再响应，也不再播', async () => {
    let power = 100;
    const { bus, shown, watch } = watchWith(() => power, 100);
    watch.dispose();
    power = 999;
    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(shown, []);
});

test('监听：订阅了五个「可能动战力」的入口，不多不少', () => {
    assert.deepEqual([...LINEUP_POWER_EVENTS], [
        CardLineupEvent.DeckSaved,
        CardLineupEvent.HeroUpgraded,
        RoleEvent.EquipChanged,
        RoleEvent.GemChanged,
        RoleEvent.TalentChanged,
    ]);
});

// ---------------------------------------------------------------------------
// ③ 接线与结构
// ---------------------------------------------------------------------------

test('★接线：仓库有「强制重算」入口，且不吃缓存短路', () => {
    const repo = body(REPO);
    assert.match(repo, /async refreshLineupPower\(\): Promise<number> \{/,
        '养成功夫成功后要能强制重算，不能只读 cachedPower');
    assert.match(repo, /const data = await this\.loadLineup\(false, false\);/, '重算走缓存数据，不发协议');
    assert.match(body(TOAST), /static show\(from: number, to: number\): void \{/, '横幅入口只有这一条');
});

test('★接线：组合根装配监听，销毁时退订', () => {
    const bootstrap = body(BOOTSTRAP);
    assert.match(bootstrap, /createLineupPowerWatch\(\{/, '必须由组合根装配（仓库不该弹窗、提示层不该读表）');
    assert.match(bootstrap, /refresh: \(\) => cardRepository\.refreshLineupPower\(\)/);
    assert.match(bootstrap, /baseline: \(\) => cardRepository\.getCachedLineupPower\(\)/);
    assert.match(bootstrap, /show: \(from, to\) => LineupPowerToast\.show\(from, to\)/);
    assert.match(bootstrap, /this\.lineupPowerWatch\?\.dispose\(\);/, 'onDestroy 要退订');
});

test('★接线：天赋激活成功补发事件（那条老风格页面没有控制器可广播）', () => {
    const talent = body(TALENT);
    assert.match(talent, /EventMgr\.instance\.emit\(RoleEvent\.TalentChanged\);/, '天赋页成功那一拍要广播');
});

test('★横幅：数字只写数值不带「战力」二字，摆位一次并锁定（数字居中、+N 钉右上角）', () => {
    const toast = body(TOAST);
    assert.match(toast, /this\.powerLabel\.string = formatPowerText\(this\.shownValue\);/, '数字段落只写数字');
    assert.ok(!/`战力 \$\{/.test(toast), '不许再拼「战力 」前缀');
    assert.match(toast, /const center = lineupPowerTextCenter\(powerWidth, this\.ribbonWidth\(\), this\.textCenterX\);/, '横向中心取可调属性');
    assert.match(toast, /const y = this\.textCenterY;/, '纵向也走可调属性');
    assert.match(toast, /this\.powerLabel\.node\.setPosition\(center, y, 0\);/, '数字按起点公式摆位');
    assert.match(toast, /this\.deltaLabel\.node\.setPosition\(this\.deltaAnchorX, this\.deltaAnchorY, 0\);/, '+N 钉在右上角');
    assert.match(toast, /this\.glowNode\.setPosition\(center, y, 0\);/, '星芒跟着数字中心');
    assert.match(toast, /this\.streakNode\.setPosition\(center \+ powerWidth \/ 2 \+ LINEUP_POWER_STREAK_GAP, y, 0\);/, '光带贴数字右缘');
    assert.match(toast, /if \(!this\.rowLocked\) this\.layoutRow\(\);/, 'renderPower 只在未锁定时摆位');
    assert.match(toast, /this\.rowLocked = false;/, '每次起播解锁重摆一次');
    assert.match(toast, /this\.rowLocked = true;/, 'layoutRow 摆完立刻锁定');
    const layoutCalls = (toast.match(/this\.layoutRow\(\);/g) ?? []).length;
    assert.equal(layoutCalls, 1, '摆位只允许 renderPower 首次一处调用，不再有中途重排');
    assert.match(toast, /textCenterY = LINEUP_POWER_ART_CENTER_Y;/, '默认值必须是底图橙区中线，不是 0');
    assert.match(toast, /@property\(\{ group: '战力横幅', tooltip: '数字起点 x[^']*' \}\)\s*textCenterX = 0;/, 'textCenterX 必须序列化，预制体里能手调');
    assert.match(toast, /@property\(\{ group: '战力横幅', tooltip: '当前数字中心 y[^']*' \}\)\s*textCenterY = LINEUP_POWER_ART_CENTER_Y;/, 'textCenterY 必须序列化');
    assert.match(toast, /deltaAnchorX = LINEUP_POWER_DELTA_ANCHOR_X;/, 'deltaAnchorX 必须序列化');
    assert.match(toast, /deltaAnchorY = LINEUP_POWER_DELTA_ANCHOR_Y;/, 'deltaAnchorY 必须序列化');
});

test('★底图：橙区中心不在 Ribbon 正中，量出来的偏移要能对上 PNG', () => {
    // `zhanli_bg` 356×91 → 显示 540×138（×1.517）；中列 alpha>128 的首末行是 24 / 83
    // → 显示 y ∈ [-58.4, 31.1]，中心 -13.65
    assert.ok(Math.abs(LINEUP_POWER_ART_CENTER_Y - (-13.65)) < 1e-9, '换底图必须重测这个值');
    assert.ok(LINEUP_POWER_ART_CENTER_Y < -8 && LINEUP_POWER_ART_CENTER_Y > -20,
        '橙区中线在中心偏下十几像素：既不能当 0，也不该偏到半条以外');
    assert.equal(LINEUP_POWER_DELTA_ANCHOR_X, 150, '右上角 +N 的 x 相对 540 宽缎带');
    assert.equal(LINEUP_POWER_DELTA_ANCHOR_Y, 56, '右上角 +N 骑在橙区上沿（31.1）上方');
});

test('★横幅：变化值为 0 / 非有限值时整条不弹（不许出现「+0」）', () => {
    const toast = body(TOAST);
    assert.match(toast, /if \(start === end\) return;/, '两边相等直接返回');
    assert.match(toast, /if \(!Number\.isFinite\(from\) \|\| !Number\.isFinite\(to\)\) return;/, '脏值静默忽略');
    assert.match(toast, /closeOnBlank = false;/, '横幅不吃点击');
    assert.match(toast, /motionEnabled = false;/, '瞬时提示不要开合过渡');
});

test('★横幅：跳数取纯函数、每帧把缩放写进当前数字，右上角 +N 用弹出曲线且不退场', () => {
    const toast = body(TOAST);
    assert.match(toast, /const count = lineupPowerCountFx\(this\.elapsed, this\.from, this\.to\);/, '跳数/落定来自 fx');
    assert.match(toast, /if \(this\.shownValue !== count\.value\) this\.renderPower\(count\.value\);/, '数值变了才写文本');
    assert.match(toast, /this\.powerLabel\.node\.setScale\(count\.scale, count\.scale, 1\);/, '顶跳缩放写到当前数字');
    assert.match(toast, /const delta = lineupPowerDeltaPopFx\(this\.elapsed\);/, '+N 弹出曲线');
    assert.match(toast, /this\.deltaLabel\.node\.setScale\(delta\.scale, delta\.scale, 1\);/, '+N 弹大');
    assert.match(toast, /this\.setNodeAlpha\(this\.deltaOpacity, delta\.alpha\);/, '+N 淡入');
    const hideCalls = toast.match(/this\.deltaLabel\.node\.active = false;/g) ?? [];
    assert.equal(hideCalls.length, 1, '只有 onInit 静止态隐藏 +N，变化阶段不许再隐藏（视频里 +5 一直留在右上角）');
    assert.ok(!/lineupPowerDeltaOutFx/.test(toast), '旧的增加数字退场曲线已删');
    assert.match(toast, /const delta = to - from;/, '+N 文本仍来自差值');
});

test('★横幅：光效四件套（爆闪 / 底图加热 / 星芒 / 光带）全部按 elapsed 纯函数驱动', () => {
    const toast = body(TOAST);
    assert.match(toast, /lineupPowerPopBurstFx\(this\.elapsed\)/, '入场爆闪');
    assert.match(toast, /lineupPowerLandBurstFx\(this\.elapsed\)/, '落定爆闪');
    assert.match(toast, /this\.burstNode\.setScale\(burst\.scale, burst\.scale, 1\);/, '爆闪缩放写 Burst');
    assert.match(toast, /this\.setNodeAlpha\(this\.burstOpacity, burst\.alpha\);/, '爆闪透明度写 Burst');
    assert.match(toast, /lineupPowerGlowFx\(this\.elapsed\)/, '星芒曲线');
    assert.match(toast, /this\.glowNode\.setScale\(glow\.scale, glow\.scale, 1\);/, '星芒缩放');
    assert.match(toast, /lineupPowerStreakFx\(this\.elapsed\)/, '光带曲线');
    assert.match(toast, /this\.streakNode\.setScale\(streak\.scaleX, 1, 1\);/, '光带只拉横向');
    assert.match(toast, /this\.bgSprite\.color = this\.tintColor;/, '底图加热写到 Bg Sprite');
    assert.match(toast, /lineupPowerEmberFx\(this\.elapsed, ember\.index\)/, '火星按 index 取曲线');
    assert.match(toast, /this\.embers = this\.collectEmbers\(\);/, 'onInit 收集一次火星句柄');
    assert.ok(!/Math\.random/.test(toast), '视图不许自己随机（火星由 fx 确定性生成）');
});

test('★横幅：旧的盖章 / 退场 / 滚动写法已撤，连点重开不重弹横幅但要重播跳数', () => {
    const toast = body(TOAST);
    assert.ok(!/lineupPowerStampFx|lineupPowerJumpFx|lineupPowerDeltaOutFx|LINEUP_POWER_RESOLVE_AT/.test(toast),
        '旧盖章 / 增加数字退场 / 旧跳动写法不许残留');
    assert.ok(!/TEXT_GAP|layoutRow 换行|描边/.test(toast.replace(/\/\*[\s\S]*?\*\//g, '')), '旧的内联排布残留');
    assert.match(toast, /this\.introBurst = !this\.popDone;/, '连点重开（popDone 已真）不补入场爆闪');
    assert.match(toast, /if \(this\.popDone\) return;/, '弹出收尾后不再进循环');
    assert.match(toast, /if \(this\.playing\) this\.applyFx\(\);/, '关闭后迟到的 update 不再写节点');
});

// ---- prefab ----

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    node?: { __id__: number };
    _components?: { __id__: number }[];
    _children?: { __id__: number }[];
    _contentSize?: { width?: number; height?: number };
    _anchorPoint?: { x?: number; y?: number };
    _spriteFrame?: { __uuid__?: string } | null;
    _opacity?: number;
    _sizeMode?: number;
    _lineWidth?: number;
    [key: string]: unknown;
}

const objects = JSON.parse(readFileSync(PREFAB, 'utf8')) as IPrefabObject[];
const childByName = (parentId: number, name: string): number => {
    for (const ref of objects[parentId]._children ?? []) {
        if (objects[ref.__id__]?._name === name) return ref.__id__;
    }
    assert.fail(`节点 ${objects[parentId]._name} 下没有子节点 ${name}`);
};
const componentOn = (nodeId: number, type: string): IPrefabObject | null => {
    for (const ref of objects[nodeId]._components ?? []) {
        const component = objects[ref.__id__];
        if (component?.__type__ === type) return component;
    }
    return null;
};
const componentIndexOn = (nodeId: number, type: string): number =>
    objects.findIndex((object) => object.__type__ === type && object.node?.__id__ === nodeId);
const rootId = 1;
const ribbonId = childByName(rootId, 'Ribbon');

test('★prefab：根节点 1×1（结构性不吃点击）、整体缩到 70%，Ribbon 540×138 居中', () => {
    const root = componentOn(rootId, 'cc.UITransform');
    assert.equal(root?._contentSize?.width, 1);
    assert.equal(root?._contentSize?.height, 1, '与 Toast 同款：只给 1×1，触摸命中不到');
    assert.equal(LINEUP_POWER_TOAST_UI_SCALE, 0.7, '用户 2026-12-16：「整个UI节点缩小成70%」');
    const rootScale = objects[rootId]._lscale as { x?: number; y?: number; z?: number } | undefined;
    assert.equal(rootScale?.x, LINEUP_POWER_TOAST_UI_SCALE, '整节点缩放挂在根节点上（Ribbon 的 scale 每帧被弹出曲线覆盖）');
    assert.equal(rootScale?.y, LINEUP_POWER_TOAST_UI_SCALE, '等比缩放，别拉扁');
    assert.equal(rootScale?.z, 1);
    const ribbon = componentOn(ribbonId, 'cc.UITransform');
    assert.equal(ribbon?._contentSize?.width, 540);
    assert.equal(ribbon?._contentSize?.height, 138, '356×91 的底图按 1.517 倍显示');
    const ribbonScale = objects[ribbonId]._lscale as { x?: number } | undefined;
    assert.equal(ribbonScale?.x, 1, 'Ribbon 本体不烘倍率，缩放交给 fx 曲线');
    // 初始静止摆位也按「左缘贴红框」公式：PowerLabel / Glow = 起点 + 预置块宽/2，Streak 贴右缘
    const powerLabelId = childByName(ribbonId, 'PowerLabel');
    const prefabWidth = componentOn(powerLabelId, 'cc.UITransform')?._contentSize?.width ?? 0;
    assert.ok(prefabWidth > 0, 'PowerLabel 预置了块宽');
    const expectedCenter = lineupPowerTextCenter(prefabWidth, 540);
    const label = (objects[powerLabelId]._lpos as { x: number }).x;
    const glow = (objects[childByName(ribbonId, 'Glow')]._lpos as { x: number }).x;
    const streak = (objects[childByName(ribbonId, 'Streak')]._lpos as { x: number }).x;
    assert.ok(Math.abs(label - expectedCenter) < 1e-6, `PowerLabel 初始 x 应按起点公式 ${expectedCenter}，实际 ${label}`);
    assert.equal(glow, label, 'Glow 跟着数字中心');
    assert.ok(Math.abs(streak - (expectedCenter + prefabWidth / 2 + LINEUP_POWER_STREAK_GAP)) < 1e-6, `Streak 初始 x 贴数字右缘，实际 ${streak}`);
});

test('★prefab：底图是 zhanli_bg，尺寸固定（CUSTOM），不走 trim', () => {
    const bgId = childByName(ribbonId, 'Bg');
    const sprite = componentOn(bgId, 'cc.Sprite');
    assert.ok(sprite, 'Bg 上缺 cc.Sprite');
    assert.equal(sprite?._spriteFrame?.__uuid__, 'ee861a79-a03e-48a9-a05c-d86129d91c15@f9941', '必须是刚入库的战力缎带');
    assert.equal(sprite?._sizeMode, 0, 'CUSTOM：底图尺寸由 UITransform 决定');
});

test('★prefab：光效节点 Burst / Glow / Streak / Embers 贴图与尺寸正确，全部 CUSTOM 不吃 trim', () => {
    const burst = childByName(ribbonId, 'Burst');
    const burstSprite = componentOn(burst, 'cc.Sprite');
    assert.equal(burstSprite?._spriteFrame?.__uuid__, 'dcb917cf-aa64-eca1-088b-b2a7eb2a68b7@f9941', 'Burst 用 hdyx_guang 放射光');
    assert.equal(burstSprite?._sizeMode, 0);
    const burstSize = componentOn(burst, 'cc.UITransform')?._contentSize;
    assert.equal(burstSize?.width, 720 * LINEUP_POWER_FX_SCALE, '爆闪尺寸按特效放大倍数序列化（720 × 2）');
    assert.equal(burstSize?.height, 300 * LINEUP_POWER_FX_SCALE);

    const glow = childByName(ribbonId, 'Glow');
    const glowSprite = componentOn(glow, 'cc.Sprite');
    assert.equal(glowSprite?._spriteFrame?.__uuid__, '81a18d7a-c831-4f56-a291-b5f14c82244c@f9941', 'Glow 用 chapter-select/glow 星芒');
    assert.equal(componentOn(glow, 'cc.UITransform')?._contentSize?.width, 170 * LINEUP_POWER_FX_SCALE);
    assert.equal(componentOn(glow, 'cc.UITransform')?._contentSize?.height, 170 * LINEUP_POWER_FX_SCALE);

    const streak = childByName(ribbonId, 'Streak');
    const streakSprite = componentOn(streak, 'cc.Sprite');
    assert.equal(streakSprite?._spriteFrame?.__uuid__, '966d35bc-45aa-4421-b2dc-560bfe132f7a@f9941', 'Streak 用 cu_star_01 柔光点拉条');
    const streakTransform = componentOn(streak, 'cc.UITransform');
    assert.equal(streakTransform?._anchorPoint?.x, 0, '锚点在左缘：scaleX 才向右甩');
    assert.equal(streakTransform?._contentSize?.width, 340 * LINEUP_POWER_FX_SCALE);
    assert.equal(streakTransform?._contentSize?.height, 22 * LINEUP_POWER_FX_SCALE);

    const embers = childByName(ribbonId, 'Embers');
    const emberChildren = (objects[embers]._children ?? []).map((ref) => objects[ref.__id__]._name);
    assert.deepEqual(emberChildren, ['Ember0', 'Ember1', 'Ember2', 'Ember3', 'Ember4', 'Ember5', 'Ember6', 'Ember7']);
    for (const name of emberChildren) {
        const id = childByName(embers, name!);
        const sprite = componentOn(id, 'cc.Sprite');
        assert.equal(sprite?._spriteFrame?.__uuid__, '966d35bc-45aa-4421-b2dc-560bfe132f7a@f9941', `${name} 用柔光点当火星`);
        assert.ok(componentOn(id, 'cc.UIOpacity'), `${name} 要自带 UIOpacity 才能单独淡出`);
        assert.equal(componentOn(id, 'cc.UITransform')?._contentSize?.width, 16 * LINEUP_POWER_FX_SCALE);
        assert.equal(componentOn(id, 'cc.UITransform')?._contentSize?.height, 16 * LINEUP_POWER_FX_SCALE);
    }
});

test('★prefab：Ribbon 子节点次序＝Burst 在底图后、光效在文字上（Burst→Bg→Glow→PowerLabel→DeltaLabel→Streak→Embers→Edge）', () => {
    const names = (objects[ribbonId]._children ?? []).map((ref) => objects[ref.__id__]._name);
    assert.deepEqual(names, ['Burst', 'Bg', 'Glow', 'PowerLabel', 'DeltaLabel', 'Streak', 'Embers', 'Edge']);
});

test('★prefab：两段文字都在、都用微软雅黑加粗 + 深棕描边，字号 46（51 上再缩 10%）', () => {
    for (const name of ['PowerLabel', 'DeltaLabel']) {
        const id = childByName(ribbonId, name);
        const label = componentOn(id, 'cc.Label');
        assert.ok(label, `${name} 上缺 cc.Label`);
        assert.equal(label?._isBold, true);
        assert.equal(label?._overflow, 0, 'NONE：实测文本宽度会回写 UITransform，排版函数靠它');
        assert.equal(label?._enableWrapText, false);
        assert.equal(label?._enableOutline, true, '橙底上白字要有描边才读得清');
        assert.equal(label?._fontSize, 46, '用户 2026-12-16：「字号整体缩小 10%」（51 × 0.9 = 45.9，取整 46）');
        assert.equal(label?._lineHeight, 54, '行高跟着字号缩 10%（60 × 0.9）');
        assert.equal(label?._outlineWidth, 4, '描边随字号收一档（5 × 0.9 ≈ 4.5）');
    }
    const power = componentOn(childByName(ribbonId, 'PowerLabel'), 'cc.Label');
    assert.equal((power?._color as { r?: number } | undefined)?.r, 255, '战力数字是白字');
});

test('★prefab：外圈橙线已停用（不再画那圈飘在底图外的椭圆矩形）', () => {
    const edgeId = childByName(ribbonId, 'Edge');
    assert.equal(objects[edgeId]._active, false, '用户 2026-12-14：「删除掉这个橙色线」');
});

test('★prefab：Ribbon、两段文字与全部光效节点都挂 UIOpacity，但初始透明度为 0 / 255 各归各位', () => {
    const ribbonOpacity = componentOn(ribbonId, 'cc.UIOpacity');
    assert.ok(ribbonOpacity, 'Ribbon 上缺 cc.UIOpacity，弹出时整条淡入要靠它');
    assert.equal(ribbonOpacity?._opacity, 255, '静止态必须满不透明');
    for (const name of ['PowerLabel', 'DeltaLabel']) {
        const labelOpacity = componentOn(childByName(ribbonId, name), 'cc.UIOpacity');
        assert.ok(labelOpacity, `${name} 上缺 cc.UIOpacity，淡入要靠它`);
        assert.equal(labelOpacity?._opacity, 255, `${name} 静止态必须满不透明`);
    }
    for (const name of ['Burst', 'Glow', 'Streak']) {
        const opacity = componentOn(childByName(ribbonId, name), 'cc.UIOpacity');
        assert.ok(opacity, `${name} 上缺 cc.UIOpacity`);
        assert.equal(opacity?._opacity, 0, `${name} 开场必须透明，等动效点亮`);
    }
});

test('★prefab：组件把引用都绑成组件/节点，不是同名节点名', () => {
    const rootComponent = objects.find((object) => object.__type__ === 'f0924d2ZhVPF6pTgQ/ibWhV');
    assert.ok(rootComponent, 'prefab 里没有 LineupPowerToast 组件（压缩 uuid 变了？）');
    const bgId = childByName(ribbonId, 'Bg');
    const powerId = childByName(ribbonId, 'PowerLabel');
    const deltaId = childByName(ribbonId, 'DeltaLabel');
    const burstId = childByName(ribbonId, 'Burst');
    const glowId = childByName(ribbonId, 'Glow');
    const streakId = childByName(ribbonId, 'Streak');
    const embersId = childByName(ribbonId, 'Embers');
    const refOf = (key: string): number | undefined => (rootComponent[key] as { __id__?: number } | undefined)?.__id__;
    assert.equal(refOf('ribbon'), ribbonId);
    assert.equal(refOf('ribbonOpacity'), componentIndexOn(ribbonId, 'cc.UIOpacity'));
    assert.equal(refOf('bgSprite'), componentIndexOn(bgId, 'cc.Sprite'), '底图加热绑到 Bg 的 Sprite');
    assert.equal(refOf('powerLabel'), componentIndexOn(powerId, 'cc.Label'));
    assert.equal(refOf('deltaLabel'), componentIndexOn(deltaId, 'cc.Label'));
    assert.equal(refOf('powerOpacity'), componentIndexOn(powerId, 'cc.UIOpacity'));
    assert.equal(refOf('deltaOpacity'), componentIndexOn(deltaId, 'cc.UIOpacity'));
    assert.equal(refOf('burstNode'), burstId);
    assert.equal(refOf('burstOpacity'), componentIndexOn(burstId, 'cc.UIOpacity'));
    assert.equal(refOf('glowNode'), glowId);
    assert.equal(refOf('glowOpacity'), componentIndexOn(glowId, 'cc.UIOpacity'));
    assert.equal(refOf('streakNode'), streakId);
    assert.equal(refOf('streakOpacity'), componentIndexOn(streakId, 'cc.UIOpacity'));
    assert.equal(refOf('emberRoot'), embersId);
    assert.equal(rootComponent.bg, undefined, '旧的只缩底图引用已撤（现在整条 Ribbon 一起缩放）');
    assert.equal(rootComponent.popupLayer, 2, 'TOP 层：盖在养成页 / 弹窗之上');
    assert.equal(rootComponent.closeOnBlank, false);
    assert.equal(rootComponent.textCenterX, 0, '横向居中量序列化进预制体，编辑器中可手调');
    assert.equal(rootComponent.textCenterY, LINEUP_POWER_ART_CENTER_Y, '纵向居中量序列化进预制件，默认对齐橙区中线');
    assert.equal(rootComponent.deltaAnchorX, LINEUP_POWER_DELTA_ANCHOR_X, '右上角 +N 的 x 序列化进预制体');
    assert.equal(rootComponent.deltaAnchorY, LINEUP_POWER_DELTA_ANCHOR_Y, '右上角 +N 的 y 序列化进预制体');
    assert.equal((rootComponent.duration as number), 3);
});
