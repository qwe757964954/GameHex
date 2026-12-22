import assert from 'node:assert/strict';
import test from 'node:test';
import * as requestGuard from '../assets/script/app/net/RequestGuard';
import * as scopedSender from '../assets/script/app/net/ScopedNetSender';
import * as coerce from '../assets/script/core/value/Coerce';
import * as timeouts from '../assets/script/app/net/Timeouts';
import { NetFailureReason } from '../assets/script/core/types/NetResult';
import { loadTsModule } from './helpers/cc-sandbox';
import type { IRallyGateway } from '../assets/script/app/rally/application/RallyRepository';

interface IFakeRequest {
    getReqMsgProtoName(): string;
    cmdReqMsg: Record<string, unknown>;
    caller: object;
    fCallback(response: unknown): void;
    fErrorCallback?: (reason: string | null) => void;
    allowRetry?: boolean;
    canSend?: () => boolean;
}

type GatewayCtor = new (isCurrent: () => boolean) => IRallyGateway;

function loadGatewayHarness() {
    const { exports: requests, unresolved: requestUnresolved } = loadTsModule<Record<string, new (cmd: unknown, caller: unknown, cb: (rsp: unknown) => void) => IFakeRequest>>(
        'assets/script/app/rally/application/RequestRallyMsg.ts',
        { modules: { '/RequestMsg': { RequestMsg: class {
            allowRetry = true;
            canSend: (() => boolean) | null = null;
            fErrorCallback: ((reason: NetFailureReason | null) => void) | null = null;
            constructor(public cmdReqMsg: Record<string, unknown>, public caller: object, public fCallback: (rsp: unknown) => void) {}
        } } } },
    );
    assert.deepEqual(requestUnresolved, []);
    let current = true;
    let rejectReason: string | null | undefined = undefined;
    let onSend: (() => Promise<void>) | null = null;
    const calls: { name: string; body: Record<string, unknown>; caller: object; allowRetry?: boolean; canSend?: () => boolean }[] = [];
    const removed: object[] = [];
    const events = new Map<string, () => void>();
    const net = {
        isConnected: true,
        async send(req: IFakeRequest) {
            calls.push({ name: req.getReqMsgProtoName(), body: req.cmdReqMsg, caller: req.caller, allowRetry: req.allowRetry, canSend: req.canSend });
            if (onSend) await onSend();
            if (rejectReason !== undefined) {
                req.fErrorCallback?.(rejectReason);
                return false;
            }
            req.fCallback({ succ: 1, received: true });
            return true;
        },
        addEvent(name: string, _caller: unknown, listener: () => void) { events.set(name, listener); },
        removeCaller(owner: object) { removed.push(owner); events.clear(); },
    };
    const { exports, unresolved } = loadTsModule<{ GameNetRallyGateway: GatewayCtor }>(
        'assets/script/app/rally/application/GameNetRallyGateway.ts',
        { modules: {
            '/RequestGuard': requestGuard,
            '/ScopedNetSender': scopedSender,
            '/NetResult': { NetFailureReason },
            '/Timeouts': timeouts,
            '/Coerce': coerce,
            '/GameNet': { GameNet: { instance: net } },
            '/RequestRallyMsg': requests,
        } },
    );
    assert.deepEqual(unresolved, []);
    const gateway = new exports.GameNetRallyGateway(() => current);
    return {
        gateway, calls, events, removed, net,
        switchOwner: () => { current = false; },
        setSend: (handler: (() => Promise<void>) | null) => { onSend = handler; },
        rejectNext: (reason: string | null | undefined) => { rejectReason = reason; },
    };
}

const UINT64_MAX = '18446744073709551615';
function plain(value: unknown): unknown { return JSON.parse(JSON.stringify(value)); }

