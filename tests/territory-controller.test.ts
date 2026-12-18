import { createControllerContext } from './helpers/controller-context';
import { loadTsModule } from './helpers/cc-sandbox';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { formatHms } from '../assets/script/app/hang/HangTable';
import { TERRITORY_IDLE_REWARD_INTERVAL_MS } from '../assets/script/app/territory/model/TerritoryIdleReward';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { GuideEvent, GuideOutput, bindGuideEventPlayedQuery, isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep } from '../assets/script/app/guide/application/GuideEvents';
import { BOSS_10005_LEVEL_ID, BOSS_10005_PRE_DIALOG, BOSS_10005_PRE_STEP } from '../assets/script/app/guide/model/GuideBoss10005Config';
import { guideClickTrace, guideClickTraceOnce } from '../assets/script/app/guide/application/GuideClickProbe';
import { buildTerritoryViewState, isTerritoryChestActionable } from '../assets/script/app/territory/application/TerritoryViewState';
import { TERRITORY_TEXTS } from '../assets/script/app/territory/model/TerritoryTexts';
import { isTerritoryBattleSite } from '../assets/script/app/territory/model/TerritoryMapConfig';
import type { TerritoryCellRepository } from '../assets/script/app/territory/application/TerritoryCellRepository';
import type { TerritoryModel, TerritoryModelOutput, ITerritoryViewState } from '../assets/script/app/territory/application/TerritoryModel';
import { TerritoryIntent, TerritoryModelOutput, TerritoryUiEvent, TerritoryViewCommand, TerritoryViewEvent } from '../assets/script/app/territory/application/TerritoryEvents';

type TerritoryControllerCtor = typeof import('../assets/script/app/territory/application/TerritoryController')['TerritoryController'];

interface IControllerNetPort {
    addEvent(name: string, caller: object, handler: (message: unknown) => void): void;
    removeCaller(caller: object): void;
}
/** Controller 直连 `GameNet.instance`；沙箱把单例桥接到每个 harness 自己的网络端口。 */
let activeNet: IControllerNetPort = { addEvent() {}, removeCaller() {} };
const { exports: controllerExports, unresolved: controllerUnresolved } = loadTsModule<{ TerritoryController: TerritoryControllerCtor }>(
    'assets/script/app/territory/application/TerritoryController.ts', { modules: {
        '/ControllerBase': { ControllerBase },
        '/GuideEvents': { GuideEvent, GuideOutput, isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep },
        '/GuideBoss10005Config': { BOSS_10005_LEVEL_ID, BOSS_10005_PRE_DIALOG, BOSS_10005_PRE_STEP },
        // 点击链路探针（`[guide-click]`）：控制器里只在"拒收"分支打日志，桩给它真实现即可。
        '/GuideClickProbe': { guideClickTrace, guideClickTraceOnce },
        '/GameNet': { GameNet: { instance: {
            addEvent: (name: string, caller: object, handler: (message: unknown) => void) => activeNet.addEvent(name, caller, handler),
            removeCaller: (caller: object) => activeNet.removeCaller(caller),
        } } },
        '/EventMgr': { EventMgr },
        '/TerritoryEvents': { TerritoryIntent, TerritoryModelOutput, TerritoryUiEvent, TerritoryViewCommand, TerritoryViewEvent },
        '/TerritoryViewState': { buildTerritoryViewState, isTerritoryChestActionable },
        '/TerritoryTexts': { TERRITORY_TEXTS },
        '/TerritoryMapConfig': { isTerritoryBattleSite },
    } });
assert.deepEqual(controllerUnresolved, []);
const TerritoryController = controllerExports.TerritoryController;

