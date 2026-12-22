/**
 * 救援宝箱引导气泡与橙色光圈层级（2026-12-18 第 278 批）。
 *
 * ## 现象
 *
 * 用户截图：`6-1 前往救援` 的橙色六边形光圈（`FocusRing`，`#FFCE1C`）直接横穿巡逻宝箱
 * 267 头顶的「救救我！」气泡 —— 气泡挂在 `StationBadgeLayer`（地图内容层），引导层在
 * Canvas 之上，光圈不会自动把气泡圈进去。
 *
 * ## 口径
 *
 * 沿用关卡编号气泡的既有机制（§132.2 `IGuideFocusTarget.extra`）：把地块格同格头顶的
 * 气泡节点一起交给引导层做**并集包围盒**（一个孔 + 圆角框包住地块与气泡），描边不再穿过气泡。
 *
 * 钉三件事：
 * ① `TerritoryMapView.getGuideBubbleNodes` 按格收齐关卡编号 / 救救我 / 解锁条件气泡，
 *    同格交替而隐藏的那颗不收（隐藏节点不该撑大光圈）；
 * ② `MainTerritoryMap.getGuideFocusExtraNodes` 对 `Map/Chest_Rescue` 走并集气泡（含前置未通关
 *    回退到关卡格时该关卡的编号气泡），`Map/Level_*` 维持只取编号气泡；
 * ③ 组合层把额外节点原样交给视图（`extra`），视图层两处气泡 getter 都存在。
 *
 * 2026-12-21 补充（用户截图）：点巡逻宝箱本身时不画橙色描边地块提示，只留手指点击
 * （`hideRing`；回退到关卡格时仍显示光圈）；描边隐藏不影响气泡 extra 并集与手指上抬。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';

const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const MAIN_MAP_SRC = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
const RESCUE_BUBBLE_SRC = readFileSync('assets/script/app/territory/view/TerritoryChestRescueBubbleView.ts', 'utf8');
const CONDITION_BUBBLE_SRC = readFileSync('assets/script/app/territory/view/TerritoryConditionBubbleView.ts', 'utf8');
const COMPOSITION_SRC = readFileSync('assets/script/app/bootstrap/guide/GuideComposition.ts', 'utf8');

test('地图视图按格收齐头顶气泡：关卡编号 / 救救我 / 解锁条件；隐藏的那颗不收', () => {
    const MapView = loadTerritoryMapViewClass();
    const view = new MapView();
    const level = { activeInHierarchy: true };
    const rescue = { activeInHierarchy: true };
    const condition = { activeInHierarchy: true };
    view.stationViews = new Map([[267, { getLevelBubbleNode: () => level }]]);
    view.rescueBubbleView = { getBubbleNode: (cellId: number) => cellId === 267 ? rescue : null };
    view.conditionBubbleView = { getBubbleNode: (cellId: number) => cellId === 267 ? condition : null };

    // 沙盒里返回的是另一 realm 的数组 ⇒ 摊平后再比对（元素仍是同一批桩对象）。
    const nodesOf = (cellId: number): object[] => [...view.getGuideBubbleNodes(cellId)];
    assert.deepEqual(nodesOf(267), [level, rescue, condition],
        '同格气泡都要交给引导层做并集，否则光圈描边会穿过气泡');
    // 交替显示期：没显示的那颗不该进并集（会把光圈向上撑高一截）。
    condition.activeInHierarchy = false;
    assert.deepEqual(nodesOf(267), [level, rescue]);
    rescue.activeInHierarchy = false;
    assert.deepEqual(nodesOf(267), [level]);
    // 没站点的格 / 没气泡 ⇒ 空数组，退回「只圈地块」。
    assert.deepEqual(nodesOf(999), []);

    // 没有关卡编号气泡、只有救救我气泡（6-1 通关前常态）⇒ 单取救援气泡。
    view.stationViews = new Map();
    rescue.activeInHierarchy = true;
    assert.deepEqual(nodesOf(267), [rescue]);
});

test('Map/Chest_Rescue 焦点把气泡并进光圈；回退关卡片也取该格气泡；Map/Level_* 口径不变', () => {
    const source = ts.createSourceFile('MainTerritoryMap.ts', MAIN_MAP_SRC, ts.ScriptTarget.Latest, true);
    const page = source.statements.find(node => ts.isClassDeclaration(node)
        && node.name?.text === 'MainTerritoryMap') as ts.ClassDeclaration;
    const method = page.members.find(node => ts.isMethodDeclaration(node)
        && node.name.getText(source) === 'getGuideFocusExtraNodes');
    assert.ok(method, 'MainTerritoryMap.ts 缺 getGuideFocusExtraNodes');
    const exports: { create?: (host: object) => { getGuideFocusExtraNodes: (key: string) => readonly object[] } } = {};
    runInNewContext(ts.transpileModule(
        `exports.create = (host) => Object.assign(new (class { ${method!.getText(source)} })(), host);`,
        { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
    ).outputText, { exports, EMPTY_GUIDE_EXTRA: [] });

    const rescueBubble = { name: '救救我' };
    const levelBubble = { name: '1-1' };
    const calls: Array<[string, number]> = [];
    const host = {
        guideFocusCell: 267,
        mapView: {
            getGuideBubbleNodes: (cellId: number) => {
                calls.push(['bubbles', cellId]);
                return cellId === 267 ? [rescueBubble] : cellId === 328 ? [levelBubble] : [];
            },
            getLevelBubbleNode: (cellId: number) => {
                calls.push(['level', cellId]);
                return cellId === 328 ? levelBubble : null;
            },
        },
    };
    const impl = exports.create!(host);
    const extra = (key: string): object[] => [...impl.getGuideFocusExtraNodes(key)];
    // 沙盒实例是 `Object.assign(新实例, host)`，改状态要改到实例自己的字段上。
    const setCell = (cellId: number | null): void => { (impl as unknown as { guideFocusCell: number | null }).guideFocusCell = cellId; };

    assert.deepEqual(extra('Map/Chest_Rescue'), [rescueBubble],
        '6-1 救援宝箱：把「救救我！」气泡一起交给引导层并集（橙色框不许横穿气泡）');
    assert.deepEqual(calls.at(-1), ['bubbles', 267], '必须按当前焦点格取气泡');

    // 前置关卡未通关 ⇒ 候选回退到 1-1 的关卡格 328，这时取的是 328 头顶的「1-1」编号气泡。
    setCell(328);
    assert.deepEqual(extra('Map/Chest_Rescue'), [levelBubble],
        '回退到关卡格时并集的是该格编号气泡，不能漏');
    assert.deepEqual(calls.at(-1), ['bubbles', 328]);

    // 关卡焦点维持旧口径：只取编号气泡。
    calls.length = 0;
    assert.deepEqual(extra('Map/Level_10001'), [levelBubble]);
    assert.deepEqual(calls, [['level', 328]], 'Map/Level_* 仍只取关卡编号气泡');

    // 无气泡 / 非地图焦点 / 还没定下焦点格 ⇒ 空，光圈退回只圈地块。
    setCell(999);
    assert.deepEqual(extra('Map/Chest_Rescue'), []);
    setCell(267);
    assert.deepEqual(extra('Map/Tile_1'), []);
    setCell(null);
    assert.deepEqual(extra('Map/Chest_Rescue'), []);
});

test('接线：气泡视图暴露 getBubbleNode，组合层把额外气泡原样交给引导视图', () => {
    assert.match(RESCUE_BUBBLE_SRC, /getBubbleNode\(cellId: number\): Node \| null/);
    assert.match(CONDITION_BUBBLE_SRC, /getBubbleNode\(cellId: number\): Node \| null/);
    assert.match(MAP_VIEW_SRC, /getGuideBubbleNodes\(cellId: number\): readonly Node\[\]/);
    assert.match(MAIN_MAP_SRC, /focusNode === 'Map\/Chest_Rescue'[\s\S]{0,200}getGuideBubbleNodes\(cellId\)/,
        'Map/Chest_Rescue 必须走 getGuideBubbleNodes，不能只取关卡编号气泡');
    assert.match(COMPOSITION_SRC, /extra: this\.territoryView\?\.getGuideFocusExtraNodes\(key\)/,
        '组合层必须把额外气泡原样交给引导视图');
});
