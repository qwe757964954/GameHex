import { MainTab } from '../assets/script/app/main/MainTabModel';
import { CHEST_EVENTS } from '../assets/script/app/main/ChestEvents';
import { componentControllerModule } from './helpers/controller-context';
import { createControllerContext } from './helpers/controller-context';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as mvcEvents from '../assets/script/app/territory/application/TerritoryEvents';
import * as chapterCellRepo from '../assets/script/app/territory/application/TerritoryChapterCellStateRepository';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { MainPage } from '../assets/script/app/main/MainPage';
import type { MainTerritoryMap } from '../assets/script/app/main/MainTerritoryMap';
import * as chestTypes from '../assets/script/app/main/ChestTypes';
import * as battleStart from '../assets/script/app/battle/BattleStartModel';
import {
    TERRITORY_MAP_SCROLL_SECONDS,
    buildTerritoryMapLayout,
    territoryMapContentPaddingBottom,
    territoryMapContentPaddingTop,
    territoryMapOffsetForCell,
} from '../assets/script/app/territory/model/TerritoryMapLayout';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import * as territoryHomeFocus from '../assets/script/app/territory/model/TerritoryHomeFocus';
import { TERRITORY_TEXTS } from '../assets/script/app/territory/model/TerritoryTexts';
import * as chestEntryGate from '../assets/script/app/main/ChestEntryGate';
import * as quickFindGate from '../assets/script/app/main/QuickFindGate';
import { EMPTY_ENTRANCE_PLAYER_STATE } from '../assets/script/app/main/MainEntranceVisible';

function loadComponent<T>(name: string, imports: Record<string, unknown>): new () => T {
    const exports: Record<string, new () => T> = {};
    const code = ts.transpileModule(readFileSync(`assets/script/app/main/${name}.ts`, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
        },
    }).outputText;
    runInNewContext(code, { exports, require(id: string) {
        if (id.endsWith('/EventMgr')) return { EventMgr };
        if (id.endsWith('/TerritoryEvents')) return mvcEvents;
        if (id.endsWith('/ComponentController')) return componentControllerModule();
        return imports[id] ?? {};
    } });
    assert.ok(exports[name]);
    return exports[name];
}

const cc = {
    _decorator: { ccclass: () => (type: unknown) => type, property: () => () => {} },
    Component: class {},
    Button: { EventType: { CLICK: 'click' } },
    UITransform: class { setContentSize(): void {} },
    Vec2: class { constructor(readonly x: number, readonly y: number) {} },
    Color: class { constructor(public r = 0, public g = 0, public b = 0, public a = 255) {} },
    Node: class {
        public isValid = true;
        public layer = 0;
        private readonly comps: unknown[] = [];
        constructor(public name = '') {}
        addComponent<T>(component: new () => T): T {
            const instance = new component();
            this.comps.push(instance);
            return instance;
        }
        setParent(): void {}
        destroy(): void { this.isValid = false; }
    },
    Widget: class {
        isAlignTop = false; isAlignBottom = false; isAlignLeft = false; isAlignRight = false;
        top = 0; bottom = 0; left = 0; right = 0;
    },
    Graphics: class { fillColor: unknown; clear(): void {} rect(): void {} fill(): void {} },
    BlockInputEvents: class {},
    Layers: { Enum: { UI_2D: 33554432 } },
    UIOpacity: class { opacity = 255; },
    view: { getVisibleSize: () => ({ width: 480, height: 800 }) },
    tween: () => {
        const chain: { to(): typeof chain; call(fn: () => void): typeof chain; start(): void; fn: (() => void) | null } = {
            to() { return chain; },
            call(fn) { chain.fn = fn; return chain; },
            start() { if (chain.fn) chain.fn(); },
            fn: null,
        };
        return chain;
    },
};

