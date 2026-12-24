import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { PopupCompositionHost, PopupSession, type IPopupComposition } from '../assets/script/framework/ui/PopupCompositionHost';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { LeagueDonateController } from '../assets/script/app/league/LeagueDonateController';
import { LeagueDonateModel } from '../assets/script/app/league/LeagueDonateModel';
import { LeagueDonateEvent, LeagueDonateIntent, LeagueDonateOutput, type ILeagueDonateViewState } from '../assets/script/app/league/LeagueDonateEvents';
import type { ILeagueDonateSnapshot, ILeagueRewardResult, LeagueRequestResult } from '../assets/script/app/league/LeagueRepository';
import * as LeagueDonateTipsState from '../assets/script/app/league/LeagueDonateTipsState';
import { createControllerContext } from './helpers/controller-context';

const { getLeagueDonateSkipConfirm, resetLeagueDonateSkipConfirm, setLeagueDonateSkipConfirm } = LeagueDonateTipsState;

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const PAGE_TS = 'assets/script/app/league/LeagueDonatePage.ts';
const COMPOSITION_TS = 'assets/script/app/bootstrap/LeagueDonatePopupComposition.ts';

function load<T>(file: string, imports: Record<string, unknown>): T {
    const exports = {};
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    runInNewContext(code, { exports, console, require: (name: string) => {
        const key = name.split('/').pop() as string;
        assert.ok(key in imports, `未提供的依赖：${name}`);
        return imports[key];
    } });
    return exports as T;
}

class NodeStub {
    isValid = true;
    private readonly handlers = new Map<string, { callback: () => void; target: object }>();
    private readonly button = { interactable: true, node: this as NodeStub };
    on(event: string, callback: () => void, target: object): void {
        this.handlers.set(event, { callback, target });
    }
    getComponent(_type?: unknown): { interactable: boolean; node: NodeStub } { return this.button; }
    emit(event: string): void {
        const entry = this.handlers.get(event);
        if (entry) entry.callback.call(entry.target);
    }
}

class AdButtonStub {
    readonly node = new NodeStub();
    readonly calls: string[] = [];
    setLabel(text: string): void { this.calls.push(`label:${text}`); }
    setCost(cost: number): void { this.calls.push(`cost:${cost}`); }
    setCostIcon(_icon: unknown): void { this.calls.push('costIcon'); }
    setRedDot(on: boolean): void { this.calls.push(`redDot:${on}`); }
}

class RewardItemStub {
    readonly calls: unknown[] = [];
    render(data: unknown): void { this.calls.push(data); }
}

class SlotNodeStub {
    readonly rewardItem = new RewardItemStub();
    getComponent(_type?: unknown): RewardItemStub { return this.rewardItem; }
}

class HeaderStub {
    private closeHandler: (() => void) | null = null;
    bindClose(handler: (() => void) | null): void { this.closeHandler = handler; }
    emitClose(): void { this.closeHandler?.(); }
}

interface IDonateViewHarness {
    header: HeaderStub;
    coinSlot: SlotNodeStub;
    coinName: { string: string };
    expSlot: SlotNodeStub;
    expName: { string: string };
    countLabel: { string: string };
    freeButton: AdButtonStub;
    buyButton: AdButtonStub;
    node: { isValid: boolean };
    closed: number;
    onInit(): void;
    render(state: ILeagueDonateViewState): void;
}

function pageImports(): Record<string, unknown> {
    return {
        cc: {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => {} },
            Button: { EventType: { CLICK: 'click' } }, Node: NodeStub, Label: class {},
        },
        EventMgr: { EventMgr },
        PopupBase: { PopupBase: class { closed = 0; closeByButton() { this.closed += 1; } } },
        PanelHeader: { PanelHeader: HeaderStub },
        RewardItemView: { RewardItemView: RewardItemStub },
        LeagueAdButton: { LeagueAdButton: AdButtonStub },
        LeagueDonateEvents: { LeagueDonateEvent, LeagueDonateIntent, LeagueDonateOutput },
        LeagueTexts: {
            fillLeagueText: (template: string, ...args: number[]) =>
                template.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)])),
            LEAGUE_TEXTS: {
                donate: { freeCountTemplate: '免费：{0}/{1}', title: 'title' },
            },
        },
        LeagueTable: {
            hasLeagueDonateRedDot: (todayDonateAdvTimes: number, donateAdvCount: number) =>
                todayDonateAdvTimes < donateAdvCount,
        },
    };
}

