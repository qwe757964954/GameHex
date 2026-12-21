import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import {
    TERRITORY_PREVIEW_PATROL_HIDDEN_CELLS,
    TERRITORY_PREVIEW_PATROL_SPECIAL_BATTLE_ID,
    TERRITORY_PREVIEW_PATROL_VISIBLE_CELLS,
    territoryPreviewCells,
    territoryPreviewLevels,
    territoryPreviewRuleCells,
} from '../assets/script/app/territory/model/TerritoryPreview';
import { territoryRevealedCells } from '../assets/script/app/territory/model/TerritoryCellReveal';
import {
    TERRITORY_PREVIEW_TYPE,
    readTerritoryPreviewRules,
    type ITerritoryPreviewRule,
} from '../assets/script/app/territory/model/TerritoryPreviewConfig';

/**
 * 用户 2026-12-07：
 *
 *   > 「为什么以前做的关卡预告功能没有了，重新找回来，并做成新的配置表，地块预告表。
 *   >   表格的内容 填写预告的地块 id（关卡类的全部展示，或者是填写格子 id）
 *   >   以及前置需要解锁关联的预告，没有填前置地块的就直接展示」
 *
 * 分三层验：
 *  ① 表解析（容错口径：脏行 / 重复 id / 悬空前置）；
 *  ② 行为（关卡类整关 footprint、地块类单格、前置判据、配表优先且不再依赖关卡绑定）；
 *  ③ 兜底（空表 ⇒ 上一版「第 1 关 + 全部首领」推导逐格一致）。
 */

/**
 * 与 `territory-preview.test.ts` 同构的 5×5 夹具：
 * `10001(stage 1) → 10005(boss 5) → 10010(boss 10)`，10001 占 2 格、10010 占 2 格。
 */
const map = configureTerritoryMap({
    version: 1, mapKind: 'territoryChapter', id: 'previewConfig', name: 'previewConfig',
    chapterId: 1, rows: 5, columns: 5, startCellId: 0, background: '',
    sites: [
        { id: 'stage_1a', type: 'stage', cellId: 5, footprint: [5], configId: '10001',
            unlock: { requiredCells: [2] } },
        { id: 'stage_1b', type: 'stage', cellId: 6, footprint: [6], configId: '10001',
            unlock: { requiredCells: [2] } },
        { id: 'boss_1', type: 'boss', cellId: 12, footprint: [12], configId: '10005',
            unlock: { requiredCells: [6] } },
        { id: 'boss_2', type: 'boss', cellId: 18, footprint: [18], configId: '10010',
            unlock: { requiredCells: [12] } },
        { id: 'boss_2b', type: 'boss', cellId: 19, footprint: [19], configId: '10010',
            unlock: { requiredCells: [12] } },
    ],
    randomSites: { triggerSilver: 10, rewardPoolId: '2001', candidateCells: [7], maxActive: 1 },
});

function stage(levelId: number, order: number, isBoss: boolean): TerritoryCampaignStage {
    return { levelId, stage: order, isBoss, chapterId: 1 } as unknown as TerritoryCampaignStage;
}

const stageByCell = new Map<number, TerritoryCampaignStage>([
    [5, stage(10001, 1, false)],
    [6, stage(10001, 1, false)],
    [12, stage(10005, 5, true)],
    [18, stage(10010, 10, true)],
    [19, stage(10010, 10, true)],
]);

function rule(id: number, type: number, target: number, requireId = 0, cardId = 0): ITerritoryPreviewRule {
    return { id, type, target, requireId, cardId };
}

/** 一段「第 1 章」的表配置：第 1 关直出、首领逐级等前一关。 */
const CHAPTER_RULES: ITerritoryPreviewRule[] = [
    rule(1, TERRITORY_PREVIEW_TYPE.Level, 10001),
    rule(2, TERRITORY_PREVIEW_TYPE.Level, 10005, 1),
    rule(3, TERRITORY_PREVIEW_TYPE.Level, 10010, 2),
];

