/**
 * 「引导抖动的目标跟着状态走」的页面级回归（第 104 批，2026-12-03）。
 *
 * 用户口径：
 *
 * > 当地块改变状态之后，就不再播放引导抖动动画，切换下一个地块播放，同时自动挪动
 *
 * 三件事要一起成立，缺一条玩家就会看到「已经做完的事还在抖」或者「抖着抖着镜头跑了」：
 *
 * | 时机 | 必须发生 | 必须**不**发生 |
 * | :-- | :-- | :-- |
 * | 状态刷新、那一格还在候选里 | 什么都不做 | 不许重设目标（重设 = 动画回到第一帧） |
 * | 状态刷新、那一格做完了 | **当场**收掉抖动 | 不许当场挪镜头（开箱 / 演出还在演） |
 * | 演出空下来的下一帧 | 镜头挪到六档挑出的下一格 | 不许漏（排队值要留住） |
 *
 * ## 为什么用 VM 真跑
 *
 * 这段代码全在 `MainTerritoryMap` 里（页面是唯一知道"状态变了没"的地方），
 * 纯读源码只能钉住"调了谁"，钉不住"什么时候调 / 会不会漏 / 会不会拖走镜头"。
 * 所以照 `territory-chapter-clear-followup.test.ts` 的办法把页面类搬进 VM，
 * 桩掉 `mapView` 与 `scrollToCell` 的**执行**（只记调用），两条模型用真模块。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

import * as chapterSwitch from '../assets/script/app/territory/view/TerritoryChapterSwitch';
import * as battleIntro from '../assets/script/app/territory/view/TerritoryBattleIntro';
import * as territoryHomeFocus from '../assets/script/app/territory/model/TerritoryHomeFocus';
import * as territoryGuideShake from '../assets/script/app/territory/model/TerritoryGuideShake';
import * as territoryNodeUI from '../assets/script/app/territory/model/TerritoryNodeUI';
import * as territoryEvents from '../assets/script/app/territory/application/TerritoryEvents';
import * as previewGuideConfig from '../assets/script/app/main/TerritoryPreviewGuideConfig';

const PAGE = 'assets/script/app/main/MainTerritoryMap.ts';

function loadPageClass(): any {
    const code = ts.transpileModule(readFileSync(PAGE, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            experimentalDecorators: true,
        },
    }).outputText;
    const empty = new Proxy({}, {
        get: (_target, key) => key === '__esModule' ? false : () => {},
    });
    const cc = new Proxy({}, {
        get: (_target, key) => {
            if (key === '_decorator') return new Proxy({}, { get: () => () => () => {} });
            return class {};
        },
    });
    const exports: Record<string, any> = {};
    runInNewContext(code, {
        exports,
        console,
        module: { exports },
        require: (name: string) => {
            if (name === 'cc') return cc;
            if (name === '../territory/view/TerritoryChapterSwitch') return chapterSwitch;
            if (name === '../territory/view/TerritoryBattleIntro') return battleIntro;
            // 两条零 `cc` 的纯模型必须给**真模块**：沙盒把未登记的 require 退成 `() => {}`，
            // 页面里那句 `.cellId` / `.keepShaking` 会立刻炸「undefined 的属性」。
            if (name === '../territory/model/TerritoryHomeFocus') return territoryHomeFocus;
            if (name === '../territory/model/TerritoryNodeUI') return territoryNodeUI;
            if (name === '../territory/model/TerritoryGuideShake') return territoryGuideShake;
            // 命令枚举也得给真模块：沙盒把未登记的 require 退成 `() => {}` 之后，
            // `case TerritoryViewCommand.FocusCell` 变成「字符串 === 函数」⇒ 整条 `onCommand`
            // 一个分支都不命中（表现为"回城不挪镜头"的假红，与本文件的断言毫无关系）。
            if (name === '../territory/application/TerritoryEvents') return territoryEvents;
            // 进页面 / 换章的落点（2026-12-09 起固定回初始视角）：`renderAll` 那一拍会调
            // `previewGuideHomeCell`。零 `cc` 的纯模块 ⇒ 给真模块，空壳会返回 `undefined`，
            // 镜头落点整个变成「undefined 格」。
            if (name === './TerritoryPreviewGuideConfig') return previewGuideConfig;
            if (name === '../../framework/ui/PopupManager') {
                return { PopupManager: { inst: { openedPopups: [], get: () => null, closeByClass() {} } } };
            }
            if (name === '../../framework/event/EventMgr') {
                return { EventMgr: { instance: { emit() {}, on() {}, offTarget() {} } } };
            }
            return empty;
        },
    });
    return exports.MainTerritoryMap;
}

let pageClassCache: any = null;
function PageClass(): any {
    if (!pageClassCache) pageClassCache = loadPageClass();
    return pageClassCache;
}

/** 两关 + 一格固定宝箱的极简地图（10、20 是关卡，30 是宝箱）。 */
const SITES = [
    { cellId: 10, type: 'stage' },
    { cellId: 20, type: 'stage' },
    { cellId: 30, type: 'fixedResource' },
];
const STAGES = new Map([
    [10, { stage: 1, levelId: 10001 }],
    [20, { stage: 2, levelId: 10002 }],
]);