function snapshot(overrides: Partial<ILeagueDonateSnapshot> = {}): ILeagueDonateSnapshot {
    const adLimit = overrides.adLimit ?? 2;
    const todayDonateAdvTimes = overrides.todayDonateAdvTimes ?? 0;
    return {
        config: {
            donateCost: 10, donateGainCoin: 300, donateGainExp: 10,
            donateMaxCount: 3, donateAdvCount: 2, bargainBuyCount: 1,
        },
        todayDonateTimes: 0, todayDonateAdvTimes,
        adLimit, adRest: Math.max(0, adLimit - todayDonateAdvTimes),
        remain: 3,
        remainText: '剩余捐献次数：3/3', coinNameText: '联盟金币*300', expNameText: '联盟贡献*10',
        coinResId: 11, expResId: 13, enough: true, hasTimes: true,
        items: new Map(), resources: new Map(), ...overrides,
    } as ILeagueDonateSnapshot;
}

function makeView(Page: new () => IDonateViewHarness): IDonateViewHarness {
    const view = new Page();
    view.header = new HeaderStub();
    view.coinSlot = new SlotNodeStub();
    view.coinName = { string: '' };
    view.expSlot = new SlotNodeStub();
    view.expName = { string: '' };
    view.countLabel = { string: '' };
    view.freeButton = new AdButtonStub();
    view.buyButton = new AdButtonStub();
    view.node = { isValid: true };
    return view;
}

function harness() {
    resetLeagueDonateSkipConfirm();
    const { LeagueDonatePage } = load<{ LeagueDonatePage: new () => IDonateViewHarness }>(PAGE_TS, pageImports());
    const tips: string[] = [], cancelled: object[] = [];
    const confirms: Array<{
        content: string;
        showDontRemind?: boolean;
        dontRemind?: boolean;
        onDontRemindChange?: (checked: boolean) => void;
        onSure: () => void;
    }> = [];
    const loadCalls: Array<{ resolve: (value: ILeagueDonateSnapshot) => void }> = [];
    const donateCalls: Array<{ adv: boolean; caller: object; resolve: (value: LeagueRequestResult) => void }> = [];
    let adPlayed = 0;
    const cacheSubs = new Set<string>();
    const { createLeagueDonatePopupComposition } = load<{
        createLeagueDonatePopupComposition: (context: ReturnType<typeof createControllerContext>, view: object) => IPopupComposition | null;
    }>(COMPOSITION_TS, {
        PopupCompositionHost: { PopupSession },
        EventMgr: { EventMgr },
        FW: { FW: { showTip: (text: string) => tips.push(text), ShowReward: () => {} } },
        CacheMgr: {
            CacheMgr: {
                instance: {
                    setEventChange: (name: string) => { cacheSubs.add(name); },
                    removeEventChange: (name: string) => { cacheSubs.delete(name); },
                },
            },
        },
        CommonTips: { CommonTips: { open: ({ userData }: { userData: {
            content: string;
            showDontRemind?: boolean;
            dontRemind?: boolean;
            onDontRemindChange?: (checked: boolean) => void;
            onSure: () => void;
        } }) => {
            confirms.push(userData); return Promise.resolve();
        } } },
        LeagueAd: { playLeagueAd: async () => { adPlayed += 1; return true; } },
        LeagueDonateController: { LeagueDonateController },
        LeagueDonateEvents: { LeagueDonateEvent, LeagueDonateIntent, LeagueDonateOutput },
        LeagueDonateModel: { LeagueDonateModel },
        LeagueDonatePage: { LeagueDonatePage },
        LeagueDonateTipsState,
        LeagueRepository: {
            leagueRepository: {
                loadDonate: () => new Promise<ILeagueDonateSnapshot>(resolve => loadCalls.push({ resolve })),
                requestDonate: (adv: boolean, caller: object) => new Promise<ILeagueRewardResult>(resolve =>
                    donateCalls.push({ adv, caller, resolve: status => resolve({ status, rewards: [] }) })),
            },
        },
    });
    const context = createControllerContext({
        callbackOwners: {
            addCallerCleanup: () => () => {},
            removeCallerListener: caller => cancelled.push(caller),
        },
    });
    const host = new PopupCompositionHost<object>(view => createLeagueDonatePopupComposition(context, view));
    return {
        LeagueDonatePage, host, context, tips, cancelled, confirms, loadCalls, donateCalls,
        factory: createLeagueDonatePopupComposition,
        newView: () => makeView(LeagueDonatePage),
        get adPlayed() { return adPlayed; },
    };
}

