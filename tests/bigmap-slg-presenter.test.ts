import { createControllerContext } from './helpers/controller-context';
import type { BigMapController as BigMapControllerType } from '../assets/script/app/bigmap/application/BigMapController';
import { loadBigMapController } from './helpers/bigmap-controller';
import { afterEach } from 'node:test';

const { BigMapController } = loadBigMapController();
const controllers: BigMapControllerType[] = [];
afterEach(() => { controllers.splice(0).forEach(c => c.dispose()); });
import assert from 'node:assert/strict';
import test from 'node:test';
import { BigMapModel } from '../assets/script/app/bigmap/application/BigMapModel';
import {
    BigMapSlgRepository, type IBigMapSlgGateway, type IBigMapSlgRequestBody, type IBigMapSlgRequestName,
    type IBigMapSlgRequestOutcome,
} from '../assets/script/app/bigmap/application/BigMapSlgRepository';
import { loadBigMapConfig } from './helpers/bigmap-fixtures';

const config = loadBigMapConfig();
const ID = 0xffffffff;
function harness(itemCounts?: () => ReadonlyMap<string, number>) {
    let writes = 0;
    let now = 1000;
    const calls: { name: string; body: Readonly<Record<string, number>> }[] = [];
    const home = { buildInstId: ID, buildingId: config.mainBuildingId, position: 0, level: 1, state: 0 };
    /** 回包内容；`null` = 请求没有结论（超时 / 断线）。 */
    let reply: (name: IBigMapSlgRequestName, body: IBigMapSlgRequestBody) => Promise<unknown> = async (name) => name === 'CmdSlgBuildInfoReqMsg'
        ? { info: { builds: [home], queues: [], unlockQueue: 1 } }
        : name === 'CmdSlgActionUpdateReqMsg' ? { info: { nextRevertTime: 20 } }
            : name === 'CmdSlgGameInfoReqMsg' ? { info: { maxMonsterLevel: 0, toCampId: 0 } } : {};
    const gateway: IBigMapSlgGateway = {
        request(name, body) {
            calls.push({ name, body });
            return reply(name, body).then((response): IBigMapSlgRequestOutcome => ({ status: 'ok', response }));
        },
    };
    const repo = new BigMapSlgRepository(gateway, config, () => now);
    const presenter = new BigMapModel({ config, storage: { read: () => { throw new Error('联机不能读取离线基地'); },
        write: () => { writes += 1; } }, saveKey: 'slg-test', adventureChapter: () => 10,
        now: () => now, slgRepository: repo, itemCounts });
    const controller = new BigMapController(presenter, { context: createControllerContext(), slgRepository: repo, schedule: () => () => {} });
    controller.start(); controllers.push(controller);
    return { presenter, repo, calls, home, setReply: (fn: typeof reply) => { reply = fn; },
        writes: () => writes, advance: () => { now += 2000; } };
}

test('当前缺 itemId 列的资源表仍展示背包材料，战斗奖励到账与返回世界后都读最新余额', async () => {
    const bag = new Map([['18501', 100], ['18502', 80], ['18503', 60], ['18504', 40], ['18505', 20]]);
    const h = harness(() => bag);
    await h.presenter.initializeSlg();
    const assertBar = (presenter: BigMapModel, amounts: number[]) => {
        const bar = presenter.resourceBar();
        assert.ok(bar.every((item) => item.amountKnown));
        assert.deepEqual(bar.map((item) => item.amount), amounts);
    };
    try {
        assertBar(h.presenter, [100, 80, 60, 40, 20]);
        bag.set('18501', 200);
        bag.set('18502', 160);
        bag.delete('18505');
        assertBar(h.presenter, [200, 160, 60, 40, 0]);
        const returned = harness(() => bag);
        try {
            await returned.presenter.initializeSlg();
            assertBar(returned.presenter, [200, 160, 60, 40, 0]);
        } finally { returned.presenter.dispose(); }
    } finally { h.presenter.dispose(); }
});

test('联机基地只展示服务端建筑，不读写本地存档，不自动增长资源或完成队列', async () => {
    const h = harness();
    assert.equal(h.presenter.base.buildings.length, 0);
    assert.equal(await h.presenter.initializeSlg(), true);
    assert.equal(h.presenter.base.buildings.length, 1);
    assert.equal(h.presenter.base.buildings[0].hexId, 0);
    assert.equal(h.presenter.resourceBar().every((item) => item.amountKnown === false), true);
    h.advance();
    h.presenter.tick();
    assert.equal(h.presenter.base.res.grain, 0);
    assert.equal(h.writes(), 0);
    h.presenter.dispose();
});

test('世界先显示时，基地快照未就绪仍拒绝写入，回包后通知视图刷新', async () => {
    const h = harness();
    let finish: (value: unknown) => void = () => {};
    const builds = new Promise((resolve) => { finish = resolve; });
    h.setReply(async (name) => name === 'CmdSlgBuildInfoReqMsg' ? builds
        : name === 'CmdSlgActionUpdateReqMsg' ? { info: { nextRevertTime: 20 } }
            : name === 'CmdSlgGameInfoReqMsg' ? { info: { maxMonsterLevel: 0, toCampId: 0 } } : {});
    let changes = 0;
    h.presenter.onChanged(() => { changes += 1; });
    const initializing = h.presenter.initializeSlg();
    try {
        assert.equal(h.presenter.serverBaseReady, false);
        const field = Array.from(config.buildings.values()).find((item) => item.kind === 2);
        assert.ok(field);
        assert.equal((await h.presenter.requestBuild(2, field.id)).ok, false);
        assert.equal(h.calls.filter((call) => call.name === 'CmdSlgBuildReqMsg').length, 0);
        assert.equal(h.presenter.base.buildings.length, 0);
    } finally {
        finish({ info: { builds: [h.home], queues: [], unlockQueue: 1 } });
        await initializing;
    }
    assert.equal(h.presenter.serverBaseReady, true);
    assert.equal(h.presenter.base.buildings.length, 1);
    assert.ok(changes > 0, '后台同步回包会通知已展示页面刷新');
    assert.equal(h.writes(), 0);
    h.presenter.dispose();
});

