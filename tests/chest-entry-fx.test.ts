/**
 * 战斗宝箱入口的「可打开」特效（2026-12-08，第 147 批）。
 *
 * 需求原话（附 `宝箱特效.mp4` 抽帧 + 主城截图）：
 * > 参照这个宝箱视频的流光特效和粒子效果，给战斗宝箱加特效。
 * > 1. 当战斗掉落宝箱有**可打开状态**时，宝箱入口播放特效。
 *
 * 视频里那一套拆成三件（只有三件，别再加）：
 *
 * | 元素 | 视频里长什么样 | 这里怎么落 |
 * | :-- | :-- | :-- |
 * | 整体泛光 | 箱子轮廓一直呼吸式发亮 | 复制 `hud_chest` 叠一层加色 + 同心圆光环（错相位） |
 * | 流光 | 一道斜的光从箱子上扫过去，扫完停一下再来 | 节点倾角 −18°、三层竖条、逐帧只挪 x |
 * | 星点 | 上方零星小亮点慢慢飘上来、变淡 | 6 颗按 `i/count` 错相位的圆点 |
 *
 * 分两层钉：
 *
 * | 层 | 真源 | 钉什么 |
 * | :-- | :-- | :-- |
 * | 时间轴 | `main/ChestEntryFx` 的纯函数（零 `cc`） | 呼吸周期闭合、扫光的「扫 / 歇」与两端淡出、星点错相位与上升 |
 * | 视图 | 同一个文件的 `ChestEntryFx`（沙盒跑真代码，`cc` 用记录型桩） | 四层顺序、只写子节点、光环按半径只画一次、歇期整层收起、隐藏与 dispose 后停画 |
 *
 * 🔴 两条**静默失效**的红线，所以用例必须量几何而不是只看「有没有节点」：
 * 1. 特效一旦写了 `ChestEntry` **根节点**的 position / scale / angle，会和「常驻摇晃 / HUD 入场 /
 *    掉落落地」三条通道互相覆盖 —— 屏上表现是「箱子抖一下又弹回去」，没有报错。
 * 2. 起停判据必须只认 `chestEntryIdleShakeHinted`（只认 `ChestSlotState.Ready`）。
 *    各判一次会在「只剩可解锁」时半边亮半边停。
 *    ⚠️ 2026-12-09 第 169 批起，**摇晃**多了一条「空槽 ≥ 2」的触发（`chestEntryEmptySlotsHinted`），
 *    但**金光不吃这条**：队列全空时没有可拿的东西，跟着亮就会一直在闪。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
    CHEST_ENTRY_FX,
    chestFxBreath,
    chestFxSparkAt,
    chestFxSweepAt,
} from '../assets/script/app/main/ChestEntryFx';
import { clamp01Finite } from '../assets/script/core/math/Scalar';

test('流光和星点复用输出对象，含循环边界和异常时间', () => {
    const sweep = { progress: 0, alphaRatio: 0 };
    const spark = { rise: 0, drift: 0, alphaRatio: 0, radiusScale: 0 };
    const count = CHEST_ENTRY_FX.sparkCount;
    for (let frame = 0; frame <= 180; frame++) {
        const t = frame === 180 ? Number.NaN : frame / 60;
        assert.equal(chestFxSweepAt(t, sweep), sweep);
        assert.deepEqual(sweep, chestFxSweepAt(t));
        for (let i = 0; i < count; i++) {
            assert.equal(chestFxSparkAt(i, t, count, spark), spark);
            assert.deepEqual(spark, chestFxSparkAt(i, t));
        }
    }
});

const FX_SRC = readFileSync('assets/script/app/main/ChestEntryFx.ts', 'utf8');
const PAGE_SRC = readFileSync('assets/script/app/main/MainPage.ts', 'utf8');

/** 线上 `ArenaRoot.prefab` 的 `BottomHud/ChestEntry`：100×83（`hud_chest` 101×83 接近整幅）。 */
const ENTRY_WIDTH = 100;
const ENTRY_HEIGHT = 83;
const HALF_WIDTH = ENTRY_WIDTH / 2;
const HALF_HEIGHT = ENTRY_HEIGHT / 2;
const UI_2D = 33554432;

// ============================================================
// 一、时间轴：呼吸
// ============================================================

test('★★呼吸：0 起、半周期到 1、整周期回到 0（两端平缓，不是锯齿）', () => {
    assert.equal(chestFxBreath(0, 2), 0);
    assert.ok(Math.abs(chestFxBreath(1, 2) - 1) < 1e-9, '半周期必须是满值');
    assert.ok(Math.abs(chestFxBreath(2, 2)) < 1e-9, '整周期必须回到 0（否则每圈留一个台阶）');
    assert.ok(Math.abs(chestFxBreath(4.6, 2) - chestFxBreath(0.6, 2)) < 1e-9, '按周期取模');

    // 两端平缓：靠近 0 与靠近 1 的斜率要比**四分点**小得多（余弦，不是三角波）。
    // 🔴 别拿半周期当「最陡」——那里正是峰值，斜率本来就是 0；最陡在四分点（周期 2 ⇒ elapsed 0.5）。
    const slopeNearZero = chestFxBreath(0.02, 2) - chestFxBreath(0, 2);
    const slopeNearEnd = chestFxBreath(2, 2) - chestFxBreath(1.98, 2);
    const slopeSteepest = Math.abs(chestFxBreath(0.52, 2) - chestFxBreath(0.5, 2));
    assert.ok(slopeSteepest > 0.02, `四分点斜率只有 ${slopeSteepest.toFixed(4)} ⇒ 呼吸几乎没动`);
    assert.ok(Math.abs(slopeNearZero) < slopeSteepest * 0.1,
        `起点斜率 ${slopeNearZero.toFixed(4)} 不够平（四分点 ${slopeSteepest.toFixed(4)}）⇒ 不像余弦`);
    assert.ok(Math.abs(slopeNearEnd) < slopeSteepest * 0.1, '终点斜率同样要平（否则接缝处会「抖一下」）');

    for (let elapsed = 0; elapsed <= 4; elapsed += 0.02) {
        const value = chestFxBreath(elapsed, 2);
        assert.ok(value >= -1e-9 && value <= 1 + 1e-9, `呼吸值越界（${value}）`);
    }
});

test('★呼吸：错相位 0.5 正好反相（光环与箱体不许同亮同暗）', () => {
    assert.equal(CHEST_ENTRY_FX.bodyPhase, 0.45, '箱体发光错开 0.45 个周期（见 `CHEST_ENTRY_FX.bodyPhase`）');
    // 同相位 ⇒ 两层一起闪，屏上读成「整块闪一下」，不是「箱子里有光在动」。
    for (const elapsed of [0, 0.3, 0.85, 1.5]) {
        const body = chestFxBreath(elapsed, CHEST_ENTRY_FX.bodyPeriod, CHEST_ENTRY_FX.bodyPhase);
        const halo = chestFxBreath(elapsed, CHEST_ENTRY_FX.haloPeriod);
        assert.ok(Math.abs(body - halo) > 0.05,
            `t=${elapsed} 时箱体 ${body.toFixed(3)} 与光环 ${halo.toFixed(3)} 几乎同相位`);
    }
});

test('★呼吸：脏入参一律给 0（不把 NaN 写进颜色 / 缩放）', () => {
    assert.equal(chestFxBreath(Number.NaN, 2), 0);
    assert.equal(chestFxBreath(1, Number.NaN), 0);
    assert.equal(chestFxBreath(1, 0), 0, '周期 0 ⇒ 不呼吸');
    assert.equal(chestFxBreath(1, -1), 0);
    assert.equal(chestFxBreath(1, 2, Number.NaN), chestFxBreath(1, 2), '错相位 NaN ⇒ 当作 0 相位（不许把 NaN 传下去）');
});

// ============================================================
// 二、时间轴：流光
// ============================================================

