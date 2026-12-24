import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import protobuf from 'protobufjs/light.js';
import { ProtoCoder } from '../assets/script/framework/net/ProtoCoder';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { assetPath } from './helpers/asset-paths';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { REWARD_GEM_DETAIL_INTENT, REWARD_ITEM_DETAIL_INTENT } from '../assets/script/app/common/RewardItemEvents';
import * as ArtPaths from '../assets/script/app/ArtPaths';
import * as BundleCatalog from '../assets/script/core/asset/BundleCatalog';
import * as itemDetailTable from '../assets/script/app/itemdetail/ItemDetailTable';
import * as resTypes from '../assets/script/app/common/ResTypes';
import * as gemReward from '../assets/script/app/common/GemReward';
import { rewardAmountPairLayout } from '../assets/script/app/common/RewardItemAmountLayout';

/**
 * **公共奖励格** `ui/common/RewardItem.prefab` 的判据。
 *
 * 它被领地页三个弹窗（关卡界面 / 玩家关卡 / 宝箱详情）共用 —— 格子只建一份，
 * 宿主拿它当 `VirtualScrollView.itemPrefab` 或直接摆。所以这里的每一条都是「要么全对、要么全错」。
 */
const PREFAB = assetPath('ui/common/RewardItem.prefab');
const CID = '1cf9efGyXZBA61uKwFzx5LJ'; // RewardItemView

type Obj = Record<string, any>;
const objects = JSON.parse(readFileSync(PREFAB, 'utf8')) as Obj[];
const at = (ref: Obj | undefined): Obj | null => (
    ref && typeof ref === 'object' && typeof ref.__id__ === 'number' ? objects[ref.__id__] : null
);
const root = objects[objects[0].data.__id__];
const findNode = (name: string) => objects.find((o) => o?.__type__ === 'cc.Node' && o._name === name);
const tfOf = (node: Obj) => (node._components ?? []).map(at).find((c) => c?.__type__ === 'cc.UITransform');
const labelOf = (node: Obj) => (node._components ?? []).map(at).find((c) => c?.__type__ === 'cc.Label');
const spriteOf = (node: Obj) => (node._components ?? []).map(at).find((c) => c?.__type__ === 'cc.Sprite');

test('公共奖励格：96×96，根节点挂 RewardItemView，四个引用按类型绑齐', () => {
    assert.equal(root._name, 'RewardItem');
    assert.deepEqual(tfOf(root)!._contentSize, { __type__: 'cc.Size', width: 96, height: 96 });
    const comp = objects.find((o) => o?.__type__ === CID);
    assert.ok(comp, '根节点必须挂 RewardItemView');
    const expected: Record<string, string> = {
        frame: 'cc.Sprite',
        icon: 'cc.Sprite',
        num: 'cc.Label',
        rate: 'cc.Label',
    };
    for (const [key, type] of Object.entries(expected)) {
        const target = at(comp![key]);
        assert.ok(target, `${key} 必须绑定`);
        assert.equal(target!.__type__, type, `${key} 应绑定 ${type}`);
    }
});

test('公共奖励格：四个子节点齐全、layer 全是 UI_2D（MCP 存盘最容易掉的就是它）', () => {
    for (const name of ['Frame', 'Icon', 'Num', 'Rate']) {
        const node = findNode(name);
        assert.ok(node, `缺 ${name}`);
        assert.equal(node!._layer, 33554432, `${name} layer 必须 UI_2D`);
    }
    assert.equal(root._layer, 33554432);
    assert.deepEqual(tfOf(findNode('Frame')!)!._contentSize, { __type__: 'cc.Size', width: 96, height: 96 });
    assert.deepEqual(tfOf(findNode('Icon')!)!._contentSize, { __type__: 'cc.Size', width: 76, height: 76 });
});

test('公共奖励格：数量右下白字描边、概率底部（默认隐藏），都用 CLAMP 固定框', () => {
    const num = findNode('Num')!;
    const numLabel = labelOf(num)!;
    assert.equal(numLabel._fontSize, 22);
    assert.equal(numLabel._horizontalAlign, 2, '数量右对齐');
    assert.equal(numLabel._enableOutline, true, '白字要深色描边（压在彩色图标上也看得清）');
    assert.equal(numLabel._overflow, 1, 'CLAMP：框固定、文字不撑开');
    assert.deepEqual(tfOf(num)!._contentSize, { __type__: 'cc.Size', width: 52, height: 26 });

    const rate = findNode('Rate')!;
    const rateLabel = labelOf(rate)!;
    assert.equal(rateLabel._fontSize, 20);
    assert.equal(rateLabel._horizontalAlign, 1, '概率居中');
    assert.equal(rateLabel._overflow, 1);
    assert.equal(rate!._active, false, '概率默认隐藏（只有宝箱详情会打开）');
    assert.deepEqual(tfOf(rate)!._contentSize, { __type__: 'cc.Size', width: 100, height: 20 });
});

function cancelledError(): Error {
    const error = new Error('资源作用域已释放，加载已取消');
    error.name = 'ResourceLoadCancelledError';
    return error;
}

