/**
 * 静态云的**待机波动**（2026-12-01 用户口径）：
 *
 * > 1. 从左往右的逐列过渡做动画
 * > 2. 每竖列随机抽取 2~5 个云做左-右-左-右 5px 的来回循环移动，最后回正的动画，
 * >    同时伴随 scale 缩成 0.8-1-0.8 的循环
 *
 * 锁五件事：
 * ① 分列 = 按 x 分桶、列号升序（列号大 = 屏幕上更靠右）；
 * ② 每列抽 2~5 朵（满列时），且同一波里一朵云只动一次；
 * ③ 起手按列号依次后延 ⇒ 看到的是"一道波从左扫到右"，整波时长盖得住最后一朵；
 * ④ 姿态：`p=0/1` 正好 `x=0 / scale=1`（"最后回正"是式子自带的），
 *    极值处 `|x|=5` 且 `scale` 落到这朵云自己的下限（0.93~0.98；scale 跟位移**同相位**，
 *    不是在自己的原位瘪一下）；
 * ⑤ 视图只摆**铺满层**、退场期间停摆、重建换节点时时钟不归零。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
    TERRITORY_CLOUD_IDLE_COLUMN_STEP,
    TERRITORY_CLOUD_IDLE_COLUMN_WIDTH,
    TERRITORY_CLOUD_IDLE_LOOPS,
    TERRITORY_CLOUD_IDLE_MAX_WAVES,
    TERRITORY_CLOUD_IDLE_OVERLAP_RATIO,
    TERRITORY_CLOUD_IDLE_OVERLAP_SECONDS,
    TERRITORY_CLOUD_IDLE_PICK_MAX,
    TERRITORY_CLOUD_IDLE_PICK_MIN,
    TERRITORY_CLOUD_IDLE_RETRY_SECONDS,
    TERRITORY_CLOUD_IDLE_SCALE_MIN,
    TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL,
    TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR,
    TERRITORY_CLOUD_IDLE_SCHEDULE_EMPTY,
    TERRITORY_CLOUD_IDLE_SECONDS,
    TERRITORY_CLOUD_IDLE_SWAY_PX,
    territoryCloudIdleColumns,
    territoryCloudIdleOverlap,
    territoryCloudIdlePose,
    territoryCloudIdleTick,
    territoryCloudIdleWave,
    type ITerritoryCloudIdleSchedule,
    type ITerritoryCloudIdleUnit,
} from '../assets/script/app/territory/model/TerritoryCloudIdle';

const MODEL = 'assets/script/app/territory/model/TerritoryCloudIdle.ts';
const VIEW = 'assets/script/app/territory/view/TerritoryCloudView.ts';

const src = (path: string): string => readFileSync(path, 'utf8');
/** 去掉块 / 行注释，只留真代码 —— 防止「注释里写了就算接线」的假绿。 */
const body = (path: string): string => src(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

/** 从 `startMarker` 起按花括号配平切出一个函数的函数体（切不到就返回空串，让断言直接红）。 */
function sliceMethod(source: string, startMarker: string): string {
    const from = source.indexOf(startMarker);
    if (from < 0) return '';
    let depth = 0;
    for (let index = from; index < source.length; index += 1) {
        const ch = source[index];
        if (ch === '{') depth += 1;
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(from, index + 1);
        }
    }
    return source.slice(from);
}

/** 造一片"满格"的云：`columns` 列 × 每列 `per` 朵（x 带一点点抖动，仍在同一桶里）。 */
function field(columns: number, per: number): number[] {
    const xs: number[] = [];
    for (let column = 0; column < columns; column += 1) {
        for (let i = 0; i < per; i += 1) xs.push(column * TERRITORY_CLOUD_IDLE_COLUMN_WIDTH + i * 4);
    }
    return xs;
}

function groupByColumn(units: readonly ITerritoryCloudIdleUnit[]): Map<number, ITerritoryCloudIdleUnit[]> {
    const map = new Map<number, ITerritoryCloudIdleUnit[]>();
    for (const unit of units) {
        const list = map.get(unit.column);
        if (list) list.push(unit);
        else map.set(unit.column, [unit]);
    }
    return map;
}

// ============================================================
// ① 常量口径
// ============================================================