function harness() {
    const calls: unknown[] = [];
    let output: (event: TerritoryModelOutput) => void = () => {};
    const model = {
        state: { ready: false, idleRewardStartedAt: null, idleRewardMaxHours: 8,
            map: null, progress: null, detail: {}, layout: {},
            wallet: { silver: 0, stamina: 0 } } as ITerritoryViewState,
        onOutput(listener: typeof output) { output = listener; return () => { calls.push('unsub'); output = () => {}; }; },
        start() { calls.push('start'); }, dispose() { calls.push('dispose'); },
        selectRandomResource(id: number) { calls.push(['random', id]); },
        selectSite(site: unknown) { calls.push(['site', site]); return true; },
        closeDetail() { calls.push('close'); }, requestBattle() { calls.push('battle'); },
        fastTick(now: number) { calls.push(['fast', now]); }, slowTick(now: number) { calls.push(['slow', now]); },
        refreshWalletFromServer() { calls.push('wallet'); },
        refreshCurrentChapterCells() { calls.push('refreshCells'); },
        applyPassCellsBro(chapter: number, ids: number[]) { calls.push(['pass', chapter, ids]); },
        applyCellInfoState(state: unknown) { calls.push(['cells', state]); },
        focusCurrentLevel() { return 7; },
        pendingAutoStartBattleLevel(_site: unknown) { return 0; },
        detailBattleLevelId: 0,
        claimIdleRewards(now: number) { calls.push(['claimIdleRewards', now]); },
        sweepIdleRewards(times: number) { calls.push(['sweepIdleRewards', times]); },
    };
    const listeners = new Map<string, { caller: object; handler: (msg: unknown) => void }>();
    let cache: (() => void) | null = null;
    const timers: Array<{ callback: () => void; seconds: number }> = [];
    const cells = { readPassCellsBro: () => ({ levelChapter: 2, cellIds: [10] }), readCellInfo: () => null };
    activeNet = {
        addEvent(name, caller, handler) { listeners.set(name, { caller, handler }); },
        removeCaller() { calls.push('removeCaller'); listeners.clear(); },
    };
    const controller = new TerritoryController(model as unknown as TerritoryModel, { context: createControllerContext(),
        roleCache: { subscribe(_caller: object, callback: () => void) { cache = callback; return () => { calls.push('uncache'); cache = null; }; } },
        cells: cells as unknown as TerritoryCellRepository,
        schedule(callback, seconds) { const timer = { callback, seconds }; timers.push(timer); return () => { calls.push(['stop', seconds]); timer.callback = () => {}; }; },
        now: () => 42,
    });
    return { model, controller, calls, listeners, timers, emit: (event: TerritoryModelOutput) => output(event), cache: () => cache?.() };
}

test('征收意图只交给当前控制器，并使用控制器时钟', () => {
    const h = harness();
    h.controller.start();
    EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'claimIdleRewards' } });
    assert.deepEqual(h.calls.at(-1), ['claimIdleRewards', 42]);
    h.controller.dispose();
    const count = h.calls.length;
    EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'claimIdleRewards' } });
    assert.equal(h.calls.length, count);
});

test('可翻固定宝箱受理后报告翻地，关卡仍报告关卡点击，拒绝或已开启的宝箱不推进', () => {
    const h = harness();
    const fixed = { cellId: 348, type: 'fixedResource' };
    const stage = { cellId: 327, type: 'stage' };
    Object.assign(h.model.state, { map: { sites: [fixed, stage] }, siteOpenableCells: [348] });
    let accepted = true;
    h.model.selectSite = () => accepted;
    const events: string[] = [];
    const listener = {};
    EventMgr.instance.on(GuideEvent.Complete, payload => events.push(payload.cond), listener);
    const tap = (cellId: number) => EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'siteTap', cellId } });
    try {
        h.controller.start();
        tap(348);
        assert.deepEqual(events, ['tileFlipped']);
        tap(327);
        assert.deepEqual(events, ['tileFlipped', 'siteTap']);
        accepted = false;
        tap(348);
        Object.assign(h.model.state, { siteOpenableCells: [] });
        accepted = true;
        tap(348);
        assert.deepEqual(events, ['tileFlipped', 'siteTap']);
    } finally { h.controller.dispose(); EventMgr.instance.offTarget(listener); }
});