test('真捐献页只派发意图，render 绝对赋值，免费按钮红点=广告剩余次数>0', () => {
    const { LeagueDonatePage } = load<{ LeagueDonatePage: new () => IDonateViewHarness }>(PAGE_TS, pageImports());
    const view = makeView(LeagueDonatePage);
    const events: Array<{ source: object | undefined; kind: string }> = [];
    const target = {};
    EventMgr.instance.on(LeagueDonateEvent.Intent, (event, source) => events.push({ ...event, source }), target);
    try {
        view.onInit();
        view.freeButton.node.emit('click');
        view.buyButton.node.emit('click');
        assert.deepEqual(events.map(event => event.kind), ['free', 'coin']);
        assert.ok(events.every(event => event.source === undefined));

        const snap = snapshot({ remainText: '剩余捐献次数：1/3', todayDonateAdvTimes: 1 });
        view.render({ snapshot: snap, busy: false });
        assert.deepEqual({ ...(view.coinSlot.rewardItem.calls[0] as object) }, { resId: 11, amount: 300 }, '黄框槽复用公共 RewardItemView');
        assert.deepEqual({ ...(view.expSlot.rewardItem.calls[0] as object) }, { resId: 13, amount: 10 }, '紫框槽复用公共 RewardItemView');
        assert.equal(view.coinName.string, '联盟金币*300');
        assert.equal(view.expName.string, '联盟贡献*10');
        assert.equal(view.countLabel.string, '剩余捐献次数：1/3');
        assert.ok(view.freeButton.calls.includes('label:免费：1/2'), '免费次数 = 上限 - 今日已用');
        assert.ok(view.freeButton.calls.includes('redDot:true'), '老端 hasDonateRD：广告剩余次数>0 ⇒ 免费按钮亮红点');
        assert.ok(view.buyButton.calls.includes('cost:10'));
        assert.ok(view.buyButton.calls.includes('redDot:false'), '钻石按钮红点恒关');

        view.render({ snapshot: snapshot({ todayDonateAdvTimes: 2 }), busy: false });
        assert.ok(view.freeButton.calls.includes('label:免费：0/2'));
        assert.equal(view.freeButton.calls[view.freeButton.calls.length - 1], 'redDot:false', '广告次数用完 ⇒ 红点熄灭');
        view.header.emitClose();
        assert.equal(view.closed, 1);
    } finally { EventMgr.instance.offTarget(target); }
});

test('factory 只认捐献页；真实端口接线，关闭取消 caller，缓存重开隔离', async () => {
    const h = harness();
    try {
        assert.equal(h.factory(h.context, {}), null);
        const view = h.newView();
        assert.equal(await h.host.open(view, {}), true);
        assert.equal(h.loadCalls.length, 1);
        h.loadCalls[0].resolve(snapshot()); await flush();

        // 免费路：真 playLeagueAd 播完才发 adv=true
        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: 'free' });
        await flush(); await flush();
        assert.equal(h.adPlayed, 1);
        assert.equal(h.donateCalls.length, 1);
        assert.equal(h.donateCalls[0].adv, true);
        const firstCaller = h.donateCalls[0].caller;

        h.host.close(view); h.host.close(view);
        assert.deepEqual(h.cancelled, [firstCaller]);
        h.donateCalls[0].resolve('ok'); await flush();
        assert.equal(h.loadCalls.length, 1, '旧会话的迟到成功不许刷新重开的弹窗');

        assert.equal(await h.host.open(view, {}), true);
        assert.equal(h.loadCalls.length, 2);
        h.loadCalls[1].resolve(snapshot()); await flush();
        // 金币路：真 CommonTips 的 onSure 才触发 adv=false
        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: 'coin' });
        assert.equal(h.confirms.length, 1);
        assert.equal(h.confirms[0].showDontRemind, true, '确认框带「不再提示」勾选栏');
        assert.equal(h.confirms[0].dontRemind, false, '默认未勾选（会话内存初始为 false）');
        assert.equal(h.donateCalls.length, 1);
        h.confirms[0].onSure(); await flush();
        assert.equal(h.donateCalls.length, 2);
        assert.equal(h.donateCalls[1].adv, false);
        assert.notEqual(h.donateCalls[1].caller, firstCaller);

        // 次数用完时只走 FW.showTip，不弹确认、不发包
        h.donateCalls[1].resolve('ok'); await flush();
        h.loadCalls[2].resolve(snapshot({ hasTimes: false })); await flush();
        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: 'coin' });
        assert.equal(h.confirms.length, 1);
        assert.equal(h.donateCalls.length, 2);
        assert.equal(h.tips.length, 2, '捐献成功提示 + 次数用完提示');
        h.host.close(view);
        assert.deepEqual(h.cancelled, h.donateCalls.map(call => call.caller));
    } finally { resetLeagueDonateSkipConfirm(); h.host.dispose(); }
});

