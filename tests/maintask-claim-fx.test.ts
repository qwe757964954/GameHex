import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as RoundedRectPath from '../assets/script/core/math/RoundedRectPath';
import * as MainTaskClaimFxSpec from '../assets/script/app/maintask/MainTaskClaimFxSpec';
import {
    taskClaimBreath,
    taskClaimSweepAt,
    taskClaimSweepInto,
    taskClaimSweepXOf,
    taskEdgePatrolAlphaAt,
    taskEdgePatrolHeadAt,
    taskEdgePatrolRect,
    taskSparkHomes,
    taskSparkPeakY,
    taskSparkPoseAt,
    taskSparkPoseInto,
} from '../assets/script/app/maintask/MainTaskClaimFx';
import { clamp01Finite } from '../assets/script/core/math/Scalar';

const { MAIN_TASK_CLAIM_FX, MAIN_TASK_EDGE_PATROL, MAIN_TASK_SPARK } = MainTaskClaimFxSpec;

const FX_SRC = readFileSync('assets/script/app/maintask/MainTaskClaimFx.ts', 'utf8');
const ENTRY_SRC = readFileSync('assets/script/app/maintask/MainTaskEntry.ts', 'utf8');
const PREFAB = JSON.parse(readFileSync('assets/resources/ui/MainTask/MainTaskEntry.prefab', 'utf8'));

const ENTRY_WIDTH = 221;
const ENTRY_HEIGHT = 66;
const HALF_WIDTH = ENTRY_WIDTH / 2;

const ICON_X = -77;
const ICON_WIDTH = 48;
const ICON_HEIGHT = 44;

const ART_CORNER_X = 3;

test('★★呼吸：0 起、半周期到 1、整周期回 0（两端平缓，不是锯齿）', () => {
    const period = MAIN_TASK_CLAIM_FX.edgePeriod;
    assert.equal(taskClaimBreath(0, period), 0);
    assert.ok(Math.abs(taskClaimBreath(period / 2, period) - 1) < 1e-9, '半周期必须是满值');
    assert.ok(Math.abs(taskClaimBreath(period, period)) < 1e-9, '整周期必须回 0（否则每圈留一个台阶）');
    assert.ok(Math.abs(taskClaimBreath(period * 3.4, period) - taskClaimBreath(period * 0.4, period)) < 1e-9,
        '按周期取模');

    const slopeNearZero = taskClaimBreath(period * 0.01, period) - taskClaimBreath(0, period);
    const slopeNearEnd = taskClaimBreath(period, period) - taskClaimBreath(period * 0.99, period);
    const slopeSteepest = Math.abs(taskClaimBreath(period * 0.26, period) - taskClaimBreath(period * 0.25, period));
    assert.ok(slopeSteepest > 0.02, `四分点斜率只有 ${slopeSteepest.toFixed(4)} ⇒ 呼吸几乎没动`);
    assert.ok(Math.abs(slopeNearZero) < slopeSteepest * 0.1, '起点斜率不够平 ⇒ 像三角波');
    assert.ok(Math.abs(slopeNearEnd) < slopeSteepest * 0.1, '终点斜率同样要平（接缝处不许「抖一下」）');

    for (let elapsed = 0; elapsed <= period * 3; elapsed += period / 60) {
        const value = taskClaimBreath(elapsed, period);
        assert.ok(value >= -1e-9 && value <= 1 + 1e-9, `呼吸值越界（${value}）`);
    }
});

test('★呼吸：脏入参一律给 0（不把 NaN 写进 opacity）', () => {
    assert.equal(taskClaimBreath(Number.NaN), 0);
    assert.equal(taskClaimBreath(1, Number.NaN), 0);
    assert.equal(taskClaimBreath(1, 0), 0, '周期 0 ⇒ 不呼吸');
    assert.equal(taskClaimBreath(1, -1), 0);
    assert.equal(taskClaimBreath(1, 2, Number.NaN), taskClaimBreath(1, 2), '错相位 NaN ⇒ 当作 0 相位');
});

test('★★刷光：一段扫完就收起，歇到下一周期再从 0 起手（「循环间歇」的字面意思）', () => {
    const period = MAIN_TASK_CLAIM_FX.sweepPeriod;
    const band = MAIN_TASK_CLAIM_FX.sweepBandRatio;

    const start = taskClaimSweepAt(0);
    assert.equal(start.progress, 0);
    assert.equal(start.alphaRatio, 0, '起手那一拍全灭（两端淡出），不许凭空在左边缘亮一条');

    const middle = taskClaimSweepAt(period * band * 0.5);
    assert.ok(Math.abs(middle.progress - 0.5) < 1e-9, `中段进度应为 0.5（实得 ${middle.progress}）`);
    assert.equal(middle.alphaRatio, 1, '中段满亮');

    assert.equal(taskClaimSweepAt(period * band).progress, 1, '扫到行程末端');
    assert.ok(taskClaimSweepAt(period * band).alphaRatio < 1e-9, '到站那一刻要淡出');

    const restAt = period * (band + (1 - band) * 0.5);
    assert.equal(taskClaimSweepAt(restAt).alphaRatio, 0, `歇段（${(period * (1 - band)).toFixed(2)}s）一条都不许留`);
    assert.equal(taskClaimSweepAt(restAt).progress, 1);

    const next = taskClaimSweepAt(period + 1e-6);
    assert.ok(next.progress < 1e-3 && next.alphaRatio < 1e-3, '下一趟从 0 重新起手');

    assert.ok(1 - band >= 0.3, `歇段只占 ${((1 - band) * 100).toFixed(0)}% 周期 ⇒ 看不出间歇`);
    assert.ok(band >= 0.2, `扫动段只占 ${(band * 100).toFixed(0)}% 周期 ⇒ 一闪而过像卡帧`);
});

test('★★刷光：两端淡入淡出（不是硬切），进度单调', () => {
    const period = MAIN_TASK_CLAIM_FX.sweepPeriod;
    const band = MAIN_TASK_CLAIM_FX.sweepBandRatio;
    const fade = MAIN_TASK_CLAIM_FX.sweepFadeRatio;
    const span = period * band;
    const peek = (progress: number) => taskClaimSweepAt(span * progress).alphaRatio;

    assert.ok(peek(fade / 2) > 0.4 && peek(fade / 2) < 0.6, '淡入半程应在 0.5 附近');
    assert.ok(peek(1 - fade / 2) > 0.4 && peek(1 - fade / 2) < 0.6, '淡出半程应在 0.5 附近');
    assert.ok(peek(fade * 0.9) > 0.85, '淡入末尾基本到满');

    let previous = -1;
    for (let index = 0; index <= 40; index += 1) {
        const sample = taskClaimSweepAt(span * (index / 40));
        assert.ok(sample.progress >= previous - 1e-9, `进度在第 ${index} 拍回退了`);
        previous = sample.progress;
    }
    for (let index = 1; index <= 8; index += 1) {
        assert.ok(peek((fade * index) / 8) >= peek((fade * (index - 1)) / 8) - 1e-9, '淡入段必须递增');
        assert.ok(peek(1 - (fade * index) / 8) >= peek(1 - (fade * (index - 1)) / 8) - 1e-9, '淡出段必须递减');
    }
});

test('★刷光：脏入参给 0（负时间 / NaN / Infinity）', () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const sample = taskClaimSweepAt(bad);
        assert.equal(sample.alphaRatio, 0, `elapsed=${bad} 应全灭`);
        assert.ok(Number.isFinite(sample.progress));
    }
});

test('★★行程：从框外扫到框外（两端各留 overrun），半程正好在正中', () => {
    const overrun = MAIN_TASK_CLAIM_FX.sweepOverrun;
    const left = taskClaimSweepXOf(ENTRY_WIDTH, 0);
    const middle = taskClaimSweepXOf(ENTRY_WIDTH, 0.5);
    const right = taskClaimSweepXOf(ENTRY_WIDTH, 1);
    assert.ok(Math.abs(left + HALF_WIDTH + overrun) < 1e-9, `起手应在框外左侧（实得 ${left}）`);
    assert.ok(Math.abs(middle) < 1e-9, `半程应扫到正中（实得 ${middle}）`);
    assert.ok(Math.abs(right - (HALF_WIDTH + overrun)) < 1e-9, `到站应在框外右侧（实得 ${right}）`);
    assert.ok(overrun >= MAIN_TASK_CLAIM_FX.sweepBands[0][0] / 2, 'overrun 不够把最宽的带子推出框外');
    assert.ok(Number.isFinite(taskClaimSweepXOf(Number.NaN, 0.5)));
    assert.ok(Number.isFinite(taskClaimSweepXOf(ENTRY_WIDTH, Number.NaN)));
    assert.equal(taskClaimSweepXOf(0, 0.5), 0, '宽度 0 ⇒ 行程退化成一个点，不产 NaN');
});

