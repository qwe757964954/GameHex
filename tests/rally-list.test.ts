import assert from 'node:assert/strict';
import test from 'node:test';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { ScopedRequestStatus } from '../assets/script/app/net/ScopedNetSender';
import { RallyRepository, RallyRequestStatus, type IRallyGateway, type IRallyGatewayOutcome } from '../assets/script/app/rally/application/RallyRepository';
import { RallyAutoJoinModel } from '../assets/script/app/rally/model/RallyAutoJoinModel';
import { RallyTeamModel } from '../assets/script/app/rally/model/RallyTeamModel';
import { buildRallyViewState } from '../assets/script/app/rally/application/RallyViewState';
import type { IRallyConfig } from '../assets/script/app/rally/model/RallyTypes';
import { loadRallyConfig } from './helpers/rally-fixtures';

function brief(teamId: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
    return { teamId, targetId: 9001, targetLevel: 1, curCount: 1, capacity: 2, remainSeconds: 20, leaderPower: 100, leaderName: '队长', ...patch };
}

function page(teams: readonly Record<string, unknown>[], hasMore = false, nextCursor = ''): Record<string, unknown> {
    return hasMore ? { succ: 1, teams, hasMore: 1, nextCursor } : { succ: 1, teams, hasMore: 0 };
}

function ok(response: unknown): IRallyGatewayOutcome {
    return { status: ScopedRequestStatus.Ok, response };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
}

class FakeGateway implements IRallyGateway {
    readonly calls: { levelMin: number; levelMax: number; cursor: string }[] = [];
    listHandler: (levelMin: number, levelMax: number, cursor: string) => Promise<IRallyGatewayOutcome> =
        async () => ok(page([]));
    disposed = 0;
    dispose(): void { this.disposed += 1; }
    list(levelMin: number, levelMax: number, cursor: string): Promise<IRallyGatewayOutcome> {
        this.calls.push({ levelMin, levelMax, cursor });
        return this.listHandler(levelMin, levelMax, cursor);
    }
    create(): Promise<IRallyGatewayOutcome> { throw new Error('unused'); }
    join(): Promise<IRallyGatewayOutcome> { throw new Error('unused'); }
    start(): Promise<IRallyGatewayOutcome> { throw new Error('unused'); }
    disband(): Promise<IRallyGatewayOutcome> { throw new Error('unused'); }
    quit(): Promise<IRallyGatewayOutcome> { throw new Error('unused'); }
    kick(): Promise<IRallyGatewayOutcome> { throw new Error('unused'); }
    setAutoJoin(): Promise<IRallyGatewayOutcome> { throw new Error('unused'); }
    stopAutoJoin(): Promise<IRallyGatewayOutcome> { throw new Error('unused'); }
}

function create(config: IRallyConfig = loadRallyConfig(), now = 1000) {
    const gateway = new FakeGateway();
    const scope = new ResourceScope('rally-list-test');
    const repo = new RallyRepository(gateway, config, () => now, scope);
    let changed = 0;
    const off = repo.onListChanged(() => { changed += 1; });
    return { gateway, scope, repo, off, changes: () => changed };
}

