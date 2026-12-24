import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { TERRITORY_TEXTS } from '../assets/script/app/territory/model/TerritoryTexts';
import { buildTerritoryBonusCards, territoryCellHostsModel } from '../assets/script/app/territory/model/TerritoryBonusCard';
import { TERRITORY_SILVER_CHEST_REWARD_ID, TERRITORY_SITE_TYPE, isTerritoryModelRewardId } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { LINEUP_GUIDE_CELL_ID, LINEUP_GUIDE_DIALOG } from '../assets/script/app/guide/model/GuideLineupConfig';
import { TERRITORY_WRITE_KIND, TerritoryWriteCoordinator } from '../assets/script/app/territory/application/TerritoryWriteCoordinator';

/**
 * 写请求「只发不等」之后，奖励路由就在各入口传给 `beginWrite` 的回调里。
 *
 * 这里把入口方法原样抽出来跑（`beginWrite` 换成「记下回调、测试手动喂回包」），钉住：
 *   ① 成功回包才展示奖励，失败 / 过期回包一个奖励都不许发；
 *   ② 随机格 `{ chest: false }`（首格额外传 `popup: true`），固定资源点默认开箱；
 *   ③ 银币宝箱按 `site.rewardId` 单独打标，卡牌宝箱保持默认调用。
 */
