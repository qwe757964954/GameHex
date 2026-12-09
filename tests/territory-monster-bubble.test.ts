import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import {
    TERRITORY_MONSTER_BUBBLE_CYCLE_SECONDS,
    TERRITORY_MONSTER_BUBBLE_FONT_SIZE,
    TERRITORY_MONSTER_BUBBLE_GAP,
    TERRITORY_MONSTER_BUBBLE_HEAD_RATIO,
    TERRITORY_MONSTER_BUBBLE_HEIGHT,
    TERRITORY_MONSTER_BUBBLE_HIDE_SECONDS,
    TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT,
    TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS,
    territoryMonsterBubbleLift,
    territoryMonsterBubblePhaseSeconds,
    territoryMonsterBubbleVisible,
    territoryMonsterBubbleWidth,
} from '../assets/script/app/territory/model/TerritoryMonsterBubble';
import { TERRITORY_TEXTS } from '../assets/script/app/territory/application/TerritoryTexts';
import {
    TERRITORY_DECORATION_BUBBLE_MAX_WIDTH,
    TERRITORY_DECORATION_BUBBLE_MIN_WIDTH,
    TERRITORY_DECORATION_BUBBLE_TEXT_Y,
} from '../assets/script/app/territory/model/TerritoryLevelBubble';
import * as monsterBubbleModule from '../assets/script/app/territory/model/TerritoryMonsterBubble';
import * as levelBubbleModule from '../assets/script/app/territory/model/TerritoryLevelBubble';
import { loadTsModule } from './helpers/cc-sandbox';
import * as viewUtilModule from '../assets/script/app/territory/view/TerritoryViewUtil';
import * as hexLayout from '../assets/script/core/hex/HexGridLayout';
import * as patrolModule from '../assets/script/app/territory/model/TerritoryMonsterPatrol';

/**
 * 2026-12-03 需求：「怪物增加对话，白色气泡UI，文案【打赢我才能拿奖励】」；
 * 同日二改：**不再常驻** —— 每轮露 3 秒、藏 12 秒，且文字改成**纯黑、不描边**。
 *
 * 五个判据（缺一条就是「加了但玩家看不见」）：
 *   ① **文案与几何**：一句话、白底、挂在头顶上方一点点（不是贴脸也不是飘两格）；
 *   ② **跟着怪走**：气泡不是怪物节点的子节点（那会被 `setScale(±s)` 翻面 + 缩字），
 *      位置由 `step` 每拍按怪物落点算 ⇒ 巡逻时不能脱拍；
 *   ③ **打赢就闭嘴**：通关片区那只怪已经转成原色、不再是敌人，气泡必须收起；
 *   ④ **露 3 藏 12**：一轮 15 秒只有前 3 秒露脸，藏起来时也要继续跟拍；
 *   ⑤ **不一起弹**：每只的起始相位按格子散开（第 118 批），同屏不许整排一起冒出来。
 */

const VIEW_PATH = 'assets/script/app/territory/view/TerritoryMonsterPatrolView.ts';
const VIEW_SRC = readFileSync(VIEW_PATH, 'utf8');
const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const PAGE_ASSETS_SRC = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');

/** 桩里 8 个中文字的实测宽（引擎里由 `updateRenderData` 写进 UITransform）。 */
const MEASURED_TEXT_WIDTH = 128;

// ── 一、模型：文案 / 落点 / 宽度 ───────────────────────────────────────────

test('★ 文案就是需求给的那句，且只写在文案表里（视图 / 模型都不许再写一遍）', () => {
    assert.equal(TERRITORY_TEXTS.monsterTaunt, '打赢我才能拿奖励');
    assert.ok(VIEW_SRC.includes('TERRITORY_TEXTS.monsterTaunt'), '视图从文案表取字，不许自己写');
    assert.equal(VIEW_SRC.split('打赢我才能拿奖励').length, 1, '视图里不许出现字面文案（两处写死就会只改一半）');
    const modelSrc = readFileSync('assets/script/app/territory/model/TerritoryMonsterBubble.ts', 'utf8');
    assert.ok(!modelSrc.includes('打赢我才能拿奖励'), 'model 层不许抄一份文案（它还要保持零 application 依赖）');
});

test('★ 落点：头顶 + 4px 空隙 + 半个气泡高；体型系数放大时跟着抬', () => {
    const body = hexLayout.HEX_GRID_FACE_HEIGHT * 0.8;   // 归一后身高 72
    assert.equal(territoryMonsterBubbleLift(body),
        body * TERRITORY_MONSTER_BUBBLE_HEAD_RATIO + TERRITORY_MONSTER_BUBBLE_GAP + TERRITORY_MONSTER_BUBBLE_HEIGHT / 2);
    const big = territoryMonsterBubbleLift(body * 1.5);
    assert.ok(big > territoryMonsterBubbleLift(body), '体型 1.5 倍的怪，气泡必须更高（否则被吞进胸腔）');
    // 非法入参不许产出 NaN：`setPosition(NaN)` 会让节点整块消失且控制台零报错。
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const lift = territoryMonsterBubbleLift(bad);
        assert.ok(Number.isFinite(lift) && lift > 0, `bodyHeight=${bad} 时落点要有限`);
        assert.equal(lift, TERRITORY_MONSTER_BUBBLE_GAP + TERRITORY_MONSTER_BUBBLE_HEIGHT / 2);
    }
});