test('宝箱第二步（已翻出、还没点开）同样算翻地：只判 siteOpenableCells 会让 2-2 永远上报不了', () => {
    // 资源据点是两步：unlock（翻出箱子）→ pass（点开箱子）。第二步时这一格已经**不在**
    // `siteOpenableCells`（那个集合只收未解锁的格）⇒ 老判据漏报 ⇒ 引导 2-2 卡死。
    const h = harness();
    const fixed = { cellId: 348, type: 'fixedResource' };
    Object.assign(h.model.state, {
        map: { sites: [fixed] },
        siteOpenableCells: [],
        progress: { isCellUnlocked: (id: number) => id === 348, isOwned: () => false },
    });
    h.model.selectSite = () => true;
    const events: string[] = [];
    const listener = {};
    EventMgr.instance.on(GuideEvent.Complete, payload => events.push(payload.cond), listener);
    try {
        h.controller.start();
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'siteTap', cellId: 348 } });
        assert.deepEqual(events, ['tileFlipped'], '点开已翻出的宝箱就是 2-2 的完成判定');
    } finally { h.controller.dispose(); EventMgr.instance.offTarget(listener); }
});

test('扫荡意图把倍率原样透传给 Model（`times` 是协议里唯一决定扣多少体力的字段）', () => {
    const h = harness();
    h.controller.start();
    EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'sweepChapter', times: 20 } });
    assert.deepEqual(h.calls.at(-1), ['sweepIdleRewards', 20], '倍率必须跟着意图一路带到 Model');
    // 视图漏带 `times`（老版本意图 / 手滑）⇒ 交给 Model 的默认参数，仍按 1 倍，不是 NaN
    EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'sweepChapter' } });
    assert.deepEqual(h.calls.at(-1), ['sweepIdleRewards', undefined]);
    h.controller.dispose();
});

test('真实金币车组件无旧主线数据也保持可见，点击只打开征收弹窗并随销毁退订', () => {
    const h = harness();
    let click = () => {};
    const button = { interactable: true, node: {
        on(_event: string, handler: () => void, owner: object) { click = () => handler.call(owner); },
    } };
    const node = {
        active: false,
        getComponent: () => button,
        on(_event: string, handler: () => void, owner: object) { click = () => handler.call(owner); },
    };
    const label = { string: '' };
    interface IEntryProbe {
        node: typeof node;
        timeLabel: typeof label;
        shakeNode: { isValid: boolean };
        onLoad(): void;
        onDestroy(): void;
    }
    const exports: { HangEntryButton?: new () => IEntryProbe } = {};
    let opened = 0;
    const imports: Record<string, unknown> = {
        cc: {
            Component: class { schedule() {} unschedule() {} unscheduleAllCallbacks() {} },
            Button: { EventType: { CLICK: 'click' } },
            _decorator: { ccclass: () => (type: unknown) => type, property: () => () => {} },
        },
        '../../framework/event/EventMgr': { EventMgr },
        '../common/RedDot': { RedDot: class { setRedDot() {} } },
        '../territory/application/TerritoryEvents': { TerritoryUiEvent, TerritoryViewEvent },
        '../territory/model/TerritoryIdleReward': { TERRITORY_IDLE_REWARD_INTERVAL_MS },
        './HangTable': { formatHms },
        // 2026-11-09：入口改成打开征收弹窗（`HangPage`），不再直接发领奖意图
        './HangPage': { HangPage: { open: () => { opened += 1; return Promise.resolve(null); } } },
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/hang/HangEntryButton.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, { exports, require: (id: string) => imports[id], Date });
    const entry = new exports.HangEntryButton();
    Object.assign(entry, { node, timeLabel: label, shakeNode: { isValid: false } });
    try {
        h.controller.start();
        entry.onLoad();
        assert.equal(node.active, true);
        assert.equal(button.interactable, false);
        EventMgr.instance.emit(TerritoryViewEvent.Render, { state: {
            ready: true, idleRewardStartedAt: Date.now() - 30 * 60 * 1000, idleRewardMaxHours: 8,
        } });
        assert.equal(node.active, true);
        assert.equal(button.interactable, true);
        assert.equal(label.string, '00:30:00');
        click();
        assert.equal(opened, 1, '点金币车只打开征收弹窗');
        assert.equal(h.calls.some((call) => call[0] === 'claimIdleRewards'), false,
            '入口不许直接发领奖（会变成点一下就静默领掉）');
    } finally { entry.onDestroy(); h.controller.dispose(); }
    EventMgr.instance.emit(TerritoryViewEvent.Render, { state: {
        ready: false, idleRewardStartedAt: null, idleRewardMaxHours: 8,
    } });
    assert.equal(button.interactable, true, '销毁后不再接收领地渲染');
});

