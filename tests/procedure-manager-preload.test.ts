import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';

/** ProcedureManager 现在还会驱动框架的 `UpdateBeat`（见 `update()` 里的说明）。 */
function trampolineCounter() {
    const calls: number[] = [];
    return { calls, UpdateBeat: { loop: (dt: number) => { calls.push(dt); } } };
}

/** 把一个 UpdateBeat stub 装进 vm 上下文可用的 require。 */
function requireWithUpdateBeat(updateBeat: { UpdateBeat: { loop: (dt: number) => void } }) {
    return (name: string) => {
        if (name === 'cc') {
            return {
                _decorator: { ccclass: () => (value: unknown) => value },
                Component: class {},
            };
        }
        if (name === '../../core/asset/ResourceScope') return { ResourceScope };
        if (name === './ProcedureBase') return {};
        if (name === '../utils/UpdateBeat') return updateBeat;
        throw new Error(`unexpected dependency: ${name}`);
    };
}

test('流程切出、预加载取消与管理器销毁都解除对应宿主的回调', async () => {
    const context = {
        exports: {} as { ProcedureManager: new () => any },
        require: requireWithUpdateBeat(trampolineCounter()), console: { error() {} },
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/framework/procedure/ProcedureManager.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, context);
    class Procedure {
        className = 'Procedure';
        preloads = 0;
        enters = 0;
        onInit() {}
        onPreload(): void | Promise<void> { this.preloads++; }
        onPreloadCancelled() {}
        onEnter() { this.enters++; }
        onLeave() {}
        destroy() {}
        _adoptResourceScope() {}
    }
    let finishPending: () => void = () => {};
    class Pending extends Procedure {
        onPreload(): Promise<void> {
            return new Promise(resolve => { finishPending = resolve; });
        }
    }
    class Next extends Procedure {}
    const released: object[] = [];
    const manager = new context.exports.ProcedureManager();
    manager.configure({ callbackOwners: { removeCallerListener: (owner: object) => released.push(owner) },
        sessionAssets: { clear() {} } });
    manager.startProcedure(Procedure);
    await new Promise<void>((resolve) => setImmediate(resolve));
    const previous = manager.currentProcedure;
    const pending = manager.registerProcedure(Pending);
    manager.changeProcedure(Pending);
    assert.equal(manager.switching, true);
    manager.changeProcedure(Procedure);
    assert.equal(manager.switching, false);
    finishPending();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(manager.currentProcedure, previous);
    assert.equal(previous.preloads, 1, '回到当前流程时保留已有预加载');
    assert.equal(previous.enters, 1, '当前流程保持原 Composition，不重复进入');
    assert.ok(released.includes(pending));

    manager.changeProcedure(Pending);
    manager.changeProcedure(Next);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(released.includes(previous), '切出流程必须解除自己的回调');
    assert.ok(released.includes(pending), '预加载取消必须解除目标流程回调');
    const current = manager.currentProcedure;
    manager.onDestroy();
    assert.ok(released.includes(current));
});