function loadRewardModules(
    overrides: Record<string, unknown> = {},
    sandbox: Record<string, unknown> = {},
    routedLoad: (path: string, type: unknown, done: (error: Error | null, frame: unknown) => void) => void = (_p, _t, done) => done(null, null),
): {
    ViewClass: new () => Record<string, any>;
    art: { releaseRewardItemArt(): void };
} {
    const exports: Record<string, new () => Record<string, any>> = {};
    const code = ts.transpileModule(readFileSync('assets/script/app/common/RewardItemView.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    class Component {}
    class Sprite {}
    class Label {}
    class NodeStub {}
    class UITransformStub {}
    class ColorStub { clone() { return new ColorStub(); } }
    class ComponentController {
        readonly scope = new ResourceScope('reward-item-test');
        readonly resources: { assets: { load: (path: string, _type: unknown, options?: { scope?: ResourceScope }) => Promise<unknown> } };
        constructor(_scopeName: string) {
            this.resources = { assets: { load: (path: string, _type: unknown, options?: { scope?: ResourceScope }) => {
                const scope = options?.scope ?? this.scope;
                if (scope.disposed) return Promise.reject(cancelledError());
                return new Promise((resolve, reject) => {
                    let settled = false;
                    const cancel = scope.defer(() => {
                        if (settled) return;
                        settled = true;
                        reject(cancelledError());
                    });
                    routedLoad(path, _type, (error, frame) => {
                        if (settled) return;
                        settled = true;
                        cancel();
                        if (error) { reject(error); return; }
                        if (frame && typeof frame === 'object' && !scope.disposed) {
                            const target = frame as { addRef?: () => void; decRef?: () => void };
                            target.addRef?.();
                            scope.defer(() => target.decRef?.());
                        }
                        resolve(frame);
                    });
                });
            } } };
        }
        dispose(): void { this.scope.dispose(); }
    }
    const artExports: Record<string, any> = {};
    const artStubs: Record<string, unknown> = {
        '../../core/config/TableNames': {
            ITEM_TABLE: 'item', ROLE_PROPERTY_TABLE: 'roleProperty', CARD_LEVEL_UP_TABLE: 'cardLevelUp',
            EQUIP_TABLE: 'equip',
        },
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async () => [] } } },
        '../itemdetail/ItemDetailArtLoader': { itemQualityFrameRelPath: (quality: number) => `image/common/cu_quality_0${quality}` },
        '../itemdetail/ItemDetailTable': itemDetailTable,
        './GemReward': gemReward,
        './ResTypes': resTypes,
        './SpriteFrameCache': { createSessionSpriteFrameCache: () => ({ load: async () => null, clear() {} }) },
        ...overrides,
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/common/RewardItemArt.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, {
        console,
        exports: artExports,
        require: (request: string) => {
            if (request in artStubs) return artStubs[request];
            throw new Error(`Unexpected RewardItemArt dependency: ${request}`);
        },
    });

    const viewStubs: Record<string, unknown> = {
        '../../framework/event/EventMgr': { EventMgr },
        './RewardItemEvents': { REWARD_ITEM_DETAIL_INTENT, REWARD_GEM_DETAIL_INTENT },
        './RewardItemAmountLayout': { rewardAmountPairLayout },
        '../ArtPaths': ArtPaths,
        './RewardItemArt': artExports,
        '../../framework/controller/ComponentController': { ComponentController },
        ...overrides,
    };
    runInNewContext(code, {
        console,
        ...sandbox,
        exports,
        require: (request: string) => {
            if (viewStubs[request]) return viewStubs[request];
            if (request === 'cc') {
                return {
                    Component, Sprite, Label,
                    Node: NodeStub,
                    UITransform: UITransformStub,
                    Color: ColorStub,
                    HorizontalTextAlignment: { LEFT: 0 },
                    Overflow: { NONE: 0, CLAMP: 1, SHRINK: 2 },
                    SpriteFrame: class SpriteFrame {},
                    Button: { EventType: { CLICK: 'click' } },
                    _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
                };
            }
            throw new Error(`Unexpected RewardItemView dependency: ${request}`);
        },
    });
    return {
        ViewClass: Object.values(exports)[0] as new () => Record<string, any>,
        art: artExports as { releaseRewardItemArt(): void },
    };
}

function loadClass(overrides: Record<string, unknown> = {}, sandbox: Record<string, unknown> = {}): {
    new (): Record<string, any>;
} {
    return loadRewardModules(overrides, sandbox).ViewClass;
}

function createRewardLifecycleFixture(gate?: Promise<void>, overrides: Record<string, unknown> = {}, sandbox: Record<string, unknown> = {}) {
    class Frame {
        refs = 0;
        isValid = true;
        uv: number[] | null = [0, 0, 1, 1];
        addRef(): void { this.refs++; }
        decRef(): void {
            if (--this.refs === 0) { this.isValid = false; this.uv = null; }
        }
    }
    const frames = new Map<string, Frame>();
    const loads: string[] = [];
    const routedLoad = (path: string, _type: unknown, done: (error: Error | null, frame: Frame | null) => void) => {
        loads.push(path);
        const finish = () => {
            let frame = frames.get(path);
            if (!frame?.isValid) { frame = new Frame(); frames.set(path, frame); }
            done(null, frame);
        };
        if (gate) void gate.then(finish);
        else finish();
    };
    const { ViewClass, art } = loadRewardModules(overrides, sandbox, routedLoad);
    const createView = () => {
        const view = new ViewClass();
        Object.assign(view, { isValid: true, node: { active: true, off() {} },
            frame: { spriteFrame: null }, icon: { spriteFrame: null, node: { active: true } },
            num: { string: '' }, rate: { string: '', node: { active: false } } });
        return view;
    };
    return { createView, loads, frames, art };
}

async function flushFrames(): Promise<void> {
    for (let i = 0; i < 16; i++) await Promise.resolve();
}

test('奖励格帧归组件自身作用域持有，外部作用域释放不坏图；销毁释放后重开重新取有效帧', async () => {
    const h = createRewardLifecycleFixture();
    const battle = new ResourceScope('battle');
    const first = h.createView();
    first.render({ resId: 7, amount: 1 });
    await flushFrames();
    const frame = first.frame.spriteFrame as { isValid: boolean; uv: unknown; refs: number; addRef(): void; decRef(): void };
    assert.ok(frame);
    assert.equal(frame.refs, 1, '组件作用域持有 1 份引用');

    // 模拟外部对局同时借用并随后释放
    frame.addRef();
    battle.defer(() => frame.decRef());
    battle.dispose();
    assert.equal(frame.isValid, true, '奖励格仍显示时不能被对局作用域释放成 uv=null');
    assert.equal(frame.refs, 1);

    // 重复 render 命中本格缓存，不反复加引用也不重复加载；另一个格子走自己的作用域
    first.render({ resId: 7, amount: 2 });
    await flushFrames();
    assert.equal(first.frame.spriteFrame, frame);
    assert.equal(frame.refs, 1);
    assert.equal(h.loads.filter((p) => p.endsWith('/spriteFrame')).length, 1);
    const second = h.createView();
    second.render({ resId: 7, amount: 2 });
    await flushFrames();
    assert.equal(second.frame.spriteFrame, frame, '同一张图由引擎资产缓存返回同一帧实例');
    assert.equal(frame.refs, 2, '两个组件作用域各持一份引用');
    assert.equal(h.loads.filter((p) => p.endsWith('/spriteFrame')).length, 2, '每个组件独立加载一次');

    // 组件销毁释放自身作用域；仍有存活组件引用时帧保持有效
    first.onDestroy();
    assert.equal(frame.refs, 1);
    assert.equal(frame.isValid, true);
    second.onDestroy();
    assert.equal(frame.refs, 0, '组件销毁必须释放作用域持有的引用');
    assert.equal(frame.isValid, false);

    // 释放后再次打开重新拿到有效帧
    const third = h.createView();
    third.render({ resId: 7, amount: 1 });
    await flushFrames();
    assert.equal(third.frame.spriteFrame.isValid, true);
    assert.ok(third.frame.spriteFrame.uv);
    assert.notEqual(third.frame.spriteFrame, frame, '重建不能拿到已释放的旧帧');
    third.onDestroy();
});

