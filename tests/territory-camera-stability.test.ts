import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

import { buildHexGridLayout } from '../assets/script/core/hex/HexGridLayout';
import {
    clampTerritoryCameraOffset,
    isTerritoryCellInSafeViewport,
    isTerritoryOffsetWithinBounds,
    territoryExploredOffsetBounds,
    territoryMapPositionOfOffset,
} from '../assets/script/app/territory/model/TerritoryCameraBounds';
import {
    TERRITORY_HOME_FOCUS_TIER,
    isTerritoryAutoFocusActivatableChest,
    pickNearestTerritoryCell,
    territoryHomeFocusCell,
} from '../assets/script/app/territory/model/TerritoryHomeFocus';
import {
    TERRITORY_GUIDE_SHAKE_MODE,
    territoryGuideAdvance,
} from '../assets/script/app/territory/model/TerritoryGuideShake';
import {
    configureTerritoryMap,
    TERRITORY_SITE_TYPE,
    type TerritoryMapConfig,
    type TerritorySite,
} from '../assets/script/app/territory/model/TerritoryMapConfig';
import {
    territoryMapContentSize,
    territoryMapOffsetForCell,
} from '../assets/script/app/territory/model/TerritoryMapLayout';
import { territoryMapScrollOffsetOf } from '../assets/script/app/territory/model/TerritoryMapZoom';
import { TerritoryProgress } from '../assets/script/app/territory/model/TerritoryProgress';
import * as territoryHomeFocus from '../assets/script/app/territory/model/TerritoryHomeFocus';
import * as territoryGuideShake from '../assets/script/app/territory/model/TerritoryGuideShake';
import * as territoryNodeUI from '../assets/script/app/territory/model/TerritoryNodeUI';
import * as territoryEvents from '../assets/script/app/territory/application/TerritoryEvents';
import * as chapterSwitch from '../assets/script/app/territory/view/TerritoryChapterSwitch';
import * as battleIntro from '../assets/script/app/territory/view/TerritoryBattleIntro';
import * as previewGuideConfig from '../assets/script/app/main/TerritoryPreviewGuideConfig';

const CHAPTER1: TerritoryMapConfig = configureTerritoryMap(JSON.parse(readFileSync(
    new URL('../assets/resources/config/territory-maps/chapter_01.json', import.meta.url),
    'utf8',
)));
const LAYOUT = buildHexGridLayout(CHAPTER1.rows, CHAPTER1.columns);
const VIEWPORT = { width: 720, height: 1112 };
const PAD_BOTTOM = 355;
const PAD_TOP = 266;

const PAGE_SRC = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
const VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');

// ============================================================
// 方案 2：已探索区域动态相机边界 + 视口安全区判据
// ============================================================

test('探索区边界：仅揭示底部前期地块时禁止镜头跑入顶部海面与未探索云雾区', () => {
    // 模拟玩家激活 14 块前期地块（位于第 15~18 行，靠近起始格 367）。
    const earlyRevealed = [367, 348, 327, 328, 329, 309, 310, 288, 308, 347, 366, 368, 346, 387];
    const bounds = territoryExploredOffsetBounds({
        layout: LAYOUT,
        revealedCells: earlyRevealed,
        fallbackCellId: CHAPTER1.startCellId,
        chapterCleared: false,
        viewport: VIEWPORT,
        paddingBottom: PAD_BOTTOM,
        paddingTop: PAD_TOP,
        zoom: 1,
    });
    assert.ok(bounds.minY > 400, `前期未探索顶部时 minY 应远大于 0，避免露顶部纯海面/云海，实际 ${bounds.minY}`);
    assert.ok(bounds.minY <= bounds.maxY);
    assert.ok(bounds.minX <= bounds.maxX);

    // 异常漂移到 (0, 0)（地图最左上角 = 海面 + 纯白雾）时必须被夹回探索区。
    assert.equal(isTerritoryOffsetWithinBounds({ x: 0, y: 0 }, bounds), false);
    const clamped = clampTerritoryCameraOffset({ x: 0, y: 0 }, bounds);
    assert.equal(clamped.x, bounds.minX);
    assert.equal(clamped.y, bounds.minY);
    assert.equal(isTerritoryOffsetWithinBounds(clamped, bounds), true);

    // 起始格与所有已揭示格的居中偏移必须都在动态边界内。
    for (const cellId of earlyRevealed) {
        const cellOffset = territoryMapOffsetForCell(LAYOUT, cellId, VIEWPORT, {
            paddingBottom: PAD_BOTTOM,
            paddingTop: PAD_TOP,
            zoom: 1,
        });
        assert.equal(isTerritoryOffsetWithinBounds(cellOffset, bounds), true, `已揭示格 ${cellId} 的居中偏移必须落在动态边界内`);
    }
});