test('★★不溢出：倾斜后的包围盒必须留在 221×66 的框内', () => {
    const spec = MAIN_TASK_CLAIM_FX;
    const bandHeight = ENTRY_HEIGHT * spec.sweepHeightRatio;
    const bandWidth = spec.sweepBands[0][0];
    const theta = (Math.abs(spec.sweepAngleDeg) * Math.PI) / 180;
    const projected = bandHeight * Math.cos(theta) + bandWidth * Math.sin(theta);
    assert.ok(projected <= ENTRY_HEIGHT,
        `倾 ${spec.sweepAngleDeg}° 后包围盒 ${projected.toFixed(1)} 超出框高 ${ENTRY_HEIGHT} ⇒ 光带会戳出上下边`);
    assert.ok(projected >= ENTRY_HEIGHT * 0.7, `包围盒只剩 ${projected.toFixed(1)} ⇒ 扫过去像一根针`);

    const fade = spec.sweepFadeRatio;
    for (let index = 0; index <= 40; index += 1) {
        const progress = index / 40;
        const alphaRatio = Math.min(clamp01Finite(progress / fade), clamp01Finite((1 - progress) / fade));
        if (alphaRatio < 0.75) continue;
        const x = taskClaimSweepXOf(ENTRY_WIDTH, progress);
        assert.ok(Math.abs(x) <= HALF_WIDTH,
            `progress=${progress}（亮度 ${alphaRatio.toFixed(2)}）时光带中心还在框外（x=${x.toFixed(1)}）⇒ 会看到光带贴着边缘凭空亮`);
    }
});

test('★配色：刷光是纯白（需求原话），描边是暖金（与宝箱「可领取」同族）', () => {
    const [sr, sg, sb] = MAIN_TASK_CLAIM_FX.sweepRgb;
    assert.equal(sr, 255, '刷光必须是白');
    assert.equal(sg, 255, '刷光必须是白');
    assert.equal(sb, 255, '刷光必须是白');
    const [r, g, b] = MAIN_TASK_CLAIM_FX.rgb;
    assert.ok(r >= 240 && g > 180 && b < g, `描边要偏橙金（实得 ${MAIN_TASK_CLAIM_FX.rgb}）`);
    assert.ok(sb > b, '刷光的蓝通道要高于描边（否则两条都发黄，糊成一片）');
});

test('★美术对齐：底图圆角实测 3~4px，描边半径取 5 以内（贴不住会「框套框」）', () => {
    assert.ok(ART_CORNER_X >= 3 && ART_CORNER_X <= 4, '`mt_entry_tab.png` 第 0 行首个不透明像素应在 x=3~4');
    const radius = MAIN_TASK_CLAIM_FX.edgeRadius;
    assert.ok(radius >= ART_CORNER_X && radius <= ART_CORNER_X + 2,
        `描边圆角 ${radius} 与底图 ${ART_CORNER_X} 差太多 ⇒ 四角会露出「框套框」`);
    const nodes = PREFAB.filter((item: any) => item.__type__ === 'cc.Node');
    const root = nodes.find((item: any) => item._name === 'MainTaskEntry');
    assert.ok(root, 'prefab 里应有 MainTaskEntry 根节点');
    const transforms = PREFAB.filter((item: any) => item.__type__ === 'cc.UITransform');
    const rootTransform = transforms.find((item: any) => item.node.__id__ === PREFAB.indexOf(root));
    assert.deepEqual([rootTransform._contentSize.width, rootTransform._contentSize.height], [ENTRY_WIDTH, ENTRY_HEIGHT],
        '入口根尺寸变了 ⇒ 本用例与 `ENTRY_WIDTH/HEIGHT` 要一起改');
});

const ICON_HOMES = taskSparkHomes(ICON_X, 0, ICON_WIDTH, ICON_HEIGHT);
const SPARK_COUNT = ICON_HOMES.length;

function sparkElapsedFor(index: number, t: number): number {
    const phase = (index % SPARK_COUNT) / SPARK_COUNT;
    return ((((t - phase) % 1) + 1) % 1) * MAIN_TASK_SPARK.lifeSeconds;
}

test('★★粒子峰值：呼吸光可见外缘再 +7px（既不是入口顶边，也不是图标框）', () => {
    const spec = MAIN_TASK_CLAIM_FX;
    const glowEdge = ENTRY_HEIGHT / 2 - spec.edgeInset + spec.edgeGlowWidth / 2;
    assert.equal(glowEdge, 35, '66 高入口的呼吸光可见外缘在中心往上 35px（比顶边还高 2px）');
    assert.equal(MAIN_TASK_SPARK.peakAboveEdgeGlowPx, 7, '需求原话就是「高 7px」');
    assert.equal(taskSparkPeakY(ENTRY_HEIGHT), 42, '66 高入口：消失最高点 = 中心往上 42px（顶边往上 9）');
    assert.ok(taskSparkPeakY(ENTRY_HEIGHT) > ENTRY_HEIGHT / 2, '峰值必须高出入口顶边，否则「高 7px」读不出来');
    assert.equal(taskSparkPeakY(100), 50 - spec.edgeInset + spec.edgeGlowWidth / 2 + 7);
    assert.ok(Number.isFinite(taskSparkPeakY(Number.NaN)));
    assert.ok(Number.isFinite(taskSparkPeakY(-10)));
});

test('★★粒子：每颗到达顶点时圆顶正好压在峰值线上、透明度归零（这是「消失最高点」的定义）', () => {
    const peak = taskSparkPeakY(ENTRY_HEIGHT);
    for (let index = 0; index < SPARK_COUNT; index += 1) {
        const home = ICON_HOMES[index];
        const pose = taskSparkPoseAt(index, sparkElapsedFor(index, 1 - 1e-6), home, peak, SPARK_COUNT);
        assert.ok(pose.alphaRatio < 1e-4, `第 ${index} 颗到顶时必须看不见（alphaRatio=${pose.alphaRatio}）`);
        assert.ok(Math.abs(pose.y + pose.outerRadius - peak) < 1e-3,
            `第 ${index} 颗到顶时的外圈圆顶 ${(pose.y + pose.outerRadius).toFixed(3)} 没压在峰值 ${peak} 上`);
        assert.ok(pose.radius < pose.outerRadius, '亮芯必须在外圈里面');
    }
    for (let index = 0; index < SPARK_COUNT; index += 1) {
        for (let stepIndex = 0; stepIndex <= 200; stepIndex += 1) {
            const t = stepIndex / 200;
            const pose = taskSparkPoseAt(index, sparkElapsedFor(index, t), ICON_HOMES[index], peak, SPARK_COUNT);
            assert.ok(pose.y + pose.outerRadius <= peak + 1e-6,
                `第 ${index} 颗在 t=${t.toFixed(3)} 越过峰值线（${(pose.y + pose.outerRadius).toFixed(2)} > ${peak}）`);
            assert.ok(pose.alphaRatio >= -1e-9 && pose.alphaRatio <= 1 + 1e-9, 'alpha 越界');
            assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.y) && Number.isFinite(pose.radius));
        }
    }
});