test('奖励格加载期间销毁（含 Cocos _destruct 置空字段）不再写 Sprite，也不抛错', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = () => resolve(); });
    const h = createRewardLifecycleFixture(gate);
    const view = h.createView();
    view.render({ resId: 7, amount: 1 });
    await flushFrames();
    assert.ok(h.loads.length > 0, '模拟资源加载尚未完成时关闭');
    view.onDestroy();
    destructLikeCocos(view);
    release();
    await flushFrames();
    assert.equal(view.frame, null, '析构后不碰已置空字段，也不抛异常');
    h.art.releaseRewardItemArt();
});

test('存活期间帧加载失败必须告警且不永久缓存失败，下次可重试', async () => {
    const warnings: unknown[][] = [];
    const failure = new Error('Bundle resources doesn\'t contain image/common/cu_quality_01');
    let shouldFail = true;
    const { ViewClass, art } = loadRewardModules(
        {},
        { console: { warn: (...args: unknown[]) => warnings.push(args) } },
        (_path, _type, done) => {
            if (shouldFail) { done(failure, null); return; }
            done(null, { isValid: true, addRef() {}, decRef() {} });
        },
    );
    const view = new ViewClass();
    Object.assign(view, { isValid: true, node: { active: true, off() {} },
        frame: { spriteFrame: null }, icon: { spriteFrame: null, node: { active: true } },
        num: { string: '' }, rate: { string: '', node: { active: false } } });

    view.render({ resId: 7, amount: 1 });
    await flushFrames();
    assert.equal(warnings.length, 1, '加载失败必须出声');
    assert.match(String(warnings[0][0]), /资源加载失败/);
    assert.equal(warnings[0][1], failure);

    shouldFail = false;
    view.render({ resId: 7, amount: 2 });
    await flushFrames();
    assert.ok(view.frame.spriteFrame, '失败不缓存，恢复后下次渲染能成功取到帧');
    view.onDestroy();
    art.releaseRewardItemArt();
});

test('同 resId 复用为不同 quality / iconPath 时，旧异步加载不能覆盖新渲染结果', async () => {
    const pending = new Map<string, Array<() => void>>();
    const { ViewClass, art } = loadRewardModules(
        {
            '../itemdetail/ItemDetailArtLoader': {
                itemQualityFrameRelPath: (q: number) => `image/common/cu_quality_0${q}`,
            },
            '../../framework/ref/RefUtil': {
                RefUtil: { instance: { getRefAllAsync: async (table: string) => {
                    if (table === 'gem') return [{ resId: 1000000, desc: '头盔宝石' }];
                    if (table === 'gemQuality') return [
                        { quality: 1, desc: '白色', icon: '图标_宝石_白色' },
                        { quality: 7, desc: '粉色', icon: '图标_宝石_粉色' },
                    ];
                    return [];
                } } },
            },
        },
        {},
        (path, _type, done) => {
            const list = pending.get(path) ?? [];
            list.push(() => done(null, { path, isValid: true, addRef() {}, decRef() {} }));
            pending.set(path, list);
        },
    );
    const view = new ViewClass();
    Object.assign(view, { isValid: true, node: { active: true, off() {} },
        frame: { spriteFrame: null }, icon: { spriteFrame: null, node: { active: true } },
        num: { string: '' }, rate: { string: '', node: { active: false } } });

    // 先渲染品质 1，未加载完立刻以相同 resId 复用为品质 7
    view.render({ resId: 1000000, amount: 1, quality: 1 });
    await flushFrames();
    view.render({ resId: 1000000, amount: 1, quality: 7 });
    await flushFrames();

    // 先完成品质 7，再让迟到的品质 1 回来
    for (const [path, cbs] of pending) {
        if (path.includes('07') || path.includes('粉色')) cbs.forEach((cb) => cb());
    }
    await flushFrames();
    assert.equal(view.frame.spriteFrame.path, 'image/common/cu_quality_07/spriteFrame');
    assert.equal(view.icon.spriteFrame.path, 'icons/gem/图标_宝石_粉色/spriteFrame');

    for (const [path, cbs] of pending) {
        if (path.includes('01') || path.includes('白色')) cbs.forEach((cb) => cb());
    }
    await flushFrames();
    assert.equal(view.frame.spriteFrame.path, 'image/common/cu_quality_07/spriteFrame', '旧品质帧不得覆写');
    assert.equal(view.icon.spriteFrame.path, 'icons/gem/图标_宝石_粉色/spriteFrame', '旧图标帧不得覆写');
    view.onDestroy();
    art.releaseRewardItemArt();
});

test('首次读表全部失败时不永久锁死空表，下一次渲染自动重试恢复', async () => {
    let failTables = true;
    const requested: number[] = [];
    const { ViewClass, art } = loadRewardModules({
        '../../framework/ref/RefUtil': {
            RefUtil: { instance: { getRefAllAsync: async (table: string) => {
                if (failTables) throw new Error('暂未就绪');
                if (table === 'item') return [{ resId: 16014, quality: 4 }];
                return [];
            } } },
        },
        '../itemdetail/ItemDetailArtLoader': {
            itemQualityFrameRelPath: (q: number) => { requested.push(q); return `image/common/cu_quality_0${q}`; },
        },
    });
    const view = new ViewClass();
    Object.assign(view, { isValid: true, node: { active: true, off() {} },
        frame: { spriteFrame: null }, icon: { spriteFrame: null, node: { active: true } },
        num: { string: '' }, rate: { string: '', node: { active: false } } });

    view.render({ resId: 16014, amount: 1 });
    await flushFrames();
    assert.deepEqual(requested, [1], '首次全失败降级为品质 1');

    failTables = false;
    view.render({ resId: 16014, amount: 2 });
    await flushFrames();
    assert.deepEqual(requested, [1, 4], '恢复后重试读表，正确拿到品质 4');
    view.onDestroy();
    art.releaseRewardItemArt();
});

