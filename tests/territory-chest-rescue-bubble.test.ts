/**
 * 巡逻宝箱「救救我！」常驻气泡 —— 数据判据 + 视图口径。
 *
 * 用户 12-08 反馈：「宝箱没有常驻的对话气泡 文案【救救我！】」。
 * 12-07 那批只做了「点地块进强制引导」，箱子本身一声不吭，玩家不知道里面有人。
 *
 * 这里钉五条：
 * ① 只认救援表、只认配了文案的格（同组另外三格必须安静）；
 * ② 与 `rescueHeroes` **互为补集**：还没通过 ⇒ 喊救命；通过了 ⇒ 气泡收；
 * ③ **还没揭示的格不喊**（12-08 用户：1-1 没通过，那句「救救我」就飘在云上了）；
 * ④ 落点在宝箱**顶上**（不是格心），且常驻（没有「露 3 藏 12」的时间闸）；
 * ⑤ 抖动走 `framework/ui/IdleShake` 的位移通道，静止段回原位、不空写节点。
 *
 * 2026-12-14 第 207 批：判据 ③ 的「已解锁才喊」放宽成「已解锁**或已在预告披露期**」——
 * 用户要「提前披露出宝箱 icon 和救救我的对话框」，披露那拍箱子就立起来喊人。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    buildTerritoryChestRescueBubbles,
    TERRITORY_RESCUE_BUBBLE_MODEL_GAP_PX,
    TERRITORY_RESCUE_BUBBLE_SCALE,
    territoryRescueBubbleLiftOf,
    territoryRescueBubbleWidth,
    type ITerritoryChestRescueBubble,
} from '../assets/script/app/territory/model/TerritoryChestRescueBubble';
import { TERRITORY_CHEST_BUBBLE_SHAKE_PX } from '../assets/script/app/territory/model/TerritoryChestBubble';
import {
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT,
    TERRITORY_DECORATION_BUBBLE_MIN_WIDTH,
} from '../assets/script/app/territory/model/TerritoryLevelBubble';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT } from '../assets/script/core/hex/HexGridLayout';
import { UI_IDLE_SHAKE_PAUSE_SECONDS, UI_IDLE_SHAKE_SECONDS, uiIdleShakeFactor } from '../assets/script/framework/ui/IdleShake';
import type { ITerritoryChestRescueRule } from '../assets/script/app/territory/model/TerritoryChestRescueConfig';
import { loadTsModule } from './helpers/cc-sandbox';

import * as rescueBubbleModule from '../assets/script/app/territory/model/TerritoryChestRescueBubble';
import * as levelBubbleModule from '../assets/script/app/territory/model/TerritoryLevelBubble';
import * as monsterBubbleModule from '../assets/script/app/territory/model/TerritoryMonsterBubble';
import * as chestBubbleModule from '../assets/script/app/territory/model/TerritoryChestBubble';
import * as monsterBoxSpecModule from '../assets/script/app/territory/model/TerritoryMonsterBoxSpec';
import * as hexLayout from '../assets/script/core/hex/HexGridLayout';
import * as idleShakeModule from '../assets/script/framework/ui/IdleShake';

function ruleOf(cellId: number, bubbleText: string): ITerritoryChestRescueRule {
    return {
        id: cellId, cellId, monsterBoxId: 1001, bubbleText,
        dialogId: 'D14', afterDialogId: 'D15', heroCardId: 1001,
        addRewards: [], unlockFeature: 'hero',
    };
}

/**
 * 已花银币激活（巡逻野怪已经站在场上）—— 气泡的硬前提，与 `buildTerritoryMonsterPatrols`
 * 同一句判据（`isCellUnlocked || isOwned`）。用户 2026-12-08：「救救我的气泡提前展示了，
 * 应该是消耗了银币激活巡逻野怪后同步展示」。
 */
const ACTIVATED = { isCellUnlocked: () => true, isOwned: () => false };
const NOT_ACTIVATED = { isCellUnlocked: () => false, isOwned: () => false };
const PASSED = { isAreaPassed: () => true, ...ACTIVATED };
const NOT_PASSED = { isAreaPassed: () => false, ...ACTIVATED };

