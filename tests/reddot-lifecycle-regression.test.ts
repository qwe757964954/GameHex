/**
 * RedDot / app/rd 生命周期与异步竞态回归测试（直接加载真实源码，不复制实现）。
 *
 * 覆盖：
 * 1. RdVarBase：OnExit / destroy 显式向 CacheMgr.removeEventCaller 解绑（不依赖 FW.init 钩子）；
 * 2. RdAsyncClientVar：loadSnapshot 在途收到缓存更新不吞更新，结束后自动补拉一轮；
 * 3. RedDot：异步加载失败复位 appliedArtKey 允许重试；缓存命中同步赋帧；
 * 4. RedDot：首次激活触发 onLoad/onEnable 不重入、Spine 只播一次；二次隐藏→恢复自动补播；
 * 5. RdExprBinding：setType 持久生效不被后续推送覆盖；AddScriptListener 异常时回收 ToolSet。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as RedDotState from '../assets/script/app/common/RedDotState';

function transpile(path: string): string {
    return ts.transpileModule(readFileSync(path, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            experimentalDecorators: true,
        },
    }).outputText;
}

// ============================================================
// 1 & 2. RdVarBase 显式解绑 + RdAsyncClientVar 并发不吞更新
// ============================================================

function loadRdVarClasses() {
    type Listener = { caller: object; fn: () => void };
    const listeners = new Map<string, Listener[]>();
    const removedCallers: Array<{ cacheName: string; caller: object }> = [];

    const fakeCacheMgr = {
        setEventUpdate(cacheName: string, caller: object, fn: () => void): void {
            const list = listeners.get(cacheName) ?? [];
            listeners.set(cacheName, [...list.filter((item) => !(item.caller === caller && item.fn === fn)), { caller, fn }]);
        },
        removeEventCaller(cacheName: string, caller: object): void {
            removedCallers.push({ cacheName, caller });
            const list = listeners.get(cacheName);
            if (!list) return;
            listeners.set(cacheName, list.filter((item) => item.caller !== caller));
        },
        emit(cacheName: string): void {
            for (const item of [...(listeners.get(cacheName) ?? [])]) {
                item.fn.call(item.caller);
            }
        },
        count(cacheName: string): number {
            return (listeners.get(cacheName) ?? []).length;
        },
    };

    class FakeExprVarBase {
        destroyed = false;
        dirtyCount = 0;
        MarkDirty(): void {
            this.dirtyCount += 1;
        }
        protected OnEnter(): void {}
        protected OnExit(): void {}
        protected onDestroy(): void {}
        enter(): void {
            this.OnEnter();
        }
        exit(): void {
            this.OnExit();
        }
        destroy(): void {
            this.destroyed = true;
            this.onDestroy();
        }
    }

    const baseExports: Record<string, any> = {};
    runInNewContext(transpile('assets/script/app/rd/RdVarBase.ts'), {
        exports: baseExports,
        console,
        require(name: string) {
            if (name === '../../framework/expr/ExprVarBase') return { ExprVarBase: FakeExprVarBase };
            if (name === '../cache/CacheMgr') return { CacheMgr: { instance: fakeCacheMgr } };
            throw new Error(`Unexpected RdVarBase import: ${name}`);
        },
    });

    const clientExports: Record<string, any> = {};
    runInNewContext(transpile('assets/script/app/rd/RdClientVar.ts'), {
        exports: clientExports,
        console,
        require(name: string) {
            if (name === '../../framework/FW') return { FW: { ExprMgr: { GetResult: () => 0 } } };
            if (name === './RdTypes') return { normalizeRdCount: (v: number) => Math.max(0, Math.floor(v)) };
            if (name === './RdVarBase') return baseExports;
            throw new Error(`Unexpected RdClientVar import: ${name}`);
        },
    });

    return {
        RdVarBase: baseExports.RdVarBase,
        RdClientVar: clientExports.RdClientVar,
        RdAsyncClientVar: clientExports.RdAsyncClientVar,
        fakeCacheMgr,
        removedCallers,
    };
}

test('RdVarBase：OnExit / destroy 显式移除 CacheMgr 监听，销毁后缓存推送不再唤醒', () => {
    const { RdClientVar, fakeCacheMgr, removedCallers } = loadRdVarClasses();
    let ticks = 0;

    class SyncVar extends RdClientVar {
        protected GetWatchCacheNames(): readonly string[] {
            return ['CmdItem', 'CmdRole'];
        }
        MarkDirty(): void {
            super.MarkDirty();
            ticks += 1;
        }
        protected OnComputeResult(): number {
            return ticks;
        }
    }

    const v = new SyncVar();
    v.enter();
    assert.equal(fakeCacheMgr.count('CmdItem'), 1);
    assert.equal(fakeCacheMgr.count('CmdRole'), 1);
    assert.equal(ticks, 1);

    fakeCacheMgr.emit('CmdItem');
    assert.equal(ticks, 2);

    v.exit();
    assert.equal(fakeCacheMgr.count('CmdItem'), 0, 'OnExit 必须清除 CmdItem 监听');
    assert.equal(fakeCacheMgr.count('CmdRole'), 0, 'OnExit 必须清除 CmdRole 监听');
    assert.equal(removedCallers.length, 2);

    fakeCacheMgr.emit('CmdItem');
    fakeCacheMgr.emit('CmdRole');
    assert.equal(ticks, 2, '退出监听后推送不得再唤醒变量');

    // 直接走 destroy()（未显式 exit）也必须能清掉监听
    const v2 = new SyncVar();
    v2.enter();
    assert.equal(fakeCacheMgr.count('CmdItem'), 1);
    v2.destroy();
    assert.equal(fakeCacheMgr.count('CmdItem'), 0, 'destroy 必须兜底清监听');
    assert.equal(fakeCacheMgr.count('CmdRole'), 0);
});

test('RdAsyncClientVar：loadSnapshot 在途收到缓存推送不得吞更新，结束后自动补拉一轮', async () => {
    const { RdAsyncClientVar, fakeCacheMgr } = loadRdVarClasses();
    let serverValue = 0;
    const resolvers: Array<() => void> = [];
    let loadCalls = 0;

    class AsyncVar extends RdAsyncClientVar {
        value = 0;
        protected GetWatchCacheNames(): readonly string[] {
            return ['CmdActivity'];
        }
        protected async loadSnapshot(): Promise<boolean> {
            loadCalls += 1;
            const snapshotAtStart = serverValue;
            await new Promise<void>((resolve) => resolvers.push(resolve));
            if (this.destroyed) return false;
            this.value = snapshotAtStart;
            return true;
        }
        protected OnComputeResult(): number {
            return this.value;
        }
    }

    const v = new AsyncVar();
    v.enter();
    assert.equal(loadCalls, 1, '首次 enter 启动第 1 轮装载');

    // 第 1 轮尚在 await 时服务端更新为 1 并推送缓存
    serverValue = 1;
    fakeCacheMgr.emit('CmdActivity');
    assert.equal(loadCalls, 1, '并发不叠开第二路请求，等待本轮结束后补拉');

    // 第 1 轮返回（带回的是旧快照 0）
    resolvers.shift()!();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(loadCalls, 2, '第 1 轮结束后必须立刻补拉第 2 轮');

    // 第 2 轮返回（带回最新快照 1）
    resolvers.shift()!();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(v.value, 1, '最终必须收敛到最新缓存值，不得停留在 0');
    assert.equal(loadCalls, 2, '无新推送后不再重复拉取');

    v.exit();
    v.destroy();
});

test('RdAsyncClientVar：快照装载抛错时清零旧值并标脏，后续缓存推送可重试', async () => {
    const { RdAsyncClientVar, fakeCacheMgr } = loadRdVarClasses();
    let fail = false;
    let loadCalls = 0;
    class AsyncVar extends RdAsyncClientVar {
        protected GetWatchCacheNames(): readonly string[] {
            return ['CmdActivity'];
        }
        protected async loadSnapshot(): Promise<boolean> {
            loadCalls += 1;
            await new Promise<void>((resolve) => setImmediate(resolve));
            if (this.destroyed) return false;
            if (fail) throw new Error('boom');
            this.hasRedDot = true;
            return true;
        }
    }
    const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
    const v = new AsyncVar();
    v.enter();
    await flush();
    assert.equal(v.hasRedDot, true);

    const dirtyBefore = v.dirtyCount;
    fail = true;
    fakeCacheMgr.emit('CmdActivity');
    await flush();
    assert.equal(v.hasRedDot, false, '装载失败必须清掉旧快照值');
    assert.ok(v.dirtyCount > dirtyBefore, '装载失败必须标脏重算界面显示');

    fail = false;
    fakeCacheMgr.emit('CmdActivity');
    await flush();
    assert.equal(v.hasRedDot, true, '下一次缓存推送必须能重试成功');
    assert.equal(loadCalls, 3);

    v.exit();
    v.destroy();
});

// ============================================================
// 3 & 4. RedDot：加载失败重试 / 同步命中 / 防重入 / 二次激活补播
// ============================================================

function loadRedDotHarness(options: {
    loadFrame: (key: string) => Promise<object | null>;
    peekFrame?: (key: string) => object | null;
}) {
    const exports: Record<string, any> = {};
    runInNewContext(transpile('assets/script/app/common/RedDot.ts'), {
        exports,
        console,
        require(name: string) {
            if (name === 'cc') {
                return {
                    _decorator: { ccclass: () => (t: unknown) => t, property: () => () => {} },
                    Component: class {
                        isValid = true;
                        node: any = null;
                    },
                    Label: class {},
                    Sprite: class {},
                    UITransform: class {},
                    sp: { Skeleton: class {} },
                };
            }
            if (name === './RedDotArt') {
                return {
                    loadRedDotFrame: options.loadFrame,
                    peekRedDotFrame: options.peekFrame ?? (() => null),
                    RED_DOT_SPINE_ANIMATION: 'anmation',
                    redDotIconSize: (key: string) => (key === 'number' ? [30, 30] : [30, 29]),
                };
            }
            if (name === './RedDotState') return RedDotState;
            throw new Error(`Unexpected RedDot import: ${name}`);
        },
    });
    return exports.RedDot as new () => any;
}

function makeRedDotInstance(Ctor: new () => any, opts: { parentActive?: boolean; initialRootActive?: boolean; hasSkeleton?: boolean } = {}) {
    let parentActive = opts.parentActive ?? true;
    let rootActive = opts.initialRootActive ?? false;
    let loaded = false;
    let enabled = false;
    const setAnimCalls: Array<[number, string, boolean]> = [];
    const contentSizes: Array<[number, number]> = [];

    const dot = new Ctor();
    const iconNode = { active: false };
    const spineNode = {
        active: false,
        get activeInHierarchy(): boolean {
            return parentActive && rootActive && this.active;
        },
    };
    const titleNode = { active: false };

    const rootNode = {
        get active(): boolean {
            return rootActive;
        },
        set active(next: boolean) {
            const wasActiveInHierarchy = parentActive && rootActive;
            rootActive = next;
            const nowActiveInHierarchy = parentActive && rootActive;
            if (!wasActiveInHierarchy && nowActiveInHierarchy) {
                if (!loaded) {
                    loaded = true;
                    dot.onLoad();
                }
                if (!enabled) {
                    enabled = true;
                    dot.onEnable();
                }
            } else if (wasActiveInHierarchy && !nowActiveInHierarchy && enabled) {
                enabled = false;
                dot.onDisable();
            }
        },
    };

    dot.node = rootNode;
    dot.icon = {
        node: iconNode,
        spriteFrame: { name: 'default_ordinary' },
        getComponent: () => ({
            setContentSize(w: number, h: number): void {
                contentSizes.push([w, h]);
            },
        }),
    };
    dot.titleLabel = { node: titleNode, string: '' };
    dot.spine = {
        node: spineNode,
        skeletonData: opts.hasSkeleton === false ? null : { name: 'reddot_skel' },
        setAnimation(track: number, name: string, loop: boolean): void {
            setAnimCalls.push([track, name, loop]);
        },
    };

    const setParentActive = (next: boolean): void => {
        const was = parentActive && rootActive;
        parentActive = next;
        const now = parentActive && rootActive;
        if (!was && now) {
            if (!loaded) {
                loaded = true;
                dot.onLoad();
            }
            if (!enabled) {
                enabled = true;
                dot.onEnable();
            }
        } else if (was && !now && enabled) {
            enabled = false;
            dot.onDisable();
        }
    };

    return { dot, setAnimCalls, contentSizes, setParentActive, iconNode, spineNode, titleNode };
}

test('RedDot：异步加载失败复位 appliedArtKey 允许重试，缓存命中同步赋帧', async () => {
    let attempt = 0;
    const numberFrame = { name: 'cm_red_dot_num' };
    const cachedOrdinaryFrame = { name: 'cm_red_dot' };
    const loadCalls: string[] = [];

    const RedDot = loadRedDotHarness({
        loadFrame: async (key) => {
            loadCalls.push(key);
            attempt += 1;
            return attempt === 1 ? null : numberFrame;
        },
        peekFrame: (key) => (key === RedDotState.RedDotArtKey.Ordinary ? cachedOrdinaryFrame : null),
    });

    const { dot } = makeRedDotInstance(RedDot, { parentActive: true, initialRootActive: false, hasSkeleton: false });

    // 第 1 次加载失败：保留旧帧但复位 appliedArtKey
    dot.setRedDot(3, RedDotState.RED_DOT_TYPE_NUMBER);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(loadCalls, ['number']);
    assert.equal(dot.icon.spriteFrame.name, 'default_ordinary');

    // 第 2 次刷新相同类型：不能被 appliedArtKey 锁死，应重试并成功赋值
    dot.setRedDot(4, RedDotState.RED_DOT_TYPE_NUMBER);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(loadCalls, ['number', 'number'], '加载失败后下次刷新必须重试');
    assert.equal(dot.icon.spriteFrame, numberFrame);

    // 切到已命中缓存的普通红点：同步赋帧且不发异步 load
    dot.setRedDot(1, RedDotState.RED_DOT_TYPE_ORDINARY);
    assert.equal(dot.icon.spriteFrame, cachedOrdinaryFrame, '缓存命中应同步赋帧');
    assert.deepEqual(loadCalls, ['number', 'number']);
});

test('RedDot：未 onLoad 节点首次激活不重入、只播一次 spine；父链二次隐藏→恢复自动补播', () => {
    const RedDot = loadRedDotHarness({ loadFrame: async () => null });
    const { dot, setAnimCalls, setParentActive, spineNode } = makeRedDotInstance(RedDot, {
        parentActive: true,
        initialRootActive: false,
    });

    // 首次从 inactive → active：同步触发 onLoad + onEnable，不重入且 setAnimation 仅 1 次
    dot.setRedDot(1);
    assert.equal(spineNode.active, true);
    assert.equal(setAnimCalls.length, 1, '首次激活应恰好起播 1 次');

    // 同值重复刷新不重播
    dot.setRedDot(2);
    assert.equal(setAnimCalls.length, 1);

    // 父链隐藏（触发 onDisable）期间写入红点，此时 activeInHierarchy=false 不应起播
    setParentActive(false);
    dot.setRedDot(3);
    assert.equal(setAnimCalls.length, 1, '父链隐藏期间不应起播 spine');

    // 父链再次激活（只触发 onEnable，不再触发 onLoad）：必须自动补播
    setParentActive(true);
    assert.equal(setAnimCalls.length, 2, '父链二次恢复时应由 onEnable 补播 spine');
});

// ============================================================
// 5. RdExprBinding：setType 持久生效 + AddScriptListener 异常回收
// ============================================================

test('RdExprBinding：setType 生效不被后续推送覆盖；AddScriptListener 抛错回收 ToolSet', () => {
    const pushed: Array<(value: unknown) => void> = [];
    let destroyedToolSets = 0;
    let shouldThrow = false;

    const FakeToolSet = {
        createToolSet: () => ({
            AddScriptListener(_expr: string, cb: (value: unknown) => void) {
                if (shouldThrow) throw new Error('expr boom');
                pushed.push(cb);
                cb(2);
                return { id: pushed.length };
            },
            RemoveScriptListener(): void {},
        }),
        destroyToolSet(): void {
            destroyedToolSets += 1;
        },
    };

    const exports: Record<string, any> = {};
    runInNewContext(transpile('assets/script/app/rd/RedDotBinding.ts'), {
        exports,
        console,
        require(name: string) {
            if (name === '../../framework/utils/Toolset') return { ToolSet: FakeToolSet };
            if (name === '../common/RedDot') return {};
            if (name === '../common/RedDotState') return RedDotState;
            throw new Error(`Unexpected RedDotBinding import: ${name}`);
        },
    });

    const calls: Array<[number, number | undefined]> = [];
    const dot = {
        isValid: true,
        setRedDot(count: number, type?: number): void {
            calls.push([count, type]);
        },
    };

    const binding = new exports.RdExprBinding(dot);
    assert.equal(binding.bind('[RDMail]'), true);
    assert.deepEqual(calls.at(-1), [2, RedDotState.RED_DOT_TYPE_ORDINARY]);

    binding.setType(RedDotState.RED_DOT_TYPE_NUMBER);
    assert.deepEqual(calls.at(-1), [2, RedDotState.RED_DOT_TYPE_NUMBER], 'setType 应立即按新形态重写');

    pushed[0]!(5);
    assert.deepEqual(calls.at(-1), [5, RedDotState.RED_DOT_TYPE_NUMBER], '后续推送必须保持 setType 后的形态');

    shouldThrow = true;
    const destroyedBefore = destroyedToolSets;
    assert.throws(() => binding.bind('[BadExpr]'), /expr boom/);
    assert.equal(destroyedToolSets, destroyedBefore + 2, 'unbind 旧实例 + 异常回收新 ToolSet 共释放 2 次');
    assert.equal(binding.bound, false);
    assert.equal(binding.currentExpr, '');
});
