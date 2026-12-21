/**
 * 地块**点击反馈**的时间轴（`docs/章节地图动画实现规格.md` §1 + §0.1）。
 *
 *   > 地块按压 `PressBounce`：scale `1 → 0.94 → 1.02 → 1`，0.18s
 *   > 绿色光圈：以点击点为圆心径向，0.3s 淡出
 *   > 蓝色圆环：`scale 0.4 → 1.4`、`alpha 1 → 0`，0.3s
 *
 * 为什么这几条要单测（而不是"点一下看看"）：
 *  · 三个关键倍率必须**精确**等于 0.94 / 1.02 / 1 —— 用正弦或弹簧拟合做不到，
 *    而且旧实现（`cc.Button` 的 `SCALE` 过渡，`zoomScale 1.2`）是**放大**，方向就错了；
 *  · 反馈必须「按下瞬间」就有（规格 §5 验收第一条：0.1s 内可见），
 *    所以按下后的第一帧就得离开 1（不能前摇）；
 *  · 越界要返回 `null`（= 已播完，视图复位成 1），不能返回「差不多是 1 的数」，
 *    否则节点会留着 0.9999 的缩放慢慢累积误差。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadTsModule, ccStub } from './helpers/cc-sandbox';
import {
    TERRITORY_TAP_GLOW_FROM,
    TERRITORY_TAP_GLOW_TO,
    TERRITORY_TAP_PRESS_DOWN,
    TERRITORY_TAP_PRESS_SECONDS,
    TERRITORY_TAP_PRESS_UP,
    TERRITORY_TAP_RING_FROM,
    TERRITORY_TAP_RING_SECONDS,
    TERRITORY_TAP_RING_TO,
    territoryTapGlowBands,
    territoryTapGlowFx,
    territoryTapPressScale,
    territoryTapRingFx,
} from '../assets/script/app/territory/view/TerritoryTapFeedbackCurve';

/** 按 1/240s 采样一个时长窗口（关键点能落在采样点上）。 */
function samples(seconds: number, step = 1 / 240): number[] {
    const out: number[] = [];
    for (let t = 0; t < seconds; t += step) out.push(Number(t.toFixed(6)));
    return out;
}

// ============================================================
// 常量口径
// ============================================================

test('常量与规格一致：0.18s / 0.94 / 1.02 / 0.3s', () => {
    assert.equal(TERRITORY_TAP_PRESS_SECONDS, 0.18);
    assert.equal(TERRITORY_TAP_PRESS_DOWN, 0.94);
    assert.equal(TERRITORY_TAP_PRESS_UP, 1.02);
    assert.equal(TERRITORY_TAP_RING_SECONDS, 0.3);
    assert.equal(TERRITORY_TAP_RING_FROM, 0.4);
    assert.equal(TERRITORY_TAP_RING_TO, 1.4);
});

// ============================================================
// 按压回弹
// ============================================================

test('按压：三段关键值精确等于 0.94 / 1.02 / 1', () => {
    const total = TERRITORY_TAP_PRESS_SECONDS;
    const atHinge = territoryTapPressScale(total * 0.35)!;
    assert.ok(Math.abs(atHinge - TERRITORY_TAP_PRESS_DOWN) < 1e-9, `0.35 处应压到 0.94，实测 ${atHinge}`);
    const atTop = territoryTapPressScale(total * 0.7)!;
    assert.ok(Math.abs(atTop - TERRITORY_TAP_PRESS_UP) < 1e-9, `0.7 处应弹到 1.02，实测 ${atTop}`);
    // 收尾（仍 < 总时长的那一帧）已经很接近 1
    const nearEnd = territoryTapPressScale(total * 0.999)!;
    assert.ok(Math.abs(nearEnd - 1) < 1e-3, `收尾应回到 1，实测 ${nearEnd}`);
});

test('按压：先压后弹（不是像 Button 那样直接放大）', () => {
    const total = TERRITORY_TAP_PRESS_SECONDS;
    assert.ok(territoryTapPressScale(total * 0.1)! < 1, '第一段必须小于 1（压下去）');
    assert.ok(territoryTapPressScale(total * 0.5)! > 1, '第二段必须大于 1（弹回来）');
});