test('closing and reopening routes ordinary intents only to the active controller', () => {
    const a = harness(), b = harness();
    try {
        a.controller.start();
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'randomTap', cellId: 10 } });
        assert.deepEqual(a.calls.at(-1), ['random', 10]);
        EventMgr.instance.emit(TerritoryUiEvent.Disposed);
        const before = a.calls.length;
        b.controller.start();
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'randomTap', cellId: 11 } });
        assert.equal(a.calls.length, before);
        assert.deepEqual(b.calls.at(-1), ['random', 11]);
        assert.equal(b.calls.filter(c => Array.isArray(c) && c[0] === 'random').length, 1);
    } finally { a.controller.dispose(); b.controller.dispose(); }
});

test('controller owns network/cache and clocks; disposal releases them exactly once', () => {
    const h = harness();
    h.controller.start();
    assert.equal(h.calls.filter(c => c === 'start').length, 1);
    assert.deepEqual([...h.listeners.keys()].sort(), ['CmdCityChapterCellInfoRspMsg', 'CmdCityChapterIdleRewardRspMsg',
        'CmdCityChapterPassCellBroMsg', 'CmdCityChapterPassCellRspMsg', 'CmdCityChapterSweepRspMsg',
        'CmdCityChapterUnlockCellRspMsg', 'CmdCityChapterUpMonsterBoxLvRspMsg', 'reconnectSuccessAndLogin']);
    const reconnect = h.listeners.get('reconnectSuccessAndLogin')!;
    reconnect.handler.call(reconnect.caller, {});
    assert.equal(h.calls[h.calls.length - 1], 'refreshCells');
    const listener = h.listeners.get('CmdCityChapterPassCellBroMsg')!;
    listener.handler.call(listener.caller, {});
    assert.deepEqual(h.calls[h.calls.length - 1], ['pass', 2, [10]]);
    h.cache(); assert.equal(h.calls[h.calls.length - 1], 'wallet');
    h.model.state = { ...h.model.state, ready: true };
    h.emit({ kind: 'changed' });
    assert.deepEqual(h.timers.map(t => t.seconds), [1, 60]);
    h.timers.forEach(t => t.callback());
    assert.deepEqual(h.calls.slice(-2), [['fast', 42], ['slow', 42]]);
    EventMgr.instance.emit(TerritoryUiEvent.Disposed);
    assert.equal(h.calls.filter(c => c === 'dispose').length, 1);
    assert.equal(h.calls.filter(c => c === 'removeCaller').length, 1);
    assert.equal(h.calls.filter(c => c === 'uncache').length, 1);
    const before = h.calls.length;
    assert.equal(h.listeners.size, 0);
    h.cache();
    h.timers.forEach(t => t.callback());
    EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: 'battle' } });
    assert.equal(h.calls.length, before);
});


test('disposal balances busy feedback once and drops late model outputs', () => {
    const h = harness(), owner = {};
    const busy: boolean[] = [];
    EventMgr.instance.on(TerritoryViewEvent.Command, (event: { command: TerritoryModelOutput }) => {
        if (event.command.kind === 'busy') {
            if (!event.command.payload.busy) {
                assert.equal(h.controller.isDisposed, true);
                assert.equal(h.controller.scope.disposed, false);
                assert.equal(h.listeners.size, 0);
                assert.ok(h.calls.includes('uncache'));
            }
            busy.push(event.command.payload.busy);
        }
    }, owner);
    h.model.dispose = () => {
        h.calls.push('dispose');
        h.emit({ kind: 'busy', payload: { busy: false } });
    };
    h.controller.scope.defer(() => {
        h.calls.push('resources');
    });
    try {
        h.controller.start();
        h.emit({ kind: 'busy', payload: { busy: true } });
        assert.deepEqual(busy, [true]);
        EventMgr.instance.emit(TerritoryUiEvent.Disposed);
        h.emit({ kind: 'busy', payload: { busy: false } });
        assert.deepEqual(busy, [true, false]);
        assert.deepEqual(h.calls.slice(-3), ['dispose', 'unsub', 'resources']);
    } finally { EventMgr.instance.offTarget(owner); }
});

