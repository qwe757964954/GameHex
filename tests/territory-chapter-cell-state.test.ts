/**
 * 章节格子解锁 / 通关（`open` 表 `unlockCell` / `passCell` 条件）的数据链路回归网。
 *
 * 四段：
 *   A. 纯模型 `TerritoryChapterCellProgress`：快照并集合并、通关格算已解锁、非法值忽略；
 *   B. 账号级仓库 `TerritoryChapterCellStateRepository`：登录绑定、按章拉取去重、
 *      在途回包作废、四类推送增量、变化才广播 `TerritoryCellEvent.StateChanged`；
 *   C. 网关适配器（沙箱跑真源码）：`CmdCityChapterCellInfoRspMsg` 位图解码、
 *      `CmdCityChapterUnlockCellRspMsg`（cellId 数组）、`PassCellRsp` / `PassCellBroMsg`；
 *   D. 接线守卫：登录同步、功能锁与入口闸门随 `StateChanged` 重算。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import {
    TerritoryChapterCellProgress,
    type ITerritoryChapterCellSnapshot,
} from '../assets/script/app/territory/model/TerritoryChapterCellProgress';
import { decodeCellBitSet, encodeCellBitSet } from '../assets/script/app/territory/model/TerritoryCellBitSet';
import {
    TerritoryChapterCellStateRepository,
} from '../assets/script/app/territory/application/TerritoryChapterCellStateRepository';
import type {
    ITerritoryChapterCellGateway,
    TerritoryChapterCellUpdate,
} from '../assets/script/app/territory/application/TerritoryChapterCellStateGateway';
import { TerritoryCellEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import { loadTsModule } from './helpers/cc-sandbox';
import { readSource } from './helpers/source-text';

// ============================================================
// A. 纯模型
// ============================================================

test('TerritoryChapterCellProgress：快照并集合并，通关格视为已解锁', () => {
    const progress = new TerritoryChapterCellProgress();
    assert.equal(progress.hasChapter(1), false);
    assert.equal(progress.isCellUnlocked(1, 3), false);

    assert.equal(progress.applySnapshot(1, { unlockCells: [1, 2], passCells: [5] }), true);
    assert.equal(progress.hasChapter(1), true);
    assert.equal(progress.isCellUnlocked(1, 1), true);
    assert.equal(progress.isCellUnlocked(1, 5), true, '通关格也要算已解锁（与领地存档口径一致）');
    assert.equal(progress.isCellPassed(1, 1), false, '只解锁不算通关');
    assert.equal(progress.isCellPassed(1, 5), true);
    assert.equal(progress.hasChapter(2), false);

    // 重复同一份快照：已加载且无新增 ⇒ false（不触发多余广播）
    assert.equal(progress.applySnapshot(1, { unlockCells: [1, 2], passCells: [5] }), false);

    // 增量先到、后到的快照缺少它：并集合并，不能冲掉在途增量
    assert.equal(progress.addUnlocked(1, [7]), true);
    assert.equal(progress.addUnlocked(1, [7]), false, '重复解锁不算变化');
    assert.equal(progress.applySnapshot(1, { unlockCells: [8], passCells: [] }), true);
    assert.equal(progress.isCellUnlocked(1, 7), true, '后到的快照不能冲掉先到的增量');
    assert.equal(progress.isCellUnlocked(1, 8), true);
    assert.equal(progress.isCellPassed(1, 5), true, '后到的 passCells 为空也不能清掉已通关');

    // addPassed 同时让格子可视为已解锁；增量不等于快照已加载
    assert.equal(progress.addPassed(2, [9]), true);
    assert.equal(progress.hasChapter(2), false, '只有推送增量时还没拉到章节快照');
    assert.equal(progress.isCellPassed(2, 9), true);
    assert.equal(progress.isCellUnlocked(2, 9), true);

    // 非法章节 / 格子
    assert.equal(progress.applySnapshot(0, { unlockCells: [1], passCells: [] }), false);
    assert.equal(progress.addUnlocked(-1, [1]), false);
    assert.equal(progress.isCellUnlocked(0, 1), false);
    assert.equal(progress.isCellPassed(1, -1), false);

    progress.clear();
    assert.equal(progress.hasChapter(1), false);
    assert.equal(progress.isCellUnlocked(1, 1), false);
});

// ============================================================
// B. 账号级仓库
// ============================================================

function listenCellChanges(target: object): { readonly count: number; stop: () => void } {
    let count = 0;
    EventMgr.instance.on(TerritoryCellEvent.StateChanged, () => { count += 1; }, target);
    return {
        get count() { return count; },
        stop: () => EventMgr.instance.offTarget(target),
    };
}

test('仓储：bindOwner 后按章节拉取位图，已拉章节不重复请求，变化才广播', async () => {
    const fetched: number[] = [];
    let listener: ((update: TerritoryChapterCellUpdate) => void) | null = null;
    const gateway: ITerritoryChapterCellGateway = {
        async fetchCells(chapter) {
            fetched.push(chapter);
            if (chapter === 1) return { unlockCells: [1, 2], passCells: [5] };
            if (chapter === 2) return { unlockCells: [10], passCells: [] };
            return null;
        },
        subscribe(next) {
            listener = next;
            return () => { listener = null; };
        },
    };
    const repository = TerritoryChapterCellStateRepository.create(gateway);
    const target = {};
    const targetEvents = listenCellChanges(target);
    try {
        assert.equal(repository.isBound, false);
        await repository.syncChapters([1, 2]);
        assert.deepEqual(fetched, [], '未绑定账号不拉取');

        repository.bindOwner('role-1', 'server-1');
        assert.equal(repository.isBound, true);
        await repository.syncChapters([1, 2, 2, 0, -1, 1]);
        assert.deepEqual(fetched, [1, 2], '每个已持有章节只请求一次，非法章节跳过');
        assert.equal(targetEvents.count, 2, '每章首次快照各广播一次');
        assert.equal(repository.hasChapter(1), true);
        assert.equal(repository.hasChapter(3), false);
        assert.equal(repository.isCellUnlocked(1, 1), true);
        assert.equal(repository.isCellUnlocked(1, 5), true, '通关格算已解锁');
        assert.equal(repository.isCellPassed(1, 5), true);
        assert.equal(repository.isCellUnlocked(1, 9), false);

        await repository.syncChapters([1, 2]);
        assert.deepEqual(fetched, [1, 2], '已拉到的章节不再请求');
        assert.equal(targetEvents.count, 2, '无变化不广播');

        // 推送增量：解锁多个格子（一次点解锁返回多个 cellId）
        listener!({ kind: 'unlock', levelChapter: 1, cellIds: [9, 10] });
        assert.equal(repository.isCellUnlocked(1, 9), true);
        assert.equal(repository.isCellUnlocked(1, 10), true);
        assert.equal(repository.isCellPassed(1, 9), false, '解锁不等于通关');
        assert.equal(targetEvents.count, 3);
        listener!({ kind: 'unlock', levelChapter: 1, cellIds: [9] });
        assert.equal(targetEvents.count, 3, '重复增量不广播');

        listener!({ kind: 'pass', levelChapter: 1, cellIds: [12] });
        assert.equal(repository.isCellPassed(1, 12), true);
        assert.equal(repository.isCellUnlocked(1, 12), true);
        assert.equal(targetEvents.count, 4);

        // 后续快照并集，不冲掉增量
        listener!({ kind: 'snapshot', levelChapter: 1, snapshot: { unlockCells: [1, 2], passCells: [5] } });
        assert.equal(repository.isCellUnlocked(1, 9), true, '快照缺失增量也不能冲掉');
        assert.equal(repository.isCellPassed(1, 12), true);
        assert.equal(targetEvents.count, 4, '没有新增不广播');
    } finally {
        targetEvents.stop();
    }
});

test('仓储：在途请求去重，换账号后旧回包作废，解绑后忽略推送', async () => {
    const fetched: number[] = [];
    let calls = 0;
    let settleFirst: ((snapshot: ITerritoryChapterCellSnapshot) => void) | null = null;
    let listener: ((update: TerritoryChapterCellUpdate) => void) | null = null;
    const gateway: ITerritoryChapterCellGateway = {
        fetchCells(chapter) {
            fetched.push(chapter);
            calls += 1;
            if (calls === 1) {
                return new Promise<ITerritoryChapterCellSnapshot>((resolve) => { settleFirst = resolve; });
            }
            return Promise.resolve({ unlockCells: [2], passCells: [] });
        },
        subscribe(next) {
            listener = next;
            return () => { listener = null; };
        },
    };
    const repository = TerritoryChapterCellStateRepository.create(gateway);
    const target = {};
    const events = listenCellChanges(target);
    try {
        repository.bindOwner('role-A', 'server-1');
        const first = repository.syncChapters([1]);
        const second = repository.syncChapters([1]);
        assert.deepEqual(fetched, [1], '同一章在途请求合并，不重复发');
        await second;

        repository.bindOwner('role-B', 'server-1');
        settleFirst!({ unlockCells: [1], passCells: [] });
        await first;
        assert.equal(repository.hasChapter(1), false, 'A 的回包不能落进 B 的仓库');
        assert.equal(repository.isCellUnlocked(1, 1), false);
        assert.equal(events.count, 0, '作废回包不广播');

        await repository.syncChapters([1]);
        assert.deepEqual(fetched, [1, 1], 'B 绑定后要重新拉取');
        assert.equal(repository.hasChapter(1), true);
        assert.equal(repository.isCellUnlocked(1, 2), true);
        assert.equal(repository.isCellUnlocked(1, 1), false, 'B 只拿到自己的位图');
        assert.equal(events.count, 1);

        repository.bindOwner('', 'server-1');
        assert.equal(repository.isBound, false, '身份为空视为未绑定');
        repository.clear();
        assert.equal(repository.hasChapter(1), false, 'clear 清掉内存快照');
        listener!({ kind: 'unlock', levelChapter: 1, cellIds: [4] });
        assert.equal(repository.isCellUnlocked(1, 4), false, '未绑定忽略推送');

        repository.bindOwner('role-C', 'server-1');
        const before = fetched.length;
        listener!({ kind: 'unlock', levelChapter: 1, cellIds: [6] });
        assert.equal(repository.isCellUnlocked(1, 6), true, '重新绑定后增量生效');
        assert.equal(fetched.length, before, '推送不需要发请求');
    } finally {
        events.stop();
    }
});

// ============================================================
// C. 网关适配器（沙箱跑真源码）
// ============================================================

interface IGatewayModule {
    readChapterCellSnapshot(msg: unknown): ITerritoryChapterCellSnapshot | null;
    GameNetTerritoryChapterCellStateGateway: new () => ITerritoryChapterCellGateway;
}

function loadGateway() {
    const events = new Map<string, Array<{ caller: unknown; handler: (msg: unknown) => void }>>();
    const sentPayloads: unknown[] = [];
    const warnings: string[] = [];
    let sendCount = 0;
    let status = 'ok';
    let reply: unknown = {};

    class RequestTerritoryCellInfo {
        constructor(
            public payload: unknown,
            public caller: unknown,
            public callback: (rsp: unknown) => void,
        ) {}
    }

    const loaded = loadTsModule<IGatewayModule>('assets/script/app/territory/application/TerritoryChapterCellStateGateway.ts', {
        modules: {
            '/GameNet': { GameNet: {
                sendRequest: async (make: () => RequestTerritoryCellInfo) => {
                    const request = make();
                    sendCount += 1;
                    sentPayloads.push(request.payload);
                    if (status === 'ok') request.callback(reply);
                    return status;
                },
                instance: {
                    addEvent(name: string, caller: unknown, handler: (msg: unknown) => void) {
                        const list = events.get(name) ?? [];
                        list.push({ caller, handler });
                        events.set(name, list);
                    },
                    removeEvent(name: string, caller: unknown, handler: (msg: unknown) => void) {
                        const list = events.get(name) ?? [];
                        const kept = list.filter((entry) => !(entry.caller === caller && entry.handler === handler));
                        if (kept.length) events.set(name, kept);
                        else events.delete(name);
                    },
                },
            } },
            '/RequestTerritoryCellInfoMsg': { RequestTerritoryCellInfo },
            '/TerritoryCellBitSet': { decodeCellBitSet },
            '/RequestGuard': { NetRequestStatus: { Ok: 'ok', Failed: 'failed' } },
            '/Timeouts': { READ_TIMEOUT_MS_LONG: 5000 },
        },
        globals: {
            console: { ...console, warn: (...args: unknown[]) => { warnings.push(args.map(String).join(' ')); } },
        },
    });
    assert.deepEqual(loaded.unresolved, [], '网关沙箱桩表必须完整');

    return {
        exports: loaded.exports,
        events,
        warnings,
        sentPayloads,
        get sendCount() { return sendCount; },
        setReply(next: unknown) { reply = next; },
        setStatus(next: string) { status = next; },
        emit(name: string, msg: unknown) {
            const list = [...(events.get(name) ?? [])];
            for (const entry of list) entry.handler.call(entry.caller, msg);
        },
    };
}

/** 沙箱里的数组/对象原型属于另一个 realm，`deepEqual` 前先转成本 realm 的纯数据。 */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