test('确认框「不再提示」：勾选即时写入会话内存、跨弹窗跳过确认；取消勾选后重新弹确认', async () => {
    const h = harness();
    try {
        const view = h.newView();
        assert.equal(await h.host.open(view, {}), true);
        h.loadCalls[0].resolve(snapshot()); await flush();

        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: 'coin' });
        assert.equal(h.confirms.length, 1);
        const toggle = h.confirms[0].onDontRemindChange;
        assert.equal(typeof toggle, 'function', '必须把勾选回调传给 CommonTips');
        toggle!(true);
        assert.equal(getLeagueDonateSkipConfirm(), true, '勾选立即生效，与点确定/取消无关');
        assert.equal(h.donateCalls.length, 0, '勾选本身不发捐献请求');

        // 关掉再开（新控制器/新弹窗会话）：已勾选 ⇒ 直接下单，不再弹确认
        h.host.close(view);
        assert.equal(await h.host.open(view, {}), true);
        h.loadCalls[1].resolve(snapshot()); await flush();
        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: 'coin' });
        await flush();
        assert.equal(h.confirms.length, 1, '已勾不再提示 ⇒ 不弹确认框');
        assert.equal(h.donateCalls.length, 1);
        assert.equal(h.donateCalls[0].adv, false);

        // 写成功后 reload 结束忙碌态
        h.donateCalls[0].resolve('ok'); await flush();
        h.loadCalls[2].resolve(snapshot()); await flush();

        // 取消勾选 / 重置后恢复弹确认；勾选态变化本身不发包
        h.host.close(view);
        setLeagueDonateSkipConfirm(false);
        assert.equal(await h.host.open(view, {}), true);
        h.loadCalls[3].resolve(snapshot()); await flush();
        EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: 'coin' });
        assert.equal(h.confirms.length, 2, '未勾选时重新弹确认');
        assert.equal(h.confirms[1].dontRemind, false);
        h.confirms[1].onDontRemindChange!(false);
        assert.equal(getLeagueDonateSkipConfirm(), false);
        assert.equal(h.donateCalls.length, 1, '勾选态变化本身不发包，点确定才发');
        h.host.close(view);
    } finally { resetLeagueDonateSkipConfirm(); h.host.dispose(); }
});

test('bootstrap 串联捐献 factory，framework 仍不反向依赖 app feature', () => {
    const bootstrap = readFileSync('assets/script/app/bootstrap/ProcedureBootstrap.ts', 'utf8');
    assert.match(bootstrap, /createCardPopupComposition\(manager\.context, view\)\s*\?\? createLeaguePopupComposition\(manager\.context, view\)/);
    assert.match(bootstrap, /\?\? createLeagueDonatePopupComposition\(manager\.context, view\)/);
    const framework = readFileSync('assets/script/framework/ui/PopupManager.ts', 'utf8');
    assert.doesNotMatch(framework, /LeagueDonate|LeagueCreate|LeaguePopup|CardPopup/);
});

test('捐献新增脚本都有独立 .meta，纯 TS 契约不引入引擎或 I/O', () => {
    const files = [
        'assets/script/app/league/LeagueDonateEvents.ts',
        'assets/script/app/league/LeagueDonateModel.ts',
        'assets/script/app/league/LeagueDonateController.ts',
        'assets/script/app/league/LeagueDonateTipsState.ts',
        'assets/script/app/bootstrap/LeagueDonatePopupComposition.ts',
    ];
    const uuids = new Set<string>();
    for (const file of files) {
        const meta = JSON.parse(readFileSync(`${file}.meta`, 'utf8')) as { importer: string; imported: boolean; uuid: string };
        assert.equal(meta.importer, 'typescript');
        assert.equal(meta.imported, true);
        assert.match(meta.uuid, /^[0-9a-f-]{36}$/i);
        uuids.add(meta.uuid);
        if (!file.includes('Composition')) {
            assert.doesNotMatch(readFileSync(file, 'utf8'), /from ['"]cc['"]|resources\.load|fetch\(/);
        }
    }
    assert.equal(uuids.size, files.length);
});
