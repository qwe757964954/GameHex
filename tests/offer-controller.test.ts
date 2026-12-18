import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';
import { startOfferController } from './helpers/offer-controller';
import { createControllerContext } from './helpers/controller-context';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { OfferController, type OfferPorts } from '../assets/script/app/main/OfferController';
import { OfferAction, OfferEvent, OfferState, submitOffer, type OfferOutput } from '../assets/script/app/main/OfferEvents';
import { NetRequestStatus } from '../assets/script/core/types/NetResult';

function harness(t: import('node:test').TestContext, buyGift?: OfferPorts['gift']['buyGift']) {
    const calls: unknown[][] = [];
    const outputs: OfferOutput[] = [];
    const record = async (...args: unknown[]) => { calls.push(args); return NetRequestStatus.Ok; };
    const owner = {};
    const controller = new OfferController(createControllerContext(), {
        battle: { openPlan: record, takeReward: record },
        first: { buy: record, claim: record },
        month: { buy: record, claim: record, listen() {}, unlisten() {} },
        gift: { buyGift: buyGift ?? record },
        total: { claim: record },
        daily: { claimAcc: async (...args) => record('acc', ...args), claimDay: async (...args) => record('day', ...args) },
    });
    controller.start();
    EventMgr.instance.on(OfferEvent.Output, (output: OfferOutput) => outputs.push(output), owner);
    t.after(() => { controller.dispose(); EventMgr.instance.offTarget(owner); });
    return { controller, owner, outputs, calls };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
test('购买领取按真实宿主去重，关闭后重新打开的请求不被旧响应解锁', async t => {
    const replies: Array<(value: NetRequestStatus) => void> = [];
    const { owner, outputs } = harness(t, () => new Promise(resolve => replies.push(resolve)));
    const buy = () => submitOffer(owner, { kind: OfferAction.Gift, id: 15 });
    buy(); buy();
    assert.equal(replies.length, 1);
    EventMgr.instance.emit(OfferEvent.Close, owner);
    buy();
    replies[0](NetRequestStatus.Ok);
    await flush();
    buy();
    assert.equal(replies.length, 2);
    replies[1](NetRequestStatus.Offline);
    await flush();
    assert.deepEqual(outputs.map(x => x.status), [OfferState.Started, OfferState.Started, NetRequestStatus.Offline]);
});

test('礼包累计和单日、首充档位与渠道、战令参数都携带控制器宿主，结果仍归属发起页面', async t => {
    const { controller, owner, calls } = harness(t);
    for (const action of [
        { kind: OfferAction.Daily, round: 2, day: 3, isAcc: true },
        { kind: OfferAction.Daily, round: 1, day: 4, isAcc: false },
        { kind: OfferAction.Total, activityId: 11, rechargeProcess: 5 },
        { kind: OfferAction.First, id: 3, rmb: 78, now: 10, state: undefined },
        { kind: OfferAction.BattleBuy, resId: 7, payChannelId: 16 },
        { kind: OfferAction.BattleClaim, type: 3, resId: 7, level: 5 },
    ] as const) {
        submitOffer(owner, action);
        await flush();
    }
    assert.deepEqual(calls, [['acc', 2, 3, controller], ['day', 1, 4, controller], [11, 5, controller],
        [78, controller], [7, 16, controller], [3, 7, 5, controller]]);
    for (const call of calls) assert.equal(call.at(-1), controller);
});

test('月卡先领后买，缺少活动不提交领取，开单完成不冒充发货', async t => {
    const { controller, calls, outputs, owner } = harness(t);
    const purchase = { kind: OfferAction.MonthBuy, type: 1, payId: 19, hasDayReward: true, endTimeMs: Date.now() + 100000 } as const;
    submitOffer(owner, { ...purchase, claimedToday: false });
    submitOffer(owner, { kind: OfferAction.MonthClaim, activityResId: 0 });
    assert.deepEqual(calls, []);
    assert.deepEqual(outputs.map(x => x.status), [OfferState.TakeDailyFirst, OfferState.Invalid]);
    submitOffer(owner, { ...purchase, claimedToday: true });
    await flush();
    submitOffer(owner, { kind: OfferAction.MonthClaim, activityResId: 41005 });
    await flush();
    assert.deepEqual(calls, [[1, 19, controller], [41005, controller]]);
});

test('仓库抛错可重试，退出后不再分发旧结果', async t => {
    const { owner, controller, outputs } = harness(t, async () => { throw new Error('offline'); });
    const buy = () => submitOffer(owner, { kind: OfferAction.Gift, id: 15 });
    buy();
    await flush();
    buy();
    controller.dispose();
    await flush();
    assert.deepEqual(outputs.map(x => x.status), [OfferState.Started, NetRequestStatus.Failed, OfferState.Started]);
});

test('首充已激活按档位和可领取天数请求，已领取状态不重复请求', async t => {
    const { controller, owner, calls, outputs } = harness(t);
    const now = Date.now();
    const state = { id: 3, active: true, activeTime: now, taken: [] };
    const action = { kind: OfferAction.First, id: 3, rmb: 78, now, state } as const;
    submitOffer(owner, action);
    await flush();
    submitOffer(owner, { ...action, state: { ...state, taken: [1] } });
    assert.deepEqual(calls, [[3, 1, controller]]);
    assert.equal(outputs.at(-1)?.status, OfferState.Taken);
});

test('主城购买和领取页面经意图提交，禁止直接调用写接口', () => {
    const writes = new Set(['buy', 'buyGift', 'openPlan', 'pay', 'claim', 'claimDay', 'claimAcc', 'takeReward']);
    const analyze = (file: string) => {
        const source = ts.createSourceFile(file + '.ts', readFileSync('assets/script/app/' + file + '.ts', 'utf8'), ts.ScriptTarget.Latest);
        let submitted = false;
        const foundWrites: string[] = [];
        function visit(node: ts.Node): void {
            if (ts.isCallExpression(node)) {
                const callee = node.expression;
                if (ts.isIdentifier(callee) && callee.text === 'submitOffer') submitted = true;
                if (ts.isPropertyAccessExpression(callee) && writes.has(callee.name.text)) foundWrites.push(callee.getText(source));
            }
            ts.forEachChild(node, visit);
        }
        visit(source);
        return { submitted, foundWrites };
    };
    for (const file of ['battletoken/BattleTokenPage', 'firstRecharge/FirstRechargePage', 'gift/GiftPage']) {
        const result = analyze(file);
        assert.deepEqual(result.foundWrites, [], file);
        assert.ok(result.submitted, file);
    }
    const monthPage = analyze('monthcard/MonthCardGiftPage');
    assert.deepEqual(monthPage.foundWrites, [], 'monthcard/MonthCardGiftPage');
    const monthIntent = ts.createSourceFile('MonthCardGiftController.ts',
        readFileSync('assets/script/app/monthcard/MonthCardGiftController.ts', 'utf8'), ts.ScriptTarget.Latest);
    let monthSubmitted = false;
    function visitMonth(node: ts.Node): void {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'submitOffer') monthSubmitted = true;
        ts.forEachChild(node, visitMonth);
    }
    visitMonth(monthIntent);
    assert.ok(monthSubmitted, 'monthcard/MonthCardGiftController');
});

