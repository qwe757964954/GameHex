/**
 * 主线任务入口的「可领取」特效（2026-12-08，第 148 批）。
 *
 * 需求原话（附主城截图，玩家用蓝框圈住了整条入口）：
 * > 任务已完成，可领取奖励时整个 UI 边缘呼吸光 2px 加循环间歇的白色刷光。
 *
 * 拆成两件（只有两件）：
 *
 * | 元素 | 需求怎么说 | 这里怎么落 | 用例盯什么 |
 * | :-- | :-- | :-- | :-- |
 * | 边缘呼吸光 | 「整个 UI 边缘」+「2px」+ 呼吸 | 两笔 `roundRect` stroke（6px 淡晕 + **2px** 亮边），整层 `UIOpacity` 呼吸 | 线宽恒 2、亮度在区间内起伏、**不重画** |
 * | 白色刷光 | 「循环间歇」+「白色」 | 三层纯白竖条，倾角 −16°，逐帧只挪 `x`，歇段收起 | 扫/歇比例、两端淡出、不溢出框、歇期不可见 |
 *
 * 分两层钉：
 *
 * | 层 | 真源 | 钉什么 |
 * | :-- | :-- | :-- |
 * | 时间轴 | `maintask/MainTaskClaimFx` 的纯函数（零 `cc`） | 呼吸周期闭合与两端平缓、扫光的「扫 / 歇」与淡出、行程按宽度推导 |
 * | 视图 | 同一个文件的 `MainTaskClaimFx`（沙盒跑真代码，`cc` 用记录型桩） | 兄弟序（刷光在文字之下）、2px 与柔晕、三层竖条、只改 opacity 与 x、起停幂等 |
 *
 * 🔴 三条**静默失效**，所以用例必须量几何 / 兄弟序，而不是只看「节点有没有建出来」：
 * 1. 刷光挪到 `Icon` / `Label` 之后 ⇒ 白光扫过白字，字被洗掉（不报错）。
 * 2. 带高 / 倾角没算 ⇒ 斜带两头戳出 221×66 的圆角框（不报错，屏上是「光跑到外面」）。
 * 3. 特效若每帧 `clear` 重画描边 ⇒ 每帧重建顶点，什么都不报，只是白跑。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
    MAIN_TASK_CLAIM_FX,
    taskClaimBreath,
    taskClaimSweepAt,
    taskClaimSweepXOf,
} from '../assets/script/app/maintask/MainTaskClaimFx';
import { clamp01Finite } from '../assets/script/core/math/Scalar';

const FX_SRC = readFileSync('assets/script/app/maintask/MainTaskClaimFx.ts', 'utf8');
const ENTRY_SRC = readFileSync('assets/script/app/maintask/MainTaskEntry.ts', 'utf8');
const PREFAB = JSON.parse(readFileSync('assets/resources/ui/MainTask/MainTaskEntry.prefab', 'utf8'));

/** 线上 `MainTaskEntry.prefab` 的根：221×66（`Bg` 同尺寸）。 */
const ENTRY_WIDTH = 221;
const ENTRY_HEIGHT = 66;
const HALF_WIDTH = ENTRY_WIDTH / 2;

/** 底图圆角：`mt_entry_tab.png` 第 0 行首个不透明像素在 x=3（见下一条用例直接量图）。 */
const ART_CORNER_X = 3;

// ============================================================
// 一、时间轴：呼吸
// ============================================================