test('★★粒子：一颗接一颗冒（错峰），单颗出生 → 淡入 → 上升 → 到顶淡出', () => {
    const spec = MAIN_TASK_SPARK;
    const sample = (elapsed: number) => ICON_HOMES.map((home, index) =>
        taskSparkPoseAt(index, elapsed, home, taskSparkPeakY(ENTRY_HEIGHT), SPARK_COUNT).alphaRatio);
    const alive = sample(spec.lifeSeconds * 0.5);
    const distinct = new Set(alive.map((ratio) => ratio.toFixed(4)));
    assert.ok(distinct.size >= 5, `半周期只有 ${distinct.size} 档透明度 ⇒ 7 颗几乎同步`);
    assert.ok(alive.filter((ratio) => ratio > 0).length >= 3, '半周期至少要 3 颗在屏上，否则读成「偶尔闪一下」');
    assert.ok(alive.some((ratio) => ratio < 0.5), '同时必须有暗的（错峰）');

    const home = ICON_HOMES[3];
    const peak = taskSparkPeakY(ENTRY_HEIGHT);
    const at = (t: number) => taskSparkPoseAt(3, sparkElapsedFor(3, t), home, peak, SPARK_COUNT);
    assert.equal(at(0).alphaRatio, 0, '出生那一拍是透明的（淡入从 0 起）');
    assert.ok(at(spec.fadeInRatio * 0.5).alphaRatio > 0 && at(spec.fadeInRatio * 0.5).alphaRatio < 1, '淡入段');
    assert.ok(Math.abs(at(spec.fadeInRatio).alphaRatio - 1) < 1e-9, '淡入结束到满亮');
    assert.ok(Math.abs(at(1 - spec.fadeOutRatio).alphaRatio - 1) < 1e-9, '淡出起点仍是满亮');
    assert.ok(at(1 - spec.fadeOutRatio / 2).alphaRatio > 0.4 && at(1 - spec.fadeOutRatio / 2).alphaRatio < 0.6,
        '淡出半程应在 0.5 附近');
    assert.ok(spec.fadeInRatio + spec.fadeOutRatio < 1, '淡入 + 淡出之和必须小于 1，中间要留满亮段');
    let previousY = -Infinity;
    for (let stepIndex = 0; stepIndex < 40; stepIndex += 1) {
        const y = at(stepIndex / 40).y;
        assert.ok(y >= previousY - 1e-9, `上升在第 ${stepIndex} 拍回退了`);
        previousY = y;
    }
    const half = at(0.5).y - at(0).y;
    const rest = at(1 - 1e-6).y - at(0.5).y;
    assert.ok(half > rest, `上升末段没有减速（前半 ${half.toFixed(2)} / 后半 ${rest.toFixed(2)}）`);
});

test('★粒子：出生点在图标框里、半径在区间内、横向飘摆有界', () => {
    const spec = MAIN_TASK_SPARK;
    assert.equal(SPARK_COUNT, spec.count);
    const halfSpread = (ICON_WIDTH / 2) * spec.birthSpreadRatio;
    for (const home of ICON_HOMES) {
        assert.ok(Math.abs(home.x - ICON_X) <= halfSpread + 1e-9, `出生点横向跑出图标（x=${home.x}）`);
        assert.ok(Math.abs(home.y) <= ICON_HEIGHT / 2, `出生点纵向跑出图标（y=${home.y}）`);
        assert.ok(home.radius >= spec.radiusMin - 1e-9 && home.radius <= spec.radiusMax + 1e-9,
            `半径 ${home.radius} 越界`);
    }
    const radii = new Set(ICON_HOMES.map((home) => home.radius.toFixed(3)));
    assert.equal(radii.size, SPARK_COUNT, '7 颗半径全一样 ⇒ 读成一排等大的点');
    const peak = taskSparkPeakY(ENTRY_HEIGHT);
    for (let index = 0; index < SPARK_COUNT; index += 1) {
        for (let stepIndex = 0; stepIndex <= 60; stepIndex += 1) {
            const pose = taskSparkPoseAt(index, sparkElapsedFor(index, stepIndex / 60), ICON_HOMES[index], peak, SPARK_COUNT);
            assert.ok(Math.abs(pose.x - ICON_X) <= halfSpread + spec.driftPx + 1e-9,
                `第 ${index} 颗飘出图标范围（x=${pose.x.toFixed(2)}）`);
        }
    }
    const degenerate = taskSparkHomes(Number.NaN, 0, Number.NaN, Number.NaN);
    assert.equal(degenerate.length, spec.count);
    for (const home of degenerate) {
        assert.ok(Number.isFinite(home.x) && Number.isFinite(home.y) && Number.isFinite(home.radius));
    }
});

test('★粒子：脏入参一律透明且坐标有限（不把 NaN 写进 Graphics）', () => {
    const peak = taskSparkPeakY(ENTRY_HEIGHT);
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const pose = taskSparkPoseAt(0, bad, ICON_HOMES[0], peak, SPARK_COUNT);
        assert.equal(pose.alphaRatio, 0, `elapsed=${bad} 应全灭`);
        assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.y) && Number.isFinite(pose.radius));
    }
    const dirtyHome = taskSparkPoseAt(Number.NaN, 0.3, { x: Number.NaN, y: Number.NaN, radius: Number.NaN }, Number.NaN);
    assert.ok(Number.isFinite(dirtyHome.x) && Number.isFinite(dirtyHome.y) && Number.isFinite(dirtyHome.radius));
    const endOfCycle = taskSparkPoseAt(2, MAIN_TASK_SPARK.lifeSeconds, ICON_HOMES[2], peak, SPARK_COUNT);
    const startOfCycle = taskSparkPoseAt(2, 0, ICON_HOMES[2], peak, SPARK_COUNT);
    assert.ok(Math.abs(endOfCycle.y - startOfCycle.y) < 1e-9);
    assert.ok(Math.abs(endOfCycle.alphaRatio - startOfCycle.alphaRatio) < 1e-9);
});

test('★配色：粒子是绿色（需求原话），芯亮 + 外圈暗，绿底草皮上仍看得见', () => {
    const [r, g, b] = MAIN_TASK_SPARK.rgb;
    assert.ok(g >= 200, `绿色亮度不够（${MAIN_TASK_SPARK.rgb}）`);
    assert.ok(g > r && g > b, `绿色粒子偏色了（${MAIN_TASK_SPARK.rgb}）`);
    assert.ok(b >= 80, '蓝通道太低会读成黄绿，压在暖金描边上分不开');
    assert.ok(MAIN_TASK_SPARK.alphaMax > 120 && MAIN_TASK_SPARK.alphaMax <= 255, '太淡看不见 / 太浓糊成一块绿');

    const [hr, hg, hb] = MAIN_TASK_SPARK.haloRgb;
    assert.ok(hg > hr && hg > hb, `外圈也要是绿的（${MAIN_TASK_SPARK.haloRgb}）`);
    assert.ok(hg < g, '外圈要比芯暗一档，否则两圈叠成一个更大的亮点');
    assert.ok(hg >= 150 && hb < 140, `外圈绿得太灰（${MAIN_TASK_SPARK.haloRgb}）⇒ 在草皮上分不出来`);
    assert.ok(MAIN_TASK_SPARK.haloRadiusScale > 1 && MAIN_TASK_SPARK.haloRadiusScale < 2.5, '外圈半径要略大于芯');
    assert.ok(MAIN_TASK_SPARK.haloAlphaScale > 0.2 && MAIN_TASK_SPARK.haloAlphaScale < 1, '外圈要比芯淡');
});

interface IFakeRect { x: number; y: number; width: number; height: number; alpha: number }
interface IFakeRoundRect { x: number; y: number; width: number; height: number; radius: number }
interface IFakeStroke { lineWidth: number; alpha: number; roundRect: IFakeRoundRect }
interface IFakeLine { lineWidth: number; alpha: number; from: { x: number; y: number }; to: { x: number; y: number } }
interface IFakePolygon { alpha: number; points: { x: number; y: number }[] }

class FakeColor {
    constructor(public r = 0, public g = 0, public b = 0, public a = 255) {}

    clone(): FakeColor {
        return new FakeColor(this.r, this.g, this.b, this.a);
    }
}

