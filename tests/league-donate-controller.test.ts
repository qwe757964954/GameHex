import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { LeagueDonateController } from '../assets/script/app/league/LeagueDonateController';
import { LeagueDonateModel } from '../assets/script/app/league/LeagueDonateModel';
import { LeagueDonateEvent, type ILeagueDonateIntent, type ILeagueDonateViewState, type LeagueDonateOutput } from '../assets/script/app/league/LeagueDonateEvents';
import type { ILeagueDonateSnapshot, ILeagueRewardResult, LeagueRequestResult } from '../assets/script/app/league/LeagueRepository';
import type { IResGoodsInfo as IActivityGoodsInfo } from '../assets/script/app/common/ResTypes';
import { LEAGUE_TEXTS, fillLeagueText } from '../assets/script/app/league/LeagueTexts';
import { resetLeagueDonateSkipConfirm, setLeagueDonateSkipConfirm } from '../assets/script/app/league/LeagueDonateTipsState';
import { createControllerContext } from './helpers/controller-context';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function goods(name: string): IActivityGoodsInfo {
    return { name, quality: 1, icon: '', iconIsPath: false };
}

function snapshot(overrides: Partial<ILeagueDonateSnapshot> = {}): ILeagueDonateSnapshot {
    const config = {
        donateCost: 10, donateGainCoin: 300, donateGainExp: 10,
        donateMaxCount: 3, donateAdvCount: 2, bargainBuyCount: 1,
    };
    const adLimit = overrides.adLimit ?? config.donateAdvCount;
    const todayDonateAdvTimes = overrides.todayDonateAdvTimes ?? 0;
    return {
        config,
        todayDonateTimes: 0, todayDonateAdvTimes,
        adLimit, adRest: Math.max(0, adLimit - todayDonateAdvTimes),
        remain: 3,
        remainText: '剩余捐献次数：3/3', coinNameText: '联盟金币*300', expNameText: '联盟贡献*10',
        coinResId: 11, expResId: 13, enough: true, hasTimes: true,
        items: new Map<number, IActivityGoodsInfo>(),
        resources: new Map<number, IActivityGoodsInfo>([[10, goods('金币')]]),
        ...overrides,
    } as ILeagueDonateSnapshot;
}

interface ILoadCall {
    resolve: (value: ILeagueDonateSnapshot) => void;
    reject: (error: Error) => void;
}
interface IDonateCall {
    adv: boolean;
    caller: object;
    resolve: (value: LeagueRequestResult) => void;
    reject: (error: Error) => void;
}

function fixture() {
    resetLeagueDonateSkipConfirm();
    const owner = {};
    const observer = {};
    const states: ILeagueDonateViewState[] = [];
    const tips: string[] = [], cancelled: object[] = [];
    const rewards: CmdGoods[][] = [];
    const confirms: Array<{ content: string; onSure: () => void }> = [];
    const loadCalls: ILoadCall[] = [], donateCalls: IDonateCall[] = [];
    const adPlays: Array<{ resolve: (watched: boolean) => void; reject: (error: Error) => void }> = [];
    let cacheListener: (() => void) | null = null;
    let cacheUnsubscribed = 0;
    const model = new LeagueDonateModel();
    const controller = new LeagueDonateController(createControllerContext({
        callbackOwners: {
            addCallerCleanup: () => () => {},
            removeCallerListener: caller => cancelled.push(caller),
        },
    }), {
        model,
        repository: {
            loadDonate: () => new Promise<ILeagueDonateSnapshot>((resolve, reject) => loadCalls.push({ resolve, reject })),
            requestDonate: (adv, caller) => new Promise<ILeagueRewardResult>((resolve, reject) => {
                donateCalls.push({ adv, caller: caller as object, resolve: status => resolve({ status, rewards: status === 'ok' ? [{ resId: 11, number: '300' }] as unknown as CmdGoods[] : [] }), reject });
            }),
        },
        ads: { play: () => new Promise<boolean>((resolve, reject) => adPlays.push({ resolve, reject })) },
        watchCache: (onChanged) => {
            cacheListener = onChanged;
            return () => {
                cacheUnsubscribed += 1;
                if (cacheListener === onChanged) cacheListener = null;
            };
        },
    });
    EventMgr.instance.on(LeagueDonateEvent.Output, (output: LeagueDonateOutput) => {
        switch (output.kind) {
            case 'render':
                states.push({ ...output.state });
                break;
            case 'tip':
                tips.push(output.text);
                break;
            case 'reward':
                rewards.push(output.goods);
                break;
            case 'confirm':
                confirms.push({
                    content: output.content,
                    onSure: () => EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: 'confirmCoin' } satisfies ILeagueDonateIntent),
                });
                break;
        }
    }, observer);
    controller.start();
    const emit = (kind: 'free' | 'coin') =>
        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind } as ILeagueDonateIntent);
    return {
        owner, model, controller, states, tips, rewards, cancelled, confirms,
        loadCalls, donateCalls, adPlays, emit,
        triggerCacheChange: () => cacheListener?.(),
        get cacheUnsubscribed() { return cacheUnsubscribed; },
        get busy() { return states[states.length - 1]?.busy ?? false; },
    };
}