function cellsOf(progress: TerritoryProgress, rules: readonly ITerritoryPreviewRule[],
    isCellActivated?: (cellId: number) => boolean): number[] {
    return territoryPreviewCells({
        sites: map.sites,
        stageByCell,
        isAreaPassed: (cellId) => progress.isAreaPassed(cellId),
        rules,
        isCellActivated,
    });
}

// ============================================================
// 一、表解析
// ============================================================

test('正常 6 行能原样读出来，按 previewId 升序', () => {
    const rules = readTerritoryPreviewRules([
        { previewId: 2, previewType: 1, previewTarget: 10005, requirePreviewId: 1 },
        { previewId: 1, previewType: 1, previewTarget: 10001, requirePreviewId: 0 },
    ]);
    assert.deepEqual(rules, [
        { id: 1, type: 1, target: 10001, requireId: 0, cardId: 0 },
        { id: 2, type: 1, target: 10005, requireId: 1, cardId: 0 },
    ]);
});

test('脏行静默跳过：类型不是 1/2、id/target 非正整数、行不是对象', () => {
    const rules = readTerritoryPreviewRules([
        { previewId: 1, previewType: 9, previewTarget: 10001 },
        { previewId: 0, previewType: 1, previewTarget: 10001 },
        { previewId: 2, previewType: 1, previewTarget: 0 },
        { previewId: 3, previewType: 1, previewTarget: 10001.5 },
        null,
        'not a row',
        [],
        { previewId: 4, previewType: 2, previewTarget: 7 },
    ]);
    assert.deepEqual(rules, [{ id: 4, type: 2, target: 7, requireId: 0, cardId: 0 }]);
});

test('重复 previewId 取首行（后行忽略）', () => {
    const rules = readTerritoryPreviewRules([
        { previewId: 1, previewType: 1, previewTarget: 10001 },
        { previewId: 1, previewType: 2, previewTarget: 7 },
    ]);
    assert.deepEqual(rules, [{ id: 1, type: 1, target: 10001, requireId: 0, cardId: 0 }]);
});

test('悬空 / 自引的前置 ⇒ 按直接展示（配错前置不该让整条预告消失）', () => {
    const rules = readTerritoryPreviewRules([
        { previewId: 1, previewType: 1, previewTarget: 10001, requirePreviewId: 99 },
        { previewId: 2, previewType: 1, previewTarget: 10005, requirePreviewId: 2 },
    ]);
    assert.deepEqual(rules.map((item) => item.requireId), [0, 0]);
});

test('非数组 / 空表 ⇒ 空数组（调用方据此走旧推导）', () => {
    for (const input of [null, undefined, {}, '', 0]) {
        assert.deepEqual(readTerritoryPreviewRules(input), []);
    }
    assert.deepEqual(readTerritoryPreviewRules([]), []);
});

// ============================================================
// 二、行为：关卡类整关 footprint、地块类单格、前置判据
// ============================================================

test('★关卡类预告：整关 footprint 一起露出（10001 两块都给）', () => {
    const progress = new TerritoryProgress(map);
    assert.deepEqual(cellsOf(progress, [rule(1, TERRITORY_PREVIEW_TYPE.Level, 10001)]), [5, 6]);
});

test('★地块类预告：只露填的那一格，不带同关的兄弟格', () => {
    const progress = new TerritoryProgress(map);
    assert.deepEqual(cellsOf(progress, [rule(1, TERRITORY_PREVIEW_TYPE.Cell, 6)]), [6]);
    // 同一条表里两种类型混用：并集去重
    assert.deepEqual(cellsOf(progress, [
        rule(1, TERRITORY_PREVIEW_TYPE.Level, 10001),
        rule(2, TERRITORY_PREVIEW_TYPE.Cell, 12),
    ]), [5, 6, 12]);
});