test('按压：按下后立刻就有反馈（0.1s 内明显离开 1）', () => {
    const early = territoryTapPressScale(0.02)!;
    assert.ok(early < 0.995, `0.02s 时缩放 ${early} 应已明显下压`);
    assert.ok(early >= TERRITORY_TAP_PRESS_DOWN, '不该一次压过头');
});

test('按压：全程落在 [0.94, 1.02] 区间内（不抖出边界）', () => {
    for (const t of samples(TERRITORY_TAP_PRESS_SECONDS)) {
        const scale = territoryTapPressScale(t);
        assert.ok(scale !== null, `t=${t} 应仍在播`);
        assert.ok(scale! >= TERRITORY_TAP_PRESS_DOWN - 1e-9, `t=${t} 缩放 ${scale} 低于 0.94`);
        assert.ok(scale! <= TERRITORY_TAP_PRESS_UP + 1e-9, `t=${t} 缩放 ${scale} 高于 1.02`);
    }
});

test('按压：越界返回 null（视图据此复位，不靠"接近 1"）', () => {
    assert.equal(territoryTapPressScale(TERRITORY_TAP_PRESS_SECONDS), null);
    assert.equal(territoryTapPressScale(TERRITORY_TAP_PRESS_SECONDS + 0.5), null);
    assert.equal(territoryTapPressScale(-0.001), null);
    assert.equal(territoryTapPressScale(Number.NaN), null);
    assert.equal(territoryTapPressScale(Number.POSITIVE_INFINITY), null);
});

// ============================================================
// 绿色光圈
// ============================================================

test('绿光圈：半径从 10 扩到 62、不透明度 1 → 0', () => {
    const first = territoryTapGlowFx(0)!;
    assert.ok(Math.abs(first.radius - TERRITORY_TAP_GLOW_FROM) < 1e-9);
    assert.ok(Math.abs(first.alpha - 1) < 1e-9);
    const late = territoryTapGlowFx(TERRITORY_TAP_RING_SECONDS * 0.95)!;
    assert.ok(late.radius > first.radius, '半径必须扩散');
    assert.ok(late.alpha < 0.2, `末段应几乎透明，实测 ${late.alpha}`);
    assert.ok(late.radius <= TERRITORY_TAP_GLOW_TO + 1e-9);
});

test('绿光圈：半径单调不回缩、alpha 单调不回升', () => {
    let lastRadius = -1;
    let lastAlpha = 2;
    for (const t of samples(TERRITORY_TAP_RING_SECONDS)) {
        const fx = territoryTapGlowFx(t)!;
        assert.ok(fx.radius >= lastRadius - 1e-9, `t=${t} 半径回缩`);
        assert.ok(fx.alpha <= lastAlpha + 1e-9, `t=${t} 透明度回升`);
        lastRadius = fx.radius;
        lastAlpha = fx.alpha;
    }
});

test('绿光圈：越界 null', () => {
    assert.equal(territoryTapGlowFx(TERRITORY_TAP_RING_SECONDS), null);
    assert.equal(territoryTapGlowFx(-1), null);
    assert.equal(territoryTapGlowFx(Number.NaN), null);
});

// ============================================================
// 蓝色圆环
// ============================================================

test('蓝圆环：scale 0.4 → 1.4、alpha 1 → 0', () => {
    const first = territoryTapRingFx(0)!;
    assert.ok(Math.abs(first.scale - TERRITORY_TAP_RING_FROM) < 1e-9);
    assert.ok(Math.abs(first.alpha - 1) < 1e-9);
    const late = territoryTapRingFx(TERRITORY_TAP_RING_SECONDS * 0.95)!;
    assert.ok(late.scale > 1.3, `末段应扩到接近 1.4，实测 ${late.scale}`);
    assert.ok(late.alpha < 0.1, `末段应几乎透明，实测 ${late.alpha}`);
});