test('quick-find button dispatches focusLevel without navigating to matching', () => {
    const routes: unknown[] = [];
    let findCount = 0;
    let click: (() => void) | undefined;
    const Page = loadComponent<MainPage>('MainPage', {
        cc,
        '../../core/asset/ResourceScope': { ResourceScope },
        './ChestTypes': chestTypes,
        './ChestEvents': { CHEST_EVENTS },
        '../territory/application/TerritoryEvents': mvcEvents,
        '../territory/application/TerritoryChapterCellStateRepository': chapterCellRepo,
        '../../framework/event/EventMgr': { EventMgr },
        '../battle/BattleStartModel': battleStart,
        './NewTreasureRepository': { NewTreasureRepository: class {} },
        './ChestEntryGate': chestEntryGate,
        './QuickFindGate': quickFindGate,
        './MainEntranceVisible': { EMPTY_ENTRANCE_PLAYER_STATE },
        // 空表：让 `refreshOpenGates` 走同步分支（否则会去拉 `getRefAllAsync`，桩里没有它）
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAll: () => [] } } },
        '../../framework/procedure/ProcedureManager': { ProcedureManager: {
            navigate: (...args: unknown[]) => routes.push(args),
        } },
    });
    const page = new Page();
    Object.assign(page, {
        startButton: { on: (_event: string, handler: () => void, caller: unknown) => { click = handler.bind(caller); } },
        chestToggle: { on() {} },
        previousChapterButton: { active: false, on() {} },
        nextChapterButton: { active: false, on() {} },
        chestBar: { bindCollapse() {} },
        // 门没开时 `applyChestEntryGate` 会 `unschedule` 掉生成动画（真组件自带，桩要补）
        schedule() {},
        unschedule() {},
    });
    page.hasTerritoryMap = true;
    const listener = {};
    EventMgr.instance.on(mvcEvents.TerritoryUiEvent.Intent, () => { findCount++; }, listener);
    page.onLoad();
    assert.ok(click);
    // 2026-11-09：快速寻敌由 `open` 702 解锁（激活第 1 章第 4 关地块）；这里只钉「解锁后的点击」，
    // 未解锁那条见下一条用例。
    (page as unknown as { quickFindUnlocked: boolean }).quickFindUnlocked = true;
    click();
    assert.equal(findCount, 1);
    EventMgr.instance.offTarget(listener);
    assert.deepEqual(routes, []);
    EventMgr.instance.offTarget(page);
});

test('快速寻敌没解锁时（open 702 条件没过）点了不派发 focusLevel', () => {
    let findCount = 0;
    let click: (() => void) | undefined;
    const Page = loadComponent<MainPage>('MainPage', {
        cc,
        './ChestTypes': chestTypes,
        './ChestEvents': { CHEST_EVENTS },
        '../territory/application/TerritoryEvents': mvcEvents,
        '../territory/application/TerritoryChapterCellStateRepository': chapterCellRepo,
        '../../framework/event/EventMgr': { EventMgr },
        './NewTreasureRepository': { NewTreasureRepository: class {} },
        './ChestEntryGate': chestEntryGate,
        './QuickFindGate': quickFindGate,
        './MainEntranceVisible': { EMPTY_ENTRANCE_PLAYER_STATE },
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAll: () => [] } } },
    });
    const page = new Page();
    Object.assign(page, {
        startButton: { on: (_event: string, handler: () => void, caller: unknown) => { click = handler.bind(caller); } },
        chestToggle: { on() {} },
        previousChapterButton: { active: false, on() {} },
        nextChapterButton: { active: false, on() {} },
        chestBar: { bindCollapse() {} },
        // 门没开时 `applyChestEntryGate` 会 `unschedule` 掉生成动画（真组件自带，桩要补）
        schedule() {},
        unschedule() {},
    });
    page.hasTerritoryMap = true;
    const owner = {};
    EventMgr.instance.on(mvcEvents.TerritoryUiEvent.Intent, () => { findCount++; }, owner);
    page.onLoad();
    assert.ok(click);
    // 空 open 表 ⇒ `rowMissing` ⇒ 未解锁（fail-closed）
    assert.equal((page as unknown as { quickFindUnlocked: boolean }).quickFindUnlocked, false);
    click();
    assert.equal(findCount, 0, '没解锁的按钮不许寻敌');
    EventMgr.instance.offTarget(owner);
    EventMgr.instance.offTarget(page);
});