test('探索区边界：章节通关散雾后放开为完整地图边界', () => {
    for (const zoom of [0.6, 1, 1.2]) {
        const content = territoryMapContentSize(LAYOUT, PAD_BOTTOM, PAD_TOP);
        const bounds = territoryExploredOffsetBounds({
            layout: LAYOUT,
            revealedCells: [CHAPTER1.startCellId],
            fallbackCellId: CHAPTER1.startCellId,
            chapterCleared: true,
            viewport: VIEWPORT,
            paddingBottom: PAD_BOTTOM,
            paddingTop: PAD_TOP,
            zoom,
        });
        assert.equal(bounds.minX, 0);
        assert.equal(bounds.minY, 0);
        assert.ok(Math.abs(bounds.maxX - Math.max(0, content.width * zoom - VIEWPORT.width)) < 1e-6);
        assert.ok(Math.abs(bounds.maxY - Math.max(0, content.height * zoom - VIEWPORT.height)) < 1e-6);
    }
});

test('探索区边界：极少地块（探索盒小于视口）时保持探索格留在视口内且无 NaN/倒挂', () => {
    const bounds = territoryExploredOffsetBounds({
        layout: LAYOUT,
        revealedCells: [CHAPTER1.startCellId],
        chapterCleared: false,
        viewport: VIEWPORT,
        paddingBottom: PAD_BOTTOM,
        paddingTop: PAD_TOP,
        zoom: 0.8,
    });
    assert.ok(Number.isFinite(bounds.minX) && Number.isFinite(bounds.maxX));
    assert.ok(Number.isFinite(bounds.minY) && Number.isFinite(bounds.maxY));
    assert.ok(bounds.minX <= bounds.maxX);
    assert.ok(bounds.minY <= bounds.maxY);
});

test('偏移与节点位置互逆：territoryMapPositionOfOffset 精确还原 territoryMapScrollOffsetOf', () => {
    const content = { width: 1400, height: 2200 };
    for (const offset of [{ x: 0, y: 0 }, { x: 100, y: 200 }, { x: 680, y: 1088 }]) {
        const pos = territoryMapPositionOfOffset(offset, content, VIEWPORT);
        const roundTrip = territoryMapScrollOffsetOf(pos, content, VIEWPORT);
        assert.ok(Math.abs(roundTrip.x - offset.x) < 1e-9);
        assert.ok(Math.abs(roundTrip.y - offset.y) < 1e-9);
    }
});

test('视口安全区判据：居中目标在安全区内，被顶栏遮挡或远在另一端则返回 false', () => {
    const centerOffset = territoryMapOffsetForCell(LAYOUT, 328, VIEWPORT, {
        paddingBottom: PAD_BOTTOM,
        paddingTop: PAD_TOP,
        zoom: 1,
    });
    assert.equal(isTerritoryCellInSafeViewport({
        layout: LAYOUT,
        cellId: 328,
        offset: centerOffset,
        viewport: VIEWPORT,
        paddingBottom: PAD_BOTTOM,
        paddingTop: PAD_TOP,
        zoom: 1,
    }), true, '刚居中的 328 应落在安全视口内');

    // 地图最北端格 8 远离当前相机，不应判为在安全视口内。
    assert.equal(isTerritoryCellInSafeViewport({
        layout: LAYOUT,
        cellId: 8,
        offset: centerOffset,
        viewport: VIEWPORT,
        paddingBottom: PAD_BOTTOM,
        paddingTop: PAD_TOP,
        zoom: 1,
    }), false);
});