test('★★流光：一段扫完就收起（`alphaRatio` 归 0），歇到下一周期再从 0 起手', () => {
    const period = CHEST_ENTRY_FX.sweepPeriod;
    const band = CHEST_ENTRY_FX.sweepBandRatio;

    const start = chestFxSweepAt(0);
    assert.equal(start.progress, 0);
    assert.equal(start.alphaRatio, 0, '刚起手那一拍是全灭（两端淡出），不许凭空亮一条');

    const middle = chestFxSweepAt(period * band * 0.5);
    assert.ok(Math.abs(middle.progress - 0.5) < 1e-9, `中段进度应为 0.5（实得 ${middle.progress}）`);
    assert.equal(middle.alphaRatio, 1, '中段满亮');

    const end = chestFxSweepAt(period * band);
    assert.equal(end.progress, 1, '扫到行程末端');
    assert.ok(end.alphaRatio < 1e-9, '到站那一刻要淡出（否则会停在箱外发亮）');

    const rest = chestFxSweepAt(period * band + (period - period * band) * 0.5);
    assert.equal(rest.progress, 1);
    assert.equal(rest.alphaRatio, 0, `歇段 ${(period * (1 - band)).toFixed(2)}s 内一条都不许留`);

    const next = chestFxSweepAt(period + 1e-6);
    assert.ok(next.progress < 1e-3 && next.alphaRatio < 1e-3, '下一趟从 0 重新起手');
});

test('★★流光：两端淡入淡出（不是硬切），进度单调', () => {
    const period = CHEST_ENTRY_FX.sweepPeriod;
    const band = CHEST_ENTRY_FX.sweepBandRatio;
    const fade = CHEST_ENTRY_FX.sweepFadeRatio;
    const span = period * band;

    const peek = (progress: number) => chestFxSweepAt(span * progress).alphaRatio;
    assert.ok(peek(fade / 2) > 0.4 && peek(fade / 2) < 0.6, '淡入半程应在 0.5 附近');
    assert.ok(peek(1 - fade / 2) > 0.4 && peek(1 - fade / 2) < 0.6, '淡出半程应在 0.5 附近');
    assert.ok(peek(fade * 0.9) > 0.85, '淡入末尾基本到满');

    let previous = -1;
    for (let index = 0; index <= 40; index += 1) {
        const sample = chestFxSweepAt(span * (index / 40));
        assert.ok(sample.progress >= previous - 1e-9, `进度在第 ${index} 拍回退了`);
        previous = sample.progress;
    }
    // 淡入段单调升、淡出段单调降（`peek` 的自变量是进度，越靠近两端越暗）
    for (let index = 1; index <= 8; index += 1) {
        assert.ok(peek((fade * index) / 8) >= peek((fade * (index - 1)) / 8) - 1e-9, '淡入段必须递增');
        // 淡出段从「行程末尾往回退」取样：进度越大越暗 ⇒ 往回退的序列只能变亮
        assert.ok(peek(1 - (fade * index) / 8) >= peek(1 - (fade * (index - 1)) / 8) - 1e-9, '淡出段必须递减');
    }
});

test('★流光：脏入参给 0（负时间 / NaN）', () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const sample = chestFxSweepAt(bad);
        assert.equal(sample.alphaRatio, 0, `elapsed=${bad} 应全灭`);
        assert.ok(Number.isFinite(sample.progress));
    }
});

// ============================================================
// 三、时间轴：星点
// ============================================================

test('★★星点：6 颗按 i/count 错相位 —— 同一拍亮度互不相同（不会整排一起闪）', () => {
    assert.equal(CHEST_ENTRY_FX.sparkCount, 6);
    // `alphaRatio` 走 `sin(πt)` ⇒ 只有周期端点归零，所以「亮着的颗数」几乎恒为 6；
    // 错相位要看的是**亮度分散**：同一拍里既有亮的也有快散掉的，整排亮度才不会一起涨落。
    for (const elapsed of [0, 0.22, 0.7, 1.1]) {
        const alphas = [];
        for (let index = 0; index < CHEST_ENTRY_FX.sparkCount; index += 1) {
            alphas.push(chestFxSparkAt(index, elapsed).alphaRatio);
        }
        const spread = Math.max(...alphas) - Math.min(...alphas);
        assert.ok(spread > 0.4,
            `t=${elapsed} 时 6 颗的亮度只差 ${spread.toFixed(3)}（${alphas.map((a) => a.toFixed(2)).join('/')}）⇒ 相位没拉开`);
        assert.ok(alphas.some((alpha) => alpha < 0.3), `t=${elapsed} 时一颗熄灭中的都没有 ⇒ 会读成整排同步闪`);
        assert.ok(alphas.some((alpha) => alpha > 0.7), `t=${elapsed} 时一颗满亮的都没有`);
    }
    // 相位必须严格按 `1 / count` 均分：`rise = sparkRisePx * t` 在 t=0 时刻就能直接量出来。
    // （亮度不能拿来判重 —— `sin(πt)` 关于 t=0.5 对称，镜像的两颗本来就会同亮，位置上分得开就够。）
    const rises = [];
    for (let index = 0; index < CHEST_ENTRY_FX.sparkCount; index += 1) {
        rises.push(chestFxSparkAt(index, 0).rise);
    }
    const expectedStep = CHEST_ENTRY_FX.sparkRisePx / CHEST_ENTRY_FX.sparkCount;
    for (let index = 1; index < rises.length; index += 1) {
        assert.ok(Math.abs((rises[index] - rises[index - 1]) - expectedStep) < 1e-9,
            `第 ${index} 颗与上一颗的相位差应正好是 ${expectedStep.toFixed(3)}px 的上升量（实得 ${(rises[index] - rises[index - 1]).toFixed(3)}）`);
    }
    // 相邻两颗在同一拍里位置高低不同 ⇒ 屏上是散开的点，不是排队上路。
    assert.notEqual(rises[0].toFixed(4), rises[CHEST_ENTRY_FX.sparkCount - 1].toFixed(4));
    // 相邻两颗的相位差 = 1/6 个周期
    assert.notEqual(chestFxSparkAt(0, 0.3).alphaRatio.toFixed(4), chestFxSparkAt(1, 0.3).alphaRatio.toFixed(4));
    assert.notEqual(chestFxSparkAt(1, 0.3).alphaRatio.toFixed(4), chestFxSparkAt(2, 0.3).alphaRatio.toFixed(4));
});

test('★★星点：只往上飘（rise 单调到周期末尾），到末尾又淡又小（是「飘散」不是「上移」）', () => {
    const period = CHEST_ENTRY_FX.sparkPeriod;
    const index = 0;
    let previousRise = -1;
    // 只走**一个周期内**的 20 拍：走满周期那一点 `t` 会回绕到 0，rise 自然会归零（那是新的一颗）。
    for (let step = 0; step < 20; step += 1) {
        const t = (step / 20) * period;
        const spark = chestFxSparkAt(index, t);
        assert.ok(spark.rise >= previousRise - 1e-9, `rise 在第 ${step} 拍回退了`);
        previousRise = spark.rise;
        assert.ok(spark.rise >= 0 && spark.rise <= CHEST_ENTRY_FX.sparkRisePx + 1e-9,
            `上升量 ${spark.rise} 超出 ${CHEST_ENTRY_FX.sparkRisePx}px`);
        assert.ok(Math.abs(spark.drift) <= CHEST_ENTRY_FX.sparkDriftPx + 1e-9, '横摆不许超出设定幅度');
        assert.ok(spark.radiusScale >= 0.6 - 1e-9 && spark.radiusScale <= 1.1 + 1e-9);
    }
    assert.ok(previousRise > CHEST_ENTRY_FX.sparkRisePx * 0.9, '走满 19/20 个周期应已经飘到接近顶部');
    const born = chestFxSparkAt(index, 1e-6);
    const dying = chestFxSparkAt(index, period - 1e-6);
    assert.ok(born.alphaRatio < 0.02, `刚出生要几乎透明（实得 ${born.alphaRatio.toFixed(3)}）`);
    assert.ok(dying.alphaRatio < 0.02, `寿命末尾要几乎透明（实得 ${dying.alphaRatio.toFixed(3)}）`);
    assert.ok(dying.rise > born.rise + CHEST_ENTRY_FX.sparkRisePx * 0.9, '末尾应已经飘到位');
    const middle = chestFxSparkAt(index, period / 2);
    assert.ok(middle.alphaRatio > 0.99, '半程最亮（sin 的峰）');
});