test('网关：位图快照解码 unlockCells/passCells，坏数据返回 null 并告警', () => {
    const h = loadGateway();
    const reader = h.exports.readChapterCellSnapshot;
    const snapshot = reader({
        levelChapter: 1,
        unlockCells: encodeCellBitSet([1, 5, 63]),
        passCells: encodeCellBitSet([9]),
    });
    assert.deepEqual(plain(snapshot), { unlockCells: [1, 5, 63], passCells: [9] });
    assert.deepEqual(plain(reader({ levelChapter: 1 })), { unlockCells: [], passCells: [] });
    assert.equal(reader(null), null);
    assert.equal(reader({ unlockCells: 'bad', passCells: [] }), null);
    assert.equal(h.warnings.length, 1, '位图解析失败要告警，不能静默当成空');
});

test('网关：fetchCells 走 RequestTerritoryCellInfo 发 CmdCityChapterCellInfoReqMsg；失败返回 null', async () => {
    const h = loadGateway();
    const gateway = new h.exports.GameNetTerritoryChapterCellStateGateway();
    h.setReply({
        levelChapter: 1,
        unlockCells: encodeCellBitSet([1, 2]),
        passCells: encodeCellBitSet([7]),
    });
    assert.deepEqual(plain(await gateway.fetchCells(1)), { unlockCells: [1, 2], passCells: [7] });
    assert.deepEqual(plain(h.sentPayloads), [{ levelChapter: 1 }]);

    assert.equal(await gateway.fetchCells(0), null);
    assert.equal(h.sendCount, 1, '非法章节不发请求');

    h.setStatus('failed');
    assert.equal(await gateway.fetchCells(2), null);
    assert.equal(h.sendCount, 2);
});

