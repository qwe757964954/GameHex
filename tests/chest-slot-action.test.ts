import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as ChestTypes from '../assets/script/app/main/ChestTypes';
import { CHEST_EVENTS } from '../assets/script/app/main/ChestEvents';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { createControllerContext } from './helpers/controller-context';
import { loadTsModule } from './helpers/cc-sandbox';

const {
    ChestActionRoute, ChestSlotAction, ChestSlotState,
    chestActionCaption, chestActionRoute, withChestActivationAvailability,
} = ChestTypes;
type IChestSlotData = ChestTypes.IChestSlotData;

const slotOf = (action: string, canActivate: boolean): IChestSlotData => ({
    index: 1,
    state: ChestSlotState.Counting,
    name: '木宝箱',
    remainSeconds: 100,
    totalSeconds: 200,
    action: action as IChestSlotData['action'],
    canActivate,
    cost: 0,
});

function createPage() {
    const tips: string[] = [];
    const opened: number[] = [];
    const detailCalls: number[] = [];
    const openResults: string[] = [];
    const actions: string[] = [];
    let refreshed = 0;
    let slots: readonly IChestSlotData[] = [];
    let listener: ((data: readonly IChestSlotData[]) => void) | null = null;
    const repository = {
        get slots() { return slots; },
        loadCached: async (_caller: object, cb: typeof listener) => { listener = cb; return 'ok'; },
        detach: (cb: typeof listener) => { assert.equal(cb, listener); listener = null; },
        open: async (index: number) => { opened.push(index); return openResults.shift() ?? 'ok'; },
        activate: async () => { actions.push('activate'); return openResults.shift() ?? 'ok'; },
        fastOpen: async () => { actions.push('fastOpen'); return 'ok'; },
        detailOf: (index: number) => ({ index }),
    };
    const view = {
        showChestTip: (message: string) => tips.push(message),
        openChestDetail: async ({ index }: { index: number }) => { detailCalls.push(index); return true; },
        closeChestDetail: () => actions.push('close'),
        startChestBattle: () => actions.push('battle'),
        renderTreasureDisplay: () => { refreshed++; },
    };
    const { MainChestController } = loadTsModule<{
        MainChestController: new (context: object, view: object, repository: object) => {
            start(): void; dispose(): void; suspend(): void; resume(): void;
            onChestAction(slot: number): Promise<void>;
        };
    }>('assets/script/app/main/NewTreasureSession.ts', { modules: {
        '/ControllerBase': { ControllerBase }, '/GuideEvents': { reportGuideComplete() {} },
        '/ChestTypes': ChestTypes, '/ChestEvents': { CHEST_EVENTS }, '/EventMgr': { EventMgr },
        '/NewTreasureRepository': { NewTreasureRepository: class {} },
    } }).exports;
    const page = new MainChestController(createControllerContext(), view, repository);
    return {
        page, tips, detailCalls, opened, openResults, actions,
        setSlots: (value: readonly IChestSlotData[]) => { slots = value; },
        broadcast: () => { assert.ok(listener); listener(slots); },
        refreshedCount: () => refreshed,
    };
}

// ---------------------------------------------------------------------------
// ① 去向表（纯值）
// ---------------------------------------------------------------------------

test('去向表：空槽位进匹配；队列忙只提示；等完了直开；解锁 / 加速才弹详情', () => {
    assert.equal(chestActionRoute(ChestSlotAction.Battle, true), ChestActionRoute.Battle);
    assert.equal(chestActionRoute(ChestSlotAction.Battle, false), ChestActionRoute.Battle,
        '空槽位没有「能不能解锁」这回事，canActivate 不该影响它');

    assert.equal(chestActionRoute(ChestSlotAction.Activate, true), ChestActionRoute.Detail,
        '轮到这颗解锁了 ⇒ 先弹详情，让玩家看清能开出什么');
    assert.equal(chestActionRoute(ChestSlotAction.Activate, false), ChestActionRoute.Blocked,
        '写着「等待解锁」的按钮必须走「只提示」，不能再落进详情弹窗');

    assert.equal(chestActionRoute(ChestSlotAction.SpeedUp, true), ChestActionRoute.Detail);
    assert.equal(chestActionRoute(ChestSlotAction.SpeedUp, false), ChestActionRoute.Detail);

    assert.equal(chestActionRoute(ChestSlotAction.Open, true), ChestActionRoute.OpenDirect);
    assert.equal(chestActionRoute(ChestSlotAction.Open, false), ChestActionRoute.OpenDirect,
        '「开启」不看 canActivate —— 队列里那颗宝箱永远算不出 true，看它的话开启会退化成死路');
});

test('文案与去向必须成对：「等待解锁」的按钮，点了一定有反馈', () => {
    // 这两条是同一件事的两面：文案说「等待解锁」⇒ 去向必须是 Blocked（有提示），
    // 反过来文案写「解锁」却走 Blocked 就等于"点了没反应"。以前正是文案对了、去向错了。
    assert.equal(chestActionCaption(ChestSlotAction.Activate, false), '等待解锁');
    assert.equal(chestActionRoute(ChestSlotAction.Activate, false), ChestActionRoute.Blocked);
    assert.equal(chestActionCaption(ChestSlotAction.Activate, true), '解锁');
    assert.equal(chestActionRoute(ChestSlotAction.Activate, true), ChestActionRoute.Detail);
});

