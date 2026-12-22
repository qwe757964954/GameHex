import assert from 'node:assert/strict';
import test from 'node:test';
import { RallyTeamModel } from '../assets/script/app/rally/model/RallyTeamModel';
import {
    RallyBroReason,
    RallyTeamPhase,
    RallyTeamState,
    RallyUnitType,
    type IRallyMember,
    type IRallyTeam,
} from '../assets/script/app/rally/model/RallyTypes';
import { loadRallyConfig } from './helpers/rally-fixtures';

function member(roleId: string, unitType: RallyUnitType = RallyUnitType.Real, name = ''): IRallyMember {
    return { roleId, unitType, name: name || `玩家${roleId}`, avatarId: '', power: 100 };
}

function makeTeam(overrides: Partial<IRallyTeam> = {}): IRallyTeam {
    const members = overrides.members ?? [member('100', RallyUnitType.Real, '队长')];
    return {
        teamId: '700', targetId: 9003, leaderId: '100', capacity: 2, state: RallyTeamState.Gathering,
        curCount: members.length, targetLevel: 3, countdownEndAt: 1000, damageBonusPct: 3,
        members, ...overrides,
    };
}

function create(selfRoleId = '100', now = () => 975, allowImmediateBattle?: boolean) {
    const base = loadRallyConfig();
    const config = allowImmediateBattle === undefined ? base
        : { ...base, battle: { ...base.battle, allowImmediateBattle } };
    const model = new RallyTeamModel({ config, selfRoleId, now });
    return { model, config };
}

test('队长/队员的 can* 判定与队长奖励槽位（capacity−1）随成员变化', () => {
    const { model } = create('100');
    assert.equal(model.phase, RallyTeamPhase.Idle);
    assert.equal(model.team, null);
    assert.equal(model.canStart(), false);
    assert.equal(model.canInvite(), false);
    model.acceptTeam(makeTeam());
    assert.equal(model.phase, RallyTeamPhase.Gathering);
    assert.equal(model.isLeader, true);
    assert.equal(model.isMember, true);
    assert.equal(model.isAutoJoinSeat, false);
    assert.equal(model.canStart(), true);
    assert.equal(model.canDisband(), true);
    assert.equal(model.canQuit(), false);
    assert.equal(model.canKick('200'), false);
    assert.equal(model.canKick('100'), false);
    assert.equal(model.canInvite(), true);
    assert.equal(model.memberSlots, 1);
    assert.equal(model.freeSlots, 1);

    model.acceptTeam(makeTeam({ members: [member('100'), member('200', RallyUnitType.AutoJoin)] }));
    assert.equal(model.canKick('200'), true);
    assert.equal(model.canKick('100'), false);
    assert.equal(model.canInvite(), false);
    assert.equal(model.freeSlots, 0);
    assert.equal(model.selfMember?.roleId, '100');
    assert.equal(model.memberOf('200')?.unitType, RallyUnitType.AutoJoin);
});

test('队员视角：不能开始/解散/踢人，可以退出；自动加入托管席位不发起开战', () => {
    const { model } = create('200');
    model.acceptTeam(makeTeam({ members: [member('100'), member('200', RallyUnitType.AutoJoin)] }));
    assert.equal(model.isLeader, false);
    assert.equal(model.isMember, true);
    assert.equal(model.isAutoJoinSeat, true);
    assert.equal(model.canStart(), false);
    assert.equal(model.canDisband(), false);
    assert.equal(model.canQuit(), true);
    assert.equal(model.canKick('100'), false);
    assert.equal(model.canInvite(), false);
});

test('配置关闭 allowImmediateBattle 时队长也不能立即战斗', () => {
    const { model } = create('100', () => 975, false);
    model.acceptTeam(makeTeam());
    assert.equal(model.canStart(), false);
    assert.equal(model.canDisband(), true);
});

test('倒计时 = countdownEndAt − 当前秒数；开战后归零且不能操作', () => {
    let now = 975;
    const { model } = create('100', () => now);
    model.acceptTeam(makeTeam({ countdownEndAt: 1000 }));
    assert.equal(model.remainSeconds(), 25);
    now = 1000;
    assert.equal(model.remainSeconds(), 0);
    now = 1100;
    assert.equal(model.remainSeconds(), 0);
    const effect = model.applyBro({ teamId: '700', reason: RallyBroReason.Start, team: null });
    assert.deepEqual(effect, { kind: 'started' });
    assert.equal(model.phase, RallyTeamPhase.Fighting);
    assert.equal(model.team?.state, RallyTeamState.Fighting);
    assert.equal(model.remainSeconds(), 0);
    assert.equal(model.canStart(), false);
    assert.equal(model.canDisband(), false);
    assert.equal(model.canQuit(), false);
});

test('Bro：加入/离开/队长顺延刷新队伍，离开且名单不含自己判定被移出', () => {
    const { model } = create('100');
    model.acceptTeam(makeTeam());
    const joined = makeTeam({ members: [member('100'), member('200')] });
    assert.deepEqual(model.applyBro({ teamId: '700', reason: RallyBroReason.Join, team: joined }), { kind: 'updated' });
    assert.equal(model.team?.members.length, 2);
    assert.equal(model.canKick('200'), true);

    assert.equal(model.applyBro({ teamId: '700', reason: RallyBroReason.Leave, team: null }), null);
    assert.equal(model.team?.members.length, 2);

    const left = makeTeam({ leaderId: '200', members: [member('200')] });
    assert.deepEqual(model.applyBro({ teamId: '700', reason: RallyBroReason.Leave, team: left }), { kind: 'removed' });
    assert.equal(model.team, null);
    assert.equal(model.phase, RallyTeamPhase.Idle);

    model.acceptTeam(makeTeam({ members: [member('100'), member('200')] }));
    const changed = makeTeam({ leaderId: '200', members: [member('100'), member('200')] });
    assert.deepEqual(model.applyBro({ teamId: '700', reason: RallyBroReason.LeaderChanged, team: changed }), { kind: 'updated' });
    assert.equal(model.isLeader, false);
    assert.equal(model.canQuit(), true);
    assert.equal(model.canDisband(), false);
});

test('Bro：解散/超时清空队伍；非本队或非法广播不改旧状态', () => {
    const { model } = create('100');
    model.acceptTeam(makeTeam());
    assert.equal(model.applyBro({ teamId: '999', reason: RallyBroReason.Disband, team: null }), null);
    assert.ok(model.team);
    assert.equal(model.applyBro({ teamId: '700', reason: RallyBroReason.Join, team: null }), null);
    assert.ok(model.team);
    assert.deepEqual(model.applyBro({ teamId: '700', reason: RallyBroReason.Timeout, team: null }), { kind: 'closed', reason: RallyBroReason.Timeout });
    assert.equal(model.team, null);

    model.acceptTeam(makeTeam());
    assert.deepEqual(model.applyBro({ teamId: '700', reason: RallyBroReason.Disband, team: null }), { kind: 'closed', reason: RallyBroReason.Disband });
    assert.equal(model.team, null);
    assert.equal(model.applyBro({ teamId: '700', reason: RallyBroReason.Disband, team: null }), null);
});

test('状态变更通知可退订，dispose 后清空状态与监听', () => {
    const { model } = create('100');
    let changes = 0;
    const off = model.onChanged(() => { changes += 1; });
    model.acceptTeam(makeTeam());
    assert.equal(changes, 1);
    off();
    model.clear();
    assert.equal(changes, 1);
    model.acceptTeam(makeTeam());
    model.dispose();
    assert.equal(model.team, null);
    model.acceptTeam(makeTeam());
    assert.equal(model.team?.teamId, '700');
});