test('★ 宽度：8 个字要撑到 160（94 的原图装不下），上下限与装饰气泡同一把尺', () => {
    assert.equal(territoryMonsterBubbleWidth(MEASURED_TEXT_WIDTH), 160, '128 文本 + 左右各 16 留白');
    assert.equal(territoryMonsterBubbleWidth(0), TERRITORY_DECORATION_BUBBLE_MIN_WIDTH, '量不到宽 ⇒ 退回最小宽');
    assert.equal(territoryMonsterBubbleWidth(Number.NaN), TERRITORY_DECORATION_BUBBLE_MIN_WIDTH);
    assert.equal(territoryMonsterBubbleWidth(9999), TERRITORY_DECORATION_BUBBLE_MAX_WIDTH, '再长也截住（该改的是文案）');
    assert.ok(territoryMonsterBubbleWidth(MEASURED_TEXT_WIDTH) > TERRITORY_MONSTER_BUBBLE_HEIGHT,
        '撑宽后的气泡必须比原图宽：八连字挤在 94 宽里会压住圆角');
});

test('★ 露 3 藏 12：一轮 15 秒里只有前 3 秒露脸，非法入参照 0 算（出生即露）', () => {
    assert.equal(TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS, 3);
    assert.equal(TERRITORY_MONSTER_BUBBLE_HIDE_SECONDS, 12);
    const cycle = TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS + TERRITORY_MONSTER_BUBBLE_HIDE_SECONDS;
    assert.equal(cycle, 15);

    // 一轮里的四个采样点：刚露面 / 快收 / 刚收 / 差一点回来。
    assert.equal(territoryMonsterBubbleVisible(0), true, '出生这一拍就得露脸');
    assert.equal(territoryMonsterBubbleVisible(2.9), true);
    assert.equal(territoryMonsterBubbleVisible(3), false, '满 3 秒就收');
    assert.equal(territoryMonsterBubbleVisible(14.9), false, '12 秒间歇里一直藏着');
    // 取模：第二轮、第 N 轮照样「露 3 藏 12」。
    assert.equal(territoryMonsterBubbleVisible(15), true);
    assert.equal(territoryMonsterBubbleVisible(15 + 2.9), true);
    assert.equal(territoryMonsterBubbleVisible(15 + 3), false);
    assert.equal(territoryMonsterBubbleVisible(60 + 1), true);
    // 非法 / 负数：按 0 算，宁可早一帧露脸，也不要因为 NaN 永远不显示。
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.equal(territoryMonsterBubbleVisible(bad), true, `elapsed=${bad} 时按 0 处理`);
    }
});

test('★ 相位散开：同屏几只怪不许一起弹（确定性、落在 [0, 15)、非法入参不产 NaN）', () => {
    const cycle = TERRITORY_MONSTER_BUBBLE_CYCLE_SECONDS;
    // 取第一章真实会出野怪的格子号，别用 1..N 这种连号（哈希在连号上也可能是巧合）。
    const cells = [269, 270, 288, 289, 308, 309, 310, 327, 328, 329, 330, 347, 348];
    const phases = cells.map((cellId) => territoryMonsterBubblePhaseSeconds(cellId, 50021));
    for (let i = 0; i < phases.length; i++) {
        const phase = phases[i];
        assert.ok(Number.isFinite(phase) && phase >= 0 && phase < cycle,
            `格子 ${cells[i]} 的相位必须落在 [0, ${cycle})，实际 ${phase}`);
    }
    assert.equal(new Set(phases.map((p) => p.toFixed(6))).size, cells.length,
        '不同格子的相位不许撞（撞了 = 那两只还是一起弹）');
    // 一支「全都立刻露」的相位表等于没生效；一支「全都藏着」则要等满 12 秒才见得到话。
    const immediate = phases.filter((p) => p < TERRITORY_MONSTER_BUBBLE_SHOW_SECONDS).length;
    assert.ok(immediate > 0, '至少要有一只是当场就露的（否则进图半天没一句话）');
    assert.ok(immediate < phases.length, '也不能全都当场露（那就是「同时弹出」本身）');
    // 同一只怪每次算出来都一样：换章重进不会「上次它先说、这次换别人说」。
    assert.equal(territoryMonsterBubblePhaseSeconds(328, 50021), territoryMonsterBubblePhaseSeconds(328, 50021));
    assert.notEqual(territoryMonsterBubblePhaseSeconds(328, 50021),
        territoryMonsterBubblePhaseSeconds(329, 50021), '相邻格子不能同相位');
    // 非法入参不许产出 NaN：`startedAt = now - NaN` 会让气泡永远不显示且零报错。
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.equal(territoryMonsterBubblePhaseSeconds(bad, bad), territoryMonsterBubblePhaseSeconds(0, 0),
            `cellId=${bad} 时按 0 处理`);
    }
});