test('救援气泡：未通过时按表里的文案挂，通过后收掉', () => {
    const rules = new Map([[387, ruleOf(387, '救救我！')]]);
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, NOT_PASSED, [387]),
        [{ cellId: 387, text: '救救我！' }], '箱子还盖着 ⇒ 头顶必须挂着这句');
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, PASSED, [387]), [],
        '救完就不喊了（与 rescueHeroes 互为补集）');
});

test('救援气泡：格还压在云底下（未揭示）⇒ 不挂 —— 关卡 1-1 没通不许提前喊救命', () => {
    // 用户 12-08：1-1 还没通过，那句「救救我」已经飘在云上了。
    // 第 1 章 387 的前置就是 1-1 那格 327 —— 没通 ⇒ 387 不揭示 ⇒ 不该喊。
    const rules = new Map([[387, ruleOf(387, '救救我！')]]);
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, NOT_PASSED, []), [],
        '一格都没露 ⇒ 一颗气泡都不建');
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, NOT_PASSED, [327, 328, 367]).map((bubble) => bubble.cellId), [],
        '露出来的是关卡格与出生格，不是 387 ⇒ 它还在云里，不喊');
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, NOT_PASSED, [327, 387]).map((bubble) => bubble.cellId), [387],
        '露出 + 已经花银币翻开 ⇒ 喊（露只是云散了，翻开才是野怪上场）');
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, NOT_PASSED), [],
        '老夹具不传集合 ⇒ 宁可一颗都不画，也不能反过来提前泄底');
});

test('救援气泡：没花银币激活、也没预告披露 ⇒ 不喊（老口径仍然成立）', () => {
    // 用户 2026-12-08 原话：「救救我的气泡提前展示了，应该是消耗了银币激活巡逻野怪后同步展示」。
    // 2026-12-14 第 207 批把这个前提**放宽**成「或已在预告披露期」（见下一条），
    // 但「什么都不满足就不许喊」这条底线不变 —— 老章节 / 老夹具不传 `previewCells` 时走的就是这里。
    const rules = new Map([[387, ruleOf(387, '救救我！')]]);
    const locked = { isAreaPassed: () => false, ...NOT_ACTIVATED };
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, locked, [387]), [],
        '露出来但没翻开、也没预告 ⇒ 一颗气泡都不建');
    assert.deepEqual(
        buildTerritoryChestRescueBubbles(rules, { isAreaPassed: () => false, isCellUnlocked: () => false, isOwned: () => true }, [387])
            .map((bubble) => bubble.cellId),
        [387],
        '已占领（owned）也算激活 —— 与 buildTerritoryMonsterPatrols 同一句判据',
    );
});

test('★预告披露期就喊（第 207 批）：箱子还没解锁、野怪没上场，也要提前露出「救救我」', () => {
    // 用户 2026-12-14：*「1001 巡逻野怪宝箱预告优化，提前披露出 宝箱 icon 和救救我的对话气泡」*。
    // 第 1 章 267（女主格，2026-12-21 起宝箱挪去 247）由预告表 `previewId 11` 披露（第 212 批起 `requirePreviewId = 0` ⇒ 进入游戏即披露，与 1-1 同拍），
    // 此刻它还在锁态（`requiredOpenedCellCount = 15` 往往没凑够）⇒ 这一句就是引玩家过去的钩子。
    const rules = new Map([[387, ruleOf(387, '救救我！')]]);
    const locked = { isAreaPassed: () => false, ...NOT_ACTIVATED };
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, locked, [387], [387]),
        [{ cellId: 387, text: '救救我！' }], '已披露 + 没解锁 ⇒ 喊（口径从「野怪上场」提前到「地块披露」）');
    // 云还没散（不在 `revealedCells`）时，`previewCells` 里写着也不许喊 —— 揭示闸优先。
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, locked, [], [387]), [],
        '预告集合不能绕过揭示闸：格子还在云底下就喊，正是 12-08 那条 bug 的方向');
    // 通过之后即使还在预告集合里，也不喊（与 rescueHeroes 互为补集）。
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, { isAreaPassed: () => true, ...NOT_ACTIVATED }, [387], [387]), [],
        '片区通过 ⇒ 气泡收、主角站出来');
    // 同一片区的兄弟格不在救援表里 ⇒ 披露也不喊。
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, locked, [226, 246, 247], [226, 246, 247]), [],
        '只有救援表那一格有这句台词');
});

