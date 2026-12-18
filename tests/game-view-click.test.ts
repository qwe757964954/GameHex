import { createControllerContext } from './helpers/controller-context';
import { MainTabController } from '../assets/script/app/main/MainTabController';
import { MainTab, isMainTabLocked, mainTabFeatureUrl } from '../assets/script/app/main/MainTabModel';
import { MainTabEvent, MainTabOutput } from '../assets/script/app/main/MainTabEvents';
import { FEATURE_LOCKED_TIP } from '../assets/script/app/main/MainFeatureKeys';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { componentControllerModule } from './helpers/controller-context';
/**
 * 「玩家点击界面」上报（`CmdGameViewClickReqMsg` / `CmdGameViewClickRspMsg`）的单测。
 *
 * 这条链路错了**全是零报错**：`mark` 传成 `MainTab.World = 6` 服务端照样回 `succ = 1`，
 * 只是记到了别的界面名下；把 `allowRetry` 留着，断线重连补发会给服务端多记几条假点击。
 * 所以钉五件事：
 *   ① 协议字段号/类型 + MessageId 已登记（没登记本地就发不出去）；
 *   ② `mark` 走**服务端编号**常量，且 2 不等于客户端 `MainTab.World = 6`；
 *   ③ 请求体只有 `mark`、不弹 loading、`allowRetry = false`；
 *   ④ `succ === 1` 才算成功，失败/超时/未连接一律 `false` 且**不 reject**；
 *   ⑤ 世界按钮点击传 2，其他可用底栏入口传 1，不在 `switchTab` 里上报。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import protobuf from 'protobufjs/light.js';
import ts from 'typescript';
import { NetRequestStatus, sendGameRequest, toCount, withTimeout } from '../assets/script/app/net/RequestGuard';
import { READ_TIMEOUT_MS_SLOW } from '../assets/script/app/net/Timeouts';
import { assetPath } from './helpers/asset-paths';

const CMD = 'com.xkhy.tafang.cmd';

function loadRoot(): protobuf.Root {
    return protobuf.Root.fromJSON(JSON.parse(readFileSync(assetPath('config/protoCompiled.json'), 'utf8')));
}

const root = loadRoot();

/** 剥掉注释再做源码形状断言（注释里正大光明写着"不要这么写"）。 */
function codeOf(path: string): string {
    return readFileSync(path, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
}

interface ISent {
    name: string;
    body: Record<string, unknown>;
    allowRetry: boolean;
    needLoading: boolean;
}

/**
 * 加载服务模块（`GameNet` 会拉进 `cc`，Node 里只能走 vm 转译 + 桩）。
 *
 * `succ` 三态（用 `hasOwnProperty` 区分，别用 `??`：「显式传 undefined」= 回包里缺这个字段，
 * 与「没传 ⇒ 默认成功」是两件事，混一起会把"缺 succ 也算成功"的 bug 测成绿的）：
 * - 不传 ⇒ 回 `{ succ: 1 }`
 * - `undefined` ⇒ 回 `{}`（字段缺失）
 * - `null` ⇒ 不回包
 * - 数字 ⇒ 回该数字
 */
function loadService(options: {
    connected?: boolean;
    succ?: number | null;
    hang?: boolean;
    reject?: boolean;
} = {}) {
    const sent: ISent[] = [];
    const hasSucc = Object.prototype.hasOwnProperty.call(options, 'succ');
    const requests = loadModule('assets/script/app/generated/requestMsg/RequestSystemMsg.ts', () => ({
        RequestMsg: class {
            allowRetry = true;
            constructor(public cmdReqMsg: Record<string, unknown>, _caller: unknown, public fCallback: (rsp: unknown) => void) {}
        },
    }));
    const net = {
        isConnected: options.connected ?? true,
        async send(req: { getReqMsgProtoName(): string; cmdReqMsg: Record<string, unknown>; fCallback(rsp: unknown): void;
            allowRetry: boolean }, needLoading: boolean) {
            sent.push({ name: req.getReqMsgProtoName(), body: req.cmdReqMsg, allowRetry: req.allowRetry, needLoading });
            if (options.hang) return new Promise<boolean>(() => undefined);
            if (options.reject) throw new Error('send failed');
            if (options.succ === null) return true;
            if (!hasSucc) req.fCallback({ succ: 1 });
            else if (options.succ === undefined) req.fCallback({});
            else req.fCallback({ succ: options.succ });
            return true;
        },
    };
    const mod = loadModule('assets/script/app/main/GameViewClickService.ts', (name) => {
        if (name.endsWith('/GameNet')) return { GameNet: { sendRequest: function (make, options) { return sendGameRequest(this.instance, make, options); }, instance: net } };
        if (name.endsWith('/RequestSystemMsg')) return requests;
        if (name.endsWith('/Timeouts')) return { READ_TIMEOUT_MS_SLOW };
        // `withTimeout` 收成 10ms：只验「超时 → false 且不 reject」这一个分支，不真的等 3 秒。
        if (name.endsWith('/RequestGuard')) {
            return {
                NetRequestStatus, toCount, sendGameRequest,
                withTimeout: (promise: Promise<boolean>, _ms: number, fallback: () => boolean) =>
                    Promise.race([promise, new Promise<boolean>((resolve) => setTimeout(() => resolve(fallback()), 10))]),
            };
        }
        return {};
    });
    return { mod, sent };
}

function loadModule(path: string, require: (name: string) => unknown): Record<string, unknown> {
    const exports: Record<string, unknown> = {};
    const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
    } }).outputText;
    runInNewContext(code, { exports, require: (name: string) => name.endsWith('/ComponentController') ? componentControllerModule() : require(name) });
    return exports;
}

