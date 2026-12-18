import * as assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { TMap } from '../assets/script/framework/collection/TMap';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { NetFailureReason } from '../assets/script/core/types/NetResult';
import { withTimeout } from '../assets/script/app/net/RequestGuard';
import { ScopedNetSender } from '../assets/script/app/net/ScopedNetSender';

function load<T>(path: string, name: string): new () => T {
    const exported: Record<string, new () => T> = {};
    const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    } }).outputText;
    runInNewContext(code, {
        exports: exported, window: {}, console, Promise,
        require(id: string) {
            if (id.endsWith('/TMap')) return { TMap };
            if (id.endsWith('/ScriptObject')) return { ScriptObject: class {
                destroyed = false;
                assert(value: unknown) { assert.ok(value); }
                error(message: string) { throw new Error(message); }
                destroy() { this.destroyed = true; }
            } };
            if (id.endsWith('/Utils')) return { Utils: { error: (message: string) => { throw new Error(message); } } };
            if (id.endsWith('/FW')) return { FW: { ignoreShowloadingNet: [] } };
            return {};
        },
    });
    return exported[name];
}

interface IProxy {
    addListener(event: string, caller: object, callback: (this: object) => void): void;
    execute(event: string): void;
    removeCallerListener(caller: object): void;
    addCallerCleanup(caller: object, cleanup: () => void): () => void;
}