class FakeGraphics {
    rects: IFakeRect[] = [];
    strokes: IFakeStroke[] = [];
    lines: IFakeLine[] = [];
    polygons: IFakePolygon[] = [];
    circles: { x: number; y: number; radius: number; alpha: number }[] = [];
    clears = 0;
    lineWidth = 1;
    private path: { x: number; y: number }[] = [];
    private strokeColor = new FakeColor();
    private fillColor = new FakeColor();
    private pendingRect: { x: number; y: number; width: number; height: number } | null = null;
    private pendingRoundRect: IFakeRoundRect | null = null;
    private pendingCircle: { x: number; y: number; radius: number } | null = null;
    get strokeColorValue(): FakeColor { return this.strokeColor; }
    set strokeColorValue(color: FakeColor) { this.strokeColor = new FakeColor(color.r, color.g, color.b, color.a); }
    get fillColorValue(): FakeColor { return this.fillColor; }
    set fillColorValue(color: FakeColor) { this.fillColor = new FakeColor(color.r, color.g, color.b, color.a); }
    clear(): void {
        this.rects = [];
        this.strokes = [];
        this.lines = [];
        this.polygons = [];
        this.circles = [];
        this.path = [];
        this.pendingRect = null;
        this.pendingRoundRect = null;
        this.pendingCircle = null;
        this.clears += 1;
    }
    rect(x: number, y: number, width: number, height: number): void { this.pendingRect = { x, y, width, height }; }
    circle(x: number, y: number, radius: number): void { this.pendingCircle = { x, y, radius }; }
    roundRect(x: number, y: number, width: number, height: number, radius: number): void {
        this.pendingRoundRect = { x, y, width, height, radius };
    }
    moveTo(x: number, y: number): void { this.path = [{ x, y }]; }
    lineTo(x: number, y: number): void { this.path.push({ x, y }); }
    fill(): void {
        if (this.pendingCircle) {
            this.circles.push({ ...this.pendingCircle, alpha: this.fillColor.a });
            this.pendingCircle = null;
            return;
        }
        if (this.pendingRect) {
            this.rects.push({ ...this.pendingRect, alpha: this.fillColor.a });
            this.pendingRect = null;
            return;
        }
        if (this.path.length < 3) return;
        this.polygons.push({ alpha: this.fillColor.a, points: this.path.slice() });
        this.path = [];
    }
    stroke(): void {
        if (this.pendingRoundRect) {
            this.strokes.push({
                lineWidth: this.lineWidth,
                alpha: this.strokeColor.a,
                roundRect: { ...this.pendingRoundRect },
            });
            this.pendingRoundRect = null;
            return;
        }
        if (this.path.length < 2) return;
        this.lines.push({
            lineWidth: this.lineWidth,
            alpha: this.strokeColor.a,
            from: this.path[0],
            to: this.path[this.path.length - 1],
        });
        this.path = [];
    }
}

class Graphics {
    readonly impl = new FakeGraphics();
    readonly strokeInputs: FakeColor[] = [];
    readonly fillInputs: FakeColor[] = [];
    constructor() {
        Object.defineProperty(this, 'strokeColor', {
            set: (color: FakeColor) => {
                this.strokeInputs.push(color);
                this.impl.strokeColorValue = color;
            },
        });
        Object.defineProperty(this, 'fillColor', {
            set: (color: FakeColor) => {
                this.fillInputs.push(color);
                this.impl.fillColorValue = color;
            },
        });
        Object.defineProperty(this, 'lineWidth', {
            get: () => this.impl.lineWidth,
            set: (value: number) => { this.impl.lineWidth = value; },
        });
    }
    get rects(): IFakeRect[] { return this.impl.rects; }
    get strokes(): IFakeStroke[] { return this.impl.strokes; }
    get circles(): { x: number; y: number; radius: number; alpha: number }[] { return this.impl.circles; }
    get lines(): IFakeLine[] { return this.impl.lines; }
    get polygons(): IFakePolygon[] { return this.impl.polygons; }
    get clears(): number { return this.impl.clears; }
    clear(): void { this.impl.clear(); }
    rect(x: number, y: number, width: number, height: number): void { this.impl.rect(x, y, width, height); }
    circle(x: number, y: number, radius: number): void { this.impl.circle(x, y, radius); }
    roundRect(x: number, y: number, width: number, height: number, radius: number): void {
        this.impl.roundRect(x, y, width, height, radius);
    }
    moveTo(x: number, y: number): void { this.impl.moveTo(x, y); }
    lineTo(x: number, y: number): void { this.impl.lineTo(x, y); }
    fill(): void { this.impl.fill(); }
    stroke(): void { this.impl.stroke(); }
}

class UITransform {
    width = 0;
    height = 0;
    setContentSize(width: number, height: number): void { this.width = width; this.height = height; }
}

class Sprite {
    static Type = { SIMPLE: 0, SLICED: 1, TILED: 2, FILLED: 3 };
    static SizeMode = { CUSTOM: 0, TRIMMED: 1, RAW: 2 };
    spriteFrame: { name: string } | null = null;
    type = Sprite.Type.SIMPLE;
    sizeMode = Sprite.SizeMode.TRIMMED;
    trim = true;
    readonly colorInputs: FakeColor[] = [];
    private tint = new FakeColor();
    get color(): FakeColor {
        return this.tint;
    }
    set color(value: FakeColor) {
        this.colorInputs.push(value);
        this.tint = new FakeColor(value.r, value.g, value.b, value.a);
    }
}

class Mask {
    static Type = { RECT: 0, ELLIPSE: 1, GRAPHICS_STENCIL: 2, SPRITE_STENCIL: 3 };
    type = Mask.Type.RECT;
    inverted = false;
    alphaThreshold = 0.1;
}

const ENTRY_BG_FRAME = { name: 'mt_entry_tab' };

class UIOpacity {
    private value = 255;
    get opacity(): number { return this.value; }
    set opacity(value: number) { this.value = Math.max(0, Math.min(255, Math.round(value))); }
}

class FakeNode {
    readonly name: string;
    layer = 0;
    isValid = true;
    activeInHierarchy = true;
    active = true;
    angle = 0;
    children: FakeNode[] = [];
    parent: FakeNode | null = null;
    position = { x: 0, y: 0, z: 0 };
    scale = { x: 1, y: 1, z: 1 };
    readonly components: { ctor: unknown; instance: unknown }[] = [];
    gfx: Graphics | null = null;
    sprite: Sprite | null = null;
    opacity: UIOpacity | null = null;
    private readonly transform = new UITransform();
    constructor(name = '') { this.name = name; }
    addComponent(ctor: any): any {
        const instance = ctor === UITransform ? this.transform
            : ctor === Graphics ? new Graphics()
                : ctor === UIOpacity ? new UIOpacity()
                    : new ctor();
        this.components.push({ ctor, instance });
        if (ctor === Graphics) this.gfx = instance;
        if (ctor === Sprite) this.sprite = instance;
        if (ctor === UIOpacity) this.opacity = instance;
        return instance;
    }
    getComponent(ctor: any): any {
        if (ctor === UITransform) return this.transform;
        const found = this.components.find((item) => item.ctor === ctor);
        return found ? found.instance : null;
    }
    insertChild(child: FakeNode, index: number): void {
        child.parent = this;
        this.children.splice(Math.max(0, Math.min(index, this.children.length)), 0, child);
    }
    getChildByName(name: string): FakeNode | null {
        return this.children.find((child) => child.name === name) ?? null;
    }
    setPosition(x: number, y: number, z: number): void { this.position = { x, y, z }; }
    setScale(x: number, y: number, z: number): void { this.scale = { x, y, z }; }
}

const EXISTING_CHILDREN = ['Bg', 'Icon', 'Label', 'RedDot'] as const;

function makeEntry(): FakeNode {
    const entry = new FakeNode('MainTaskEntry');
    const transform = entry.getComponent(UITransform) as UITransform;
    transform.setContentSize(ENTRY_WIDTH, ENTRY_HEIGHT);
    for (const name of EXISTING_CHILDREN) entry.insertChild(new FakeNode(name), entry.children.length);
    const bgSprite = childNamed(entry, 'Bg').addComponent(Sprite) as Sprite;
    bgSprite.spriteFrame = ENTRY_BG_FRAME;
    const icon = childNamed(entry, 'Icon');
    icon.setPosition(ICON_X, 0, 0);
    (icon.getComponent(UITransform) as UITransform).setContentSize(ICON_WIDTH, ICON_HEIGHT);
    return entry;
}

type FxHandle = {
    readonly isPlaying: boolean;
    setClaimable(active: boolean): void;
    step(dt: number): void;
    dispose(): void;
};