test('首页 cursor=0，按请求完成时刻 + remainSeconds 生成到期时间；分页上限内可渲染', async () => {
    const h = create();
    h.gateway.listHandler = async () => ok(page([brief('701'), brief('702', { curCount: 2 })]));
    const result = await h.repo.loadList({ levelMin: 1, levelMax: 14 });
    assert.equal(result.ok, true);
    assert.deepEqual(h.gateway.calls, [{ levelMin: 1, levelMax: 14, cursor: '0' }]);
    const state = h.repo.listState;
    assert.equal(state.loaded, true);
    assert.equal(state.loading, false);
    assert.equal(state.hasMore, false);
    assert.equal(state.nextCursor, '');
    assert.equal(state.teams.length, 2);
    assert.equal(state.teams[0].expiresAt, 1020);
    assert.deepEqual({ ...state.filter }, { levelMin: 1, levelMax: 14 });
    assert.ok(h.changes() > 0);

    const config = loadRallyConfig();
    const teamModel = new RallyTeamModel({ config, selfRoleId: '100', now: () => 1000 });
    const autoJoin = new RallyAutoJoinModel({ config, now: () => 1000 });
    const view = buildRallyViewState({
        config, team: teamModel, autoJoin, list: state, listVisible: true, autoJoinVisible: false,
        now: 1005, stamina: 100, teamBusy: false, listBusy: false, autoJoinBusy: false, pendingTeamId: '',
        targetName: id => `怪${id}`, targetTiers: () => [{ memberCount: 1, pct: 3 }, { memberCount: 2, pct: 5 }],
    });
    assert.equal(view.list.teams[0].remainSeconds, 15);
    assert.equal(view.list.teams[0].canJoin, true);
    assert.equal(view.list.teams[1].canJoin, false, '满员队伍不可加入');
    assert.equal(view.list.teams[0].targetName, '怪9001');
    assert.equal(view.list.teams[1].damageBonusPct, 5);
    assert.equal(view.list.empty, false);
    assert.equal(view.list.canLoadMore, false);
});

test('每页不超过 manualJoinListLimit：超限整页作废且保留旧列表', async () => {
    const h = create();
    h.gateway.listHandler = async () => ok(page([brief('701')]));
    assert.equal((await h.repo.loadList({ levelMin: 0, levelMax: 0 })).ok, true);
    const tooMany = Array.from({ length: 16 }, (_, index) => brief(String(800 + index)));
    h.gateway.listHandler = async () => ok(page(tooMany));
    const result = await h.repo.refreshList();
    assert.deepEqual(result, { ok: false, status: RallyRequestStatus.Invalid });
    assert.equal(h.repo.listState.teams.length, 1);
    assert.equal(h.repo.listState.teams[0].teamId, '701');
    assert.equal(h.repo.listState.loading, false);
});

test('hasMore 时携带 nextCursor 加载更多并去重追加，最后一页清空游标', async () => {
    const h = create();
    h.gateway.listHandler = async () => ok(page([brief('701'), brief('702')], true, '1234567890123456789'));
    assert.equal((await h.repo.loadList({ levelMin: 0, levelMax: 0 })).ok, true);
    assert.equal(h.repo.listState.hasMore, true);
    assert.equal(h.repo.listState.nextCursor, '1234567890123456789');
    h.gateway.listHandler = async () => ok(page([brief('702'), brief('703')], false));
    assert.equal((await h.repo.loadMore()).ok, true);
    assert.deepEqual(h.gateway.calls.map(call => call.cursor), ['0', '1234567890123456789']);
    assert.deepEqual(h.repo.listState.teams.map(row => row.teamId), ['701', '702', '703']);
    assert.equal(h.repo.listState.hasMore, false);
    assert.equal(h.repo.listState.nextCursor, '');
    const exhausted = await h.repo.loadMore();
    assert.deepEqual(exhausted, { ok: false, status: RallyRequestStatus.Invalid });
    assert.equal(h.gateway.calls.length, 2);
});

test('刷新重拉第一页并整体替换旧列表；空结果保留空态', async () => {
    const h = create();
    h.gateway.listHandler = async () => ok(page([brief('701'), brief('702')], true, '900'));
    await h.repo.loadList({ levelMin: 0, levelMax: 0 });
    h.gateway.listHandler = async () => ok(page([brief('705')]));
    const result = await h.repo.refreshList();
    assert.equal(result.ok, true);
    assert.deepEqual(h.gateway.calls.at(-1), { levelMin: 0, levelMax: 0, cursor: '0' });
    assert.deepEqual(h.repo.listState.teams.map(row => row.teamId), ['705']);
    assert.equal(h.repo.listState.hasMore, false);

    h.gateway.listHandler = async () => ok(page([]));
    const empty = await h.repo.refreshList();
    assert.equal(empty.ok, true);
    assert.equal(h.repo.listState.loaded, true);
    assert.equal(h.repo.listState.teams.length, 0);
    assert.equal(h.repo.listState.hasMore, false);
});

