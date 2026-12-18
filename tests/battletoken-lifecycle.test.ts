import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as qualityArt from '../assets/script/app/common/QualityFrameArt';
import * as table from '../assets/script/app/battletoken/BattleTokenTable';
import { BT_TEXTS } from '../assets/script/app/battletoken/BattleTokenTexts';
import { NetRequestStatus } from '../assets/script/app/net/RequestGuard';

import { startOfferController } from './helpers/offer-controller';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import * as offers from '../assets/script/app/main/OfferEvents';
import type { OfferPorts } from '../assets/script/app/main/OfferController';

const repositories = new WeakMap<object, OfferPorts['battle']>();
function battlePort(host?: object) {
    const port = host && repositories.get(host);
    if (!port) throw new Error('缺少战令请求宿主');
    return port;
}
const controller = startOfferController({
    battle: {
        openPlan: (id, channel, owner) => battlePort(owner).openPlan(id, channel, owner),
        takeReward: (type, id, level, owner) => battlePort(owner).takeReward(type, id, level, owner),
    },
});
test.after(() => controller.dispose());

const { BT_TYPE_SIGN_IN: sign, BT_TYPE_LEVEL_FUND: fund } = table;
const plans = table.parsePlanRows(JSON.parse(readFileSync('assets/remoteRef/battleTokenPlan.json', 'utf8')));
const source = ts.transpileModule(readFileSync('assets/script/app/battletoken/BattleTokenPage.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
}).outputText;

function pending() {
    let finish: () => void;
    const promise = new Promise<void>(resolve => { finish = resolve; });
    return { promise, finish: () => finish() };
}

const tick = () => new Promise(resolve => setImmediate(resolve));

interface Page {
    _loadAndShow(type: number): Promise<void>;
    _rowContext: { plans: table.IPlanRow[]; rows: { source: number }[]; frameOf(quality: number): unknown; onTake(order: number, index: number, id: number): void };
    _frames: Map<string, unknown>;
    onClose(): void;
    onOfferOutput(output: offers.OfferOutput): void;
}

interface FixtureOptions {
    snapshot?: unknown;
    load?: () => Promise<unknown>;
    stateOf?: (snapshot: unknown, type: number) => unknown;
    preloadRowFrames?: () => Promise<void>;
}

function fixture(options: FixtureOptions = {}) {
    const orders: number[][] = [], claims: number[][] = [], headers: number[] = [], tips: string[] = [], scrolls: number[][] = [];
    const frames: ReturnType<typeof pending>[] = [];
    const order = pending();
    let loads = 0;
    const repo = {
        stateOf: options.stateOf ?? (() => ({ planStates: new Map(), level: 1 })),
        maxLevelOf: () => 1,
        levelUpCostOf: () => 1,
        rowsOf: (_: unknown, type: number) => [{ index: 0, source: type }],
        payRmbOf: (_: unknown, rmb: number) => rmb,
        battleTokenRepository: {
            load() {
                loads++;
                return options.load ? options.load() : Promise.resolve({ plans });
            },
            async openPlan(id: number, channel: number) {
                orders.push([id, channel]);
                await order.promise;
                return NetRequestStatus.Ok;
            },
            async takeReward(type: number, id: number) {
                claims.push([type, id]);
                await order.promise;
                return NetRequestStatus.Ok;
            },
        },
        BattleTokenExtraResult: { Rejected: 'rejected' },
    };
    const exports: Record<string, new () => Page> = {};
    runInNewContext(source, {
        exports,
        console,
        require(name: string) {
            if (name.endsWith('/EventMgr')) return { EventMgr };
            if (name.endsWith('/OfferEvents')) return offers;
            if (name === 'cc') return { _decorator: { ccclass: () => (v: unknown) => v, property: () => () => {} } };
            if (name.endsWith('PopupBase')) return { PopupBase: class {} };
            if (name.endsWith('BattleTokenTable')) return table;
            if (name.endsWith('BattleTokenRepository')) return repo;
            if (name.endsWith('BattleTokenTexts')) return { BT_TEXTS, btMoneyText: String };
            if (name.endsWith('QualityFrameArt')) return qualityArt;
            if (name.endsWith('RequestGuard')) return { NetRequestStatus };
            if (name.endsWith('FW')) return { FW: { showTip(message: string) { tips.push(message); } } };
            return {};
        },
    });
    let click: (() => void) | null = null;
    let frameCount = 0;
    const page = Object.assign(new exports.BattleTokenPage(), {
        _snapshot: 'snapshot' in options ? options.snapshot : { plans },
        _applyHead(type: number) { headers.push(type); },
        _applyCountdown() {},
        _applyHeadExp() {},
        _preloadCommonFrames() {},
        list2: { node: {}, refreshList() {}, scrollToIndex(index: number, animated: boolean) { scrolls.push([index, animated ? 1 : 0]); } },
        list3: { node: {}, refreshList() {}, scrollToIndex(index: number, animated: boolean) { scrolls.push([index, animated ? 1 : 0]); } },
        _preloadRowFrames() {
            if (options.preloadRowFrames) return ++frameCount === 1 ? Promise.resolve() : options.preloadRowFrames();
            const gate = pending();
            frames.push(gate);
            return gate.promise;
        },
        plan2Btn: {
            node: { setSiblingIndex() {} }, button: { interactable: true },
            render() {}, bindBuy(fn: (() => void) | null) { click = fn; },
        },
    });
    repositories.set(controller, repo.battleTokenRepository);
    EventMgr.instance.on(offers.OfferEvent.Output, page.onOfferOutput, page);
    return { page, frames, headers, orders, claims, tips, scrolls, loads: () => loads, order, buy: () => click?.(), hasBuy: () => click !== null };
}