test('★ 底图复用装饰气泡那一张，且真的在包里', () => {
    assert.ok(PAGE_ASSETS_SRC.includes('TERRITORY_DECORATION_BUBBLE_FRAME_PATH'),
        '页面装配要加载米白底图');
    assert.ok(existsSync('assets/bundles/battle/image/spawn-region/decor_bubble.png'));
    // 只有一张：模型里不许再冒一个独立路径（两条常量指向同一张图 = 「改这张忘了那张」）。
    assert.ok(!VIEW_SRC.includes('image/spawn-region'), '视图不许自己拼资源路径');
});

// ── 二、视图：建节点 / 跟拍 / 通关收起 ─────────────────────────────────────

class FakeTransform {
    contentSize = { width: 0, height: 0 };
    get width() { return this.contentSize.width; }
    get height() { return this.contentSize.height; }
    setContentSize(width: number, height: number) {
        this.contentSize = { width, height };
    }
    setAnchorPoint() {}
}

class FakeSprite {
    static Type = { SIMPLE: 0, SLICED: 1, TILED: 2, FILLED: 3 };
    static SizeMode = { CUSTOM: 0, TRIMMED: 1, RAW: 2 };
    node: FakeNode | null = null;
    spriteFrame: unknown = null;
    type = 0;
    sizeMode = 0;
}

class FakeLabel {
    static Overflow = { NONE: 0, CLAMP: 1, SHRINK: 2, RESIZE_HEIGHT: 3 };
    static HorizontalAlign = { LEFT: 0, CENTER: 1, RIGHT: 2 };
    static VerticalAlign = { TOP: 0, CENTER: 1, BOTTOM: 2 };
    node: FakeNode | null = null;
    string = '';
    fontSize = 0;
    lineHeight = 0;
    isBold = false;
    spacingX = 0;
    horizontalAlign = 0;
    verticalAlign = 0;
    overflow = 0;
    color: unknown = null;
    enableOutline = false;
    outlineColor: unknown = null;
    outlineWidth = 0;
    /** 模拟引擎：`NONE` 时把「文本自然宽」写回 UITransform（视图就是靠它量宽的）。 */
    updateRenderData() {
        if (this.overflow !== FakeLabel.Overflow.NONE) return;
        const transform = this.node?.getComponent(FakeTransform);
        transform?.setContentSize(MEASURED_TEXT_WIDTH, this.lineHeight);
    }
}

class FakeColor {
    static WHITE = new FakeColor(255, 255, 255, 255);
    static BLACK = new FakeColor(0, 0, 0, 255);
    constructor(public r = 0, public g = 0, public b = 0, public a = 255) {}
}

class FakeSkeleton {
    skeletonData = { getRuntimeData: () => ({ height: 100, animations: [{ name: 'idle' }, { name: 'move' }] }) };
    color: FakeColor | null = null;
    customMaterial: unknown = null;
    premultipliedAlpha = false;
    animation = '';
    trackTime = 0;
    setAnimation(_track: number, animation: string) {
        this.animation = animation;
        return { trackTime: 0 };
    }
    getCurrent(_track?: number) {
        return { trackTime: this.trackTime };
    }
}

class FakeNode {
    layer = 1;
    active = true;
    isValid = true;
    siblingIndex = -1;
    parent: FakeNode | null = null;
    children: FakeNode[] = [];
    comps: Array<FakeTransform | FakeSprite | FakeLabel | FakeSkeleton> = [];
    skeleton = new FakeSkeleton();
    position = { x: 0, y: 0, z: 0 };
    scale = { x: 1, y: 1, z: 1 };
    destroyed = 0;
    constructor(public name = '') {}
    addComponent(type: new () => object) {
        const component = new type() as FakeTransform | FakeSprite | FakeLabel;
        (component as { node?: FakeNode }).node = this;
        this.comps.push(component);
        return component;
    }
    getComponent(type: new () => object) {
        return this.comps.find((item) => item instanceof type) ?? null;
    }
    getComponentInChildren(type: new () => object) {
        return type === FakeSkeleton ? this.skeleton : this.getComponent(type);
    }
    setParent(parent: FakeNode) {
        this.parent = parent;
        parent.children.push(this);
    }
    setSiblingIndex(index: number) {
        this.siblingIndex = index;
    }
    setPosition(x: number, y: number, z = 0) {
        this.position = { x, y, z };
    }
    setScale(x: number, y: number, z = 1) {
        this.scale = { x, y, z };
    }
    destroy() {
        this.destroyed += 1;
        this.isValid = false;
        return true;
    }
}

