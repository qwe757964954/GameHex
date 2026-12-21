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
    territoryHomeFocusTierOf,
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

test('落点档位：七档顺序固定（改号 = 直接改需求）', () => {
    assert.deepEqual(
        [
            TERRITORY_HOME_FOCUS_TIER.ActivatableStage,
            TERRITORY_HOME_FOCUS_TIER.Stage,
            TERRITORY_HOME_FOCUS_TIER.RandomCell,
            TERRITORY_HOME_FOCUS_TIER.FixedChest,
            TERRITORY_HOME_FOCUS_TIER.AsyncPvp,
            TERRITORY_HOME_FOCUS_TIER.Patrol,
            TERRITORY_HOME_FOCUS_TIER.StartCell,
        ],
        [0, 1, 2, 3, 4, 5, 6],
        '需求：已解锁待激活的关卡（第 117 批，最高）>已激活（未通过的关卡）>已激活（未打开的随机格）'
        + '>已激活（未打开的固定格宝箱）>已激活（未通过的异步据点）>已激活（未通过的巡逻野怪）>初始建筑',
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

// ---------------------------------------------------------------- ⓪ 待激活关卡档

const tierOf = (cellId: number, unlock: readonly number[], pass: readonly number[] = []) =>
    territoryHomeFocusTierOf({ map: MAP, progress: progressOf(unlock, pass), stageByCell: STAGE_BY_CELL }, cellId);

test('落点⓪：关卡前置刚满足、还没花银币 ⇒ 就是它（带建筑的承载格）', () => {
    // 关卡 1（configId 10001）的前置是宝箱 348。⚠️ 光是"解锁了 348 但没领"不算满足 ——
    // 显示侧把「前置宝箱解锁了没点开」也算被卡住（画锁不画价），所以这里要 348 **已领**。
    assert.equal(tierOf(327, [], [348]), null, '没配 buildingId 的兄弟格是纯空地，指它没有 UI 可抖');
    assert.equal(tierOf(328, [], [348]), TERRITORY_HOME_FOCUS_TIER.ActivatableStage);
    const result = focus({ progress: progressOf([], [348]) });
    assert.equal(result.cellId, 328);
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.ActivatableStage);
});

test('落点⓪：前置没满足 / 前置宝箱只解锁没领 ⇒ 都不进这一档（界面画的是锁，不是价）', () => {
    assert.equal(tierOf(328, []), null, '348 还没解锁');
    assert.equal(tierOf(328, [348]), null, '348 解锁了但没点开 ⇒ 显示侧仍算被前置卡住');
});

test('落点⓪：压过「已激活未通过的关卡」与随机格（最高优先级）', () => {
    // 合成两张互不相干的战斗区：A 已买下（① 档），B 的前置刚满足（⓪ 档）。
    // 真实章节里 ⓪ 与 ① 不会同区共存（同区买过一格就不再算待激活），所以只能拿合成图钉优先级。
    const map = {
        rows: 20, columns: 20, startCellId: 0,
        sites: [
            { id: 'a1', type: 'stage', cellId: 10, footprint: [10], configId: '9001', buildingId: '69004', unlock: { requiredCells: [] } },
            { id: 'b1', type: 'stage', cellId: 20, footprint: [20], configId: '9002', unlock: { requiredCells: [30] } },
            { id: 'b2', type: 'stage', cellId: 21, footprint: [21], configId: '9002', buildingId: '69004', unlock: { requiredCells: [30] } },
            { id: 'c1', type: 'fixedResource', cellId: 30, footprint: [30], unlock: { requiredCells: [] } },
        ],
    } as unknown as TerritoryMapConfig;
    const progress = new TerritoryProgress(map);
    progress.markCellUnlocked(10);   // A 关买过了（等价 ① 档）
    progress.markCellPassed(30);     // B 关的前置宝箱领了
    const stageByCell = new Map([
        [10, { stage: 1, levelId: 1 }],
        [20, { stage: 2, levelId: 2 }],
        [21, { stage: 2, levelId: 2 }],
    ]) as unknown as ReadonlyMap<number, any>;
    const result = territoryHomeFocusCell({
        map, progress, stageByCell, randomResourceOpenableCells: [40],
    });
    assert.equal(result.cellId, 21, '⓪ 档（21，B 关承载格）压过 ① 档的 10 与 ② 档的随机格 40');
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.ActivatableStage);
});

test('落点⓪：同一关已经买过一格 ⇒ 不再指第二格去付钱', () => {
    // 308/329 解锁后 309 与 310 都"前置满足"，但 310 已经买下（同一关 10002 的手牌在手上了）。
    const unlocked = [308, 329, 310];
    assert.equal(tierOf(309, unlocked), null, '这一场仗已经在手上，再买第二格纯多余');
    const result = focus({ progress: progressOf(unlocked) });
    assert.equal(result.cellId, 310, '镜头落在已激活的那一格（① 档）');
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.Stage);
});