test('两侧箭头**不再**是章节入口（2026-11-03 关闭）：恒隐藏，入口改成地图上的章节建筑', () => {
    const Page = loadComponent<MainPage>('MainPage', {
        cc,
        './ChestTypes': chestTypes,
        './ChestEvents': { CHEST_EVENTS },
        '../../framework/event/EventMgr': { EventMgr },
        '../territory/application/TerritoryEvents': mvcEvents,
        '../territory/application/TerritoryChapterCellStateRepository': chapterCellRepo,
        './NewTreasureRepository': { NewTreasureRepository: class {} },
    });
    const clicks: Array<() => void> = [];
    const arrow = () => ({ active: true, on: (_event: string, handler: () => void, caller: object) => {
        clicks.push(handler.bind(caller));
    } });
    const previous = arrow();
    const next = arrow();
    const page = new Page();
    Object.assign(page, { startButton: { on() {} }, chestToggle: { on() {} },
        previousChapterButton: previous, nextChapterButton: next });
    const owner = {};
    const intents: unknown[] = [];
    EventMgr.instance.on(mvcEvents.TerritoryUiEvent.Intent, (event: unknown) => intents.push(event), owner);
    page.onLoad();
    assert.deepEqual([previous.active, next.active], [false, false]);
    const render = (ready: boolean) => {
        EventMgr.instance.emit(mvcEvents.TerritoryViewEvent.Render,
            { state: { ready, chapterId: ready ? 2 : 0, hud: null } });
    };
    // 🔴 2026-11-03（用户）：*「关闭快速寻敌的左右侧的三角形按钮 UI」* ⇒ 它们恒隐藏。
    //    章节选择的入口改成地图起始格那颗「章节」建筑（含气泡），
    //    见 `territory-chapter-entry.test.ts`。所以 `render` 不再动这两个节点。
    render(true);
    assert.deepEqual([previous.active, next.active], [false, false],
        '渲染回调不许再把三角显示出来');
    // 弹窗标「当前章」要用渲染帧里的 chapterId（private 字段，用例里按运行时形状读）
    assert.equal((page as unknown as { currentChapterId: number }).currentChapterId, 2);
    render(false);
    assert.deepEqual([previous.active, next.active], [false, false]);
    render(true);
    clicks[0]();
    clicks[1]();
    // 点击不再派发 `chapter` 意图（那是旧的翻页语义）；选章改由弹窗发 `selectChapter`。
    // `hasTerritoryMap` 默认 false ⇒ 这里连弹窗数据都不拉，正好用来钉「不再直连意图」。
    assert.deepEqual(JSON.parse(JSON.stringify(intents)), []);
    EventMgr.instance.offTarget(page);
    EventMgr.instance.offTarget(owner);
});