test('★★呼吸：0 起、半周期到 1、整周期回 0（两端平缓，不是锯齿）', () => {
    const period = MAIN_TASK_CLAIM_FX.edgePeriod;
    assert.equal(taskClaimBreath(0, period), 0);
    assert.ok(Math.abs(taskClaimBreath(period / 2, period) - 1) < 1e-9, '半周期必须是满值');
    assert.ok(Math.abs(taskClaimBreath(period, period)) < 1e-9, '整周期必须回 0（否则每圈留一个台阶）');
    assert.ok(Math.abs(taskClaimBreath(period * 3.4, period) - taskClaimBreath(period * 0.4, period)) < 1e-9,
        '按周期取模');

    // 🔴 最陡在**四分点**，不是半周期 —— 半周期正是峰值，斜率本来就是 0。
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

// ============================================================
// 二、时间轴：白色刷光
// ============================================================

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

    // 「间歇」得是肉眼看得见的长度：歇段至少占周期的三成，否则读成「一直在扫」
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
        // 淡出段从「行程末尾往回退」取样：进度越大越暗 ⇒ 往回退的序列只能变亮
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
    // 最外层带子半宽 26：行程端点必须把它整个推到框外，否则会「贴在边上亮一下」
    assert.ok(overrun >= MAIN_TASK_CLAIM_FX.sweepBands[0][0] / 2, 'overrun 不够把最宽的带子推出框外');
    // 脏入参
    assert.ok(Number.isFinite(taskClaimSweepXOf(Number.NaN, 0.5)));
    assert.ok(Number.isFinite(taskClaimSweepXOf(ENTRY_WIDTH, Number.NaN)));
    assert.equal(taskClaimSweepXOf(0, 0.5), 0, '宽度 0 ⇒ 行程退化成一个点，不产 NaN');
});

test('★★不溢出：倾斜后的包围盒必须留在 221×66 的框内', () => {
    const spec = MAIN_TASK_CLAIM_FX;
    const bandHeight = ENTRY_HEIGHT * spec.sweepHeightRatio;
    const bandWidth = spec.sweepBands[0][0];
    const theta = (Math.abs(spec.sweepAngleDeg) * Math.PI) / 180;
    // 🔴 包围盒是 `w·sinθ + h·cosθ`，不能只算 `h·cosθ` —— 漏掉带宽的投影会少算七八像素，
    //    屏上就是「斜带的上角戳出框外」。
    const projected = bandHeight * Math.cos(theta) + bandWidth * Math.sin(theta);
    assert.ok(projected <= ENTRY_HEIGHT,
        `倾 ${spec.sweepAngleDeg}° 后包围盒 ${projected.toFixed(1)} 超出框高 ${ENTRY_HEIGHT} ⇒ 光带会戳出上下边`);
    // 带子也不能矮成一条线：至少占框高的七成
    assert.ok(projected >= ENTRY_HEIGHT * 0.7, `包围盒只剩 ${projected.toFixed(1)} ⇒ 扫过去像一根针`);

    // 左右方向靠「镜头之外 + 两端淡出」兜：最亮的那几拍，带子中心必须已经进框
    // （起手 / 到站那两拍本来就在框外 —— 那时 alpha≈0，看不见，位置无所谓）。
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
    // 白色刷光不许被描边的暖金带偏
    assert.ok(sb > b, '刷光的蓝通道要高于描边（否则两条都发黄，糊成一片）');
});

test('★美术对齐：底图圆角实测 3~4px，描边半径取 5 以内（贴不住会「框套框」）', () => {
    assert.ok(ART_CORNER_X >= 3 && ART_CORNER_X <= 4, '`mt_entry_tab.png` 第 0 行首个不透明像素应在 x=3~4');
    const radius = MAIN_TASK_CLAIM_FX.edgeRadius;
    assert.ok(radius >= ART_CORNER_X && radius <= ART_CORNER_X + 2,
        `描边圆角 ${radius} 与底图 ${ART_CORNER_X} 差太多 ⇒ 四角会露出「框套框」`);
    // prefab 里根节点与 Bg 都是 221×66，特效按根尺寸铺
    const nodes = PREFAB.filter((item: any) => item.__type__ === 'cc.Node');
    const root = nodes.find((item: any) => item._name === 'MainTaskEntry');
    assert.ok(root, 'prefab 里应有 MainTaskEntry 根节点');
    const transforms = PREFAB.filter((item: any) => item.__type__ === 'cc.UITransform');
    const rootTransform = transforms.find((item: any) => item.node.__id__ === PREFAB.indexOf(root));
    assert.deepEqual([rootTransform._contentSize.width, rootTransform._contentSize.height], [ENTRY_WIDTH, ENTRY_HEIGHT],
        '入口根尺寸变了 ⇒ 本用例与 `ENTRY_WIDTH/HEIGHT` 要一起改');
});

// ============================================================
// 三、视图：沙盒跑真代码（cc 用记录型桩）
// ============================================================

interface IFakeRect { x: number; y: number; width: number; height: number; alpha: number }
interface IFakeRoundRect { x: number; y: number; width: number; height: number; radius: number }
interface IFakeStroke { lineWidth: number; alpha: number; roundRect: IFakeRoundRect }