test('落点⓪：整片打穿之后不算「待激活」（前置照样满足，但没什么可做了）', () => {
    assert.equal(tierOf(270, [268, 288, 292], [288]), null);
});

test('落点⓪：玩家手动关掉的待激活关卡格跳过', () => {
    const progress = progressOf([], [348]);
    assert.equal(focus({ progress }).cellId, 328, '先确认本来会选它');
    progress.setDisabled(328, true);
    assert.equal(focus({ progress }).tier, TERRITORY_HOME_FOCUS_TIER.StartCell);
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
    // 350 带建筑 69021（片区中心格）、330 没有 ⇒ 取 350；都没建筑时按 cellId 升序。
    assert.equal(focus({ progress: progressOf([350, 330]) }).cellId, 350);
    const onlyPlain = focus({ progress: progressOf([330, 331]) });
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
    assert.equal(result.cellId, 328, '领取 348 后关卡 1 可激活，不应再指向已领取的宝箱');
    assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.ActivatableStage);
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
        assert.ok(result.cellId >= 0 && result.cellId < total, `第 ${number} 章：格子号越界`);
        // 空进度只有两种合法答案（第 117 批后）：
        // · 新号第一关的直接前置就是初始建筑 ⇒ ⓪ 档落在「待激活的关卡承载格」上，指玩家去点第一下；
        // · 否则没有任何候选 ⇒ 保底初始建筑。
        if (result.tier === TERRITORY_HOME_FOCUS_TIER.ActivatableStage) {
            assert.notEqual(result.cellId, map.startCellId, `第 ${number} 章：⓪ 档不该等于初始建筑`);
        } else {
            assert.equal(result.tier, TERRITORY_HOME_FOCUS_TIER.StartCell, `第 ${number} 章：空进度的另一条路只有保底`);
            assert.equal(result.cellId, map.startCellId, `第 ${number} 章：保底格必须是初始建筑`);
        }
    }
});

test('落点：进度判据只吃五个查询，不吃钱包 / 存档', () => {
    // 结构化子集的用意：地图侧拿到的是 `ITerritoryProgressView`，不是 `TerritoryProgress` 实例。
    const asked: string[] = [];
    const view: ITerritoryHomeFocusQuery = {
        isCellUnlocked: (cellId: number) => { asked.push(`unlocked:${cellId}`); return cellId === 327; },
        isAreaPassed: () => false,
        isDisabled: () => false,
        // 一律「被前置卡住」⇒ ⓪ 档不上场，答案回到 ① 档的 327（本用例只关心"问了谁"）。
        isPrerequisitePending: (cellId: number) => { asked.push(`pending:${cellId}`); return true; },
    };
    assert.equal(focus({ progress: view }).cellId, 327);
    assert.ok(asked.length > 0, '这些查询必须真的被问过（否则这份结构子集就是摆设）');
});