test('★星点：脏入参安全；count 退化不产 NaN', () => {
    const bad = chestFxSparkAt(Number.NaN, 1);
    assert.ok(Number.isFinite(bad.rise) && Number.isFinite(bad.drift));
    const badTime = chestFxSparkAt(0, Number.NaN);
    assert.equal(badTime.alphaRatio, 0);
    for (const count of [0, -3, Number.NaN]) {
        const spark = chestFxSparkAt(0, 0.4, count);
        assert.ok(Number.isFinite(spark.rise) && Number.isFinite(spark.alphaRatio), `count=${count} 产了 NaN`);
    }
});

test('★配色：金光与星点都是暖金，星点更偏白（避免整片金糊成一团）', () => {
    const [r, g, b] = CHEST_ENTRY_FX.rgb;
    assert.ok(r >= 240 && g > 180 && b < g, `金光要偏橙金（实得 ${CHEST_ENTRY_FX.rgb}）`);
    const [sr, sg, sb] = CHEST_ENTRY_FX.sparkRgb;
    assert.ok(sr + sg + sb > r + g + b, `星点要比金光更亮（${CHEST_ENTRY_FX.sparkRgb} vs ${CHEST_ENTRY_FX.rgb}）`);
    assert.ok(sb > b, '星点的蓝通道要更高 ⇒ 偏白');
});

// ============================================================
// 四、视图：沙盒跑真代码（cc 用记录型桩）
// ============================================================

interface IFakeRect { x: number; y: number; width: number; height: number; alpha: number }
interface IFakeCircle { x: number; y: number; radius: number; alpha: number }

interface FakeSpriteFrame { readonly name: string }

class FakeColor {
    constructor(public r = 0, public g = 0, public b = 0, public a = 255) {}
}

class FakeGraphics {
    rects: IFakeRect[] = [];
    circles: IFakeCircle[] = [];
    clears = 0;
    private fillColor = new FakeColor();
    private pendingRect: { x: number; y: number; width: number; height: number } | null = null;
    private pendingCircle: { x: number; y: number; radius: number } | null = null;
    set fillColorValue(color: FakeColor) { this.fillColor = new FakeColor(color.r, color.g, color.b, color.a); }
    clear(): void {
        this.rects = [];
        this.circles = [];
        this.pendingRect = null;
        this.pendingCircle = null;
        this.clears += 1;
    }
    rect(x: number, y: number, width: number, height: number): void { this.pendingRect = { x, y, width, height }; }
    circle(x: number, y: number, radius: number): void { this.pendingCircle = { x, y, radius }; }
    /** cc 的 `fill()` 把**当前路径**填掉就重置 ⇒ 桩按同一语义来，免得所有粒子被最后一颗的颜色盖掉。 */
    fill(): void {
        if (this.pendingCircle) {
            this.circles.push({ ...this.pendingCircle, alpha: this.fillColor.a });
            this.pendingCircle = null;
            return;
        }
        if (this.pendingRect) {
            this.rects.push({ ...this.pendingRect, alpha: this.fillColor.a });
            this.pendingRect = null;
        }
    }
}

/** 视图写的是 `graphics.fillColor = color`（setter 是拷贝），键名与引擎保持一致。 */
class Graphics {
    readonly impl = new FakeGraphics();
    constructor() {
        Object.defineProperty(this, 'fillColor', {
            set: (color: FakeColor) => { this.impl.fillColorValue = color; },
        });
    }
    get rects(): IFakeRect[] { return this.impl.rects; }
    get circles(): IFakeCircle[] { return this.impl.circles; }
    get clears(): number { return this.impl.clears; }
    clear(): void { this.impl.clear(); }
    rect(x: number, y: number, width: number, height: number): void { this.impl.rect(x, y, width, height); }
    circle(x: number, y: number, radius: number): void { this.impl.circle(x, y, radius); }
    fill(): void { this.impl.fill(); }
}

class UITransform {
    width = 0;
    height = 0;
    setContentSize(width: number, height: number): void { this.width = width; this.height = height; }
}

class Sprite {
    static readonly Type = { SIMPLE: 0, SLICED: 1, TILED: 2, FILLED: 3 };
    static readonly SizeMode = { CUSTOM: 0, TRIMMED: 1, RAW: 2 };
    spriteFrame: FakeSpriteFrame | null = null;
    type = 0;
    sizeMode = 0;
    trim = true;
    enabled = true;
    /** cc 的 `Sprite.color` setter 也是**拷贝**（同 `Graphics.fillColor`）：桩必须照抄，
     *  否则视图里复用的那个 `Color` 实例会被后面的绘制改掉，用例量到的就是别人的 alpha。 */
    private tint = new FakeColor();
    get color(): FakeColor { return this.tint; }
    set color(value: FakeColor) { this.tint = new FakeColor(value.r, value.g, value.b, value.a); }
}

/**
 * `cc.Mask`（类名 `MaskComponent`，导出名 `Mask`）：只做**属性记录**，不模拟 stencil。
 *
 * 桩要照抄的语义（引擎 `mask.ts` 是真的这么做的）：
 * - `Mask.Type.SPRITE_STENCIL = 3`，此时 `_createSprite()` 取**同一节点上的 Sprite** 当模板，
 *   并把它的 `stencilStage` 设成 `ENTER_LEVEL` ⇒ 只写 stencil、不写颜色；
 * - `alphaThreshold` 默认 0.1，`inverted` 默认 false。
 * 用例量的是「有没有挂、挂的对不对」，不是「像素有没有被裁」（那要靠真机）。
 */
class Mask {
    static readonly Type = { GRAPHICS_RECT: 0, GRAPHICS_ELLIPSE: 1, GRAPHICS_STENCIL: 2, SPRITE_STENCIL: 3 };
    type = 0;
    inverted = false;
    alphaThreshold = 0.1;
    enabled = true;
}

class UIOpacity {
    private value = 255;
    get opacity(): number {
        return this.value;
    }
    set opacity(value: number) {
        this.value = Math.max(0, Math.min(255, Math.round(value)));
    }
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
    scale = { x: 1, y: 1, z: 1 };
    position = { x: 0, y: 0, z: 0 };
    readonly components: { ctor: unknown; instance: unknown }[] = [];
    gfx: Graphics | null = null;
    sprite: Sprite | null = null;
    mask: Mask | null = null;
    opacity: UIOpacity | null = null;
    private readonly transform = new UITransform();
    constructor(name = '') { this.name = name; }
    addComponent(ctor: any): any {
        const instance = ctor === UITransform ? this.transform
            : ctor === Graphics ? new Graphics()
                : ctor === UIOpacity ? new UIOpacity() : new ctor();
        this.components.push({ ctor, instance });
        if (ctor === Graphics) this.gfx = instance;
        if (ctor === Sprite) this.sprite = instance;
        if (ctor === Mask) this.mask = instance;
        if (ctor === UIOpacity) this.opacity = instance;
        return instance;
    }
    getComponent(ctor: any): any {
        if (ctor === UITransform) return this.transform;
        const found = this.components.find((item) => item.ctor === ctor);
        return found ? found.instance : null;
    }
    getChildByName(name: string): FakeNode | null {
        return this.children.find((child) => child.name === name) ?? null;
    }
    insertChild(child: FakeNode, index: number): void {
        child.parent = this;
        this.children.splice(Math.max(0, Math.min(index, this.children.length)), 0, child);
    }
    setScale(x: number, y: number, z: number): void { this.scale = { x, y, z }; }
    setPosition(x: number, y: number, z: number): void { this.position = { x, y, z }; }
    destroy(): void { this.isValid = false; }
}