test('蓝圆环：与绿光圈同时开始、同时结束（两层一起读才像"点爆了"）', () => {
    for (const t of [0, 0.05, 0.15, 0.25, 0.299]) {
        assert.ok(territoryTapRingFx(t) !== null, `t=${t} 圆环应在播`);
        assert.ok(territoryTapGlowFx(t) !== null, `t=${t} 光圈应在播`);
    }
    assert.equal(territoryTapRingFx(TERRITORY_TAP_RING_SECONDS), null);
    assert.equal(territoryTapGlowFx(TERRITORY_TAP_RING_SECONDS), null);
});

test('蓝圆环：全程 scale / alpha 都在合法区间', () => {
    for (const t of samples(TERRITORY_TAP_RING_SECONDS)) {
        const fx = territoryTapRingFx(t)!;
        assert.ok(fx.scale >= TERRITORY_TAP_RING_FROM - 1e-9 && fx.scale <= TERRITORY_TAP_RING_TO + 1e-9, `t=${t} scale=${fx.scale}`);
        assert.ok(fx.alpha >= 0 && fx.alpha <= 1, `t=${t} alpha=${fx.alpha}`);
    }
});

test('蓝圆环：越界 null', () => {
    assert.equal(territoryTapRingFx(TERRITORY_TAP_RING_SECONDS), null);
    assert.equal(territoryTapRingFx(-0.01), null);
    assert.equal(territoryTapRingFx(Number.NaN), null);
});

// ============================================================
// 烘焙光圈
// ============================================================

test('烘焙光圈：10 圈由外到内，叠完中心约 0.8、最外圈接近透明', () => {
    const bands = territoryTapGlowBands();
    assert.equal(bands.length, 10, '层数变了要同时看 62px 上的台阶宽度');
    assert.ok(Math.abs(bands[0].radius - TERRITORY_TAP_GLOW_TO) < 1e-9, '第一圈就是最终半径，播出时靠缩节点');
    for (let index = 1; index < bands.length; index += 1) {
        assert.ok(bands[index].radius < bands[index - 1].radius, '绘制顺序必须是外 → 内');
        assert.ok(bands[index].alpha >= 0 && bands[index].alpha <= 1);
    }
    assert.ok(bands[0].alpha * 255 >= 1, '最外圈被抹成 0 的话这一步白占一次 fill');
    assert.ok(bands[bands.length - 1].alpha > bands[0].alpha, '内圈必须比外圈实');

    let coverage = 0;
    for (const band of bands) coverage = 1 - (1 - coverage) * (1 - band.alpha);
    assert.ok(coverage > 0.7 && coverage < 0.9, `中心覆盖率 ${coverage.toFixed(3)} 应落在 0.7~0.9`);
});

// ============================================================
// 视图：光圈几何固定、靠节点缩放扩散；圆环每帧一条闭合描边
// ============================================================

class FakeColor {
    constructor(public r = 255, public g = 255, public b = 255, public a = 255) {}

    clone(): FakeColor {
        return new FakeColor(this.r, this.g, this.b, this.a);
    }
}

class FakeNode {
    name: string;
    active = true;
    isValid = true;
    layer = 0;
    children: FakeNode[] = [];
    parent: FakeNode | null = null;
    position = { x: 0, y: 0, z: 0 };
    scale = { x: 1, y: 1, z: 1 };
    private readonly components: unknown[] = [];

    constructor(name = '') {
        this.name = name;
    }

    setParent(parent: FakeNode): void {
        this.parent = parent;
        parent.children.push(this);
    }

    addComponent<T>(ctor: new () => T): T {
        const component = new ctor();
        (component as { node?: FakeNode }).node = this;
        this.components.push(component);
        return component;
    }

    getComponent<T>(ctor: new () => T): T | null {
        for (const component of this.components) {
            if (component instanceof ctor) return component;
        }
        return null;
    }

    getChildByName(name: string): FakeNode | null {
        return this.children.find((child) => child.name === name) ?? null;
    }

    setPosition(x: number, y: number, z = 0): void {
        this.position = { x, y, z };
    }

