import test from 'node:test';
import assert from 'node:assert/strict';
import type { TerritoryCampaignStage } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import {
    territoryPreviewCells,
    territoryPreviewLevels,
    territoryPreviewRuleCells,
} from '../assets/script/app/territory/model/TerritoryPreview';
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