test('ArenaRoot binds opposite hud arrows beneath BeginGame so chest expansion hides them together', () => {
    const prefab = JSON.parse(readFileSync('assets/resources/ui/main/ArenaRoot.prefab', 'utf8'));
    const page = prefab.find((entry: Record<string, unknown>) => 'previousChapterButton' in entry);
    assert.ok(page, 'MainPage must bind both chapter arrows');
    const begin = prefab[page.startButton.__id__];
    assert.equal(begin._name, 'BeginGame');
    const frameMeta = JSON.parse(readFileSync('assets/resources/image/main/hud/hud_arrow.png.meta', 'utf8'));
    for (const [field, sign] of [['previousChapterButton', -1], ['nextChapterButton', 1]] as const) {
        const reference = page[field];
        const node = prefab[reference.__id__];
        assert.equal(node._parent.__id__, page.startButton.__id__);
        assert.ok(begin._children.some((child: { __id__: number }) => child.__id__ === reference.__id__));
        assert.equal(node._active, false, 'arrows stay hidden until chapter state arrives');
        assert.equal(node._layer, 33554432);
        assert.equal(Math.sign(node._lpos.x), sign);
        assert.equal(node._lscale.x, sign);
        const components = node._components.map((ref: { __id__: number }) => prefab[ref.__id__]);
        assert.ok(components.some((entry: { __type__: string }) => entry.__type__ === 'cc.Button'));
        assert.ok(components.some((entry: { __type__: string }) => entry.__type__ === 'cc.UITransform'));
        const sprite = components.find((entry: { __type__: string }) => entry.__type__ === 'cc.Sprite');
        assert.equal(sprite._spriteFrame.__uuid__, frameMeta.subMetas.f9941.uuid);
        assert.equal(sprite._sizeMode, 0);
        assert.equal(sprite._isTrimmedMode, false);
    }
});

test('Boss focus stops map inertia and scrolls to the selected cell; missing target leaves scroll alone', () => {
    // 2026-11-04：入口搬到主城顶栏（`MainPage.onStartGame` 发 `focusLevel` 意图），
    // 所以这里直接发那条意图 —— 钉的是「意图 → focusCell 命令 → scrollToCell」这条线，
    // 不依赖按钮挂在哪个组件上。
    const MapView = loadComponent<MainTerritoryMap>('MainTerritoryMap', {
        cc,
        '../../core/asset/ResourceScope': { ResourceScope },
        '../territory/model/TerritoryMapLayout': {
            TERRITORY_MAP_SCROLL_SECONDS,
            territoryMapContentPaddingBottom, territoryMapContentPaddingTop, territoryMapOffsetForCell,
        },
        '../territory/model/TerritoryTexts': { TERRITORY_TEXTS },
        '../../framework/event/EventMgr': { EventMgr },
        '../territory/application/TerritoryEvents': mvcEvents,
        '../territory/application/TerritoryChapterCellStateRepository': chapterCellRepo,
    });
    const mapView = new MapView();
    const map = configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'quick-find', name: '第一章',
        chapterId: 1, rows: 20, columns: 12, startCellId: 0, sites: [],
    });
    const layout = buildTerritoryMapLayout(map);
    const viewport = { width: 600, height: 500 };
    let cellId: number | null = 135;
    const calls: unknown[][] = [];
    Object.assign(mapView, {
        state: { ready: true, layout },
        // 🔴 `scrollToCell` 的留白必须与内容层同源（`territoryMapOffsetForCell` 用它们算可滚上限），
        //    所以这里要把地图视图的留白一起喂进去；漏了就是 null 读属性直接崩。
        mapView: {
            contentPaddingBottom: territoryMapContentPaddingBottom,
            contentPaddingTop: territoryMapContentPaddingTop,
            // 引导抖动（§106）：`scrollToCell` 末尾会顺手把「镜头落点」交给视图定抖动目标。
            // 桩少这一个方法就是 `is not a function`。
            setGuideShakeTarget() {},
        },
        viewportTransform: { isValid: true, contentSize: viewport },
        mapScrollView: {
            stopAutoScroll: () => calls.push(['stop']),
            scrollToOffset: (point: { x: number; y: number }, duration: number) => calls.push([point.x, point.y, duration]),
        },
    });
    const owner = {};
    EventMgr.instance.on(mvcEvents.TerritoryUiEvent.Intent, (event: mvcEvents.ITerritoryIntentEvent) => {
        assert.equal(event.intent.kind, 'focusLevel');
        if (cellId !== null) (mapView as unknown as { onCommand(event: mvcEvents.ITerritoryCommandEvent): void }).onCommand({
            command: { kind: 'focusCell', cellId },
        });
    }, owner);
    EventMgr.instance.emit(mvcEvents.TerritoryUiEvent.Intent, { intent: { kind: 'focusLevel' } });
    const expected = territoryMapOffsetForCell(layout, 135, viewport);
    // 2026-12-03：时长不再恒 0（那是"跳过去"）⇒ 快速寻敌走平滑滚动，钉住同一个常量。
    assert.deepEqual(calls, [['stop'], [expected.x, expected.y, TERRITORY_MAP_SCROLL_SECONDS]]);
    cellId = null;
    EventMgr.instance.emit(mvcEvents.TerritoryUiEvent.Intent, { intent: { kind: 'focusLevel' } });
    assert.equal(calls.length, 2);
    EventMgr.instance.offTarget(owner);
});

