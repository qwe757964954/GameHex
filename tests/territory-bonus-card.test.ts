/**
 * 预告格上的卡牌形象（2026-12-10 第 185 批）。
 *
 * 需求：*「新增 bonus 类型地块 332 / 249：前置格子激活后展示，格上放对应的卡牌形象
 * （2026-12-17 奖励与模型对换后：332 = 分裂菇 68014 / 249 = 水手菇 68011）并播待机动作；
 * 激活后获得对应卡牌碎片 10 个」*。
 *
 * | # | 钉什么 | 为什么 |
 * | :-- | :-- | :-- |
 * | ① 数据 | 只认「地块类型 + `previewCardId > 0` + 已披露」的行，同格只站一张 | 整关披露没有「每格站谁」；云外面的格站人就成鬼影 |
 * | ② 配表 | 332 → 68014（等 10002 通关）、249 → 68011（等 332 解锁） | 表是唯一真源，改错一行整格不站人 |
 * | ③ 地图 | 332 / 249 是 `fixedResource` + `rewardId` 3002 / 3001 | 碎片走现成的固定资源奖励链路（服务端按 rewardId 发奖；3001=水手菇碎片、3002=分裂菇碎片，与站上的卡牌一一对应） |
 * | ④ 接线 | 视图状态 → 页面装配 → 视图（偏移 0）→ 预载 | 缺一环就是「配了卡牌、地图上没有」 |
 * | ⑤ 跨章 | 闸是 `previewCells` 而不是 `revealedCells`；第 2/3/4/6/7 章算出空集 | 格子号跨章复用，用 `revealedCells` 会让卡牌站到别的章的同名格（§177） |
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { buildTerritoryBonusCards } from '../assets/script/app/territory/model/TerritoryBonusCard';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { territoryPreviewCells } from '../assets/script/app/territory/model/TerritoryPreview';
import {
    readTerritoryPreviewRules,
    TERRITORY_PREVIEW_TYPE,
} from '../assets/script/app/territory/model/TerritoryPreviewConfig';

const ROOT = path.resolve(import.meta.dirname, '..');
const PREVIEW_TABLE = path.join(ROOT, 'assets/remoteRef/territoryPreview.json');
const CHAPTER_MAP = path.join(ROOT, 'assets/resources/config/territory-maps/chapter_01.json');
const MAPS_DIR = path.join(ROOT, 'assets/resources/config/territory-maps');
const VIEW_STATE_SOURCE = path.join(ROOT, 'assets/script/app/territory/application/TerritoryViewState.ts');
const LOADER_SOURCE = path.join(ROOT, 'assets/script/app/territory/application/TerritoryChapterLoader.ts');
const MAP_SOURCE = path.join(ROOT, 'assets/script/app/main/MainTerritoryMap.ts');
const MAP_VIEW_SOURCE = path.join(ROOT, 'assets/script/app/territory/view/TerritoryMapView.ts');

const rule = (id: number, type: number, target: number, cardId: number, requireId = 0) =>
    ({ id, type, target, requireId, cardId });

function readRules() {
    const raw = JSON.parse(readFileSync(PREVIEW_TABLE, 'utf8')) as { k: string[]; v: unknown[][] };
    return readTerritoryPreviewRules(raw.v.map((row) => Object.fromEntries(raw.k.map((key, i) => [key, row[i]]))));
}

// ── ① 数据 ─────────────────────────────────────────────

test('只认「地块类型 + 配了卡牌 + 已披露」的行：整关行、没配卡的行、没披露的格都不站', () => {
    const rules = [
        rule(1, TERRITORY_PREVIEW_TYPE.Level, 10005, 68011),
        rule(2, TERRITORY_PREVIEW_TYPE.Cell, 332, 0),
        rule(3, TERRITORY_PREVIEW_TYPE.Cell, 249, 68014),
    ];
    assert.deepEqual(buildTerritoryBonusCards(rules), [{ cellId: 249, cardId: 68014 }],
        '整关行没有「每格站谁」的语义；没配卡的地块行不站人');
    assert.deepEqual(buildTerritoryBonusCards(rules, [249]), [{ cellId: 249, cardId: 68014 }]);
    assert.deepEqual(buildTerritoryBonusCards(rules, [10005]), [],
        '还压在云底下的格不站人（与 BOSS 形象同一道揭示闸）');
    assert.deepEqual(buildTerritoryBonusCards(undefined), [], '老快照 / 沙箱夹具没有这张表 ⇒ 空');
    assert.deepEqual(buildTerritoryBonusCards([]), []);
});

test('同一格被两行预告指向时只站一张（脏配置不许叠两只骨架）', () => {
    const items = buildTerritoryBonusCards([
        rule(1, TERRITORY_PREVIEW_TYPE.Cell, 332, 68011),
        rule(2, TERRITORY_PREVIEW_TYPE.Cell, 332, 68014),
        rule(3, TERRITORY_PREVIEW_TYPE.Cell, 249, 68014),
    ]);
    assert.equal(items.length, 2);
    assert.deepEqual(items.map((item) => item.cellId).sort((a, b) => a - b), [249, 332]);
});

// ── ② 配表 ─────────────────────────────────────────────

test('332 站分裂菇 68014（等第 2 关通关）、249 站水手菇 68011（等 332 解锁后才预告）', () => {
    const rules = readRules();
    const second = rules.find((item) => item.type === TERRITORY_PREVIEW_TYPE.Level && item.target === 10002);
    assert.ok(second, '表里没有 10002 的预告行（卡牌格靠它当前置锚点）');
    const expected: Record<number, number> = { 332: 68014, 249: 68011 };
    for (const [cell, cardId] of Object.entries(expected)) {
        const row = rules.find((item) => item.target === Number(cell));
        assert.ok(row, `格子 ${cell} 没有预告行`);
        assert.equal(row.type, TERRITORY_PREVIEW_TYPE.Cell, `${cell} 必须按单格披露`);
        assert.equal(row.cardId, cardId, `${cell} 的 preivewCardId 不对`);
    }
    const boss = rules.find((item) => item.target === 332)!;
    assert.equal(boss.requireId, second.id, '332（分裂菇）仍等第 2 关通关');
    // 2026-12-18 用户：「249 水手菇的预告在 332 分裂菇解锁后才展示」⇒ 前置由 7（第 2 关）改成 12（332 那一行）。
    const harbor = rules.find((item) => item.target === 249)!;
    assert.equal(harbor.requireId, boss.id, '249（水手菇）要等 332 那一格激活（解锁/通关）');
});

test('267 站女主 1001（原野怪宝箱格）：披露即站人，片区通过后由 hiddenCells 收起', () => {
    const rules = readRules();
    const row = rules.find((item) => item.target === 267 && item.type === TERRITORY_PREVIEW_TYPE.Cell);
    assert.ok(row, '267 没有地块预告行');
    assert.equal(row.cardId, 1001, '267 站女主（pvpCard 1001）');
    assert.equal(row.requireId, 0, '267 进入第 1 章即预告');
    const shown = buildTerritoryBonusCards(rules, [247, 267]);
    assert.deepEqual(shown, [{ cellId: 267, cardId: 1001 }], '披露后 267 站女主（247 未配卡面）');
    const hidden = buildTerritoryBonusCards(rules, [247, 267], new Set([267]));
    assert.equal(hidden.some((item) => item.cellId === 267), false, '片区通过 ⇒ 女主收起（救援主角接手）');
});

test('真表：249 的前置指向 332，332 未解锁时 249 不进预告集合、解锁后才进', () => {
    const rules = readRules();
    const chapter = configureTerritoryMap(JSON.parse(readFileSync(CHAPTER_MAP, 'utf8')));
    const query = (activated: Set<number>, passed: Set<number>) => ({
        sites: chapter.sites,
        stageByCell: new Map(),
        isAreaPassed: (cellId: number) => passed.has(cellId),
        isCellActivated: (cellId: number) => activated.has(cellId) || passed.has(cellId),
        rules,
    });
    // 通关第 1、2 关（10001 的 327/328/347、10002 的 288/309/310），332 / 249 都还没解锁。
    const passed = new Set<number>([327, 328, 347, 288, 309, 310]);
    const afterSecond = territoryPreviewCells(query(new Set<number>(), passed) as never);
    assert.ok(afterSecond.includes(332), '通关 10002 后 332（分裂菇）先预告');
    assert.equal(afterSecond.includes(249), false, '332 未解锁前 249（水手菇）不该预告');
    // 332 解锁（isCellActivated）⇒ 249 才进预告集合。
    const withBoss = territoryPreviewCells(query(new Set<number>([332]), passed) as never);
    assert.ok(withBoss.includes(249), '332 解锁后 249（水手菇）的预告才展示');
});

test('两格在章节地图里是 fixedResource + rewardId（碎片走现成的固定资源奖励链路）', () => {
    const map = JSON.parse(readFileSync(CHAPTER_MAP, 'utf8')) as {
        sites: { type: string; cellId: number; rewardId?: number; unlock: { requiredOpenedCellCount?: number } }[];
    };
    const expected: Record<number, number> = { 332: 3002, 249: 3001 };
    for (const [cell, rewardId] of Object.entries(expected)) {
        const site = map.sites.find((item) => item.cellId === Number(cell));
        assert.ok(site, `地图里没有 ${cell} 这一格`);
        assert.equal(site.type, 'fixedResource', `${cell} 必须是固定资源点（编辑器校验只给这个类型放 rewardId）`);
        assert.equal(site.rewardId, rewardId, `${cell} 的 rewardId 不对`);
        assert.ok((site.unlock.requiredOpenedCellCount ?? 0) > 0, `${cell} 要保留累计翻开门槛（进度 UI 靠它）`);
    }
});

// ── ③ 接线 ─────────────────────────────────────────────

test('格子号跨章复用：第 4 / 6 章也有 332、第 7 章也有 249，但第 1 章的规则不该在那些章披露出来', () => {
    const rules = readRules();
    const sitesOf = (name: string) => (JSON.parse(
        readFileSync(path.join(MAPS_DIR, name), 'utf8')) as { sites: { cellId: number; configId: string }[] }).sites;
    // 全部通关的极端态：只要规则在本章算得通就一定会披露，剩下来的空集只可能是「章不对」。
    const query = (name: string) => ({
        sites: sitesOf(name),
        stageByCell: new Map(),
        isAreaPassed: () => true,
        isCellActivated: () => true,
        rules,
    });
    const ch1 = territoryPreviewCells(query('chapter_01.json') as never);
    for (const cell of [332, 249]) assert.ok(ch1.includes(cell), `第 1 章要披露 ${cell}`);
    for (const name of ['chapter_02.json', 'chapter_03.json', 'chapter_04.json', 'chapter_06.json', 'chapter_07.json']) {
        assert.deepEqual(territoryPreviewCells(query(name) as never), [],
            `${name} 没有第 1 章的关卡，一行都不该披露（这里非空 ⇒ 卡牌/虚影会串章）`);
    }
});

test('视图状态发出 → 页面装配 → 视图建骨架 → 预载：四处都接上才不是「配了卡牌、地图没有」', () => {
    assert.match(readFileSync(VIEW_STATE_SOURCE, 'utf8'),
        /bonusCards: buildTerritoryBonusCards\(state\.previewRules, state\.previewCells, patrolPassedCells\)/,
        '闸必须是 `previewCells`（本章算得通的披露集合）+ `patrolPassedCells`（片区通过后收起 267 女主）：用 `revealedCells` 会让卡牌串到别的章的同名格');
    assert.match(readFileSync(MAP_SOURCE, 'utf8'), /bonusCards: state\.bonusCards,/,
        'MainTerritoryMap 没把它交给 renderMap ⇒ 视图永远走 clear()');
    const view = readFileSync(MAP_VIEW_SOURCE, 'utf8');
    assert.match(view, /this\.bonusCardView \?\?= new TerritoryChestRescueHeroView\(\s*this\.stationIconLayer, 0,?\s*\)/,
        '复用主角骨架视图，横向偏移必须是 0（站格心，不是站箱子旁边）');
    assert.match(view, /this\.bonusCardView\.sync\(input\.layout, (?:input\.bonusCards|standingCards),/);
    // 2026-12-16 恢复「不展示宝箱，只展示模型」：卡牌形象从披露起就站格心，不再按 `owned` 闸
    // 等到领奖后（否则未领奖时既无宝箱、也无模型，格上一片空）。
    assert.doesNotMatch(view, /card\) => input\.stationStates\?\.get\(card\.cellId\)\?\.owned === true/,
        '卡牌形象不得再按「这一格已领奖」筛掉 —— 那会把模型藏到领奖之后');
    assert.match(readFileSync(LOADER_SOURCE, 'utf8'), /const previewRules = campaign\.previewRules;/,
        '预载要把 previewCardId 并进 pvpCard 那一批，否则视图拿不到 prefab');
});