test('救援气泡：只认救援表的格，同组另外三格保持安静', () => {
    // 第 1 章 1001 组四格：346 / 366 / 387 / 368，表里只配了 387。
    const rules = new Map([[387, ruleOf(387, '救救我！')]]);
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, NOT_PASSED, [346, 366, 387, 368])
        .map((bubble) => bubble.cellId), [387], '四格都露了，也只喊配了文案的那一格');
});

test('救援气泡：文案空 / 空白 ⇒ 不挂（只播台词的格），表空 ⇒ 空数组', () => {
    assert.deepEqual(buildTerritoryChestRescueBubbles(new Map([[387, ruleOf(387, '   ')]]), NOT_PASSED, [387]), []);
    assert.deepEqual(buildTerritoryChestRescueBubbles(null, NOT_PASSED, [387]), []);
    assert.deepEqual(buildTerritoryChestRescueBubbles(new Map(), NOT_PASSED, [387]), []);
});

test('救援气泡：多格时按格号排（表序变了不会让视图反复重建）', () => {
    const rules = new Map([[500, ruleOf(500, '救救我')], [387, ruleOf(387, '救救我')]]);
    assert.deepEqual(buildTerritoryChestRescueBubbles(rules, NOT_PASSED, [387, 500]).map((bubble) => bubble.cellId), [387, 500]);
});

test('救援气泡：落点压在「这一格的模型可见顶」上 2px（与条件气泡同一把尺）', () => {
    // 2026-12-11 第 186c 批：用户口径「气泡在模型上方，间隔 2px，适配每个模型的高度」。
    // 两颗气泡在同一格交替 ⇒ 落点必须同源，否则切换那一拍会跳。
    assert.equal(TERRITORY_RESCUE_BUBBLE_MODEL_GAP_PX, 2, '空隙 2px');
    assert.equal(TERRITORY_RESCUE_BUBBLE_SCALE, 1.5, '「救救我！」气泡底图 + 字体整体放大 1.5 倍');
    const scaledHalf = TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT * TERRITORY_RESCUE_BUBBLE_SCALE / 2;
    assert.equal(territoryRescueBubbleLiftOf(48), 48 + 2 + scaledHalf, '模型顶 48 ⇒ 气泡中心 = 顶 + 2 + 放大后半高');
    assert.equal(territoryRescueBubbleLiftOf(null), 2 + scaledHalf, '拿不到模型顶 ⇒ 贴格心，不飘');
    assert.equal(territoryRescueBubbleLiftOf(Number.NaN), 2 + scaledHalf, 'NaN 不许乘出 NaN 坐标');
    assert.equal(territoryRescueBubbleLiftOf(-10), 2 + scaledHalf, '负值按 0');
    assert.equal(territoryRescueBubbleLiftOf(70) - territoryRescueBubbleLiftOf(40), 30,
        '模型高 30px ⇒ 气泡跟着抬 30px（1:1）');
    // 气泡下沿必须正好落在模型顶上 2px —— 放大后仍不许沉进模型里。
    assert.equal(territoryRescueBubbleLiftOf(48) - scaledHalf, 48 + TERRITORY_RESCUE_BUBBLE_MODEL_GAP_PX);
    assert.equal(territoryRescueBubbleWidth(0), TERRITORY_DECORATION_BUBBLE_MIN_WIDTH,
        '量不到字宽时退回最小宽（与野怪 / 装饰说明气泡同一把尺）');
});

/** 视图里建出来的节点记账（沙箱里没有引擎）。 */
interface IFakeBubbleNode {
    name: string;
    layer: number;
    active: boolean;
    isValid: boolean;
    position: { x: number; y: number };
    scale: { x: number; y: number; z: number };
    components: string[];
    sprite: { spriteFrame: unknown; type: number; sizeMode: number } | null;
    label: { string: string; enableOutline: boolean; outlineWidth: number; color: unknown } | null;
    parent: IFakeBubbleNode | null;
    setParent(parent: IFakeBubbleNode): void;
    setPosition(x: number, y: number): void;
    setScale(x: number, y: number, z?: number): void;
    addComponent(ctor: { name: string }): unknown;
    destroy(): void;
}

interface IBubbleViewLike {
    sync(layout: unknown, bubbles: readonly ITerritoryChestRescueBubble[], frame: unknown): void;
    step(dt: number): void;
    clear(): void;
    readonly hasVisuals: boolean;
}