test('① 常量：5px / 0.8 / 至少两个来回 / 慢到能看出"呼吸"', () => {
    assert.equal(TERRITORY_CLOUD_IDLE_SWAY_PX, 5);
    assert.equal(TERRITORY_CLOUD_IDLE_SCALE_MIN, 0.95);
    // 逐朵随机区间：0.93~0.98，必须包住基准值、且都 < 1（不然就是"不缩"）。
    assert.equal(TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR, 0.93);
    assert.equal(TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL, 0.98);
    assert.ok(TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR < TERRITORY_CLOUD_IDLE_SCALE_MIN);
    assert.ok(TERRITORY_CLOUD_IDLE_SCALE_MIN < TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL);
    assert.ok(TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL < 1);
    // 「0.8 太大了」是这一批的原话：下限必须明显收窄（旧值 0.8 ⇒ 现在连区间底 0.93 都不许回去）。
    assert.ok(TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR > 0.8);
    // "左-右-左-右" 至少要两个完整往返，只跑一圈读成"晃了一下"。
    assert.ok(TERRITORY_CLOUD_IDLE_LOOPS >= 2, `LOOPS=${TERRITORY_CLOUD_IDLE_LOOPS}`);
    // 一朵云一轮别短于 1s：常驻待机，快了像视频掉帧。
    assert.ok(TERRITORY_CLOUD_IDLE_SECONDS >= 1, `SECONDS=${TERRITORY_CLOUD_IDLE_SECONDS}`);
    assert.equal(TERRITORY_CLOUD_IDLE_PICK_MIN, 2);
    assert.equal(TERRITORY_CLOUD_IDLE_PICK_MAX, 5);
    assert.ok(TERRITORY_CLOUD_IDLE_PICK_MIN < TERRITORY_CLOUD_IDLE_PICK_MAX);
    // 逐列错开：比"一朵云一轮"短一个量级，否则波还没扫完前一列就已经回正了。
    assert.ok(TERRITORY_CLOUD_IDLE_COLUMN_STEP > 0);
    assert.ok(TERRITORY_CLOUD_IDLE_COLUMN_STEP < TERRITORY_CLOUD_IDLE_SECONDS / 2);
    // 交叠由「下一波提前起手」实现（不再是"播一波歇一波"），它自己在上一条用例里钉。
    assert.ok(TERRITORY_CLOUD_IDLE_OVERLAP_SECONDS > 0);
    assert.ok(TERRITORY_CLOUD_IDLE_COLUMN_WIDTH > 0);
});

test('① 时间常量是同一个节拍器：改速率要一起乘（变速别把"逐列"改没了）', () => {
    // 同时有几种相位在动 = 一朵云的时长 ÷ 列间隔。这个"波深"必须稳定：
    // 只把 SECONDS 拉长（比如 ×5 而 STEP 不动）⇒ 四十多列同时动，屏幕上读成"整片云一起呼吸"。
    const depth = TERRITORY_CLOUD_IDLE_SECONDS / TERRITORY_CLOUD_IDLE_COLUMN_STEP;
    assert.ok(depth >= 6 && depth <= 13, `波深 ${depth.toFixed(1)} 列（正常 8~9 列）`);
});

test('① 交叠只占一波的一小截，且最多两波同时在跑（2026-12-03「不要冷却」）', () => {
    // 用户原话：「云层的呼吸动画是无缝循环的，现在是播了 1 次中间会等待冷却吗」⇒ 去掉 12s 静止，
    // 改成两波交叠。交叠时长必须**远小于**一波：等于一波就是"两波永远同时"，云一起呼吸。
    const ratio = TERRITORY_CLOUD_IDLE_OVERLAP_SECONDS / TERRITORY_CLOUD_IDLE_SECONDS;
    assert.ok(ratio > 0, '交叠为 0 就退回「演一波停一下」，那正是这次要去掉的东西');
    assert.ok(ratio <= 0.5, `交叠/一波 = ${ratio.toFixed(2)}，交叠太长读成"整片一直在动"`);
    assert.equal(TERRITORY_CLOUD_IDLE_MAX_WAVES, 2, '两波就够无缝；三波只是成倍烧 CPU');
    assert.ok(TERRITORY_CLOUD_IDLE_RETRY_SECONDS > 0, '编不出波时不能每帧重试（空转会卡）');
});

test('① 模型零 `cc`：待机曲线要能在沙盒里直接跑', () => {
    assert.equal(/from\s+'cc'/.test(body(MODEL)), false);
});

// ============================================================
// ② 分列
// ============================================================