test('RefUtil 未就绪返回 undefined 时不永久锁死空表，下一次渲染自动重试恢复', async () => {
    let failTables = true;
    const requested: number[] = [];
    const { ViewClass, art } = loadRewardModules({
        '../../framework/ref/RefUtil': {
            RefUtil: { instance: { getRefAllAsync: async (table: string) => {
                if (failTables) return undefined;
                if (table === 'item') return [{ resId: 16014, quality: 4 }];
                return [];
            } } },
        },
        '../itemdetail/ItemDetailArtLoader': {
            itemQualityFrameRelPath: (q: number) => { requested.push(q); return `image/common/cu_quality_0${q}`; },
        },
    });
    const view = new ViewClass();
    Object.assign(view, { isValid: true, node: { active: true, off() {} },
        frame: { spriteFrame: null }, icon: { spriteFrame: null, node: { active: true } },
        num: { string: '' }, rate: { string: '', node: { active: false } } });
    view.render({ resId: 16014, amount: 1 });
    await flushFrames();
    assert.deepEqual(requested, [1], '首次表未就绪降级为品质 1');

    failTables = false;
    view.render({ resId: 16014, amount: 2 });
    await flushFrames();
    assert.deepEqual(requested, [1, 4], '表就绪后重试拿到品质 4');
    view.onDestroy();
    art.releaseRewardItemArt();
});

/**
 * 复刻 `CCObject._destruct`：Cocos 销毁组件时会把所有对象 / 函数字段置成 `null`，
 * 随后才打 `Destroyed` 标记 ⇒ `isValid = false`。
 */
function destructLikeCocos(view: Record<string, unknown>): void {
    for (const key of Object.keys(view)) {
        const value = view[key];
        if (value !== null && (typeof value === 'object' || typeof value === 'function')) view[key] = null;
    }
    view.isValid = false;
}

test('RewardItemView：只喂 {resId, amount} —— 数量/概率同步写，帧由组件自己解析', () => {
    const ViewClass = loadClass();
    const view = new ViewClass();
    const node = () => ({ active: true, setSiblingIndex() {}, off() {} });
    view.node = node();
    view.frame = { spriteFrame: 'stale' };
    view.icon = { spriteFrame: 'stale', node: node() };
    view.num = { string: '' };
    view.rate = { string: '', node: node() };

    // 概率是百分比（70 ⇒ 70%），数量取整；帧先被清掉再异步填（避免回收复用串图）
    view.render({ resId: 16014, amount: 8, ratePercent: 70 });
    assert.equal(view.num.string, '8');
    assert.equal(view.rate.string, '70%');
    assert.equal(view.rate.node.active, true);
    assert.equal(view.frame.spriteFrame, null, '上一趟的帧必须先清掉');
    assert.equal(view.icon.spriteFrame, null);
    assert.equal(view.node.active, true);

    view.render({ resId: 16014, amount: 0 });
    assert.equal(view.num.string, '', '数量 0 不显示');
    assert.equal(view.rate.node.active, false, '不传概率就整行隐藏');

    // 条数由 `setTotalCount` 限死 ⇒ 不再需要「空位 clear」那条路径
});

test('公共奖励格点击派发当前物品意图，复用后不打开旧物品，非法 ID 不派发', () => {
    const View = loadClass();
    const view = new View();
    const listeners = new Map<string, () => void>();
    view.node = { active: true, off() {}, on: (event: string, handler: () => void, owner: object) => listeners.set(event, handler.bind(owner)) };
    view.num = { string: '' };
    view.rate = { string: '', node: { active: false } };
    view.frame = {}; view.icon = {};
    view.applyFrames = async () => {};
    const owner = {};
    const seen: number[] = [];
    EventMgr.instance.on(REWARD_ITEM_DETAIL_INTENT, intent => seen.push(intent.resId), owner);
    try {
        view.onLoad();
        const click = listeners.get('click');
        assert.ok(click);
        click();
        view.render({ resId: 16014, amount: 8 }); click();
        view.render({ resId: 18003, amount: 10 }); click();
        view.render({ resId: -1, amount: 10 }); click();
        assert.deepEqual(seen, [16014, 18003]);
        const button = (root._components ?? []).map(at).find(comp => comp?.__type__ === 'cc.Button');
        assert.ok(button, '公共 prefab 必须挂 Button');
        assert.equal(button._transition, 0);
        assert.equal(button._target, null);
    } finally { EventMgr.instance.offTarget(owner); view.onDestroy(); }
});

test('非宝石奖励的品质覆盖优先于表解析结果（宝箱 / 外部传品质）', async () => {
    const h = createRewardLifecycleFixture(undefined, {
        '../../framework/ref/RefUtil': {
            RefUtil: { instance: { getRefAllAsync: async (table: string) => table === 'item' ? [{ resId: 16014, quality: 1 }] : [] } },
        },
    });
    const view = h.createView();
    view.render({ resId: 16014, amount: 1, quality: 5 });
    await flushFrames();
    assert.ok(h.loads.includes('image/common/cu_quality_05/spriteFrame'));
    assert.ok(!h.loads.includes('image/common/cu_quality_01/spriteFrame'));
    view.onDestroy();
});

test('framePath 覆写优先于表解析品质框（商店按品质传槽位框，不加载默认品质框）', async () => {
    const h = createRewardLifecycleFixture(undefined, {
        '../../framework/ref/RefUtil': {
            RefUtil: { instance: { getRefAllAsync: async (table: string) => table === 'item' ? [{ resId: 16014, quality: 1 }] : [] } },
        },
    });
    const view = h.createView();
    view.render({ resId: 16014, amount: 3, amountText: '×3', framePath: 'image/league/alliance_shop_slot_frame_blue' });
    await flushFrames();
    assert.ok(h.loads.includes('image/league/alliance_shop_slot_frame_blue/spriteFrame'));
    assert.ok(!h.loads.includes('image/common/cu_quality_01/spriteFrame'));
    assert.equal(view.frame.spriteFrame, h.frames.get('image/league/alliance_shop_slot_frame_blue/spriteFrame'));
    assert.equal(view.num.string, '×3');
    view.onDestroy();
});