function createSandbox(
    makeInk: () => FakeColor = () => new FakeColor(255, 255, 255, 255),
): { load: () => new (entry: unknown) => FxHandle } {
    const code = ts.transpileModule(FX_SRC, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const context: Record<string, unknown> = {};
    context.exports = {};
    context.module = { exports: context.exports };
    const sandboxModules: Record<string, unknown> = {
        '/math/Scalar': { clamp01Finite },
        '/math/RoundedRectPath': RoundedRectPath,
        '/MainTaskClaimFxSpec': MainTaskClaimFxSpec,
        '/MainTaskTheme': { createMainTaskInk: makeInk },
        '/CommonPrimitiveFrames': {
            getSharedWhiteFrame: () => ({ name: 'white' }),
            getSharedSoftGlowFrame: () => ({ name: 'prim_soft_glow' }),
        },
    };
    context.require = (id: string) => {
        if (id === 'cc') {
            return { Color: FakeColor, Graphics, Mask, Node: FakeNode, Sprite, UIOpacity, UITransform };
        }
        const suffix = Object.keys(sandboxModules).find(key => id.endsWith(key));
        if (suffix !== undefined) return sandboxModules[suffix];
        throw new Error(`Unexpected require: ${id}`);
    };
    runInNewContext(code, context);
    const exported = context.exports as { MainTaskClaimFx: new (entry: unknown) => FxHandle };
    return { load: () => exported.MainTaskClaimFx };
}

function childNamed(entry: FakeNode, name: string): FakeNode {
    const stack: FakeNode[] = [entry];
    while (stack.length > 0) {
        const node = stack.shift()!;
        if (node.name === name) return node;
        stack.push(...node.children);
    }
    assert.ok(false, `入口下应挂 ${name}（实得 ${entry.children.map((c) => c.name).join('/') || '空'}）`);
    return entry;
}

test('★★视图：刷光插在 `Bg` 之后（文字与图标之下），描边与粒子压在它上面', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    entry.layer = 33554432;
    const fx = new Fx(entry);
    void fx;

    assert.deepEqual(entry.children.map((child) => child.name),
        ['Bg', 'TaskFxSweepMask', 'TaskFxEdge', 'Icon', 'Label', 'TaskFxSparks', 'TaskFxPatrol', 'RedDot'],
        `兄弟序不对（实得 ${entry.children.map((c) => c.name).join('/')}）`);
    const sweepIndex = entry.children.findIndex((child) => child.name === 'TaskFxSweepMask');
    const labelIndex = entry.children.findIndex((child) => child.name === 'Label');
    assert.ok(sweepIndex < labelIndex, '刷光要压在文字之下');
    assert.ok(sweepIndex > 0, '刷光要压在底图之上（`Bg` 不透明，压下面就看不见了）');
    const redDotIndex = entry.children.findIndex((child) => child.name === 'RedDot');
    assert.equal(redDotIndex, entry.children.length - 1, '红点必须仍是最后一个子节点');
    assert.ok(entry.children.findIndex((child) => child.name === 'TaskFxEdge') < redDotIndex,
        '描边也不许压红点');
    const sparkIndex = entry.children.findIndex((child) => child.name === 'TaskFxSparks');
    assert.ok(sparkIndex > labelIndex, '粒子要压在文字与图标之上（它就在图标头顶）');
    assert.ok(sparkIndex < redDotIndex, '粒子不许盖住红点（红点恒为最后一个子节点）');
    const patrolIndex = entry.children.findIndex((child) => child.name === 'TaskFxPatrol');
    assert.ok(patrolIndex > sparkIndex, '绕边流光排在最上层（彗尾会压过图标与粒子的边缘）');
    assert.ok(patrolIndex < redDotIndex, '绕边流光不许盖住红点（红点恒为最后一个子节点）');

    for (const name of ['TaskFxSweepMask', 'TaskFxEdge', 'TaskFxSparks', 'TaskFxPatrol'] as const) {
        const node = childNamed(entry, name);
        assert.equal(node.layer, entry.layer, '自建节点要继承入口 layer（否则相机不渲染）');
        const transform = node.getComponent(UITransform) as UITransform;
        assert.equal(transform.width, ENTRY_WIDTH, `${name} 宽度要照抄入口`);
        assert.equal(transform.height, ENTRY_HEIGHT, `${name} 高度要照抄入口`);
    }
    const mask = childNamed(entry, 'TaskFxSweepMask');
    const sweep = childNamed(entry, 'TaskFxSweep');
    assert.equal(sweep.parent, mask, '光带必须挂在遮罩容器里');
    assert.equal(mask.active, false, '静止态容器是收起的（`Mask.onLoad` 要等类型设好再跑）');
});

test('★★视图：刷光套 SPRITE_STENCIL 遮罩，模板就是 `Bg` 的帧（空白像素不许出光）', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);

    const maskNode = childNamed(entry, 'TaskFxSweepMask');
    const mask = maskNode.getComponent(Mask) as Mask;
    assert.ok(mask, '没有 `Mask` ⇒ 光带会扫到圆角外的透明区（用户 12-08 批的现象）');
    assert.equal(mask.type, Mask.Type.SPRITE_STENCIL, '必须是按像素裁剪的 SPRITE_STENCIL（矩形遮罩挡不住圆角）');
    assert.equal(mask.inverted, false, '反相遮罩会变成「只在空白像素出光」');
    assert.equal(mask.alphaThreshold, MAIN_TASK_CLAIM_FX.sweepAlphaThreshold);
    assert.ok(mask.alphaThreshold > 0 && mask.alphaThreshold < 0.5, '阈值太高会把边缘软像素啃掉一圈');

    const stencil = maskNode.getComponent(Sprite) as Sprite;
    assert.equal(stencil.spriteFrame, ENTRY_BG_FRAME, '模板必须是入口底图那张帧');
    assert.equal(stencil.type, Sprite.Type.SIMPLE);
    assert.equal(stencil.sizeMode, Sprite.SizeMode.CUSTOM, '模板尺寸按 contentSize 铺（CUSTOM），否则和底图错位');
    assert.equal(stencil.trim, false, '开 trim 会让模板被裁小，遮罩区域整块缩水');

    const sandbox2 = createSandbox();
    const Fx2 = sandbox2.load();
    const bare = makeEntry();
    (childNamed(bare, 'Bg').getComponent(Sprite) as Sprite).spriteFrame = null;
    const fx2 = new Fx2(bare);
    fx2.setClaimable(true);
    assert.equal(childNamed(bare, 'TaskFxSweepMask').getComponent(Mask), null, '没有底图帧就不该挂遮罩');
});

test('★★视图：描边 = 6px 淡柔晕 + **2px** 亮边，同一圆角矩形，往里收 1px', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);

    const graphics = childNamed(entry, 'TaskFxEdge').gfx!;
    assert.equal(graphics.clears, 1, '描边构造时画一次就够');
    assert.equal(graphics.strokes.length, 2, '柔晕 + 主描边 = 两笔');

    const [glow, edge] = graphics.strokes;
    assert.equal(edge.lineWidth, MAIN_TASK_CLAIM_FX.edgeLineWidth);
    assert.equal(edge.lineWidth, 2, '需求原话是 2px');
    assert.equal(edge.alpha, 255, '主描边不预乘（整层 opacity 才负责呼吸）');
    assert.ok(glow.lineWidth > edge.lineWidth, '柔晕要比主描边宽');
    assert.ok(glow.alpha < edge.alpha / 2, `柔晕太亮（${glow.alpha}）⇒ 屏上读成 6px 粗边，不是 2px`);
    assert.ok(glow.alpha > 0, '柔晕不能是 0（那就不需要这一笔了）');

    assert.deepEqual(glow.roundRect.radius, edge.roundRect.radius);
    assert.equal(edge.roundRect.radius, MAIN_TASK_CLAIM_FX.edgeRadius);
    assert.equal(edge.roundRect.width, ENTRY_WIDTH - MAIN_TASK_CLAIM_FX.edgeInset * 2, '往里收 1px');
    assert.equal(edge.roundRect.height, ENTRY_HEIGHT - MAIN_TASK_CLAIM_FX.edgeInset * 2);
    assert.ok(Math.abs(edge.roundRect.x + edge.roundRect.width / 2) < 1e-9, '描边以入口中心居中');
    assert.ok(Math.abs(edge.roundRect.y + edge.roundRect.height / 2) < 1e-9);
});

test('★★视图：刷光 = 三层纯白 Sprite 竖条（宽→窄、弱→强），倾角烘在节点上', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);

    const sweep = childNamed(entry, 'TaskFxSweep');
    assert.equal(sweep.angle, MAIN_TASK_CLAIM_FX.sweepAngleDeg, '倾角烘在节点上，不是每帧改');
    assert.equal(sweep.gfx, null, '刷光已迁 Sprite，不挂 Graphics');
    const bands = sweep.children;
    assert.equal(bands.length, MAIN_TASK_CLAIM_FX.sweepBands.length, '柔边靠三层叠');

    const widths = bands.map((node) => (node.getComponent(UITransform) as UITransform).width);
    const alphas = bands.map((node) => node.sprite!.color.a);
    for (let index = 1; index < widths.length; index += 1) {
        assert.ok(widths[index] < widths[index - 1], '由外到内要越来越窄');
        assert.ok(alphas[index] > alphas[index - 1], '由外到内要越来越亮');
    }
    const expectedHeight = ENTRY_HEIGHT * MAIN_TASK_CLAIM_FX.sweepHeightRatio;
    for (const band of bands) {
        const tf = band.getComponent(UITransform) as UITransform;
        assert.ok(Math.abs(tf.height - expectedHeight) < 1e-9, `带高应为 ${expectedHeight}（实得 ${tf.height}）`);
        assert.equal(band.position.x, 0, '带子以节点 x=0 为中心');
        assert.ok(band.sprite!.color.a > 0 && band.sprite!.color.a <= MAIN_TASK_CLAIM_FX.sweepAlphaMax + 1e-6);
    }
});