test('捐献 Model 只放纯规则：次数 / 钱 / 广告上限 / 免费剩余 / 货币名', () => {
    const model = new LeagueDonateModel();
    assert.equal(model.hasTimes, false);
    assert.equal(model.enough, false);
    assert.equal(model.freeAvailable, false);
    assert.equal(model.freeRest, 0);
    assert.equal(model.coinName, '');

    model.snapshot = snapshot();
    assert.equal(model.hasTimes, true);
    assert.equal(model.enough, true);
    assert.equal(model.freeAvailable, true);
    assert.equal(model.freeRest, 2);
    assert.equal(model.coinName, '金币');

    model.snapshot = snapshot({ hasTimes: false, enough: false, todayDonateAdvTimes: 5, todayDonateTimes: 9 });
    assert.equal(model.hasTimes, false);
    assert.equal(model.enough, false);
    assert.equal(model.freeAvailable, false);
    assert.equal(model.freeRest, 0, '负数钳成 0，不上屏负号');
});

test('首屏由 Controller 主动推（组合会话晚于 onOpen），快照回来再推一次；迟到读取作废', async () => {
    const h = fixture();
    try {
        assert.equal(h.states.length, 1);
        assert.equal(h.states[0].snapshot, null);
        assert.equal(h.states[0].busy, false);
        assert.equal(h.loadCalls.length, 1);
        const first = snapshot();
        h.loadCalls[0].resolve(first); await flush();
        assert.equal(h.states.length, 2);
        assert.equal(h.states[1].snapshot, first);
        assert.equal(h.model.snapshot, first);
        assert.equal(h.loadCalls.length, 1, '只读一次快照，不发列表请求');
        assert.deepEqual(h.donateCalls, []);
    } finally { h.controller.dispose(); }
});

test('捐献意图路由：coin 只弹确认不上锁，free 直接开始播广告', async () => {
    const h = fixture();
    try {
        h.loadCalls[0].resolve(snapshot()); await flush();
        // coin 只弹确认不上锁，free 才开始播广告。
        h.emit('coin');
        assert.equal(h.confirms.length, 1);
        h.emit('free');
        assert.equal(h.adPlays.length, 1);
    } finally { h.controller.dispose(); }
});

test('免费路：次数闸 → 先播后发；没看完广告零发包；看完才发 adv=true', async () => {
    {
        const h = fixture();
        try {
            h.loadCalls[0].resolve(snapshot({ todayDonateAdvTimes: 2 })); await flush();
            h.emit('free');
            assert.deepEqual(h.tips, [LEAGUE_TEXTS.tip.adDonateLimit]);
            assert.equal(h.adPlays.length, 0, '次数用完不播广告');
            assert.equal(h.donateCalls.length, 0);
        } finally { h.controller.dispose(); }
    }
    {
        const h = fixture();
        try {
            h.loadCalls[0].resolve(snapshot()); await flush();
            h.emit('free');
            assert.equal(h.adPlays.length, 1);
            assert.equal(h.donateCalls.length, 0, '⚠️ 广告没播完绝不裸发 adv=true');
            assert.equal(h.busy, true);
            h.emit('free'); h.emit('coin');
            assert.equal(h.adPlays.length, 1, '写锁防连点');
            h.adPlays[0].resolve(true); await flush();
            assert.equal(h.donateCalls.length, 1);
            assert.equal(h.donateCalls[0].adv, true);
            assert.equal(h.donateCalls[0].caller, h.controller);
            h.donateCalls[0].resolve('ok'); await flush();
            assert.deepEqual(h.tips, [], '老端广告捐献走 RequestWatchAdvert，不额外弹「捐献成功」tip，只弹奖励并刷新');
            assert.equal(h.rewards.length, 1);
            assert.equal(h.loadCalls.length, 2);
        } finally { h.controller.dispose(); }
    }
    {
        const h = fixture();
        try {
            h.loadCalls[0].resolve(snapshot()); await flush();
            h.emit('free');
            h.adPlays[0].resolve(false); await flush();
            assert.deepEqual(h.tips, [LEAGUE_TEXTS.tip.failed]);
            assert.equal(h.donateCalls.length, 0, '没看完广告一个包都不发');
            assert.equal(h.busy, false, '失败后解锁');
        } finally { h.controller.dispose(); }
    }
});