test('战令先选七日后选基金，旧图标迟到时页头、列表和购买参数保持同一页', async () => {
    const h = fixture();
    const first = h.page._loadAndShow(sign);
    const last = h.page._loadAndShow(fund);
    h.frames[1].finish();
    await last;
    h.frames[0].finish();
    await first;
    assert.ok(h.scrolls.length > 0 && h.scrolls.every(s => s[1] === 0));
    h.buy();
    h.buy();
    assert.deepEqual(h.orders, [[7, 16]]);
    assert.equal(h.headers.at(-1), fund);
    assert.equal(h.page._rowContext.plans[1].type, fund);
    assert.equal(h.page._rowContext.rows[0].source, fund);
    h.page.onClose();
    h.order.finish();
    await tick();
    assert.equal(h.loads(), 0, '关闭后购买回包不再刷新页面');
});

test('战令切换期间无法提交旧购买和领取，关页使后到资源失效', async () => {
    const h = fixture();
    const first = h.page._loadAndShow(sign);
    h.frames[0].finish();
    await first;
    const previous = h.page._rowContext;
    const last = h.page._loadAndShow(fund);
    h.buy();
    previous.onTake(2, 0, 5);
    h.page.onClose();
    h.frames[1].finish();
    await last;
    h.buy();
    assert.deepEqual(h.orders, []);
    assert.deepEqual(h.claims, []);
    assert.deepEqual(h.headers, [sign]);
});

test('战令正常领取使用已显示页，关页后旧领取响应不重载', async () => {
    const h = fixture();
    const first = h.page._loadAndShow(sign);
    h.frames[0].finish();
    await first;
    h.page._rowContext.onTake(2, 0, 5);
    assert.deepEqual(h.claims, [[sign, 5]]);
    h.page.onClose();
    h.order.finish();
    await tick();
    assert.equal(h.loads(), 0);
});

test('写请求在途时仍可切换页签并渲染新页', async () => {
    const h = fixture();
    const first = h.page._loadAndShow(sign);
    h.frames[0].finish();
    await first;
    h.buy();
    assert.deepEqual(h.orders, [[5, 15]]);
    const switching = h.page._loadAndShow(fund);
    h.frames[1].finish();
    await switching;
    assert.equal(h.headers.at(-1), fund);
    assert.equal(h.page._rowContext.rows[0].source, fund);
    h.page.onClose();
    h.order.finish();
    await tick();
});

test('写请求失败按结果提示，成功不提示', () => {
    const h = fixture();
    const page = h.page as unknown as { _showResultTip(result: unknown): void };
    const rejected = 'rejected';
    page._showResultTip(NetRequestStatus.Ok);
    assert.deepEqual(h.tips, []);
    page._showResultTip(rejected);
    page._showResultTip(NetRequestStatus.Offline);
    page._showResultTip(NetRequestStatus.Failed);
    assert.deepEqual(h.tips, [BT_TEXTS.alreadyOpen, BT_TEXTS.offlineTip, BT_TEXTS.failedTip]);
});