interface IViewLike {
    sync(map: object, layout: unknown, patrols: unknown, prefabs: unknown, now: number, options?: object): void;
    step(now: number): void;
    clear(): void;
}

class FakeBubbleView {
    viewTransform: FakeTransform | null = null;
    bgSprite: FakeSprite | null = null;
    textTransform: FakeTransform | null = null;
    textLabel: FakeLabel | null = null;
}

const FAKE_BUBBLE_PREFAB = { __kind: 'MonsterBubblePrefab' };

interface IBubbleHarness {
    view: IViewLike;
    /** 每只怪本体（`instantiate` 出来的）。 */
    monsters: FakeNode[];
    /** 气泡层（构造时传的第二参）。 */
    badgeLayer: FakeNode;
    /** 本体层。 */
    iconLayer: FakeNode;
}

/** `TerritoryMonsterPatrolView` 的 cc 桩：加载真实 `TerritoryMonsterBubbleView` 组件验证自洽渲染。 */
function createHarness(): IBubbleHarness {
    const monsters: FakeNode[] = [];
    const created: FakeNode[] = [];
    class TrackedNode extends FakeNode {
        constructor(name?: string) {
            super(name);
            created.push(this);
        }
    }
    const ccStub = {
        _decorator: { ccclass: () => (v: unknown) => v, property: () => () => undefined },
        Component: class {},
        CCFloat: Number,
        Color: FakeColor,
        sp: { Skeleton: FakeSkeleton },
        UITransform: FakeTransform,
        Sprite: FakeSprite,
        Label: FakeLabel,
        Prefab: class {},
        Node: TrackedNode,
        instantiate: (prefab: unknown) => {
            if (prefab === FAKE_BUBBLE_PREFAB) return buildPrefabBubble();
            const node = new FakeNode('Monster');
            monsters.push(node);
            return node;
        },
    };
    const bubbleViewLoaded = loadTsModule<{ TerritoryMonsterBubbleView: new () => any }>(
        'assets/script/app/territory/view/TerritoryMonsterBubbleView.ts',
        { modules: { cc: ccStub, '../model/TerritoryLevelBubble': levelBubbleModule } },
    );
    assert.deepEqual(bubbleViewLoaded.unresolved, []);
    const RealBubbleView = bubbleViewLoaded.exports.TerritoryMonsterBubbleView;

    const buildPrefabBubble = (): FakeNode => {
        const bubble = new TrackedNode('MonsterBubble');
        const viewTransform = bubble.addComponent(FakeTransform);
        viewTransform.setContentSize(88, TERRITORY_MONSTER_BUBBLE_HEIGHT);
        const bgSprite = bubble.addComponent(FakeSprite);
        bgSprite.type = FakeSprite.Type.SLICED;
        bgSprite.sizeMode = FakeSprite.SizeMode.CUSTOM;
        const textNode = new TrackedNode('Text');
        textNode.setParent(bubble);
        textNode.setPosition(0, TERRITORY_DECORATION_BUBBLE_TEXT_Y, 0);
        const textTransform = textNode.addComponent(FakeTransform);
        textTransform.setContentSize(56, TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT);
        const textLabel = textNode.addComponent(FakeLabel);
        textLabel.fontSize = TERRITORY_MONSTER_BUBBLE_FONT_SIZE;
        textLabel.lineHeight = TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT;
        textLabel.isBold = true;
        textLabel.spacingX = 0;
        textLabel.horizontalAlign = FakeLabel.HorizontalAlign.CENTER;
        textLabel.verticalAlign = FakeLabel.VerticalAlign.CENTER;
        textLabel.color = FakeColor.BLACK;
        textLabel.enableOutline = false;
        textLabel.outlineWidth = 0;
        const viewComp = new RealBubbleView();
        viewComp.node = bubble;
        viewComp.viewTransform = viewTransform;
        viewComp.bgSprite = bgSprite;
        viewComp.textTransform = textTransform;
        viewComp.textLabel = textLabel;
        bubble.comps.push(viewComp as unknown as FakeLabel);
        return bubble;
    };
    const loaded = loadTsModule<{ TerritoryMonsterPatrolView: new (parent: FakeNode, bubbleLayer?: FakeNode, bubblePrefab?: unknown) => IViewLike }>(
        VIEW_PATH, { modules: {
            cc: ccStub,
            '/HexGridLayout': hexLayout,
            '/TerritoryMonsterPatrol': patrolModule,
            '/TerritoryMonsterBubble': monsterBubbleModule,
            '/TerritoryLevelBubble': levelBubbleModule,
            '/TerritoryTexts': { TERRITORY_TEXTS },
            '/TerritoryViewUtil': viewUtilModule,
            './TerritoryMonsterBubbleView': { TerritoryMonsterBubbleView: RealBubbleView },
            '/TerritoryTheme': {
                TERRITORY_PATROL_COLORS: { dim: new FakeColor(130, 130, 130, 255), edge: new FakeColor(251, 73, 105, 255) },
            },
        } });
    assert.deepEqual(loaded.unresolved, []);
    const iconLayer = new FakeNode('StationIconLayer');
    const badgeLayer = new FakeNode('StationBadgeLayer');
    const view = new loaded.exports.TerritoryMonsterPatrolView(
        iconLayer,
        badgeLayer,
        FAKE_BUBBLE_PREFAB,
    );
    (view as unknown as { __created: FakeNode[] }).__created = created;
    return { view, monsters, badgeLayer, iconLayer };
}