interface IHarness {
    page: any;
    /** 每次 `scrollToCell` 的目标格（= 镜头挪到哪）。 */
    moves: number[];
    /** 每次 `setGuideShakeTarget` 的入参。 */
    targets: Array<[number | null, number | null]>;
    mapView: any;
    /** 造一份状态：`pass` 里是「这一片已经打穿」的格。 */
    state(chapterId: number, pass: readonly number[], unlock?: readonly number[]): any;
    render(state: any): void;
    frame(dt?: number): void;
}

function harness(): IHarness {
    const page = new (PageClass())();
    const moves: number[] = [];
    const targets: Array<[number | null, number | null]> = [];
    page.isValid = true;
    const mapView: any = {
        isValid: true,
        isChestPlaying: false,
        chapterClearPlaying: false,
        renderMap() {},
        // 相机缩放（第 126 批）：`renderAll` 的 `resetScroll` 分支会回设计尺寸。
        // 这条用例只关心「镜头挪到哪」，倍率不是它的判据 ⇒ 空实现即可。
        zoom: 1,
        resetMapZoom() {
            return false;
        },
        setGuideShakeTarget(cellId: number | null, mode: number | null) {
            targets.push([cellId, mode]);
        },
    };
    page.mapView = mapView;
    page.renderDetail = () => {};
    // 只桩掉 `scrollToCell` 的**执行**（真实实现要 UITransform / 留白 / `territoryMapOffsetForCell`），
    // 但把它末尾那句 `applyGuideShakeTarget` 照原样接上 —— 那才是"挪到就挂抖动"的真逻辑。
    page.scrollToCell = (cellId: number) => {
        moves.push(cellId);
        page.applyGuideShakeTarget(cellId);
    };
    const state = (
        chapterId: number,
        pass: readonly number[],
        // 2026-12-17 默认相机 = 本章最新「已解锁未通过」关卡；夹具默认只激活第 1 关（10），
        // 需要第 2 关作为下一格时由用例显式把 20 传进 unlock。
        unlock: readonly number[] = [10],
        sites: any[] = SITES,
    ) => ({
        ready: true,
        chapterId,
        chapterCleared: false,
        chapterClearPending: false,
        map: { sites, startCellId: 0 },
        stageByCell: STAGES,
        randomResourceOpenableCells: [],
        progress: {
            isCellUnlocked: (cellId: number) => unlock.includes(cellId),
            isAreaPassed: (cellId: number) => pass.includes(cellId),
            isDisabled: () => false,
            // 这一组夹具的 `sites` 没有 `unlock` 字段 ⇒ 真实模型会判「前置已满足」。
            isPrerequisitePending: () => false,
        },
        layout: {}, art: {}, detail: {},
        revealedCells: [], previewCells: [], victoryBattleCells: null,
    });
    return {
        page, moves, targets, mapView, state,
        render(value: any) { page.state = value; page.renderAll(); },
        frame(dt = 0.016) { page.update(dt); },
    };
}

// ============================================================
// 一、还该抖 ⇒ 一个字节都不许动
// ============================================================

test('★还该抖：状态刷新只做复核，不重设目标（重设 = 动画回到第一帧）', () => {
    const h = harness();
    h.render(h.state(1, []));
    // 首帧：六档挑出第 1 关（10）⇒ 挪过去 + 挂「关卡气泡」抖动。
    assert.deepEqual(h.moves, [10]);
    assert.deepEqual(h.targets, [[10, territoryGuideShake.TERRITORY_GUIDE_SHAKE_MODE.LevelBubble]]);

    const before = h.targets.length;
    // 一格都没变的状态刷新（解锁别的格子 / 钱包变动 / 结算）：不许再调一次 `setGuideShakeTarget`。
    h.render(h.state(1, []));
    h.render(h.state(1, []));
    assert.equal(h.targets.length, before, '还该抖就别重设目标，否则抖动永远停在第一帧');
    assert.deepEqual(h.moves, [10], '也不许重复滚镜头');
    // 抖动时钟没被重起：视图侧那句"同目标直接返回"就是靠这个（`setGuideShakeTarget` 根本没被调）。
    assert.equal(h.page.guideCell, 10);
});