interface FakeEntry {
    readonly name: string;
    layer: number;
    isValid: boolean;
    activeInHierarchy: boolean;
    readonly angle: number;
    readonly scale: { x: number; y: number; z: number };
    readonly position: { x: number; y: number; z: number };
    readonly children: FakeNode[];
    readonly transform: { width: number; height: number };
    readonly sprite: Sprite | null;
}

function createSandbox(): { load: () => new (entry: unknown) => FxHandle; makeEntry: (withFrame: boolean) => FakeEntry } {
    const code = ts.transpileModule(FX_SRC, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const context: Record<string, unknown> = {};
    context.exports = {};
    context.module = { exports: context.exports };
    context.require = (id: string) => {
        if (id === 'cc') return { Color: FakeColor, Graphics, Mask, Node: FakeNode, Sprite, UIOpacity, UITransform };
        if (id.endsWith('/math/Scalar')) return { clamp01Finite };
        if (id.endsWith('/CommonPrimitiveFrames')) {
            return {
                getSharedWhiteFrame: () => ({ name: 'white' }),
                getSharedSoftGlowFrame: () => ({ name: 'prim_soft_glow' }),
            };
        }
        if (id.endsWith('/ChestEntryTheme')) {
            return { createChestEntryInk: () => new FakeColor() };
        }
        throw new Error(`Unexpected require: ${id}`);
    };
    runInNewContext(code, context);
    const exported = context.exports as { ChestEntryFx: new (entry: unknown) => FxHandle };

    const makeEntry = (withFrame: boolean): FakeEntry => {
        const entry = new FakeNode('ChestEntry');
        entry.layer = UI_2D;
        entry.transform.width = ENTRY_WIDTH;
        entry.transform.height = ENTRY_HEIGHT;
        // 线上入口的 Sprite 就是 `hud_chest`（101×83，`_isTrimmedMode false`）。
        const sprite = entry.addComponent(Sprite) as Sprite;
        sprite.spriteFrame = withFrame ? { name: 'hud_chest' } : null;

        // 线上特效节点预挂在 `ArenaRoot.prefab` 的 `BottomHud/ChestEntry` 下；
        // 沙盒按同构树造一份桩，让 `ChestEntryFx` 只做绑定。
        const addFxNode = (
            parent: FakeNode, name: string, width: number, height: number, active: boolean,
        ): FakeNode => {
            const node = new FakeNode(name);
            node.layer = UI_2D;
            node.active = active;
            node.addComponent(UITransform).setContentSize(width, height);
            parent.insertChild(node, parent.children.length);
            return node;
        };
        const addFxSprite = (node: FakeNode, frameName: string): Sprite => {
            const nodeSprite = node.addComponent(Sprite) as Sprite;
            nodeSprite.spriteFrame = { name: frameName };
            nodeSprite.sizeMode = Sprite.SizeMode.CUSTOM;
            nodeSprite.trim = false;
            return nodeSprite;
        };

        const haloSize = CHEST_ENTRY_FX.haloRings[0][0] * 2;
        const halo = addFxNode(entry, 'ChestFxHalo', haloSize, haloSize, false);
        addFxSprite(halo, 'prim_soft_glow');

        const glow = addFxNode(entry, 'ChestFxGlow', ENTRY_WIDTH, ENTRY_HEIGHT, false);
        addFxSprite(glow, 'hud_chest');

        const sweepMask = addFxNode(entry, 'ChestFxSweepMask', ENTRY_WIDTH, ENTRY_HEIGHT, false);
        addFxSprite(sweepMask, 'hud_chest');
        const mask = sweepMask.addComponent(Mask) as Mask;
        mask.type = Mask.Type.SPRITE_STENCIL;
        mask.inverted = false;
        mask.alphaThreshold = CHEST_ENTRY_FX.sweepAlphaThreshold;

        const sweep = addFxNode(
            sweepMask, 'ChestFxSweep', CHEST_ENTRY_FX.sweepBands[0][0], CHEST_ENTRY_FX.sweepHeight, false,
        );
        sweep.angle = CHEST_ENTRY_FX.sweepAngleDeg;
        sweep.addComponent(UIOpacity);
        for (let index = 0; index < CHEST_ENTRY_FX.sweepBands.length; index += 1) {
            const band = addFxNode(
                sweep, `ChestFxSweepBand_${index}`, CHEST_ENTRY_FX.sweepBands[index][0],
                CHEST_ENTRY_FX.sweepHeight, true,
            );
            addFxSprite(band, 'white');
        }

        const sparks = addFxNode(entry, 'ChestFxSparks', ENTRY_WIDTH, ENTRY_HEIGHT, false);
        const sparkDiameter = CHEST_ENTRY_FX.sparkRadiusPx * 3.2;
        for (let index = 0; index < CHEST_ENTRY_FX.sparkCount; index += 1) {
            const spark = addFxNode(sparks, `ChestFxSpark_${index}`, sparkDiameter, sparkDiameter, false);
            addFxSprite(spark, 'prim_soft_glow');
        }
        return entry;
    };

    return { load: () => exported.ChestEntryFx, makeEntry };
}

type FxHandle = {
    readonly isPlaying: boolean;
    setReady(active: boolean): void;
    step(dt: number): void;
    dispose(): void;
};

/**
 * 按名字找节点：先看入口的直接子节点，再往下钻。
 *
 * 流光从第 150 批起被套进 `ChestFxSweepMask`（遮罩容器），不再是入口的直接子节点；
 * 递归找能让「顺序 / 尺寸 / active」这些断言不必关心层级深浅。
 */
function childNamed(entry: FakeEntry, name: string): FakeNode {
    const stack: FakeNode[] = [...entry.children];
    while (stack.length) {
        const node = stack.shift()!;
        if (node.name === name) return node;
        stack.push(...node.children);
    }
    assert.fail(`入口下应挂 ${name}（实得 ${entry.children.map((c) => c.name).join('/') || '空'}）`);
}

/** 入口的**直接**子节点（顺序即绘制顺序）。 */
const TOP_LAYERS = ['ChestFxHalo', 'ChestFxGlow', 'ChestFxSweepMask', 'ChestFxSparks'] as const;
/** 所有层（含遮罩容器里的流光），用于「全灭 / 全亮」这类开关断言。 */
const LAYERS = ['ChestFxHalo', 'ChestFxGlow', 'ChestFxSweepMask', 'ChestFxSweep', 'ChestFxSparks'] as const;

const ARENA_PREFAB = JSON.parse(
    readFileSync('assets/resources/ui/main/ArenaRoot.prefab', 'utf8'),
) as Array<Record<string, any>>;
const HUD_CHEST_FRAME_UUID = 'caf45666-de76-4987-a5c6-787a9faafe06@f9941';
const SOFT_GLOW_FRAME_UUID = 'a9298e0b-3cb0-4651-9577-e43fb8c35aa1@f9941';
const WHITE_FRAME_UUID = 'fbe1f245-51ca-46cb-a726-e3bda54f8dd6@f9941';

function prefabNode(name: string): Record<string, any> {
    const found = ARENA_PREFAB.find((item) => item.__type__ === 'cc.Node' && item._name === name);
    assert.ok(found, `ArenaRoot.prefab 缺少节点 ${name}`);
    return found!;
}

function prefabChildNames(node: Record<string, any>): string[] {
    return (node._children as Array<{ __id__: number }>).map((item) => String(ARENA_PREFAB[item.__id__]._name));
}

function prefabComponent(node: Record<string, any>, type: string): Record<string, any> | null {
    const refs = node._components as Array<{ __id__: number }>;
    return refs.map((item) => ARENA_PREFAB[item.__id__]).find((comp) => comp.__type__ === type) ?? null;
}

function prefabSize(node: Record<string, any>): { width: number; height: number } {
    const transform = prefabComponent(node, 'cc.UITransform');
    assert.ok(transform, `${String(node._name)} 缺少 UITransform`);
    const size = transform!._contentSize as { width: number; height: number };
    return { width: size.width, height: size.height };
}

test('★★视图：四层顺序「光环 → 本体发光 → 流光 → 星点」，且全继承入口 layer', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    entry.layer = 33554432;
    const fx = new Fx(entry);
    void fx;

    // 顺序即绘制顺序：光环垫底、箱体发光的轮廓再叠、流光扫过去、星点最后。
    assert.deepEqual(entry.children.map((child) => child.name), [...TOP_LAYERS],
        `四层顺序不对（实得 ${entry.children.map((c) => c.name).join('/')}）`);
    for (const child of entry.children) {
        assert.equal(child.layer, entry.layer, '自建节点要继承入口 layer（否则相机不渲染）');
        assert.ok(child.getComponent(UITransform), '自建节点必须带 UITransform（否则不参与 UI 合批）');
    }
    // 🔴 `Sprite.SizeMode.CUSTOM` 按**节点 contentSize** 画 ⇒ 发光层必须照抄入口的 100×83。
    // 留默认框会和箱子纵向错开，屏上看起来像「重影」—— 不报错，只能靠用例量。
    const glowTransform = childNamed(entry, 'ChestFxGlow').getComponent(UITransform)!;
    assert.equal(glowTransform.width, ENTRY_WIDTH, '发光层宽度要等于入口宽度');
    assert.equal(glowTransform.height, ENTRY_HEIGHT, '发光层高度要等于入口高度');
    // 光环那层的框不能比箱子还小（Graphics 的几何本身不看 contentSize，
    // 但框一旦小于可见范围，合批 / 裁剪就可能把光晕切掉一半）
    const haloTransform = childNamed(entry, 'ChestFxHalo').getComponent(UITransform)!;
    assert.ok(haloTransform.width >= ENTRY_HEIGHT,
        `光环框 ${haloTransform.width} 还没箱子高 ⇒ 光晕会被切`);
    // 流光的框至少要装得下「带宽 × 带高」
    const sweepTransform = childNamed(entry, 'ChestFxSweep').getComponent(UITransform)!;
    assert.ok(sweepTransform.height >= CHEST_ENTRY_FX.sweepHeight - 1e-6, '流光框装不下带子高度');
    assert.ok(sweepTransform.width >= CHEST_ENTRY_FX.sweepBands[0][0] - 1e-6, '流光框装不下最外层带子');
    // 全部四层均为 Sprite 驱动（零 Graphics）
    assert.ok(childNamed(entry, 'ChestFxHalo').sprite, '光环应为柔光 Sprite');
    assert.equal(childNamed(entry, 'ChestFxHalo').gfx, null);
    assert.equal(childNamed(entry, 'ChestFxSweep').children.length, CHEST_ENTRY_FX.sweepBands.length, '流光三层为子节点 Sprite');
    assert.equal(childNamed(entry, 'ChestFxSweep').gfx, null);
    assert.equal(childNamed(entry, 'ChestFxSparks').children.length, CHEST_ENTRY_FX.sparkCount, '星点为 6 颗池化 Sprite');
    assert.equal(childNamed(entry, 'ChestFxSparks').gfx, null);
    assert.ok(childNamed(entry, 'ChestFxGlow').sprite, '本体发光要复制 `hud_chest`，不是再画一层圆');
    const glow = childNamed(entry, 'ChestFxGlow').sprite!;
    assert.equal(glow.spriteFrame?.name, 'hud_chest', '发光层必须用入口那张图（换图只有一处要跟）');
    assert.equal(glow.sizeMode, Sprite.SizeMode.CUSTOM);
    assert.equal(glow.type, Sprite.Type.SIMPLE);
    assert.equal(glow.trim, false, 'trim 开着会把轮廓裁掉，加色层就和箱子对不上');
    // 流光倾角烘在节点上（不是每帧改）
    assert.equal(childNamed(entry, 'ChestFxSweep').angle, CHEST_ENTRY_FX.sweepAngleDeg);
});