test('② 分列：按 x 分桶，列号 0,1,2… 就是屏幕上从左到右', () => {
    const columns = territoryCloudIdleColumns([0, 10, 20]);
    assert.equal(columns.length, 1);
    assert.deepEqual([...columns[0].indexes], [0, 1, 2]);

    const wide = territoryCloudIdleColumns([0, 66, 132]);
    assert.equal(wide.length, 3);
    assert.deepEqual(wide.map((item) => item.column), [0, 1, 2]);
    assert.deepEqual(wide.map((item) => [...item.indexes]), [[0], [1], [2]]);
});

test('② 分列：乱序输入也按 x 升序编号（不是按数组下标）', () => {
    // 下标 0 在最右边、下标 2 在最左边 ⇒ 列 0 必须装下标 2。
    const columns = territoryCloudIdleColumns([132, 66, 0]);
    assert.deepEqual(columns.map((item) => [...item.indexes]), [[2], [1], [0]]);
});

test('② 分列：非有限 x 丢掉、非法入参退化成空', () => {
    const columns = territoryCloudIdleColumns([0, Number.NaN, 66, Number.POSITIVE_INFINITY]);
    assert.deepEqual(columns.map((item) => [...item.indexes]), [[0], [2]]);
    assert.deepEqual(territoryCloudIdleColumns([]), []);
    assert.deepEqual(territoryCloudIdleColumns([0, 1], 0), []);
    assert.deepEqual(territoryCloudIdleColumns([0, 1], Number.NaN), []);
    assert.deepEqual(territoryCloudIdleColumns([Number.NaN]), []);
});

// ============================================================
// ③ 抽 2~5 朵 + 从左往右
// ============================================================

test('③ 每列抽 2~5 朵，且同一波里一朵云只动一次', () => {
    const xs = field(12, 10);
    const wave = territoryCloudIdleWave(xs, 1);
    const groups = groupByColumn(wave.units);
    assert.equal(groups.size, 12);
    for (const [column, units] of groups) {
        assert.ok(units.length >= TERRITORY_CLOUD_IDLE_PICK_MIN, `列 ${column} 只抽了 ${units.length}`);
        assert.ok(units.length <= TERRITORY_CLOUD_IDLE_PICK_MAX, `列 ${column} 抽了 ${units.length}`);
    }
    const indexes = wave.units.map((unit) => unit.index);
    assert.equal(new Set(indexes).size, indexes.length, '同一朵云在一波里出现了两次');

    // 每朵云有自己的缩放下限，且落在 0.93~0.98。
    const mins = wave.units.map((unit) => unit.scaleMin);
    for (const min of mins) {
        assert.ok(min >= TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR - 1e-12, `scaleMin=${min} 低于区间`);
        assert.ok(min <= TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL + 1e-12, `scaleMin=${min} 高于区间`);
    }
    // 整片共用一个下限 ⇒ 读成"整体在缩放"，不是一朵一朵在呼吸。
    assert.ok(new Set(mins.map((min) => min.toFixed(6))).size > 1, '所有云抽到了同一个下限');
});

test('③ 起手按列号依次后延：后一列最早的一朵也在前一列最晚那朵之后', () => {
    const wave = territoryCloudIdleWave(field(8, 10), 1);
    const groups = groupByColumn(wave.units);
    const columns = [...groups.keys()].sort((a, b) => a - b);
    for (let i = 1; i < columns.length; i += 1) {
        const previous = groups.get(columns[i - 1])!;
        const current = groups.get(columns[i])!;
        const previousEnd = Math.max(...previous.map((unit) => unit.startAt));
        const currentStart = Math.min(...current.map((unit) => unit.startAt));
        assert.ok(
            previousEnd < currentStart,
            `列 ${columns[i - 1]} 收到 ${previousEnd.toFixed(3)}s，列 ${columns[i]} 却从 ${currentStart.toFixed(3)}s 起手`,
        );
        // 列间差就是一个 COLUMN_STEP（抖动最多再加一点点）。
        assert.ok(currentStart - previousEnd <= TERRITORY_CLOUD_IDLE_COLUMN_STEP);
    }
});