const source = ts.createSourceFile('model.ts', readFileSync(
    'assets/script/app/territory/application/TerritoryModel.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const model = source.statements.find(ts.isClassDeclaration)!;
const names = ['handleUnlockOnly', 'handleUnlockThenPass', 'requestFixedResourcePass',
    'applyFixedResourcePass', 'showFixedResourceRewards', 'openRandomResourceCell', 'isModelRewardCell'];
const methods = names.map(name => {
    const method = model.members.find(member => ts.isMethodDeclaration(member) && member.name.getText(source) === name);
    assert.ok(method, name);
    return method.getText(source);
}).join('\n');
const Probe = runInNewContext(ts.transpileModule(`class Probe { ${methods} }\nglobalThis.Probe=Probe;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText + '\nProbe;', {
    console,
    TERRITORY_TEXTS,
    TERRITORY_SILVER_CHEST_REWARD_ID,
    TERRITORY_SITE_TYPE,
    TERRITORY_REQUEST_STATUS: { ok: 'ok', offline: 'offline', failed: 'failed', rejected: 'rejected', invalid: 'invalid' },
    TERRITORY_WRITE_KIND: { Unlock: 'unlock', Pass: 'pass', Sweep: 'sweep', IdleReward: 'idleReward', MonsterBox: 'monsterBox' },
    // 「这一格站模型 ⇒ 跳过开箱表演」（第 199 批）：谓词与卡片清单都给**真模块**，
    // 桩成「恒 false」会让新分支永远走不到、用例假绿。
    EMPTY_PREVIEW_RULES: [],
    buildTerritoryBonusCards,
    territoryCellHostsModel,
    isTerritoryModelRewardId,
    // 更换阵容引导（§232）：332 通关成功上报旁支 `D21`（真常量，不抄字符串）。
    LINEUP_GUIDE_CELL_ID,
    LINEUP_GUIDE_DIALOG,
    requestGuideEventStep: (dialogId: string) => {
        eventRequests.push(dialogId);
    },
    territoryRevealedCells: () => [2, 249, 306, 332],
    readWriteFailure: (result: unknown): string | null => {
        if (!result || typeof result !== 'object') return null;
        if ('failed' in result) return (result as { failed: string }).failed;
        return 'reason' in result ? (result as { reason: string }).reason : null;
    },
});

type Handle = (result: unknown, ticket: unknown) => boolean;

/** 业务侧请求播的旁支步台词组（`requestGuideEventStep` 的调用记录，每个探针开始清空）。 */
const eventRequests: string[] = [];

interface IWriteCall {
    kind: string;
    cellId: number;
    busyText: unknown;
    send: () => string;
    handle: Handle;
}

interface IProbe {
    writeTickets: unknown[];
    loadId: number;
    interactionId: number;
    progress: Record<string, unknown>;
    map: { chapterId: number };
    /** 预告规则（`isModelRewardCell` 读它算「这一格站不站卡牌」）。 */
    chapter?: { previewRules?: readonly unknown[] };
    previewCellsNow?: () => number[];
    beginWrite(kind: string, cellId: number, pending: unknown, busyText: unknown,
        send: () => string, handle: Handle): void;
    handleUnlockOnly(site: { cellId: number }, tip?: string): Promise<void>;
    handleUnlockThenPass(site: { cellId: number; rewardId?: number; buildingId?: string },
        texts: Record<string, string>): Promise<void>;
    openRandomResourceCell(cellId: number): Promise<void>;
    finishWrite(ticketId: number, result: unknown): void;
}

/** 探针跑在 vm 里，跨 realm 的普通对象直接 deepEqual 会判「结构相同但非同一引用」⇒ 先转本 realm。 */
function plain(value: unknown): unknown {
    return JSON.parse(JSON.stringify(value ?? null));
}

/** 模型新增 `markServerCellPassed` / `publishCellsPassed`（通过地块飞入反馈）后给老桩补默认行为。 */
function normalizeProbeProgress(progress: Record<string, unknown>): Record<string, unknown> {
    const base: Record<string, unknown> = {
        isOwned: () => false, isCellUnlocked: () => false, ownedCells: [] as number[],
        markCellsUnlocked() {}, markCellsPassed() {}, markCellPassed() {},
        ...progress,
    };
    const markPassed = base.markCellsPassed as (ids?: readonly number[]) => unknown;
    const markServer = base.markServerCellPassed as ((cellId?: number) => unknown) | undefined;
    return {
        ...base,
        markCellsPassed(ids: readonly number[] = []) {
            const added = markPassed(ids);
            return Array.isArray(added) ? added : [];
        },
        markServerCellPassed(cellId?: number) {
            if (markServer) return markServer(cellId);
            // 旧桩用 `markCellPassed` 记“已通过”，真实模型改为 `markServerCellPassed` 后这里要同步副作用。
            const markCell = base.markCellPassed as ((id?: number) => unknown) | undefined;
            if (markCell) markCell(cellId);
            return true;
        },
    };
}

function probeWith(overrides: Partial<IProbe> = {}) {
    eventRequests.length = 0;
    const shown: Array<{ rewards: unknown; cell: number | null; options: unknown }> = [];
    const tips: string[] = [];
    const writes: IWriteCall[] = [];
    const probe = Object.assign(new Probe() as IProbe, {
        writeTickets: [] as unknown[],
        loadId: 1,
        interactionId: 0,
        pendingFixedResourceCells: new Set<number>(),
        pendingRandomResourceCells: new Set<number>(),
        progress: normalizeProbeProgress({}),
        map: { chapterId: 1 },
        chapter: {},
        // 入口方法里的请求：测试只关心回包回调，记下来手动喂（链式会追加第二条）。
        beginWrite(kind: string, cellId: number, _pending: unknown, busyText: unknown,
            send: () => string, next: Handle) {
            writes.push({ kind, cellId, busyText, send, handle: next });
        },
        patrolReportCell(site: { cellId: number }) { return site.cellId; },
        previewCellsNow: () => [],
        canAffordUnlock: () => true,
        tryRandomResourceOpen: () => true,
        persistProgress() {}, refreshWalletFromServer() {},
        publishCellsPassed() {},
        mergeServerState: async () => {},
        emitStateChange() {}, requireChapter() { return {}; },
        showRewards(rewards: unknown, cell: number | null, options?: unknown) {
            shown.push({ rewards, cell, options });
        },
        showTip(text: string) { tips.push(text); },
        ...overrides,
        progress: normalizeProbeProgress((overrides.progress ?? {}) as Record<string, unknown>),
    });
    return {
        probe, shown, tips, writes,
        deliver(result: unknown) {
            const last = writes[writes.length - 1];
            assert.ok(last, '入口没有调用 beginWrite');
            return last.handle(result, {});
        },
    };
}

test('解锁奖励：成功回包才展示，失败与过期回包都不展示', async () => {
    const rewards = [{ resId: 9, amount: 5 }];

    const ok = probeWith();
    await ok.probe.handleUnlockOnly({ cellId: 2 }, '');
    ok.deliver({ ok: true, rewards, unlockedCellIds: [2] });
    assert.deepEqual(plain(ok.shown.map(entry => entry.rewards)), [rewards]);
    assert.equal(ok.shown[0].cell, 2, '奖励要带来源格');

    const failed = probeWith();
    await failed.probe.handleUnlockOnly({ cellId: 2 }, '');
    failed.deliver({ ok: false, reason: 'rejected' });
    assert.deepEqual(failed.shown, [], '服务端拒绝不许发奖');

    // 过期回包：交互号变了 ⇒ finishWrite 在竞态校验处丢弃，不落到回调。
    const handle = (): boolean => { throw new Error('过期回包不许进回调'); };
    const coordinator = new TerritoryWriteCoordinator();
    coordinator.writeTickets.push({
        id: 1, kind: TERRITORY_WRITE_KIND.Unlock, cellId: 2, pending: null,
        loadId: 1, requestId: 0, exitBusy: null, sentAt: 0, handle,
    });
    coordinator.interactionId = 7;
    coordinator.finishWrite(1, { ok: true, rewards }, {
        emitStateChange() {},
        setBusy() {},
        currentLoadId: () => 1,
        chapterLabel: () => 1,
    });
    assert.equal(coordinator.writeTickets.length, 0, '过期票据要被摘掉');
    assert.deepEqual(plain(rewards).length, 1, '奖励数据本身不变');
});

test('随机格：默认 chest:false，本账号第一格 popup:true', async () => {
    const rewards = [{ resId: 9, amount: 5 }];

    const later = probeWith({
        progress: {
            isOwned: () => false, isCellUnlocked: () => false, ownedCells: [9],
            markCellsUnlocked() {}, markCellsPassed() {}, markCellPassed() {},
        },
    });
    await later.probe.openRandomResourceCell(2);
    later.deliver({ ok: true, rewards, unlockedCellIds: [2] });
    assert.deepEqual(plain(later.shown[0].options), { chest: false }, '随机格默认不弹窗、只喷资源');

    const first = probeWith();
    await first.probe.openRandomResourceCell(2);
    first.deliver({ ok: true, rewards, unlockedCellIds: [2] });
    assert.deepEqual(plain(first.shown[0].options), { chest: false, popup: true }, '新手引导 2-2：第一格要弹奖励窗');
});

test('固定资源点：默认开箱；银币宝箱按 rewardId 单独打标', async () => {
    const rewards = [{ resId: 9, amount: 5 }];
    const texts = { unlocked: '', unlockFailed: '', claimed: '', claimFailed: '' };

    // 两步式第二步：格子已解锁 ⇒ 走 `pass` 分支。
    const unlocked = {
        isOwned: () => false, isCellUnlocked: () => true, ownedCells: [] as number[],
        markCellsUnlocked() {}, markCellsPassed() {}, markCellPassed() {},
    };

    const card = probeWith({ progress: unlocked });
    await card.probe.handleUnlockThenPass({ cellId: 2, rewardId: 1011 }, texts);
    card.deliver({ ok: true, rewards });
    assert.equal(card.shown[0].options, undefined, '卡牌碎片宝箱仍走默认开箱');

    const silver = probeWith({ progress: { ...unlocked } });
    await silver.probe.handleUnlockThenPass({ cellId: 2, rewardId: 1023 }, texts);
    silver.deliver({ ok: true, rewards });
    assert.deepEqual(plain(silver.shown[0].options), { silverChest: true }, '银币宝箱要打上 silverChest');
});

/**
 * 站模型格「跳过开箱」（2026-12-14 第 199 批）：
 * > 「银币足够，点击就直接跳过宝箱动画，播放卡牌碎片粒子动画即可。」
 *
 * 判据与第 198 批「不显示宝箱 icon」同源（`territoryCellHostsModel`）：
 * ① 建筑 id 以 `3` 开头；② 预告表在这格配了卡牌形象（332 / 249 现在 `buildingId` 仍是空串）。
 */
test('站模型格（建筑 id 3 开头 / 站卡牌）：领奖跳过开箱，只飞碎片', async () => {
    const rewards = [{ resId: 1011, amount: 2 }];
    const texts = { unlocked: '', unlockFailed: '', claimed: '', claimFailed: '' };
    const unlocked = {
        isOwned: () => false, isCellUnlocked: () => true, ownedCells: [] as number[],
        markCellsUnlocked() {}, markCellsPassed() {}, markCellPassed() {},
    };

    const model = probeWith({ progress: unlocked });
    await model.probe.handleUnlockThenPass({ cellId: 332, rewardId: 3002, buildingId: '3001' }, texts);
    model.deliver({ ok: true, rewards });
    assert.deepEqual(plain(model.shown[0].options), { shards: true },
        '3 开头的建筑 id ⇒ 没有宝箱可开，只飞卡牌碎片');

    // 332 / 249 现在 `buildingId = ""`：靠预告表的卡牌形象兜住同一条口径。
    const card = probeWith({
        progress: unlocked,
        chapter: { previewRules: [{ previewId: 13, type: 2, target: 249, requirePreviewId: 7, cardId: 68011 }] },
        previewCellsNow: () => [249],
    });
    await card.probe.handleUnlockThenPass({ cellId: 249, rewardId: 3001 }, texts);
    card.deliver({ ok: true, rewards });
    assert.deepEqual(plain(card.shown[0].options), { shards: true }, '站着水手菇 ⇒ 同样只飞碎片');

    // 普通固定宝箱格不受牵连：仍旧走开箱表演（options 缺省）。
    const plainChest = probeWith({ progress: unlocked });
    await plainChest.probe.handleUnlockThenPass({ cellId: 306, rewardId: 1011 }, texts);
    plainChest.deliver({ ok: true, rewards });
    assert.equal(plainChest.shown[0].options, undefined, '没有模型的宝箱格照旧演开箱');

    // 银币宝箱的独立打开动画优先（先判 rewardId），不会被 shards 抢走。
    const silver = probeWith({ progress: unlocked });
    await silver.probe.handleUnlockThenPass({ cellId: 2, rewardId: 1023, buildingId: '3001' }, texts);
    silver.deliver({ ok: true, rewards });
    assert.deepEqual(plain(silver.shown[0].options), { silverChest: true },
        '银币宝箱先被 rewardId 接走（它的「跳过开箱」本来就是独立动画）');
});

/**
 * 固定宝箱 `rewardId` 以 `3` 开头（2026-12-15 第 232 批）：
 * > 「格子 id 332 和 249 的固定宝箱奖励特殊处理下，当奖励类型的 id 是 3 开头时，不展示宝箱，
 * >  点击直接播放奖励。」
 *
 * 锁定态一次点击：解锁回包落地后立刻链式发通关，奖励只在通关回包后展示；普通固定宝箱仍两步。
 */
test('固定宝箱 rewardId 3 开头：锁着点一次 = 解锁后自动通关，直接播奖励', async () => {
    const rewards = [{ resId: 1011, amount: 10 }];
    const texts = { unlocked: '', unlockFailed: '', claimed: '', claimFailed: '' };
    let unlocked = false;
    let passed = false;
    const progress = {
        isOwned: () => false,
        isCellUnlocked: () => unlocked,
        ownedCells: [] as number[],
        markCellsUnlocked() { unlocked = true; },
        markCellsPassed() { passed = true; },
        markCellPassed() { passed = true; },
    };

    const chained = probeWith({ progress });
    await chained.probe.handleUnlockThenPass({ cellId: 332, rewardId: 3001 }, texts);
    assert.equal(chained.writes.length, 1, '第一步只发解锁');
    assert.equal(chained.writes[0].kind, 'unlock');
    chained.deliver({ ok: true, unlockedCellIds: [332] });
    assert.equal(chained.writes.length, 2, 'rewardId 3 开头 ⇒ 解锁回包后自动链式发通关');
    assert.equal(chained.writes[1].kind, 'pass');
    assert.equal(chained.shown.length, 0, '还没通关回包不许提前播奖励');
    chained.deliver({ ok: true, rewards });
    assert.deepEqual(plain(chained.shown.map(entry => entry.rewards)), [rewards]);
    assert.equal(chained.shown[0].cell, 332);
    assert.deepEqual(plain(chained.shown[0].options), { shards: true },
        '模型格直接播奖励（只飞碎片），不演开箱');
    assert.equal(unlocked, true, '解锁回包要记账');
    assert.equal(passed, true, '通关回包要记已通过');

    // 普通固定宝箱（rewardId 非 3 开头）：保持两步式，解锁回包不自动发通关。
    let normalUnlocked = false;
    const normal = probeWith({
        progress: {
            isOwned: () => false, isCellUnlocked: () => normalUnlocked, ownedCells: [] as number[],
            markCellsUnlocked() { normalUnlocked = true; }, markCellsPassed() {}, markCellPassed() {},
        },
    });
    await normal.probe.handleUnlockThenPass({ cellId: 306, rewardId: 1011 }, texts);
    normal.deliver({ ok: true, unlockedCellIds: [306] });
    assert.equal(normal.writes.length, 1, '普通固定资源点仍要玩家再点一次才通关');
    assert.equal(normal.shown.length, 0);

    // 已解锁态（老存档停在解锁未领）：点一下直接播奖励，不重复解锁。
    let oldUnlocked = false;
    const legacy = probeWith({
        progress: {
            isOwned: () => false, isCellUnlocked: () => true, ownedCells: [] as number[],
            markCellsUnlocked() { oldUnlocked = true; }, markCellsPassed() {}, markCellPassed() {},
        },
    });
    await legacy.probe.handleUnlockThenPass({ cellId: 249, rewardId: 3002 }, texts);
    assert.equal(legacy.writes.length, 1);
    assert.equal(legacy.writes[0].kind, 'pass');
    legacy.deliver({ ok: true, rewards });
    assert.deepEqual(plain(legacy.shown[0].options), { shards: true });
});

test('更换阵容引导（§232）：激活 332 通关成功才上报旁支 D21，且只上报一次', async () => {
    const rewards = [{ resId: 1011, amount: 10 }];
    const texts = { unlocked: '', unlockFailed: '', claimed: '', claimFailed: '' };

    // 锁着点一次：解锁成功只登记第二段，通关回包成功才上报 D21（奖励展示之后）。
    let unlocked = false;
    const chained = probeWith({
        progress: {
            isOwned: () => false, isCellUnlocked: () => unlocked, ownedCells: [] as number[],
            markCellsUnlocked() { unlocked = true; }, markCellsPassed() {}, markCellPassed() {},
        },
    });
    await chained.probe.handleUnlockThenPass({ cellId: 332, rewardId: 3001 }, texts);
    chained.deliver({ ok: true, unlockedCellIds: [332] });
    assert.equal(chained.writes.length, 2, 'rewardId 3 开头链式发通关');
    assert.deepEqual(eventRequests, [], '解锁回包成功但未通关，不许提前上报');
    chained.deliver({ ok: true, rewards });
    assert.deepEqual(eventRequests, [LINEUP_GUIDE_DIALOG], '332 通关成功上报一次旁支 D21');
    assert.deepEqual(plain(chained.shown.map(entry => entry.rewards)), [rewards], '奖励照常展示');

    // 通关回包失败：不记通过、不上报。
    let failedUnlocked = false;
    const failed = probeWith({
        progress: {
            isOwned: () => false, isCellUnlocked: () => failedUnlocked, ownedCells: [] as number[],
            markCellsUnlocked() { failedUnlocked = true; }, markCellsPassed() {}, markCellPassed() {},
        },
    });
    await failed.probe.handleUnlockThenPass({ cellId: 332, rewardId: 3001 }, texts);
    failed.deliver({ ok: true, unlockedCellIds: [332] });
    failed.deliver({ ok: false, reason: 'rejected' });
    assert.deepEqual(eventRequests, [], '通关回包失败不许上报');

    // 已解锁的老存档路径（直接走通关）：成功同样上报且一次。
    let passed = false;
    const legacy = probeWith({
        progress: {
            isOwned: () => false, isCellUnlocked: () => true, ownedCells: [] as number[],
            markCellsUnlocked() {}, markCellsPassed() { passed = true; }, markCellPassed() { passed = true; },
        },
    });
    await legacy.probe.handleUnlockThenPass({ cellId: 332, rewardId: 3001 }, texts);
    assert.equal(legacy.writes.length, 1);
    assert.equal(legacy.writes[0].kind, 'pass');
    legacy.deliver({ ok: true, rewards });
    assert.deepEqual(eventRequests, [LINEUP_GUIDE_DIALOG], '已解锁路径通关成功也上报一次');
    assert.equal(passed, true);

    // 非 332 固定资源格（249 / 306）成功：不上报。
    const other = probeWith({
        progress: {
            isOwned: () => false, isCellUnlocked: () => true, ownedCells: [] as number[],
            markCellsUnlocked() {}, markCellsPassed() {}, markCellPassed() {},
        },
    });
    await other.probe.handleUnlockThenPass({ cellId: 249, rewardId: 3002 }, texts);
    other.deliver({ ok: true, rewards });
    assert.deepEqual(eventRequests, [], '非 332 格不许上报更换阵容引导');

    const otherLocked = probeWith({
        progress: {
            isOwned: () => false, isCellUnlocked: () => false, ownedCells: [] as number[],
            markCellsUnlocked() {}, markCellsPassed() {}, markCellPassed() {},
        },
    });
    await otherLocked.probe.handleUnlockThenPass({ cellId: 306, rewardId: 1011 }, texts);
    otherLocked.deliver({ ok: true, unlockedCellIds: [306] });
    assert.deepEqual(eventRequests, [], '非 332 格解锁成功也不上报');
});