test('★★视图：起播前全灭，起播后四层同时可见，停播又全灭（幂等）', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);

    assert.equal(fx.isPlaying, false);
    for (const name of LAYERS) {
        assert.equal(childNamed(entry, name).active, false, `还没起播时 ${name} 不该可见`);
    }

    fx.setReady(true);
    assert.equal(fx.isPlaying, true);
    // 光环 / 本体发光 / 星点 起播即露；流光第 0 拍是「淡入起点」，`alphaRatio = 0` ⇒ 正该整层收起，
    // 扫进可见段才亮（否则起手会在箱外凭空亮一条）。
    for (const name of ['ChestFxHalo', 'ChestFxGlow', 'ChestFxSparks'] as const) {
        assert.ok(childNamed(entry, name).active, `起播后 ${name} 必须可见`);
    }
    assert.equal(childNamed(entry, 'ChestFxSweep').active, false, '流光的第 0 拍不该可见');
    fx.step(0.05);
    assert.ok(childNamed(entry, 'ChestFxSweep').active, '扫进淡入段后流光要出来');
    // 重复调不重置相位（否则队列每秒刷新一次会一直在开头闪）
    fx.step(0.6);
    const sweepBefore = childNamed(entry, 'ChestFxSweep').position.x;
    fx.setReady(true);
    assert.equal(childNamed(entry, 'ChestFxSweep').position.x, sweepBefore, '重复 setReady(true) 不许把相位归零');

    fx.setReady(false);
    assert.equal(fx.isPlaying, false);
    for (const name of LAYERS) {
        assert.equal(childNamed(entry, name).active, false, `停播后 ${name} 要收起来（不跑绘制）`);
    }
    // 复位后再起播，从 0 号相位重新开始
    fx.setReady(true);
    fx.step(0.0001);
    assert.ok(Math.abs(childNamed(entry, 'ChestFxSweep').position.x + CHEST_ENTRY_FX.sweepTravelPx / 2) < 1,
        '重新起播要从行程起点开始（接着上一段会在箱子上闪一下）');
});

test('★★视图：光环走柔光 Sprite，逐帧只改缩放（零 Graphics 重绘）', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    fx.setReady(true);

    const halo = childNamed(entry, 'ChestFxHalo');
    assert.ok(halo.sprite, '光环使用柔光 Sprite');
    assert.equal(halo.sprite?.spriteFrame?.name, 'prim_soft_glow');
    const haloTf = halo.getComponent(UITransform)!;
    assert.equal(haloTf.width, CHEST_ENTRY_FX.haloRings[0][0] * 2);

    const seen = new Set<string>();
    for (let step = 1; step <= 24; step += 1) {
        fx.step(0.1);
        assert.ok(halo.scale.x >= CHEST_ENTRY_FX.haloScaleMin - 1e-6
            && halo.scale.x <= CHEST_ENTRY_FX.haloScaleMax + 1e-6,
            `光环缩放 ${halo.scale.x} 越界`);
        seen.add(halo.scale.x.toFixed(3));
    }
    assert.ok(seen.size >= 8, `24 拍只走了 ${seen.size} 档缩放 ⇒ 呼吸几乎没动`);
});