/**
 * `TerritoryChestRescueBubbleView` 的 cc 桩：只记账「加了什么组件、写在哪」。
 *
 * 断言里要读的三件事都在这里：`components`（不许有 Button —— 气泡不能吞掉"点地块"）、
 * `position`（落点 + 抖动）、`sprite.spriteFrame`（底图用的是米白 `decor_bubble`）。
 */
function createBubbleSandbox(): { view: IBubbleViewLike; nodes: IFakeBubbleNode[] } {
    const nodes: IFakeBubbleNode[] = [];
    class FakeColor {
        static BLACK = new FakeColor(0, 0, 0, 255);
        constructor(public r = 255, public g = 255, public b = 255, public a = 255) {}
    }
    class FakeTransform {
        contentSize = { width: 88, height: TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT };
        setContentSize(width: number, height: number) {
            this.contentSize = { width, height };
        }
    }
    class FakeSprite {
        static Type = { SLICED: 1 };
        static SizeMode = { CUSTOM: 0 };
        spriteFrame: unknown = null;
        type = FakeSprite.Type.SLICED;
        sizeMode = FakeSprite.SizeMode.CUSTOM;
    }
    class FakeLabel {
        static HorizontalAlign = { CENTER: 1 };
        static VerticalAlign = { CENTER: 1 };
        static Overflow = { NONE: 0, SHRINK: 2 };
        string = '';
        fontSize = 16;
        lineHeight = 20;
        isBold = true;
        spacingX = 0;
        horizontalAlign = 1;
        verticalAlign = 1;
        color: unknown = FakeColor.BLACK;
        enableOutline = false;
        outlineWidth = 0;
        overflow = FakeLabel.Overflow.SHRINK;
        updateRenderData() {
            this.updateRenderDataHook?.();
        }
        updateRenderDataHook?: () => void;
    }
    class FakeNode implements IFakeBubbleNode {
        name = '';
        layer = 1;
        active = true;
        isValid = true;
        position = { x: 0, y: 0, z: 0 };
        scale = { x: 1, y: 1, z: 1 };
        components: string[] = [];
        sprite: FakeSprite | null = null;
        label: FakeLabel | null = null;
        parent: FakeNode | null = null;
        private readonly compMap = new Map<unknown, unknown>();
        constructor(name = '') {
            this.name = name;
            if (name === 'TerritoryMonsterBubble') nodes.push(this);
        }
        setParent(parent: FakeNode) {
            this.parent = parent;
            parent.children.push(this);
        }
        children: FakeNode[] = [];
        setPosition(x: number, y: number, z = 0) {
            this.position = { x, y, z };
        }
        setScale(x: number, y: number, z = 1) {
            this.scale = { x, y, z };
        }
        attachComponent<T>(ctor: unknown, inst: T): T {
            this.compMap.set(ctor, inst);
            return inst;
        }
        getComponent<T>(ctor: unknown): T | null {
            return (this.compMap.get(ctor) as T) ?? null;
        }
        addComponent(ctor: { name: string }) {
            this.components.push(ctor.name);
            if (ctor.name === 'FakeTransform') return this.attachComponent(ctor, new FakeTransform());
            if (ctor.name === 'FakeSprite') return this.attachComponent(ctor, (this.sprite = new FakeSprite()));
            if (ctor.name === 'FakeLabel') return this.attachComponent(ctor, (this.label = new FakeLabel()));
            return {};
        }
        destroy() {
            this.isValid = false;
        }
    }
    const FAKE_PREFAB = { __kind: 'MonsterBubblePrefab' };
    const ccStub = {
        _decorator: { ccclass: () => (v: unknown) => v, property: () => () => undefined },
        Component: class {},
        CCFloat: Number,
        Color: FakeColor,
        Label: FakeLabel,
        Node: FakeNode,
        Prefab: class {},
        Sprite: FakeSprite,
        UITransform: FakeTransform,
        instantiate: (prefab: unknown) => {
            if (prefab !== FAKE_PREFAB) throw new Error('unexpected prefab');
            const node = new FakeNode('TerritoryMonsterBubble');
            const viewTransform = node.addComponent(FakeTransform) as FakeTransform;
            const bgSprite = node.addComponent(FakeSprite) as FakeSprite;
            const textNode = new FakeNode('Text');
            textNode.setParent(node);
            const textTransform = textNode.addComponent(FakeTransform) as FakeTransform;
            textTransform.setContentSize(56, 20);
            const textLabel = textNode.addComponent(FakeLabel) as FakeLabel;
            textLabel.updateRenderDataHook = () => {
                textTransform.setContentSize(textLabel.string.length * 16, 20);
            };
            const viewComp = new RealBubbleView();
            viewComp.node = node;
            viewComp.viewTransform = viewTransform;
            viewComp.bgSprite = bgSprite;
            viewComp.textTransform = textTransform;
            viewComp.textLabel = textLabel;
            node.attachComponent(RealBubbleView, viewComp);
            return node;
        },
    };
    const bubbleViewLoaded = loadTsModule<{ TerritoryMonsterBubbleView: new () => any }>(
        'assets/script/app/territory/view/TerritoryMonsterBubbleView.ts',
        { modules: { cc: ccStub, '../model/TerritoryLevelBubble': levelBubbleModule } },
    );
    assert.deepEqual(bubbleViewLoaded.unresolved, []);
    const RealBubbleView = bubbleViewLoaded.exports.TerritoryMonsterBubbleView;

    const loaded = loadTsModule<{ TerritoryChestRescueBubbleView: new (parent: unknown, prefab: unknown) => IBubbleViewLike }>(
        'assets/script/app/territory/view/TerritoryChestRescueBubbleView.ts', { modules: {
            cc: ccStub,
            '/IdleShake': idleShakeModule,
            '/TerritoryChestRescueBubble': rescueBubbleModule,
            '/TerritoryChestBubble': chestBubbleModule,
            '/TerritoryLevelBubble': levelBubbleModule,
            '/TerritoryMonsterBubble': monsterBubbleModule,
            '/TerritoryMonsterBoxSpec': monsterBoxSpecModule,
            '/HexGridLayout': hexLayout,
            './TerritoryMonsterBubbleView': { TerritoryMonsterBubbleView: RealBubbleView },
        } });
    assert.deepEqual(loaded.unresolved, [], '桩表必须完整（别静默 return {}）');
    const root = new FakeNode('Root') as unknown as { layer: number };
    const view = new loaded.exports.TerritoryChestRescueBubbleView(root, FAKE_PREFAB);
    return { view, nodes };
}

