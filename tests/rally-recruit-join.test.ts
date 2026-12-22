import assert from 'node:assert/strict';
import test from 'node:test';
import * as resourceScope from '../assets/script/core/asset/ResourceScope';
import * as scopedSender from '../assets/script/app/net/ScopedNetSender';
import { loadTsModule } from './helpers/cc-sandbox';
import { rallyFormationAttr, resolveRallyLineupAttr, setRallyLineupProvider } from '../assets/script/app/rally/application/RallyLineup';

const attr = { roleId: '100', attrKeys: ['hp'], attrValues: [1], cards: [1], modifyList: [] } as CmdBattleRoleAttr;

function loadRecruitJoinHarness() {
    let lineup: CmdBattleRoleAttr | null = attr;
    const calls: [string, CmdBattleRoleAttr][] = [];
    let outcome: { status: string; response?: unknown } = { status: 'ok', response: { ret: 1 } };
    let throwOnCall = false;
    let disposed = 0;
    class FakeGateway {
        constructor(public isAlive: () => boolean) {}
        dispose(): void { disposed += 1; }
        async recruitJoin(roleId: string, roleAttr: CmdBattleRoleAttr) {
            calls.push([roleId, roleAttr]);
            if (throwOnCall) throw new Error('boom');
            return outcome;
        }
    }
    const { exports, unresolved } = loadTsModule<{
        RallyRecruitJoinStatus: Record<string, string>;
        submitRallyRecruitJoin: (roleId: string) => Promise<string>;
    }>('assets/script/app/rally/application/RallyRecruitJoin.ts', { modules: {
        '/ResourceScope': resourceScope,
        '/ScopedNetSender': scopedSender,
        '/GameNetRallyGateway': { GameNetRallyGateway: FakeGateway },
        '/RallyLineup': { resolveRallyLineupAttr: () => lineup },
    } });
    assert.deepEqual(unresolved, []);
    return {
        submit: exports.submitRallyRecruitJoin,
        calls,
        disposed: () => disposed,
        setLineup: (value: CmdBattleRoleAttr | null) => { lineup = value; },
        setOutcome: (value: { status: string; response?: unknown }) => { outcome = value; },
        setThrow: (value: boolean) => { throwOnCall = value; },
    };
}

test('聊天招募加入：校验 roleId 与出战数据，按 ret/请求状态映射结果并释放网关', async () => {
    const h = loadRecruitJoinHarness();
    assert.equal(await h.submit('bad-id'), 'invalid');
    assert.equal(h.calls.length, 0, '非法 roleId 不发送请求');

    h.setLineup(null);
    assert.equal(await h.submit('300'), 'lineupMissing');
    assert.equal(h.calls.length, 0, '缺少出战数据不发送请求');

    h.setLineup(attr);
    assert.equal(await h.submit('300'), 'ok');
    assert.equal(h.calls[0][0], '300');
    assert.equal(h.calls[0][1], attr);
    assert.equal(h.disposed(), 1, '请求结束后释放网关');

    h.setOutcome({ status: 'ok', response: { ret: 0 } });
    assert.equal(await h.submit('300'), 'rejected');
    h.setOutcome({ status: 'ok', response: null });
    assert.equal(await h.submit('300'), 'failed');
    h.setOutcome({ status: 'offline' });
    assert.equal(await h.submit('300'), 'offline');
    h.setOutcome({ status: 'rejected' });
    assert.equal(await h.submit('300'), 'rejected');
    h.setOutcome({ status: 'unconfirmed' });
    assert.equal(await h.submit('300'), 'failed');
    h.setThrow(true);
    assert.equal(await h.submit('300'), 'failed');
});

test('集结出战数据提供点：未设置与抛错均返回 null，设置后可取到快照', () => {
    setRallyLineupProvider(null);
    assert.equal(resolveRallyLineupAttr(), null);
    setRallyLineupProvider(() => { throw new Error('bad'); });
    assert.equal(resolveRallyLineupAttr(), null);
    setRallyLineupProvider(() => attr);
    assert.equal(resolveRallyLineupAttr(), attr);
    setRallyLineupProvider(null);
    assert.equal(resolveRallyLineupAttr(), null);
});

test('集结只读取已选阵型，角色长 ID 不转数字，旧会话释放不影响新会话', () => {
    const formations = [
        { formationId: 1, selected: false, heroIds: [3] },
        { formationId: 2, selected: true, heroIds: [68002, 68001] },
    ];
    const id = '9007199254740993' as unknown as Long;
    assert.equal(rallyFormationAttr(id, null), null);
    assert.equal(rallyFormationAttr(id, formations.slice(0, 1)), null);
    const release = setRallyLineupProvider(() => attr);
    const close = setRallyLineupProvider(() => rallyFormationAttr(id, formations));
    try {
        release();
        assert.deepEqual(resolveRallyLineupAttr(), { roleId: id, cards: [68002, 68001] });
    } finally { close(); }
    assert.equal(resolveRallyLineupAttr(), null);
});