test('网关：订阅四个协议增量，succ!=1 忽略，退订后不再回调', () => {
    const h = loadGateway();
    const gateway = new h.exports.GameNetTerritoryChapterCellStateGateway();
    const updates: TerritoryChapterCellUpdate[] = [];
    const stop = gateway.subscribe((update) => { updates.push(update); });
    assert.deepEqual([...h.events.keys()].sort(), [
        'CmdCityChapterCellInfoRspMsg',
        'CmdCityChapterPassCellBroMsg',
        'CmdCityChapterPassCellRspMsg',
        'CmdCityChapterUnlockCellRspMsg',
    ].sort());

    h.emit('CmdCityChapterCellInfoRspMsg', {
        levelChapter: 1,
        unlockCells: encodeCellBitSet([3]),
        passCells: encodeCellBitSet([4]),
    });
    h.emit('CmdCityChapterUnlockCellRspMsg', { levelChapter: 1, cellId: [10, 11], succ: 1 });
    h.emit('CmdCityChapterUnlockCellRspMsg', { levelChapter: 1, cellId: [12], succ: 0 });
    h.emit('CmdCityChapterUnlockCellRspMsg', { levelChapter: 0, cellId: [13], succ: 1 });
    h.emit('CmdCityChapterPassCellRspMsg', { levelChapter: 2, cellId: 14, succ: 1 });
    h.emit('CmdCityChapterPassCellRspMsg', { levelChapter: 2, cellId: 15, succ: 2 });
    h.emit('CmdCityChapterPassCellBroMsg', { levelChapter: 2, cellId: [16, 17] });
    h.emit('CmdCityChapterCellInfoRspMsg', { levelChapter: 0, unlockCells: [], passCells: [] });

    assert.deepEqual(plain(updates), [
        { kind: 'snapshot', levelChapter: 1, snapshot: { unlockCells: [3], passCells: [4] } },
        { kind: 'unlock', levelChapter: 1, cellIds: [10, 11] },
        { kind: 'pass', levelChapter: 2, cellIds: [14] },
        { kind: 'pass', levelChapter: 2, cellIds: [16, 17] },
    ]);

    stop();
    assert.equal(h.events.size, 0, '退订要解除四个协议事件');
});