test('★没填前置 ⇒ 直接展示；填了前置 ⇒ 前一条通关后才展示', () => {
    const progress = new TerritoryProgress(map);
    // 开局：只有第 1 关直出，两个首领都还压着。
    assert.deepEqual(cellsOf(progress, CHAPTER_RULES), [5, 6]);
    // 第 1 关通关 ⇒ 首领 1 出来，首领 2 仍压着。
    progress.markCellPassed(5);
    assert.deepEqual(cellsOf(progress, CHAPTER_RULES), [5, 6, 12]);
    // 首领 1 通关 ⇒ 首领 2 出来（整关两块）。
    progress.markCellPassed(12);
    assert.deepEqual(cellsOf(progress, CHAPTER_RULES), [5, 6, 12, 18, 19]);
});

test('前置引用**非上一项**也能触发（A 关的预告可以等 C 关）', () => {
    const progress = new TerritoryProgress(map);
    const rules = [
        rule(1, TERRITORY_PREVIEW_TYPE.Level, 10001),
        rule(2, TERRITORY_PREVIEW_TYPE.Level, 10010, 1), // 跳过 10005
    ];
    assert.deepEqual(cellsOf(progress, rules), [5, 6]);
    progress.markCellPassed(6);
    assert.deepEqual(cellsOf(progress, rules), [5, 6, 18, 19], '只认被引用的那条，不看中间关');
});

test('地块类前置：isCellActivated 解锁就算（不必通关）', () => {
    const progress = new TerritoryProgress(map);
    const rules = [
        rule(1, TERRITORY_PREVIEW_TYPE.Cell, 7),
        rule(2, TERRITORY_PREVIEW_TYPE.Level, 10010, 1),
    ];
    assert.deepEqual(cellsOf(progress, rules), [7], '解锁前：只有地块 7 本身直出');
    // 7 一解锁 ⇒ 首领 2 的预告就出来（不通关也放行）。
    assert.deepEqual(cellsOf(progress, rules, (cellId) => cellId === 7), [7, 18, 19]);
    // 不传 isCellActivated 时退化成「区域已通过」，7 没通关 ⇒ 仍然压着。
    const fallback = territoryPreviewCells({
        sites: map.sites,
        stageByCell,
        isAreaPassed: () => false,
        rules,
    });
    assert.deepEqual(fallback, [7]);
});

test('嵌套前置：地块等另一地块、被等的地块自己又挂关卡前置 ⇒ 沿链逐级校验（249 等 332、332 等 10002）', () => {
    const progress = new TerritoryProgress(map);
    const rules = [
        rule(1, TERRITORY_PREVIEW_TYPE.Level, 10001),
        rule(2, TERRITORY_PREVIEW_TYPE.Cell, 12, 1),
        rule(3, TERRITORY_PREVIEW_TYPE.Cell, 19, 2),
    ];
    // 只通了 10005 的格（12）但 10001 没通（前置链断）⇒ 2 不算就绪 ⇒ 3 不展示（只剩直出的第 1 关 [5,6]）。
    progress.markCellPassed(12);
    assert.deepEqual(cellsOf(progress, rules), [5, 6], '链上任何一环没成就压着');
    // 10001 也通了 ⇒ 2 就绪 ⇒ 3 展示。
    progress.markCellPassed(5);
    assert.deepEqual(cellsOf(progress, rules), [5, 6, 12, 19]);
});

test('★配表优先且不再依赖关卡绑定：stageByCell 为空也照样按表露出', () => {
    const progress = new TerritoryProgress(map);
    const cells = territoryPreviewCells({
        sites: map.sites,
        stageByCell: new Map(),
        isAreaPassed: () => false,
        rules: [rule(1, TERRITORY_PREVIEW_TYPE.Level, 10005)],
    });
    assert.deepEqual(cells, [12], '关卡类靠 configId 找格，不需要 levelInfo 绑定');
});