test('奖励详情由组合根响应，层级覆盖结算、预览不伪造背包数量，销毁后退订', async () => {
    const exports: Record<string, any> = {};
    const opened: Array<Record<string, any>> = [];
    const openedGems: Array<Record<string, any>> = [];
    const code = ts.transpileModule(readFileSync('assets/script/app/bootstrap/ProcedureBootstrap.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(code, { exports, console, require: name => {
        if (name === 'cc') return { Component: class {}, _decorator: { ccclass: () => value => value } };
        if (name.endsWith('/CardRepository')) return { cardRepository: { bindHeroSession() {} } };
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/RewardItemEvents')) return { REWARD_ITEM_DETAIL_INTENT, REWARD_GEM_DETAIL_INTENT };
        if (name.endsWith('/PopupDef')) return { PopupLayer: { System: 1 } };
        if (name.endsWith('/ItemInfoPage')) return { ItemInfoPage: { open: async options => { opened.push(options); } } };
        if (name.endsWith('/RoleGemInfoPopup')) {
            return { RoleGemInfoPopup: { open: async options => { openedGems.push(options); return null; } } };
        }
        if (name.endsWith('/RoleRepositoryPort')) return { createRoleRepositoryPort: () => ({}) };
        if (name.endsWith('/ReconnectRecoveryPresenter')) {
            return { ReconnectRecoveryPresenter: class { present() {} notifyRecovered() {} dispose() {} } };
        }
        if (name.endsWith('/GameNet')) return { GameNet: { instance: { addEvent() {}, removeEvent() {}, configureRecoveryPresenter() {}, configureSessionTeardown() {} } } };
        if (name.endsWith('/LineupPowerWatch')) return { createLineupPowerWatch: () => ({ dispose() {} }) };
        if (name.endsWith('/LineupPowerToast')) return { LineupPowerToast: { show() {} } };
        if (name.endsWith('/ShowRewardLauncher')) return { showRewardQueued() {} };
        if (name.endsWith('/FW')) return { FW: {} };
        return {};
    } });
    const bootstrap = new exports.ProcedureBootstrap();
    bootstrap.configurePresentation();
    try {
        EventMgr.instance.emit(REWARD_ITEM_DETAIL_INTENT, { resId: 16014 });
        EventMgr.instance.emit(REWARD_ITEM_DETAIL_INTENT, { resId: -1 });
        assert.equal(opened.length, 1);
        assert.equal(opened[0].userData.resId, 16014);
        assert.equal(opened[0].userData.number, 0);
        assert.equal(opened[0].layer, 1);
        assert.equal(opened[0].allowMultiple, true);

        // 宝石奖励不走物品详情：gemId 原样进宝石详情，层级同样压在结算页之上。
        EventMgr.instance.emit(REWARD_GEM_DETAIL_INTENT, { gemId: '1006001' });
        EventMgr.instance.emit(REWARD_GEM_DETAIL_INTENT, { gemId: '' });
        EventMgr.instance.emit(REWARD_GEM_DETAIL_INTENT, { gemId: 'abc' });
        assert.equal(openedGems.length, 1);
        assert.equal(openedGems[0].userData.gemId, '1006001');
        assert.equal(openedGems[0].layer, 1);
        assert.equal(openedGems[0].allowMultiple, true);
        assert.equal(opened.length, 1, '宝石意图不能再落到 ItemInfoPage');
    } finally { bootstrap.onDestroy(); }
    EventMgr.instance.emit(REWARD_ITEM_DETAIL_INTENT, { resId: 18003 });
    assert.equal(opened.length, 1);
    EventMgr.instance.emit(REWARD_GEM_DETAIL_INTENT, { gemId: '1006001' });
    assert.equal(openedGems.length, 1);
});

test('通用奖励广播可由真实 ProtoCoder 按消息 ID 解码并识别为广播', async () => {
    const coder = new ProtoCoder();
    await coder.init();
    try {
        const schema = JSON.parse(readFileSync(assetPath('config/protoCompiled.json'), 'utf8'));
        const type = protobuf.Root.fromJSON(schema).lookupType('com.xkhy.tafang.cmd.CmdItemRewardBroMsg');
        const bytes = type.encode({ resType: 1, tlCmdGoods: [{ resId: 16014, number: '8589934593' }] }).finish();
        assert.equal(coder.isBro(283150558), true);
        assert.equal(coder.getRspNameById(283150558), 'CmdItemRewardBroMsg');
        const decoded = coder.decodeDataById(283150558, bytes);
        assert.equal(decoded.resType, 1);
        assert.equal(String(decoded.tlCmdGoods[0].resId), '16014');
        assert.equal(String(decoded.tlCmdGoods[0].number), '8589934593');
        assert.equal(coder.decodeDataById(283150558, type.encode({ resType: 2 }).finish()).tlCmdGoods.length, 0);
    } finally {
        coder.destroy();
    }
});

test('通用奖励广播转交原始奖励明细，缺省列表为空，宿主销毁后退订', () => {
    const exports: Record<string, any> = {};
    const rewards: unknown[] = [];
    const listeners = new Map<string, { owner: object; listener: (msg: unknown) => void }>();
    const net = {
        addEvent(name: string, owner: object, listener: (msg: unknown) => void) {
            listeners.set(name, { owner, listener });
        },
        removeEvent(name: string, owner: object, listener: (msg: unknown) => void) {
            const current = listeners.get(name);
            assert.equal(current?.owner, owner);
            assert.equal(current?.listener, listener);
            listeners.delete(name);
        },
        configureRecoveryPresenter() {},
        configureSessionTeardown() {},
    };
    const code = ts.transpileModule(readFileSync('assets/script/app/bootstrap/ProcedureBootstrap.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(code, { exports, console, require: name => {
        if (name === 'cc') return { Component: class {}, _decorator: { ccclass: () => value => value } };
        if (name.endsWith('/CardRepository')) return { cardRepository: { bindHeroSession() {} } };
        if (name.endsWith('/EventMgr')) return { EventMgr };
        if (name.endsWith('/RewardItemEvents')) return { REWARD_ITEM_DETAIL_INTENT, REWARD_GEM_DETAIL_INTENT };
        if (name.endsWith('/GameNet')) return { GameNet: { instance: net } };
        if (name.endsWith('/ReconnectRecoveryPresenter')) {
            return { ReconnectRecoveryPresenter: class { present() {} notifyRecovered() {} dispose() {} } };
        }
        if (name.endsWith('/LineupPowerWatch')) return { createLineupPowerWatch: () => ({ dispose() {} }) };
        if (name.endsWith('/LineupPowerToast')) return { LineupPowerToast: { show() {} } };
        if (name.endsWith('/ShowRewardLauncher')) return { showRewardQueued() {} };
        if (name.endsWith('/RoleRepositoryPort')) return { createRoleRepositoryPort: () => ({}) };
        if (name.endsWith('/FW')) return { FW: { ShowReward: goods => rewards.push(goods) } };
        return {};
    } });
    const bootstrap = new exports.ProcedureBootstrap();
    bootstrap.configurePresentation();
    try {
        const subscription = listeners.get('CmdItemRewardBroMsg');
        assert.ok(subscription);
        assert.equal(subscription.owner, bootstrap);
        const goods = [{ resId: 16014, number: { low: 8, high: 0, unsigned: true } }];
        subscription.listener({ resType: 1, tlCmdGoods: goods });
        assert.equal(rewards[0], goods, 'uint64 与奖励列表保持原样，交给现有奖励解析链路');
        subscription.listener({ resType: 2, tlCmdGoods: [] });
        subscription.listener({ resType: 3 });
        assert.equal(rewards.length, 3);
        assert.equal(Array.isArray(rewards[1]), true);
        assert.equal((rewards[1] as unknown[]).length, 0);
        assert.equal(Array.isArray(rewards[2]), true);
        assert.equal((rewards[2] as unknown[]).length, 0);
    } finally {
        bootstrap.onDestroy();
    }
    assert.equal(listeners.size, 0);
    bootstrap.configurePresentation();
    assert.equal(listeners.size, 3, '重新装配不会遗留上一宿主的监听');
    bootstrap.onDestroy();
    assert.equal(listeners.size, 0);
});