test('视图：按格心 + 抬升落位、底图用米白气泡、不许挂 Button（别吞掉"点地块"）', () => {
    const { view, nodes } = createBubbleSandbox();
    const layout = { points: new Map([[387, { x: 100, y: 200 }]]) };
    const frame = { name: 'decor_bubble' };
    view.sync(layout, [{ cellId: 387, text: '救救我！' }], frame, null, () => 48);
    assert.equal(nodes.length, 1);
    assert.deepEqual({ x: nodes[0].position.x, y: nodes[0].position.y },
        { x: 100, y: 200 + territoryRescueBubbleLiftOf(48) },
        '落点 = 格心 + (模型顶 48 + 2px + 半高) —— 压在宝箱顶上');
    assert.deepEqual(nodes[0].components.sort(), ['FakeSprite', 'FakeTransform'],
        '气泡只许有图与尺寸：挂 Button 会把"点地块进引导"挡掉');
    assert.equal(nodes[0].sprite?.spriteFrame, frame, '底图与野怪 / 说明气泡共用米白 decor_bubble');
    assert.equal(nodes[0].sprite?.type, 1, '九宫格：短文案不许把圆角压扁');
    assert.deepEqual(nodes[0].scale, { x: 1.5, y: 1.5, z: 1 },
        '「救救我！」整颗气泡（底图 UI + 文字）通过根节点缩放一起放大 1.5 倍');
    // 字号 / 文案挂在气泡的 `Text` 子节点上（气泡根只有 Sprite + UITransform）。
    const text = nodes[0].children[0];
    assert.equal(text.label?.string, '救救我！');
    assert.equal(text.label?.enableOutline, false, '白底黑字不描边（16 号字描边会糊）');
    assert.equal(view.hasVisuals, true);
    view.clear();
    assert.equal(nodes[0].isValid, false, '换章 / 关面板要收干净');
});