test('★★待激活的关卡格被买下来 ⇒ 形态原地换代（整块 → 气泡），镜头一格都不挪', () => {
    // 首关的承载格（10）配了 buildingId、还没花银币 ⇒ 它同时是「初始视角」与「待激活」那一格
    // （2026-12-09 起进页面固定回章节建筑居中，不再按七档追「下一格」，见 §164）。
    const withBuilding = [
        { cellId: 10, type: 'stage', buildingId: '69004' },
        { cellId: 20, type: 'stage', buildingId: '69005' },
        { cellId: 30, type: 'fixedResource' },
    ];
    const h = harness();
    // 一格都没买 ⇒ 落在 10（待激活），整块抖。
    h.render(h.state(1, [], [], withBuilding));
    assert.deepEqual(h.moves, [10], '镜头先落到初始视角那一格');
    assert.deepEqual(h.targets, [[10, territoryGuideShake.TERRITORY_GUIDE_SHAKE_MODE.ActivatableTile]],
        '待激活的关卡格 ⇒ 整块抖');
    h.targets.length = 0;
    h.moves.length = 0;

    // 买下 10：还是这一格，但价格换成了编号气泡 ⇒ 必须原地重挂成气泡抖。
    h.render(h.state(1, [], [10], withBuilding));
    assert.deepEqual(h.moves, [], '格子没变 ⇒ 镜头不许动');
    assert.deepEqual(h.targets, [[10, territoryGuideShake.TERRITORY_GUIDE_SHAKE_MODE.LevelBubble]],
        '形态换代要重挂一次（那一下重起表正是想要的：新形态从第一帧开始）');
    assert.equal(h.page.guideMode, territoryGuideShake.TERRITORY_GUIDE_SHAKE_MODE.LevelBubble);

    // 形态已经对了 ⇒ 后续刷新不许再重挂（否则动画永远停在第一帧）。
    h.targets.length = 0;
    h.render(h.state(1, [], [10], withBuilding));
    assert.deepEqual(h.targets, [], '形态没变就别重设目标');
});

// ============================================================
// 二、做完了 ⇒ 当场停播，演出空下来才挪
// ============================================================

test('★★★做完了：当帧立刻收掉抖动，但不许当帧挪镜头（演出还在演）', () => {
    const h = harness();
    h.render(h.state(1, []));
    h.targets.length = 0;
    h.moves.length = 0;

    // 第 1 关打穿（`isAreaPassed(10)` 变真）⇒ 它不再是候选。
    h.render(h.state(1, [10], [10, 20]));
    assert.deepEqual(h.targets, [[null, null]], '必须当场收掉：让玩家看着已经打完的关卡继续抖是纯错');
    assert.equal(h.page.guideCell, null);
    assert.deepEqual(h.moves, [], '当帧不许挪镜头（开箱 / 结算 / 演出可能正在用这批节点）');
    assert.equal(h.page.guidePendingCell, 20, '下一格要排上队（六档：第 1 关没了 ⇒ 第 2 关）');
});

test('★★★做完了：演出空下来后的下一帧，镜头挪到下一格并接着抖', () => {
    const h = harness();
    h.render(h.state(1, []));
    h.render(h.state(1, [10], [10, 20]));
    h.targets.length = 0;
    h.moves.length = 0;

    h.frame();
    assert.deepEqual(h.moves, [20], '镜头要自己挪到下一个该做的地方');
    assert.deepEqual(h.targets, [[20, territoryGuideShake.TERRITORY_GUIDE_SHAKE_MODE.LevelBubble]],
        '挪到就跟上挂抖动（一整条链路）');
    assert.equal(h.page.guidePendingCell, null, '排队值用完要清，否则每帧都滚一次');
    assert.equal(h.page.guideCell, 20);

    // 再推一帧：不许重复滚（排队已清）。
    h.moves.length = 0;
    h.frame();
    assert.deepEqual(h.moves, [], '排队清掉后不许再挪');
});