    setScale(x: number, y: number, z = 1): void {
        this.scale = { x, y, z };
    }
}

class FakeSprite {
    node: FakeNode | null = null;
    private tint = new FakeColor();
    get color(): FakeColor {
        return this.tint;
    }
    set color(value: FakeColor) {
        this.tint = new FakeColor(value.r, value.g, value.b, value.a);
    }
}

interface FeedbackLike {
    node: FakeNode;
    slotRoots: FakeNode[];
    glowSprites: FakeSprite[];
    ringSprites: FakeSprite[];
    play(origin: { x: number, y: number, z?: number }, pressTarget?: FakeNode | null): void;
    step(dt: number): void;
    stop(): void;
}

const TAP_VIEW_FILE = 'assets/script/app/territory/view/TerritoryTapFeedback.ts';
const sandbox = loadTsModule<{ TerritoryTapFeedback: new () => FeedbackLike }>(
    TAP_VIEW_FILE,
    {
        modules: {
            cc: ccStub({
                Node: FakeNode,
                Color: FakeColor,
                Sprite: FakeSprite,
            }),
            './TerritoryTapFeedbackCurve': {
                TERRITORY_TAP_GLOW_TO,
                TERRITORY_TAP_RING_SECONDS,
                territoryTapGlowFx,
                territoryTapPressScale,
                territoryTapRingFx,
            },
            './TerritoryTheme': {
                TERRITORY_TAP_FX_COLORS: {
                    glow: new FakeColor(126, 232, 132, 255),
                    ring: new FakeColor(126, 206, 255, 255),
                },
            },
        },
    },
);
assert.deepEqual(sandbox.unresolved, [], '视图的依赖桩没写全，下面的断言会测空气');

/** 模拟编辑器里 `TerritoryTapFeedback.prefab` 已搭好的层级。 */
function createPrefabRoot(): FakeNode {
    const root = new FakeNode('TerritoryTapFeedback');
    for (let index = 0; index < 4; index += 1) {
        const slot = new FakeNode(`TapFx_${index}`);
        slot.active = false;
        slot.setParent(root);
        const glow = new FakeNode('Glow');
        glow.setParent(slot);
        glow.addComponent(FakeSprite);
        const ring = new FakeNode('Ring');
        ring.setParent(slot);
        ring.addComponent(FakeSprite);
    }
    return root;
}

function createFeedback(): FeedbackLike {
    const root = createPrefabRoot();
    const feedback = new sandbox.exports.TerritoryTapFeedback();
    feedback.node = root;
    feedback.slotRoots = root.children;
    feedback.glowSprites = root.children.map((slot) => spriteOf(slot.children[0]));
    feedback.ringSprites = root.children.map((slot) => spriteOf(slot.children[1]));
    return feedback;
}

function spriteOf(node: FakeNode): FakeSprite {
    const sprite = node.getComponent(FakeSprite);
    assert.ok(sprite, `${node.name} 上缺少 Sprite`);
    return sprite;
}

function slotOf(feedback: FeedbackLike, index = 0): FakeNode {
    return feedback.node.children[index];
}

test('视图：光圈与圆环全走 Sprite，靠节点缩放与 color.a 驱动（零 Graphics）', () => {
    const feedback = createFeedback();
    feedback.play({ x: 100, y: 60, z: 0 });

    const slot = slotOf(feedback);
    const glow = slot.children[0];
    const ring = slot.children[1];
    const glowSprite = spriteOf(glow);
    const ringSprite = spriteOf(ring);
    const geometryRadius = TERRITORY_TAP_GLOW_TO / 2;

    assert.equal(slot.active, true, '播放槽位必须激活');
    assert.deepEqual(slot.position, { x: 100, y: 60, z: 0 });
    assert.ok(Math.abs(glow.scale.x - TERRITORY_TAP_GLOW_FROM / geometryRadius) < 1e-9, '光圈扩散靠节点缩放');
    assert.ok(Math.abs(ring.scale.x - TERRITORY_TAP_RING_FROM) < 1e-9, '圆环扩散靠节点缩放');
    assert.equal(glowSprite.color.a, 255);
    assert.equal(ringSprite.color.a, 255);

    feedback.step(0.06);
    const glowFx = territoryTapGlowFx(0.06)!;
    const ringFx = territoryTapRingFx(0.06)!;
    assert.ok(Math.abs(glow.scale.x - glowFx.radius / geometryRadius) < 1e-9, '光圈持续扩');
    assert.ok(Math.abs(ring.scale.x - ringFx.scale) < 1e-9, '圆环持续扩');
});