const MAP = {};
const LAYOUT = { points: new Map<number, { x: number; y: number }>([[1, { x: 100, y: 200 }], [2, { x: 160, y: 200 }]]) };
const PATROLS = [{ cellId: 1, monsterId: 50021, route: [1, 2] }];
const PREFABS = new Map<number, unknown>([[50021, {}]]);
const BUBBLE_FRAME = { name: 'decor_bubble' };

function bubblesOf(harness: IBubbleHarness): FakeNode[] {
    const created = (harness.view as unknown as { __created: FakeNode[] }).__created;
    return created.filter((node) => node.name === 'MonsterBubble');
}

function labelOf(bubble: FakeNode): FakeLabel {
    const textNode = bubble.children[0] as FakeNode;
    return textNode.getComponent(FakeLabel) as FakeLabel;
}

const CYCLE_MS = TERRITORY_MONSTER_BUBBLE_CYCLE_SECONDS * 1000;

/**
 * 这只气泡**下一个完整露脸窗口**的起点（相对建出来的那一刻，ms）。
 *
 * 建气泡时 `startedAt` 被往前推了 `phase` 秒 ⇒ 它的世界已经走到 phase，
 * 下一个窗口在 `CYCLE − phase` 之后；`phase` 恰为 0 时就是建出来这一刻。
 */
function nextWindowStartMs(phase: number): number {
    return phase > 0 ? (CYCLE_MS - phase * 1000) : 0;
}

test('★★ 建气泡（统一走 TerritoryMonsterBubble.prefab + TerritoryMonsterBubbleView）：白底九宫格 + 纯黑字不描边，挂在徽标层', () => {
    const harness = createHarness();
    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, 1000, { bubbleFrame: BUBBLE_FRAME });
    const bubbles = bubblesOf(harness);
    assert.equal(bubbles.length, 1, '一只怪一个气泡');
    const bubble = bubbles[0];
    assert.equal(bubble.parent, harness.badgeLayer, '气泡要落在徽标层：与关卡编号气泡同层、压在怪物之上');
    assert.ok(!harness.iconLayer.children.includes(bubble), '不许留在本体层');

    const sprite = bubble.getComponent(FakeSprite) as FakeSprite;
    assert.equal(sprite.spriteFrame, BUBBLE_FRAME, '底图必须是那张米白对话气泡');
    assert.equal(sprite.type, FakeSprite.Type.SLICED, '九宫格：94 宽的原图要靠拉中间段撑到 160');
    assert.equal(sprite.sizeMode, FakeSprite.SizeMode.CUSTOM, '尺寸听 UITransform 的（不是原图尺寸）');
    const transform = bubble.getComponent(FakeTransform) as FakeTransform;
    assert.equal(transform.width, 160, '八连字撑到 160');
    assert.equal(transform.height, TERRITORY_MONSTER_BUBBLE_HEIGHT);

    const label = labelOf(bubble);
    assert.equal(label.string, TERRITORY_TEXTS.monsterTaunt);
    assert.equal(label.color, FakeColor.BLACK, '白底上要纯黑字（深棕字在奶白底上发灰）');
    assert.equal(label.enableOutline, false, '黑字不要描边：1px 描边会把 16 号字的笔画糊成一团');
    assert.equal(label.outlineWidth, 0, '关掉描边时宽度也要归零，别留个「关不干净」的尾数');
    assert.equal(label.overflow, FakeLabel.Overflow.SHRINK, '量完宽要切回 SHRINK 兜底，别让长文案溢出圆角');
    assert.equal(label.fontSize, TERRITORY_MONSTER_BUBBLE_FONT_SIZE, '字号同源（prefab 唯一真源）');
    assert.equal(label.lineHeight, TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT, '行高同源');
    assert.equal(label.isBold, true, '粗细同源：两只都是加粗');
    assert.equal(label.spacingX, 0, '字距 0（编号胶囊的 -1 是给 `1-1` 收紧的，别继承）');
    assert.equal(label.horizontalAlign, FakeLabel.HorizontalAlign.CENTER, '横向居中');
    assert.equal(label.verticalAlign, FakeLabel.VerticalAlign.CENTER, '纵向居中');
    const textNode = bubble.children[0] as FakeNode;
    assert.equal(textNode.position.y, TERRITORY_DECORATION_BUBBLE_TEXT_Y,
        '字块落点由 prefab 对齐白框主体中心');

    harness.view.clear();
});