test('★★开箱表演期间只排队不挪，演完再挪（不许丢）', () => {
    const h = harness();
    h.render(h.state(1, []));
    h.render(h.state(1, [10], [10, 20]));
    h.moves.length = 0;

    h.mapView.isChestPlaying = true;
    for (let i = 0; i < 30; i++) h.frame();
    assert.deepEqual(h.moves, [], '开箱表演在写同一批节点，这段不许挪镜头');
    assert.equal(h.page.guidePendingCell, 20, '排队值必须留住 —— 丢了就永远不挪了');

    h.mapView.isChestPlaying = false;
    h.frame();
    assert.deepEqual(h.moves, [20], '表演一结束就挪');
});

test('★★云散 / 换章首通转场期间也不挪（同一条排队，演完再走）', () => {
    const h = harness();
    h.render(h.state(1, []));
    h.render(h.state(1, [10], [10, 20]));
    h.moves.length = 0;

    h.mapView.chapterClearPlaying = true;
    h.frame();
    assert.deepEqual(h.moves, [], '整章云散在演 ⇒ 站着等');
    h.mapView.chapterClearPlaying = false;

    // 首通自动推进的「旧章 → 新章」还没起：这一段也在改地图节点。
    // （真转场 `chapterSwitch` 自己会走 `stepChapterSwitch`，桩不起，所以钉这一档。）
    h.page.chapterClearSwitch = { from: 1, to: 2 };
    h.frame();
    assert.deepEqual(h.moves, [], '首通换章还没起 ⇒ 也在等');
    h.page.chapterClearSwitch = null;

    h.frame();
    assert.deepEqual(h.moves, [20], '两段都收工后才挪');
});

// ============================================================
// 三、边界：没有引导格时一律不动镜头
// ============================================================

test('★没有任何格该抖（都没激活）⇒ 状态刷新不许乱挪镜头', () => {
    const h = harness();
    // 都没激活 ⇒ 七档全空（旧口径回初始建筑）。2026-12-09 起进页面固定回**初始视角**
    // （章节建筑居中 = 第 1 关的承载格 10），那一格没配 buildingId、前置也没买 ⇒ 不挂抖动。
    h.render(h.state(1, [], []));
    assert.deepEqual(h.moves, [10], '首帧仍要落到初始视角（这是进入页面的镜头，不是引导）');
    assert.equal(h.page.guideCell, null, '这一格不该抖');
    h.targets.length = 0;
    h.moves.length = 0;

    h.render(h.state(1, [], []));
    h.frame();
    assert.deepEqual(h.targets, [], '没有引导格 ⇒ 不许收/挂目标');
    assert.deepEqual(h.moves, [], '没有引导格 ⇒ 不许挪镜头（否则每次状态刷新都把玩家拽回去）');
});

test('★换章：旧章的引导格与排队一起作废，不会跨章乱挪', () => {
    const h = harness();
    h.render(h.state(1, []));
    h.render(h.state(1, [10], [10, 20]));      // 排队挪到 20
    h.moves.length = 0;

    // 换到第 2 章：`resetScroll` 那一拍由 `scrollToCell` 重新定目标，旧的排队与引导格必须清掉。
    h.render(h.state(2, []));
    assert.deepEqual(h.moves, [10], '换章只滚一次（六档在**新章**挑的那一格）');
    assert.equal(h.page.guidePendingCell, null, '旧章的排队不许跟过来');
    assert.equal(h.page.guideCell, 10, '新章的目标由首帧那次 `scrollToCell` 重设');
});

// ============================================================
// 四、打赢回城：先站住看战果，再自动走到下一关
// ============================================================

test('★★★打赢回城：先停在战果格，停够 1.2s 才自动走到下一关', () => {
    const h = harness();
    const state = h.state(1, [10], [10, 20]);  // 第 1 关已经打穿，第 2 关已解锁待挑战
    state.victoryBattleCells = [10];           // 这一局打赢的就是它
    h.page.state = state;

    h.page.onCommand({ command: { kind: 'focusCell', cellId: 10 } });
    assert.deepEqual(h.moves, [10], '回城先把镜头落在战果格（§105 的口径不变）');
    assert.equal(h.page.guidePendingCell, 20, '同时排好"下一关"');
    assert.equal(h.page.guideCell, null, '战果格已经完成 ⇒ 不抖');

    // 1.2s 之内一帧都不许走：收地 / 换色 / 宝箱起飞还在这一格上演。
    h.frame(0.5);
    h.frame(0.5);
    h.frame(0.2);
    assert.deepEqual(h.moves, [10], '停够之前不许挪（挪了就是把战果演出掐掉）');

    h.frame();
    assert.deepEqual(h.moves, [10, 20], '停够之后自动走到下一关');
    assert.equal(h.page.guidePendingCell, null);
});