test('视图：alpha 直接写进 Sprite.color.a，光圈 / 圆环各乘自己的曲线', () => {
    const feedback = createFeedback();
    feedback.play({ x: 0, y: 0, z: 0 });
    const slot = slotOf(feedback);
    const glow = slot.children[0];
    const ring = slot.children[1];
    const glowSprite = spriteOf(glow);
    const ringSprite = spriteOf(ring);
    const geometryRadius = TERRITORY_TAP_GLOW_TO / 2;

    feedback.step(0.06);
    const elapsed = 0.06;
    const glowFx = territoryTapGlowFx(elapsed)!;
    const ringFx = territoryTapRingFx(elapsed)!;
    assert.equal(glowSprite.color.a, Math.round(glowFx.alpha * 255), '光圈 alpha 只乘一次');
    assert.equal(ringSprite.color.a, Math.round(ringFx.alpha * 255), '圆环 alpha 只乘一次');
    assert.ok(Math.abs(glow.scale.x - glowFx.radius / geometryRadius) < 1e-9, '光圈每帧都在扩');
    assert.ok(Math.abs(ring.scale.x - ringFx.scale) < 1e-9, '圆环每帧按曲线缩放');
});

test('视图：播完 / stop 都收槽位；重复播放不再新增节点', () => {
    const feedback = createFeedback();
    for (let play = 0; play < 6; play += 1) {
        feedback.play({ x: play, y: 0, z: 0 });
        assert.equal(feedback.node.children.length, 4, '固定 4 个槽位，不允许随点击建节点');
    }
    feedback.step(TERRITORY_TAP_RING_SECONDS);
    for (const slot of feedback.node.children) {
        assert.equal(slot.active, false, '过了 0.3s 槽位应关闭');
    }

    feedback.play({ x: 0, y: 0, z: 0 });
    feedback.stop();
    assert.equal(slotOf(feedback).active, false);
    feedback.play({ x: 0, y: 0, z: 0 });
    assert.equal(slotOf(feedback).active, true, '重播复用同一套节点');
});

test('视图：按压只写目标格，播完 / stop / 换格都复位', () => {
    const feedback = createFeedback();
    const first = new FakeNode('HexA');
    const second = new FakeNode('HexB');

    feedback.play({ x: 0, y: 0, z: 0 }, first);
    assert.equal(first.scale.x, 1, '起手是原大小');
    feedback.step(0.02);
    assert.ok(first.scale.x < 0.995, '按下后第一帧就要明显离开 1');

    feedback.play({ x: 1, y: 0, z: 0 }, second);
    assert.equal(first.scale.x, 1, '换格时上一格必须复位');
    feedback.step(0.02);
    assert.ok(second.scale.x < 0.995);

    feedback.step(TERRITORY_TAP_PRESS_SECONDS);
    assert.equal(second.scale.x, 1, '0.18s 后回弹到 1');

    feedback.play({ x: 2, y: 0, z: 0 }, second);
    feedback.stop();
    assert.equal(second.scale.x, 1, 'stop 不能把格子留在压扁的样子');
});

interface PrefabObject {
    __type__?: string;
    _name?: string;
    _active?: boolean;
    _children?: Array<{ __id__: number }>;
    _components?: Array<{ __id__: number }>;
    node?: { __id__: number };
    slotRoots?: Array<{ __id__: number }>;
    glowSprites?: Array<{ __id__: number }>;
    ringSprites?: Array<{ __id__: number }>;
    tapFeedback?: { __id__: number };
}

const MAIN_MAP_PREFAB_FILE = 'assets/resources/ui/main/MainTerritoryMap.prefab';