test('翻开地块任务的「前往」只翻成一条聚焦命令，不选点也不开详情', () => {
    const h = harness(), owner = {};
    const commands: string[] = [];
    EventMgr.instance.on(TerritoryViewEvent.Command, (event: { command: { kind: string } }) => {
        commands.push(event.command.kind);
    }, owner);
    try {
        h.controller.start();
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.FocusNextUnlock } });
        assert.deepEqual(commands, [TerritoryViewCommand.FocusNextUnlock]);
        // 选哪一格由视图按当前渲染态现算（`territoryHomeFocusCell` 七档）⇒ 模型不该被摸。
        assert.equal(h.calls.includes('site'), false);
        assert.equal(h.calls.includes('close'), false);
    } finally { EventMgr.instance.offTarget(owner); h.controller.dispose(); }
});

test('开战条件不满足时不提前派发 PrepareBattle 或上报 battleStarted 引导', () => {
    const h = harness(), owner = {};
    const commands: string[] = [];
    const guides: string[] = [];
    EventMgr.instance.on(TerritoryViewEvent.Command, (event: { command: { kind: string } }) => {
        commands.push(event.command.kind);
    }, owner);
    EventMgr.instance.on(GuideEvent.Complete, (payload: { cond: string }) => {
        guides.push(payload.cond);
    }, owner);
    (h.model as Record<string, unknown>).canRequestBattle = () => false;
    h.model.requestBattle = () => {
        h.calls.push('battle-rejected');
    };
    try {
        h.controller.start();
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.Battle } });
        assert.deepEqual(commands, []);
        assert.deepEqual(guides, []);
        assert.equal(h.calls.at(-1), 'battle-rejected');
    } finally { EventMgr.instance.offTarget(owner); h.controller.dispose(); }
});

test('10005 战前引导（12-1 / D26）：点格子先播对话并拦下解锁直开，对话点完重放这次点击', () => {
    const h = harness(), owner = {};
    const requests: string[] = [];
    const renders: unknown[] = [];
    let played = false;
    bindGuideEventPlayedQuery(group => group === 'D26' && played);
    // 模拟引导层接住请求：`enterEvent('12-1')` → `publish()` 同步放出 12-1 状态。
    EventMgr.instance.on(GuideEvent.PlayEventStep, (payload: { dialogId: string }) => requests.push(payload.dialogId), owner);
    EventMgr.instance.on(GuideEvent.PlayEventStep, (payload: { dialogId: string }) => {
        if (payload.dialogId !== 'D26') return;
        EventMgr.instance.emit(GuideEvent.Output, {
            kind: GuideOutput.Render,
            state: { stepId: '12-1', flowName: '首领战前', maskType: 'none', focusNode: '',
                dialogId: 'D26', requireAction: 'click', completeCond: 'click', isFirstRun: true,
                finished: false, skipped: false },
        });
    }, owner);
    EventMgr.instance.on(GuideEvent.Output, (output: unknown) => renders.push(output), owner);
    const site = { cellId: 42, type: 'boss' };
    Object.assign(h.model.state, { map: { sites: [site] } });
    (h.model as Record<string, unknown>).pendingAutoStartBattleLevel = (target: unknown) => target === site ? 10005 : 0;
    try {
        h.controller.start();
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.SiteTap, cellId: 42 } });
        assert.deepEqual(requests, ['D26'], '先请求播战前对话');
        assert.equal(h.calls.some(call => Array.isArray(call) && call[0] === 'site'), false,
            '对话没播完不许把点击交给 Model（解锁直开一受理就进云层过场，引导层会被藏掉）');
        // 玩家点完对话：`playedEvents` 先落盘，再发旁支结束的输出。
        played = true;
        EventMgr.instance.emit(GuideEvent.Output, {
            kind: GuideOutput.Render, detachedEnded: true, completedStepId: '12-1',
            state: { stepId: '', flowName: '', maskType: 'none', focusNode: '', dialogId: '',
                requireAction: 'none', completeCond: '', isFirstRun: true, finished: true, skipped: false },
        });
        assert.deepEqual(h.calls.filter(call => Array.isArray(call) && call[0] === 'site'), [['site', site]],
            '点完对话重放这次点击（此时已记为播过，门控放行）');
        assert.deepEqual(requests, ['D26'], '只播一次，重放不再请求');
    } finally {
        bindGuideEventPlayedQuery(null);
        EventMgr.instance.offTarget(owner);
        h.controller.dispose();
    }
});