test('金币路三道关顺序：次数 → 钱 → 确认；确认后才发 adv=false，模板填现价', async () => {
    for (const [view, want] of [
        [snapshot({ hasTimes: false }), LEAGUE_TEXTS.tip.donateLimit],
        [snapshot({ enough: false }), fillLeagueText(LEAGUE_TEXTS.tip.notEnoughTemplate, '金币')],
    ] as const) {
        const h = fixture();
        try {
            h.loadCalls[0].resolve(view); await flush();
            h.emit('coin');
            assert.deepEqual(h.tips, [want]);
            assert.equal(h.confirms.length, 0);
            assert.equal(h.donateCalls.length, 0);
        } finally { h.controller.dispose(); }
    }
    const h = fixture();
    try {
        h.loadCalls[0].resolve(snapshot()); await flush();
        h.emit('coin');
        assert.equal(h.confirms.length, 1);
        assert.equal(h.confirms[0].content, fillLeagueText(LEAGUE_TEXTS.donate.confirm, 10));
        assert.equal(h.donateCalls.length, 0, '确认框没点确定前不发包');
        h.confirms[0].onSure(); await flush();
        assert.equal(h.donateCalls.length, 1);
        assert.equal(h.donateCalls[0].adv, false);
        assert.equal(h.donateCalls[0].caller, h.controller);
    } finally { h.controller.dispose(); }
});

test('金币路「不再提示」：会话级勾选后跳过确认直接发 adv=false；次数/余额两关仍先判', async () => {
    {
        const h = fixture();
        try {
            setLeagueDonateSkipConfirm(true);
            h.loadCalls[0].resolve(snapshot({ hasTimes: false })); await flush();
            h.emit('coin');
            assert.deepEqual(h.tips, [LEAGUE_TEXTS.tip.donateLimit], '已勾不再提示也要先判次数闸');
            assert.equal(h.confirms.length, 0);
            assert.equal(h.donateCalls.length, 0);
        } finally { resetLeagueDonateSkipConfirm(); h.controller.dispose(); }
    }
    {
        const h = fixture();
        try {
            setLeagueDonateSkipConfirm(true);
            h.loadCalls[0].resolve(snapshot({ enough: false })); await flush();
            h.emit('coin');
            assert.deepEqual(h.tips, [fillLeagueText(LEAGUE_TEXTS.tip.notEnoughTemplate, '金币')], '已勾不再提示也要先判余额闸');
            assert.equal(h.confirms.length, 0);
            assert.equal(h.donateCalls.length, 0);
        } finally { resetLeagueDonateSkipConfirm(); h.controller.dispose(); }
    }
    {
        const h = fixture();
        try {
            setLeagueDonateSkipConfirm(true);
            h.loadCalls[0].resolve(snapshot()); await flush();
            h.emit('coin');
            await flush();
            assert.equal(h.confirms.length, 0, '已勾不再提示 ⇒ 不弹确认框');
            assert.equal(h.donateCalls.length, 1);
            assert.equal(h.donateCalls[0].adv, false);
            assert.equal(h.donateCalls[0].caller, h.controller);
        } finally { resetLeagueDonateSkipConfirm(); h.controller.dispose(); }
    }
    {
        const h = fixture();
        try {
            setLeagueDonateSkipConfirm(true);
            resetLeagueDonateSkipConfirm();
            h.loadCalls[0].resolve(snapshot()); await flush();
            h.emit('coin');
            assert.equal(h.confirms.length, 1, '重置后恢复弹确认框');
            assert.equal(h.donateCalls.length, 0);
        } finally { h.controller.dispose(); }
    }
});