test('★ TerritoryMonsterBubble.prefab 与 TerritoryMonsterBubbleView @property 绑定齐全且样式一致', () => {
    const bubblePrefabRaw = JSON.parse(
        readFileSync('assets/resources/ui/territory/TerritoryMonsterBubble.prefab', 'utf8'),
    ) as Array<Record<string, any>>;
    const rootNode = bubblePrefabRaw.find((o) => o?.__type__ === 'cc.Node' && o._name === 'TerritoryMonsterBubble');
    const textNode = bubblePrefabRaw.find((o) => o?.__type__ === 'cc.Node' && o._name === 'Text');
    assert.ok(rootNode && textNode, 'prefab 必须包含 TerritoryMonsterBubble 与子节点 Text');
    assert.equal(textNode._lpos.y, TERRITORY_DECORATION_BUBBLE_TEXT_Y, 'Text 纵向偏移对齐白框主体中心');

    const rootTransform = bubblePrefabRaw.find((o) => o?.__type__ === 'cc.UITransform' && o.node?.__id__ === bubblePrefabRaw.indexOf(rootNode));
    assert.equal(rootTransform?._contentSize.height, TERRITORY_MONSTER_BUBBLE_HEIGHT);

    const bgSprite = bubblePrefabRaw.find((o) => o?.__type__ === 'cc.Sprite' && o.node?.__id__ === bubblePrefabRaw.indexOf(rootNode));
    assert.equal(bgSprite?._type, 1, 'SLICED 九宫格');
    assert.equal(bgSprite?._sizeMode, 0, 'CUSTOM 尺寸模式');

    const textLabel = bubblePrefabRaw.find((o) => o?.__type__ === 'cc.Label' && o.node?.__id__ === bubblePrefabRaw.indexOf(textNode));
    assert.equal(textLabel?._fontSize, TERRITORY_MONSTER_BUBBLE_FONT_SIZE);
    assert.equal(textLabel?._lineHeight, TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT);
    assert.equal(textLabel?._isBold, true);
    assert.equal(textLabel?._enableOutline, false);
    assert.equal(textLabel?._outlineWidth, 0);
    assert.equal(textLabel?._overflow, 2, 'SHRINK');
    assert.deepEqual([textLabel?._color?.r, textLabel?._color?.g, textLabel?._color?.b, textLabel?._color?.a],
        [0, 0, 0, 255], '纯黑字');

    const viewScript = bubblePrefabRaw.find((o) => o && o.viewTransform && o.bgSprite && o.textTransform && o.textLabel);
    assert.ok(viewScript, 'MonsterBubble 上必须挂 TerritoryMonsterBubbleView 且绑齐四个 @property');

    const bubbleMeta = JSON.parse(
        readFileSync('assets/resources/ui/territory/TerritoryMonsterBubble.prefab.meta', 'utf8'),
    ) as { uuid: string };
    const mapPrefabRaw = JSON.parse(
        readFileSync('assets/resources/ui/main/MainTerritoryMap.prefab', 'utf8'),
    ) as Array<Record<string, any>>;
    const mapScript = mapPrefabRaw.find((o) => o && o.monsterBubblePrefab);
    // 12-08 起地图**不再**往巡逻视图传 prefab（脚本字段已退役）：白气泡改成拿
    // `art.decorationBubbleFrame`（`decor_bubble`）在代码里现场建，见 `buildFallbackBubble`。
    // 这条只保留「万一有人重新接线，绑的必须是同一份 prefab」—— 不再要求它存在。
    if (mapScript) {
        assert.equal(mapScript.monsterBubblePrefab.__uuid__, bubbleMeta.uuid,
            '若重新接线，必须绑同一份 TerritoryMonsterBubble.prefab');
    }
});

test('★★两族白气泡是同一套字：装饰气泡与 TerritoryMonsterBubble.prefab 样式一致，巡逻视图不再手写 UI', () => {
    const stationSrc = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
    for (const name of [
        'TERRITORY_MONSTER_BUBBLE_FONT_SIZE',
        'TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT',
        'TERRITORY_DECORATION_BUBBLE_TEXT_Y',
    ]) {
        assert.ok(stationSrc.includes(name), `装饰气泡必须引 ${name}`);
    }
    // 巡逻视图不再在代码里手写气泡节点/样式（统一委托 TerritoryMonsterBubble.prefab 与组件自身）
    assert.doesNotMatch(VIEW_SRC, /buildFallbackBubble|new Node\('MonsterBubble'\)/, '巡逻视图不许退回代码拼气泡');
    assert.ok(VIEW_SRC.includes('view.render(TERRITORY_TEXTS.monsterTaunt, frame)'), '巡逻气泡必须委托 TerritoryMonsterBubbleView.render');
    assert.ok(stationSrc.includes('this.badgeLabel.color = Color.BLACK;'), '装饰气泡同样是纯黑');
    assert.ok(!/this\.badgeLabel\.color = TERRITORY_COLORS\.mapLabelText/.test(stationSrc),
        '说明气泡不许再回深棕字（奶白底上黑字已经够、深棕会发灰）');
});