test('月卡只消费本次打开的发货广播，重新打开与退出都释放原订阅', t => {
    const owner = {};
    const callbacks: Array<(goods: CmdGoods[]) => void> = [];
    const removed: object[] = [];
    const deliveries: object[] = [];
    const controller = startOfferController({ month: {
        async buy() { return NetRequestStatus.Ok; }, async claim() { return NetRequestStatus.Ok; },
        listen(caller, callback) { assert.equal(caller, owner); callbacks.push(callback); },
        unlisten(caller) { removed.push(caller); },
    } });
    EventMgr.instance.on(OfferEvent.MonthDelivered, event => deliveries.push(event.owner), owner);
    t.after(() => { controller.dispose(); EventMgr.instance.offTarget(owner); });
    EventMgr.instance.emit(OfferEvent.OpenMonth, owner);
    EventMgr.instance.emit(OfferEvent.OpenMonth, owner);
    EventMgr.instance.emit(OfferEvent.Close, owner);
    EventMgr.instance.emit(OfferEvent.OpenMonth, owner);
    callbacks[0]([]);
    assert.deepEqual(deliveries, []);
    callbacks[1]([]);
    controller.dispose();
    callbacks[1]([]);
    assert.deepEqual(deliveries, [owner]);
    assert.deepEqual(removed, [owner, owner]);
});