test('表里没有的关卡 ⇒ 一格都不露（表是唯一真源，不再自动补位）', () => {
    const progress = new TerritoryProgress(map);
    assert.deepEqual(cellsOf(progress, [rule(1, TERRITORY_PREVIEW_TYPE.Level, 10005)]), [12],
        '只配了首领 ⇒ 只有首领出现');
    // 换成本章不存在的关卡 id
    assert.deepEqual(cellsOf(progress, [rule(1, TERRITORY_PREVIEW_TYPE.Level, 99999)]), []);
});

test('显式调用 ruleCells 传空表 ⇒ 空（调用方不必先判长度）', () => {
    const progress = new TerritoryProgress(map);
    assert.deepEqual(territoryPreviewRuleCells([], {
        sites: map.sites,
        stageByCell,
        isAreaPassed: (cellId) => progress.isAreaPassed(cellId),
    }), []);
});

// ============================================================
// 三、兜底：空表 = 上一版推导，逐格一致
// ============================================================

test('★不传 rules ⇒ 与旧推导（第 1 关 + 全部首领）逐格相同', () => {
    const cases: Array<(progress: TerritoryProgress) => void> = [
        () => {},
        (progress) => { progress.markCellPassed(5); },
        (progress) => { progress.markCellPassed(5); progress.markCellPassed(12); },
    ];
    for (const seed of cases) {
        const progress = new TerritoryProgress(map);
        seed(progress);
        const legacy = territoryPreviewLevels({
            sites: map.sites,
            stageByCell,
            isAreaPassed: (cellId) => progress.isAreaPassed(cellId),
        }).flatMap((level) => level.cells).sort((a, b) => a - b);
        const noRules = territoryPreviewCells({
            sites: map.sites,
            stageByCell,
            isAreaPassed: (cellId) => progress.isAreaPassed(cellId),
        });
        assert.deepEqual(noRules, legacy);
    }
    // 空数组与「不传」等价（老 bundle 不带该字段）
    const progress = new TerritoryProgress(map);
    assert.deepEqual(cellsOf(progress, []), territoryPreviewCells({
        sites: map.sites,
        stageByCell,
        isAreaPassed: (cellId) => progress.isAreaPassed(cellId),
    }));
});

// ============================================================
// 四、真表（第 1 章巡逻宝箱1-1 的预告必须跟着地图格集走）
// ============================================================

const ROOT = path.resolve(import.meta.dirname, '..');
const PREVIEW_TABLE = path.join(ROOT, 'assets/remoteRef/territoryPreview.json');
const CLIENT_TABLE = path.join(ROOT, '..', 'doc/塔防数据配置/json/client/territoryPreview.json');
const CHAPTER_MAP = path.join(ROOT, 'assets/resources/config/territory-maps/chapter_01.json');

/**
 * 用户 2026-12-14：
 *
 *   > 「现在角色解锁的预告绑定的 1001 从旧的 346 366 387 368 挪动到了 287 267 247 226 246
 *   >   这几个格子，对应的预告也要同步更新成 287 267 247 226 246，旧的 346 这几个格子就不需要预告了」
 *
 * 地图是外部维护的，宝箱组随时可能整片挪位（12-14 就挪过一次，`battleId` 还对调了）。锚点格
 * 只认 `patrolId` / `buildingId` 那一格，格集靠 `battleId` 分组 ⇒ 表与地图必须一起改，漏改
 * 一侧就是「预告了一片空海」或者「宝箱立起来但没预告」。这条守卫把两侧钉在一起。
 */