test('流程预加载失败时保留当前界面并允许再次切换', async () => {
    const code = ts.transpileModule(readFileSync('assets/script/framework/procedure/ProcedureManager.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const context = {
        exports: {} as { ProcedureManager: new () => any },
        require: requireWithUpdateBeat(trampolineCounter()),
        console: { error() {} },
    };
    runInNewContext(code, context);

    class CurrentProcedure {
        className = 'CurrentProcedure';
        entered = 0;
        left = 0;
        onInit() {}
        onPreload() {}
        onEnter() { this.entered += 1; }
        onLeave() { this.left += 1; }
        onUpdate() {}
        _adoptResourceScope() {}
        destroy() {}
    }
    class FailedProcedure extends CurrentProcedure {
        className = 'FailedProcedure';
        async onPreload() { throw new Error('resource missing'); }
    }

    const manager = new context.exports.ProcedureManager();
    manager.onLoad();
    manager.startProcedure(CurrentProcedure);
    await new Promise<void>((resolve) => setImmediate(resolve));
    const current = manager.currentProcedure as CurrentProcedure;
    assert.equal(current.entered, 1);

    manager.changeProcedure(FailedProcedure);
    await new Promise<void>((resolve) => setImmediate(resolve));

    assert.equal(manager.currentProcedure, current);
    assert.equal(current.left, 0);
    assert.equal(manager.switching, false);
});

test('目标流程进入失败时释放其资源并清空当前流程，允许重新进入', async () => {
    const code = ts.transpileModule(readFileSync('assets/script/framework/procedure/ProcedureManager.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const context = {
        exports: {} as { ProcedureManager: new () => any },
        require: requireWithUpdateBeat(trampolineCounter()),
        console: { error() {} },
    };
    runInNewContext(code, context);

    let releaseCount = 0;
    class UnstableProcedure {
        className = 'UnstableProcedure';
        enters = 0;
        leaves = 0;
        onInit() {}
        onPreload(_params?: unknown, preload?: { resources: ResourceScope }) {
            preload?.resources.defer(() => { releaseCount += 1; });
        }
        onEnter() {
            this.enters += 1;
            if (this.enters === 1) throw new Error('initialize failed');
        }
        onLeave() { this.leaves += 1; }
        onUpdate() {}
        _adoptResourceScope() {}
        destroy() {}
    }

    const manager = new context.exports.ProcedureManager();
    manager.onLoad();
    const procedure = manager.registerProcedure(UnstableProcedure) as UnstableProcedure;
    manager.changeProcedure(UnstableProcedure);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(procedure.leaves, 1, '失败流程应执行自己的销毁清理');
    assert.equal(manager.currentProcedure, null, '失败流程不能留在 current 阻止重试');
    assert.equal(manager.switching, false);
    assert.equal(releaseCount, 1, '失败进入的资源作用域应释放');

    manager.changeProcedure(UnstableProcedure);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(manager.currentProcedure, procedure);
    assert.equal(procedure.enters, 2);
});

test('路由只进入最后一次导航，并清理过期预加载', async () => {
    const errors: unknown[][] = [];
    const code = ts.transpileModule(readFileSync('assets/script/framework/procedure/ProcedureManager.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const context = {
        exports: {} as { ProcedureManager: new () => any },
        require: requireWithUpdateBeat(trampolineCounter()),
        console: { error: (...args: unknown[]) => errors.push(args) },
    };
    runInNewContext(code, context);

    let rejectSlow!: (error: Error) => void;
    let released = 0;
    class SlowProcedure {
        className = 'SlowProcedure';
        cancelled = 0;
        entered = 0;
        onInit() {}
        onPreload(_params?: unknown, preload?: { resources: ResourceScope; cancelled: boolean }) {
            preload?.resources.defer(() => {
                assert.equal(preload.cancelled, true, '先标记取消，再释放资源作用域');
                released += 1;
            });
            return new Promise<void>((_resolve, reject) => { rejectSlow = reject; });
        }
        onPreloadCancelled() { this.cancelled += 1; }
        onEnter() { this.entered += 1; }
        onLeave() {}
        onUpdate() {}
        _adoptResourceScope() {}
        destroy() {}
    }
    class FastProcedure extends SlowProcedure {
        className = 'FastProcedure';
        onPreload() { return Promise.resolve(); }
    }

    const manager = new context.exports.ProcedureManager();
    manager.onLoad();
    manager.configure({ assets: {}, configs: {}, network: {} });
    const slow = manager.registerRoute('slow', SlowProcedure) as SlowProcedure;
    const fast = manager.registerRoute('fast', FastProcedure) as FastProcedure;

    manager.navigate('slow');
    manager.navigate('fast');
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(manager.currentProcedure, fast);
    assert.equal(fast.entered, 1);
    assert.equal(released, 1, '新导航应立即释放旧预加载作用域');

    rejectSlow(new Error('旧资源加载在作用域释放后拒绝'));
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(errors, [], '过期的预加载 rejection 不当作当前流程失败');
    assert.equal(slow.entered, 0);
    assert.equal(slow.cancelled, 1);
    assert.equal(manager.currentProcedure, fast);
});

/**
 * 回归：「框架计时器必须有每帧驱动」。
 *
 * 踩过的坑（2026-09-18）：`UpdateBeat` 在工程里没有任何调用方，于是 `FW.Task.delay()`
 * 永不 resolve，而 `NetSocket.sendData()` 的发送泵正是
 * `while (true) { …; await FW.Task.delay(1) }` —— 第一次 `GameNet.send()` 之后
 * `isSending` 永远停在 `true`，此后所有 `send()` 只入队不发包、promise 永不 resolve、
 * 且不打任何日志。现象：角色页只有第一次进能拉到数据，第二次不刷新。
 */
test('ProcedureManager.update 每帧驱动 UpdateBeat（首个流程进来之前也要驱动）', async () => {
    const code = ts.transpileModule(readFileSync('assets/script/framework/procedure/ProcedureManager.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const counter = trampolineCounter();
    const context = {
        exports: {} as { ProcedureManager: new () => any },
        require: requireWithUpdateBeat(counter),
        console: { error() {} },
    };
    runInNewContext(code, context);

    class ProbeProcedure {
        className = 'ProbeProcedure';
        updates: number[] = [];
        onInit() {}
        onPreload() {}
        onEnter() {}
        onLeave() {}
        onUpdate(dt: number) { this.updates.push(dt); }
        _adoptResourceScope() {}
        destroy() {}
    }

    const manager = new context.exports.ProcedureManager();
    manager.onLoad();

    //  关键：网络在首个流程 onEnter 之前就已经在建连/发包，所以没流程时也必须驱动。
    manager.update(0.02);
    assert.deepEqual(counter.calls, [0.02], '没有当前流程时也要驱动 UpdateBeat（否则发送泵停在第一包）');

    const probe = manager.registerProcedure(ProbeProcedure) as ProbeProcedure;
    manager.startProcedure(ProbeProcedure);
    await new Promise<void>((resolve) => setImmediate(resolve));
    manager.update(0.02);
    assert.equal(counter.calls.length, 2, '有当前流程时依旧每帧驱动');
    assert.equal(counter.calls[1], 0.02, '传下去的 dt 必须是同一帧的 dt（计时器按秒计时）');
    assert.ok(probe.updates.length >= 1, '同一个 dt 仍然照常切分给流程的 onUpdate');
});

function switchFixture() {
    const errors: unknown[] = [];
    const released: object[] = [];
    const context = {
        exports: {} as { ProcedureManager: new () => import('../assets/script/framework/procedure/ProcedureManager').ProcedureManager },
        require: requireWithUpdateBeat(trampolineCounter()),
        console: { error(...args: unknown[]) { errors.push(args); } },
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/framework/procedure/ProcedureManager.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText, context);
    const manager = new context.exports.ProcedureManager();
    manager.configure({ callbackOwners: { removeCallerListener: (owner: object) => released.push(owner) },
        sessionAssets: { clear() {} } } as unknown as Parameters<typeof manager.configure>[0]);
    class Step {
        className = this.constructor.name;
        scope: ResourceScope | null = null;
        releases = 0;
        cancelled = 0;
        enters = 0;
        onInit() {}
        onPreload(_: unknown, ctx: { resources: ResourceScope }) {
            ctx.resources.defer(() => { this.releases++; });
        }
        onPreloadCancelled() { this.cancelled++; }
        _adoptResourceScope(scope: ResourceScope) { this.scope = scope; }
        onEnter() { this.enters++; }
        releaseResourceScope() { this.scope?.dispose(); }
        onLeave() { this.releaseResourceScope(); }
        destroy() { this.releaseResourceScope(); }
    }
    const go = (type: typeof Step) => manager.changeProcedure(type as unknown as Parameters<typeof manager.changeProcedure>[0]);
    return { manager, errors, released, Step, go };
}

const flushSwitch = () => new Promise<void>(resolve => setImmediate(resolve));

for (const trigger of ['settled', 'leave', 'enter']) {
    test(`流程提交期间 ${trigger} 同步导航只保留最后目标，已接管资源不被取消`, async () => {
        const { manager, Step, go, errors } = switchFixture();
        const actions: string[] = [];
        class Ignored extends Step { onEnter() { actions.push('ignored'); } }
        class Last extends Step { onEnter() { actions.push('last'); } }
        const follow = () => { go(Ignored); go(Last); };
        class First extends Step {
            onLeave() { super.onLeave(); if (trigger === 'leave') follow(); }
        }
        class Middle extends Step {
            onEnter() {
                if (trigger === 'enter') follow();
                actions.push(this.scope?.disposed ? 'disposed' : 'middle');
            }
        }
        go(First);
        await flushSwitch();
        const events: boolean[] = [];
        manager.subscribeSwitchSettled(entered => {
            events.push(entered);
            if (trigger === 'settled' && events.length === 1) follow();
        });
        go(Middle);
        await flushSwitch();
        assert.deepEqual(errors, []);
        assert.deepEqual(actions, ['middle', 'last']);
        assert.deepEqual(events, [true, true]);
        assert.ok(manager.currentProcedure instanceof Last);
        assert.equal(manager.switching, false);
        manager.onDestroy();
    });
}

test('离开抛错释放未接管资源并解绑，允许重试同一目标', async () => {
    const { manager, Step, go, errors, released } = switchFixture();
    class First extends Step {
        onLeave() { throw new Error('leave failed'); }
    }
    let target: Step;
    class Next extends Step {
        constructor() { super(); target = this; }
    }
    go(First);
    await flushSwitch();
    const first = manager.currentProcedure;
    go(Next);
    await flushSwitch();
    assert.equal(errors.length, 1);
    assert.equal(manager.switching, false);
    assert.ok(first instanceof First);
    assert.equal(first.releases, 1, '原流程在清理前抛错也必须释放资源');
    assert.equal(target.releases, 1);
    assert.equal(target.cancelled, 1);
    assert.equal(target.enters, 0);
    assert.ok(released.includes(first));
    assert.ok(released.includes(target));
    go(Next);
    await flushSwitch();
    assert.equal(manager.currentProcedure, target);
    assert.equal(target.enters, 1);
    assert.equal(target.scope?.disposed, false);
    manager.onDestroy();
});