test('★★ 跟拍：气泡按同一拍的怪物落点算高度，巡逻时不许脱拍', () => {
    const harness = createHarness();
    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, 1000, { bubbleFrame: BUBBLE_FRAME });
    const bubble = bubblesOf(harness)[0];
    const lift = territoryMonsterBubbleLift(hexLayout.HEX_GRID_FACE_HEIGHT * 0.8);
    const start = LAYOUT.points.get(1)!;
    assert.equal(bubble.position.x, start.x);
    assert.equal(bubble.position.y, start.y + hexLayout.HEX_GRID_CONTENT_LIFT + lift, '出生格：头顶正上方');

    // 半拍：怪物走到两格中间，气泡必须跟到同一个 x（差一帧就会「话追着怪跑」）。
    harness.view.step(1000 + patrolModule.TERRITORY_MONSTER_PATROL_STEP_MS / 2);
    const monster = harness.monsters[0];
    assert.equal(bubble.position.x, monster.position.x);
    assert.equal(bubble.position.y, monster.position.y + lift, '高度差恒等于 lift（不随格子起伏）');
    harness.view.clear();
});

test('★★ 露 3 藏 12：到点自己收、到点自己回来，藏起来的 12 秒仍然跟拍', () => {
    const harness = createHarness();
    const born = 1000;
    const patrol = PATROLS[0];
    const phase = territoryMonsterBubblePhaseSeconds(patrol.cellId, patrol.monsterId);
    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, born, { bubbleFrame: BUBBLE_FRAME });
    const bubble = bubblesOf(harness)[0];
    // 建出来这一拍露不露由**相位**决定（第 118 批）：相位靠前的当场露，靠后的先藏着。
    // 拿真函数算期望值，别在这里写死 true —— 那就是「用例自己跟自己对答案」。
    assert.equal(bubble.active, territoryMonsterBubbleVisible(phase));

    // 下一个**完整**露脸窗口的起点：相位把 `startedAt` 往前推过，所以是 `CYCLE − phase`。
    const open = nextWindowStartMs(phase);
    harness.view.step(born + open + 1000);
    assert.equal(bubble.active, true, '窗口里（第 1 秒）要露');
    // 过 3 秒就收 —— 不能等到下一次 `sync` 才收（sync 只在模型变了才来）。
    harness.view.step(born + open + 3000 + 100);
    assert.equal(bubble.active, false, '满 3 秒必须自己收');
    // 藏起来时位置照样跟着怪物走，否则下一轮露脸会从老位置「飞」过来。
    const monster = harness.monsters[0];
    assert.equal(bubble.position.x, monster.position.x);
    assert.equal(bubble.position.y,
        monster.position.y + territoryMonsterBubbleLift(hexLayout.HEX_GRID_FACE_HEIGHT * 0.8));
    // 间歇最后一刻还没完，下一轮第一刻就回来。
    harness.view.step(born + open + CYCLE_MS - 100);
    assert.equal(bubble.active, false, '12 秒间歇里一直藏着');
    harness.view.step(born + open + CYCLE_MS + 100);
    assert.equal(bubble.active, true, '一轮 15 秒后要自己回来');
    harness.view.clear();
});

test('★★ 不一起弹：同一拍建出来的几只怪，露脸时刻各错开（第 118 批）', () => {
    const harness = createHarness();
    const born = 1000;
    const cells = [6, 5, 4, 3, 2, 1, 7, 8];
    const patrols = cells.map((cellId) => ({ cellId, monsterId: 50021, route: [cellId] }));
    const points = new Map(cells.map((cellId, i) => [cellId, { x: 100 + i * 60, y: 200 }]));
    harness.view.sync(MAP, { points }, patrols, PREFABS, born, { bubbleFrame: BUBBLE_FRAME });
    const bubbles = bubblesOf(harness);
    assert.equal(bubbles.length, cells.length, '每只怪一个气泡');
    // 建完这一拍：不该整排一起亮，也不该整排全灭。
    const lit = bubbles.filter((bubble) => bubble.active).length;
    assert.ok(lit > 0 && lit < bubbles.length,
        `同一拍建 8 个气泡，露脸的应是一部分（实际 ${lit}/${bubbles.length}）—— 全亮就是「一起弹」`);
    // 每只的首次露脸时刻都不一样 ⇒ 玩家看到的是「这只说完那只接着说」，不是齐声喊。
    const firstShows = cells.map((cellId) => {
        const phase = territoryMonsterBubblePhaseSeconds(cellId, 50021);
        return Math.round(nextWindowStartMs(phase));
    });
    assert.equal(new Set(firstShows).size, firstShows.length, '首次露脸时刻必须两两不同');
    harness.view.clear();
});