// ============================================================
// 方案 3：就近聚焦 + 过滤未揭示格 + 不回退拉到起始建筑/非抖动格
// ============================================================

test('焦点选点：同档随机格 / 宝箱带锚点时优先就近，不跳去最小 cellId（地图最上方）', () => {
    const progress = new TerritoryProgress(CHAPTER1);
    // 玩家在 328 附近，同时有最上方随机格 10 和身旁随机格 329。
    const focus = territoryHomeFocusCell({
        map: CHAPTER1,
        progress,
        stageByCell: new Map(),
        randomResourceOpenableCells: [10, 329],
        anchorCellId: 328,
        layoutPoints: LAYOUT.points,
    });
    assert.equal(focus.tier, TERRITORY_HOME_FOCUS_TIER.RandomCell);
    assert.equal(focus.cellId, 329, '有锚点时应挑身旁的 329，而不是地图顶端的 10');
});

test('焦点选点：传入 revealedCells 时不选仍压在云下的格子', () => {
    const progress = new TerritoryProgress(CHAPTER1);
    const focus = territoryHomeFocusCell({
        map: CHAPTER1,
        progress,
        stageByCell: new Map(),
        randomResourceOpenableCells: [10, 329],
        revealedCells: [367, 348, 328, 329],
    });
    assert.equal(focus.cellId, 329, '未揭示的 10 被过滤，只选已揭示的 329');
});

test('自动推进收紧：只剩起始建筑保底或异步据点/巡逻怪（无引导抖动目标）时不拉走镜头', () => {
    const map = {
        rows: 20,
        columns: 20,
        startCellId: 367,
        sites: [
            { id: 'c1', type: TERRITORY_SITE_TYPE.FixedResource, cellId: 348, footprint: [348], unlock: { requiredCells: [] } },
            { id: 'p1', type: TERRITORY_SITE_TYPE.AsyncPvp, cellId: 100, footprint: [100], unlock: { requiredCells: [] } },
        ],
    } as unknown as TerritoryMapConfig;

    // 领完宝箱 348 后只剩保底起始建筑 367 ⇒ 只停播，不把镜头拽回 367。
    const onlyStart = new TerritoryProgress(map);
    onlyStart.markCellUnlocked(348);
    onlyStart.markCellPassed(348);
    assert.deepEqual(
        territoryGuideAdvance({ map, progress: onlyStart, stageByCell: new Map(), randomResourceOpenableCells: [] }, 348),
        { keepShaking: false, nextCellId: null, mode: null },
    );

    // 领完宝箱 348 后只剩异步据点 100（没有引导抖动形态）⇒ 不强行拉去打异步据点。
    const onlyPvp = new TerritoryProgress(map);
    onlyPvp.markCellUnlocked(348);
    onlyPvp.markCellPassed(348);
    onlyPvp.markCellUnlocked(100);
    assert.deepEqual(
        territoryGuideAdvance({ map, progress: onlyPvp, stageByCell: new Map(), randomResourceOpenableCells: [] }, 348),
        { keepShaking: false, nextCellId: null, mode: null },
    );
});