// ============================================================================
// ① 协议
// ============================================================================

test('协议：请求 mark / 响应 succ 各一个 uint32，字段号与 proto 一致', () => {
    const req = root.lookupType(`${CMD}.CmdGameViewClickReqMsg`);
    const rsp = root.lookupType(`${CMD}.CmdGameViewClickRspMsg`);
    assert.deepEqual(Object.keys(req.fields), ['mark']);
    assert.equal(req.fields.mark.id, 1);
    assert.equal(req.fields.mark.type, 'uint32');
    assert.deepEqual(Object.keys(rsp.fields), ['succ']);
    assert.equal(rsp.fields.succ.id, 1);
    assert.equal(rsp.fields.succ.type, 'uint32');
});

test('★协议：MessageId 已登记（没登记本地就发不出去）', () => {
    const ids = root.lookupEnum(`${CMD}.MessageId`);
    assert.equal(ids.values.CmdGameViewClickRspMsg, 463153146);
});

test('编码往返：{ mark: 2 } 编得出、解得回', () => {
    const req = root.lookupType(`${CMD}.CmdGameViewClickReqMsg`);
    const decoded = req.toObject(req.decode(req.encode(req.create({ mark: 2 })).finish())) as { mark: number };
    assert.equal(decoded.mark, 2);
});

// ============================================================================
// ② mark 口径
// ============================================================================

test('★mark：世界 = 2，是服务端编号，不是 MainTab.World = 6', () => {
    const { mod } = loadService();
    const marks = mod.GAME_VIEW_MARK as { World: number };
    assert.equal(marks.World, 2);
    assert.notEqual(marks.World, 6, '★客户端 MainTab.World 是 6，两者没有对应关系，别拿下标填');
    assert.equal(mod.GAME_VIEW_CLICK_TIMEOUT_MS, 3000);
});

// ============================================================================
// ③ 请求形态
// ============================================================================

for (const mark of [1, 2]) test(`请求 mark=${mark}：只带 mark、不弹 loading、allowRetry=false`, async () => {
    const { mod, sent } = loadService({ succ: 1 });
    const ok = await (mod.reportGameViewClick as (mark: number, caller?: unknown) => Promise<boolean>)(mark, {});
    assert.equal(ok, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].name, 'CmdGameViewClickReqMsg');
    assert.deepEqual(Object.keys(sent[0].body), ['mark'], '载荷只有 mark');
    assert.equal(sent[0].body.mark, mark);
    assert.equal(sent[0].needLoading, false, '★埋点绝不能弹转圈');
    assert.equal(sent[0].allowRetry, false, '★埋点重发 = 服务端多记一次点击');
});

// ============================================================================
// ④ 结果口径
// ============================================================================

test('succ 只认 1：0 / 缺失 / 垃圾值都是失败', async () => {
    for (const succ of [0, 2, undefined, null]) {
        const { mod } = loadService({ succ: succ as number });
        const ok = await (mod.reportGameViewClick as (mark: number) => Promise<boolean>)(2);
        assert.equal(ok, false, `succ=${String(succ)} 不该算成功`);
    }
});

test('未连接：不发请求、直接 false、不抛', async () => {
    const { mod, sent } = loadService({ connected: false });
    assert.equal(await (mod.reportGameViewClick as (mark: number) => Promise<boolean>)(2), false);
    assert.equal(sent.length, 0, '断线时不该把请求塞进队列');
});

