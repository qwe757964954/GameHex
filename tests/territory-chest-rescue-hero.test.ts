/**
 * 巡逻宝箱「救援主角」——《只给第一个宝箱、站在宝箱上层、播待机》的行为网。
 *
 * 用户 12-07 反馈的错象：「每个巡逻宝箱都出现了一个静止呼吸的卡牌角色」。
 * 根因是 BOSS 关的「招牌形象」按 `buildingId` 找承载格，而巡逻宝箱格也配了 `buildingId`
 * （69021）且绑的关卡 `levelMod = 2` ⇒ 四格宝箱全被当成 BOSS 承载格。
 *
 * 所以这里钉三条：
 * ① BOSS 守卫**不许**落在巡逻宝箱格（宝箱不是关卡建筑）；
 * ② 救援主角只认救援表的 `cellId`，且只在**片区通过后**出现（不是每个宝箱都站人）；
 * ③ 视图口径：节点排在 `StationIconLayer` 末尾（压在宝箱上层）、只播待机。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildTerritoryChestRescueHeroes } from '../assets/script/app/territory/model/TerritoryChestRescueHero';
import { buildTerritoryBossGuards } from '../assets/script/app/territory/model/TerritoryBossGuard';
import type { ITerritoryChestRescueRule } from '../assets/script/app/territory/model/TerritoryChestRescueConfig';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import type { TerritorySite } from '../assets/script/app/territory/model/TerritoryMapConfig';

function ruleOf(cellId: number, heroCardId: number): ITerritoryChestRescueRule {
    return {
        id: cellId, cellId, monsterBoxId: 1001, bubbleText: '救救我',
        dialogId: 'D14', afterDialogId: 'D15', heroCardId,
        addRewards: [{ resId: 18001, amount: 1, pro: 10000 }], unlockFeature: 'hero',
    };
}

const PASSED = { isAreaPassed: () => true };
const NOT_PASSED = { isAreaPassed: () => false };

test('救援主角：片区通过后才出现，卡号取 heroCardId', () => {
    const rules = new Map([[387, ruleOf(387, 1001)]]);
    assert.deepEqual(buildTerritoryChestRescueHeroes(rules, NOT_PASSED), [], '箱盖还盖着时主角不许站外面');
    const heroes = buildTerritoryChestRescueHeroes(rules, PASSED);
    assert.deepEqual(heroes, [{ cellId: 387, cardId: 1001, rescueCellId: 387 }],
        '无关卡绑定时目的地退回救援格（老口径），救援格号另存给开箱点名 / 台词查表');
});

test('救援主角：只认救援表的格，同组的另外三格不站人', () => {
    // 第 1 章 1001 组四格：346 / 366 / 387 / 368。表里只配了 387。
    const rules = new Map([[387, ruleOf(387, 1001)]]);
    const heroes = buildTerritoryChestRescueHeroes(rules, PASSED);
    assert.deepEqual(heroes.map((hero) => hero.cellId), [387], '其它巡逻宝箱必须保持空箱');
});

test('救援主角：heroCardId 缺省 / 0 ⇒ 不站人（只有气泡与台词的格）', () => {
    const rules = new Map([[387, ruleOf(387, 0)]]);
    assert.deepEqual(buildTerritoryChestRescueHeroes(rules, PASSED), []);
});

test('救援主角：空表 / null ⇒ 空数组（老章节零开销）', () => {
    assert.deepEqual(buildTerritoryChestRescueHeroes(null, PASSED), []);
    assert.deepEqual(buildTerritoryChestRescueHeroes(new Map(), PASSED), []);
});

test('BOSS 守卫：巡逻宝箱格不站 BOSS（哪怕它配了 buildingId、关卡是 BOSS 关）', () => {
    const sites = [
        // 宝箱格：有 buildingId（69021）且绑的关卡 levelMod = 2 —— 正是原先误挂的那一格。
        { id: 'patrolChest_155', type: 'patrolChest', cellId: 387, footprint: [387], buildingId: '69021', battleId: 1001 },
        // 真正的关卡承载格：BOSS 该站这里。
        { id: 'boss_1', type: 'boss', cellId: 500, footprint: [500], buildingId: '69003' },
    ] as unknown as TerritorySite[];
    const stage = {
        levelId: 10005,
        isBoss: true,
        waves: [{ monsterId: 50009, monsterSize: 2, isBoss: true }],
    } as unknown as TerritoryCampaignStage;
    const stageByCell = new Map([[387, stage], [500, stage]]);
    const guards = buildTerritoryBossGuards(sites, stageByCell, {
        isCellUnlocked: () => true,
        isAreaPassed: () => false,
    });
    assert.deepEqual(guards.map((guard) => guard.cellId), [500],
        '宝箱格只能是宝箱（+ 通过后的救援主角），不许被 BOSS 替掉');
});

test('视图口径：主角节点排在站点图标层末尾 ⇒ 压在宝箱上层；呼吸待机 + 攻击交替', () => {
    const source = readFileSync('assets/script/app/territory/view/TerritoryChestRescueHeroView.ts', 'utf8');
    assert.match(source, /setSiblingIndex\(this\.parent\.children\.length - 1\)/,
        '层级：每拍提到最后一个子节点，否则池化的宝箱节点重新 addChild 会把主角盖住');
    assert.match(source, /skeleton\.setAnimation\(0, clip, true\)/, '落地先播待机循环');
    assert.match(source, /resolveIdleSkeletonClip\(skeleton\)/, '优先 idle（没有才退回骨架第一条）');
    assert.match(source, /resolveAttackSkeletonClip\(skeleton\)/, '攻击片名只认 attack（没有就只待机）');
    assert.match(source, /HEX_GRID_CONTENT_LIFT/, '落点跟建筑同一套格心口径');
    assert.doesNotMatch(source, /monsterPrefabs/, '主角走自己的 heroPrefabs，不借怪物表');
});
