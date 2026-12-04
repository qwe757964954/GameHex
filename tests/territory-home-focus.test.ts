import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTerritoryCampaign } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import { configureTerritoryMap, type TerritoryMapConfig } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import { bindTerritoryBattleStages, expandBindingsToAreaSites } from '../assets/script/app/territory/model/TerritoryStageBinding';
import {
    TERRITORY_HOME_FOCUS_TIER,
    territoryHomeFocusCell,
    type ITerritoryHomeFocusInput,
    type ITerritoryHomeFocusQuery,
} from '../assets/script/app/territory/model/TerritoryHomeFocus';

function rows(name: string): any[] {
    const payload = JSON.parse(readFileSync(new URL(`../assets/remoteRef/${name}.json`, import.meta.url), 'utf8'));
    if (Array.isArray(payload)) return payload;
    return payload.v.map((values: unknown[]) => Object.fromEntries(payload.k.map((key: string, index: number) => [key, values[index]])));
}

function campaign(chapterId: number) {
    return buildTerritoryCampaign(
        rows('levelInfo'),
        rows('monsterCard'),
        rows('npcTeam'),
        rows('pvpCard'),
        chapterId,
        rows('defenceModWave'),
        [...rows('item'), ...rows('roleProperty')],
    );
}

function chapter(number: number): TerritoryMapConfig {
    return configureTerritoryMap(JSON.parse(readFileSync(
        new URL(`../assets/resources/config/territory-maps/chapter_${String(number).padStart(2, '0')}.json`, import.meta.url),
        'utf8',
    )));
}

const MAP = chapter(1);
const STAGE_BY_CELL = expandBindingsToAreaSites(MAP.sites, bindTerritoryBattleStages(MAP.sites, campaign(1).stages));
const START_CELL = MAP.startCellId;   // chapter_01 = 367（初始建筑）

/** 建一份进度：`unlock` 花银币激活、`pass` 占领（= 整片通过）。 */
function progressOf(unlock: readonly number[] = [], pass: readonly number[] = []): TerritoryProgress {
    const progress = new TerritoryProgress(MAP);
    for (const cellId of unlock) progress.markCellUnlocked(cellId);
    for (const cellId of pass) progress.markCellPassed(cellId);
    return progress;
}

function focus(input: Omit<ITerritoryHomeFocusInput, 'map' | 'stageByCell'>): { cellId: number; tier: TERRITORY_HOME_FOCUS_TIER } {
    return territoryHomeFocusCell({ map: MAP, stageByCell: STAGE_BY_CELL, ...input });
}

// ---------------------------------------------------------------- 档位常量

test('落点档位：六档顺序固定（改号 = 直接改需求）', () => {
    assert.deepEqual(
        [
            TERRITORY_HOME_FOCUS_TIER.Stage,
            TERRITORY_HOME_FOCUS_TIER.RandomCell,
            TERRITORY_HOME_FOCUS_TIER.FixedChest,
            TERRITORY_HOME_FOCUS_TIER.AsyncPvp,
            TERRITORY_HOME_FOCUS_TIER.Patrol,
            TERRITORY_HOME_FOCUS_TIER.StartCell,
        ],
        [1, 2, 3, 4, 5, 6],
        '需求：已激活（未通过的关卡）>已激活（未打开的随机格）>已激活（未打开的固定格宝箱）'
        + '>已激活（未通过的异步据点）>已激活（未通过的巡逻野怪）>初始建筑',
    );
});

// ---------------------------------------------------------------- ① 关卡档

test('落点①：全新号一格都没激活 ⇒ 保底落在初始建筑', () => {
    const result = focus({ progress: progressOf(), randomResourceOpenableCells: [] });
    assert.equal(result.cellId, START_CELL);
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.StartCell);
});

test('落点①：首关只激活了一格 ⇒ 就落那一格（不是整片的"代表格"）', () => {
    // 关卡 1（configId 10001）有两格：327 无建筑 / 328 带建筑 69004。
    const result = focus({ progress: progressOf([327]) });
    assert.equal(result.cellId, 327);
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.Stage);
});

test('落点①：同一关激活了两格 ⇒ 优先带建筑的那格（需求「有建筑id」）', () => {
    const result = focus({ progress: progressOf([327, 328]) });
    assert.equal(result.cellId, 328, '328 配了 buildingId 69004，327 没有 ⇒ 取 328');
});

test('落点①：同一关多格都没建筑 ⇒ 取 cellId 小的（不随 sites 顺序漂）', () => {
    // 关卡 2（configId 10002）：288 / 309 / 310 全激活，288 与 310 都没有建筑，309 有。
    assert.equal(focus({ progress: progressOf([288, 310]) }).cellId, 288);
    assert.equal(focus({ progress: progressOf([309, 310]) }).cellId, 309, '309 带建筑 ⇒ 压过「cellId 更小」');
});

test('落点①：「最新未通过一关」按关卡序号，不按 cellId', () => {
    // 关卡 1 的 328（cellId 大） vs 关卡 2 的 288（cellId 小）⇒ 取关卡 1。
    const result = focus({ progress: progressOf([328, 288]) });
    assert.equal(result.cellId, 328, '关卡序号优先：第 1 关未通过就该站在第 1 关');
});