test('★★视图：呼吸只改整层 opacity —— 描边与光带都不重画', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);

    const edge = childNamed(entry, 'TaskFxEdge');
    const sweep = childNamed(entry, 'TaskFxSweep');
    const edgeClears = edge.gfx!.clears;
    const sweepBandCount = sweep.children.length;

    const seen = new Set<number>();
    let min = 255;
    let max = 0;
    for (let step = 1; step <= 60; step += 1) {
        fx.step(0.05);
        assert.equal(edge.gfx!.clears, edgeClears, '逐帧不许重画描边（只改 opacity）');
        assert.equal(sweep.children.length, sweepBandCount, '光带子节点数固定不重建');
        const opacity = edge.opacity!.opacity;
        assert.ok(opacity >= MAIN_TASK_CLAIM_FX.edgeAlphaMin && opacity <= MAIN_TASK_CLAIM_FX.edgeAlphaMax,
            `描边亮度 ${opacity} 越界（暗到看不见 / 亮到糊成一片）`);
        seen.add(opacity);
        min = Math.min(min, opacity);
        max = Math.max(max, opacity);
    }
    assert.ok(seen.size >= 20, `60 拍只走了 ${seen.size} 档亮度 ⇒ 呼吸几乎是死板的`);
    assert.ok(Math.abs(min - MAIN_TASK_CLAIM_FX.edgeAlphaMin) < 4, '谷值要能压到下限');
    assert.ok(Math.abs(max - MAIN_TASK_CLAIM_FX.edgeAlphaMax) < 4, '峰值要能到上限');
    assert.ok(max - min > 100, `亮度只变了 ${max - min} ⇒ 屏上读不出呼吸`);
});

test('★★视图：起播时只亮描边（光带第 0 拍全灭），扫进可见段才出来，歇段收起', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);

    assert.equal(fx.isPlaying, false);
    assert.equal(childNamed(entry, 'TaskFxEdge').active, false, '不可领取时不该有描边');
    assert.equal(childNamed(entry, 'TaskFxSweep').active, false);
    assert.equal(childNamed(entry, 'TaskFxSparks').active, false, '不可领取时也不许有粒子');

    fx.setClaimable(true);
    assert.equal(fx.isPlaying, true);
    assert.ok(childNamed(entry, 'TaskFxEdge').active, '可领取后描边要一直可见（亮度呼吸，不闪）');
    assert.equal(childNamed(entry, 'TaskFxSweep').active, false, '光带第 0 拍 alphaRatio=0 ⇒ 正该收起');
    assert.ok(childNamed(entry, 'TaskFxSparks').active, '粒子层是一条持续的时间轴（第 0 拍只是很淡）');

    const band = MAIN_TASK_CLAIM_FX.sweepBandRatio;
    const period = MAIN_TASK_CLAIM_FX.sweepPeriod;
    fx.step(period * band * 0.5);
    assert.ok(childNamed(entry, 'TaskFxSweep').active, '扫到半程必须可见');
    assert.ok(Math.abs(childNamed(entry, 'TaskFxSweep').position.x) < 1e-6, '半程应在正中');
    assert.ok(childNamed(entry, 'TaskFxSweep').opacity!.opacity > 200, '半程满亮');

    fx.step(period * (1 - band) * 0.5);
    assert.equal(childNamed(entry, 'TaskFxSweep').active, false, '歇段整层收起');
    assert.ok(childNamed(entry, 'TaskFxEdge').active, '描边在歇段仍然亮着（它不参与停顿）');
    assert.ok(childNamed(entry, 'TaskFxSparks').active, '粒子在歇段照常冒（自己那条时间轴）');
});

test('★★视图：粒子为池化柔光 Sprite，最高那刻不越过峰值线，超出图标的横坐标也没有', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);

    const sparksRoot = childNamed(entry, 'TaskFxSparks');
    assert.equal(sparksRoot.gfx, null, '粒子层已迁池化 Sprite，不再逐帧重画 Graphics');
    assert.equal(sparksRoot.children.length, MAIN_TASK_SPARK.count, '粒子子节点数固定等于 count');
    assert.ok(sparksRoot.children.some((n) => n.active), '起播第 0 拍应已有可见粒子');

    const peak = taskSparkPeakY(ENTRY_HEIGHT);
    const halfSpread = (ICON_WIDTH / 2) * MAIN_TASK_SPARK.birthSpreadRatio;
    let topmost = -Infinity;
    let seenActive = 0;
    for (let stepIndex = 1; stepIndex <= 40; stepIndex += 1) {
        fx.step(MAIN_TASK_SPARK.lifeSeconds / 40);
        for (const node of sparksRoot.children) {
            if (!node.active) continue;
            seenActive += 1;
            const tf = node.getComponent(UITransform) as UITransform;
            const radius = (tf.width / 2) * node.scale.x;
            topmost = Math.max(topmost, node.position.y + radius);
            assert.ok(node.position.y + radius <= peak + 1e-6,
                `圆顶 ${(node.position.y + radius).toFixed(2)} 越过峰值线 ${peak}`);
            assert.ok(node.sprite!.color.a > 0 && node.sprite!.color.a <= MAIN_TASK_SPARK.alphaMax,
                `alpha ${node.sprite!.color.a} 越界`);
            assert.ok(radius > 0, '半径归零的粒子不许显示');
            assert.ok(Math.abs(node.position.x - ICON_X) <= halfSpread + MAIN_TASK_SPARK.driftPx + 1e-6,
                `粒子跑到图标外面去了（x=${node.position.x.toFixed(2)}）`);
        }
    }
    assert.ok(seenActive > MAIN_TASK_SPARK.count * 2, `40 拍只亮了 ${seenActive} 次 ⇒ 粒子流断了`);
    assert.ok(topmost > ENTRY_HEIGHT / 2, `最高一颗只到 ${topmost.toFixed(2)} ⇒ 没冒出框顶，需求那条 +7px 无从谈起`);

    fx.setClaimable(false);
    assert.equal(childNamed(entry, 'TaskFxSparks').active, false);
});

test('★视图：幂等 —— 重复 setClaimable(true) 不许把相位归零；停播后收成全灭', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);
    fx.step(0.4);
    const xBefore = childNamed(entry, 'TaskFxSweep').position.x;
    const opacityBefore = childNamed(entry, 'TaskFxEdge').opacity!.opacity;

    fx.setClaimable(true);
    assert.equal(childNamed(entry, 'TaskFxSweep').position.x, xBefore, '重复 true 不许把光带拉回起点');
    assert.equal(childNamed(entry, 'TaskFxEdge').opacity!.opacity, opacityBefore);

    fx.setClaimable(false);
    assert.equal(fx.isPlaying, false);
    assert.equal(childNamed(entry, 'TaskFxEdge').active, false, '不可领取了 ⇒ 描边要收（留在屏上等于一直在提示）');
    assert.equal(childNamed(entry, 'TaskFxSweep').active, false);

    fx.setClaimable(true);
    fx.step(0.0001);
    assert.ok(Math.abs(childNamed(entry, 'TaskFxSweep').position.x
        - (-HALF_WIDTH - MAIN_TASK_CLAIM_FX.sweepOverrun)) < 1, '重新起播要从行程起点开始');
});

test('★视图：入口不可见（引导 / 弹窗遮罩 / 切页）时停表，回来接着原相位', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);
    fx.step(0.5);

    entry.activeInHierarchy = false;
    const xBefore = childNamed(entry, 'TaskFxSweep').position.x;
    const opacityBefore = childNamed(entry, 'TaskFxEdge').opacity!.opacity;
    fx.step(0.5);
    assert.equal(childNamed(entry, 'TaskFxSweep').position.x, xBefore, '入口不可见时不该再挪光带');
    assert.equal(childNamed(entry, 'TaskFxEdge').opacity!.opacity, opacityBefore, '入口不可见时不该再改亮度');

    entry.activeInHierarchy = true;
    fx.step(0.001);
    assert.notEqual(childNamed(entry, 'TaskFxEdge').opacity!.opacity + childNamed(entry, 'TaskFxSweep').position.x,
        opacityBefore + xBefore, '重新可见后要接着走');
});