test('真表：第 1 章巡逻宝箱1-1 的 5 格开局即预告（与 1-1 同拍），旧的 346/366/368/387 不再预告', () => {
    const raw = JSON.parse(readFileSync(PREVIEW_TABLE, 'utf8')) as { k: string[]; v: number[][] };
    const chapter = JSON.parse(readFileSync(CHAPTER_MAP, 'utf8')) as {
        sites: { cellId: number; type: string; battleId?: number }[];
    };

    const groupCells = (battleId: number) => chapter.sites
        .filter((site) => site.type === 'patrolChest' && site.battleId === battleId)
        .map((site) => site.cellId)
        .sort((a, b) => a - b);
    assert.deepEqual(groupCells(1001), [226, 246, 247, 267, 287], '地图上 1001 组的格集（守卫基准）');

    const index = (name: string) => raw.k.indexOf(name);
    const typeAt = index('previewType');
    const targetAt = index('previewTarget');
    const requireAt = index('requirePreviewId');
    const tileRules = raw.v.filter((row) => row[typeAt] === TERRITORY_PREVIEW_TYPE.Cell);
    const targets = new Set(tileRules.map((row) => row[targetAt]));

    for (const cell of groupCells(1001)) {
        const row = tileRules.find((item) => item[targetAt] === cell);
        assert.ok(row, `1001 组的 ${cell} 格没有地块预告行 —— 宝箱披露期不会立模型、也不喊「救救我」`);
        assert.equal(row[requireAt], 0, `${cell} 的披露时机是「进入游戏即披露」，与关卡 1-1（previewId 1）同拍`);
    }
    for (const cell of [346, 366, 368, 387]) {
        assert.ok(!targets.has(cell), `旧的 ${cell} 不该再有预告：那 4 格已改属怪物宝箱1-3`);
    }

    // 三写一致：`doc/.../json/client` 是导表产物，改表后忘了它 ⇒ 下次全量导出被覆盖回去。
    // 换机器只会 checkout 本仓库，那份可能不存在 ⇒ 缺文件就跳过，不制造假红。
    if (existsSync(CLIENT_TABLE)) {
        const client = JSON.parse(readFileSync(CLIENT_TABLE, 'utf8')) as {
            previewId: number; previewType: number; previewTarget: number; requirePreviewId: number;
        }[];
        const clientTiles = client
            .filter((row) => row.previewType === TERRITORY_PREVIEW_TYPE.Cell)
            .map((row) => `${row.previewId}:${row.previewTarget}:${row.requirePreviewId}`)
            .sort();
        const tableTiles = tileRules
            .map((row) => `${row[index('previewId')]}:${row[targetAt]}:${row[requireAt]}`)
            .sort();
        assert.deepEqual(clientTiles, tableTiles, 'client json 与 remoteRef 的地块预告必须逐行一致');
    }
});


test('章闸：直出地块规则（前置 0）只在本章生效，不串到别的章的同名格', () => {
    // 2026-12-14 第 212 批：1-1 巡逻宝箱 5 格改成开局直出（`requirePreviewId = 0`），而
    // 226/246/247/267/287 在第 2~7 章也有同名格（站点类型还各不相同）⇒ 没有章闸就会串章。
    const progress = new TerritoryProgress(map);
    const own = [
        rule(1, TERRITORY_PREVIEW_TYPE.Level, 10001),
        rule(2, TERRITORY_PREVIEW_TYPE.Cell, 7),
    ];
    assert.deepEqual(cellsOf(progress, own), [5, 6, 7], '本章有目标关卡（10001）⇒ 直出地块照常披露');
    // 把关卡型目标换成本章没有的关卡（第 2~7 章是 10011..）⇒ 直出地块不跟着泄露过去。
    const foreign = [
        rule(1, TERRITORY_PREVIEW_TYPE.Level, 10011),
        rule(2, TERRITORY_PREVIEW_TYPE.Cell, 7),
    ];
    assert.deepEqual(cellsOf(progress, foreign), [], '别的章没有这批关卡 ⇒ 直出地块一条都不披露');
});

// ============================================================
// 五、1001 巡逻宝箱预告特例：只展示承载格 267 与兄弟格 247，其余等解锁再散云
// ============================================================