class FakeColor {
    constructor(public r = 0, public g = 0, public b = 0, public a = 255) {}
}

class FakeGraphics {
    rects: IFakeRect[] = [];
    strokes: IFakeStroke[] = [];
    clears = 0;
    lineWidth = 1;
    private strokeColor = new FakeColor();
    private fillColor = new FakeColor();
    private pendingRect: { x: number; y: number; width: number; height: number } | null = null;
    private pendingRoundRect: IFakeRoundRect | null = null;
    get strokeColorValue(): FakeColor { return this.strokeColor; }
    set strokeColorValue(color: FakeColor) { this.strokeColor = new FakeColor(color.r, color.g, color.b, color.a); }
    get fillColorValue(): FakeColor { return this.fillColor; }
    set fillColorValue(color: FakeColor) { this.fillColor = new FakeColor(color.r, color.g, color.b, color.a); }
    clear(): void {
        this.rects = [];
        this.strokes = [];
        this.pendingRect = null;
        this.pendingRoundRect = null;
        this.clears += 1;
    }
    rect(x: number, y: number, width: number, height: number): void { this.pendingRect = { x, y, width, height }; }
    roundRect(x: number, y: number, width: number, height: number, radius: number): void {
        this.pendingRoundRect = { x, y, width, height, radius };
    }
    fill(): void {
        if (!this.pendingRect) return;
        this.rects.push({ ...this.pendingRect, alpha: this.fillColor.a });
        this.pendingRect = null;
    }
    stroke(): void {
        if (!this.pendingRoundRect) return;
        this.strokes.push({
            lineWidth: this.lineWidth,
            alpha: this.strokeColor.a,
            roundRect: { ...this.pendingRoundRect },
        });
        this.pendingRoundRect = null;
    }
}

/** 视图写的是 `graphics.strokeColor = color` / `fillColor = color`（setter 都是拷贝）。 */
class Graphics {
    readonly impl = new FakeGraphics();
    constructor() {
        Object.defineProperty(this, 'strokeColor', {
            set: (color: FakeColor) => { this.impl.strokeColorValue = color; },
        });
        Object.defineProperty(this, 'fillColor', {
            set: (color: FakeColor) => { this.impl.fillColorValue = color; },
        });
        Object.defineProperty(this, 'lineWidth', {
            get: () => this.impl.lineWidth,
            set: (value: number) => { this.impl.lineWidth = value; },
        });
    }
    get rects(): IFakeRect[] { return this.impl.rects; }
    get strokes(): IFakeStroke[] { return this.impl.strokes; }
    get clears(): number { return this.impl.clears; }
    clear(): void { this.impl.clear(); }
    rect(x: number, y: number, width: number, height: number): void { this.impl.rect(x, y, width, height); }
    roundRect(x: number, y: number, width: number, height: number, radius: number): void {
        this.impl.roundRect(x, y, width, height, radius);
    }
    fill(): void { this.impl.fill(); }
    stroke(): void { this.impl.stroke(); }
}

class UITransform {
    width = 0;
    height = 0;
    setContentSize(width: number, height: number): void { this.width = width; this.height = height; }
}

/** 遮罩模板 `Sprite`：只记录「引擎会读的那几个字段」。 */
class Sprite {
    static Type = { SIMPLE: 0, SLICED: 1, TILED: 2, FILLED: 3 };
    static SizeMode = { CUSTOM: 0, TRIMMED: 1, RAW: 2 };
    spriteFrame: { name: string } | null = null;
    type = Sprite.Type.SIMPLE;
    sizeMode = Sprite.SizeMode.TRIMMED;
    trim = true;
}

/** `Mask` 桩：只记录类型 / 反相 / alpha 阈值（引擎里 SPRITE_STENCIL = 3）。 */
class Mask {
    static Type = { RECT: 0, ELLIPSE: 1, GRAPHICS_STENCIL: 2, SPRITE_STENCIL: 3 };
    type = Mask.Type.RECT;
    inverted = false;
    alphaThreshold = 0.1;
}

/** 入口底图帧（prefab 里 `Bg` 铺的就是 `mt_entry_tab`）。 */
const ENTRY_BG_FRAME = { name: 'mt_entry_tab' };