test('③ 整波时长盖得住最后一朵（否则它会被拦腰掐断）', () => {
    const wave = territoryCloudIdleWave(field(10, 8), 1);
    const lastStart = Math.max(...wave.units.map((unit) => unit.startAt));
    assert.ok(
        wave.seconds >= lastStart + TERRITORY_CLOUD_IDLE_SECONDS,
        `seconds=${wave.seconds.toFixed(3)} 撑不住 ${(lastStart + TERRITORY_CLOUD_IDLE_SECONDS).toFixed(3)}`,
    );
    // 也别无谓地长：最后多出来的只是起手抖动。
    assert.ok(wave.seconds <= lastStart + TERRITORY_CLOUD_IDLE_SECONDS + 0.1);
});

test('③ 换一波换一批云；同一波两次调用结果完全一致', () => {
    const xs = field(10, 10);
    const first = territoryCloudIdleWave(xs, 1);
    const again = territoryCloudIdleWave(xs, 1);
    assert.deepEqual(
        again.units.map((unit) => [unit.index, unit.startAt, unit.scaleMin]),
        first.units.map((unit) => [unit.index, unit.startAt, unit.scaleMin]),
        '同一波重算必须逐字相同（含随机下限），否则云会每帧抖',
    );
    const other = territoryCloudIdleWave(xs, 2);
    const picks = (wave: typeof first): string => wave.units.map((unit) => unit.index).sort((a, b) => a - b).join(',');
    assert.notEqual(picks(other), picks(first), '换一波还是同一批云 ⇒ 玩家会看出规律');
});

test('③ 空列 / 单朵列不越界、不返回幽灵档期', () => {
    assert.deepEqual(territoryCloudIdleWave([], 1), { units: [], seconds: 0 });
    const single = territoryCloudIdleWave([0], 1);
    assert.equal(single.units.length, 1);
    assert.equal(single.units[0].index, 0);
    assert.ok(single.seconds > 0);
});

// ============================================================
// ④ 姿态
// ============================================================

test('④ 没轮到 / 刚起手 ⇒ started=false，不写节点', () => {
    const before = territoryCloudIdlePose(0.3, 0.5);
    assert.deepEqual({ ...before }, { x: 0, scale: 1, started: false, done: false });
    // `elapsed === startAt` 是 p=0：位移本来就是 0，视图不必白写一帧。
    const atStart = territoryCloudIdlePose(0.5, 0.5);
    assert.equal(atStart.started, false);
});

test('④ p=1 ⇒ done=true 且正好是 0 / 1（"最后回正"不靠额外插值）', () => {
    const pose = territoryCloudIdlePose(0.4 + TERRITORY_CLOUD_IDLE_SECONDS, 0.4);
    assert.equal(pose.done, true);
    assert.equal(pose.started, true);
    assert.equal(pose.x, 0);
    assert.equal(pose.scale, 1);
    // 越过终点还是同一档（视图会一直读到"收工"才停）。
    const later = territoryCloudIdlePose(0.4 + TERRITORY_CLOUD_IDLE_SECONDS * 3, 0.4);
    assert.deepEqual({ ...later }, { x: 0, scale: 1, started: true, done: true });
});

test('④ 极值处 |x|=5 且 scale 落到这朵云自己的下限（scale 跟位移同相位）', () => {
    // 一个"半周期"= 1/(2·LOOPS) 的进度；第一个极值在 1/(4·LOOPS)。
    const peak = 1 / (4 * TERRITORY_CLOUD_IDLE_LOOPS);
    const at = peak * TERRITORY_CLOUD_IDLE_SECONDS;
    const pose = territoryCloudIdlePose(at, 0);
    assert.ok(Math.abs(pose.x - TERRITORY_CLOUD_IDLE_SWAY_PX) < 1e-9, `x=${pose.x}`);
    // 不传下限 ⇒ 用基准 0.95。
    assert.ok(Math.abs(pose.scale - TERRITORY_CLOUD_IDLE_SCALE_MIN) < 1e-9, `scale=${pose.scale}`);
    // 传了就用传的（视图就是这么逐朵传的）：区间两端都要精确命中。
    for (const min of [TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR, 0.93, TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL]) {
        const own = territoryCloudIdlePose(at, 0, min);
        assert.ok(Math.abs(own.scale - min) < 1e-9, `scaleMin=${min} 却缩到 ${own.scale}`);
    }
});

