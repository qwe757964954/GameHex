/**
 * 巡逻宝箱「救援主角跳出箱」—— 曲线口径 + 视图行为 + 接线。
 *
 * 用户 12-08 需求：「通过关卡开出宝箱后的奖励动画，主角从宝箱的位置生成
 * （缩小放大，形成跳出来的动画感受），动画结束播放强制引导」。
 *
 * 这里钉四件事：
 * ① 曲线端点精确：`0 → 1.15 → 1`，非法入参给 0（`setScale(NaN)` 会让节点整块消失）；
 * ② 只播一次、播完 scale 精确回到基准（不留 1.0000001 的尾巴）；
 * ③ 主角还没建出来时 `playPop` 返回 `false`（队列只留一份，在 `TerritoryMapView`）；
 * ④ 接线：开箱交棒点名 → 弹出播完 → 播 `afterDialogId` 那句旁支引导。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    TERRITORY_RESCUE_HERO_POP_OVERSHOOT,
    TERRITORY_RESCUE_HERO_POP_SECONDS,
    territoryRescueHeroPopScale,
} from '../assets/script/app/territory/model/TerritoryChestRescueHero';
import { HEX_GRID_CONTENT_LIFT, HEX_GRID_FACE_HEIGHT } from '../assets/script/core/hex/HexGridLayout';
import { loadTsModule } from './helpers/cc-sandbox';

import * as rescueHeroModule from '../assets/script/app/territory/model/TerritoryChestRescueHero';
import * as cardIdleAttackModule from '../assets/script/app/territory/model/TerritoryCardIdleAttack';
import * as hexLayout from '../assets/script/core/hex/HexGridLayout';
import * as territoryViewUtilModule from '../assets/script/app/territory/view/TerritoryViewUtil';

// ============================================================
// 一、曲线
// ============================================================

test('弹出曲线：从 0 长到 1.15 再收在 1（端点精确）', () => {
    assert.equal(territoryRescueHeroPopScale(0), 0, 't=0 必须从"缩没"起，别先露一帧站好的人');
    assert.equal(territoryRescueHeroPopScale(TERRITORY_RESCUE_HERO_POP_SECONDS), 1);
    assert.equal(territoryRescueHeroPopScale(TERRITORY_RESCUE_HERO_POP_SECONDS * 3), 1,
        '超时也恒 1（节点 scale 不许停在 1.0000001）');
    // 峰值必须真的冲过 1：不过冲就读成"淡入放大"，不是"蹦出来"。
    let peak = 0;
    for (let ms = 0; ms <= TERRITORY_RESCUE_HERO_POP_SECONDS * 1000; ms += 1) {
        peak = Math.max(peak, territoryRescueHeroPopScale(ms / 1000));
    }
    assert.ok(Math.abs(peak - TERRITORY_RESCUE_HERO_POP_OVERSHOOT) < 1e-6,
        `峰值应等于过冲倍数 ${TERRITORY_RESCUE_HERO_POP_OVERSHOOT}，实得 ${peak}`);
});

test('弹出曲线：非法入参给 0（NaN / 负数不许写进 setScale）', () => {
    assert.equal(territoryRescueHeroPopScale(Number.NaN), 0);
    assert.equal(territoryRescueHeroPopScale(-1), 0);
    // Infinity 也是非法值（照 NaN 处理）：宁可这一帧不弹，也不要写一个无穷 scale。
    assert.equal(territoryRescueHeroPopScale(Number.POSITIVE_INFINITY), 0);
});

// ============================================================
// 二、视图
// ============================================================

interface IFakeHeroNode {
    name: string;
    layer: number;
    isValid: boolean;
    parent: IFakeHeroNode | null;
    children: IFakeHeroNode[];
    scale: { x: number; y: number; z: number };
    position: { x: number; y: number };
    skeleton: FakeSkeleton | null;
    setParent(parent: IFakeHeroNode): void;
    setPosition(x: number, y: number, z?: number): void;
    setScale(x: number, y: number, z: number): void;
    getSiblingIndex(): number;
    setSiblingIndex(index: number): void;
    getComponent(ctor: unknown): unknown;
    getComponentInChildren(ctor: unknown): unknown;
    addComponent(ctor: unknown): unknown;
    destroy(): void;
}

class FakeSkeleton {
    static next: FakeSkeleton | null = null;
    skeletonData: unknown = {
        getRuntimeData: () => ({ height: 100, animations: [{ name: 'idle' }, { name: 'attack' }] }),
    };
    clip = '';
    loop = false;
    setAnimation(_track: number, clip: string, loop: boolean) {
        this.clip = clip;
        this.loop = loop;
    }
}

interface IHeroViewLike {
    sync(layout: unknown, heroes: readonly { cellId: number; cardId: number }[],
        prefabs: ReadonlyMap<number, unknown>, sizes: ReadonlyMap<number, number>): void;
    playPop(cellId: number): boolean;
    hasVisual(cellId: number): boolean;
    setPopSettledHandler(handler: ((cellId: number) => void) | null): void;
    step(dt: number): void;
    clear(): void;
    modelTopOffset(cellId: number): number | null;
    readonly hasVisuals: boolean;
}

interface IHeroSandbox {
    view: IHeroViewLike;
    nodes: IFakeHeroNode[];
    baseScale: number;
    prefabs: ReadonlyMap<number, unknown>;
    sizes: ReadonlyMap<number, number>;
}

function createHeroSandbox(): IHeroSandbox {
    const nodes: IFakeHeroNode[] = [];
    class FakeNode implements IFakeHeroNode {
        name = '';
        layer = 1;
        isValid = true;
        parent: IFakeHeroNode | null = null;
        children: IFakeHeroNode[] = [];
        scale = { x: 1, y: 1, z: 1 };
        position = { x: 0, y: 0 };
        skeleton: FakeSkeleton | null = null;
        constructor(name = '') {
            this.name = name;
            if (name === 'Hero') nodes.push(this);
        }
        setParent(parent: IFakeHeroNode) {
            this.parent = parent;
            parent.children.push(this);
        }
        setPosition(x: number, y: number) {
            this.position = { x, y };
        }
        setScale(x: number, y: number, z: number) {
            this.scale = { x, y, z };
        }
        getSiblingIndex() {
            return this.parent ? this.parent.children.indexOf(this) : 0;
        }
        setSiblingIndex(index: number) {
            const siblings = this.parent?.children;
            if (!siblings) return;
            const from = siblings.indexOf(this);
            if (from < 0) return;
            siblings.splice(from, 1);
            siblings.splice(index, 0, this);
        }
        getComponent(ctor: unknown) {
            return ctor === FakeTransform ? new FakeTransform() : null;
        }
        getComponentInChildren(ctor: unknown) {
            if (ctor !== FakeSkeleton) return null;
            return (this.skeleton ??= FakeSkeleton.next ?? new FakeSkeleton());
        }
        addComponent() {
            return {};
        }
        destroy() {
            this.isValid = false;
        }
    }
    class FakeTransform {}
    const prefab = { make: () => new FakeNode('Hero') };
    const loaded = loadTsModule<{ TerritoryChestRescueHeroView: new (parent: unknown) => IHeroViewLike }>(
        'assets/script/app/territory/view/TerritoryChestRescueHeroView.ts', { modules: {
            cc: {
                instantiate: (item: { make(): IFakeHeroNode }) => item.make(),
                Node: FakeNode,
                sp: { Skeleton: FakeSkeleton },
                UITransform: FakeTransform,
            },
            '/HexGridLayout': hexLayout,
            // 模型侧只用到锚点节点名（纯常量）：直接给字面量，别把整条气泡链拖进沙盒。
            '/TerritoryConditionBubble': { TERRITORY_MODEL_BUBBLE_ANCHOR: 'bubbleAnchor' },
            // 沙盒骨架没有 artboard（`FakeSkeleton` 只给 height）⇒ 真实实现会走兜底；
            // 这里直接给兜底值 = 「原点在骨架中心」的老口径（真实 artboard 读数在 BOSS 测试里钉过）。
            '/TerritoryBossGuardView': { bossGuardVisibleTop: (_box: unknown, _scale: number, fallback: number) => fallback },
            '/TerritoryChestRescueHero': rescueHeroModule,
            // 呼吸 10s ↔ 攻击 1 次的切段状态：用真实纯函数（不复制算法）。
            '/TerritoryCardIdleAttack': cardIdleAttackModule,
            // 待机片名解析与 BOSS 守卫共用一份（`resolveIdleSkeletonClip`）。
            '/TerritoryViewUtil': territoryViewUtilModule,
        } });
    assert.deepEqual(loaded.unresolved, [], '桩表必须完整（漏桩＝测空气）');
    const root = new FakeNode('Root');
    const view = new loaded.exports.TerritoryChestRescueHeroView(root);
    const prefabs = new Map<number, unknown>([[1001, prefab]]);
    const sizes = new Map<number, number>([[1001, 1]]);
    // 基准 scale 与视图同一条公式：格面高 × 0.8 / 骨架高 × 策划体型。
    const baseScale = HEX_GRID_FACE_HEIGHT * 0.8 / 100;
    return { view, nodes, baseScale, prefabs, sizes };
}

test('视图：主角站定后 playPop 从 0 长起来，播完 scale 精确回到基准', () => {
    const sandbox = createHeroSandbox();
    const { view, nodes } = sandbox;
    const settled: number[] = [];
    view.setPopSettledHandler((cellId) => settled.push(cellId));
    view.sync({ points: new Map([[387, { x: 100, y: 200 }]]) },
        [{ cellId: 387, cardId: 1001 }], sandbox.prefabs, sandbox.sizes);
    assert.equal(nodes.length, 1);
    assert.ok(Math.abs(nodes[0].scale.x - sandbox.baseScale) < 1e-9, '建出来先按基准站好');

    assert.equal(view.playPop(387), true);
    assert.deepEqual(nodes[0].scale, { x: 0, y: 0, z: 1 }, '起播第一帧缩到 0（从箱子里长出来）');
    view.step(0.1);
    assert.ok(nodes[0].scale.x > 0 && nodes[0].scale.x < sandbox.baseScale * TERRITORY_RESCUE_HERO_POP_OVERSHOOT,
        '上升段在基准与过冲之间');
    assert.deepEqual(settled, [], '中途不回调');
    view.step(TERRITORY_RESCUE_HERO_POP_SECONDS);
    assert.equal(nodes[0].scale.x, sandbox.baseScale, '收尾精确写回基准，不留浮点尾巴');
    assert.equal(nodes[0].scale.y, sandbox.baseScale);
    assert.deepEqual(settled, [387], '播完回调一次（页面拿它接 D15）');
    // 再推也不重复回调、不重播。
    view.step(1);
    assert.deepEqual(settled, [387]);
    assert.equal(view.playPop(387), true, '已播完算"已受理"，别让调用方无限重试');
    assert.deepEqual(nodes[0].scale, { x: sandbox.baseScale, y: sandbox.baseScale, z: 1 });
});

test('视图：主角还没建出来时 playPop 返回 false（队列归 MapView，别两边各存一份）', () => {
    const sandbox = createHeroSandbox();
    const { view } = sandbox;
    assert.equal(view.playPop(387), false);
    assert.equal(view.hasVisual(387), false);
    view.sync({ points: new Map([[387, { x: 100, y: 200 }]]) },
        [{ cellId: 387, cardId: 1001 }], sandbox.prefabs, sandbox.sizes);
    assert.equal(view.hasVisual(387), true);
    assert.equal(view.playPop(999), false, '同组另外三格没有主角，点了也不许冒人');
});

test('视图：换章 clear 之后没有残留主角 / 不会对着旧节点弹', () => {
    const sandbox = createHeroSandbox();
    const { view, nodes } = sandbox;
    view.sync({ points: new Map([[387, { x: 100, y: 200 }]]) },
        [{ cellId: 387, cardId: 1001 }], sandbox.prefabs, sandbox.sizes);
    view.playPop(387);
    view.clear();
    assert.equal(view.hasVisuals, false);
    assert.equal(nodes[0].isValid, false);
    assert.equal(view.playPop(387), false, '新章还没建节点 ⇒ 拒收');
});

// ============================================================
// 三、接线
// ============================================================

test('接线：地图视图提供"点名 / 回调 / 每帧推进 / 换章清队列"', () => {
    const source = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
    assert.match(source, /playRescueHeroPop\(cellId: number\): boolean \{/, '页面要有点名的入口');
    assert.match(source, /setRescueHeroPopSettledHandler\(handler: \(\(cellId: number\) => void\) \| null\): void \{/,
        '播完要回调页面（接 D15）');
    assert.match(source, /private readonly rescueHeroPops = new Set<number>\(\);/, '待起播队列只有一份');
    assert.match(source, /if \(this\.rescueHeroView\?\.hasVisuals\) this\.rescueHeroView\.step\(dt\);/,
        'update 里要推进弹出（否则永远停在 0）');
    assert.equal((source.match(/this\.rescueHeroPops\.clear\(\);/g) ?? []).length, 2,
        '两处重置（销毁 / 换章）都要清队列');
    assert.match(source, /if \(!this\.rescueHeroView\.hasVisual\(cellId\)\) continue;/,
        '队列里的格要等主角建出来才起播');
});

test('接线：开箱交棒点名弹出，播完播 afterDialogId 那句旁支引导', () => {
    const source = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
    assert.match(source, /this\.mapView\.setRescueHeroPopSettledHandler\(\(cellId\) => this\.playRescueAfterDialog\(cellId\)\);/,
        '回调要接到"播那句台词"上');
    assert.match(source, /if \(this\.rescueAfterDialogOf\(cellId\)\) this\.mapView\.playRescueHeroPop\(cellId\);/,
        '开箱交棒那一拍才弹出（起播时会被盖层与推镜吞掉）');
    assert.match(source, /private rescueAfterDialogOf\(cellId: number\): string \{[\s\S]{0,220}?rule\?\.afterDialogId \?\? ''/,
        '台词组只认救援表，页面不写死 D15');
    assert.match(source, /private playRescueAfterDialog\(cellId: number\): void \{[\s\S]{0,200}?requestGuideEventStep\(dialogId\);/,
        '走旁支引导的统一入口（不手拼事件名）');
});

test('接线：只有救援格（表里有 afterDialogId）才弹出，同组另外三格不看这段', () => {
    const source = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
    const body = /private rescueAfterDialogOf\(cellId: number\): string \{([\s\S]*?)\n    \}/.exec(source);
    assert.ok(body, '必须有 rescueAfterDialogOf');
    assert.match(body[1], /chestRescueRules\?\.get\(Number\(cellId\)\)/, '判据取救援表（不是 battleId）');
});

// 与视图无关但常被一起改动的常量：留一条「抬升没被覆盖」的哨兵。
test('主角落点抬升仍在格面之上（弹出动画不许改基准位置）', () => {
    assert.ok(HEX_GRID_CONTENT_LIFT > 0);
    assert.ok(HEX_GRID_FACE_HEIGHT > 0);
});

test('★★ 模型顶：主角可见顶 = 落点抬升 + 骨架半高（气泡据此躲开角色头顶）', () => {
    const sandbox = createHeroSandbox();
    sandbox.view.sync({ points: new Map([[387, { x: 100, y: 200 }]]) },
        [{ cellId: 387, cardId: 1001 }], sandbox.prefabs, sandbox.sizes);
    const top = sandbox.view.modelTopOffset(387);
    // 沙盒骨架没有 artboard ⇒ `bossGuardVisibleTop` 走兜底 `height / 2`（见桩表注释）。
    assert.ok(top !== null, '站了角色就必须给得出模型顶');
    assert.ok(Math.abs((top as number) - (HEX_GRID_CONTENT_LIFT + HEX_GRID_FACE_HEIGHT * 0.8 / 2)) < 1e-9,
        '顶 = 落点抬升 + 骨架半高，与「原点在骨架中心」的摆放逐像素一致');
    assert.equal(sandbox.view.modelTopOffset(9), null,
        '这一格没有角色 ⇒ null（气泡退回站点 / 卡牌那两个来源，不会凭空抬高）');
});