/**
 * 用户 2026-12-15：
 *
 *   > 「还是 关卡预告1001巡逻宝箱 特殊处理，触发关卡预告只展示格子 id 247 267 两格的内容，
 *   >   其他格子还是等到解锁才做云雾消散（为了消散的视觉效果做的更好）」
 *
 * 表里 1001 组 5 格仍各有预告行（上一条真表守卫钉着），只在**披露集合**上收口：
 * 267（承载格）/ 247 可见；226 / 246 / 287 留云里，等 1-1（327）通过后随正常揭示散云。
 * 2026-12-15 晚间用户裁决：全部从 246 迁回 267，承载格（立真模型 + 喊「救救我」+ 手指引导）是 267。
 */
const patrolPreviewMap = configureTerritoryMap({
    version: 1, mapKind: 'territoryChapter', id: 'previewPatrol', name: 'previewPatrol',
    chapterId: 1, rows: 20, columns: 20, startCellId: 0, background: '',
    sites: [
        { id: 'stage_1a', type: 'stage', cellId: 5, footprint: [5], configId: '10001',
            unlock: { requiredCells: [2] } },
        ...[226, 246, 247, 267, 287].map((cellId) => ({
            id: 'patrolChest_200', type: 'patrolChest', cellId, footprint: [cellId],
            battleId: 1001, unlock: { requiredCells: [5] },
        })),
        // 同型的别组巡逻宝箱（battleId 1003）：特例只认 1001，不能把别组的预告格也一起吞掉。
        { id: 'patrolChest_other', type: 'patrolChest', cellId: 300, footprint: [300],
            battleId: 1003, unlock: { requiredCells: [5] } },
        // 同 battleId 1001、但不在 1001 组格号里的合成格（夹具常用写法）⇒ 也不许被吞。
        { id: 'patrolChest_synthetic', type: 'patrolChest', cellId: 1, footprint: [1],
            battleId: 1001, unlock: { requiredCells: [5] } },
    ],
    randomSites: { triggerSilver: 10, rewardPoolId: '2001', candidateCells: [7], maxActive: 1 },
});

const patrolRules: ITerritoryPreviewRule[] = [
    rule(1, TERRITORY_PREVIEW_TYPE.Level, 10001),
    rule(8, TERRITORY_PREVIEW_TYPE.Cell, 226),
    rule(9, TERRITORY_PREVIEW_TYPE.Cell, 246),
    rule(10, TERRITORY_PREVIEW_TYPE.Cell, 247),
    rule(11, TERRITORY_PREVIEW_TYPE.Cell, 267),
    rule(14, TERRITORY_PREVIEW_TYPE.Cell, 287),
    rule(15, TERRITORY_PREVIEW_TYPE.Cell, 300),
    rule(16, TERRITORY_PREVIEW_TYPE.Cell, 1),
];

test('1001 巡逻宝箱预告：5 行规则只放 267 / 247 两格，其余组格不进披露集合', () => {
    assert.equal(TERRITORY_PREVIEW_PATROL_SPECIAL_BATTLE_ID, 1001);
    assert.deepEqual([...TERRITORY_PREVIEW_PATROL_VISIBLE_CELLS], [247, 267]);
    assert.deepEqual([...TERRITORY_PREVIEW_PATROL_HIDDEN_CELLS], [226, 246, 287]);
    const progress = new TerritoryProgress(patrolPreviewMap);
    const preview = territoryPreviewRuleCells(patrolRules, {
        sites: patrolPreviewMap.sites,
        stageByCell: new Map(),
        isAreaPassed: (cellId) => progress.isAreaPassed(cellId),
    });
    assert.deepEqual(preview, [1, 5, 247, 267, 300],
        '1001 组只留 247/267；关卡 10001（5）、别组（300）、同 battleId 的组外合成格（1）都不受影响');
    // 客厅对照：把 battleId 改成 1003 后 5 行都在（证明过滤只认 1001 的站点身份，不是按格号硬删）。
    const otherMap = configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'previewPatrolOther', name: 'previewPatrolOther',
        chapterId: 1, rows: 20, columns: 20, startCellId: 0, background: '',
        sites: [
            { id: 'stage_1a', type: 'stage', cellId: 5, footprint: [5], configId: '10001',
                unlock: { requiredCells: [2] } },
            ...[226, 246, 247, 267, 287].map((cellId) => ({
                id: 'patrolChest_other', type: 'patrolChest', cellId, footprint: [cellId],
                battleId: 1003, unlock: { requiredCells: [5] },
            })),
        ],
        randomSites: { triggerSilver: 10, rewardPoolId: '2001', candidateCells: [7], maxActive: 1 },
    });
    const otherPreview = territoryPreviewRuleCells(
        patrolRules.filter((item) => item.type === TERRITORY_PREVIEW_TYPE.Level
            || [226, 246, 247, 267, 287].includes(item.target)), {
            sites: otherMap.sites,
            stageByCell: new Map(),
            isAreaPassed: () => false,
        });
    assert.deepEqual(otherPreview, [5, 226, 246, 247, 267, 287],
        'battleId 不是 1001 ⇒ 不套用 247/267 特例');
});