test('落点①：整片通过的关卡不再入选（区域通过 = 同 configId 任一格占领）', () => {
    // 占了 327 ⇒ 整片 10001 通过 ⇒ 328 也不能再当目标。
    const result = focus({ progress: progressOf([327, 328], [327]) });
    assert.equal(result.cellId, START_CELL);
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.StartCell);
});

// ---------------------------------------------------------------- ② 随机格档

test('落点②：没有可打的关卡时才轮到随机格，多格取 cellId 升序', () => {
    const result = focus({ progress: progressOf(), randomResourceOpenableCells: [388, 300, 301] });
    assert.equal(result.cellId, 300);
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.RandomCell);
});

test('落点②：敌人是"已激活未通过"的关卡 ⇒ 关卡压过随机格', () => {
    const result = focus({ progress: progressOf([327]), randomResourceOpenableCells: [300] });
    assert.equal(result.cellId, 327);
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.Stage);
});

// ---------------------------------------------------------------- ③④⑤ 其余三档

test('落点③④：固定格宝箱压过异步据点', () => {
    const result = focus({ progress: progressOf([348, 373]) });
    assert.equal(result.cellId, 348, '348 fixedResource；373 asyncPvp ⇒ 宝箱档在前');
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.FixedChest);
});

test('落点④⑤：异步据点压过巡逻野怪', () => {
    const result = focus({ progress: progressOf([373, 330]) });
    assert.equal(result.cellId, 373);
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.AsyncPvp);
});

test('落点⑤：巡逻野怪是最后一档，同类仍按"有建筑 → cellId 小的"', () => {
    // 331 带建筑 69021、330 没有 ⇒ 取 331；只激活 330 时取 330。
    assert.equal(focus({ progress: progressOf([331, 330]) }).cellId, 331);
    const onlyPlain = focus({ progress: progressOf([330, 350]) });
    assert.equal(onlyPlain.cellId, 330, '都没建筑 ⇒ cellId 升序');
    assert.equal(onlyPlain.tier, TERRITORY_HOME_FOCUS_TIER.Patrol);
});

test('落点：所有档同时有货 ⇒ 关卡优先（六档是真优先级，不是"谁先遍历到"）', () => {
    const result = focus({
        progress: progressOf([327, 348, 373, 330]),
        randomResourceOpenableCells: [300],
    });
    assert.equal(result.cellId, 327);
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.Stage);
});

test('落点③：已经领过的固定宝箱不算（固定资源格没有"区域"口径）', () => {
    const result = focus({ progress: progressOf([348], [348]) });
    assert.equal(result.cellId, START_CELL);
});

// ---------------------------------------------------------------- 边界

test('落点：进度未就绪（progress 为空）⇒ 直接回初始建筑，不许崩', () => {
    assert.equal(territoryHomeFocusCell({
        map: MAP,
        progress: null,
        stageByCell: STAGE_BY_CELL,
        randomResourceOpenableCells: [300],
    }).cellId, START_CELL);
});

test('落点：玩家手动关掉的格子（isDisabled）跳过', () => {
    const progress = progressOf([347]);
    assert.equal(focus({ progress }).cellId, 347, '先确认 347 本来会被选中');
    progress.setDisabled(347, true);
    assert.equal(focus({ progress }).cellId, START_CELL);
});

test('落点：结果不随 sites 遍历顺序漂（倒序喂进去同一答案）', () => {
    const reversed = territoryHomeFocusCell({
        map: { ...MAP, sites: [...MAP.sites].reverse() },
        progress: progressOf([327, 328, 288, 309, 348, 373, 331]),
        stageByCell: STAGE_BY_CELL,
        randomResourceOpenableCells: [388, 300],
    });
    assert.equal(reversed.cellId, 328);
    assert.equal(reversed.tier, TERRITORY_HOME_FOCUS_TIER.Stage);
});

test('落点：关卡格绑不到关卡行时仍留在关卡档（排到末尾，不掉到下一档）', () => {
    const progress = progressOf([327]);
    const input: ITerritoryHomeFocusInput = {
        map: MAP,
        progress,
        // 故意把 stageByCell 清空 = 关卡表没拉回来
        stageByCell: new Map(),
        randomResourceOpenableCells: [300],
    };
    const result = territoryHomeFocusCell(input);
    assert.equal(result.cellId, 327, '未通过的关卡就是未通过的关卡，只是顺序无从判断');
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.Stage);
});

test('落点：七章的真实地图都能给出落在图内的格子', () => {
    for (let number = 1; number <= 7; number++) {
        const map = chapter(number);
        const total = map.rows * map.columns;
        const binding = new Map();
        const empty = new TerritoryProgress(map);
        const result = territoryHomeFocusCell({
            map,
            progress: empty,
            stageByCell: binding,
            randomResourceOpenableCells: [],
        });
        assert.equal(result.cellId, map.startCellId, `第 ${number} 章：空进度 ⇒ 初始建筑`);
        assert.ok(result.cellId >= 0 && result.cellId < total, `第 ${number} 章：格子号越界`);
    }
});

test('落点：进度判据只吃四个查询，不吃钱包 / 存档', () => {
    // 结构化子集的用意：地图侧拿到的是 `ITerritoryProgressView`，不是 `TerritoryProgress` 实例。
    const view: ITerritoryHomeFocusQuery = {
        isCellUnlocked: (cellId: number) => cellId === 327,
        isAreaPassed: () => false,
        isDisabled: () => false,
    };
    assert.equal(focus({ progress: view }).cellId, 327);
});
