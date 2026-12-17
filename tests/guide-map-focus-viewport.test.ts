import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { guideMapFocusCells, isTerritoryChestActionable } from '../assets/script/app/territory/application/TerritoryViewState';
import { TERRITORY_SITE_TYPE } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT } from '../assets/script/core/hex/HexGridLayout';

// 执行真实方法；隔离与焦点无关的资源加载和引擎生命周期。
const source = ts.createSourceFile('MainTerritoryMap.ts', readFileSync(
    'assets/script/app/main/MainTerritoryMap.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const page = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'MainTerritoryMap') as ts.ClassDeclaration;
const methodOf = (name: string) => page.members.find(
    node => ts.isMethodDeclaration(node) && node.name.getText(source) === name)!.getText(source);
// `getGuideFocusNode` 把「这一格在不在视口里」交给 `isGuideCellVisible` 了（`ensureGuideFocusVisible`
// 也要用同一份口径），所以两个方法得一起搬进沙箱。而方法之间要互相调到，就必须真的实例化 ——
// 只取 `prototype.getGuideFocusNode` 再 `call(host)` 的话 `this` 是 host，内部方法一个都找不到。
const code = ts.transpileModule(
    `exports.create = (host) => Object.assign(new (class { ${methodOf('getGuideFocusNode')} ${methodOf('isGuideCellVisible')} })(), host);`,
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
const exports: { create?: (host: object) => { getGuideFocusNode: (key: string) => object | null } } = {};
runInNewContext(code, { exports, guideMapFocusCells, HEX_GRID_FACE_WIDTH, HEX_GRID_FACE_HEIGHT,
    Vec3: class {}, UITransform: class {} });

test('首帧定位或视口变化让缓存格离屏时，焦点恢复到另一可翻且可见的格', () => {
    const nodes = new Map([[1, { activeInHierarchy: true, worldPosition: { x: 0, y: 0 } }],
        [2, { activeInHierarchy: true, worldPosition: { x: 150, y: 0 } }]]);
    const viewport = { width: 720, height: 1112, isValid: true,
        convertToNodeSpaceAR: (point: object, out: object) => Object.assign(out, point) };
    const host = { state: { randomResourceOpenableCells: [1, 2] },
        mapView: { getGuideCellNode: (id: number) => nodes.get(id) },
        mapScrollView: { node: { getComponent: () => viewport } },
        // 真实类里 `viewportTransform` 是从 `mapScrollView` 取的 getter；沙箱只搬了方法体，
        // 这里按同一个来源补一个同名字段 —— 少了它 `isGuideCellVisible` 永远判「不在视口里」。
        viewportTransform: viewport,
        guideFocusKey: '', guideFocusCell: null };
    // 局部状态（`guideFocusKey` / `guideFocusCell`）必须跨调用保持 —— 每次新建实例会让
    // 「同一焦点键内不换格」永远成立，那条断言就白测了。
    const impl = exports.create!(host);
    const focus = () => impl.getGuideFocusNode('Map/Tile_1');
    assert.equal(focus(), nodes.get(1));
    // 更近的候选出现也保持当前可见目标，避免呼吸光圈来回跳。
    nodes.get(2)!.worldPosition.x = 0;
    nodes.get(1)!.worldPosition.x = 100;
    assert.equal(focus(), nodes.get(1));
    nodes.get(1)!.worldPosition.y = 400;
    viewport.height = 600;
    assert.equal(focus(), nodes.get(2));
    nodes.get(2)!.activeInHierarchy = false;
    assert.equal(focus(), null);
    nodes.get(1)!.worldPosition.y = 0;
    assert.equal(focus(), nodes.get(1));
});

test('1-1 通关后救援宝箱候选从回退关卡格切回 267：旧缓存格仍在候选外必须换目标', () => {
    // 2026-12-16：首次 1-1 失败 → 卡牌升级 → 回领地 `6-1` 回退指 1-1 主格 328；重打 1-1 通关后
    // `prerequisiteBlockers` 清空，`Map/Chest_Rescue` 的候选变回救援宝箱 267。旧实现只看
    // 「缓存格还可见」就继续认 328，手指永远不衔接到 1001 宝箱。
    const nodes = new Map([[267, { activeInHierarchy: true, worldPosition: { x: 0, y: 200 } }],
        [328, { activeInHierarchy: true, worldPosition: { x: 0, y: 0 } }]]);
    const viewport = { width: 720, height: 1112, isValid: true,
        convertToNodeSpaceAR: (point: object, out: object) => Object.assign(out, point) };
    const sites = [
        { cellId: 327, type: 'stage', footprint: [327], configId: '10001' },
        { cellId: 328, type: 'stage', footprint: [328], configId: '10001', buildingId: '69004' },
        { cellId: 347, type: 'stage', footprint: [347], configId: '10001' },
        { cellId: 267, type: 'patrolChest', footprint: [267], battleId: 1001 },
    ];
    let cleared = false;
    const progress = {
        isOwned: () => false,
        isCellUnlocked: () => true,
        isDisabled: () => false,
        isPrerequisitePending: (id: number) => !cleared && id === 267,
        prerequisiteBlockers: (id: number) => (!cleared && id === 267 ? [327] : []),
    };
    const host = {
        state: {
            map: { sites }, randomResourceOpenableCells: [], siteOpenableCells: [],
            stageByCell: new Map([[327, { levelId: 10001 }], [328, { levelId: 10001 }], [347, { levelId: 10001 }]]),
            chestRescueRules: new Map([[267, {}]]),
            progress,
        },
        mapView: { getGuideCellNode: (id: number) => nodes.get(id) },
        mapScrollView: { node: { getComponent: () => viewport } },
        viewportTransform: viewport,
        guideFocusKey: '', guideFocusCell: null,
    };
    const impl = exports.create!(host);
    const focus = () => impl.getGuideFocusNode('Map/Chest_Rescue');
    assert.equal(focus(), nodes.get(328), '1-1 未通关 ⇒ 焦点回退指 1-1 主格 328');
    cleared = true;
    assert.equal(focus(), nodes.get(267),
        '1-1 通关 ⇒ 候选变回救援宝箱 267，旧缓存格 328 不再属于候选，手指必须衔接过去');
});

test('Map/Chest_N 只给「已翻出未点开」的宝箱，翻地步给「还没翻出来的宝箱」+ 随机格', () => {
    // 资源据点是两步：第一下 unlock（翻出箱子）、第二下 pass（点开箱子）。
    // 11 = 已翻出未点开（2-2 的目标）；12 = 还没翻出来（2-1 的目标）；13 = 关卡；14 = 已领过。
    const progress = {
        isCellUnlocked: (id: number) => id === 11 || id === 14,
        isOwned: (id: number) => id === 14,
    };
    const state = {
        map: { sites: [
            { cellId: 11, type: TERRITORY_SITE_TYPE.FixedResource },
            { cellId: 12, type: TERRITORY_SITE_TYPE.FixedResource },
            { cellId: 13, type: TERRITORY_SITE_TYPE.Stage },
            { cellId: 14, type: TERRITORY_SITE_TYPE.FixedResource },
        ] },
        siteOpenableCells: [12, 13],
        randomResourceOpenableCells: [21],
        stageByCell: new Map<number, { levelId: number }>(),
        progress,
    };

    // 🔴 `2-2 打开宝箱`：这一格此刻已经**不在** `siteOpenableCells`（那里只收未解锁的格），
    // 只判那个集合会得到空集 ⇒ 孔挖不出来 ⇒ 整屏点击区把玩家锁死（实机踩过）。
    assert.deepEqual(guideMapFocusCells('Map/Chest_1', state), [11]);
    // `2-1 翻第1块地`：随机格 + 还能翻出来的宝箱；已翻出/已领过的不算「翻一格」。
    assert.deepEqual(guideMapFocusCells('Map/Tile_1', state), [21, 12]);
    // 箱子都点开了 ⇒ 空集，由调用方退回「无焦点」，不会指到别的格子上。
    assert.deepEqual(guideMapFocusCells('Map/Chest_1',
        { ...state, progress: { ...progress, isOwned: () => true } }), []);
    // 翻地步同理：没有可翻的宝箱时保持原来的随机格口径，不静默变成空。
    assert.deepEqual(guideMapFocusCells('Map/Tile_1', { ...state, siteOpenableCells: [13] }), [21]);
});

test('引导「翻地/点宝箱」判据同源：两步都算可推进，关卡与已领过的不算', () => {
    const progress = {
        isCellUnlocked: (id: number) => id === 11 || id === 14,
        isOwned: (id: number) => id === 14,
    };
    const state = {
        map: { sites: [
            { cellId: 11, type: TERRITORY_SITE_TYPE.FixedResource },
            { cellId: 12, type: TERRITORY_SITE_TYPE.FixedResource },
            { cellId: 13, type: TERRITORY_SITE_TYPE.Stage },
            { cellId: 14, type: TERRITORY_SITE_TYPE.FixedResource },
        ] },
        siteOpenableCells: [12, 13],
        progress,
    };
    // 手指指到哪，点到哪就必须上报 `tileFlipped`（两处共用这一个函数）。
    assert.equal(isTerritoryChestActionable(state, 11), true, '已翻出未点开');
    assert.equal(isTerritoryChestActionable(state, 12), true, '还没翻出来');
    assert.equal(isTerritoryChestActionable(state, 14), false, '已经领过');
    assert.equal(isTerritoryChestActionable(state, 13), false, '关卡不是宝箱');
    assert.equal(isTerritoryChestActionable(state, 99), false, '不存在的格子');
});
