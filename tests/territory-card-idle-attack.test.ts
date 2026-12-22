/**
 * 领地卡牌角色（预告格卡牌形象 / 救援主角）动画交替：
 * 呼吸待机（`idle`）10s → 播放 1 次攻击（`attack`）→ 回呼吸 10s，循环。
 *
 * 用户 2026-12-17：「卡牌角色 播放动画优化：呼吸动画和攻击动画交替播放，
 * 呼吸待机播放 10s，播放 1 次攻击攻击动画」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    createTerritoryCardIdleAttackState,
    stepTerritoryCardIdleAttack,
    TERRITORY_CARD_ATTACK_FALLBACK_SECONDS,
    TERRITORY_CARD_IDLE_SECONDS,
    territoryCardAttackSecondsOf,
} from '../assets/script/app/territory/model/TerritoryCardIdleAttack';
import { loadTsModule } from './helpers/cc-sandbox';

import * as cardIdleAttackModule from '../assets/script/app/territory/model/TerritoryCardIdleAttack';
import * as rescueHeroModule from '../assets/script/app/territory/model/TerritoryChestRescueHero';
import * as hexLayout from '../assets/script/core/hex/HexGridLayout';
import * as territoryViewUtilModule from '../assets/script/app/territory/view/TerritoryViewUtil';

// ============================================================
// 一、纯状态机
// ============================================================

test('呼吸待机播满 10s 才切到攻击；攻击按一次时长播完即回呼吸', () => {
    const state = createTerritoryCardIdleAttackState();
    assert.equal(state.clip, 'idle');
    assert.equal(stepTerritoryCardIdleAttack(state, 9.9, 0.7), false, '9.9s 还在呼吸段');
    assert.equal(state.clip, 'idle');
    assert.equal(stepTerritoryCardIdleAttack(state, 0.1, 0.7), true, '满 10s 切攻击');
    assert.equal(state.clip, 'attack');
    assert.equal(stepTerritoryCardIdleAttack(state, 0.5, 0.7), false, '攻击还没播完');
    assert.equal(state.clip, 'attack');
    assert.equal(stepTerritoryCardIdleAttack(state, 0.2, 0.7), true, '攻击时长到 → 回呼吸');
    assert.equal(state.clip, 'idle');
    // 第二轮循环：再呼吸 10s 又攻击一次
    assert.equal(stepTerritoryCardIdleAttack(state, 9.5, 0.7), false);
    assert.equal(stepTerritoryCardIdleAttack(state, 0.5, 0.7), true);
    assert.equal(state.clip, 'attack');
});

test('没有攻击动画（attackSeconds <= 0 / 非有限）永远待机，不切段', () => {
    for (const attackSeconds of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const state = createTerritoryCardIdleAttackState();
        let switches = 0;
        for (let i = 0; i < 30; i += 1) if (stepTerritoryCardIdleAttack(state, 1, attackSeconds)) switches += 1;
        assert.equal(switches, 0, `attackSeconds=${attackSeconds} 不许切段`);
        assert.equal(state.clip, 'idle');
    }
});

test('非法 dt 不推进（脏帧不误切段）', () => {
    const state = createTerritoryCardIdleAttackState();
    assert.equal(stepTerritoryCardIdleAttack(state, Number.NaN, 0.7), false);
    assert.equal(stepTerritoryCardIdleAttack(state, 0, 0.7), false);
    assert.equal(stepTerritoryCardIdleAttack(state, -5, 0.7), false);
    assert.equal(state.elapsed, 0);
});

test('骨架实测攻击时长缺失时用兜底 0.7s，正数实测值原样用', () => {
    assert.equal(territoryCardAttackSecondsOf(0), TERRITORY_CARD_ATTACK_FALLBACK_SECONDS);
    assert.equal(territoryCardAttackSecondsOf(Number.NaN), TERRITORY_CARD_ATTACK_FALLBACK_SECONDS);
    assert.equal(territoryCardAttackSecondsOf(-1), TERRITORY_CARD_ATTACK_FALLBACK_SECONDS);
    assert.equal(territoryCardAttackSecondsOf(0.667), 0.667);
    assert.equal(TERRITORY_CARD_IDLE_SECONDS, 10);
});

// ============================================================
// 二、视图：切段时才 setAnimation，播满 10s 播一次 attack 再回 idle
// ============================================================

interface IAnimCall { readonly clip: string; readonly loop: boolean }
interface IFakeNode {
    layer: number; isValid: boolean; parent: IFakeNode | null; children: IFakeNode[];
    scale: { x: number; y: number; z: number }; position: { x: number; y: number };
    setParent(parent: IFakeNode): void;
    setPosition(x: number, y: number, z?: number): void;
    setScale(x: number, y: number, z: number): void;
    getSiblingIndex(): number; setSiblingIndex(index: number): void;
    getComponent(ctor: unknown): unknown; getComponentInChildren(ctor: unknown): unknown;
    addComponent(ctor: unknown): unknown; destroy(): void;
}

function createViewSandbox(animations: readonly { name: string; duration?: number }[], idleOnly = false) {
    const calls: IAnimCall[] = [];
    class FakeSkeleton {
        static next: FakeSkeleton | null = null;
        skeletonData: unknown = { getRuntimeData: () => ({ height: 100, animations }) };
        setAnimation(_track: number, clip: string, loop: boolean) {
            calls.push({ clip, loop });
        }
    }
    const nodes: IFakeNode[] = [];
    class FakeNode implements IFakeNode {
        layer = 1; isValid = true; parent: IFakeNode | null = null; children: IFakeNode[] = [];
        scale = { x: 1, y: 1, z: 1 }; position = { x: 0, y: 0 }; skeleton: FakeSkeleton | null = null;
        setParent(parent: IFakeNode) { this.parent = parent; parent.children.push(this); }
        setPosition(x: number, y: number) { this.position = { x, y }; }
        setScale(x: number, y: number, z: number) { this.scale = { x, y, z }; }
        getSiblingIndex() { return this.parent ? this.parent.children.indexOf(this) : 0; }
        setSiblingIndex(index: number) {
            const siblings = this.parent?.children;
            if (!siblings) return;
            const from = siblings.indexOf(this);
            if (from < 0) return;
            siblings.splice(from, 1);
            siblings.splice(index, 0, this);
        }
        getComponent(ctor: unknown) { return ctor === FakeTransform ? {} : null; }
        getComponentInChildren(ctor: unknown) {
            if (ctor !== FakeSkeleton) return null;
            return (this.skeleton ??= FakeSkeleton.next ?? new FakeSkeleton());
        }
        addComponent() { return {}; }
        destroy() { this.isValid = false; }
        constructor() { nodes.push(this); }
    }
    class FakeTransform {}
    const prefab = { make: () => new FakeNode() };
    const loaded = loadTsModule<{
        TerritoryChestRescueHeroView: new (parent: unknown, offsetX?: number) => {
            sync(layout: unknown, heroes: readonly { cellId: number; cardId: number; idleOnly?: boolean }[],
                prefabs: ReadonlyMap<number, unknown>, sizes: ReadonlyMap<number, number>): void;
            step(dt: number): void;
            clear(): void;
            readonly hasVisuals: boolean;
        };
    }>('assets/script/app/territory/view/TerritoryChestRescueHeroView.ts', {
        modules: {
            cc: {
                instantiate: (item: { make(): IFakeNode }) => item.make(),
                Node: FakeNode,
                sp: { Skeleton: FakeSkeleton },
                UITransform: FakeTransform,
            },
            '/HexGridLayout': hexLayout,
            '/TerritoryConditionBubble': { TERRITORY_MODEL_BUBBLE_ANCHOR: 'bubbleAnchor' },
            '/TerritoryBossGuardView': { bossGuardVisibleTop: (_box: unknown, _scale: number, fallback: number) => fallback },
            '/TerritoryChestRescueHero': rescueHeroModule,
            '/TerritoryCardIdleAttack': cardIdleAttackModule,
            '/TerritoryViewUtil': territoryViewUtilModule,
        },
    });
    assert.deepEqual(loaded.unresolved, [], '桩表必须完整（漏桩＝测空气）');
    const root = new FakeNode();
    const view = new loaded.exports.TerritoryChestRescueHeroView(root);
    view.sync({ points: new Map([[332, { x: 10, y: 20 }]]) },
        [{ cellId: 332, cardId: 68011, ...(idleOnly ? { idleOnly: true } : {}) }],
        new Map([[68011, prefab]]), new Map([[68011, 1]]));
    return { view, calls, nodes };
}

test('视图：建出来先播 idle 循环；满 10s 只切一次 attack（单次不循环），播完回 idle 循环', () => {
    const { view, calls } = createViewSandbox([
        { name: 'idle', duration: 1.333 },
        { name: 'attack', duration: 0.667 },
    ]);
    assert.deepEqual(calls, [{ clip: 'idle', loop: true }], '落地即呼吸待机');
    // 逐步累计到 10s 前：一帧都不许切（也绝不能每帧重设把播放头钉死）
    for (let i = 0; i < 39; i += 1) view.step(0.25);
    assert.deepEqual(calls, [{ clip: 'idle', loop: true }], '9.75s 前不许切攻击');
    view.step(0.25);
    assert.deepEqual(calls.at(-1), { clip: 'attack', loop: false }, '满 10s 播 1 次攻击（不循环）');
    // 攻击时长用骨架实测 0.667s：没播完不提前切回
    view.step(0.5);
    assert.equal(calls.length, 2, '0.5s 还没到 0.667s，保持攻击末段');
    view.step(0.1);
    assert.equal(calls.length, 2, '0.6s 还没到 0.667s，保持攻击末段');
    view.step(0.1);
    assert.deepEqual(calls.at(-1), { clip: 'idle', loop: true }, '攻击播完回呼吸循环');
    // 再待机 10s 又攻击一次（持续循环）
    view.step(10);
    assert.deepEqual(calls.at(-1), { clip: 'attack', loop: false });
    assert.equal(calls.filter((call) => call.clip === 'attack').length, 2);
});

test('视图：模型没有 attack 动画时只播 idle，不切段；实测时长缺失用 0.7s 兜底', () => {
    const noAttack = createViewSandbox([{ name: 'idle', duration: 1 }]);
    for (let i = 0; i < 30; i += 1) noAttack.view.step(1);
    assert.deepEqual(noAttack.calls, [{ clip: 'idle', loop: true }], '没有 attack 永远待机');

    const fallback = createViewSandbox([{ name: 'idle' }, { name: 'attack' }]);
    for (let i = 0; i < 10; i += 1) fallback.view.step(1);
    assert.deepEqual(fallback.calls.at(-1), { clip: 'attack', loop: false });
    fallback.view.step(0.6);
    assert.equal(fallback.calls.length, 2, '0.6s < 0.7s 兜底还没到');
    fallback.view.step(0.1);
    assert.deepEqual(fallback.calls.at(-1), { clip: 'idle', loop: true }, '兜底 0.7s 到点回呼吸');
});

test('起始格装饰模型 idleOnly：只播 idle 循环，30s 也不切攻击段（持续呼吸）', () => {
    const { view, calls } = createViewSandbox([
        { name: 'idle', duration: 1.333 },
        { name: 'attack', duration: 0.667 },
    ], true);
    assert.deepEqual(calls, [{ clip: 'idle', loop: true }], '落地即呼吸待机');
    for (let i = 0; i < 120; i += 1) view.step(0.25);
    assert.deepEqual(calls, [{ clip: 'idle', loop: true }],
        'idleOnly 必须一直停在 idle 循环（367 豌豆游侠持续呼吸，不切攻击段）');
});

test('接线：地图 update 同时推进卡牌形象视图（否则预告格角色永远停在待机）', () => {
    const view = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
    assert.match(view,
        /if \(this\.rescueHeroView\?\.hasVisuals\) this\.rescueHeroView\.step\(dt\);/,
        '救援主角照旧每帧推进');
    assert.match(view,
        /if \(this\.bonusCardView\?\.hasVisuals\) this\.bonusCardView\.step\(dt\);/,
        '预告格卡牌形象（332 / 249 / 267）必须同一帧推进');
    assert.match(view,
        /if \(this\.startModelView\?\.hasVisuals\) this\.startModelView\.step\(dt\);/,
        '起始格装饰模型（367 豌豆游侠）必须每帧推进（持续呼吸）');
});
