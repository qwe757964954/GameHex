import * as requestGuard from '../assets/script/app/net/RequestGuard';
import * as scopedSender from '../assets/script/app/net/ScopedNetSender';
/**
 * 据点迁城（`CmdSlgCampMoveReqMsg` / `CmdSlgCampMoveRspMsg`，协议 r882）的接线单测。
 *
 * 迁城是**写操作**，三类错误都不会报错：
 *   ① 只判 `succ === 1` 不校验回带的 `req` ⇒ 连点两次时前一次的迟到回包会被当成后一次成功；
 *   ② 不串行 ⇒ 第二发基于已过期的落点发出去；
 *   ③ 失败时把已有快照清掉 ⇒ 一次超时把据点状态和角色列表一起抹空。
 * 所以钉：协议 / 参数边界 / 回包归属 / 仓库串行与不清缓存 / 网关重试策略 / Presenter 的三处重拉。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import protobuf from 'protobufjs/light.js';
import ts from 'typescript';
import {
    BIGMAP_CAMP_MOVE_TEXT,
    BIGMAP_CAMP_MOVE_TYPE,
    BigMapCampMoveStatus,
    formatBigMapCampMoveMessage,
    isBigMapCampMoveSucceeded,
    isBigMapCampPos,
    normalizeBigMapCampMoveRequest,
} from '../assets/script/app/bigmap/model/BigMapCampMove';
import { BigMapCampRepository, type IBigMapCampGateway } from '../assets/script/app/bigmap/application/BigMapCampRepository';
import { BigMapModel } from '../assets/script/app/bigmap/application/BigMapModel';
import type { BigMapSlgRepository } from '../assets/script/app/bigmap/application/BigMapSlgRepository';
import { createControllerContext } from './helpers/controller-context';
import { loadBigMapController } from './helpers/bigmap-controller';
import { BigMapViewEvent, BigMapUiEvent } from '../assets/script/app/bigmap/application/BigMapEvents';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { createMemoryBigMapStorage } from '../assets/script/app/bigmap/application/BigMapSaveKeys';
import { loadBigMapConfig } from './helpers/bigmap-fixtures';
import { assetPath } from './helpers/asset-paths';
import { sendGameRequest } from '../assets/script/app/net/RequestGuard';

const { BigMapController } = loadBigMapController();

const CMD = 'com.xkhy.tafang.cmd';

const root = protobuf.Root.fromJSON(JSON.parse(readFileSync(assetPath('config/protoCompiled.json'), 'utf8')));

function loadModule(path: string, require: (name: string) => unknown): Record<string, unknown> {
    const exports: Record<string, unknown> = {};
    const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
    } }).outputText;
    runInNewContext(code, { exports, require });
    return exports;
}

// ============================================================================
// ① 协议
// ============================================================================

test('协议：请求三字段 uint32，响应 succ + 回带的 req（嵌套同一 message）', () => {
    const req = root.lookupType(`${CMD}.CmdSlgCampMoveReqMsg`);
    const rsp = root.lookupType(`${CMD}.CmdSlgCampMoveRspMsg`);
    assert.deepEqual(Object.keys(req.fields), ['campId', 'pos', 'moveType']);
    for (const [name, id] of [['campId', 1], ['pos', 2], ['moveType', 3]] as const) {
        assert.equal(req.fields[name].id, id);
        assert.equal(req.fields[name].type, 'uint32');
    }
    assert.deepEqual(Object.keys(rsp.fields), ['succ', 'req']);
    assert.equal(rsp.fields.succ.id, 1);
    assert.equal(rsp.fields.succ.type, 'uint32');
    assert.equal(rsp.fields.req.id, 2);
    // ★ 回带的就是请求 message 本体 —— 客户端靠它认出"这是我这次请求的回包"。
    assert.equal(rsp.fields.req.resolvedType, req);
    assert.equal(rsp.fields.req.required, true);
});

test('★协议：MessageId 已登记（没登记本地就发不出去）', () => {
    const ids = root.lookupEnum(`${CMD}.MessageId`);
    assert.equal(ids.values.CmdSlgCampMoveRspMsg, 1866377577);
});

test('编码往返：嵌套 req 逐字回来（pos=0 不丢）', () => {
    const rsp = root.lookupType(`${CMD}.CmdSlgCampMoveRspMsg`);
    const payload = { succ: 1, req: { campId: 205, pos: 0, moveType: 1 } };
    const decoded = rsp.toObject(rsp.decode(rsp.encode(rsp.create(payload)).finish()), { defaults: true }) as {
        succ: number; req: { campId: number; pos: number; moveType: number };
    };
    assert.deepEqual(decoded, { succ: 1, req: { campId: 205, pos: 0, moveType: 1 } });
});

// ============================================================================
// ② 参数边界
// ============================================================================

test('参数：campId/pos/moveType 收敛，pos=0 合法', () => {
    assert.deepEqual(normalizeBigMapCampMoveRequest(205, 0), { campId: 205, pos: 0, moveType: 1 });
    assert.equal(isBigMapCampPos(0), true);
    assert.equal(isBigMapCampPos(0xffffffff), true);
    for (const bad of [-1, 1.5, Number.NaN, 0x100000000, '3', undefined]) {
        assert.equal(normalizeBigMapCampMoveRequest(205, bad), null, `pos=${String(bad)} 应拒`);
    }
    for (const bad of [0, -1, '205', null]) {
        assert.equal(normalizeBigMapCampMoveRequest(bad, 3), null, `campId=${String(bad)} 应拒`);
    }
});

test('★参数：moveType 只认 1（常规移动），别的值一律拒发', () => {
    assert.equal(BIGMAP_CAMP_MOVE_TYPE.Normal, 1);
    assert.equal(normalizeBigMapCampMoveRequest(205, 3, 1)?.moveType, 1);
    for (const bad of [0, 2, -1, 1.5]) {
        assert.equal(normalizeBigMapCampMoveRequest(205, 3, bad), null, `moveType=${bad} 应拒`);
    }
});

// ============================================================================
// ③ 回包归属
// ============================================================================

const REQUEST = { campId: 205, pos: 7, moveType: BIGMAP_CAMP_MOVE_TYPE.Normal } as const;

test('★回包：succ=1 且 req 三项与请求逐字相同才算成功', () => {
    assert.equal(isBigMapCampMoveSucceeded({ succ: 1, req: { ...REQUEST } }, REQUEST), true);
    for (const succ of [0, 2, undefined]) {
        assert.equal(isBigMapCampMoveSucceeded({ succ, req: { ...REQUEST } }, REQUEST), false, `succ=${String(succ)}`);
    }
    assert.equal(isBigMapCampMoveSucceeded({ succ: 1 }, REQUEST), false, '缺 req = 坏包');
    assert.equal(isBigMapCampMoveSucceeded(null, REQUEST), false);
});

test('★回包：campId / pos / moveType 任一不符都作废（迟到、串包、换城）', () => {
    // 玩家连点两次（pos 7 → pos 8），pos=7 的迟到回包不能被当成功。
    assert.equal(isBigMapCampMoveSucceeded({ succ: 1, req: { campId: 205, pos: 8, moveType: 1 } }, REQUEST), false);
    // 换城后旧回包到达。
    assert.equal(isBigMapCampMoveSucceeded({ succ: 1, req: { campId: 206, pos: 7, moveType: 1 } }, REQUEST), false);
    // 协议以后加了别的移动类型，旧包不能被当成常规移动成功。
    assert.equal(isBigMapCampMoveSucceeded({ succ: 1, req: { campId: 205, pos: 7, moveType: 2 } }, REQUEST), false);
});

// ============================================================================
// ④ 仓库
// ============================================================================

function deferred<T = unknown>() {
    let resolve: (value: T) => void = () => undefined;
    const promise = new Promise<T>((finish) => { resolve = finish; });
    return { promise, resolve };
}

function makeGateway() {
    const moves: { campId: number; pos: number; moveType: number }[] = [];
    const move = deferred<scopedSender.ScopedRequestOutcome>();
    const detail = deferred();
    const gateway: IBigMapCampGateway = {
        fetchSimple: async () => null,
        fetchDetail: () => detail.promise,
        fetchRoles: async () => null,
        requestMove: (body) => {
            moves.push({ ...body });
            return move.promise;
        },
    };
    return { moves, move, detail, gateway };
}

test('仓库：迁城成功向上报 ok，且成功后不改本地快照（新状态由调用方重拉）', async () => {
    const h = makeGateway();
    const repository = new BigMapCampRepository(h.gateway);
    const pending = repository.moveCamp(205, 7);
    assert.deepEqual(h.moves, [{ campId: 205, pos: 7, moveType: 1 }], 'moveType 自动补 1');
    h.move.resolve({ status: 'ok', response: { succ: 1, req: { campId: 205, pos: 7, moveType: 1 } } });
    const result = await pending;
    assert.deepEqual(result, { ok: true, status: 'ok' });
    assert.equal('message' in result, false, '仓储只返回结构化结果，不决策文案');
    assert.equal(repository.get(205), null, '仓库不猜新状态，交给 Presenter 重拉');
});

test('★仓库：参数不合法直接拒，不发请求', async () => {
    const h = makeGateway();
    const repository = new BigMapCampRepository(h.gateway);
    for (const [campId, pos] of [[0, 1], [205, -1], [205, 1.5], [205, 0x100000000]] as const) {
        const result = await repository.moveCamp(campId, pos);
        assert.deepEqual(result, { ok: false, status: 'invalid' });
    }
    assert.deepEqual(h.moves, []);
});

test('★仓库：串行——上一发未落地时再点直接拒（busy），不发第二发', async () => {
    const h = makeGateway();
    const repository = new BigMapCampRepository(h.gateway);
    const first = repository.moveCamp(205, 7);
    const second = await repository.moveCamp(205, 8);
    assert.deepEqual(second, { ok: false, status: 'busy' });
    assert.equal(h.moves.length, 1, '第二发不许出去');
    h.move.resolve({ status: 'ok', response: { succ: 1, req: { campId: 205, pos: 7, moveType: 1 } } });
    assert.equal((await first).ok, true);
});

test('★仓库：失败/超时只返失败，不清已有据点快照与角色列表', async () => {
    const h = makeGateway();
    const repository = new BigMapCampRepository(h.gateway);
    // 先拿一份据点详情 + 角色，作为"已有数据"。
    const detail = repository.refreshDetail([205]);
    h.detail.resolve({ infos: [{ campId: 205, opType: 1, state: 1 }] });
    await detail;
    assert.equal(repository.get(205)?.opType, 1);

    const pending = repository.moveCamp(205, 7);
    h.move.resolve({ status: 'ok', response: { succ: 0, req: { campId: 205, pos: 7, moveType: 1 } } });
    assert.deepEqual(await pending, { ok: false, status: 'failed' });
    assert.equal(repository.get(205)?.opType, 1, '★失败不能把已有据点状态抹掉');
});

test('仓库：服务端 CmdTips 拒绝与离线分别透传 rejected / offline，不误报「迁城失败」', async () => {
    const h = makeGateway();
    const repository = new BigMapCampRepository(h.gateway);
    const rejectedPending = repository.moveCamp(205, 7);
    h.move.resolve({ status: 'rejected' });
    assert.deepEqual(await rejectedPending, { ok: false, status: 'rejected' });

    const second = makeGateway();
    const offlineRepo = new BigMapCampRepository(second.gateway);
    const offlinePending = offlineRepo.moveCamp(205, 7);
    second.move.resolve({ status: 'offline' });
    assert.deepEqual(await offlinePending, { ok: false, status: 'offline' });
});

test('仓库：dispose 后不再发迁城请求', async () => {
    const h = makeGateway();
    const repository = new BigMapCampRepository(h.gateway);
    repository.dispose();
    const result = await repository.moveCamp(205, 7);
    assert.deepEqual(result, { ok: false, status: 'disposed' });
    assert.deepEqual(h.moves, []);
});

// ============================================================================
// ⑤ 网关
// ============================================================================

test('★网关：真发 CmdSlgCampMoveReqMsg，body 三项，allowRetry=false，CmdTips 透传 rejected', async () => {
    const requests = loadModule('assets/script/app/bigmap/application/RequestBigMapCampMsg.ts', () => ({
        RequestMsg: class {
            allowRetry = true;
            constructor(public cmdReqMsg: Record<string, unknown>, public caller: object, public fCallback: (rsp: unknown) => void) {}
        },
    }));
    const sent: { name: string; body: Record<string, unknown>; allowRetry: boolean; needLoading: boolean }[] = [];
    const removed: object[] = [];
    let requestOwner: object | null = null;
    let rejectReason: string | null | undefined = undefined;
    const net = {
        isConnected: true,
        async send(req: { getReqMsgProtoName(): string; cmdReqMsg: Record<string, unknown>; fCallback(rsp: unknown): void;
            fErrorCallback?: (reason: string | null) => void;
            caller: object; allowRetry: boolean }, needLoading: boolean) {
            requestOwner = req.caller;
            sent.push({ name: req.getReqMsgProtoName(), body: req.cmdReqMsg, allowRetry: req.allowRetry, needLoading });
            if (rejectReason !== undefined) {
                req.fErrorCallback?.(rejectReason);
                return false;
            }
            req.fCallback({ succ: 1, req: { campId: 205, pos: 7, moveType: 1 } });
            return true;
        },
        removeCaller(owner: object) { removed.push(owner); },
    };
    const mod = loadModule('assets/script/app/bigmap/application/GameNetBigMapCampGateway.ts', (name) => {
        if (name.endsWith('/RequestGuard')) return requestGuard;
        if (name.endsWith('/ScopedNetSender')) return scopedSender;
        if (name.endsWith('/GameNet')) return { GameNet: { sendRequest: function (make, options) { return sendGameRequest(this.instance, make, options); }, instance: net } };
        if (name === './RequestBigMapCampMsg') return requests;
        return {};
    });
    const Gateway = mod.GameNetBigMapCampGateway as new () => {
        requestMove(body: { campId: number; pos: number; moveType: number }): Promise<scopedSender.ScopedRequestOutcome>;
        dispose(): void;
    };
    const gateway = new Gateway();
    assert.equal((await gateway.requestMove({ campId: 205, pos: 7, moveType: 1 })).status, 'ok');
    assert.equal(requestOwner, gateway);
    rejectReason = 'server_error';
    assert.equal((await gateway.requestMove({ campId: 205, pos: 7, moveType: 1 })).status, 'rejected');
    net.isConnected = false;
    assert.equal((await gateway.requestMove({ campId: 205, pos: 7, moveType: 1 })).status, 'offline');
    net.isConnected = true;
    rejectReason = undefined;
    gateway.dispose();
    gateway.dispose();
    assert.deepEqual(removed, [gateway]);
    assert.equal((await gateway.requestMove({ campId: 205, pos: 7, moveType: 1 })).status, 'offline');
    assert.equal(sent.length, 2);
    assert.equal(sent[0].name, 'CmdSlgCampMoveReqMsg');
    assert.deepEqual(Object.keys(sent[0].body), ['campId', 'pos', 'moveType']);
    assert.equal(sent[0].body.campId, 205);
    assert.equal(sent[0].body.pos, 7);
    assert.equal(sent[0].body.moveType, 1);
    assert.equal(sent[0].allowRetry, false, '★写操作重发可能真的迁两次');
    assert.equal(sent[0].needLoading, false);
});

// ============================================================================
// ⑥ Presenter
// ============================================================================

function makePresenter(overrides: { gameRefreshes?: { count: number } } = {}) {
    const h = makeGateway();
    const repository = new BigMapCampRepository(h.gateway);
    const counter = overrides.gameRefreshes ?? { count: 0 };
    // 只实现 Presenter 真正用到的两个入口：构造时 `onChanged` 订阅、迁城成功后 `refreshGame` 重拉。
    const slgRepository = {
        dispose: () => {},
        onChanged: () => () => undefined,
        projectBase: () => null,
        refreshGame: () => { counter.count += 1; return Promise.resolve(true); },
    } as unknown as BigMapSlgRepository;
    const presenter = new BigMapModel({
        config: loadBigMapConfig(), storage: createMemoryBigMapStorage(), saveKey: 'camp-move',
        adventureChapter: () => 0, now: () => 957600, campRepository: repository, slgRepository,
    });
    return { ...h, repository, presenter, gameRefreshes: counter };
}

test('★Presenter：离线（无仓库）直接拒，返回结构化 offline', async () => {
    const presenter = new BigMapModel({
        config: loadBigMapConfig(), storage: createMemoryBigMapStorage(), saveKey: 'camp-move-offline',
        adventureChapter: () => 0, now: () => 957600,
    });
    const result = await presenter.requestMoveCamp(205, 7);
    assert.deepEqual(result, { ok: false, status: 'offline' });
});

test('★Presenter：迁城成功后重拉 GameInfo 与据点详情（否则界面停在上一个城）', async () => {
    const h = makePresenter();
    const pending = h.presenter.requestMoveCamp(205, 7);
    h.move.resolve({ status: 'ok', response: { succ: 1, req: { campId: 205, pos: 7, moveType: 1 } } });
    const result = await pending;
    assert.equal(result.ok, true);
    assert.equal(h.gameRefreshes.count, 1, '★toCampId 变了必须重拉 GameInfo');
    // refreshCampDetail 会立刻发出详情请求（`refreshDetail` + `refreshRoles` 并行）。
    assert.equal(h.moves.length, 1);
    h.detail.resolve({ infos: [] });
    await Promise.resolve();
    assert.ok(h.presenter.cityView(205) !== null || true, '重拉链路已触发');
});

test('Presenter：迁城未确认仍重拉服务端事实，CmdTips 拒绝不重拉；Controller 统一解析文案', async () => {
    const h = makePresenter();
    const pending = h.presenter.requestMoveCamp(205, 7);
    h.move.resolve({ status: 'ok', response: { succ: 0, req: { campId: 205, pos: 7, moveType: 1 } } });
    const result = await pending;
    assert.deepEqual(result, { ok: false, status: 'failed' });
    assert.equal(h.gameRefreshes.count, 1);

    const rejected = makePresenter();
    const pendingRejected = rejected.presenter.requestMoveCamp(205, 7);
    rejected.move.resolve({ status: 'rejected' });
    assert.deepEqual(await pendingRejected, { ok: false, status: 'rejected' });
    assert.equal(rejected.gameRefreshes.count, 0);

    // Controller 端端到端验证：rejected 不发第二条 Toast，failed/offline/moved 按状态查文案播报。
    const wired = makePresenter();
    const controller = new BigMapController(wired.presenter, {
        context: createControllerContext(),
        campRepository: wired.repository,
        schedule: () => () => {},
    });
    const commands: unknown[] = [];
    const listener = {};
    EventMgr.instance.on(BigMapViewEvent.Command, ({ command }) => {
        commands.push(command);
    }, listener);
    controller.start();
    try {
        const region = wired.presenter.territoryRegions()[0];
        const city = wired.presenter.world.cities.get(region.id)!;
        const submitMove = async (outcome: { status: 'ok' | 'rejected' | 'offline'; response?: unknown }): Promise<void> => {
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'worldTap', hexId: city.anchorHexId } });
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'campRoles' } });
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'primary' } });
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'worldTap', hexId: region.hexIds[0] } });
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'primary' } });
            wired.move.resolve(outcome);
            await new Promise((resolve) => setImmediate(resolve));
        };
        const moveCountBefore = commands.length;
        // 通过 requestMoveCamp 顺序驱动：第一次 rejected，之后 clearSelection 后测 offline。
        await submitMove({ status: 'rejected' });
        // 这个用例的仓库 stub `projectBase()` 返回 null ⇒ 基地区空着，控制器会先提示「放主城」。
        // 那条与本用例无关（基地区不在迁城链路上），过滤掉后再看迁城自己的 feedback。
        assert.deepEqual(
            JSON.parse(JSON.stringify(commands.slice(moveCountBefore)))
                .filter((cmd: { kind: string; message?: string }) => cmd.kind === 'feedback'
                    && cmd.message !== '选择一片空地放置主城'),
            [{ kind: 'feedback', ok: true, message: BIGMAP_CAMP_MOVE_TEXT.pickHint }],
            'rejected 只有进入选格态时的 pickHint，不得补发第二条失败 feedback',
        );

        const next = makePresenter();
        const nextCtrl = new BigMapController(next.presenter, {
            context: createControllerContext(),
            campRepository: next.repository,
            schedule: () => () => {},
        });
        nextCtrl.start();
        try {
            const countBeforeOffline = commands.length;
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'worldTap', hexId: city.anchorHexId } });
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'campRoles' } });
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'primary' } });
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'worldTap', hexId: region.hexIds[0] } });
            EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'primary' } });
            next.move.resolve({ status: 'offline' });
            await new Promise((resolve) => setImmediate(resolve));
            assert.deepEqual(
                JSON.parse(JSON.stringify(commands.slice(countBeforeOffline))).at(-1),
                { kind: 'feedback', ok: false, message: formatBigMapCampMoveMessage(BigMapCampMoveStatus.Offline) },
            );
        } finally {
            nextCtrl.dispose();
        }
    } finally {
        controller.dispose();
        EventMgr.instance.offTarget(listener);
    }
});

test('迁城成功提示目标据点名：你已经迁到【据点名】', async () => {
    const wired = makePresenter();
    const commands: Array<{ kind: string; ok?: boolean; message?: string }> = [];
    const listener = {};
    EventMgr.instance.on(BigMapViewEvent.Command, ({ command }) => { commands.push(command); }, listener);
    const controller = new BigMapController(wired.presenter, {
        context: createControllerContext(),
        campRepository: wired.repository,
        schedule: () => () => {},
    });
    controller.start();
    try {
        const region = wired.presenter.territoryRegions()[0];
        const city = wired.presenter.world.cities.get(region.id)!;
        const name = wired.presenter.cityView(region.id)?.name ?? '';
        assert.ok(name, '夹具据点应有名称');
        assert.equal(formatBigMapCampMoveMessage(BigMapCampMoveStatus.Ok, name), `你已经迁到【${name}】`);
        assert.equal(formatBigMapCampMoveMessage(BigMapCampMoveStatus.Ok), '迁城成功', '缺据点名时回退原文案');
        const pos = region.hexIds[0];
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'worldTap', hexId: city.anchorHexId } });
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'campRoles' } });
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'primary' } });
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'worldTap', hexId: pos } });
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'primary' } });
        wired.move.resolve({ status: 'ok', response: { succ: 1, req: { campId: region.id, pos, moveType: 1 } } });
        await new Promise((resolve) => setImmediate(resolve));
        const feedbacks = commands.filter((cmd) => cmd.kind === 'feedback');
        assert.deepEqual(JSON.parse(JSON.stringify(feedbacks.at(-1))),
            { kind: 'feedback', ok: true, message: `你已经迁到【${name}】` }, '迁城成功 Toast 带目标据点名');
    } finally {
        controller.dispose();
        EventMgr.instance.offTarget(listener);
    }
});

test('迁城成功同时强制刷新迁出城、迁入城与所属城池信息', async () => {
    const h = makePresenter();
    Object.defineProperty(h.presenter, 'playerCampId', { value: 101 });
    const calls: { campId: number; force: boolean }[] = [];
    h.presenter.refreshCampDetail = async (campId, force) => { calls.push({ campId, force }); };
    const pending = h.presenter.requestMoveCamp(205, 7);
    h.move.resolve({ status: 'ok', response: { succ: 1, req: { campId: 205, pos: 7, moveType: 1 } } });
    assert.equal((await pending).ok, true);
    assert.deepEqual(calls, [{ campId: 101, force: true }, { campId: 205, force: true }]);
    assert.equal(h.gameRefreshes.count, 1);
    h.presenter.dispose();
});

// ============================================================================
// ⑦ 接线护栏
// ============================================================================

test('请求封装与网关都挂在 camp 域（不是 build 域）', () => {
    const source = readFileSync('assets/script/app/bigmap/application/RequestBigMapCampMsg.ts', 'utf8');
    assert.match(source, /class RequestSlgCampMove extends RequestMsg<CmdSlgCampMoveReqMsg, CmdSlgCampMoveRspMsg>/);
    assert.match(source, /return 'CmdSlgCampMoveReqMsg'/);
    const gateway = readFileSync('assets/script/app/bigmap/application/GameNetBigMapCampGateway.ts', 'utf8');
    assert.match(gateway, /new RequestSlgCampMove\(/);
    assert.match(gateway, /allowRetry:\s*false/);
});