test('奖励资源详情支持 roleProperty 名称、说明和图标，equip 兜底装备，item 配置优先，未知 ID 保持空态', async () => {
    const exports: Record<string, any> = {};
    const tables = {
        item: [{ resId: 18003, name: '卡牌碎片', desc: '碎片说明', icon: 'icons/item/card', type: 12, quality: 2 }],
        roleProperty: [
            { resId: 7, name: '银币', describe: '通用货币', icon: '图标_铜币', quality: 3, access: [22], useJump: 8 },
            { resId: 18003, name: '不应覆盖物品' },
        ],
        equip: [
            { resId: 401215, name: '护腕', type: 4, equipType: 5, icon: '图标_装备_戒指6', consumeId: 10005, rank: 1, quality: 2, rarity: 1 },
        ],
        itemType: [{ type: 1, name: '普通物品' }, { type: 4, name: '装备' }, { type: 12, name: '武将' }],
        viewtype: [], itemCraft: [],
    };
    const code = ts.transpileModule(readFileSync('assets/script/app/itemdetail/ItemDetailRepository.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, { exports, console, require: name => {
        if (name.endsWith('/RefUtil')) return { RefUtil: { instance: {
            getRefAllAsync: async table => tables[table] ?? [], getRefAsync: async () => null,
        } } };
        if (name.endsWith('/TableRead')) return {
            readRefRowsSafe: async (ref, table) => ref.getRefAllAsync(table) ?? [],
        };
        if (name.endsWith('/TableNames')) return {
            ITEM_TABLE: 'item', ROLE_PROPERTY_TABLE: 'roleProperty', EQUIP_TABLE: 'equip',
        };
        if (name.endsWith('/ResTypes')) return resTypes;
        if (name === './ItemDetailTable') return itemDetailTable;
        return {};
    } });
    const repository = exports.itemDetailRepository;
    const silver = await repository.load(7, 0);
    assert.equal(silver.row.name, '银币');
    assert.equal(silver.row.desc, '通用货币');
    assert.equal(silver.row.quality, 3);
    assert.equal(silver.row.icon, 'icons/resource/图标_铜币/spriteFrame');
    assert.equal(silver.row.useJump, 0, '资源详情不开放物品使用操作');
    assert.equal(silver.typeName, '', 'roleProperty 兜底行没有 type，类型名应为空');
    assert.equal(silver.qualityName, '优秀');
    assert.equal(silver.numberText, '');
    assert.deepEqual(silver.accessRefs, []);
    const card = await repository.load(18003, 0);
    assert.equal(card.row.name, '卡牌碎片');
    assert.equal(card.typeName, '武将');
    assert.equal(card.qualityName, '精良');
    const equip = await repository.load(401215, 0);
    assert.equal(equip.row.name, '护腕');
    assert.equal(equip.row.desc, '');
    assert.equal(equip.row.quality, 2);
    assert.equal(equip.row.icon, 'icons/equip/图标_装备_戒指6');
    assert.equal(equip.typeName, '装备');
    assert.equal(equip.qualityName, '精良');
    assert.deepEqual(equip.accessRefs, []);
    const unknown = await repository.load(1042537, 0);
    assert.equal(unknown.row, null);
    assert.equal(unknown.typeName, '');
    assert.equal(unknown.qualityName, '', '空态不应伪造「普通」品质');
});

test('装备奖励格按 equip 表取品质与图标，item / roleProperty 优先', async () => {
    const requested: number[] = [];
    const h = createRewardLifecycleFixture(undefined, {
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async (table: string) => {
            if (table === 'item') return [{ resId: 16014, quality: 1 }];
            if (table === 'equip') return [
                { resId: 401215, name: '护腕', type: 4, equipType: 5, icon: '图标_装备_戒指6', quality: 2 },
                { resId: 16014, name: '不应覆盖物品', icon: '图标_装备_戒指6', quality: 7 },
            ];
            return [];
        } } } },
        '../itemdetail/ItemDetailArtLoader': {
            itemQualityFrameRelPath: (quality: number) => { requested.push(quality); return `image/common/cu_quality_0${quality}`; },
        },
    });
    const view = h.createView();
    view.render({ resId: 401215, amount: 1 });
    await flushFrames();
    assert.equal(requested[requested.length - 1], 2, '装备底框按 equip.quality 换档');
    assert.ok(h.loads.includes('icons/equip/图标_装备_戒指6/spriteFrame'), '装备图标走 icons/equip');
    const loadsBeforeItem = h.loads.length;
    view.render({ resId: 16014, amount: 1 });
    await flushFrames();
    assert.equal(requested[requested.length - 1], 1, 'item 命中时不被 equip 覆盖');
    assert.ok(!h.loads.slice(loadsBeforeItem).includes('icons/equip/图标_装备_戒指6/spriteFrame'));
    view.onDestroy();
    h.art.releaseRewardItemArt();
});

test('任务详情按当前奖励渲染公共框，复用清理多余格，旧请求和关窗后的结果不能覆盖', async () => {
    const exports: Record<string, any> = {};
    const renders: Array<{ resId: number; amount: number } | null> = Array(8).fill(null);
    const slots = renders.map((_, index) => ({
        node: { active: true, setPosition() {} },
        render(data) { renders[index] = data; },
    }));
    const pending: Array<(snapshot: unknown) => void> = [];
    const code = ts.transpileModule(readFileSync('assets/script/app/maintask/MainTaskDetailPage.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    runInNewContext(code, { exports, console, require: name => {
        if (name === 'cc') return { Button: { EventType: { CLICK: 'click' } },
            _decorator: { ccclass: () => value => value, property: () => () => {} } };
        if (name.endsWith('/PopupBase')) return { PopupBase: class {} };
        if (name.endsWith('/GuideEvents')) return { reportGuideComplete() {} };
        return {};
    } });
    const page = new exports.MainTaskDetailPage();
    page.node = { isValid: true }; page.isValid = true; page.isPopupOpen = true;
    page.taskTitle = { string: '' }; page.closeButton = { on() {} }; page.btnGo = { on() {} };
    page.rewardList = { children: slots.map(slot => ({ getComponent: () => slot })) };
    page.setRepository({ loadFirst: () => new Promise(resolve => pending.push(resolve)) });
    page.onInit();
    const first = page.refresh();
    const latest = page.refresh();
    pending[1]({ configured: true, detailTitle: '新任务', rewards: [{ resId: 7, number: 10 }, { resId: 18003, number: 2 }] });
    await latest;
    assert.equal(renders[0].resId, 7); assert.equal(renders[0].amount, 10);
    assert.equal(renders[1].resId, 18003);
    assert.equal(slots[2].node.active, false);
    pending[0]({ configured: true, detailTitle: '旧任务', rewards: [] }); await first;
    assert.equal(page.taskTitle.string, '新任务');
    const reused = page.refresh();
    pending[2]({ configured: true, detailTitle: '另一任务', rewards: [{ resId: 10, number: 3 }] }); await reused;
    assert.equal(renders[0].resId, 10); assert.equal(slots[1].node.active, false);
    const closed = page.refresh(); page.isPopupOpen = false; page.onClose();
    pending[3]({ configured: true, detailTitle: '迟到任务', rewards: [] }); await closed;
    assert.equal(page.taskTitle.string, '另一任务');
});