test('视图：间歇抖动（晃 0.3s + 停 3s）写 x 位移，静止段回原位；气泡常驻不隐', () => {
    const { view, nodes } = createBubbleSandbox();
    const layout = { points: new Map([[387, { x: 100, y: 200 }]]) };
    view.sync(layout, [{ cellId: 387, text: '救救我！' }], { name: 'decor_bubble' }, null, () => 48);
    const baseX = nodes[0].position.x;
    // 摇晃段末尾：因子非 0，偏移不超过设定的幅度。
    view.step(UI_IDLE_SHAKE_SECONDS * 0.5);
    const swinging = Math.abs(nodes[0].position.x - baseX);
    assert.ok(swinging > 0 && swinging <= TERRITORY_CHEST_BUBBLE_SHAKE_PX + 1e-9,
        `摇晃幅度必须落在 ±${TERRITORY_CHEST_BUBBLE_SHAKE_PX} 内（实得 ${swinging}）`);
    assert.equal(nodes[0].position.y, 200 + territoryRescueBubbleLiftOf(48), '抖动只走 x，不上下飘');
    // 静止段：因子恒 0 ⇒ 精确回位（1e-6 的浮点尾巴已被 model 归零）。
    view.step(UI_IDLE_SHAKE_PAUSE_SECONDS);
    assert.equal(nodes[0].position.x, baseX, '停下那一刻必须正好在原位（否则读作"一直在抖"）');
    // 常驻：过了一整轮周期也不隐（与野怪那句 "露 3 藏 12" 不是一回事）。
    view.step(30);
    assert.equal(nodes[0].active, true, '这一句是"箱子里面有人"的状态，不是顺口一句');
    assert.equal(uiIdleShakeFactor(UI_IDLE_SHAKE_SECONDS + UI_IDLE_SHAKE_PAUSE_SECONDS / 2), 0);
});

test('视图：重画时跟着格心走；通过后（空集合）当场收掉', () => {
    const { view, nodes } = createBubbleSandbox();
    const layout = { points: new Map([[387, { x: 100, y: 200 }]]) };
    const frame = { name: 'decor_bubble' };
    view.sync(layout, [{ cellId: 387, text: '救救我！' }], frame);
    layout.points.set(387, { x: 140, y: 260 });
    view.sync(layout, [{ cellId: 387, text: '救救我！' }], frame);
    assert.equal(nodes.length, 1, '同格同文案复用同一个节点（别每帧重建）');
    assert.equal(nodes[0].position.x, 140, '换章 / 滚动后落点重写');
    view.sync(layout, [], frame);
    assert.equal(nodes[0].isValid, false, '救援通过 ⇒ 气泡消失（同一拍主角站出来）');
    assert.equal(view.hasVisuals, false);
});

test('接线：地图把气泡挂徽标层（压在宝箱之上）、每帧推时钟、换章收干净', () => {
    const source = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
    assert.match(source, /new TerritoryChestRescueBubbleView\(\s*this\.stationBadgeLayer,\s*this\.monsterBubblePrefab\s*\)/,
        '必须挂 StationBadgeLayer 并复用公共气泡预制体');
    assert.match(source, /input\.rescueBubbles/, '渲染输入要带气泡集合');
    assert.match(source, /this\.rescueBubbleView\.step\(dt\)/, 'update 里推抖动时钟');
    const resetCalls = (source.match(/^\s+this\.rescueBubbleView\?\.clear\(\);/gm) ?? []).length;
    assert.equal(resetCalls, 2, '两处重置（onDestroy / 换章）都要收（`else` 分支那行不算重置）');
    const state = readFileSync('assets/script/app/territory/application/TerritoryViewState.ts', 'utf8');
    assert.match(state, /rescueBubbles: progress/, '与主角同一份进度快照，同一拍翻');
    assert.match(state, /buildTerritoryChestRescueBubbles\(\s*state\.chestRescueRules, progress, state\.revealedCells, state\.previewCells,\s*patrolPassedCells,?\s*\)/,
        '揭示集合 + 预告披露 + 片区通过集合都要传下去 —— 少揭示那一参：387 没露就在云上喊「救救我」；'
        + '少预告那一参：披露期（还没解锁）就一句都不喊；少通过那一参：片区打完后 267 女主收起了气泡还挂着');
    // 12-08 的错象就在这一环：视图侧的接线（上面那些）全对，但页面没把集合传下去 ⇒
    // `input.rescueBubbles` 恒 undefined ⇒ 视图每帧走 `else clear()`，气泡一个都不建。
    const page = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
    assert.match(page, /rescueBubbles:\s*state\.rescueBubbles/,
        '页面必须把 state.rescueBubbles 放进渲染输入');
});