test('★超时/发送抛错：一律兑现 false，绝不 reject（埋点不许拖住切页）', async () => {
    const hang = loadService({ hang: true });
    assert.equal(await (hang.mod.reportGameViewClick as (mark: number) => Promise<boolean>)(2), false);
    const reject = loadService({ reject: true });
    assert.equal(await (reject.mod.reportGameViewClick as (mark: number) => Promise<boolean>)(2), false);
});

test('真实 withTimeout：永不兑现的请求也会兜底为 false', async () => {
    assert.equal(await withTimeout(new Promise<boolean>(() => undefined), 15, () => false), false);
});

test('会话内同 mark 去重：重复切回不重发，登出重置后才再次上报，失败不锁死重试', async () => {
    const okService = loadService({ succ: 1 });
    const report = okService.mod.reportGameViewClick as (mark: number, caller?: unknown) => Promise<boolean>;
    const reset = okService.mod.resetGameViewClickSession as () => void;

    assert.equal(await report(1, {}), true);
    assert.equal(await report(1, {}), true);
    assert.equal(await report(2, {}), true);
    assert.equal(await report(2, {}), true);
    assert.equal(okService.sent.length, 2, '同会话内每个 mark 最多发一次');

    reset();
    assert.equal(await report(1, {}), true);
    assert.equal(okService.sent.length, 3, '登出重置后新会话可再次上报');

    const failService = loadService({ succ: 0 });
    const failReport = failService.mod.reportGameViewClick as (mark: number, caller?: unknown) => Promise<boolean>;
    assert.equal(await failReport(1, {}), false);
    assert.equal(await failReport(1, {}), false);
    assert.equal(failService.sent.length, 2, '失败不计入已上报集合，允许后续重试');
});

// ============================================================================
// ⑤ 接线护栏
// ============================================================================

test('★MainTabHost：世界按钮点击时上报，且不在 switchTab 里上报（外部路由不是玩家点击）', () => {
    const host = codeOf('assets/script/app/bootstrap/main/MainTabsComposition.ts');
    assert.match(host, /reportClick:.*tab === MainTab\.World \? GAME_VIEW_MARK\.World : GAME_VIEW_MARK\.Other/, '上报映射服务端编号');
    // switchTab 内部不许出现上报：`switchToTab(6)`（活动跳转）也会走它，混进来就是假点击。
    const switchBody = host.slice(host.indexOf('switchTab('), host.indexOf('activateBackgroundWarmup'));
    assert.doesNotMatch(switchBody, /reportGameViewClick/, '★switchTab 里不许上报（外部跳转不是玩家点击）');
});