test('公共奖励格：品质框路径必须走统一前缀入口（`ItemDetailArtLoader`）', () => {
    const src = readFileSync('assets/script/app/common/RewardItemArt.ts', 'utf8');
    // 2026-10-28 真机踩过：漏了前缀 ⇒ 图标正常、品质框整片空白（不报错）
    assert.match(src, /itemQualityFrameRelPath\(/, '品质框路径必须走 ItemDetailArtLoader 的统一入口');
});

/**
 * 卡牌道具（碎片 / 民兵 / 金矿）的 `item.quality` 是**卡牌品阶**（1..4），
 * 而 `cu_quality_0N` 是**道具品质 8 档**（1 灰 / 2 绿 / 3 蓝 / 4 紫 / 5 金）。
 * 2026-11-23 用户口径：「卡牌碎片的底框颜色没有对应上卡牌的品阶，绿蓝紫金」+「民兵/金矿也跟普通卡一样显绿框」。
 */
test('卡牌道具底框按卡牌品阶取（绿/蓝/紫/金），普通材料仍按道具品质', async () => {
    const requested: number[] = [];
    const rows: Record<string, unknown[]> = {
        roleProperty: [],
        item: [
            { resId: 18001, name: '民兵', quality: 1 },
            { resId: 18002, name: '金矿', quality: 1 },
            { resId: 18003, name: '豌豆游侠碎片', quality: 1 },
            { resId: 18009, name: '吞噬大嘴花碎片', quality: 4 },
            { resId: 18022, name: '三叶小丑碎片', quality: 2 },
            //  升星材料，quality 5 是道具品质档（金），不在卡牌口径里。
            { resId: 18000, name: '英雄·通用', quality: 5 },
            //  脏数据/特殊卡：品阶填到 5、7 也只能是金，不许串到 06 红 / 07 蓝紫。
            { resId: 18004, name: '巨力坚果碎片', quality: 5 },
            { resId: 18005, name: '火焰树妖碎片', quality: 7 },
            { resId: 16014, name: '强化石', quality: 1 },
        ],
        //  只有「可升级卡牌的碎片」在表里；民兵/金矿没有升级曲线，靠 `BASE_CARD_ITEM_IDS` 认。
        cardLevelUp: [
            { id: 68001, costCardID: 18003 },
            { id: 68002, costCardID: 18004 },
            { id: 68003, costCardID: 18005 },
            { id: 68007, costCardID: 18009 },
            { id: 68020, costCardID: 18022 },
        ],
    };
    const ViewClass = loadClass({
        '../../framework/ref/RefUtil': {
            RefUtil: { instance: { getRefAllAsync: async (table: string) => rows[table] ?? [] } },
        },
        '../itemdetail/ItemDetailArtLoader': {
            itemQualityFrameRelPath: (quality: number) => {
                requested.push(quality);
                return `image/common/cu_quality_0${quality}`;
            },
        },
    });
    const cases: ReadonlyArray<readonly [number, number]> = [
        [18003, 2], // 普通卡碎片：品阶 1 → 02 绿
        [18022, 3], // 稀有卡碎片：品阶 2 → 03 蓝
        [18009, 5], // 传说卡碎片：品阶 4 → 05 金（不是 04 紫）
        [18004, 5], // 品阶 5（脏数据）：封顶在 05 金，不许变 06 红
        [18005, 5], // 品阶 7：同样封顶在 05 金
        [18001, 2], // 民兵：基础卡，同样显绿框
        [18002, 2], // 金矿：基础卡，同样显绿框
        [18000, 5], // 英雄·通用：升星材料，quality 5 原样（不抬成 06 红）
        [16014, 1], // 普通材料保持 01
    ];
    for (const [resId, expected] of cases) {
        const view = new ViewClass();
        Object.assign(view, {
            isValid: true, node: { active: true, off() {} },
            frame: { spriteFrame: null }, icon: { spriteFrame: null, node: { active: true } },
            num: { string: '' }, rate: { string: '', node: { active: false } },
        });
        view.render({ resId, amount: 1 });
        await flushFrames();
        assert.equal(requested[requested.length - 1], expected, `resId=${resId} 的底框档位`);
        view.onDestroy();
    }
});

test('奖励格读不到 cardLevelUp 时不炸，底框退回道具品质口径', async () => {
    const requested: number[] = [];
    const ViewClass = loadClass({
        '../../framework/ref/RefUtil': {
            RefUtil: { instance: { getRefAllAsync: async (table: string) => {
                if (table === 'cardLevelUp') throw new Error('表缺失');
                if (table === 'item') return [{ resId: 18009, quality: 4 }];
                return [];
            } } },
        },
        '../itemdetail/ItemDetailArtLoader': {
            itemQualityFrameRelPath: (quality: number) => { requested.push(quality); return `image/common/cu_quality_0${quality}`; },
        },
    });
    const view = new ViewClass();
    Object.assign(view, {
        isValid: true, node: { active: true, off() {} },
        frame: { spriteFrame: null }, icon: { spriteFrame: null, node: { active: true } },
        num: { string: '' }, rate: { string: '', node: { active: false } },
    });
    view.render({ resId: 18009, amount: 1 });
    await flushFrames();
    assert.equal(requested[0], 4, '缺表只降级配色，不能让奖励格空着');
    view.onDestroy();
});

test('公共奖励格按组件作用域持有帧，会话退出清空会话美术缓存', () => {
    const viewSrc = readFileSync('assets/script/app/common/RewardItemView.ts', 'utf8');
    assert.match(viewSrc, /new ComponentController\('ui:reward-item'\)/);
    assert.match(viewSrc, /this\.controller\.resources\.assets/);
    assert.match(viewSrc, /assets\.load\(spriteFramePathOf\(path\), SpriteFrame, \{ scope: this\.resourceScope \}\)/);
    assert.doesNotMatch(viewSrc, /static assets|useAssets/);
    const sessionSrc = readFileSync('assets/script/app/session/AppSessionAssetService.ts', 'utf8');
    assert.match(sessionSrc, /scope\.defer\(this\.options\.releaseSessionArt\)/);
    assert.match(sessionSrc, /this\.options\.bindSessionArt\?\.\(this\.assets, scope\)/);
    assert.doesNotMatch(sessionSrc, /RewardItemArt|CardLineupIcons|RedDotArt/);
    const bootstrap = readFileSync('assets/script/app/bootstrap/ProcedureBootstrap.ts', 'utf8');
    assert.match(bootstrap, /bindSessionArt:/);
    assert.match(bootstrap, /releaseRewardItemArt\(\)/);
    assert.doesNotMatch(bootstrap, /RewardItemView/);
});

test('公共奖励格美术缓存经会话绑定加载，失败自动告警不静默吞掉', () => {
    const artSrc = readFileSync('assets/script/app/common/RewardItemArt.ts', 'utf8');
    assert.match(artSrc, /createSessionSpriteFrameCache\('RewardItemView'\)/);
    assert.doesNotMatch(artSrc, /\)\s*,\s*\(\)\s*=>\s*null\s*\)/);
});