test('真图 chapter_01：开局预告只亮 267 / 247，226 / 246 / 287 留在云里等 1-1 通过后正常揭示', () => {
    const chapter = configureTerritoryMap(JSON.parse(readFileSync(CHAPTER_MAP, 'utf8')));
    const raw = JSON.parse(readFileSync(PREVIEW_TABLE, 'utf8')) as { k: string[]; v: unknown[][] };
    const rules = readTerritoryPreviewRules(
        raw.v.map((row) => Object.fromEntries(raw.k.map((key, i) => [key, row[i]]))));
    const queryOf = (passed: Set<number>) => ({
        sites: chapter.sites,
        stageByCell: new Map(),
        isAreaPassed: (cellId: number) => passed.has(cellId),
        isCellActivated: (cellId: number) => passed.has(cellId),
        rules,
    });

    const fresh = new Set<number>();
    const preview = territoryPreviewCells(queryOf(fresh) as never);
    // 开局：1-1（10001 的 327/328/347）仍是关卡预告；1001 组只留 247 / 267。
    for (const cell of [247, 267, 327, 328, 347]) {
        assert.ok(preview.includes(cell), `开局预告应包含 ${cell}（实得 ${preview.join(',')}）`);
    }
    for (const cell of [226, 246, 287]) {
        assert.equal(preview.includes(cell), false, `${cell} 不该在开局预告里：它要留在云里`);
    }

    // 揭示集合同样不含那 3 格 ⇒ 开局云层照旧盖着它们（_revealedCells 是云的唯一闸）。
    const mapView = territoryRevealedCells(chapter, new TerritoryProgress(chapter), preview);
    for (const cell of [226, 246, 287]) {
        assert.equal(mapView.includes(cell), false, `${cell} 还在云里，不许提前揭开`);
    }
    for (const cell of [247, 267]) {
        assert.equal(mapView.includes(cell), true, `${cell} 要露出内容（267 还要喊「救救我」）`);
    }

    // 1-1 通过 ⇒ 三格由 `requiredCells: [327]` 正常揭示（此时才播云散 + 地块生成），
    // 且它们仍然不进 `previewCells`（云散是 unlock 那一拍的事，不是预告）。
    const passed = new Set<number>([327]);
    const afterPreview = territoryPreviewCells(queryOf(passed) as never);
    for (const cell of [226, 246, 287]) {
        assert.equal(afterPreview.includes(cell), false, `${cell} 通过 1-1 后也不该补进预披露集合`);
    }
    const progress = new TerritoryProgress(chapter);
    progress.markCellPassed(327);
    const afterReveal = territoryRevealedCells(chapter, progress, afterPreview);
    for (const cell of [226, 246, 287]) {
        assert.equal(afterReveal.includes(cell), true, `${cell} 等 1-1 通过后由正常揭示带出（消散那一拍）`);
    }
});