test('★没打赢（victoryBattleCells 不含这一格）⇒ 停在原地，不许把镜头带走', () => {
    const h = harness();
    const state = h.state(1, [10]);            // 这一格确实已通过（可能是别人打的 / 老存档）
    state.victoryBattleCells = [];             // 但这局没有"我打赢了这一格"的边沿
    h.page.state = state;

    h.page.onCommand({ command: { kind: 'focusCell', cellId: 10 } });
    for (let i = 0; i < 120; i++) h.frame();
    assert.deepEqual(h.moves, [10], '没有战果边沿 ⇒ 排队都不该有，镜头留在原地');
    assert.equal(h.page.guidePendingCell, null);
});

// ============================================================
// 五、前置宝箱刚变可激活（第 154 批）
// 「前置宝箱可激活时 UI 也跳动提示（伴随镜头移动）」
// ============================================================

/** 30 号是固定宝箱（`fixedResource`），`unlock` 里不给它 = 还没花银币。 */
function chestState(h: IHarness, locked: boolean): any {
    const value = h.state(1, [], [10]);
    value.revealedCells = [30];
    // `locked` = 前置还没满足（界面上是锁，不是价）。
    value.progress.isPrerequisitePending = (cellId: number) => locked && cellId === 30;
    return value;
}

test('★前置宝箱刚变可激活 ⇒ 镜头带过去 + 挂「宝箱跳动」形态', () => {
    const h = harness();
    // 进页面：30 还锁着（前置没满足）⇒ 镜头落在第 1 关（10），一根手指都不许指向 30。
    h.render(chestState(h, true));
    h.frame();
    assert.ok(!h.moves.includes(30), '还锁着的地块指过去只会弹「先打通 XX」');

    h.moves.length = 0;
    h.targets.length = 0;
    // 前置满足 ⇒ 这一格变成「摆着宝箱图 + 银币价」的可激活状态。
    h.render(chestState(h, false));
    assert.deepEqual(h.moves, [], '状态刷新只排队，当帧不许挪（开箱 / 云散可能正在写同一批节点）');
    assert.equal(h.page.guidePendingCell, 30, '发现新目标就排上队');

    h.frame();
    assert.deepEqual(h.moves, [30], '演出空下来 ⇒ 镜头带过去');
    assert.deepEqual(h.targets, [[30, territoryGuideShake.TERRITORY_GUIDE_SHAKE_MODE.ActivatableChest]],
        '到位就挂上形态（那一段「跳 1.5s → 歇 4s」由视图自己循环）');
    assert.equal(h.page.guideCell, 30);
});

test('★进页面时宝箱已经是可激活 ⇒ 只建基线，镜头不许乱飞', () => {
    const h = harness();
    h.render(chestState(h, false));
    h.frame();
    h.frame();
    assert.ok(!h.moves.includes(30), '第一次看到的地图里，每个待激活宝箱都是"新出现"，报了就是镜头乱飞');
    assert.equal(h.page.guidePendingCell, null);
    assert.deepEqual(h.moves, [10], '照样落在七档挑出的第 1 关');
});

test('★买下来 / 领掉的宝箱不再报「刚变可激活」', () => {
    const h = harness();
    h.render(chestState(h, true));
    h.frame();
    // 花银币买下 30（变成「已解锁未打开」）⇒ 它不再属于"待激活"，只是原有的固定宝箱档。
    const bought = h.state(1, [], [10, 20, 30]);
    bought.revealedCells = [30];
    h.moves.length = 0;
    h.targets.length = 0;
    h.render(bought);
    h.frame();
    assert.ok(!h.moves.includes(30), '已经付过钱的格不该被当成"刚可激活"再指一次');
    assert.equal(h.page.guidePendingCell, null);
});

test('★前置没满足（还锁着）的宝箱永远不进这份边沿表', () => {
    const h = harness();
    h.render(chestState(h, true));
    h.frame();
    h.moves.length = 0;
    // 再刷一次、仍然锁着：状态没变，什么都不该发生。
    h.render(chestState(h, true));
    h.frame();
    assert.deepEqual(h.moves, []);
    assert.equal(h.page.guidePendingCell, null);
    assert.equal(h.page.activatableChests.size, 0, '锁着的格一条都不许进基线');
});