test('★视图：脏 dt 不许把时间轴推成 NaN / 负 alpha', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);
    for (const dt of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
        fx.step(dt);
        const opacity = childNamed(entry, 'TaskFxEdge').opacity!.opacity;
        assert.ok(Number.isFinite(opacity) && opacity >= 0 && opacity <= 255, `dt=${dt} 把 opacity 算成 ${opacity}`);
        const x = childNamed(entry, 'TaskFxSweep').position.x;
        assert.ok(Number.isFinite(x), `dt=${dt} 把光带坐标算成 ${x}`);
    }
});

test('★视图：dispose 之后一律不写（不往已回收的入口上画）', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);
    fx.step(0.3);

    fx.dispose();
    assert.equal(fx.isPlaying, false, 'dispose 后状态要是「停」');
    const xBefore = childNamed(entry, 'TaskFxSweep').position.x;
    fx.step(0.5);
    fx.setClaimable(true);
    assert.equal(fx.isPlaying, false, 'dispose 后再 setClaimable 不许复活');
    assert.equal(childNamed(entry, 'TaskFxSweep').position.x, xBefore, 'dispose 后不许再挪');

    const sandbox2 = createSandbox();
    const Fx2 = sandbox2.load();
    const entry2 = makeEntry();
    const fx2 = new Fx2(entry2);
    fx2.setClaimable(true);
    fx2.step(0.2);
    entry2.isValid = false;
    const x2 = childNamed(entry2, 'TaskFxSweep').position.x;
    fx2.step(0.5);
    assert.equal(childNamed(entry2, 'TaskFxSweep').position.x, x2, '根节点已销毁 ⇒ 不许再写');
});