test('10005 战前引导（12-1 / D26）：引导层接不住请求（未启用 / 没配表）时放行，不让开战变死键', () => {
    const h = harness(), owner = {};
    const requests: string[] = [];
    bindGuideEventPlayedQuery(group => group === 'D26' && false);
    EventMgr.instance.on(GuideEvent.PlayEventStep, (payload: { dialogId: string }) => requests.push(payload.dialogId), owner);
    const site = { cellId: 42, type: 'boss' };
    Object.assign(h.model.state, { map: { sites: [site] } });
    (h.model as Record<string, unknown>).pendingAutoStartBattleLevel = (target: unknown) => target === site ? 10005 : 0;
    try {
        h.controller.start();
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.SiteTap, cellId: 42 } });
        assert.deepEqual(requests, ['D26'], '仍然先尝试请求对话');
        assert.deepEqual(h.calls.filter(call => Array.isArray(call) && call[0] === 'site'), [['site', site]],
            '没人接住对话就照常走原流程');
    } finally {
        bindGuideEventPlayedQuery(null);
        EventMgr.instance.offTarget(owner);
        h.controller.dispose();
    }
});

test('10005 战前引导（12-1 / D26）：「开始战斗」按钮（重打 10005）同样先播对话再放行', () => {
    const h = harness(), owner = {};
    const requests: string[] = [];
    const commands: string[] = [];
    let played = false;
    bindGuideEventPlayedQuery(group => group === 'D26' && played);
    EventMgr.instance.on(GuideEvent.PlayEventStep, (payload: { dialogId: string }) => requests.push(payload.dialogId), owner);
    EventMgr.instance.on(GuideEvent.PlayEventStep, (payload: { dialogId: string }) => {
        if (payload.dialogId !== 'D26') return;
        EventMgr.instance.emit(GuideEvent.Output, {
            kind: GuideOutput.Render,
            state: { stepId: '12-1', flowName: '首领战前', maskType: 'none', focusNode: '',
                dialogId: 'D26', requireAction: 'click', completeCond: 'click', isFirstRun: true,
                finished: false, skipped: false },
        });
    }, owner);
    EventMgr.instance.on(TerritoryViewEvent.Command, (event: { command: { kind: string } }) => {
        commands.push(event.command.kind);
    }, owner);
    (h.model as Record<string, unknown>).detailBattleLevelId = 10005;
    try {
        h.controller.start();
        EventMgr.instance.emit(TerritoryUiEvent.Intent, { intent: { kind: TerritoryIntent.Battle } });
        assert.deepEqual(requests, ['D26']);
        assert.deepEqual(commands, [], '对话没播完不许 PrepareBattle');
        assert.equal(h.calls.includes('battle'), false, '对话没播完不许发开战请求');
        played = true;
        EventMgr.instance.emit(GuideEvent.Output, {
            kind: GuideOutput.Render, detachedEnded: true, completedStepId: '12-1',
            state: { stepId: '', flowName: '', maskType: 'none', focusNode: '', dialogId: '',
                requireAction: 'none', completeCond: '', isFirstRun: true, finished: true, skipped: false },
        });
        assert.deepEqual(commands, [TerritoryViewCommand.PrepareBattle], '点完对话重放「开始战斗」');
        assert.equal(h.calls.at(-1), 'battle');
    } finally {
        bindGuideEventPlayedQuery(null);
        EventMgr.instance.offTarget(owner);
        h.controller.dispose();
    }
});