// ============================================================
// D. 接线守卫
// ============================================================

test('★接线：登录绑定账号 → 章节变化同步格子 → 功能锁 / 入口随 StateChanged 重算', () => {
    const postLogin = readSource('assets/script/app/bootstrap/login/PostLoginComposition.ts');
    assert.match(postLogin, /configureTerritoryChapterCellStateGateway\(\(\) => new GameNetTerritoryChapterCellStateGateway\(\)\)/);
    assert.match(postLogin, /cellState\.bindOwner\(owner\.roleId, owner\.serverId\)/, '登录要绑定账号作用域');
    assert.match(postLogin, /cellState\.clear\(\)/, '无身份时要清空快照，避免沿用上一个账号');
    assert.match(postLogin, /repository\.subscribe\(\(\) => \{[\s\S]*?cellState\.syncChapters\(chapters\)/,
        '章节列表变化后要遍历新章节拉格子位图');
    assert.match(postLogin, /repository\.refresh\(\)[\s\S]*?cellState\.syncChapters\(chapters\)/,
        '登录后首次章节快照也要触发拉取');

    const featureAccess = readSource('assets/script/app/main/MainFeatureAccess.ts');
    assert.match(featureAccess, /readTerritoryChapterCellState\(\)/);
    assert.match(featureAccess, /isChapterCellUnlocked: \(chapter: number, cellId: number\) =>/);
    assert.match(featureAccess, /isChapterCellPassed: \(chapter: number, cellId: number\) =>/);

    const list = readSource('assets/script/app/main/MainEntranceList.ts');
    assert.match(list, /EventMgr\.instance\.on\(TerritoryCellEvent\.StateChanged, this\.onChapterCellStateChanged, this\)/);
    assert.match(list, /private onChapterCellStateChanged = \(\): void => \{\s*void this\.reload\(\);/);
    assert.match(list, /EventMgr\.instance\.offTarget\(this\)/, '销毁时要解除监听');
    assert.match(list, /isChapterCellUnlocked: \(chapter: number, cellId: number\) =>/);
    assert.match(list, /isChapterCellPassed: \(chapter: number, cellId: number\) =>/);

    const page = readSource('assets/script/app/main/MainPage.ts');
    assert.match(page, /EventMgr\.instance\.on\(TerritoryCellEvent\.StateChanged, this\.onChapterCellStateChanged, this\)/);
    assert.match(page, /private readonly onChapterCellStateChanged = \(\): void => \{\s*this\.refreshOpenGates\(\);[\s\S]*?this\.syncChapterPanel\(panel\)/);
    assert.match(page, /panel\.updatePassedCells\(chapterId, cells\.passed\)/);
    assert.match(page, /isChapterCellUnlocked: \(chapter: number, cellId: number\) =>/);
    assert.match(page, /isChapterCellPassed: \(chapter: number, cellId: number\) =>/);

    const tabs = readSource('assets/script/app/bootstrap/main/MainTabsComposition.ts');
    assert.match(tabs, /this\.listen\(TerritoryCellEvent\.StateChanged, this\.onChapterCellStateChanged\)/);
    assert.match(tabs, /private readonly onChapterCellStateChanged = \(\): void => \{\s*void this\.refreshFeatureLocks\(\);/);

    const composition = readSource('assets/script/app/bootstrap/main/MainPageComposition.ts');
    assert.match(composition, /this\.listen\(TerritoryCellEvent\.StateChanged, this\.onChapterCellStateChanged\)/);
    const handler = composition.slice(composition.indexOf('private readonly onChapterCellStateChanged = (): void => {'));
    assert.match(handler.slice(0, 500),
        /this\.refreshTerritoryChapterEntry\(\);\s*void this\.refreshRoleFeatureLocks\(\);\s*this\.refreshAdventureLocks\(\);/,
        '章节格子变化要同时刷新章节入口、角色导航锁、挑战页卡片锁');
});