/**
 * 宝石奖励：服务端奖池/合成返回的 `CmdGoods.resId` 是**宝石实例 id**（gemId），
 * 两张道具表（`item` / `roleProperty`）都查不到 —— 不接 `gem` + `gemQuality` 就是
 * 「品质 1 灰框 + 没有图标」，也就是截图里那 10 个空格子。
 */
test('宝石奖励：gemId 不带 quality 也能按末四位推品质，并从 gemQuality 取图标', async () => {
    const requested: number[] = [];
    const h = createRewardLifecycleFixture(undefined, {
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async (table: string) => {
            if (table === 'gem') return [{ resId: 1000000, desc: '头盔宝石' }];
            if (table === 'gemQuality') return [
                { quality: 1, desc: '白色', icon: '图标_宝石_白色' },
                { quality: 5, desc: '橙色', icon: '图标_宝石_橙色' },
                { quality: 7, desc: '粉色', icon: '图标_宝石_粉色' },
            ];
            return [];
        } } } },
        '../itemdetail/ItemDetailArtLoader': {
            itemQualityFrameRelPath: (quality: number) => { requested.push(quality); return `image/common/cu_quality_0${quality}`; },
        },
    });
    const view = h.createView();
    // gemId = 部位 1000000 × 10000 前段 + attrId 6001 ⇒ 品质 7（粉色）
    view.render({ resId: 1006001, amount: 1 });
    await flushFrames();
    assert.deepEqual(requested, [7], '宝石底框必须按品质换档，不能再统一灰框');
    assert.ok(h.loads.includes('icons/gem/图标_宝石_粉色/spriteFrame'), '图标必须走 gemQuality.icon（icons/gem）');
    assert.equal(view.icon.node.active, true);
    view.onDestroy();
    h.art.releaseRewardItemArt();
});

test('宝石奖励：CmdGoods.quality 优先于末四位推导，resId 只给部位也认', async () => {
    const requested: number[] = [];
    const h = createRewardLifecycleFixture(undefined, {
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async (table: string) => {
            if (table === 'gem') return [{ resId: 1000000, desc: '头盔宝石' }];
            if (table === 'gemQuality') return [
                { quality: 1, desc: '白色', icon: '图标_宝石_白色' },
                { quality: 5, desc: '橙色', icon: '图标_宝石_橙色' },
            ];
            return [];
        } } } },
        '../itemdetail/ItemDetailArtLoader': {
            itemQualityFrameRelPath: (quality: number) => { requested.push(quality); return `image/common/cu_quality_0${quality}`; },
        },
    });
    const view = h.createView();
    // 部位 resId + 服务端品质：宝石的 quality 不在表里，必须吃 payload
    view.render({ resId: 1000000, amount: 1, quality: 5 });
    await flushFrames();
    assert.deepEqual(requested, [5]);
    assert.ok(h.loads.includes('icons/gem/图标_宝石_橙色/spriteFrame'));
    // 宿主已解析好的 iconPath 直通（「获得奖励」弹窗就是这条路径）
    view.render({ resId: 1000002, amount: 1, quality: 5, iconPath: 'icons/gem/图标_宝石_橙色' });
    await flushFrames();
    assert.equal(h.loads.filter((path) => path === 'icons/gem/图标_宝石_橙色/spriteFrame').length >= 1, true);
    view.onDestroy();
    h.art.releaseRewardItemArt();
});

test('宝石奖励格点击派发宝石详情意图，复用成道具后回到物品详情', async () => {
    const h = createRewardLifecycleFixture(undefined, {
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async (table: string) => {
            if (table === 'gem') return [{ resId: 1000000, desc: '头盔宝石' }];
            if (table === 'gemQuality') return [{ quality: 7, desc: '粉色', icon: '图标_宝石_粉色' }];
            return [];
        } } } },
    });
    const view = h.createView();
    const listeners = new Map<string, () => void>();
    view.node = {
        active: true,
        off() {},
        on: (event: string, handler: () => void, owner: object) => listeners.set(event, handler.bind(owner)),
    };
    const owner = {};
    const gems: string[] = [];
    const items: number[] = [];
    EventMgr.instance.on(REWARD_GEM_DETAIL_INTENT, intent => gems.push(intent.gemId), owner);
    EventMgr.instance.on(REWARD_ITEM_DETAIL_INTENT, intent => items.push(intent.resId), owner);
    try {
        view.onLoad();
        const click = listeners.get('click');
        assert.ok(click);

        // 宝石格：resId 是 gemId，不能落到「未知物品」的物品详情。
        view.render({ resId: 1006001, amount: 1 });
        await flushFrames();
        click();
        assert.deepEqual(gems, ['1006001']);
        assert.deepEqual(items, []);

        // 同一格复用成普通道具后，意图跟着切回物品详情。
        view.render({ resId: 16014, amount: 1 });
        await flushFrames();
        click();
        assert.deepEqual(items, [16014]);
        assert.deepEqual(gems, ['1006001']);
    } finally {
        EventMgr.instance.offTarget(owner);
        view.onDestroy();
    }
});