test('基地建造入口等服务端确认，队列取消用服务端实例ID，失败不回落本地规则', async () => {
    const h = harness();
    await h.presenter.initializeSlg();
    const field = Array.from(config.buildings.values()).find((item) => item.kind === 2);
    assert.ok(field);
    let finish: (value: unknown) => void = () => {};
    h.setReply(async () => new Promise((resolve) => { finish = resolve; }));
    const pending = h.presenter.requestBuild(2, field.id);
    assert.equal(h.presenter.base.buildings.length, 1);
    finish({ build: { buildInstId: 2, buildingId: field.id, position: 2, level: 1, state: 1, finishTime: 1100 },
        queue: { queueId: 1, type: 1, buildInstId: 2 } });
    assert.equal((await pending).ok, true);
    assert.equal(h.presenter.plotCells()[2].slot, 'constructing');
    h.setReply(async () => ({ buildInstId: 2 }));
    assert.equal((await h.presenter.requestCancelQueue(0)).ok, true);
    assert.equal(h.calls.at(-1)?.body.buildInstId, 2);
    assert.equal(h.presenter.plotCells()[2].slot, 'empty');
    h.setReply(async () => null);
    assert.equal((await h.presenter.requestBuild(2, field.id)).ok, false);
    assert.equal(h.presenter.plotCells()[2].slot, 'empty');
    h.presenter.dispose();
});

test('空基地 = 还没落主城：`needsMainPlacement` 走自选基地；在建主城只画一个进度环', async () => {
    const h = harness();
    // 新号服务端还没落主城 —— 离线档会自动补一座，联机档必须由玩家自己放。
    h.setReply(async () => ({ info: { builds: [], queues: [], unlockQueue: 1 } }));
    await h.presenter.initializeSlg();
    assert.equal(h.presenter.base.buildings.length, 0);
    assert.equal(h.presenter.needsMainPlacement(), true);
    assert.equal(h.presenter.plotCells().every((cell) => cell.slot === 'empty'), true);

    // 主城进队列（服务端 `state = 1`）后就不该再要求重放：占地 3 格、只有锚点报在建。
    h.setReply(async () => ({
        info: {
            // `state = 1` 表示在建：解析要求同时给 `finishTime`，否则整包被丢弃。
            builds: [{ ...h.home, state: 1, finishTime: 1100 }],
            queues: [{ queueId: 1, type: 1, buildInstId: ID }],
            unlockQueue: 1,
        },
    }));
    await h.repo.refreshBuildInfo();
    assert.equal(h.presenter.needsMainPlacement(), false);
    const cells = h.presenter.plotCells();
    const mainCells = cells.filter((cell) => cell.buildingId === config.mainBuildingId);
    assert.equal(mainCells.length, 3, '在建主城同样占 3 格');
    const constructing = mainCells.filter((cell) => cell.slot === 'constructing');
    assert.equal(constructing.length, 1, '进度环只画在锚点格');
    assert.equal(constructing[0].hexId, constructing[0].anchorHexId);
    h.presenter.dispose();
});

test('基地升级、移动、收取和队列解锁都走对应SLG请求并保留实例精度', async () => {
    const h = harness();
    await h.presenter.initializeSlg();
    const localId = h.presenter.base.buildings[0].instanceId;
    assert.equal(localId, ID, '展示直接使用服务端uint32实例，不再创建本地编号');
    h.setReply(async (name) => name === 'CmdSlgBuildUpgradeReqMsg'
        ? { build: { ...h.home, state: 2, finishTime: 1100 }, queue: { queueId: 1, type: 2, buildInstId: ID } }
        : name === 'CmdSlgBuildMoveReqMsg' ? { build: { ...h.home, position: 11 } }
            : name === 'CmdSlgBuildCollectReqMsg' ? { tlCmdGoods: [{ resId: 18501, number: '7' }] } : { unlockQueue: 2 });
    // 主城升 2 级要求「木材田-1 + 铁矿田-1 各 1 级」（策划表 `preBuild` 数组），
    // 这个假号的基地只有主城 ⇒ 本地规则就拦住，一条请求都不该发。
    const blocked = await h.presenter.requestUpgrade(localId);
    assert.equal(blocked.ok, false);
    assert.match(blocked.message, /前置|升到 1 级|需先将/);
    // 用全量确认升级完成后再移动。
    h.setReply(async () => ({ info: { builds: [h.home], queues: [], unlockQueue: 1 } }));
    await h.repo.refreshBuildInfo();
    h.setReply(async (name) => name === 'CmdSlgBuildMoveReqMsg' ? { build: { ...h.home, position: 11 } }
        : name === 'CmdSlgBuildCollectReqMsg' ? { tlCmdGoods: [{ resId: 18501, number: '7' }] } : { unlockQueue: 2 });
    assert.equal((await h.presenter.requestMove(localId, 11)).ok, true);
    assert.equal((await h.presenter.requestHarvest(localId)).ok, true);
    assert.equal((await h.presenter.requestUnlockBuildQueue()).ok, true);
    assert.equal(h.presenter.base.queueUnlocked, 2);
    assert.equal(h.writes(), 0);
    h.presenter.dispose();
});