test('★★视图：箱体发光是「复制图 + 加色」，亮度在区间内呼吸、缩放也跟着轻微变', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    fx.setReady(true);

    const glow = childNamed(entry, 'ChestFxGlow');
    const sprite = glow.sprite!;
    let minAlpha = 255;
    let maxAlpha = 0;
    let minScale = Number.POSITIVE_INFINITY;
    let maxScale = 0;
    for (let step = 0; step <= 60; step += 1) {
        fx.step(0.05);
        const alpha = sprite.color.a;
        assert.ok(alpha >= CHEST_ENTRY_FX.bodyAlphaMin && alpha <= CHEST_ENTRY_FX.bodyAlphaMax,
            `箱体发光 alpha ${alpha} 越界（暗淡看不见 / 亮到糊成一片）`);
        minAlpha = Math.min(minAlpha, alpha);
        maxAlpha = Math.max(maxAlpha, alpha);
        minScale = Math.min(minScale, glow.scale.x);
        maxScale = Math.max(maxScale, glow.scale.x);
    }
    assert.ok(maxAlpha - minAlpha > 60, `亮度只变化了 ${maxAlpha - minAlpha}，屏上读不出呼吸`);
    assert.ok(Math.abs(minAlpha - CHEST_ENTRY_FX.bodyAlphaMin) < 4, '呼吸谷值要能压到下限');
    assert.ok(Math.abs(maxAlpha - CHEST_ENTRY_FX.bodyAlphaMax) < 4, '呼吸峰值要能到上限');
    assert.ok(maxScale > minScale, '缩放要跟着呼吸轻微起伏（1 → 1.04，不是死板地只改颜色）');
    assert.ok(maxScale <= CHEST_ENTRY_FX.bodyScaleMax + 1e-6);
    // 颜色是暖金，且 alpha 之外三通道不许被呼吸改动
    assert.equal(sprite.color.r, CHEST_ENTRY_FX.rgb[0]);
    assert.equal(sprite.color.b, CHEST_ENTRY_FX.rgb[2]);
});

test('★★视图：没挂箱子图时不启用发光层与遮罩（预制节点仍在，其余三层照常）', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(false);
    const fx = new Fx(entry);
    fx.setReady(true);
    assert.deepEqual(entry.children.map((child) => child.name), [...TOP_LAYERS],
        '预制体四层仍在，只是发光层与遮罩不启用');
    const glowNode = childNamed(entry, 'ChestFxGlow');
    assert.equal(glowNode.active, false, '没有 spriteFrame ⇒ 发光层保持收起（别显示空图或错图）');
    assert.equal(glowNode.sprite?.enabled, false, '发光层 Sprite 同步停用');
    const maskNode = childNamed(entry, 'ChestFxSweepMask');
    const mask = maskNode.getComponent(Mask)!;
    assert.equal(mask.enabled, false,
        '没有箱子图就别启用遮罩 —— 拿一张假图裁会啃掉箱子一条边，比光带溢出更难查');
    assert.equal(maskNode.sprite?.enabled, false,
        '遮罩模板 Sprite 同步停用（否则遮罩停用后它会当普通 Sprite 多渲染一份箱子）');
    assert.equal(childNamed(entry, 'ChestFxSweep').children.length, CHEST_ENTRY_FX.sweepBands.length, '流光本体照常挂载');
    fx.step(0.4);
    assert.ok(childNamed(entry, 'ChestFxSparks').children.some((n) => n.active), '星点仍要照常亮');
    fx.dispose();
});

test('★★视图：流光 = 三层纯白 Sprite 竖条（宽→窄、弱→强），逐帧只挪 x 与 UIOpacity，歇期整层收起', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    fx.setReady(true);

    const sweep = childNamed(entry, 'ChestFxSweep');
    const bands = sweep.children;
    assert.equal(bands.length, CHEST_ENTRY_FX.sweepBands.length, 'Flow 带必须是三层（柔边靠叠）');
    const widths = bands.map((node) => node.getComponent(UITransform)!.width);
    const alphas = bands.map((node) => node.sprite!.color.a);
    for (let index = 1; index < widths.length; index += 1) {
        assert.ok(widths[index] < widths[index - 1], '由外到内要越来越窄');
        assert.ok(alphas[index] > alphas[index - 1], '由外到内要越来越亮');
    }
    for (const band of bands) {
        assert.equal(band.getComponent(UITransform)!.height, CHEST_ENTRY_FX.sweepHeight, '带子高度固定（倾角在节点上）');
        assert.equal(band.position.x, 0, '带子以节点 x=0 为中心');
    }

    // 扫动中：节点 x 从 −travel/2 走到 +travel/2
    const start = sweep.position.x;
    assert.ok(Math.abs(start + CHEST_ENTRY_FX.sweepTravelPx / 2) < 1e-6, '起手在行程左端外');
    const middleAt = CHEST_ENTRY_FX.sweepPeriod * CHEST_ENTRY_FX.sweepBandRatio * 0.5;
    fx.step(middleAt);
    assert.equal(childNamed(entry, 'ChestFxSweep').active, true, '扫动中必须可见');
    const middle = childNamed(entry, 'ChestFxSweep');
    assert.ok(Math.abs(middle.position.x) < 1e-6, `半程应扫到正中（实得 ${middle.position.x}）`);
    assert.equal(middle.opacity!.opacity, 255, '半程满亮');

    // 歇段：整层 active=false（不收遮罩容器）
    const restAt = CHEST_ENTRY_FX.sweepPeriod
        * (CHEST_ENTRY_FX.sweepBandRatio + (1 - CHEST_ENTRY_FX.sweepBandRatio) * 0.5);
    fx.step(restAt - middleAt);
    assert.equal(childNamed(entry, 'ChestFxSweep').active, false, '歇段整层收起');
    assert.equal(childNamed(entry, 'ChestFxSweepMask').active, true, '歇段不许把遮罩容器一起收（会反复重建 stencil）');
});

// ============================================================
// 第 150 批：刷光只刷「有像素的地方」
// ============================================================

/**
 * 用户 2026-12-08（第 150 批，附主城截图，蓝圈圈出宝箱）：
 *   > 战斗的宝箱的刷光应该只在有像素的地方刷，透明的地方不会刷。
 *
 * 截图里那条白光是一根**完整的光柱**，从箱子顶上一直伸到箱子外 —— 因为光带是 `Graphics`
 * 画的矩形，它不知道箱子长什么样。修法是给流光套 `Mask`（`SPRITE_STENCIL`），模板取箱子本身。
 */
test('★★裁切：遮罩类型必须是 SPRITE_STENCIL，模板就是箱子那张 hud_chest', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    void fx;

    const maskNode = childNamed(entry, 'ChestFxSweepMask');
    const mask = maskNode.getComponent(Mask) as Mask | null;
    assert.ok(mask, '流光的容器上必须挂 `Mask`（否则光带照样画到箱子外的透明区）');
    assert.equal(mask!.type, Mask.Type.SPRITE_STENCIL,
        '`GRAPHICS_RECT` 是矩形遮罩：箱子的圆角 / 缺口外的空白仍会被刷亮，等于没裁');
    assert.equal(mask!.inverted, false, '反向遮罩会变成「只刷箱子外面」，正好搞反');
    // 模板 Sprite：`Mask` 会接管它的 `stencilStage`，只写 stencil 不写颜色 ⇒ 屏上不会多一份箱子
    assert.equal(maskNode.sprite?.spriteFrame?.name, 'hud_chest', '模板必须跟箱子同一张图（换图只有一处要跟）');
    assert.equal(maskNode.sprite?.sizeMode, Sprite.SizeMode.CUSTOM, '`CUSTOM` 才会按 contentSize 画模板');
    assert.equal(maskNode.sprite?.trim, false, '`trim` 开着模板会比箱子小一圈，边缘留一圈刷不到');
    const maskTransform = maskNode.getComponent(UITransform)!;
    assert.equal(maskTransform.width, ENTRY_WIDTH, '遮罩框宽度必须等于入口宽度（错位会啃掉箱子一条边）');
    assert.equal(maskTransform.height, ENTRY_HEIGHT, '遮罩框高度必须等于入口高度');

    // 阈值：箱子是硬边图（77% 像素 alpha > 240、中间档仅 3.6%），阈值抬高只会削掉边缘软像素
    assert.equal(mask!.alphaThreshold, CHEST_ENTRY_FX.sweepAlphaThreshold);
    assert.ok(mask!.alphaThreshold > 0 && mask!.alphaThreshold <= 0.2,
        `alphaThreshold=${mask!.alphaThreshold} 太激进：会把箱子边缘半透明像素判成「没有像素」`);
});