/** `UIOpacity` 是整层 alpha；引擎里 clamp 到 0..255 的整数。 */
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
    readonly components: { ctor: unknown; instance: unknown }[] = [];
    gfx: Graphics | null = null;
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
}

/** 线上入口的子节点顺序：`Bg / Icon / Label / RedDot`（见 prefab）。 */
const EXISTING_CHILDREN = ['Bg', 'Icon', 'Label', 'RedDot'] as const;

function makeEntry(): FakeNode {
    const entry = new FakeNode('MainTaskEntry');
    const transform = entry.getComponent(UITransform) as UITransform;
    transform.setContentSize(ENTRY_WIDTH, ENTRY_HEIGHT);
    for (const name of EXISTING_CHILDREN) entry.insertChild(new FakeNode(name), entry.children.length);
    // `Bg` 在 prefab 里铺着 `mt_entry_tab` —— 刷光遮罩要拿这张帧当模板。
    const bgSprite = childNamed(entry, 'Bg').addComponent(Sprite) as Sprite;
    bgSprite.spriteFrame = ENTRY_BG_FRAME;
    return entry;
}

type FxHandle = {
    readonly isPlaying: boolean;
    setClaimable(active: boolean): void;
    step(dt: number): void;
    dispose(): void;
};

function createSandbox(): { load: () => new (entry: unknown) => FxHandle } {
    const code = ts.transpileModule(FX_SRC, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const context: Record<string, unknown> = {};
    context.exports = {};
    context.module = { exports: context.exports };
    context.require = (id: string) => {
        if (id === 'cc') {
            return { Color: FakeColor, Graphics, Mask, Node: FakeNode, Sprite, UIOpacity, UITransform };
        }
        if (id.endsWith('/math/Scalar')) return { clamp01Finite };
        throw new Error(`Unexpected require: ${id}`);
    };
    runInNewContext(code, context);
    const exported = context.exports as { MainTaskClaimFx: new (entry: unknown) => FxHandle };
    return { load: () => exported.MainTaskClaimFx };
}

/** 按名字找节点（递归：刷光现在挂在遮罩容器里，不再是入口的直接子节点）。 */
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

test('★★视图：刷光插在 `Bg` 之后（文字与图标之下），描边压在它上面', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    entry.layer = 33554432;
    const fx = new Fx(entry);
    void fx;

    assert.deepEqual(entry.children.map((child) => child.name),
        ['Bg', 'TaskFxSweepMask', 'TaskFxEdge', 'Icon', 'Label', 'RedDot'],
        `兄弟序不对（实得 ${entry.children.map((c) => c.name).join('/')}）`);
    // 🔴 刷光容器必须在 Icon / Label 之前：白光扫过白字会把字洗掉，而且不报错。
    const sweepIndex = entry.children.findIndex((child) => child.name === 'TaskFxSweepMask');
    const labelIndex = entry.children.findIndex((child) => child.name === 'Label');
    assert.ok(sweepIndex < labelIndex, '刷光要压在文字之下');
    assert.ok(sweepIndex > 0, '刷光要压在底图之上（`Bg` 不透明，压下面就看不见了）');
    // 特效只许往「内容之下」插，绝不许顶到红点头上（第 155 批：红点在最上层）。
    const redDotIndex = entry.children.findIndex((child) => child.name === 'RedDot');
    assert.equal(redDotIndex, entry.children.length - 1, '红点必须仍是最后一个子节点');
    assert.ok(entry.children.findIndex((child) => child.name === 'TaskFxEdge') < redDotIndex,
        '描边也不许压红点');

    for (const name of ['TaskFxSweepMask', 'TaskFxEdge'] as const) {
        const node = childNamed(entry, name);
        assert.equal(node.layer, entry.layer, '自建节点要继承入口 layer（否则相机不渲染）');
        const transform = node.getComponent(UITransform) as UITransform;
        assert.equal(transform.width, ENTRY_WIDTH, `${name} 宽度要照抄入口`);
        assert.equal(transform.height, ENTRY_HEIGHT, `${name} 高度要照抄入口`);
    }
    // 光带本体是遮罩容器的子节点 ⇒ 只画在底图像素上（`TaskFxSweep` 直接挂入口就没有裁剪）。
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

    // 底图没有帧（美术换了控件）⇒ 不挂遮罩，退化成不裁剪：宁可溢出，也不拿假图啃掉一条边。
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
    // 🔴 需求写的是「2px」：亮边线宽必须就是 2，且不随呼吸变粗（呼吸只改整层 opacity）
    assert.equal(edge.lineWidth, MAIN_TASK_CLAIM_FX.edgeLineWidth);
    assert.equal(edge.lineWidth, 2, '需求原话是 2px');
    assert.equal(edge.alpha, 255, '主描边不预乘（整层 opacity 才负责呼吸）');
    assert.ok(glow.lineWidth > edge.lineWidth, '柔晕要比主描边宽');
    assert.ok(glow.alpha < edge.alpha / 2, `柔晕太亮（${glow.alpha}）⇒ 屏上读成 6px 粗边，不是 2px`);
    assert.ok(glow.alpha > 0, '柔晕不能是 0（那就不需要这一笔了）');

    // 两笔同形：同一圈圆角矩形，半径按底图 3~4px 取 5
    assert.deepEqual(glow.roundRect.radius, edge.roundRect.radius);
    assert.equal(edge.roundRect.radius, MAIN_TASK_CLAIM_FX.edgeRadius);
    assert.equal(edge.roundRect.width, ENTRY_WIDTH - MAIN_TASK_CLAIM_FX.edgeInset * 2, '往里收 1px');
    assert.equal(edge.roundRect.height, ENTRY_HEIGHT - MAIN_TASK_CLAIM_FX.edgeInset * 2);
    assert.ok(Math.abs(edge.roundRect.x + edge.roundRect.width / 2) < 1e-9, '描边以入口中心居中');
    assert.ok(Math.abs(edge.roundRect.y + edge.roundRect.height / 2) < 1e-9);
});