test('已开通档位按钮禁用且不绑定购买', async () => {
    const fundPlans = table.plansOfType(plans, fund);
    const opened = new Map([[fundPlans[1].resId, { open: true, takenLevels: null }]]);
    const h = fixture({ stateOf: () => ({ planStates: opened, level: 1 }) });
    const loading = h.page._loadAndShow(fund);
    h.frames[0].finish();
    await loading;
    assert.equal(h.hasBuy(), false);
    assert.equal((h.page as unknown as { plan2Btn: { button: { interactable: boolean } } }).plan2Btn.button.interactable, false);
    assert.deepEqual(h.orders, []);
});

test('关页重开使旧写请求回包失效，不提示也不重载', async () => {
    const h = fixture();
    const first = h.page._loadAndShow(sign);
    h.frames[0].finish();
    await first;
    h.buy();
    h.page.onClose();
    const reopen = (h.page as unknown as { onOpen(): Promise<void> }).onOpen();
    await tick();
    h.frames.at(-1)!.finish();
    await reopen;
    const loadsAfterOpen = h.loads();
    h.order.finish();
    await tick();
    await tick();
    assert.deepEqual(h.tips, []);
    assert.equal(h.loads(), loadsAfterOpen);
});

test('加载失败提示并不抛出，已有快照时恢复页面按钮', async () => {
    const empty = fixture({ snapshot: null, load: () => Promise.reject(new Error('load failed')) });
    await empty.page._loadAndShow(fund);
    assert.deepEqual(empty.tips, [BT_TEXTS.failedTip]);

    const h = fixture({ preloadRowFrames: () => Promise.reject(new Error('frame failed')) });
    const first = h.page._loadAndShow(sign);
    await first;
    await h.page._loadAndShow(fund);
    assert.equal(h.tips.at(-1), BT_TEXTS.failedTip);
    assert.equal(h.headers.at(-1), sign);
    assert.equal(h.hasBuy(), true);
});

test('品质框按完整路径命中已加载帧，缺帧时清空 Sprite', async () => {
    const h = fixture();
    const loading = h.page._loadAndShow(sign);
    h.frames[0].finish();
    await loading;
    const frame = { name: 'frame' };
    h.page._frames.set(qualityArt.qualityFramePath(1), frame);
    assert.equal(h.page._rowContext.frameOf(1), frame);
    const sprite = { spriteFrame: frame };
    const page = h.page as unknown as { _setFrame(sprite: unknown, path: string | null): void };
    page._setFrame(sprite, qualityArt.qualityFramePath(1));
    assert.equal(sprite.spriteFrame, frame);
    page._setFrame(sprite, null);
    assert.equal(sprite.spriteFrame, null);
});

test('同一路径预加载复用进行中请求，作用域失效后不回写缓存', async () => {
    const h = fixture();
    let calls = 0;
    let resolveLoad: (frame: unknown) => void;
    const page = h.page as unknown as {
        _frames: Map<string, unknown>;
        _pendingFrames: Map<string, unknown>;
        resourceScope: { disposed: boolean };
        assets: { load(): Promise<unknown> };
        _loadFrame(path: string): Promise<unknown>;
    };
    page.resourceScope = { disposed: false };
    page.assets = { load: () => { calls++; return new Promise(resolve => { resolveLoad = resolve; }); } };
    const a = page._loadFrame('quality/frame');
    const b = page._loadFrame('quality/frame');
    assert.equal(calls, 1);
    resolveLoad('frame');
    assert.equal(await a, 'frame');
    assert.equal(await b, 'frame');
    assert.equal(page._frames.get('quality/frame'), 'frame');
    assert.equal(page._pendingFrames.has('quality/frame'), false);

    const stale = { disposed: false };
    let resolveStale: (frame: unknown) => void;
    page.resourceScope = stale;
    page.assets = { load: () => new Promise(resolve => { resolveStale = resolve; }) };
    const c = page._loadFrame('quality/stale');
    page.resourceScope = { disposed: false };
    resolveStale('old');
    assert.equal(await c, null);
    assert.equal(page._frames.has('quality/stale'), false);
});