test('★★预制体：ArenaRoot.prefab 的 ChestEntry 下预挂 14 个特效节点，结构与配置齐全', () => {
    const entry = prefabNode('ChestEntry');
    assert.deepEqual(prefabChildNames(entry), [...TOP_LAYERS], '四层顺序即绘制顺序');
    for (const ref of entry._children as Array<{ __id__: number }>) {
        const node = ARENA_PREFAB[ref.__id__];
        assert.equal(node._active, false, `${String(node._name)} 默认必须收起（等 setReady 起播）`);
        assert.equal(node._layer, UI_2D, '图层必须是 UI_2D');
        assert.ok(prefabComponent(node, 'cc.UITransform'), `${String(node._name)} 必须带 UITransform`);
    }

    assert.deepEqual(prefabSize(prefabNode('ChestFxHalo')), { width: 124, height: 124 }, '光环框 2 × 62');
    assert.deepEqual(prefabSize(prefabNode('ChestFxGlow')), { width: ENTRY_WIDTH, height: ENTRY_HEIGHT });
    assert.deepEqual(prefabSize(prefabNode('ChestFxSweepMask')), { width: ENTRY_WIDTH, height: ENTRY_HEIGHT });
    assert.deepEqual(prefabSize(prefabNode('ChestFxSweep')),
        { width: CHEST_ENTRY_FX.sweepBands[0][0], height: CHEST_ENTRY_FX.sweepHeight });
    assert.deepEqual(prefabSize(prefabNode('ChestFxSparks')), { width: ENTRY_WIDTH, height: ENTRY_HEIGHT });

    const halo = prefabNode('ChestFxHalo');
    const haloSprite = prefabComponent(halo, 'cc.Sprite');
    assert.equal(haloSprite!._spriteFrame.__uuid__, SOFT_GLOW_FRAME_UUID, '光环图必须是 prim_soft_glow');
    assert.equal(haloSprite!._isTrimmedMode, false);
    const glow = prefabNode('ChestFxGlow');
    const glowSprite = prefabComponent(glow, 'cc.Sprite');
    assert.equal(glowSprite!._spriteFrame.__uuid__, HUD_CHEST_FRAME_UUID, '发光层图必须是 hud_chest');
    assert.equal(glowSprite!._sizeMode, 0, 'CUSTOM 才按节点 contentSize 画');
    assert.equal(glowSprite!._isTrimmedMode, false, 'trim 开着轮廓会和箱子错位');

    const maskNode = prefabNode('ChestFxSweepMask');
    const mask = prefabComponent(maskNode, 'cc.Mask');
    assert.ok(mask, '遮罩容器必须预挂 cc.Mask');
    assert.equal(mask!._type, 3, '必须是 SPRITE_STENCIL');
    assert.equal(mask!._inverted, false, '反向遮罩会变成只刷箱子外面');
    assert.equal(mask!._alphaThreshold, CHEST_ENTRY_FX.sweepAlphaThreshold);
    const template = prefabComponent(maskNode, 'cc.Sprite');
    assert.equal(template!._spriteFrame.__uuid__, HUD_CHEST_FRAME_UUID, '遮罩模板必须跟箱子同一张图');
    assert.equal(template!._sizeMode, 0, 'CUSTOM 才按 contentSize 画模板');
    assert.equal(template!._isTrimmedMode, false, 'trim 开着模板会比箱子小一圈');

    const sweep = prefabNode('ChestFxSweep');
    assert.equal(sweep._active, false, '流光默认收起');
    assert.equal(sweep._euler.z, CHEST_ENTRY_FX.sweepAngleDeg, '流光倾角烘在预制体上');
    assert.ok(prefabComponent(sweep, 'cc.UIOpacity'), '流光节点必须带 UIOpacity');
    assert.deepEqual(prefabChildNames(sweep),
        CHEST_ENTRY_FX.sweepBands.map((_, index) => `ChestFxSweepBand_${index}`));
    for (let index = 0; index < CHEST_ENTRY_FX.sweepBands.length; index += 1) {
        const [bandWidth] = CHEST_ENTRY_FX.sweepBands[index];
        const band = prefabNode(`ChestFxSweepBand_${index}`);
        assert.equal(band._active, true, '光带自身保持激活，由父节点 ChestFxSweep 统一收放');
        assert.deepEqual(prefabSize(band), { width: bandWidth, height: CHEST_ENTRY_FX.sweepHeight });
        const bandSprite = prefabComponent(band, 'cc.Sprite');
        assert.equal(bandSprite!._spriteFrame.__uuid__, WHITE_FRAME_UUID, '光带必须用 white');
        assert.equal(bandSprite!._sizeMode, 0);
    }

    const sparks = prefabNode('ChestFxSparks');
    assert.deepEqual(sparks._children.length, CHEST_ENTRY_FX.sparkCount, '星点为 6 颗池化 Sprite');
    const sparkDiameter = CHEST_ENTRY_FX.sparkRadiusPx * 3.2;
    for (let index = 0; index < CHEST_ENTRY_FX.sparkCount; index += 1) {
        const spark = prefabNode(`ChestFxSpark_${index}`);
        assert.equal(spark._active, false, '星点默认全收');
        assert.equal(spark._layer, UI_2D);
        const sparkSize = prefabSize(spark);
        assert.ok(Math.abs(sparkSize.width - sparkDiameter) < 1e-6, `星点宽度应为 ${sparkDiameter}`);
        assert.ok(Math.abs(sparkSize.height - sparkDiameter) < 1e-6, `星点高度应为 ${sparkDiameter}`);
        const sparkSprite = prefabComponent(spark, 'cc.Sprite');
        assert.equal(sparkSprite!._spriteFrame.__uuid__, SOFT_GLOW_FRAME_UUID);
        assert.equal(sparkSprite!._isTrimmedMode, false);
    }
});

test('★★裁切：被裁的是流光，不能连带别的层（遮罩只许有流光一个子节点）', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    void fx;

    const maskNode = childNamed(entry, 'ChestFxSweepMask');
    assert.deepEqual(maskNode.children.map((child) => child.name), ['ChestFxSweep'],
        '遮罩会罩住**整棵子树**：光环 / 星点一旦挂进来就会被箱子轮廓裁掉');
    // 反过来：流光必须真的在遮罩里（挂在入口下面就直接不裁了，屏上还是光柱）
    assert.equal(childNamed(entry, 'ChestFxSweep').parent, maskNode, '流光必须是遮罩容器的子节点');
    assert.equal(maskNode.parent, entry, '遮罩容器挂在入口的直接子节点上（图层顺序不变）');
    // 倾角仍在流光自己身上：遮罩保持正立，斜带被箱子轮廓裁
    assert.equal(childNamed(entry, 'ChestFxSweep').angle, CHEST_ENTRY_FX.sweepAngleDeg);
    assert.equal(maskNode.angle, 0, '遮罩容器不许跟着倾斜（否则裁出来的轮廓是歪的）');
});

test('★★视图：星点围入口三列两行起手，6 颗池化 Sprite 逐帧只写位姿与颜色', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    fx.setReady(true);

    const sparksRoot = childNamed(entry, 'ChestFxSparks');
    assert.equal(sparksRoot.children.length, CHEST_ENTRY_FX.sparkCount, '固定池化 6 颗星点 Sprite');
    let maxRise = 0;
    for (let step = 0; step <= 40; step += 1) {
        fx.step(CHEST_ENTRY_FX.sparkPeriod / 40);
        const activeSparks = sparksRoot.children.filter((n) => n.active);
        assert.ok(activeSparks.length <= CHEST_ENTRY_FX.sparkCount);
        for (const spark of activeSparks) {
            const alpha = spark.sprite!.color.a;
            assert.ok(alpha > 0 && alpha <= CHEST_ENTRY_FX.sparkAlphaMax + 1e-6);
            assert.ok(spark.scale.x >= 0.6 - 1e-6 && spark.scale.x <= 1.1 + 1e-6);
            assert.ok(Math.abs(spark.position.x) <= HALF_WIDTH * 0.82 + CHEST_ENTRY_FX.sparkDriftPx + 1e-6,
                `星点跑到箱子外面了（x=${spark.position.x}）`);
            assert.ok(spark.position.y <= HALF_HEIGHT * 0.12 + CHEST_ENTRY_FX.sparkRisePx + 1e-6,
                `星点飘太高（y=${spark.position.y}）`);
            maxRise = Math.max(maxRise, spark.position.y);
        }
    }
    assert.ok(maxRise > HALF_HEIGHT * 0.12 + CHEST_ENTRY_FX.sparkRisePx * 0.5,
        '整段没有一颗飘起来 ⇒ 星点根本没在动');
});