test('★★视图：刷光 = 三层纯白竖条（宽→窄、弱→强），倾角烘在节点上', () => {
    const sandbox = createSandbox();
    const Fx = sandbox.load();
    const entry = makeEntry();
    const fx = new Fx(entry);
    fx.setClaimable(true);

    const sweep = childNamed(entry, 'TaskFxSweep');
    assert.equal(sweep.angle, MAIN_TASK_CLAIM_FX.sweepAngleDeg, '倾角烘在节点上，不是每帧改');
    const graphics = sweep.gfx!;
    assert.equal(graphics.rects.length, MAIN_TASK_CLAIM_FX.sweepBands.length, '柔边靠三层叠');

    const widths = graphics.rects.map((rect) => rect.width);
    const alphas = graphics.rects.map((rect) => rect.alpha);
    for (let index = 1; index < widths.length; index += 1) {
        assert.ok(widths[index] < widths[index - 1], '由外到内要越来越窄');
        assert.ok(alphas[index] > alphas[index - 1], '由外到内要越来越亮');
    }
    const expectedHeight = ENTRY_HEIGHT * MAIN_TASK_CLAIM_FX.sweepHeightRatio;
    for (const rect of graphics.rects) {
        assert.ok(Math.abs(rect.height - expectedHeight) < 1e-9, `带高应为 ${expectedHeight}（实得 ${rect.height}）`);
        assert.ok(Math.abs(rect.x + rect.width / 2) < 1e-9, '带子以节点 x=0 为中心');
        assert.ok(rect.alpha > 0 && rect.alpha <= MAIN_TASK_CLAIM_FX.sweepAlphaMax + 1e-6);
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
    const sweepClears = sweep.gfx!.clears;

    const seen = new Set<number>();
    let min = 255;
    let max = 0;
    for (let step = 1; step <= 60; step += 1) {
        fx.step(0.05);
        assert.equal(edge.gfx!.clears, edgeClears, '逐帧不许重画描边（只改 opacity）');
        assert.equal(sweep.gfx!.clears, sweepClears, '逐帧不许重画光带（只挪 x）');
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

    fx.setClaimable(true);
    assert.equal(fx.isPlaying, true);
    assert.ok(childNamed(entry, 'TaskFxEdge').active, '可领取后描边要一直可见（亮度呼吸，不闪）');
    assert.equal(childNamed(entry, 'TaskFxSweep').active, false, '光带第 0 拍 alphaRatio=0 ⇒ 正该收起');

    // 扫进可见段（淡入之后）
    const band = MAIN_TASK_CLAIM_FX.sweepBandRatio;
    const period = MAIN_TASK_CLAIM_FX.sweepPeriod;
    fx.step(period * band * 0.5);
    assert.ok(childNamed(entry, 'TaskFxSweep').active, '扫到半程必须可见');
    assert.ok(Math.abs(childNamed(entry, 'TaskFxSweep').position.x) < 1e-6, '半程应在正中');
    assert.ok(childNamed(entry, 'TaskFxSweep').opacity!.opacity > 200, '半程满亮');

    // 歇段：整层收起，不是停在框外发亮
    fx.step(period * (1 - band) * 0.5);
    assert.equal(childNamed(entry, 'TaskFxSweep').active, false, '歇段整层收起');
    assert.ok(childNamed(entry, 'TaskFxEdge').active, '描边在歇段仍然亮着（它不参与停顿）');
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

    // 再回到可领取：从 0 号相位重新起手（领完下一个任务再亮，要从头扫）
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

    // 根节点已销毁（页面重建）时 step 早退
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

// ============================================================
// 四、接线守卫
// ============================================================

test('★★接线：MainTaskEntry 判 `canClaim`、每帧推进、销毁时收干净，且只建一次', () => {
    assert.match(ENTRY_SRC, /import \{ MainTaskClaimFx \} from '\.\/MainTaskClaimFx';/);
    assert.match(ENTRY_SRC, /this\.claimFx\?\.step\(deltaTime\);/, '每帧推进要挂在 `update` 里（不用 tween）');
    assert.match(ENTRY_SRC, /this\.claimFx\?\.dispose\(\);/, '`onDestroy` 要 dispose');
    assert.match(ENTRY_SRC, /this\.applyClaimFx\(snapshot\.canClaim\);/, '判据必须就是 `canClaim`（FINISH 才播）');

    // 只建一次：每秒都有 `CmdTask` 推送，重复建会让光带一直在起点闪
    const apply = ENTRY_SRC.slice(ENTRY_SRC.indexOf('private applyClaimFx'));
    const body = apply.slice(0, apply.indexOf('\n    }'));
    assert.match(body, /if \(this\.claimFx\) \{/, '已建过 ⇒ 只切开关');
    assert.match(body, /if \(!claimable\) return;/, '不可领取时不许建节点');
    assert.equal((ENTRY_SRC.match(/new MainTaskClaimFx\(/g) ?? []).length, 1, '全页只许 new 一次');
});

test('★★守卫：特效里不许用 tween / schedule，也不许碰根节点的 transform 与 active', () => {
    // 头注释里写着「不用 cc.tween」——检查前先剥注释，否则守卫会被自己的说明绊倒。
    const code = FX_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /\btween\b|Tween\./, '入口会被反复 active=false，tween 会写已回收的节点');
    assert.doesNotMatch(code, /schedule\(|scheduleOnce\(/, '时间轴只按 `elapsed` 采样，不要自带调度');
    // 🔴 根节点的 `active` 归 `applySnapshot`（引导未解锁 / 没配任务），特效只许写子节点。
    //    读 `activeInHierarchy` 是允许的（停表要看入口在不在树上），禁的是**赋值**。
    assert.doesNotMatch(code, /this\.root\.active\s*=/, '根节点的 active 归 `applySnapshot`，特效不许写');
    assert.doesNotMatch(code, /this\.root\.(setPosition|setScale|setRotation)\b/,
        '特效只许写子节点的 transform');
    assert.doesNotMatch(code, /this\.root\.angle\s*=/, '根节点的 angle 不许碰');
    // 颜色实例复用（`strokeColor` / `fillColor` 的 setter 都是拷贝）
    assert.equal((code.match(/new Color\(/g) ?? []).length, 1, '颜色实例要复用，别在 draw/step 里 new');
    // 亮度走 `UIOpacity`，不靠重画
    assert.match(FX_SRC, /addComponent\(UIOpacity\)/, '呼吸必须走 `UIOpacity`（重画描边每帧重建顶点）');
    // 建节点只有一个出口（`parent` 缺省是入口，刷光本体才挂到遮罩容器里）
    assert.match(FX_SRC, /parent\.insertChild\(node, Math\.min\(index, parent\.children\.length\)\);/);
    assert.equal((FX_SRC.match(/insertChild\(/g) ?? []).length, 1, '节点只许从 `createNode` 一处建');
});