test('④ 下限非法（0 / 负数 / NaN / >1）退回基准值，别把云缩成一个点', () => {
    const peak = (1 / (4 * TERRITORY_CLOUD_IDLE_LOOPS)) * TERRITORY_CLOUD_IDLE_SECONDS;
    for (const bad of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
        const pose = territoryCloudIdlePose(peak, 0, bad);
        assert.ok(Math.abs(pose.scale - TERRITORY_CLOUD_IDLE_SCALE_MIN) < 1e-9, `下限 ${bad} 没退回基准`);
    }
    // 下限正好 1 = 不缩（合法，别当成非法值）。
    assert.ok(Math.abs(territoryCloudIdlePose(peak, 0, 1).scale - 1) < 1e-12);
});

test('④ 回中间时位移归零、缩放回到 1', () => {
    const pose = territoryCloudIdlePose(0.5 * TERRITORY_CLOUD_IDLE_SECONDS, 0);
    assert.ok(Math.abs(pose.x) < 1e-9, `x=${pose.x}`);
    assert.ok(Math.abs(pose.scale - 1) < 1e-9, `scale=${pose.scale}`);
});

test('④ 全程不越界，且 |位移| 与缩放严格同步（区间两端各扫一遍）', () => {
    const total = TERRITORY_CLOUD_IDLE_SECONDS;
    for (const min of [TERRITORY_CLOUD_IDLE_SCALE_MIN_FLOOR, TERRITORY_CLOUD_IDLE_SCALE_MIN_CEIL]) {
        let maxAbs = 0;
        let minScale = 1;
        for (let step = 1; step < 400; step += 1) {
            const pose = territoryCloudIdlePose((total * step) / 400, 0, min);
            maxAbs = Math.max(maxAbs, Math.abs(pose.x));
            minScale = Math.min(minScale, pose.scale);
            assert.ok(Math.abs(pose.x) <= TERRITORY_CLOUD_IDLE_SWAY_PX + 1e-9);
            assert.ok(pose.scale >= min - 1e-9, `scaleMin=${min} 却缩到 ${pose.scale}`);
            assert.ok(pose.scale <= 1 + 1e-9);
            // 同相位：位移走到几成，缩放就缩到几成；写成 cos 曲线会在这里露出来
            //（最大位移处只缩一半幅度，而正中间反而到底）。
            const travel = Math.abs(pose.x) / TERRITORY_CLOUD_IDLE_SWAY_PX;
            const shrink = (1 - pose.scale) / (1 - min);
            assert.ok(Math.abs(travel - shrink) < 1e-9, `travel=${travel} shrink=${shrink}`);
        }
        assert.ok(Math.abs(maxAbs - TERRITORY_CLOUD_IDLE_SWAY_PX) < 1e-3);
        assert.ok(Math.abs(minScale - min) < 1e-3, `scaleMin=${min} 的最低点只到 ${minScale}`);
    }
});

test('④ 收尾那一帧已经基本回正（不靠 `done` 兜底也看不出跳）', () => {
    const pose = territoryCloudIdlePose(TERRITORY_CLOUD_IDLE_SECONDS * 0.999, 0);
    assert.equal(pose.done, false);
    // sin(4π·0.999) 只剩 1.26% 行程（≈0.06px），肉眼与 0 无异。
    assert.ok(Math.abs(pose.x) < TERRITORY_CLOUD_IDLE_SWAY_PX * 0.05, `x=${pose.x}`);
    const shrink = (1 - TERRITORY_CLOUD_IDLE_SCALE_MIN) * 0.05;
    assert.ok(pose.scale > 1 - shrink, `scale=${pose.scale}`);
});

test('④ 非法入参退化成"不动"', () => {
    const bad = territoryCloudIdlePose(Number.NaN, 0);
    assert.deepEqual({ ...bad }, { x: 0, scale: 1, started: false, done: false });
    const badStart = territoryCloudIdlePose(1, Number.NaN);
    assert.deepEqual({ ...badStart }, { x: 0, scale: 1, started: false, done: false });
});

// ============================================================
// ⑤ 视图接线
// ============================================================

test('⑤ 视图接的是真模型（curves 来自 `../model/TerritoryCloudIdle`）', () => {
    const code = body(VIEW);
    assert.ok(code.includes("from '../model/TerritoryCloudIdle'"));
    assert.ok(code.includes('territoryCloudIdleWave'));
    assert.ok(code.includes('territoryCloudIdlePose'));
});