test('★视图：入口不可见（引导 / 弹窗遮罩 / 切页）时停表也停画，回来接着原相位', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    fx.setReady(true);
    fx.step(0.4);

    entry.activeInHierarchy = false;
    const sweepNode = childNamed(entry, 'ChestFxSweep');
    const spark0 = childNamed(entry, 'ChestFxSparks').children[0];
    const positionBefore = sweepNode.position.x;
    const sparkYBefore = spark0.position.y;
    fx.step(0.4);
    assert.equal(sweepNode.position.x, positionBefore, '入口不可见时不该再挪流光');
    assert.equal(spark0.position.y, sparkYBefore, '入口不可见时不该再动星点');

    entry.activeInHierarchy = true;
    fx.step(0.05);
    assert.notEqual(spark0.position.y, sparkYBefore, '重新可见后要接着动');
    assert.notEqual(childNamed(entry, 'ChestFxSweep').position.x, -CHEST_ENTRY_FX.sweepTravelPx / 2);
});

test('★视图：根节点被销毁 / dispose 之后一律不写（不往已释放节点上写）', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    fx.setReady(true);
    fx.step(0.3);

    fx.dispose();
    assert.equal(fx.isPlaying, false, 'dispose 后状态要是「停」');
    const spark0 = childNamed(entry, 'ChestFxSparks').children[0];
    const yBefore = spark0.position.y;
    fx.step(0.5);
    fx.setReady(true);
    assert.equal(fx.isPlaying, false, 'dispose 后再 setReady 不许复活');
    assert.equal(spark0.position.y, yBefore, 'dispose 后不许再写');

    const sandbox2 = createSandbox();
    const Fx2 = sandbox2.load();
    const entry2 = sandbox2.makeEntry(true);
    const fx2 = new Fx2(entry2);
    fx2.setReady(true);
    entry2.isValid = false;
    const y2 = childNamed(entry2, 'ChestFxSparks').children[0].position.y;
    fx2.step(0.5);
    assert.equal(childNamed(entry2, 'ChestFxSparks').children[0].position.y, y2, '根节点已销毁 ⇒ 不许再写');
});

test('★视图：脏 dt 不许把时间轴推成 NaN（负数 / NaN / Infinity 全当 0）', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = sandbox.makeEntry(true);
    const fx = new Fx(entry);
    fx.setReady(true);
    for (const dt of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
        fx.step(dt);
        for (const spark of childNamed(entry, 'ChestFxSparks').children) {
            assert.ok(Number.isFinite(spark.position.x) && Number.isFinite(spark.position.y) && Number.isFinite(spark.scale.x),
                `dt=${dt} 把星点坐标算成了 NaN`);
        }
        assert.ok(Number.isFinite(childNamed(entry, 'ChestFxHalo').scale.x));
    }
});

// ============================================================
// 五、接线守卫
// ============================================================

test('★★接线：MainPage 与常驻摇晃共用一个判据、每帧推进、收起与销毁都收干净', () => {
    assert.match(PAGE_SRC, /import \{ ChestEntryFx \} from '\.\/ChestEntryFx';/);
    assert.match(PAGE_SRC, /this\.chestEntryFx\?\.step\(dt\);/, '每帧推进要挂在 `MainPage.update` 里（不用 tween）');
    assert.match(PAGE_SRC, /this\.chestEntryFx\?\.dispose\(\);/);
    assert.match(PAGE_SRC, /this\.applyChestEntryFx\(false\);/, '`onDisable` 要把特效收起来（留给下一场的是全灭）');

    // 🔴 唯一判据：特效只认「有东西可拿」。`chestEntryIdleShakeHinted` 在页面里只许出现一次。
    const gateUses = (PAGE_SRC.match(/chestEntryIdleShakeHinted\s*\(/g) ?? []).length;
    assert.equal(gateUses, 1,
        `页面里调了 ${gateUses} 次判据 —— 各判一次会在「只剩可解锁」时半边亮半边停`);
    // 第 169 批：摇晃多一条「空槽 ≥ 2」的触发，所以起停仍在一处分发，但两路判据分开：
    // 金光只吃 `hinted`（`Ready`），摇晃吃 `shakeHinted`（`Ready` 或空槽 ≥ 2）。
    const at = PAGE_SRC.indexOf('private renderChests(data: readonly IChestSlotData[]): void {');
    assert.ok(at > 0, '`renderChests` 要能定位');
    const body = PAGE_SRC.slice(at, PAGE_SRC.indexOf('\n    }', at));
    assert.match(body, /const hinted = chestEntryIdleShakeHinted\(data\);/);
    assert.match(body, /const shakeHinted = hinted \|\| chestEntryEmptySlotsHinted\(data\);/);
    assert.match(body, /this\.applyChestIdleShake\(shakeHinted\);/);
    assert.match(body, /this\.applyChestEntryFx\(hinted\);/,
        '起停必须在 `renderChests` 一处分发；金光不许跟着空槽位一起亮');
    assert.doesNotMatch(body, /this\.applyChestEntryFx\(shakeHinted\);/,
        '空槽 ≥ 2 只催摇晃：队列全空时没有可拿的东西，金光会一直闪');

    // 只建一次：重复刷新不许往入口上叠第二套四层
    const apply = PAGE_SRC.slice(PAGE_SRC.indexOf('private applyChestEntryFx'), PAGE_SRC.indexOf('private applyChestEntryFx') + 700);
    assert.match(apply, /if \(this\.chestEntryFx\) \{/, '已建过 ⇒ 只切开关');
    assert.match(apply, /if \(!active\) return;/, '没起播时不许建节点（入口可能整颗是隐藏的）');
});

test('★★守卫：特效里不许用 tween / schedule，也不许碰根节点的 position·scale·angle', () => {
    // 头注释里本来就写着「不用 cc.tween」——检查前先把注释剥掉，否则守卫会被自己的说明绊倒。
    const code = FX_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /\btween\b|Tween\./, '主城页每局重建，tween 会写已回收的节点');
    assert.doesNotMatch(code, /schedule\(|scheduleOnce\(/, '时间轴只按 `elapsed` 采样，不要自带调度');
    // 🔴 三条动画通道互不覆盖：根节点的 position / scale / angle 归摇晃与 HUD 入场，
    //    这里一旦写一次，屏上就是「箱子抖一下又弹回去」。
    assert.doesNotMatch(code, /this\.root\.(setPosition|setScale|setRotation|angle)/,
        '特效只许写子节点，根节点的 transform 归常驻摇晃 / 入场 / 落地三条通道');
    assert.doesNotMatch(code, /\.tween|Tween\.stopAllByTarget/);
    // 颜色实例逐帧复用（走 ChestEntryTheme.createChestEntryInk，零裸 new Color、零 Graphics）
    assert.doesNotMatch(code, /\bGraphics\b/, 'ChestEntryFx 已全量迁 Sprite，不得重新引入 Graphics');
    assert.doesNotMatch(code, /new Color\(/, '颜色复用走 createChestEntryInk，不裸建 Color');
    // 节点与组件全部预挂在 ArenaRoot.prefab，运行时只绑定、不再造节点
    assert.doesNotMatch(code, /\bnew Node\(/, '运行时不许 new Node（节点全部预挂在 ArenaRoot.prefab）');
    assert.doesNotMatch(code, /\.addComponent\(/, '运行时不许 addComponent（组件全部预挂在 ArenaRoot.prefab）');
    assert.doesNotMatch(code, /insertChild\(/, '运行时不许插节点');
});