test('写请求统一禁止重试，列表查询允许重试，宿主与 uint64 十进制字符串原样送入队列', async () => {
    const h = loadGatewayHarness();
    const call = async (invoke: () => Promise<{ status: string }>) => (await invoke()).status;
    assert.equal(await call(() => h.gateway.create(9003)), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body), h.calls.at(-1)?.allowRetry], ['CmdRallyCreateReqMsg', { targetId: 9003 }, false]);
    assert.equal(h.calls.at(-1)?.caller, h.gateway);

    assert.equal(await call(() => h.gateway.join(UINT64_MAX)), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body), h.calls.at(-1)?.allowRetry], ['CmdRallyJoinReqMsg', { teamId: UINT64_MAX }, false]);
    for (const [method, name] of [
        ['start', 'CmdRallyStartReqMsg'], ['disband', 'CmdRallyDisbandReqMsg'], ['quit', 'CmdRallyQuitReqMsg'],
    ] as const) {
        assert.equal(await call(() => h.gateway[method](UINT64_MAX)), 'ok');
        assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body), h.calls.at(-1)?.allowRetry], [name, { teamId: UINT64_MAX }, false]);
    }
    assert.equal(await call(() => h.gateway.kick(UINT64_MAX, '1234567890123456789')), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body)], ['CmdRallyKickReqMsg', { teamId: UINT64_MAX, memberId: '1234567890123456789' }]);
    assert.equal(h.calls.at(-1)?.allowRetry, false);

    assert.equal(await call(() => h.gateway.list(1, 14, '0')), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body), h.calls.at(-1)?.allowRetry], ['CmdRallyListReqMsg', { levelMin: 1, levelMax: 14, cursor: '0' }, true]);
    assert.equal(await call(() => h.gateway.list(0, 0, UINT64_MAX)), 'ok');
    assert.deepEqual(plain(h.calls.at(-1)?.body), { levelMin: 0, levelMax: 0, cursor: UINT64_MAX });

    assert.equal(await call(() => h.gateway.setAutoJoin([1], 3, {
        roleId: '9007199254740993' as unknown as Long, attrKeys: ['hp'], attrValues: [10], cards: [1], modifyList: [2],
    } as CmdBattleRoleAttr)), 'ok');
    assert.deepEqual(plain(h.calls.at(-1)?.body), {
        joinTypes: [1], count: 3,
        attr: { roleId: '9007199254740993', attrKeys: ['hp'], attrValues: [10], cards: [1], modifyList: [2] },
    });
    assert.equal(h.calls.at(-1)?.allowRetry, false);
    assert.equal(await call(() => h.gateway.stopAutoJoin()), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body)], ['CmdAutoJoinStopReqMsg', {}]);
    assert.equal(h.calls.at(-1)?.allowRetry, false);

    const attr = { roleId: '9007199254740993' as unknown as Long, attrKeys: ['hp'], attrValues: [10], cards: [1], modifyList: [2] } as CmdBattleRoleAttr;
    const attrBody = { roleId: '9007199254740993', attrKeys: ['hp'], attrValues: [10], cards: [1], modifyList: [2] };
    assert.equal(await call(() => h.gateway.invite(UINT64_MAX, 1003, 9003, attr)), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body), h.calls.at(-1)?.allowRetry],
        ['CmdTeamInviteReqMsg', { targetId: UINT64_MAX, battleType: 1003, battleId: 9003, attr: attrBody }, false]);
    assert.equal(await call(() => h.gateway.replyInvite(UINT64_MAX, true, attr)), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body), h.calls.at(-1)?.allowRetry],
        ['CmdTeamReplyInviteReqMsg', { inviteId: UINT64_MAX, agree: true, attr: attrBody }, false]);
    assert.equal(await call(() => h.gateway.replyInvite(UINT64_MAX, false, null)), 'ok');
    assert.deepEqual(plain(h.calls.at(-1)?.body), { inviteId: UINT64_MAX, agree: false });
    assert.equal(await call(() => h.gateway.recruitSend(1003, 9003, attr)), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body), h.calls.at(-1)?.allowRetry],
        ['CmdTeamRecruitSendReqMsg', { battleType: 1003, battleId: 9003, attr: attrBody }, false]);
    assert.equal(await call(() => h.gateway.recruitSend(1003, 9003, null)), 'ok');
    assert.deepEqual(plain(h.calls.at(-1)?.body), { battleType: 1003, battleId: 9003 });
    assert.equal(await call(() => h.gateway.recruitJoin(UINT64_MAX, attr)), 'ok');
    assert.deepEqual([h.calls.at(-1)?.name, plain(h.calls.at(-1)?.body), h.calls.at(-1)?.allowRetry],
        ['CmdTeamRecruitJoinReqMsg', { roleId: UINT64_MAX, attr: attrBody }, false]);
    assert.equal(h.events.size, 0, '网关不自行注册广播');
});