test('队列里有一个在倒计时 ⇒ 其余未激活的宝箱全部 canActivate=false（Blocked 的真实来源）', () => {
    const slots = withChestActivationAvailability([
        { ...slotOf(ChestSlotAction.SpeedUp, false), index: 1 },
        { ...slotOf(ChestSlotAction.Activate, false), index: 2 },
        { ...slotOf(ChestSlotAction.Activate, false), index: 3 },
    ]);
    assert.equal(slots[1].canActivate, false);
    assert.equal(slots[2].canActivate, false);
    assert.equal(chestActionRoute(slots[1].action, slots[1].canActivate), ChestActionRoute.Blocked);
    assert.equal(chestActionCaption(slots[1].action, slots[1].canActivate), '等待解锁');
});

// ---------------------------------------------------------------------------
test('宝箱请求只由组合层装配的控制器消费', () => {
    const page = readFileSync('assets/script/app/main/MainPage.ts', 'utf8');
    assert.doesNotMatch(page, /NewTreasureRepository|MainChestController|treasureRepository/);
    const composition = readFileSync('assets/script/app/bootstrap/main/MainPageComposition.ts', 'utf8');
    assert.match(composition, /registerController\(this\.chestController\)/);
});

test('点击按最新权限判断，广播即时刷新，挂起和释放后不再处理输入', async t => {
    const h = createPage();
    const emit = (event: string) => EventMgr.instance.emit(event);
    h.page.start();
    t.after(() => h.page.dispose());
    h.setSlots([slotOf(ChestSlotAction.Battle, false)]);
    EventMgr.instance.emit(CHEST_EVENTS.SLOT_ACTION, 0);
    assert.deepEqual(h.actions, ['battle']);
    h.setSlots([slotOf(ChestSlotAction.Activate, true)]);
    await h.page.onChestAction(0);
    const count = h.refreshedCount();
    h.broadcast();
    assert.equal(h.refreshedCount(), count + 1);
    h.setSlots([slotOf(ChestSlotAction.Activate, false)]);
    emit(CHEST_EVENTS.OPEN);
    assert.deepEqual(h.tips, ['已经在解锁其他宝箱']);
    h.setSlots([slotOf(ChestSlotAction.Activate, true)]);
    h.openResults.push('activation-blocked');
    emit(CHEST_EVENTS.OPEN);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.tips, ['已经在解锁其他宝箱', '已经在解锁其他宝箱']);
    emit(CHEST_EVENTS.OPEN);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.actions, ['battle', 'activate', 'activate']);
    emit(CHEST_EVENTS.FAST_OPEN);
    h.page.suspend();
    await new Promise(resolve => setImmediate(resolve));
    emit(CHEST_EVENTS.OPEN);
    h.page.resume();
    emit(CHEST_EVENTS.FAST_OPEN);
    h.page.dispose();
    EventMgr.instance.emit(CHEST_EVENTS.SLOT_ACTION, 0);
    assert.deepEqual(h.actions, ['battle', 'activate', 'activate', 'fastOpen']);
    assert.deepEqual(h.detailCalls, [1]);
});

test('真跑：点「等待解锁」→ 只弹提示，既不发请求也不弹详情', async () => {
    const { page, tips, detailCalls, opened, setSlots } = createPage();
    setSlots([{ ...slotOf(ChestSlotAction.Activate, false), index: 2 }]);

    await page.onChestAction(0);

    assert.deepEqual(tips, ['已经在解锁其他宝箱'], '用户 2026-11-23 第 3 条：这句提示必须出现');
    assert.deepEqual(detailCalls, [], '不该弹详情 —— 详情主按钮此刻是禁用的，进去还是死路');
    assert.deepEqual(opened, [], '更不该偷偷发解锁请求');
});

test('真跑：点「开启」→ 直接开箱，不弹详情弹窗', async () => {
    const { page, tips, detailCalls, opened, setSlots, refreshedCount } = createPage();
    setSlots([{ ...slotOf(ChestSlotAction.Open, false), index: 3, state: ChestSlotState.Ready }]);

    await page.onChestAction(0);

    assert.deepEqual(opened, [3], '用户 2026-11-23 第 4 条：点一下就该发 open（槽位号取 1~4 的 index）');
    assert.deepEqual(detailCalls, [], '「开启」不该再弹一层详情');
    assert.deepEqual(tips, [], '开成功不用提示');
    assert.equal(refreshedCount(), 1, '开完要刷新宝箱栏，否则那一格还停在"可开启"');
});

test('真跑：点「解锁」（轮到它了）→ 仍走详情，让玩家看清能开出什么', async () => {
    const { page, tips, detailCalls, opened, setSlots } = createPage();
    setSlots([{ ...slotOf(ChestSlotAction.Activate, true), index: 1 }]);

    await page.onChestAction(0);

    assert.deepEqual(detailCalls, [1], '解锁要弹详情（能开出什么 + 立即开要多少）');
    assert.deepEqual(opened, []);
    assert.deepEqual(tips, []);
});

test('真跑：直接开失败按结果给不同提示，busy 静默（避免连点刷屏）', async () => {
    const { page, tips, openResults, setSlots } = createPage();
    setSlots([{ ...slotOf(ChestSlotAction.Open, false), index: 1, state: ChestSlotState.Ready }]);

    openResults.push('offline');
    await page.onChestAction(0);
    assert.deepEqual(tips, ['网络未连接'], 'offline 要说人话');

    tips.length = 0;
    openResults.push('protocol-missing');
    await page.onChestAction(0);
    assert.deepEqual(tips, ['开箱协议消息号未配置']);

    tips.length = 0;
    openResults.push('busy');
    await page.onChestAction(0);
    assert.deepEqual(tips, [], 'busy = 上一次请求还在飞，再弹一句只会刷屏');
});