test('⑤ `step` 里排在铺满层退场之后、消散早退之前', () => {
    const stepBody = sliceMethod(body(VIEW), 'step(dt: number): void {');
    assert.ok(stepBody.includes('this.stepCloudIdle(delta);'), '`step` 没调待机波');
    const fade = stepBody.indexOf('this.stepFillFade(delta);');
    const idle = stepBody.indexOf('this.stepCloudIdle(delta);');
    const early = stepBody.indexOf('if (!this.dissolving.size) return;');
    assert.ok(fade >= 0 && idle >= 0 && early >= 0);
    assert.ok(fade < idle, '待机波要排在退场之后（同一帧先算淡出再摆波）');
    assert.ok(idle < early, '待机波排在消散早退之后 ⇒ 没云在散时整段不执行');
});

test('⑤ 只摆铺满层（不抢云块层 / 云洞层的节点）', () => {
    const poseBody = sliceMethod(body(VIEW), 'private applyIdlePose(): void {');
    assert.ok(poseBody.includes('this.fillSprites'));
    assert.ok(poseBody.includes('this.fillShadowSprites'), '影子不跟着摆 ⇒ 云在动、影子不动');
    assert.equal(poseBody.includes('this.sprites'), false, '云块层的云会散场，不许再摆待机');
    assert.equal(poseBody.includes('pocketSprites'), false, '云洞层同理');
    // 位移是"基准 + 摆动"，不是把绝对坐标写死。
    assert.ok(poseBody.includes('slot.x + pose.x'));
    // 缩放下限逐朵传：整片一个数会读成"整体在缩放"。
    assert.ok(poseBody.includes('unit.scaleMin'), '下限没逐朵传 ⇒ 所有云缩成同一个数');
});

test('⑤ 退场 / 退完期间停摆（两个时间轴不许抢同一个节点）', () => {
    const idleBody = sliceMethod(body(VIEW), 'private stepCloudIdle(delta: number): void {');
    assert.ok(idleBody.includes('this.fillFadeElapsed >= 0'));
    assert.ok(idleBody.includes('this.fillDismissed'));
    assert.ok(idleBody.includes('this.endIdleWave('), '收工的波要把云批回基准位');
    assert.ok(idleBody.includes('this.resetIdle()'), '退场 / 退完时要停摆');
    // 调度交给模型（纯函数），视图里不许再自己写时钟。
    assert.ok(idleBody.includes('territoryCloudIdleTick'), '波次推进要走 `territoryCloudIdleTick`');
    assert.equal(idleBody.includes('this.idleElapsed'), false, '时钟收在调度对象里，不再散成字段');
    // 收一波要真的把坐标 / 缩放批回基准（一波末尾留了抖动尾巴，p 不一定到 1）。
    const endBody = sliceMethod(body(VIEW), 'private endIdleWave(');
    assert.ok(endBody.includes('body.setUniformScale(TERRITORY_CLOUD_SCALE, TERRITORY_CLOUD_SCALE)'));
    assert.ok(endBody.includes('shadow.setUniformScale(TERRITORY_CLOUD_SCALE, TERRITORY_CLOUD_SCALE)'));
});

test('⑤ 重建 / 差量同步铺满层：时钟不归零（否则每解锁一格那道波就从头再来）', () => {
    const rebuildBody = sliceMethod(body(VIEW), 'private reconcileFill(): void {');
    assert.ok(rebuildBody.includes('this.rebindIdleWave()'), '节点身份变了要按新下标重挂在跑的波');
    // 差量同步里**不许**把调度整个丢掉（`resetIdle` 只在 `show === false` 那一支，整层作废时才用）。
    assert.equal(rebuildBody.includes('TERRITORY_CLOUD_IDLE_SCHEDULE_EMPTY'), false,
        '重建不是作废：波要接着跑');
    const rebindBody = sliceMethod(body(VIEW), 'private rebindIdleWave(): void {');
    assert.equal(rebindBody.includes('elapsed: 0'), false, '重挂不许把时钟按回 0');
    assert.ok(rebindBody.includes('this.applyIdlePose()'), '新节点要补一帧当前姿态');
    // 两条波要按顺序重编：新波是排除了旧波占着的云才编出来的。
    assert.ok(rebindBody.includes('taken'), '重挂要重放排除集合，否则两波会抢同一朵云');
    // 整层作废（换章 / 收起）才归零。
    const clearBody = sliceMethod(body(VIEW), 'private clearFill(): void {');
    assert.ok(clearBody.includes('this.resetIdle()'));
});

