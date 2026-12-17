import assert from 'node:assert/strict';
import test from 'node:test';
import { PopupCompositionHost, PopupSession } from '../assets/script/framework/ui/PopupCompositionHost';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import type { IControllerContext } from '../assets/script/framework/controller/ControllerBase';
function deferred() { let resolve: () => void = () => {}; const promise = new Promise<void>(yes => { resolve = yes; }); return { promise, resolve }; }
test('composition host awaits first presentation; each open owns one session and disposes once', async () => {
    const gate = deferred(), view = {}, values: unknown[] = []; let disposed = 0;
    const host = new PopupCompositionHost(() => ({ open: value => { values.push(value); return gate.promise; }, dispose() { disposed++; } }));
    let ready = false; const open = host.open(view, { hero: 1 }).then(value => { ready = value; });
    await Promise.resolve(); assert.equal(ready, false); gate.resolve(); await open;
    assert.equal(ready, true); host.close(view); host.close(view); assert.equal(disposed, 1);
    await host.open(view, 2); host.dispose(); assert.equal(disposed, 2); assert.equal(values.length, 2);
});
test('closing a pending composition settles open immediately and cannot affect a reopened instance', async () => {
    const gates = [deferred(), deferred()]; let created = 0, disposed = 0;
    const host = new PopupCompositionHost(() => { const gate = gates[created++]; return { open: () => gate.promise, dispose() { disposed++; } }; });
    const view = {}, old = host.open(view, null); host.close(view);
    assert.equal(await old, false); const next = host.open(view, null);
    gates[0].resolve(); await Promise.resolve(); assert.equal(disposed, 1);
    gates[1].resolve(); assert.equal(await next, true); host.dispose(); host.dispose(); assert.equal(disposed, 2);
});
test('factory or opening failure releases the session; unrelated views are isolated', async () => {
    let disposed = 0;
    const bad = {}, good = {};
    const host = new PopupCompositionHost(view => ({ open: async () => { if (view === bad) throw new Error('bad'); }, dispose() { disposed++; } }));
    await assert.rejects(host.open(bad, null), /bad/); assert.equal(disposed, 1);
    assert.equal(await host.open(good, null), true); host.close(bad); assert.equal(disposed, 1); host.dispose(); assert.equal(disposed, 2);
    const missing = new PopupCompositionHost(() => null); assert.equal(await missing.open({}, null), true);
});
test('PopupSession dispatches by outputEvent without source matching and unsubscribes on dispose', async () => {
    const received: string[] = [];
    let disposed = 0;
    class Session extends PopupSession<object, { start(): void; dispose(): void }, string> {
        protected createController() {
            return {
                start() {},
                dispose() {
                    disposed++;
                },
            };
        }
        protected handleOutput(output: string): void {
            received.push(output);
        }
    }
    const session = new Session({} as IControllerContext, {}, 'popup.test.output');
    await session.open(undefined);
    EventMgr.instance.emit('popup.test.output', 'first');
    EventMgr.instance.emit('popup.other.output', 'ignored');
    assert.deepEqual(received, ['first']);
    session.dispose();
    EventMgr.instance.emit('popup.test.output', 'after-dispose');
    assert.deepEqual(received, ['first']);
    assert.equal(disposed, 1);
});

test('PopupCompositionHost 延迟释放视觉资源时立即停输入，淡出收尾才释放 scope 且宿主销毁必兜底', async () => {
    const received: string[] = [];
    let onDisposeCount = 0;
    let inputsReleased = 0;
    let scopeDisposed = 0;
    class DeferredSession extends PopupSession<
        object,
        { start(): void; releaseInputs(): void; dispose(): void },
        string
    > {
        protected createController() {
            return {
                start() {},
                releaseInputs() {
                    inputsReleased += 1;
                },
                dispose() {
                    scopeDisposed += 1;
                },
            };
        }
        protected handleOutput(output: string): void {
            received.push(output);
        }
        protected onDispose(): void {
            onDisposeCount += 1;
        }
    }

    const host = new PopupCompositionHost(view => new DeferredSession({} as IControllerContext, view, 'popup.defer.output'));
    const viewA = {};
    await host.open(viewA, undefined);
    EventMgr.instance.emit('popup.defer.output', 'before-close');
    assert.deepEqual(received, ['before-close']);

    const releaseA = host.close(viewA, true);
    assert.equal(onDisposeCount, 1, '业务关闭立即执行 onDispose');
    assert.equal(inputsReleased, 1, '业务关闭立即停止控制器输入');
    assert.equal(scopeDisposed, 0, '淡出期间不得提前释放控制器视觉资源');
    EventMgr.instance.emit('popup.defer.output', 'during-exit');
    assert.deepEqual(received, ['before-close'], '业务关闭后立即停止接收输出');

    releaseA();
    releaseA();
    assert.equal(onDisposeCount, 1, '收尾释放资源不得重复执行 onDispose');
    assert.equal(scopeDisposed, 1, '淡出结束后精确释放一次控制器视觉资源');

    const viewB = {};
    await host.open(viewB, undefined);
    host.close(viewB, true);
    assert.equal(scopeDisposed, 1);
    host.dispose();
    assert.equal(scopeDisposed, 2, '宿主销毁必须冲刷尚未结束淡出的视觉资源');
});