test('底栏实际点击：世界报 2，其他可用入口报 1；初始化和路由跳转不上报', async () => {
    interface ITestButton {
        tabType: number;
        node: { position: { x: number }; on(event: string, handler: (button?: { node: unknown }) => void, target?: unknown): void };
        enabled: boolean;
        select: (() => void) | null;
        setEnabled(enabled: boolean): void;
        bindSelect(select: (() => void) | null): void;
        bindRedDotExpr(): void;
    }
    interface ITestHost {
        navBar: { getComponentsInChildren(): ITestButton[] };
        switchTab(index: number): Promise<void>;
        switchToTab(index: number): void;
        onLoad(): void; onDestroy(): void;
        showPage(): void; renderNav(tab: number): void;
    }
    const buttons: ITestButton[] = [0, 1, 2, 3, 4, 5, 6].map((tabType) => ({
        tabType, node: { position: { x: tabType }, on(_event, handler, target) { buttons[tabType].select = () => handler.call(target, { node: buttons[tabType].node }); } }, enabled: false, select: null,
        setEnabled(enabled) { this.enabled = enabled; },
        bindSelect(select) { this.select = select; },
        bindRedDotExpr() {},
    }));
    const reports: Array<{ mark: number; caller: object }> = [];
    const { mod: service } = loadService();
    const hostModule = loadModule('assets/script/app/main/MainTabHost.ts', (name) => {
        if (name.endsWith('/MainTabController')) return { MainTabController };
        if (name.endsWith('/MainTabModel')) return { MainTab, isMainTabLocked };
        if (name.endsWith('/MainTabEvents')) return { MainTabEvent };
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/FormationService')) return { fetchFormations: async () => {} };
        if (name.endsWith('/FirstRechargeAutoOpen')) return { checkFirstRechargeOnEnterMain: async () => {} };
        if (name.endsWith('/GameNet')) return { GameNet: { sendRequest: function (make, options) { return sendGameRequest(this.instance, make, options); }, instance: { removeCaller() {} } } };
        if (name === 'cc') return {
            _decorator: {
                ccclass: () => (value: unknown) => value,
                property: () => () => undefined,
            },
            Component: class { isValid = true; scheduleOnce() {} unschedule() {} }, Prefab: class {}, Button: { EventType: { CLICK: 'click' } },
        };
        if (name.endsWith('/GameViewClickService')) return {
            GAME_VIEW_MARK: service.GAME_VIEW_MARK,
            reportGameViewClick(mark: number, caller: object) {
                reports.push({ mark, caller });
                return new Promise<boolean>(() => undefined);
            },
        };
        if (name.endsWith('/MainTabItems')) return { mainTabItem: () => ({}) };
        if (name.endsWith('/BigMapEntry')) return { BigMapEntry: { shared: () => ({ isOpen: false, close() {}, open: async () => {} }) } };
        return {};
    });
    const Host = hostModule.MainTabHost as new () => ITestHost;
    const host = new Host();
    host.navBar = { getComponentsInChildren: () => buttons };
    const switches: number[] = [];
    host.showPage = () => {};
    host.renderNav = index => switches.push(index);
    const controller = new MainTabController(createControllerContext(), {
        assetType: class {},
        world: {
            openWorld: async () => {},
            closeWorld() {},
            isWorldOpen: () => false
        },
        warmup: {
            beforeSwitch() {},
            settled() {}
        },
        hero: {
            prefetchHero() {}
        },
        telemetry: {
            reportClick: tab => { reports.push({ mark: tab === MainTab.World ? service.GAME_VIEW_MARK.World : service.GAME_VIEW_MARK.Other, caller: host }); }
        },
    });
    const outputOwner = {};
    EventMgr.instance.on(MainTabEvent.Output, (output: { kind: string; tab?: number; error?: unknown }) => {
        if (output.kind === 'renderNav' && typeof output.tab === 'number') switches.push(output.tab);
        else if (output.kind === 'failed') assert.fail(String(output.error));
    }, outputOwner);
    controller.start();
    host.onLoad();
    await controller.switchTab(3);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reports.length, 0, '默认页初始化不算点击');
    switches.length = 0;

    // 挑战(4) 已改成表驱动（激活第 1-7 关地块），静态锁定名单只剩 联盟(5)。
    for (const [tabType, mark] of [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [6, 2]]) {
        const button = buttons[tabType];
        assert.equal(button.enabled, true);
        assert.ok(button.select);
        button.select();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(reports.length, 1, '一次点击只上报一次');
        assert.equal(reports[0].mark, mark, `入口 ${tabType} 的服务端编号`);
        assert.equal(reports[0].caller, host, '请求归属于真实宿主');
        assert.deepEqual(switches, [tabType], '上报未返回也立即切页');
        reports.length = 0;
        switches.length = 0;
    }
    for (const lockedTab of [5]) {
        assert.equal(buttons[lockedTab].enabled, false, `未开放的 ${lockedTab} 必须压暗挂锁`);
        buttons[lockedTab].select?.();
        assert.equal(reports.length, 0, `控制器拒绝未开放的 ${lockedTab} 入口`);
    }
    host.switchToTab(0);
    await Promise.resolve();
    assert.equal(reports.length, 0, '程序跳转不计入点击');
    EventMgr.instance.offTarget(outputOwner);
    host.onDestroy();
    controller.dispose();
});