test('★★ 打赢就闭嘴：已通过片区的怪转原色，气泡同时收起', () => {
    const harness = createHarness();
    const born = 1000;
    const patrol = PATROLS[0];
    const phase = territoryMonsterBubblePhaseSeconds(patrol.cellId, patrol.monsterId);
    // 挑在「露脸窗口里」的那一拍做断言：相位靠后的怪一出生是藏着的，
    // 拿建出来那一帧当基准就会把「本来就藏着」误判成「赢了才收」。
    const shownAt = born + nextWindowStartMs(phase) + 100;
    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, born, { bubbleFrame: BUBBLE_FRAME });
    const bubble = bubblesOf(harness)[0];
    harness.view.step(shownAt);
    assert.equal(bubble.active, true, '没打赢 ⇒ 窗口里一直挂着那句话');

    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, shownAt, { bubbleFrame: BUBBLE_FRAME, clearedCells: new Set([1]) });
    assert.equal(bubble.active, false, '通关片区的怪已经转原色 ⇒ 不再说「打赢我才能拿奖励」');
    assert.deepEqual(harness.monsters[0].skeleton.color, FakeColor.WHITE);

    // 反向：这一帧又回到未通过（回退进度 / 换章重算）要能重新说。
    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, shownAt, { bubbleFrame: BUBBLE_FRAME, clearedCells: new Set() });
    assert.equal(bubble.active, true);
    harness.view.clear();
});

test('★★ 生命周期：底图缺席不建空壳、收摊时连气泡一起销毁', () => {
    const empty = createHarness();
    empty.view.sync(MAP, LAYOUT, PATROLS, PREFABS, 1000, {});
    assert.equal(bubblesOf(empty).length, 0, '图没加载到就不建气泡（半个白方块比没有更糟）');
    empty.view.clear();

    const harness = createHarness();
    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, 1000, { bubbleFrame: null });
    assert.equal(bubblesOf(harness).length, 0);
    // 图晚到：下一拍补上（章节加载是并行的，早一帧拿到模型是常态）。
    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, 1000, { bubbleFrame: BUBBLE_FRAME });
    const bubble = bubblesOf(harness)[0];
    assert.ok(bubble, '底图到了要补建');
    harness.view.clear();
    assert.equal(bubble.destroyed, 1, '气泡不在怪物节点下面 ⇒ 必须单独销毁（否则地图上飘一句没主的话）');
});

test('★★ 整树销毁后再 clear：已 Destroyed 的怪与气泡不许二次 destroy', () => {
    const harness = createHarness();
    harness.view.sync(MAP, LAYOUT, PATROLS, PREFABS, 1000, { bubbleFrame: BUBBLE_FRAME });
    const monster = harness.monsters[0];
    const bubble = bubblesOf(harness)[0];
    // 引擎销毁地图节点树时先 `_destroyImmediate` 子节点、再销毁组件（Node._onPreDestroyBase）
    // ⇒ `TerritoryMapView.onDestroy → clear` 跑到时，怪与气泡已经 isValid === false；
    // 这时再 destroy() 就是控制台那条「You are trying to destroy a object twice or more」。
    monster.destroy();
    bubble.destroy();
    harness.view.clear();
    assert.equal(monster.destroyed, 1, '已随整树销毁的怪不许再 destroy（warnID 5000）');
    assert.equal(bubble.destroyed, 1, '气泡挂在徽标层，同样随整树销毁，也不许再 destroy');
});

// ── 三、接线：地图把底图与图层交下去 ───────────────────────────────────────

test('★ 接线：地图把徽标层、公共气泡预制体与米白底图交给巡逻视图', () => {
    assert.match(
        MAP_VIEW_SRC,
        /new TerritoryMonsterPatrolView\(\s*this\.stationIconLayer,\s*this\.stationBadgeLayer,\s*this\.monsterBubblePrefab\s*,?\s*\)/,
        '气泡要落在徽标层并传入公共气泡预制体',
    );
    assert.match(MAP_VIEW_SRC, /@property\([^)]*\)\s*\n\s*monsterBubblePrefab:\s*Prefab/,
        'TerritoryMapView 必须声明 monsterBubblePrefab 接通 MainTerritoryMap.prefab 绑定');
    assert.match(MAP_VIEW_SRC, /bubbleFrame: input\.art\.decorationBubbleFrame \?\? null/,
        '地图要把装配好的米白底图交给巡逻视图');
});