test('★★接线：MainTaskEntry 判 `canClaim`、每帧推进、销毁时收干净，且只建一次', () => {
    assert.match(ENTRY_SRC, /import \{ MainTaskClaimFx \} from '\.\/MainTaskClaimFx';/);
    assert.match(ENTRY_SRC, /this\.claimFx\?\.step\(deltaTime\);/, '每帧推进要挂在 `update` 里（不用 tween）');
    assert.match(ENTRY_SRC, /this\.claimFx\?\.dispose\(\);/, '`onDestroy` 要 dispose');
    assert.match(ENTRY_SRC, /this\.applyClaimFx\(snapshot\.canClaim\);/, '判据必须就是 `canClaim`（FINISH 才播）');

    const apply = ENTRY_SRC.slice(ENTRY_SRC.indexOf('private applyClaimFx'));
    const body = apply.slice(0, apply.indexOf('\n    }'));
    assert.match(body, /if \(this\.claimFx\) \{/, '已建过 ⇒ 只切开关');
    assert.match(body, /if \(!claimable\) return;/, '不可领取时不许建节点');
    assert.equal((ENTRY_SRC.match(/new MainTaskClaimFx\(/g) ?? []).length, 1, '全页只许 new 一次');
});

test('★粒子姿态写入式与分配式结果一致', () => {
    const home = { x: -77, y: 0, radius: 2 };
    const homes = taskSparkHomes(-77, 0, 48, 44);
    const out = { x: 0, y: 0, radius: 0, outerRadius: 0, alphaRatio: 0 };
    for (const elapsed of [-1, 0, 0.3, 1.1, Number.NaN]) {
        const expected = taskSparkPoseAt(3, elapsed, home, 42, 7);
        const actual = taskSparkPoseInto(3, elapsed, home, 42, out, 7);
        assert.equal(actual, out);
        assert.deepEqual({ ...actual }, expected);
        assert.deepEqual({ ...taskSparkPoseInto(3, elapsed, home, 42, out) }, expected);
    }
    const plain = { x: homes[0].x, y: homes[0].y, radius: homes[0].radius };
    for (const count of [1, 3, 7]) {
        assert.deepEqual(taskSparkPoseAt(3, 0.6, homes[0], 42, count), taskSparkPoseAt(3, 0.6, plain, 42, count));
    }
});

test('★刷光写入式与分配式结果一致', () => {
    const out = { progress: 0, alphaRatio: 0 };
    for (const elapsed of [-1, 0, 0.2, 1, 4, Number.NaN]) {
        const expected = taskClaimSweepAt(elapsed);
        const actual = taskClaimSweepInto(elapsed, out);
        assert.equal(actual, out);
        assert.deepEqual({ ...actual }, expected);
    }
});

test('★Spec 运行时冻结', () => {
    assert.equal(Object.isFrozen(MAIN_TASK_CLAIM_FX), true);
    assert.equal(Object.isFrozen(MAIN_TASK_CLAIM_FX.sweepBands), true);
    assert.equal(Object.isFrozen(MAIN_TASK_CLAIM_FX.sweepBands[0]), true);
    assert.equal(Object.isFrozen(MAIN_TASK_SPARK), true);
    assert.equal(Object.isFrozen(MAIN_TASK_EDGE_PATROL), true);
});

test('★★视图：颜色缓冲只创建一次，所有绘制复用同一实例', () => {
    const created: FakeColor[] = [];
    const sandbox = createSandbox(() => {
        const color = new FakeColor();
        created.push(color);
        return color;
    });
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);
    for (let index = 0; index < 4; index += 1) fx.step(0.2);
    assert.equal(created.length, 1, '每个特效实例只创建一个颜色缓冲');
    const graphicsList = ['TaskFxEdge', 'TaskFxPatrol']
        .map(name => childNamed(entry, name).getComponent(Graphics) as Graphics);
    const spriteList = [
        ...childNamed(entry, 'TaskFxSweep').children,
        ...childNamed(entry, 'TaskFxSparks').children,
    ].map(node => node.sprite!);
    const usedColors = [
        ...graphicsList.flatMap(graphics => [...graphics.strokeInputs, ...graphics.fillInputs]),
        ...spriteList.flatMap(sprite => sprite.colorInputs),
    ];
    assert.ok(usedColors.length > 0, '测试期间应有颜色写入');
    for (const color of usedColors) assert.equal(color, created[0], '绘制路径必须复用同一颜色实例');
});

test('★★守卫：特效里不许用 tween / schedule，也不许碰根节点的 transform 与 active', () => {
    const code = FX_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /\btween\b|Tween\./, '入口会被反复 active=false，tween 会写已回收的节点');
    assert.doesNotMatch(code, /schedule\(|scheduleOnce\(/, '时间轴只按 `elapsed` 采样，不要自带调度');
    assert.doesNotMatch(code, /this\.root\.active\s*=/, '根节点的 active 归 `applySnapshot`，特效不许写');
    assert.doesNotMatch(code, /this\.root\.(setPosition|setScale|setRotation)\b/,
        '特效只许写子节点的 transform');
    assert.doesNotMatch(code, /this\.root\.angle\s*=/, '根节点的 angle 不许碰');
    assert.doesNotMatch(code, /new Color\(/, '静态颜色统一走主题模块，不在视图里裸建');
    assert.doesNotMatch(code, /Math\.random\(/, '粒子不许用 `Math.random`（屏上会跳，用例也不可复现）');
    assert.match(FX_SRC, /addComponent\(UIOpacity\)/, '呼吸必须走 `UIOpacity`（重画描边每帧重建顶点）');
    assert.match(FX_SRC, /parent\.insertChild\(node, Math\.min\(index, parent\.children\.length\)\);/);
    assert.equal((FX_SRC.match(/insertChild\(/g) ?? []).length, 1, '节点只许从 `createNode` 一处建');
});

const PATROL_RECT = taskEdgePatrolRect(ENTRY_WIDTH, ENTRY_HEIGHT);
const PATROL_PERIMETER = RoundedRectPath.roundedRectPerimeter(PATROL_RECT);

test('★★绕边：与呼吸光走同一条圆角矩形（往里收 2px、圆角同比缩小）', () => {
    assert.equal(PATROL_RECT.halfWidth, ENTRY_WIDTH / 2 - MAIN_TASK_EDGE_PATROL.insetPx);
    assert.equal(PATROL_RECT.halfHeight, ENTRY_HEIGHT / 2 - MAIN_TASK_EDGE_PATROL.insetPx);
    assert.equal(PATROL_RECT.radius, MAIN_TASK_CLAIM_FX.edgeRadius - MAIN_TASK_EDGE_PATROL.insetPx,
        '圆角要沿用底图那档（`edgeRadius`），内缩多少就减多少 —— 否则绿光会跑出金边外面');
    const r = PATROL_RECT.radius;
    const expected = 2 * (ENTRY_WIDTH - 2 * MAIN_TASK_EDGE_PATROL.insetPx - 2 * r)
        + 2 * (ENTRY_HEIGHT - 2 * MAIN_TASK_EDGE_PATROL.insetPx - 2 * r)
        + 2 * Math.PI * r;
    assert.ok(Math.abs(PATROL_PERIMETER - expected) < 1e-6, `周长 ${PATROL_PERIMETER} ≠ ${expected}`);
    const ratio = MAIN_TASK_EDGE_PATROL.trailPx / PATROL_PERIMETER;
    assert.ok(ratio > 0.2 && ratio < 0.32, `彗尾占周长 ${(ratio * 100).toFixed(1)}% ⇒ 和快速寻敌的比例不一样`);
});

test('★★绕边：头从顶部中点起手、顺时针匀速、一圈回原位', () => {
    const at = (phase: number) => RoundedRectPath.roundedRectPointAt(phase * PATROL_PERIMETER, PATROL_RECT);
    const start = at(0);
    assert.ok(Math.abs(start.x) < 1e-9 && Math.abs(start.y - PATROL_RECT.halfHeight) < 1e-9,
        '0 相位必须在顶部中点');

    const rightward = at(0.02);
    assert.ok(rightward.x > 0, `0.02 相位应向右（顺时针），实得 x=${rightward.x}`);

    const quarter = at(0.25);
    assert.ok(Math.abs(quarter.x - PATROL_RECT.halfWidth) < 1e-6, '1/4 圈在右边');
    assert.ok(Math.abs(quarter.y) < 1e-6);
    const bottom = at(0.5);
    assert.ok(Math.abs(bottom.y + PATROL_RECT.halfHeight) < 1e-6, '半圈到底边');
    const threeQuarter = at(0.75);
    assert.ok(Math.abs(threeQuarter.x + PATROL_RECT.halfWidth) < 1e-6, '3/4 圈在左边');

    const spec = MAIN_TASK_EDGE_PATROL;
    assert.equal(taskEdgePatrolHeadAt(0, PATROL_RECT), 0);
    assert.ok(Math.abs(taskEdgePatrolHeadAt(spec.cycleSeconds / 2, PATROL_RECT) - PATROL_PERIMETER / 2) < 1e-6);
    assert.ok(Math.abs(taskEdgePatrolHeadAt(spec.cycleSeconds, PATROL_RECT)) < 1e-6, '一圈必须绕回起点');
    const stepArc = taskEdgePatrolHeadAt(1, PATROL_RECT) - taskEdgePatrolHeadAt(0, PATROL_RECT);
    assert.ok(Math.abs((taskEdgePatrolHeadAt(2, PATROL_RECT) - taskEdgePatrolHeadAt(1, PATROL_RECT)) - stepArc) < 1e-6,
        '同样 1s 走的弧长必须一样（匀速，不是缓入缓出）');
    assert.equal(taskEdgePatrolHeadAt(Number.NaN, PATROL_RECT), 0);
    assert.equal(taskEdgePatrolHeadAt(-5, PATROL_RECT), 0);
});

test('★绕边：彗尾亮度头满尾灭、整段单调（不是一颗跑动的亮点）', () => {
    assert.equal(taskEdgePatrolAlphaAt(0), 1);
    assert.ok(taskEdgePatrolAlphaAt(1) < 1e-9);
    let previous = Infinity;
    for (let index = 0; index <= 60; index += 1) {
        const value = taskEdgePatrolAlphaAt(index / 60);
        assert.ok(value <= previous + 1e-9, `亮度在 t=${index}/60 处回涨了`);
        previous = value;
    }
    assert.ok(taskEdgePatrolAlphaAt(0.5) > 0.2, '尾段不能暗到整条光只剩头部');
});

test('★绕边：颜色是绿色（G 最高），且压在草皮上也读得出来', () => {
    const [r, g, b] = MAIN_TASK_EDGE_PATROL.rgb;
    assert.ok(g > r && g > b, `不是绿色（${MAIN_TASK_EDGE_PATROL.rgb}）`);
    assert.ok(g >= 200, '绿得不够亮 ⇒ 边框上看不出来');
    assert.ok(r >= 120 && b >= 100, '红蓝太低会变成纯绿荧光，和入口的绿色底板糊成一片');
});

test('★★视图：彗尾就是 150px（逐段量弧长），两遍描边 + 每遍补一块圆角封口', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);

    const graphics = childNamed(entry, 'TaskFxPatrol').gfx!;
    const spec = MAIN_TASK_EDGE_PATROL;
    assert.equal(graphics.lines.length, spec.segments * 2, '外晕一遍 + 亮芯一遍，每遍 25 段');

    const halo = graphics.lines.slice(0, spec.segments);
    const core = graphics.lines.slice(spec.segments);
    for (const line of halo) assert.equal(line.lineWidth, spec.haloWidthPx);
    for (const line of core) assert.equal(line.lineWidth, spec.coreWidthPx);
    assert.ok(halo[0].alpha < core[0].alpha, '外晕要淡于亮芯（才读成「发光」而不是「两层线」）');

    let total = 0;
    for (const line of core) total += Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y);
    assert.ok(Math.abs(total - spec.trailPx) < 3, `彗尾实测 ${total.toFixed(2)}px，需求 ${spec.trailPx}px`);

    const head = taskEdgePatrolHeadAt(0, PATROL_RECT);
    const headPoint = RoundedRectPath.roundedRectPointAt(head, PATROL_RECT);
    const last = core[core.length - 1];
    assert.ok(Math.hypot(last.to.x - headPoint.x, last.to.y - headPoint.y) < 1e-6, '头没落在顶部中点');
    const tailPoint = RoundedRectPath.roundedRectPointAt(head - spec.trailPx, PATROL_RECT);
    const first = core[0];
    assert.ok(Math.hypot(first.from.x - tailPoint.x, first.from.y - tailPoint.y) < 1e-6, '尾巴长度不对');

    assert.equal(graphics.polygons.length, 2, '外晕与亮芯各补一块圆角封口');
    for (const polygon of graphics.polygons) {
        assert.ok(polygon.points.length >= 6, '封口是圆角多边形，不是三角形');
    }
    const capAlphas = graphics.polygons.map((polygon) => polygon.alpha).sort((a, b) => a - b);
    assert.ok(Math.abs(capAlphas[1] - 255) <= 1, `亮芯封口亮度 ${capAlphas[1]}`);
    assert.ok(Math.abs(capAlphas[0] - MAIN_TASK_EDGE_PATROL.haloAlpha * 255) <= 1, `外晕封口亮度 ${capAlphas[0]}`);
});

test('★★视图：绕边可领取才亮、每帧重画，且 1/4 圈后头走到右边', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    assert.equal(childNamed(entry, 'TaskFxPatrol').active, false, '不可领取时不该有绕边流光');

    fx.setClaimable(true);
    const patrol = childNamed(entry, 'TaskFxPatrol');
    assert.ok(patrol.active, '可领取后绕边流光要一直亮着（它是一条不停的时间轴）');
    const clearsAfterStart = patrol.gfx!.clears;

    fx.step(MAIN_TASK_EDGE_PATROL.cycleSeconds / 4);
    assert.ok(patrol.gfx!.clears > clearsAfterStart, '逐帧必须重画（彗尾的位置每帧都在变）');
    const graphics = patrol.gfx!;
    const core = graphics.lines.slice(MAIN_TASK_EDGE_PATROL.segments);
    const head = taskEdgePatrolHeadAt(MAIN_TASK_EDGE_PATROL.cycleSeconds / 4, PATROL_RECT);
    const headPoint = RoundedRectPath.roundedRectPointAt(head, PATROL_RECT);
    const last = core[core.length - 1];
    assert.ok(Math.hypot(last.to.x - headPoint.x, last.to.y - headPoint.y) < 1e-6);
    assert.ok(Math.abs(headPoint.x - PATROL_RECT.halfWidth) < 1e-6, '1/4 圈后头应该走到右边');
    assert.ok(Math.abs(headPoint.y) < 1e-6);

    for (const line of core) {
        for (const point of [line.from, line.to]) {
            assert.ok(Math.abs(point.x) <= PATROL_RECT.halfWidth + 1e-6, `光跑到框外（x=${point.x}）`);
            assert.ok(Math.abs(point.y) <= PATROL_RECT.halfHeight + 1e-6, `光跑到框外（y=${point.y}）`);
        }
    }

    fx.setClaimable(false);
    assert.equal(childNamed(entry, 'TaskFxPatrol').active, false, '不可领取了 ⇒ 绕边要收（留着等于一直在提示）');
});