test('新增可激活宝箱自动带镜：排除巡逻宝箱与按累计激活格数解锁的支线格', () => {
    const progress = {
        isCellUnlocked: () => false,
        isAreaPassed: () => false,
        isDisabled: () => false,
        isPrerequisitePending: () => false,
    };
    const muted = new Set<number>();
    const normalFixed = {
        id: 'f1', type: TERRITORY_SITE_TYPE.FixedResource, cellId: 348, footprint: [348], unlock: { requiredCells: [] },
    } as unknown as TerritorySite;
    const countGatedFixed = {
        id: 'f2', type: TERRITORY_SITE_TYPE.FixedResource, cellId: 332, footprint: [332],
        unlock: { requiredCells: [], requiredOpenedCellCount: 48 },
    } as unknown as TerritorySite;
    const patrol = {
        id: 'p1', type: TERRITORY_SITE_TYPE.PatrolChest, cellId: 346, footprint: [346],
        unlock: { requiredCells: [], requiredOpenedCellCount: 15 },
    } as unknown as TerritorySite;

    assert.equal(isTerritoryAutoFocusActivatableChest(progress, normalFixed, muted), true);
    assert.equal(isTerritoryAutoFocusActivatableChest(progress, countGatedFixed, muted), false);
    assert.equal(isTerritoryAutoFocusActivatableChest(progress, patrol, muted), false);
    assert.equal(pickNearestTerritoryCell([10, 329], 328, LAYOUT.points), 329);
});

// ============================================================
// 方案 1 + 2 + 3：MainTerritoryMap 页面级镜头仲裁 VM 验证
// ============================================================

function loadMainTerritoryMapClass(popupState: { openedPopups: unknown[] }) {
    const code = ts.transpileModule(PAGE_SRC, {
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
            if (key === 'ScrollView') return { EventType: { SCROLL_BEGAN: 'scroll-began', SCROLLING: 'scrolling', SCROLL_ENDED: 'scroll-ended' } };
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
            if (name === '../territory/model/TerritoryHomeFocus') return territoryHomeFocus;
            if (name === '../territory/model/TerritoryNodeUI') return territoryNodeUI;
            if (name === '../territory/model/TerritoryGuideShake') return territoryGuideShake;
            if (name === '../territory/application/TerritoryEvents') return territoryEvents;
            if (name === './TerritoryPreviewGuideConfig') return previewGuideConfig;
            if (name === '../../framework/ui/PopupManager') return { PopupManager: { inst: popupState } };
            if (name === '../../framework/event/EventMgr') {
                return { EventMgr: { instance: { emit() {}, on() {}, offTarget() {} } } };
            }
            return empty;
        },
    });
    return exports.MainTerritoryMap;
}