// ============================================================
// ⑥ 波次调度：两波交叠 ⇒ 屏幕上没有全静的帧
// ============================================================

/** 跑 `seconds` 秒（60fps），每一拍都把 `(schedule, finished)` 记下来。 */
function runIdle(xs: number[], seconds: number, schedule: ITerritoryCloudIdleSchedule = TERRITORY_CLOUD_IDLE_SCHEDULE_EMPTY): {
    schedule: ITerritoryCloudIdleSchedule;
    frames: { schedule: ITerritoryCloudIdleSchedule; finished: number }[];
} {
    const frames: { schedule: ITerritoryCloudIdleSchedule; finished: number }[] = [];
    let current = schedule;
    const step = 1 / 60;
    for (let t = 0; t < seconds; t += step) {
        const result = territoryCloudIdleTick(current, xs, step);
        current = result.schedule;
        frames.push({ schedule: current, finished: result.finished.length });
    }
    return { schedule: current, frames };
}

const indexesOf = (units: readonly ITerritoryCloudIdleUnit[]): Set<number> => new Set(units.map((u) => u.index));

test('⑥ 无缝：60 秒里没有一帧是「零波在跑」（用户要的就是去掉那个冷却）', () => {
    const xs = field(12, 8);
    const { frames } = runIdle(xs, 60);
    const empty = frames.findIndex((frame) => frame.schedule.waves.length === 0);
    assert.equal(empty, -1, `第 ${empty} 帧整片静止 ⇒ 又回到「播一次停一下」`);

    // 也不许"两波之间空一拍"：任意连续 1 秒里都得有云处在「已起手、还没播完」的中间段。
    // （每波的**第一朵**起手还要等 `startAt` 那点抖动，所以从第 1 秒起算窗口。）
    const moving = frames.map((frame) => frame.schedule.waves.some((wave) => wave.units.some((unit) => {
        const pose = territoryCloudIdlePose(wave.elapsed, unit.startAt, unit.scaleMin);
        return pose.started && !pose.done;
    })));
    const window = 60;
    for (let index = window; index < moving.length; index += 1) {
        const anyMoving = moving.slice(index - window, index).some(Boolean);
        assert.ok(anyMoving, `t≈${(index / 60).toFixed(2)}s 前后 1 秒一朵云都没动（那就是空档）`);
    }
});

test('⑥ 交叠：前后两波真的同时在跑，且最多两条', () => {
    const { frames } = runIdle(field(12, 8), 60);
    const two = frames.filter((frame) => frame.schedule.waves.length === 2);
    assert.ok(two.length > 0, '一秒都没出现两波并存 ⇒ 交叠没生效（还是首尾硬接）');
    const most = Math.max(...frames.map((frame) => frame.schedule.waves.length));
    assert.ok(most <= TERRITORY_CLOUD_IDLE_MAX_WAVES, `同时 ${most} 波，超过上限`);
    // 交叠占比别太夸张：两波并存的时间应远小于总时长（否则读成"整片一直在动"）。
    assert.ok(two.length / frames.length < 0.4, `两波并存占 ${(100 * two.length / frames.length).toFixed(0)}%，太多`);
});

test('⑥ 互斥：两波并存时一朵云只归一条波（不然两个时间轴抢同一只节点）', () => {
    const { frames } = runIdle(field(12, 8), 60);
    for (const frame of frames) {
        const seen = new Set<number>();
        for (const wave of frame.schedule.waves) {
            for (const index of indexesOf(wave.units)) {
                assert.equal(seen.has(index), false, `云 #${index} 同时被两条波写着（会抖成一团）`);
                seen.add(index);
            }
        }
    }
});

test('⑥ 换批：每一波换一批云（round 递增），不会一直动同几朵', () => {
    const { frames, schedule } = runIdle(field(12, 8), 60);
    const rounds = new Set<number>();
    for (const frame of frames) {
        for (const wave of frame.schedule.waves) rounds.add(wave.round);
    }
    assert.ok(rounds.size >= 3, `60 秒只发了 ${rounds.size} 波`);
    assert.ok([...rounds].every((round) => round > 0));
    assert.ok(schedule.round >= 3);
});