test('prefab：4 个槽位与 Glow / Ring Sprite 已合入 MainTerritoryMap.prefab，不是运行时新建', () => {
    const objects = JSON.parse(readFileSync(MAIN_MAP_PREFAB_FILE, 'utf8')) as PrefabObject[];
    const nodes = objects.filter((object) => object.__type__ === 'cc.Node');
    const root = nodes.find((node) => node._name === 'TerritoryTapFeedback');
    assert.ok(root, 'MainTerritoryMap.prefab 中 TerritoryTapFeedback 节点缺失');

    for (let index = 0; index < 4; index += 1) {
        const slot = nodes.find((node) => node._name === `TapFx_${index}`);
        assert.ok(slot, `TapFx_${index} 缺失`);
        assert.equal(slot._active, false, `${slot._name} 默认应关闭`);

        const children = (slot._children ?? []).map((ref) => objects[ref.__id__]);
        assert.deepEqual(children.map((child) => child._name), ['Glow', 'Ring']);
        for (const child of children) {
            const types = (child._components ?? []).map((ref) => objects[ref.__id__].__type__);
            assert.ok(types.includes('cc.Sprite'), `${child._name} 缺 Sprite`);
            assert.equal(types.includes('cc.Graphics'), false, `${child._name} 已迁 Sprite，不应保留 Graphics`);
        }
    }
});

test('prefab：TerritoryTapFeedback 挂在 TerritoryOverlay 下，4 组引用全部绑定在组件上', () => {
    const objects = JSON.parse(readFileSync(MAIN_MAP_PREFAB_FILE, 'utf8')) as PrefabObject[];
    const nodes = objects.filter((object) => object.__type__ === 'cc.Node');
    const root = nodes.find((node) => node._name === 'TerritoryTapFeedback');
    assert.ok(root, 'MainTerritoryMap.prefab 中 TerritoryTapFeedback 节点缺失');

    const components = (root._components ?? []).map((ref) => objects[ref.__id__]);
    const feedback = components.find((component) => component.slotRoots !== undefined);
    assert.ok(feedback, 'TerritoryTapFeedback 节点没有挂 TerritoryTapFeedback 组件');
    assert.equal(feedback.node?.__id__, objects.indexOf(root), '组件必须挂在 TerritoryTapFeedback 节点');

    const slotRoots = (feedback.slotRoots ?? []).map((ref) => objects[ref.__id__]);
    const glowSprites = (feedback.glowSprites ?? []).map((ref) => objects[ref.__id__]);
    const ringSprites = (feedback.ringSprites ?? []).map((ref) => objects[ref.__id__]);
    assert.equal(slotRoots.length, 4);
    assert.equal(glowSprites.length, 4);
    assert.equal(ringSprites.length, 4);

    for (let index = 0; index < 4; index += 1) {
        assert.equal(slotRoots[index]._name, `TapFx_${index}`);
        assert.equal(glowSprites[index].__type__, 'cc.Sprite');
        assert.equal(ringSprites[index].__type__, 'cc.Sprite');
        const glowNode = objects[glowSprites[index].node?.__id__ ?? -1];
        const ringNode = objects[ringSprites[index].node?.__id__ ?? -1];
        assert.equal(glowNode._name, 'Glow');
        assert.equal(ringNode._name, 'Ring');
        assert.equal(slotRoots[index]._children?.length, 2, `TapFx_${index} 只应包含 Glow / Ring`);
    }
});

test('prefab：主城地图的 TerritoryMapView.tapFeedback 直接绑定合入后的组件', () => {
    const objects = JSON.parse(readFileSync(MAIN_MAP_PREFAB_FILE, 'utf8')) as PrefabObject[];
    const view = objects.find((object) => object.tapFeedback !== undefined);
    assert.ok(view, 'MainTerritoryMap 没有 tapFeedback 字段');
    const comp = objects[view.tapFeedback!.__id__];
    assert.ok(comp?.slotRoots, 'tapFeedback 必须指向 TerritoryTapFeedback 组件');
});
