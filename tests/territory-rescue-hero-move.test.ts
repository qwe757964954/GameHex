/**
 * 女主角位置与移动（2026-12-17 用户三条口径）：
 * ① 解锁后出现在最新一个已通过主线关卡的承载格上（层级在关卡图标上层）；
 * ② 通过新关卡时移动到新关卡：先播新地块生成 / 换色动效，动效结束再走（速度 50px/s，播 `move`）；
 * ③ 走到后原地播待机（呼吸 10s ↔ 攻击 1 次，待机计时重新起算）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    buildTerritoryChestRescueHeroes,
    territoryRescueHeroStageCell,
} from '../assets/script/app/territory/model/TerritoryChestRescueHero';
import { territoryLatestPassedStageLevelId } from '../assets/script/app/territory/model/TerritoryLevelBubble';
import type { ITerritoryChestRescueRule } from '../assets/script/app/territory/model/TerritoryChestRescueConfig';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import type { TerritorySite } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { HEX_GRID_CONTENT_LIFT } from '../assets/script/core/hex/HexGridLayout';
import { resolveMoveSkeletonClip } from '../assets/script/app/territory/view/TerritoryViewUtil';
import { loadTsModule } from './helpers/cc-sandbox';

import * as rescueHeroModule from '../assets/script/app/territory/model/TerritoryChestRescueHero';
import * as cardIdleAttackModule from '../assets/script/app/territory/model/TerritoryCardIdleAttack';
import * as hexLayout from '../assets/script/core/hex/HexGridLayout';
import * as territoryViewUtilModule from '../assets/script/app/territory/view/TerritoryViewUtil';

function ruleOf(cellId: number, heroCardId: number): ITerritoryChestRescueRule {
    return {
        id: cellId, cellId, monsterBoxId: 1001, bubbleText: '救救我',
        dialogId: 'D19', afterDialogId: 'D20', heroCardId,
        addRewards: [], unlockFeature: 'hero',
    };
}

// ============================================================
// 一、目的地：最新已通过主线关卡的承载格
// ============================================================

const sites = [
    { id: 'stage_4', type: 'stage', cellId: 327, footprint: [327], configId: '10001', buildingId: '' },
    { id: 'stage_5', type: 'stage', cellId: 328, footprint: [328], configId: '10001', buildingId: '69004' },
    { id: 'stage_6', type: 'stage', cellId: 288, footprint: [288], configId: '10002', buildingId: '' },
    { id: 'stage_7', type: 'stage', cellId: 309, footprint: [309], configId: '10002', buildingId: '69004' },
    { id: 'stage_8', type: 'stage', cellId: 310, footprint: [310], configId: '10002', buildingId: '' },
    { id: 'boss_28', type: 'boss', cellId: 213, footprint: [213], configId: '10005', buildingId: '69003' },
    { id: 'boss_29', type: 'boss', cellId: 193, footprint: [193], configId: '10005', buildingId: '' },
] as unknown as TerritorySite[];

const stageByCell = new Map<number, TerritoryCampaignStage>([
    [327, { levelId: 10001, stage: 4 }],
    [328, { levelId: 10001, stage: 4 }],
    [288, { levelId: 10002, stage: 7 }],
    [309, { levelId: 10002, stage: 7 }],
    [310, { levelId: 10002, stage: 7 }],
    [213, { levelId: 10005, stage: 19, isBoss: true }],
    [193, { levelId: 10005, stage: 19, isBoss: true }],
] as unknown as readonly [number, TerritoryCampaignStage][]);

function progressOf(owned: readonly number[], disabled: readonly number[] = []) {
    const passed = new Set(owned);
    const blocked = new Set(disabled);
    return {
        isAreaPassed: (cellId: number) => passed.has(cellId),
        isDisabled: (cellId: number) => blocked.has(cellId),
    };
}

const rules = new Map([[267, ruleOf(267, 1001)]]);

test('目的地：取最新已通过主线关卡里配了建筑的主格（关卡图标所在格）', () => {
    const heroes = buildTerritoryChestRescueHeroes(rules, progressOf([267, 327, 328]), sites, stageByCell);
    assert.deepEqual(heroes, [{ cellId: 328, cardId: 1001, rescueCellId: 267 }],
        '同一关（configId 10001）两格，优先带 buildingId 的 328；救援格号另存用于点名 / 台词');
    const next = buildTerritoryChestRescueHeroes(rules, progressOf([267, 327, 328, 309]), sites, stageByCell);
    assert.equal(next[0].cellId, 309, '通过更新一关后目的地换到新关卡主格');
    assert.equal(next[0].rescueCellId, 267, '换目的地不改救援格身份');
});

test('目的地：首领关多格同片时也只站带建筑的主格', () => {
    assert.equal(territoryLatestPassedStageLevelId(sites, stageByCell, progressOf([267, 327, 328, 213])), 10005);
    const heroes = buildTerritoryChestRescueHeroes(rules, progressOf([267, 327, 328, 213, 193]), sites, stageByCell);
    assert.equal(heroes[0].cellId, 213);
});

test('目的地：没有关卡绑定 / 还没通过关卡 ⇒ 退回救援格（老夹具不崩）', () => {
    assert.equal(territoryRescueHeroStageCell(undefined, undefined, progressOf([267])), 0);
    assert.equal(territoryRescueHeroStageCell(sites, stageByCell, progressOf([267])), 0);
    const hero = buildTerritoryChestRescueHeroes(rules, progressOf([267]));
    assert.deepEqual(hero, [{ cellId: 267, cardId: 1001, rescueCellId: 267 }]);
    assert.deepEqual(buildTerritoryChestRescueHeroes(rules, progressOf([]), sites, stageByCell), [],
        '救援格片区没通过之前不站人');
});

test('目的地：被 disabled 的主格跳过（与最新气泡 / 默认相机同一条排除）', () => {
    assert.equal(territoryRescueHeroStageCell(sites, stageByCell, progressOf([327, 328], [328])), 327,
        '带建筑的 328 已禁用 ⇒ 退同关的 327，不站到禁用格上');
});

// ============================================================
// 二、视图：等待地块动效 → 50px/s 走过去 → 到达播待机
// ============================================================

interface IAnimCall { readonly clip: string; readonly loop: boolean }
interface IFakeNode {
    layer: number; isValid: boolean; parent: IFakeNode | null; children: IFakeNode[];
    scale: { x: number; y: number; z: number }; position: { x: number; y: number; z: number };
    skeleton: FakeSkeleton | null;
    setParent(parent: IFakeNode): void;
    setPosition(x: number, y: number, z?: number): void;
    setScale(x: number, y: number, z: number): void;
    getSiblingIndex(): number; setSiblingIndex(index: number): void;
    getComponent(ctor: unknown): unknown; getComponentInChildren(ctor: unknown): unknown;
    addComponent(ctor: unknown): unknown; destroy(): void;
}

function createMoveSandbox(
    animations: readonly { name: string; duration?: number }[] = [
        { name: 'idle', duration: 1.2 }, { name: 'attack', duration: 0.6 }, { name: 'move', duration: 0.8 },
    ],
    offsetX = 0,
) {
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
        scale = { x: 1, y: 1, z: 1 }; position = { x: 0, y: 0, z: 0 }; skeleton: FakeSkeleton | null = null;
        setParent(parent: IFakeNode) { this.parent = parent; parent.children.push(this); }
        setPosition(x: number, y: number, z = 0) { this.position = { x, y, z }; }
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
        constructor(track = true) { if (track) nodes.push(this); }
    }
    class FakeTransform {}
    const prefab = { make: () => new FakeNode() };
    const loaded = loadTsModule<{
        TerritoryChestRescueHeroView: new (parent: unknown, offsetX?: number) => {
            sync(layout: unknown, heroes: readonly { cellId: number; cardId: number; rescueCellId: number }[],
                prefabs: ReadonlyMap<number, unknown>, sizes: ReadonlyMap<number, number>,
                canStartMove?: (cellId: number) => boolean): void;
            step(dt: number): void;
            clear(): void;
            hasVisual(cellId: number): boolean;
            modelTopOffset(cellId: number): number | null;
            playPop(cellId: number): boolean;
            setPopSettledHandler(handler: ((cellId: number) => void) | null): void;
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
    const root = new FakeNode(false);
    const view = new loaded.exports.TerritoryChestRescueHeroView(root, offsetX);
    const prefabs = new Map<number, unknown>([[1001, prefab]]);
    const sizes = new Map<number, number>([[1001, 1]]);
    const heroAt = (cellId: number) => [{ cellId, cardId: 1001, rescueCellId: 267 }];
    const sync = (points: readonly [number, { x: number; y: number }][], cellId: number, gate?: (id: number) => boolean) =>
        view.sync({ points: new Map(points) }, heroAt(cellId), prefabs, sizes, gate);
    return { view, calls, nodes, sync };
}

test('走前闸：目标换格后原地待机，等动效播完（闸放行）才起播 move 走', () => {
    const sb = createMoveSandbox();
    const atOld: readonly [number, { x: number; y: number }][] = [[328, { x: 100, y: 100 }]];
    const both: readonly [number, { x: number; y: number }][] = [[328, { x: 100, y: 100 }], [309, { x: 300, y: 100 }]];
    let allowed = false;
    sb.sync(atOld, 328, () => allowed);
    assert.equal(sb.nodes.length, 1, '解锁第一次出现：直接站到最新已通过关卡格');
    assert.deepEqual(sb.nodes[0].position, { x: 100, y: 100 + HEX_GRID_CONTENT_LIFT, z: 0 });
    assert.deepEqual(sb.calls, [{ clip: 'idle', loop: true }], '落地先播待机循环');

    sb.sync(both, 309, () => allowed);
    assert.equal(sb.nodes.length, 1, '换关卡复用同一个主角节点（不重建、不瞬移）');
    assert.deepEqual(sb.nodes[0].position, { x: 100, y: 100 + HEX_GRID_CONTENT_LIFT, z: 0 },
        '动效没播完前留在旧格');
    assert.equal(sb.view.hasVisual(267), true, '按救援格身份仍能点名到同一个视觉');
    assert.notEqual(sb.view.modelTopOffset(309), null, '当前位置在目的地格');
    assert.equal(sb.view.modelTopOffset(328), null, '换格后旧格不再按主角身高抬气泡');

    sb.view.step(1);
    assert.equal(sb.nodes[0].position.x, 100, '闸未放行：一帧都不移动');
    assert.deepEqual(sb.calls, [{ clip: 'idle', loop: true }], '等待期间原地待机，不播 move');

    allowed = true;
    sb.view.step(0.5);
    assert.deepEqual(sb.calls.at(-1), { clip: 'move', loop: true }, '闸放行后起播 walk（move）循环');
    assert.ok(Math.abs(sb.nodes[0].position.x - 125) < 1e-9, '50px/s：0.5s 走 25px');
});

test('移动速度 50px/s：途中 sync 不把节点拽回目标，到点精确落位并回待机（计时清零）', () => {
    const sb = createMoveSandbox();
    const both: readonly [number, { x: number; y: number }][] = [[328, { x: 100, y: 100 }], [309, { x: 300, y: 100 }]];
    sb.sync(both, 328, () => true);
    sb.sync(both, 309, () => true);
    sb.view.step(0.5);
    assert.ok(Math.abs(sb.nodes[0].position.x - 125) < 1e-9);
    sb.view.step(1);
    assert.ok(Math.abs(sb.nodes[0].position.x - 175) < 1e-9, '1.5s 共走 75px');
    // 行走途中再次 render（sync 每帧可能被调）：不许瞬移回目的地
    sb.sync(both, 309, () => true);
    assert.ok(Math.abs(sb.nodes[0].position.x - 175) < 1e-9, '行走中 sync 只更新目的地，不写节点位置');
    sb.view.step(2);
    assert.ok(Math.abs(sb.nodes[0].position.x - 275) < 1e-9, '继续按 50px/s 推进');
    assert.deepEqual(sb.calls.at(-1), { clip: 'move', loop: true }, '未到点继续播 move');
    sb.view.step(0.6);
    assert.deepEqual(sb.nodes[0].position, { x: 300, y: 100 + HEX_GRID_CONTENT_LIFT, z: 0 },
        '到点精确落在目的地格坐标');
    assert.deepEqual(sb.calls.at(-1), { clip: 'idle', loop: true }, '到达后原地播待机动作');
    // 到达重起 10s 计时：9.9s 还是呼吸，满 10s 才攻击一次
    const idleCalls = sb.calls.length;
    sb.view.step(9.9);
    assert.equal(sb.calls.length, idleCalls, '到达后 9.9s 不切攻击（待机计时已清零）');
    sb.view.step(0.2);
    assert.deepEqual(sb.calls.at(-1), { clip: 'attack', loop: false }, '满 10s 攻击 1 次');
});

test('没有 move 动画的模型照样走位（不切坏动画），到点回 idle', () => {
    const sb = createMoveSandbox([{ name: 'idle', duration: 1 }, { name: 'attack', duration: 0.6 }]);
    const both: readonly [number, { x: number; y: number }][] = [[328, { x: 0, y: 0 }], [309, { x: 100, y: 0 }]];
    sb.sync(both, 328, () => true);
    sb.sync(both, 309, () => true);
    sb.view.step(1);
    assert.ok(Math.abs(sb.nodes[0].position.x - 50) < 1e-9, '没有 move 也按 50px/s 走');
    assert.deepEqual(sb.calls, [{ clip: 'idle', loop: true }], '没有 move 时保持待机，不乱切');
    sb.view.step(1.2);
    assert.equal(sb.nodes[0].position.x, 100);
    assert.deepEqual(sb.calls.at(-1), { clip: 'idle', loop: true }, '到达后回到待机循环');
});

test('开箱点名按救援格号找视觉（目的地已换格也命中），播完回调解回救援格号', () => {
    const sb = createMoveSandbox();
    const layout: readonly [number, { x: number; y: number }][] = [[328, { x: 100, y: 100 }]];
    const settled: number[] = [];
    sb.view.setPopSettledHandler((cellId) => settled.push(cellId));
    sb.sync(layout, 328, () => true);
    assert.equal(sb.view.playPop(267), true, '救援格 267 点名 → 命中站在 328 的女主角');
    assert.deepEqual(sb.nodes[0].scale, { x: 0, y: 0, z: 1 });
    sb.view.step(0.46);
    assert.deepEqual(settled, [267], '回调参数仍是救援格号（页面拿它查台词表 / D20）');
});

test('行走动画解析：主角骨架片名 move 优先，兼容 walk；都没有给空串', () => {
    const skeletonOf = (names: readonly string[]) =>
        ({ skeletonData: { getRuntimeData: () => ({ animations: names.map((name) => ({ name })) }) } }) as never;
    assert.equal(resolveMoveSkeletonClip(skeletonOf(['idle', 'attack', 'move'])), 'move');
    assert.equal(resolveMoveSkeletonClip(skeletonOf(['idle', 'walk'])), 'walk');
    assert.equal(resolveMoveSkeletonClip(skeletonOf(['idle', 'attack'])), '');
});

// ============================================================
// 三、接线：视图状态传关卡绑定、地图视图传走前闸
// ============================================================

test('接线：视图状态把 sites + stageByCell 传给女主角目标计算', () => {
    const source = readFileSync('assets/script/app/territory/application/TerritoryViewState.ts', 'utf8');
    assert.match(source,
        /buildTerritoryChestRescueHeroes\(\s*state\.chestRescueRules, progress,\s*state\.map\?\.sites, state\.stageByCell \?\? EMPTY_STAGE_BY_CELL,?\s*\)/,
        '目的地按最新已通过主线关卡承载格算（缺绑定退回救援格）');
});

test('接线：地图视图给女主角传「新地块生成 / 换色动效播完」闸', () => {
    const source = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
    assert.match(source, /this\.rescueHeroView\.sync\(input\.layout, input\.rescueHeroes,\s*input\.art\.heroPrefabs, input\.art\.heroPrefabSizes,\s*\(cellId\) => this\.canRescueHeroStartMove\(cellId\)\);/,
        'sync 要带 canStartMove 闸（否则通过新关卡会直接瞬移）');
    assert.match(source, /private canRescueHeroStartMove\(cellId: number\): boolean \{[\s\S]{0,360}?this\.hexSpawn\.isPlaying\(node\) \|\| this\.hexRecolor\.isPlaying\(node\)[\s\S]{0,160}?return this\.hexSpawnRemainingSeconds\(\) <= 0;/,
        '目的地格 / 整批新地块的生成与换色动效没播完 ⇒ 先不走');
    assert.match(source, /if \(this\.rescueHeroView\?\.hasVisuals\) this\.rescueHeroView\.step\(dt\);/,
        '每帧推进走位（update 原有接线保留）');
});