test('页面仲裁：开箱准备期 / cameraRig 占用 / 弹窗打开期间不自动移镜；目标已在安全视口内只抖不拉', () => {
    const popupState = { openedPopups: [] as unknown[] };
    const PageClass = loadMainTerritoryMapClass(popupState);
    const page = new PageClass();
    page.isValid = true;

    const moves: number[] = [];
    const shakes: Array<[number | null, number | null]> = [];
    let stopAutoScrollCalls = 0;
    let inSafeViewport = false;
    const mapView: any = {
        isValid: true,
        isChestPlaying: false,
        chapterClearPlaying: false,
        isCameraBusy: false,
        isCameraRigActive: false,
        zoom: 1,
        renderMap() {},
        resetMapZoom() { return false; },
        setGuideShakeTarget(cellId: number | null, mode: number | null) { shakes.push([cellId, mode]); },
        isCellInSafeViewport: () => inSafeViewport,
    };
    const scrollView: any = {
        isValid: true,
        enabled: true,
        stopAutoScroll() { stopAutoScrollCalls += 1; },
    };
    page.mapView = mapView;
    page.mapScrollView = scrollView;
    page.renderDetail = () => {};
    page.scrollToCell = (cellId: number) => {
        moves.push(cellId);
        page.applyGuideShakeTarget(cellId);
    };

    const sites = [
        { cellId: 10, type: 'stage' },
        { cellId: 20, type: 'stage' },
    ];
    const stageByCell = new Map([
        [10, { stage: 1, levelId: 10001 }],
        [20, { stage: 2, levelId: 10002 }],
    ]);
    page.state = {
        ready: true,
        chapterId: 1,
        chapterCleared: false,
        chapterClearPending: false,
        map: { sites, startCellId: 0 },
        stageByCell,
        randomResourceOpenableCells: [],
        revealedCells: [10, 20],
        previewCells: [],
        victoryBattleCells: null,
        progress: {
            isCellUnlocked: (id: number) => id === 20,
            isAreaPassed: (id: number) => id === 10,
            isDisabled: () => false,
            isPrerequisitePending: () => false,
        },
        layout: {},
        art: {},
        detail: {},
    };

    // 1. 锁滚动必须同时停掉自动滚动，避免与开箱推镜打架。
    page.mapScrollLocked = true;
    page.applyMapScrollEnabled();
    assert.equal(stopAutoScrollCalls, 1);
    assert.equal(scrollView.enabled, false);

    // 2. 开箱准备期（chestPresentationActive）、cameraRig 占用、或奖励弹窗打开时均不得推进镜头。
    page.guidePendingCell = 20;
    page.chestPresentationActive = true;
    page.update(0.016);
    assert.deepEqual(moves, [], '开箱异步加载图标空窗期不许抢跑滚镜');

    page.chestPresentationActive = false;
    mapView.isCameraRigActive = true;
    page.update(0.016);
    assert.deepEqual(moves, [], 'cameraRig 接管期间不许滚镜');

    mapView.isCameraRigActive = false;
    popupState.openedPopups.push({ name: 'ShowRewardPage' });
    page.update(0.016);
    assert.deepEqual(moves, [], '弹窗打开期间不许背景滚镜');
    popupState.openedPopups.length = 0;

    // 3. 目标已在安全视口内时：不滚镜，直接原地挂引导抖动。
    inSafeViewport = true;
    page.update(0.016);
    assert.deepEqual(moves, [], '目标已在安全视口内时不得强行拉镜头');
    assert.deepEqual(shakes, [[20, TERRITORY_GUIDE_SHAKE_MODE.LevelBubble]], '已在视口内仍需挂上引导抖动');
    assert.equal(page.guidePendingCell, null);

    // 4. 玩家主动拖拽（SCROLL_BEGAN）时取消排队自动移镜。
    page.guidePendingCell = 20;
    page.guidePendingDelay = 1.2;
    page.onMapScrollBegan();
    assert.equal(page.guidePendingCell, null);
    assert.equal(page.guidePendingDelay, 0);
});

test('接线守卫：TerritoryMapView 采集推镜基准前停滚、推镜中留白变更延后补偿并在还原后通知页面', () => {
    const captureAt = VIEW_SRC.indexOf('private captureChestCamera(');
    assert.ok(captureAt > 0);
    const captureBody = VIEW_SRC.slice(captureAt, VIEW_SRC.indexOf('\n    }', captureAt));
    assert.ok(captureBody.indexOf('this.scrollStop?.()') > 0
        && captureBody.indexOf('this.scrollStop?.()') < captureBody.indexOf('this.cameraRig.capture('),
        '必须在 capture 之前停掉 ScrollView 自动滚动');

    const restoreAt = VIEW_SRC.indexOf('private restoreChestCamera(');
    assert.ok(restoreAt > 0);
    const restoreBody = VIEW_SRC.slice(restoreAt, VIEW_SRC.indexOf('\n    }', restoreAt));
    assert.match(restoreBody, /this\.deferredPaddingOffset/, '推镜期间的留白变化需在还原后补齐补偿');
    assert.match(restoreBody, /this\.cameraRestored\?\.\(\)/, '还原后通知页面重算滚动边界并校验探索范围');

    assert.match(PAGE_SRC, /this\.mapView\.scrollStop = /, '页面须注入 scrollStop');
    assert.match(PAGE_SRC, /this\.mapView\.cameraRestored = /, '页面须注入 cameraRestored');
    assert.match(PAGE_SRC, /ScrollView\.EventType\.SCROLL_BEGAN/, '页面须监听用户拖拽以取消待执行自动移镜');
    assert.match(PAGE_SRC, /clampNodePositionToExplored/, '页面须在滚动过程中/结束后约束探索区边界');
});