test('⑥ 收工：到期那一拍要回报给视图（它得把云批回基准位）', () => {
    const { frames } = runIdle(field(6, 8), 20);
    const endings = frames.filter((frame) => frame.finished > 0);
    assert.ok(endings.length >= 1, '一波都没收工？交叠让波永远不结束就是泄漏');
    // 收工的那一拍，结束的波不许还留在活波里。
    for (const frame of frames) {
        assert.ok(frame.schedule.waves.length <= TERRITORY_CLOUD_IDLE_MAX_WAVES);
    }
});

test('⑥ 短波：交叠被 25% 夹住，不会「刚起手就已到期」', () => {
    assert.equal(territoryCloudIdleOverlap(0), 0);
    assert.equal(territoryCloudIdleOverlap(Number.NaN), 0);
    assert.equal(territoryCloudIdleOverlap(-5), 0);
    // 一波 8.3s（单列）⇒ 交叠 2.075，而不是写死的 3。
    assert.ok(Math.abs(territoryCloudIdleOverlap(8.3) - 8.3 * TERRITORY_CLOUD_IDLE_OVERLAP_RATIO) < 1e-9);
    // 长波（十来列 ≈ 16.4s）⇒ 取写死的 3。
    assert.equal(territoryCloudIdleOverlap(16.4), TERRITORY_CLOUD_IDLE_OVERLAP_SECONDS);

    // 只有一列（波很短）也不许"刚起手就已到期"⇒ 30 秒里发的波数应该是个位数。
    const single = runIdle([0, 4, 8], 30);
    const rounds = new Set<number>();
    for (const frame of single.frames) {
        for (const wave of frame.schedule.waves) rounds.add(wave.round);
    }
    assert.ok(rounds.size <= 8, `单列 30 秒发了 ${rounds.size} 波，交叠没被夹住`);
});

test('⑥ 云不够时：编不出波就按 RETRY 稍后再试，不许每帧空转', () => {
    // 单朵云：第一波占了它，第二波起手时会被 `exclude` 排空。
    const xs = [0];
    const first = territoryCloudIdleTick(TERRITORY_CLOUD_IDLE_SCHEDULE_EMPTY, xs, 1 / 60);
    assert.equal(first.schedule.waves.length, 1, '开局第一拍就要起波');
    assert.equal(first.schedule.waves[0].units.length, 1);
    // 把这一波推到「该起下一波、但还没收工」的位置（秒数 − 交叠之后、秒数之前）。
    const wave = first.schedule.waves[0];
    const near = { ...first.schedule, waves: [{ ...wave, elapsed: wave.seconds - 1 }] };
    const blocked = territoryCloudIdleTick(near, xs, 1 / 60);
    assert.equal(blocked.schedule.waves.length, 1, '编不出波就不该硬起一条空的');
    assert.ok(blocked.schedule.retryAfter > 0, `要按 RETRY 稍后再试（实得 ${blocked.schedule.retryAfter}）`);
    assert.equal(blocked.schedule.retryAfter, TERRITORY_CLOUD_IDLE_RETRY_SECONDS);
    // 重试期内别每帧再试（那才是"空转"）。
    const again = territoryCloudIdleTick(blocked.schedule, xs, 1 / 60);
    assert.equal(again.schedule.waves.length, 1);
    assert.ok(again.schedule.retryAfter < TERRITORY_CLOUD_IDLE_RETRY_SECONDS, '重试计时没走');
    // 旧波收工后（云被释放）就能起来 —— 而且**不等**重试计时（否则又留一个空档）。
    const later = territoryCloudIdleTick(
        { ...blocked.schedule, waves: [{ ...blocked.schedule.waves[0], elapsed: blocked.schedule.waves[0].seconds }] },
        xs,
        1 / 60,
    );
    assert.equal(later.finished.length, 1);
    assert.equal(later.schedule.waves.length, 1, '旧波收工后要能立刻起新的');
});

test('⑥ 纯函数：不改入参（视图每帧都拿同一个对象喂进来）', () => {
    const xs = field(4, 8);
    const schedule: ITerritoryCloudIdleSchedule = {
        waves: [{ round: 1, units: territoryCloudIdleWave(xs, 1).units, seconds: 16, elapsed: 1, done: [] }],
        round: 1,
        retryAfter: 0,
    };
    const before = schedule.waves[0].elapsed;
    const lengthBefore = schedule.waves.length;
    territoryCloudIdleTick(schedule, xs, 0.5);
    assert.equal(schedule.waves[0].elapsed, before, '入参的 elapsed 被改写了');
    assert.equal(schedule.waves.length, lengthBefore);
});