test('非法 ID 与非法自动加入参数在发送前拒绝，不编码截断', () => {
    const h = loadGatewayHarness();
    for (const targetId of [0, -1, 1.5, NaN, 0x100000000]) {
        assert.throws(() => h.gateway.create(targetId), /目标/, String(targetId));
    }
    for (const id of ['', '0', 'abc', '-1', '18446744073709551616', '001', '1.5']) {
        assert.throws(() => h.gateway.join(id), /ID/, id);
        assert.throws(() => h.gateway.start(id), /ID/, id);
        assert.throws(() => h.gateway.kick(UINT64_MAX, id), /ID/, id);
    }
    assert.throws(() => h.gateway.list(-1, 0, '0'), /列表/);
    assert.throws(() => h.gateway.list(0, 0, 'abc'), /列表/);
    assert.throws(() => h.gateway.list(0, 0, ''), /列表/);
    for (const types of [[], [0], [1, 1.5], [0x100000000]]) {
        assert.throws(() => h.gateway.setAutoJoin(types, 1, { roleId: '1' } as unknown as CmdBattleRoleAttr), /类型/);
    }
    for (const count of [0, -1, 1.5]) {
        assert.throws(() => h.gateway.setAutoJoin([1], count, { roleId: '1' } as unknown as CmdBattleRoleAttr), /次数/);
    }
    assert.throws(() => h.gateway.setAutoJoin([1], 1, null), /出战/);
    const attr = { roleId: '1' } as unknown as CmdBattleRoleAttr;
    assert.throws(() => h.gateway.invite('bad', 1003, 9003, attr), /ID/);
    assert.throws(() => h.gateway.invite('2', 0, 9003, attr), /战斗/);
    assert.throws(() => h.gateway.invite('2', 1003, 0, attr), /战斗/);
    assert.throws(() => h.gateway.invite('2', 1003, 9003, null as unknown as CmdBattleRoleAttr), /出战/);
    assert.throws(() => h.gateway.replyInvite('bad', false, null), /ID/);
    assert.throws(() => h.gateway.recruitSend(1003, 0, null), /战斗/);
    assert.throws(() => h.gateway.recruitJoin('bad', attr), /ID/);
    assert.throws(() => h.gateway.recruitJoin('2', null as unknown as CmdBattleRoleAttr), /出战/);
    assert.equal(h.calls.length, 0);
});

test('页面退出统一解除真实网关宿主，旧请求不可再发且 dispose 幂等', async () => {
    const h = loadGatewayHarness();
    assert.equal((await h.gateway.create(9003)).status, 'ok');
    h.gateway.dispose?.();
    h.gateway.dispose?.();
    assert.deepEqual(h.removed, [h.gateway]);
    assert.equal(h.calls[0].canSend?.(), false);
    assert.equal((await h.gateway.create(9003)).status, 'offline');
    assert.equal(h.calls.length, 1);
});

test('四态上报：server_error=rejected，断线/取消/发送失败=offline，超时/无回包=unconfirmed', async () => {
    const h = loadGatewayHarness();
    const body = () => h.gateway.create(9003);
    h.rejectNext('server_error');
    assert.equal((await body()).status, 'rejected');
    assert.equal(h.calls.at(-1)?.allowRetry, false);
    for (const [reason, status] of [['cancelled', 'offline'], ['send fail', 'offline'], ['timeout', 'unconfirmed'], [null, 'unconfirmed']] as const) {
        h.rejectNext(reason);
        assert.equal((await body()).status, status, String(reason));
    }
    h.rejectNext(undefined);
    h.net.isConnected = false;
    assert.equal((await body()).status, 'offline');
    assert.equal(h.calls.length, 5);
});

test('切号后迟到的 server_error 不算当前号服务端拒绝；切号后新的请求不发出', async () => {
    const h = loadGatewayHarness();
    h.rejectNext('server_error');
    h.setSend(async () => { h.switchOwner(); });
    assert.equal((await h.gateway.join(UINT64_MAX)).status, 'unconfirmed');
    assert.equal(h.calls.at(-1)?.canSend?.(), false);
    h.setSend(null);
    const count = h.calls.length;
    assert.equal((await h.gateway.join(UINT64_MAX)).status, 'offline');
    assert.equal(h.calls.length, count);
});