test('cached territory can present before MainPage.start and still start the HUD intro once', () => {
    const calls: string[] = [];
    const Page = loadComponent<MainPage>('MainPage', {
        cc,
        './ChestTypes': chestTypes,
        './NewTreasureRepository': { NewTreasureRepository: class {} },
        './MainEntranceVisible': { EMPTY_ENTRANCE_PLAYER_STATE },
        // 入场播放器是 prefab 上的组件；本用例只关心页面调了哪一段
        './MainHudIntro': { MainHudIntroPlayer: class {} },
    });
    const page = new Page();
    Object.assign(page, {
        hasTerritoryMap: true,
        territoryMap: {},
        startButton: {},
        chestBar: { setOpen() {} },
        renderChests() {},
        maskQuickFindForPopup() {},
        loadTreasureQueue() {},
        hudIntro: {
            prepare() { calls.push('prepare'); },
            play() { calls.push('play'); },
        },
    });
    const hooks = page as unknown as { onTerritoryPresented(): void };
    hooks.onTerritoryPresented();
    assert.deepEqual(calls, []);
    page.start();
    assert.deepEqual(calls, ['play']);
});

test('composition connects quick find availability before mounting the page', () => {
    const page = readFileSync('assets/script/app/bootstrap/main/MainPageComposition.ts', 'utf8');
    const tabs = readFileSync('assets/script/app/bootstrap/main/MainTabsComposition.ts', 'utf8');
    assert.match(page, /main\.hasTerritoryMap = true/);
    assert.ok(tabs.indexOf('new MainPageComposition') < tabs.indexOf('this.host.mountPage(node)'));
});

test('领地取消开箱时撤销超时和重试，等待中的结算逐个以 false 结束', async () => {
    const MapPage = loadComponent<{
        openChestPresentation(): void;
        playSettleChestOpen(cellId: number): Promise<boolean>;
        endChestPresentation(): void;
    }>('MainTerritoryMap', { cc });
    const page = new MapPage();
    const timers = new Map<() => void, number>();
    let attempts = 0;
    Object.assign(page, {
        isValid: true,
        mapView: { playChestOpen: () => { attempts++; return false; } },
        scheduleOnce: (timer: () => void, seconds: number) => timers.set(timer, seconds),
        unschedule: (timer: () => void) => assert.ok(timers.delete(timer)),
    });
    page.openChestPresentation();
    const pending = [page.playSettleChestOpen(1), page.playSettleChestOpen(2)];
    assert.deepEqual(Array.from(timers.values()), [8, 0.15, 0.15]);
    page.endChestPresentation();
    assert.equal(timers.size, 0);
    assert.deepEqual(await Promise.all(pending), [false, false]);
    assert.equal(attempts, 2);
});