test('基础事件入口不区分引擎宿主类型，也不引用 cc 类型', () => {
    const path = 'assets/script/framework/event/EventProxy.ts';
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
    const violations: string[] = [];
    function visit(node: ts.Node): void {
        if (ts.isQualifiedName(node) && node.left.getText(source) === 'cc') violations.push(node.getText(source));
        if (ts.isMethodDeclaration(node) && /^(add|remove)(Node|GObject)Listener$/.test(node.name.getText(source))) {
            violations.push(node.name.getText(source));
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    assert.deepEqual(violations, [], '事件宿主统一为 object，不增加引擎专用包装');
});

test('事件由显式解绑结束订阅，不读取组件 isValid 作为派发开关', () => {
    const Proxy = load<IProxy>('assets/script/framework/event/EventProxy.ts', 'EventProxy');
    const proxy = new Proxy();
    const component = { isValid: true };
    const seen: object[] = [];
    proxy.addListener('change', component, function () { seen.push(this); });
    proxy.execute('change');
    assert.deepEqual(seen, [component]);
    component.isValid = false;
    proxy.execute('change');
    assert.equal(seen.length, 2);
    proxy.removeCallerListener(component);
    component.isValid = true;
    proxy.execute('change');
    assert.equal(seen.length, 2);
});

test('普通订阅对象可以直接传；ScriptObject 的 destroyed 标记仍能阻止事件派发', () => {
    const Proxy = load<IProxy>('assets/script/framework/event/EventProxy.ts', 'EventProxy');
    const proxy = new Proxy();
    const owner = {};
    const script = { destroyed: false };
    let plainCalls = 0;
    let scriptCalls = 0;
    proxy.addListener('plain', owner, () => { plainCalls++; });
    proxy.addListener('script', script, () => { scriptCalls++; });
    proxy.execute('plain');
    proxy.execute('script');
    script.destroyed = true;
    proxy.execute('script');
    assert.equal(plainCalls, 1);
    assert.equal(scriptCalls, 1);
    proxy.removeCallerListener(owner);
    proxy.execute('plain');
    assert.equal(plainCalls, 1);
});

interface IRequest {
    promise: Promise<boolean>;
    resolve(message: object): void;
    reject(message: string): void;
    packageRequest(index: number, data: Uint8Array, msg: object, loading: boolean, callbacks?: IProxy): void;
}

test('请求超时只取消本次回调，同宿主其他请求和公共事件继续工作', async () => {
    const Request = load<IRequest>('assets/script/framework/net/NetworkRequest.ts', 'NetworkRequest');
    const Proxy = load<IProxy>('assets/script/framework/event/EventProxy.ts', 'EventProxy');
    const callbacks = new Proxy();
    const owner = {};
    const seen: string[] = [];
    callbacks.addListener('change', owner, () => seen.push('event'));
    const make = (tag: string) => {
        const request = new Request();
        request.packageRequest(1, new Uint8Array(), {
            caller: owner, fCallback: () => seen.push(tag), fErrorCallback: () => seen.push(tag),
            getReqMsgProtoName: () => 'TestReqMsg', allowRetry: true,
        }, false, callbacks);
        return request;
    };
    const expired = make('expired');
    const active = make('active');
    assert.equal(await withTimeout(expired.promise, 0, () => false), false);
    assert.equal(await Promise.race([expired.promise, Promise.resolve('pending')]), false);
    expired.resolve({});
    active.resolve({});
    callbacks.execute('change');
    assert.deepEqual(seen, ['active', 'event']);
});

test('超时后的迟到失败不会再次执行 fallback', async () => {
    let reject!: (reason: Error) => void;
    let calls = 0;
    const pending = new Promise<boolean>((_resolve, fail) => { reject = fail; });
    assert.equal(await withTimeout(pending, 0, () => { calls++; return false; }), false);
    reject(new Error('late'));
    await Promise.resolve();
    assert.equal(calls, 1);
});

test('解除宿主立即取消请求 Promise，迟到成功与失败回包均不再调用它', async () => {
    const Request = load<IRequest>('assets/script/framework/net/NetworkRequest.ts', 'NetworkRequest');
    const Proxy = load<IProxy>('assets/script/framework/event/EventProxy.ts', 'EventProxy');
    for (const success of [true, false]) {
        const request = new Request();
        const component = { isValid: true };
        let calls = 0;
        const callbacks = new Proxy();
        request.packageRequest(1, new Uint8Array(), {
            caller: component, fCallback: () => { calls++; }, fErrorCallback: () => { calls++; },
            getReqMsgProtoName: () => 'TestReqMsg', allowRetry: true,
        }, false, callbacks);
        const pending = request.promise;
        const lateSuccess = request.resolve;
        const lateFailure = request.reject;
        callbacks.removeCallerListener(component);
        assert.equal(await Promise.race([pending, Promise.resolve('still pending')]), false);
        callbacks.removeCallerListener(component);
        if (success) lateSuccess({}); else lateFailure('failed');
        assert.equal(await pending, false);
        assert.equal(calls, 0);
    }
});

test('宿主重开后新请求不受上一轮取消影响，其他宿主请求正常完成', async () => {
    const Request = load<IRequest>('assets/script/framework/net/NetworkRequest.ts', 'NetworkRequest');
    const Proxy = load<IProxy>('assets/script/framework/event/EventProxy.ts', 'EventProxy');
    const callbacks = new Proxy();
    const owner = {};
    const other = {};
    const seen: string[] = [];
    const make = (caller: object, tag: string) => {
        const request = new Request();
        request.packageRequest(1, new Uint8Array(), {
            caller, fCallback: () => seen.push(tag), getReqMsgProtoName: () => 'TestReqMsg', allowRetry: true,
        }, false, callbacks);
        return request;
    };
    const old = make(owner, 'old');
    const unrelated = make(other, 'other');
    callbacks.removeCallerListener(owner);
    assert.equal(await Promise.race([old.promise, Promise.resolve('still pending')]), false);
    const fresh = make(owner, 'fresh');
    unrelated.resolve({});
    fresh.resolve({});
    callbacks.removeCallerListener(owner);
    assert.deepEqual(seen, ['other', 'fresh']);
});

test('活着的组件和普通请求宿主保持回调 this；disabled / destroyed 宿主仍被拦截', async () => {
    const Request = load<IRequest>('assets/script/framework/net/NetworkRequest.ts', 'NetworkRequest');
    const Proxy = load<IProxy>('assets/script/framework/event/EventProxy.ts', 'EventProxy');
    for (const [owner, expected] of [
        [{ isValid: true }, 1], [{ isValid: false }, 1], [{}, 1], [{ destroyed: true }, 0], [{ disabled: true }, 0],
    ] as const) {
        const request = new Request();
        const seen: object[] = [];
        request.packageRequest(1, new Uint8Array(), {
            caller: owner, fCallback: function (this: object) { seen.push(this); },
            getReqMsgProtoName: () => 'TestReqMsg', allowRetry: true,
        }, false, new Proxy());
        const pending = request.promise;
        request.resolve({});
        assert.equal(await pending, true);
        assert.equal(seen.length, expected);
        if (expected) assert.equal(seen[0], owner);
    }
});

test('业务代码直接传回调归属对象，禁止用 destroyable / any / never 断言绕过契约', () => {
    const violations: string[] = [];
    const ownerArguments: Record<string, number> = {
        addEvent: 1, removeEvent: 1, removeCallerEvent: 0, removeCaller: 0,
        addListener: 1, removeListener: 1, addNodeListener: 1, removeNodeListener: 1, removeCallerListener: 0,
        setEvent: 2, setEventUpdate: 1, removeEventUpdate: 1,
        setEventChange: 1, removeEventChange: 1, setEventAdd: 1, removeEventAdd: 1,
        removeEventCaller: 1, removeEventCallerAllCache: 0, AddScriptListener: 2,
        setViewResizeEvent: 0, removeViewResizeEvent: 0, addOnHide: 0, removeOnHide: 0, addOnShow: 0, removeOnShow: 0,
    };
    function scan(directory: string): void {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            if (entry.name === 'generated') continue;
            const path = join(directory, entry.name);
            if (entry.isDirectory()) { scan(path); continue; }
            if (!entry.name.endsWith('.ts')) continue;
            const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
            function visit(node: ts.Node): void {
                let argument: ts.Expression | undefined;
                if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
                    const name = node.expression.name.text;
                    const index = name === 'removeEvent' && node.arguments.length === 4 ? 2
                        : name === 'addListener' && node.arguments.length === 4 ? 3 : ownerArguments[name];
                    if (index !== undefined) argument = node.arguments[index];
                } else if (ts.isNewExpression(node) && /^Request/.test(node.expression.getText(source))) {
                    argument = node.arguments?.[1];
                }
                while (argument && ts.isParenthesizedExpression(argument)) argument = argument.expression;
                if (argument && (ts.isAsExpression(argument) || ts.isTypeAssertionExpression(argument))) {
                    violations.push(`${path}:${source.getLineAndCharacterOfPosition(argument.getStart(source)).line + 1}`);
                }
                if (ts.isAsExpression(node)) {
                    const type = node.type.getText(source);
                    let value = node.expression;
                    while (ts.isAsExpression(value) || ts.isParenthesizedExpression(value)) value = value.expression;
                    const owner = value.getText(source);
                    if (type === 'destroyable' || (/^(this|caller|redDot|GMCommandTable|this\.(broListener|listener))$/.test(owner)
                        && /^(any|never)$/.test(type))) {
                        violations.push(`${path}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
                    }
                }
                ts.forEachChild(node, visit);
            }
            visit(source);
        }
    }
    scan('assets/script/app');
    assert.deepEqual(violations, []);
});

test('ScopedNetSender 在同一个 ResourceScope 多次释放下仅注销一次归属，并正确区分四态', async () => {
    const scope = new ResourceScope('scoped-net-test');
    const removed: object[] = [];
    const owner = {};
    let current = true;
    let outcome: { ok: boolean; rsp?: object; err?: string | null } = { ok: true, rsp: { x: 1 } };
    const net = {
        isConnected: true,
        removeCaller(caller: object) {
            removed.push(caller);
        },
        async send(req: {
            fCallback: (rsp: unknown) => void;
            fErrorCallback?: (reason: string | null) => void;
            canSend?: () => boolean;
        }) {
            if (!outcome.ok) {
                req.fErrorCallback?.(outcome.err ?? null);
                return false;
            }
            req.fCallback(outcome.rsp);
            return true;
        },
    };
    const sender = new ScopedNetSender(() => net, owner, { scope, isAlive: () => current });
    const makeReq = (receive: (rsp: unknown) => void) => ({
        allowRetry: true,
        canSend: null,
        fErrorCallback: () => {},
        receive,
    });
    assert.deepEqual(await sender.send((receive) => {
        const req = makeReq(receive);
        const rawSend = net.send;
        net.send = async (r: typeof req & { fCallback?: (v: unknown) => void }) => {
            r.fCallback = receive;
            return rawSend(r);
        };
        return req;
    }), { status: 'ok', response: { x: 1 } });

    outcome = { ok: false, err: 'server_error' };
    assert.deepEqual(await sender.send(makeReq), { status: 'rejected' });

    outcome = { ok: false, err: 'timeout' };
    assert.deepEqual(await sender.send(makeReq), { status: 'unconfirmed' });

    net.isConnected = false;
    assert.deepEqual(await sender.send(makeReq), { status: 'offline' });

    net.isConnected = true;
    current = false;
    assert.equal(sender.alive, false);
    assert.deepEqual(await sender.send(makeReq), { status: 'offline' });

    sender.dispose();
    sender.dispose();
    scope.dispose();
    assert.equal(sender.disposed, true);
    assert.deepEqual(removed, [owner]);
});

test('ScopedNetSender 统一失败原因、离线校验与释放边界', async () => {
    const scope = new ResourceScope('scoped-net-edge');
    const owner = {};
    const removed: object[] = [];
    const blocks: Array<{ status: string; failure: NetFailureReason | null }> = [];
    let current = true;
    let connected = true;
    let mode: 'ok' | 'reject' = 'ok';
    let rejectReason: NetFailureReason | null = null;
    let makeCalls = 0;
    const net = {
        get isConnected() { return connected; },
        removeCaller(caller: object) {
            removed.push(caller);
        },
        async send(req: {
            fCallback: (rsp: unknown) => void;
            fErrorCallback?: (reason: NetFailureReason | null) => void;
            canSend?: () => boolean;
        }) {
            if (mode === 'ok') {
                req.fCallback({ x: 1 });
                return true;
            }
            req.fErrorCallback?.(rejectReason);
            return false;
        },
    };
    const sender = new ScopedNetSender(() => net, owner, { scope, isAlive: () => current });
    const make = (receive: (rsp: unknown) => void) => {
        makeCalls += 1;
        return {
            allowRetry: true,
            canSend: null,
            fErrorCallback: (_reason: NetFailureReason | null) => {},
            fCallback: receive,
        };
    };
    const block = (status: string, failure: NetFailureReason | null): void => {
        blocks.push({ status, failure });
    };

    connected = false;
    await assert.rejects(sender.send(() => {
        makeCalls += 1;
        throw new Error('bad request');
    }, { releaseCallerOnSettled: true, onBlock: block }), /bad request/);
    assert.equal(removed.length, 1);

    connected = false;
    assert.deepEqual(await sender.send(make, { releaseCallerOnSettled: true, onBlock: block }), { status: 'offline' });
    assert.equal(makeCalls, 2);
    assert.equal(removed.length, 2);
    assert.deepEqual(blocks.at(-1), { status: 'offline', failure: NetFailureReason.Offline });

    connected = true;
    current = false;
    assert.deepEqual(await sender.send(make, { releaseCallerOnSettled: true, onBlock: block }), { status: 'offline' });
    assert.equal(removed.length, 3);
    assert.deepEqual(blocks.at(-1), { status: 'offline', failure: NetFailureReason.OwnerSwitched });

    current = true;
    mode = 'reject';
    rejectReason = NetFailureReason.ServerError;
    assert.deepEqual(await sender.send(make, { releaseCallerOnSettled: true, onBlock: block }), { status: 'rejected' });
    assert.equal(removed.length, 4);
    assert.deepEqual(blocks.at(-1), { status: 'rejected', failure: NetFailureReason.ServerError });

    rejectReason = NetFailureReason.Timeout;
    assert.deepEqual(await sender.send(make, { releaseCallerOnSettled: true, onBlock: block }), { status: 'unconfirmed' });
    assert.equal(removed.length, 5);
    assert.deepEqual(blocks.at(-1), { status: 'unconfirmed', failure: NetFailureReason.Timeout });

    rejectReason = NetFailureReason.Cancelled;
    assert.deepEqual(await sender.send(make, { releaseCallerOnSettled: true, onBlock: block }), { status: 'offline' });
    assert.equal(removed.length, 6);
    assert.deepEqual(blocks.at(-1), { status: 'offline', failure: NetFailureReason.Cancelled });

    sender.dispose();
    assert.equal(removed.length, 7);
    connected = true;
    assert.deepEqual(await sender.send(make, { releaseCallerOnSettled: true, onBlock: block }), { status: 'offline' });
    assert.equal(removed.length, 7);
    assert.deepEqual(blocks.at(-1), { status: 'offline', failure: NetFailureReason.Disposed });
});