test('费用变化：写成功后重读快照，新次数 / 新钱数上屏', async () => {
    const h = fixture();
    try {
        h.loadCalls[0].resolve(snapshot()); await flush();
        h.emit('coin');
        h.confirms[0].onSure(); await flush();
        assert.equal(h.loadCalls.length, 1);
        h.donateCalls[0].resolve('ok'); await flush();
        assert.equal(h.loadCalls.length, 2, '成功后再读一次（老端靠推送刷新）');
        const next = snapshot({ todayDonateTimes: 1, remain: 2, remainText: '剩余捐献次数：2/3', enough: false });
        h.loadCalls[1].resolve(next); await flush();
        assert.equal(h.states[h.states.length - 1].snapshot, next);
        assert.equal(h.busy, false);
        assert.deepEqual(h.tips, [LEAGUE_TEXTS.donate.success]);
        assert.equal(h.rewards.length, 1);
        // 新快照里钱不够 ⇒ 再点金币走第二道关
        h.emit('coin');
        assert.deepEqual(h.tips, [LEAGUE_TEXTS.donate.success, fillLeagueText(LEAGUE_TEXTS.tip.notEnoughTemplate, '金币')]);
        assert.equal(h.donateCalls.length, 1);
    } finally { h.controller.dispose(); }
});

test('offline / failed / 抛错保留状态并可重试；确认回调在关闭后失效', async () => {
    const h = fixture();
    try {
        h.loadCalls[0].resolve(snapshot()); await flush();
        for (const result of ['offline', 'failed'] as const) {
            h.emit('coin');
            h.confirms[h.confirms.length - 1].onSure(); await flush();
            h.donateCalls[h.donateCalls.length - 1].resolve(result); await flush();
        }
        h.emit('coin');
        h.confirms[h.confirms.length - 1].onSure(); await flush();
        h.donateCalls[h.donateCalls.length - 1].reject(new Error('network failed')); await flush();
        assert.deepEqual(h.tips, [LEAGUE_TEXTS.tip.offline, LEAGUE_TEXTS.tip.failed, LEAGUE_TEXTS.tip.failed]);
        assert.equal(h.busy, false);
        h.emit('coin');
        h.confirms[h.confirms.length - 1].onSure(); await flush();
        assert.equal(h.donateCalls.length, 4, '解锁后可重试');
        h.controller.dispose();
        const pending = h.confirms.length;
        for (const confirm of h.confirms.slice(0, pending)) confirm.onSure();
        h.emit('free'); h.emit('coin');
        assert.equal(h.donateCalls.length, 4, '关闭后确认回调与意图都不再发包');
        assert.equal(h.adPlays.length, 0);
        assert.deepEqual(h.cancelled, [h.controller]);
    } finally { h.controller.dispose(); }
});

test('dispose 取消真实 caller 一次，拦住迟到的成功 / 失败 / 广告完成', async () => {
    for (const outcome of ['ok', 'reject'] as const) {
        const h = fixture();
        h.loadCalls[0].resolve(snapshot()); await flush();
        h.emit('free');
        h.adPlays[0].resolve(true); await flush();
        h.controller.dispose(); h.controller.dispose();
        const rendered = h.states.length;
        if (outcome === 'ok') h.donateCalls[0].resolve('ok');
        else h.donateCalls[0].reject(new Error('late failure'));
        await flush();
        h.emit('free'); h.emit('coin');
        assert.deepEqual(h.cancelled, [h.controller]);
        assert.equal(h.states.length, rendered, '关闭后不再 render');
        assert.equal(h.donateCalls.length, 1);
        assert.equal(h.loadCalls.length, 1, '迟到成功不许触发 reload');
        assert.deepEqual(h.tips, []);
    }
    {
        const h = fixture();
        h.loadCalls[0].resolve(snapshot()); await flush();
        h.emit('free');
        h.controller.dispose();
        h.adPlays[0].resolve(true); await flush();
        assert.equal(h.donateCalls.length, 0, '广告迟到完成也不能再发包');
        assert.equal(h.cacheUnsubscribed, 1, 'dispose 同步退订缓存推送');
    }
});

test('缓存推送（CmdRoleUnion / CmdRole）：空闲时自动 reload，写锁中不重入，dispose 后退订', async () => {
    const h = fixture();
    try {
        h.loadCalls[0].resolve(snapshot()); await flush();
        assert.equal(h.loadCalls.length, 1);
        h.triggerCacheChange();
        assert.equal(h.loadCalls.length, 2, '对齐老端 VORoleUnionBag/VORoleBag OnChanged 自动刷新');
        h.loadCalls[1].resolve(snapshot({ todayDonateAdvTimes: 1 })); await flush();

        h.emit('free');
        h.triggerCacheChange();
        assert.equal(h.loadCalls.length, 2, '写锁期间忽略缓存抖动，写完统一 reload');
        h.controller.dispose();
        assert.equal(h.cacheUnsubscribed, 1);
    } finally { h.controller.dispose(); }
});