test('battle return focus survives loading, is consumed once, and ignores another chapter', () => {
    const MapPage = loadComponent<{
        setFocusCell(chapterId: number, cellId: number): void;
        onRender(event: unknown): void;
    }>('MainTerritoryMap', {
        cc,
        '../territory/model/TerritoryMapLayout': { territoryMapOffsetForCell },
        // 首屏镜头落点（第 101 批）：`renderAll` 的 `resetScroll` 分支会调它挑目标格。
        // 零 `cc` 的纯模型 ⇒ 喂真模块；给 `{}` 会 `not a function` / `.cellId` of undefined。
        '../territory/model/TerritoryHomeFocus': territoryHomeFocus,
    });
    const page = new MapPage();
    assert.equal(typeof page.setFocusCell, 'function', 'host return path requires this method');
    const calls: string[] = [];
    Object.assign(page, {
        mapView: { renderMap: () => calls.push('map'), resetMapZoom() {} },
        renderDetail() {},
        scrollToCell: (cellId: number) => calls.push(`focus:${cellId}`),
    });
    const render = (chapterId: number, ready = true) => page.onRender({ state: {
        ready, chapterId,
        // 空章：`sites` 空 / 关卡表空 / 一格都没激活 ⇒ 六档全空 ⇒ 回 `startCellId`(0)。
        // 这就是本用例的 `focus:0` 期望值（"没有焦点格 ⇒ 回初始点位"的那一条）。
        map: { sites: [], startCellId: 0 },
        stageByCell: new Map(),
        monsterBoxes: [],
        randomResourceOpenableCells: [],
        progress: {
            isCellUnlocked: () => false,
            isAreaPassed: () => false,
            isDisabled: () => false,
        },
        layout: {}, detail: {},
    } });
    page.setFocusCell(1, 327);
    render(1, false);
    assert.deepEqual(calls, []);
    render(1);
    assert.deepEqual(calls, ['map', 'focus:327']);
    render(1);
    assert.deepEqual(calls, ['map', 'focus:327', 'map']);
    render(2);
    assert.equal(calls.at(-1), 'focus:0');
    page.setFocusCell(9, 999);
    render(3);
    assert.equal(calls.at(-1), 'focus:0');
    render(9);
    assert.equal(calls.at(-1), 'focus:0', 'mismatched focus must not survive a later chapter switch');
});

test('return focus retries an unlaid-out viewport at most three times and drops stale layouts', () => {
    const MapPage = loadComponent<{ scrollToCell(cellId: number, layout: unknown): void }>('MainTerritoryMap', {
        cc,
        '../territory/model/TerritoryMapLayout': { territoryMapOffsetForCell },
    });
    const page = new MapPage();
    const map = configureTerritoryMap({
        version: 1, mapKind: 'territoryChapter', id: 'return-focus', name: '第一章',
        chapterId: 1, rows: 20, columns: 12, startCellId: 0, sites: [],
    });
    const layout = buildTerritoryMapLayout(map);
    const pending: Array<() => void> = [];
    const state = { layout };
    let scrolls = 0;
    Object.assign(page, { state,
        scheduleOnce: (callback: () => void) => pending.push(callback),
        mapView: {
            contentPaddingBottom: territoryMapContentPaddingBottom,
            contentPaddingTop: territoryMapContentPaddingTop,
            // 同上：`scrollToCell` 会调它（§106）。
            setGuideShakeTarget() {},
        },
        viewportTransform: { isValid: true, contentSize: { width: 0, height: 0 } },
        mapScrollView: {
            stopAutoScroll() {}, scrollToOffset: () => { scrolls++; },
        },
    });
    page.scrollToCell(135, layout);
    assert.equal(scrolls, 1, 'scroll before retrying');
    for (let i = 0; i < 3; i++) pending.shift()();
    assert.equal(scrolls, 4);
    assert.equal(pending.length, 0, 'no unbounded scheduling on a broken layout');
    page.scrollToCell(135, layout);
    state.layout = buildTerritoryMapLayout(map);
    pending.shift()();
    assert.equal(scrolls, 5, 'old chapter retries cannot move the new map');
});