test('坏游标/坏行整页作废；并发请求 Busy；resetList 后迟到回包不写回', async () => {
    const h = create();
    h.gateway.listHandler = async () => ok(page([brief('701')], true, ''));
    assert.deepEqual(await h.repo.refreshList(), { ok: false, status: RallyRequestStatus.Invalid });
    assert.equal(h.repo.listState.loaded, false);

    h.gateway.listHandler = async () => ok(page([brief('701'), brief('701')]));
    assert.deepEqual(await h.repo.loadList({ levelMin: 0, levelMax: 0 }), { ok: false, status: RallyRequestStatus.Invalid });
    assert.equal(h.repo.listState.teams.length, 0);

    const gate = deferred<IRallyGatewayOutcome>();
    h.gateway.listHandler = () => gate.promise;
    const pending = h.repo.loadList({ levelMin: 0, levelMax: 0 });
    assert.equal(h.repo.listState.loading, true);
    assert.deepEqual(await h.repo.refreshList(), { ok: false, status: RallyRequestStatus.Busy });
    h.repo.resetList();
    assert.equal(h.repo.listState.loaded, false);
    assert.equal(h.repo.listState.loading, false);
    gate.resolve(ok(page([brief('701')])));
    const late = await pending;
    assert.deepEqual(late, { ok: false, status: RallyRequestStatus.Unconfirmed });
    assert.equal(h.repo.listState.teams.length, 0);
    assert.equal(h.repo.listState.loaded, false);
});

test('关闭页面后迟到的列表回包丢弃；未开启列表时不发请求；过滤关闭时按不限等级查询', async () => {
    const h = create();
    const gate = deferred<IRallyGatewayOutcome>();
    h.gateway.listHandler = () => gate.promise;
    const pending = h.repo.loadList({ levelMin: 0, levelMax: 0 });
    h.scope.dispose();
    gate.resolve(ok(page([brief('701')])));
    assert.deepEqual(await pending, { ok: false, status: RallyRequestStatus.Disposed });
    assert.equal(h.repo.listState.teams.length, 0);
    assert.equal(h.gateway.disposed, 1);

    const disabledConfig: IRallyConfig = {
        ...loadRallyConfig(),
        battle: { ...loadRallyConfig().battle, manualJoinEnabled: false },
    };
    const disabled = create(disabledConfig);
    assert.deepEqual(await disabled.repo.loadList({ levelMin: 0, levelMax: 0 }), { ok: false, status: RallyRequestStatus.Invalid });
    assert.equal(disabled.gateway.calls.length, 0);

    const filterOff = create({
        ...loadRallyConfig(),
        battle: { ...loadRallyConfig().battle, manualJoinFilterEnabled: false },
    });
    filterOff.gateway.listHandler = async () => ok(page([]));
    assert.equal((await filterOff.repo.loadList({ levelMin: 3, levelMax: 5 })).ok, true);
    assert.deepEqual(filterOff.gateway.calls.at(-1), { levelMin: 0, levelMax: 0, cursor: '0' });
    assert.deepEqual({ ...filterOff.repo.listState.filter }, { levelMin: 0, levelMax: 0 });
});

test('服务端拒绝与异常输入映射为 rejected/invalid，不破坏旧列表', async () => {
    const h = create();
    h.gateway.listHandler = async () => ok(page([brief('701')]));
    await h.repo.loadList({ levelMin: 0, levelMax: 0 });
    h.gateway.listHandler = async () => ok({ succ: 0 });
    assert.deepEqual(await h.repo.refreshList(), { ok: false, status: RallyRequestStatus.Rejected });
    assert.equal(h.repo.listState.teams.length, 1);
    assert.deepEqual(await h.repo.loadList({ levelMin: 5, levelMax: 1 }), { ok: false, status: RallyRequestStatus.Invalid });
    h.gateway.listHandler = async () => ({ status: ScopedRequestStatus.Offline });
    assert.deepEqual(await h.repo.refreshList(), { ok: false, status: RallyRequestStatus.Offline });
    assert.equal(h.repo.listState.teams.length, 1);
});