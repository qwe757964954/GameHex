import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { COMMON_TEXTS } from '../assets/script/app/common/CommonTexts';
import type { GameNet, ReconnectLoginResult } from '../assets/script/app/net/GameNet';
import type { ICommonTipsOptions } from '../assets/script/app/common/CommonTips';
import { MS_PER_SECOND } from '../assets/script/core/time/TimeMs';

function load(path: string, modules: Record<string, unknown>, globals = {}) {
    const exports: Record<string, unknown> = {};
    const code = ts.transpileModule(readFileSync(path, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, { exports, require: (name: string) => modules[name.split('/').at(-1)] ?? {}, ...globals });
    return exports;
}

function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const NetStateType = { Connected: 'connected', Reconnect: 'reconnect', Idle: 'idle' };

function recoveryFixture() {
    const listeners = new Map<string, () => void>();
    const intents = new Map<string, (payload: unknown, source: object) => void>();
    const removedKeys: string[] = [];
    let paymentClears = 0;
    const emitted: string[] = [];
    const tips: string[] = [];
    const routes: string[] = [];
    const delays: Array<ReturnType<typeof deferred<boolean>>> = [];
    const popup = {
        isValid: true, isPopupOpen: false, data: null as ICommonTipsOptions | null,
        render(data: ICommonTipsOptions) { this.data = data; },
        close() { this.isPopupOpen = false; },
    };
    let opens = 0;
    let removeAllCalls = 0;
    const modules: Record<string, unknown> = {
        cc: {
            director: { on() {}, off() {} }, Director: { EVENT_AFTER_UPDATE: 'after-update', EVENT_AFTER_SCENE_LAUNCH: 'launch' },
            game: { on() {}, off() {} }, Game: { EVENT_SHOW: 'show' },
            sys: { localStorage: { removeItem(key: string) { removedKeys.push(key); } } },
        },
        ScriptObject: { ScriptObject: class { destroyed = false; log() {} warn() {} error() {} destroy() { this.destroyed = true; } } },
        PopupDef: { PopupLayer: { Top: 1 } }, CommonTexts: { COMMON_TEXTS },
        TimeMs: { MS_PER_SECOND },
        FW: { FW: { showTip: (tip: string) => tips.push(tip) } },
        GameRoute: { GameRoute: { Login: 'login' } },
        ProcedureManager: { ProcedureManager: { navigate: (route: string) => routes.push(route) } },
        EventMgr: { EventMgr: { instance: {
            on: (event: string, callback: (payload: unknown, source: unknown) => void, owner: object) => intents.set(event, callback.bind(owner)),
            off: (event: string) => intents.delete(event),
        } } },
        CommonTips: { CommonTips: { open: async ({ userData }: { userData: ICommonTipsOptions }) => {
            opens += 1;
            popup.isPopupOpen = true;
            popup.render(userData);
            return popup;
        } } },
        NetSocketBase: { NetStateType }, CacheMgr: { CacheMgr: { instance: { clearAll() {} } } },
        NetSocket: { NetSocket: { msgEventProxy: {
            addListener: (event: string, owner: object, callback: () => void) => listeners.set(event, callback.bind(owner)),
            removeListener: (event: string) => listeners.delete(event),
            removeAll: () => { removeAllCalls += 1; },
            execute: (event: string) => emitted.push(event),
        } } },
    };
    const loadModule = (path: string) => {
        const exports: Record<string, unknown> = {};
        const code = ts.transpileModule(readFileSync(path, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        }).outputText;
        runInNewContext(code, { exports, require: (name: string) => modules[name.split('/').at(-1)] ?? {}, setTimeout, clearTimeout, console, Date, Promise });
        return exports;
    };
    const GameNetModule = loadModule('assets/script/app/net/GameNet.ts');
    const PresenterModule = loadModule('assets/script/app/login/ReconnectRecoveryPresenter.ts');
    const net = new (GameNetModule.GameNet as typeof GameNet)();
    const socket = {
        businessPaused: false, isSocketConnected: true, isDisconnect: false, discarded: 0,
        hasUnconfirmedRequests: false,
        deltaMs: 0,
        update(deltaMs: number) { this.deltaMs = deltaMs; },
        pauseBusiness(dropUnsent: boolean = true) { this.businessPaused = true; },
        resumeBusiness() { this.businessPaused = false; },
        async reconnect() {
            const delay = deferred<boolean>();
            delays.push(delay);
            this.isSocketConnected = await delay.promise;
            return this.isSocketConnected;
        },
        async switchTo() { this.isSocketConnected = false; },
        ClearAllRequest() { this.discarded += 1; },
    };
    Object.assign(net, { _netSocket: socket, _protoMgr: {} });
    net.configureSessionTeardown(() => { paymentClears++; });
    Reflect.get(net, 'bindReconnectEvents').call(net);
    const presenter = new (PresenterModule.ReconnectRecoveryPresenter as new (target: unknown) => {
        dispose(): void;
    })(net);
    net.configureRecoveryPresenter(presenter);
    return { net, socket, popup, routes, delays, emitted, tips, removedKeys,
        paymentClears: () => paymentClears,
        opens: () => opens,
        removeAllCalls: () => removeAllCalls,
        disconnect: () => listeners.get('trtReconnect')?.(),
        click: (intent: string | undefined) => intents.get(intent ?? '')?.(undefined, popup),
        GameNet: GameNetModule.GameNet as typeof GameNet,
    };
}

test('断线自动恢复且合并重复通知，角色成功前守卫和直发入口均停发', async () => {
    const f = recoveryFixture();
    const login = deferred<ReconnectLoginResult>();
    f.net.configureReconnectLogin(() => login.promise);
    f.disconnect();
    f.disconnect();
    assert.equal(f.delays.length, 1);
    assert.equal(f.net.isConnected, false);
    f.delays[0].resolve(true);
    await tick();
    assert.equal(f.opens(), 1);
    assert.equal(f.popup.data?.showSure, false);
    assert.equal(f.net.isConnected, false);
    const business = { getReqMsgProtoName: () => 'CmdFinishBattleReqMsg' } as Parameters<GameNet['sendNow']>[0];
    assert.equal(await f.net.send(business), false);
    assert.equal(await f.net.sendNow(business), false);
    assert.deepEqual(f.emitted, []);
    f.socket.hasUnconfirmedRequests = true;
    login.resolve({ ok: true });
    await tick();
    assert.equal(f.net.isConnected, true);
    assert.equal(f.popup.isPopupOpen, false);
    assert.deepEqual(f.emitted, ['reconnectSuccessAndLogin']);
    assert.deepEqual(f.tips, [COMMON_TEXTS.unconfirmedRequest]);
    assert.equal(f.socket.hasUnconfirmedRequests, false);
});

test('重登录回包成功但新连接已经报错时保持业务暂停', async () => {
    const f = recoveryFixture();
    const login = deferred<ReconnectLoginResult>();
    f.net.configureReconnectLogin(() => login.promise);
    f.disconnect();
    f.delays[0].resolve(true);
    await tick();
    f.socket.isDisconnect = true;
    f.disconnect();
    login.resolve({ ok: true });
    await tick();
    assert.equal(f.delays.length, 1);
    assert.equal(f.net.isConnected, false);
    assert.equal(f.popup.data?.showSure, true);
    assert.deepEqual(f.emitted, []);
});

test('引擎帧间隔换算成网络超时使用的毫秒', () => {
    const f = recoveryFixture();
    f.net.update(0.016);
    assert.equal(f.socket.deltaMs, 16);
});

test('重试失败停在同一提示，返回登录清队列，旧会话迟到结果无法恢复', async () => {
    const f = recoveryFixture();
    const login = deferred<ReconnectLoginResult>();
    f.net.configureReconnectLogin(() => login.promise);
    f.disconnect();
    f.delays[0].resolve(false);
    await tick();
    assert.equal(f.popup.data?.content, COMMON_TEXTS.connectionFailed);
    f.disconnect();
    assert.equal(f.delays.length, 1);
    f.click(f.popup.data?.sureIntent);
    assert.equal(f.delays.length, 2);
    assert.equal(f.opens(), 1);
    f.delays[1].resolve(true);
    await tick();
    const reset = f.net.resetNetState();
    assert.equal(f.paymentClears(), 1, '重置开始就失效支付，不等 socket 关闭');
    await reset;
    login.resolve({ ok: true });
    await tick();
    assert.equal(f.socket.discarded, 1);
    assert.equal(f.net.isConnected, false);
    assert.deepEqual(f.emitted, []);
});

test('封禁停止重试，返回登录先清空旧会话', async () => {
    const f = recoveryFixture();
    f.net.configureReconnectLogin(async () => ({ ok: false, reason: '该账号已被封禁', requiresLogin: true }));
    f.disconnect();
    f.delays[0].resolve(true);
    await tick();
    assert.equal(f.popup.data?.showSure, false);
    f.click(f.popup.data?.cancelIntent);
    await tick();
    assert.equal(f.socket.discarded, 1);
    assert.deepEqual(f.routes, ['login']);
    assert.deepEqual(f.removedKeys, ['login_session']);
});

test('resetNetState 卸载重连入口后断线不自动重连，重新注入后恢复', async () => {
    const f = recoveryFixture();
    f.net.configureReconnectLogin(async () => ({ ok: true }));
    await f.net.resetNetState();
    f.disconnect();
    assert.equal(f.delays.length, 0);
    assert.equal(f.opens(), 0);
    f.net.configureReconnectLogin(async () => ({ ok: true }));
    f.disconnect();
    assert.equal(f.delays.length, 1);
    f.delays[0].resolve(false);
    await tick();
});

test('销毁重置单例、释放恢复表现层且不清空全局事件代理', () => {
    const f = recoveryFixture();
    const first = f.GameNet.instance;
    let disposed = 0;
    first.configureRecoveryPresenter({ present() {}, notifyRecovered() {}, dispose() { disposed += 1; } });
    first.destroy();
    assert.equal(disposed, 1);
    assert.equal(f.removeAllCalls(), 0);
    assert.notEqual(f.GameNet.instance, first);
    assert.equal(f.GameNet.instance.destroyed, false);
    f.GameNet.instance.destroy();
});

test('传输层重试设有超时和退避，重复错误合并，退出后取消定时器', async () => {
    let nextTimer = 0;
    const timers = new Map<number, { handler: () => void; ms: number }>();
    const exports = load('assets/script/framework/net/state/ReconnectNetState.ts', {
        BaseNetState: { BaseNetState: class { enter() {} warn() {} } }, NetSocketBase: { NetStateType },
    }, {
        setTimeout(handler: () => void, ms: number) {
            timers.set(++nextTimer, { handler, ms });
            return nextTimer;
        },
        clearTimeout: (id: number) => timers.delete(id),
    });
    const state = new (exports.ReconnectNetState as typeof import('../assets/script/framework/net/state/ReconnectNetState').ReconnectNetState)();
    const transitions: string[] = [];
    let connections = 0;
    Object.assign(state, { socket: {
        closeSocket() {}, connectByUrl() { connections += 1; },
        async switchTo(target: string) { transitions.push(target); state.exit(); },
    } });
    function fire(ms: number) {
        const entries = [...timers];
        assert.equal(entries.length, 1);
        const [id, timer] = entries[0];
        assert.equal(timer.ms, ms);
        timers.delete(id);
        timer.handler();
    }
    await state.work();
    await state.onError();
    await state.onClose();
    fire(400);
    fire(4000);
    fire(800);
    fire(4000);
    assert.equal(connections, 3);
    assert.deepEqual(transitions, ['idle']);
    assert.equal(timers.size, 0);
});