test('★open 表锁态：锁格点击只弹解锁提示不切页，表放开后照常切页', async () => {
    interface ILockButton {
        tabType: number;
        node: { position: { x: number }; on(event: string, handler: () => void): void };
        enabled: boolean;
        select: (() => void) | null;
        setEnabled(enabled: boolean): void;
        bindSelect(select: (() => void) | null): void;
        bindRedDotExpr(): void;
    }
    interface ILockHost {
        navBar: { getComponentsInChildren(): ILockButton[] };
        onLoad(): void; onDestroy(): void;
        showPage(): void; renderNav(tab: number): void;
        renderFeatureLocks(locks: ReadonlyMap<number, { locked: boolean; tip: string }>): void;
    }
    const buttons: ILockButton[] = [0, 1, 2, 3, 4, 5, 6].map((tabType) => ({
        tabType, node: { position: { x: tabType }, on(_event, handler, target) { buttons[tabType].select = () => (handler as (button?: { node: unknown }) => void).call(target, { node: buttons[tabType].node }); } },
        enabled: false, select: null,
        setEnabled(enabled) { this.enabled = enabled; },
        bindSelect(select) { this.select = select; },
        bindRedDotExpr() {},
    }));
    const tips: string[] = [];
    const reports: number[] = [];
    const switches: number[] = [];
    const hostModule = loadModule('assets/script/app/main/MainTabHost.ts', (name) => {
        if (name.endsWith('/MainTabModel')) return { MainTab, isMainTabLocked, mainTabFeatureUrl };
        // 控制器广播锁态走 Output；宿主自己只用 Select，两者都要是枚举本体（不是单个值）。
        if (name.endsWith('/MainTabEvents')) return { MainTabEvent, MainTabOutput };
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/FW')) return { FW: { showTip: (text: string) => { tips.push(text); } } };
        if (name.endsWith('/MainFeatureKeys')) return { FEATURE_LOCKED_TIP };
        if (name.endsWith('/MainTabItems')) return { mainTabItem: () => ({}) };
        if (name === 'cc') return {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
            Component: class { isValid = true; scheduleOnce() {} unschedule() {} }, Prefab: class {},
            Button: { EventType: { CLICK: 'click' } },
        };
        return {};
    });
    const Host = hostModule.MainTabHost as new () => ILockHost;
    const host = new Host();
    host.navBar = { getComponentsInChildren: () => buttons };
    host.showPage = () => {};
    host.renderNav = (tab) => { switches.push(tab); };
    const controller = new MainTabController(createControllerContext(), {
        assetType: class {}, world: { openWorld: async () => {}, closeWorld() {}, isWorldOpen: () => false },
        warmup: { beforeSwitch() {}, settled() {} }, hero: { prefetchHero() {} },
        telemetry: { reportClick: (tab) => { reports.push(tab); } },
    });
    // 组合层做的事：控制器广播锁态 → 宿主逐格压暗 / 弹提示；renderNav 由宿主渲染导航。
    const owner = {};
    EventMgr.instance.on(MainTabEvent.Output, (output: { kind: string; tab?: number; locks?: ReadonlyMap<number, { locked: boolean; tip: string }> }) => {
        if (output.kind === MainTabOutput.FeatureLocks && output.locks) host.renderFeatureLocks(output.locks);
        if (output.kind === MainTabOutput.RenderNav && typeof output.tab === 'number') switches.push(output.tab);
    }, owner);
    controller.start();
    host.onLoad();

    controller.applyFeatureLocks(new Map([
        [MainTab.Shop, { locked: false, tip: '' }],
        [MainTab.Alliance, { locked: true, tip: '通关第 30 关解锁' }],
    ]));
    assert.equal(buttons[MainTab.Shop].enabled, true);
    assert.equal(buttons[MainTab.Alliance].enabled, false, '表判锁 ⇒ 底栏压暗挂锁');
    buttons[MainTab.Alliance].select?.();
    assert.deepEqual(tips, ['通关第 30 关解锁'], '锁格点击弹的是该条 condition 的提示');
    assert.deepEqual(reports, [], '锁格不上报点击');
    assert.deepEqual(switches, [], '锁格不切页');
    await controller.switchTab(MainTab.Alliance);
    assert.deepEqual(switches, [], '控制器也拒绝锁着的页签（外部路由同一口径）');

    // 提示没配 ⇒ 兜底文案，不能点了没反应。
    controller.applyFeatureLocks(new Map([[MainTab.Alliance, { locked: true, tip: '' }]]));
    buttons[MainTab.Alliance].select?.();
    assert.deepEqual(tips, ['通关第 30 关解锁', FEATURE_LOCKED_TIP]);

    // 通关后表放开：静态名单里的联盟被 override，点击照常上报 + 切页。
    controller.applyFeatureLocks(new Map([[MainTab.Alliance, { locked: false, tip: '' }]]));
    assert.equal(buttons[MainTab.Alliance].enabled, true);
    buttons[MainTab.Alliance].select?.();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(reports, [MainTab.Alliance]);
    assert.deepEqual(switches, [MainTab.Alliance]);
    EventMgr.instance.offTarget(owner);
    host.onDestroy();
    controller.dispose();
});

test('请求封装注册在系统类请求里，协议名与 d.ts 一致', () => {
    const source = codeOf('assets/script/app/generated/requestMsg/RequestSystemMsg.ts');
    assert.match(source, /class RequestGameViewClick extends RequestMsg<CmdGameViewClickReqMsg, CmdGameViewClickRspMsg>/);
    assert.match(source, /return "CmdGameViewClickReqMsg"/);
});
