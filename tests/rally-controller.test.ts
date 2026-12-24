import assert from 'node:assert/strict';
import test from 'node:test';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { NetFailureReason } from '../assets/script/core/types/NetResult';
import { ScopedRequestStatus } from '../assets/script/app/net/ScopedNetSender';
import * as bigMapEvents from '../assets/script/app/bigmap/application/BigMapEvents';
import * as rallyEvents from '../assets/script/app/rally/application/RallyEvents';
import * as rallyProtocol from '../assets/script/app/rally/model/RallyProtocol';
import * as rallyRules from '../assets/script/app/rally/model/RallyRules';
import * as rallyTypes from '../assets/script/app/rally/model/RallyTypes';
import * as rallyViewState from '../assets/script/app/rally/application/RallyViewState';
import { RallyAutoJoinModel } from '../assets/script/app/rally/model/RallyAutoJoinModel';
import { RallyTeamModel } from '../assets/script/app/rally/model/RallyTeamModel';
import { RallyRepository, RallyRequestStatus, type IRallyGatewayOutcome } from '../assets/script/app/rally/application/RallyRepository';
import type { IRallyConfig, IRallyTeam } from '../assets/script/app/rally/model/RallyTypes';
import type { IBattleStartRequest } from '../assets/script/app/battle/BattleStartService';
import * as BattleStartModel from '../assets/script/app/battle/BattleStartModel';
import type { ZCBattleStart } from '../assets/script/app/battle/BattleStartModel';
import { loadTsModule } from './helpers/cc-sandbox';
import { createControllerContext } from './helpers/controller-context';
import { loadRallyConfig } from './helpers/rally-fixtures';

type RenderEvent = { readonly state: rallyViewState.IRallyViewState; readonly scope?: string };
type CommandEvent = { readonly command: rallyEvents.RallyViewCommandEvent; readonly scope?: string };
type BattleCall = { type: number; params: readonly string[]; caller: object; cancelled: boolean; settled: boolean };

let activeNet: { addEvent(name: string, caller: object, listener: (message: unknown) => void): void; removeCaller(caller: object): void } = {
    addEvent() {}, removeCaller() {},
};
let activeStart: (type: number, params: readonly string[], caller: object) => IBattleStartRequest = () => {
    throw new Error('Unexpected battle request');
};

const { exports: controllerModule, unresolved } = loadTsModule<{
    RallyController: new (options: Record<string, unknown>) => {
        eventScope: string;
        snapshot: rallyViewState.IRallyViewState;
        start(): void;
        create(targetId: number): Promise<void>;
        dispose(): void;
    };
}>('assets/script/app/rally/application/RallyController.ts', { modules: {
    '/ControllerBase': { ControllerBase },
    '/EventMgr': { EventMgr },
    '/BigMapEvents': bigMapEvents,
    '/BattleStartModel': BattleStartModel,
    '/BattleStartService': { requestBattleStart: (type: number, params: readonly string[], caller: object) => activeStart(type, params, caller) },
    '/GameNet': { GameNet: { instance: {
        addEvent: (name: string, caller: object, listener: (message: unknown) => void) => activeNet.addEvent(name, caller, listener),
        removeCaller: (caller: object) => activeNet.removeCaller(caller),
    } } },
    '/RequestGuard': { NetFailureReason },
    '/RallyProtocol': rallyProtocol,
    '/RallyRules': rallyRules,
    '/RallyTypes': rallyTypes,
    '/RallyEvents': rallyEvents,
    '/RallyRepository': { RallyRepository, RallyRequestStatus },
    '/RallyViewState': rallyViewState,
} });
assert.deepEqual(unresolved, []);

class FakeNet {
    handlers = new Map<string, { owner: object; callback: (message: unknown) => void }[]>();
    removed: object[] = [];
    addEvent(name: string, owner: object, callback: (message: unknown) => void): void {
        const list = this.handlers.get(name) ?? [];
        list.push({ owner, callback });
        this.handlers.set(name, list);
    }
    removeCaller(owner: object): void {
        this.removed.push(owner);
        for (const [key, list] of this.handlers) this.handlers.set(key, list.filter(item => item.owner !== owner));
    }
    emit(name: string, message: unknown): void {
        for (const item of this.handlers.get(name) ?? []) item.callback.call(item.owner, message);
    }
}

type HandlerName = 'create' | 'join' | 'start' | 'disband' | 'quit' | 'kick' | 'list' | 'setAutoJoin' | 'stopAutoJoin'
    | 'invite' | 'replyInvite' | 'recruitSend' | 'recruitJoin';

function ok(response: unknown): IRallyGatewayOutcome {
    return { status: ScopedRequestStatus.Ok, response };
}

function member(roleId: string, unitType = 1, name = '') {
    return { roleId, unitType, name: name || `玩家${roleId}`, avatarId: '', power: 100 };
}

function teamRaw(patch: Record<string, unknown> = {}): Record<string, unknown> {
    const members = (patch.members as unknown[] | undefined) ?? [member('100')];
    const teamId = (patch.teamId as string | undefined) ?? '700';
    return {
        teamId, targetId: 9003, leaderId: '100', capacity: 2, state: 1, targetLevel: 3,
        countdownEndAt: 1000, damageBonusPct: 3, ...patch, members, curCount: members.length,
    };
}

function teamRsp(patch: Record<string, unknown> = {}): Record<string, unknown> {
    return { succ: 1, team: teamRaw(patch) };
}

function brief(teamId: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
    return { teamId, targetId: 9010, targetLevel: 10, curCount: 1, capacity: 2, remainSeconds: 20, leaderPower: 500, leaderName: '老板', ...patch };
}

function autoState(patch: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        state: 1, remainSeconds: 300, usedCount: 0, totalCount: 2, prepaidStamina: 60, closeReason: 0,
        joinTypes: [{ typeId: 1, name: '精英野怪', staminaCost: 30, queueCount: 1, queueMax: 2 }], ...patch,
    };
}

function autoRsp(state: Record<string, unknown>): Record<string, unknown> {
    return { succ: 1, state };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
}

function flush(): Promise<void> {
    return new Promise(resolve => setImmediate(resolve));
}

function createHarness(options: {
    config?: IRallyConfig;
    selfRoleId?: string;
    stamina?: number;
    lineup?: CmdBattleRoleAttr | null;
    inviteTargets?: () => Promise<readonly rallyTypes.IRallyInviteTarget[]>;
} = {}) {
    const config = options.config ?? loadRallyConfig();
    const selfRoleId = options.selfRoleId ?? '100';
    let now = 1000;
    let stamina = options.stamina ?? 100;
    let lineup: CmdBattleRoleAttr | null = options.lineup ?? null;
    let invalidations = 0;
    const net = new FakeNet();
    activeNet = net;
    const calls: Record<HandlerName, unknown[][]> = {
        create: [], join: [], start: [], disband: [], quit: [], kick: [], list: [], setAutoJoin: [], stopAutoJoin: [],
        invite: [], replyInvite: [], recruitSend: [], recruitJoin: [],
    };
    const handlers: Record<HandlerName, (...args: never[]) => Promise<IRallyGatewayOutcome>> = {
        create: async () => ok(teamRsp()),
        join: async () => ok(teamRsp()),
        start: async () => ok({ succ: 1 }),
        disband: async () => ok({ succ: 1 }),
        quit: async () => ok({ succ: 1 }),
        kick: async () => ok({ succ: 1 }),
        list: async () => ok({ succ: 1, teams: [brief('701')], hasMore: 0 }),
        setAutoJoin: async () => ok(autoRsp(autoState({ state: 1, usedCount: 0, totalCount: 2, prepaidStamina: 60 }))),
        stopAutoJoin: async () => ok(autoRsp(autoState({ state: 2, closeReason: 3 }))),
        invite: async () => ok({ ret: 1 }),
        replyInvite: async () => ok({ ret: 1 }),
        recruitSend: async () => ok({ ret: 1 }),
        recruitJoin: async () => ok({ ret: 1 }),
    };
    const gateway = {
        dispose() {},
        create: (targetId: number) => { calls.create.push([targetId]); return (handlers.create as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(targetId); },
        join: (teamId: string) => { calls.join.push([teamId]); return (handlers.join as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(teamId); },
        start: (teamId: string) => { calls.start.push([teamId]); return (handlers.start as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(teamId); },
        disband: (teamId: string) => { calls.disband.push([teamId]); return (handlers.disband as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(teamId); },
        quit: (teamId: string) => { calls.quit.push([teamId]); return (handlers.quit as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(teamId); },
        kick: (teamId: string, memberId: string) => { calls.kick.push([teamId, memberId]); return (handlers.kick as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(teamId, memberId); },
        list: (levelMin: number, levelMax: number, cursor: string) => { calls.list.push([levelMin, levelMax, cursor]); return (handlers.list as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(levelMin, levelMax, cursor); },
        setAutoJoin: (joinTypes: readonly number[], count: number, attr: CmdBattleRoleAttr) => {
            calls.setAutoJoin.push([Array.from(joinTypes), count, attr]);
            return (handlers.setAutoJoin as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(joinTypes, count, attr);
        },
        stopAutoJoin: () => { calls.stopAutoJoin.push([]); return handlers.stopAutoJoin(); },
        invite: (targetId: string, battleType: number, battleId: number, attr: CmdBattleRoleAttr) => {
            calls.invite.push([targetId, battleType, battleId, attr]);
            return (handlers.invite as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(targetId, battleType, battleId, attr);
        },
        replyInvite: (inviteId: string, agree: boolean, attr: CmdBattleRoleAttr | null) => {
            calls.replyInvite.push([inviteId, agree, attr]);
            return (handlers.replyInvite as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(inviteId, agree, attr);
        },
        recruitSend: (battleType: number, battleId: number, attr: CmdBattleRoleAttr | null) => {
            calls.recruitSend.push([battleType, battleId, attr]);
            return (handlers.recruitSend as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(battleType, battleId, attr);
        },
        recruitJoin: (roleId: string, attr: CmdBattleRoleAttr) => {
            calls.recruitJoin.push([roleId, attr]);
            return (handlers.recruitJoin as (...args: unknown[]) => Promise<IRallyGatewayOutcome>)(roleId, attr);
        },
    };
    const repoScope = new ResourceScope('rally-controller-repo');
    const controllerScope = new ResourceScope('rally-controller-test');
    const repo = new RallyRepository(gateway, config, () => now, repoScope);
    const teamModel = new RallyTeamModel({ config, selfRoleId, now: () => now });
    const autoJoinModel = new RallyAutoJoinModel({ config, now: () => now, monsterCost: () => 60 });
    const battleCalls: BattleCall[] = [];
    const pendingBattles: Array<{ call: BattleCall; finish: (battle: ZCBattleStart | null, failure?: NetFailureReason | null) => void }> = [];
    activeStart = (type, params, caller) => {
        const call: BattleCall = { type, params: [...params], caller, cancelled: false, settled: false };
        battleCalls.push(call);
        let failure: NetFailureReason | null = null;
        let finish!: (battle: ZCBattleStart | null, reason?: NetFailureReason | null) => void;
        const promise = new Promise<ZCBattleStart | null>(resolve => {
            finish = (battle, reason = null) => {
                failure = reason;
                call.settled = true;
                resolve(battle);
            };
        });
        pendingBattles.push({ call, finish });
        const handle = Object.assign(promise, { cancel: () => { call.cancelled = true; } }) as IBattleStartRequest;
        Object.defineProperty(handle, 'failure', { get: () => failure, configurable: true });
        return handle;
    };
    let tick = () => {};
    let tickStopped = 0;
    const controller = new controllerModule.RallyController({
        context: createControllerContext(), config, repository: repo, teamModel, autoJoinModel, selfRoleId,
        now: () => now, stamina: () => stamina, targetName: (id: number) => `怪${id}`,
        targetTiers: () => [{ memberCount: 1, pct: 3 }, { memberCount: 2, pct: 5 }],
        lineupAttr: () => lineup, inviteTargets: options.inviteTargets, invalidateAction: () => { invalidations += 1; },
        scope: controllerScope, strictEvents: true,
        schedule: (callback: () => void) => { tick = callback; return () => { tickStopped += 1; }; },
    });
    const renders: RenderEvent[] = [];
    const commands: CommandEvent[] = [];
    const recorder = {};
    EventMgr.instance.on(rallyEvents.RallyViewEvent.Render, (event: RenderEvent) => { renders.push(event); }, recorder);
    EventMgr.instance.on(rallyEvents.RallyViewEvent.Command, (event: CommandEvent) => { commands.push(event); }, recorder);
    const readyEvents: unknown[] = [];
    EventMgr.instance.on(bigMapEvents.BIGMAP_BATTLE_READY, (event: unknown) => { readyEvents.push(event); }, recorder);
    controller.start();
    return {
        config, controller, repo, teamModel, autoJoinModel, net, calls, battleCalls, pendingBattles, renders, commands, readyEvents,
        handler: <K extends HandlerName>(name: K, fn: (...args: never[]) => Promise<IRallyGatewayOutcome>) => { handlers[name] = fn; },
        setNow: (value: number) => { now = value; },
        setStamina: (value: number) => { stamina = value; },
        setLineup: (value: CmdBattleRoleAttr | null) => { lineup = value; },
        invalidations: () => invalidations,
        tick: () => tick(),
        tickStopped: () => tickStopped,
        lastRender: () => renders.at(-1)?.state,
        intent: (intent: rallyEvents.RallyIntentEvent, scope?: string) => {
            EventMgr.instance.emit(rallyEvents.RallyUiEvent.Intent, { intent, scope: scope ?? controller.eventScope });
        },
        notices: () => commands.map(entry => entry.command.kind === rallyEvents.RallyViewCommand.Notice ? entry.command.notice : null),
        dispose: () => {
            controller.dispose();
            teamModel.dispose();
            autoJoinModel.dispose();
            repoScope.dispose();
            EventMgr.instance.offTarget(recorder);
            activeNet = { addEvent() {}, removeCaller() {} };
        },
    };
}

test('发起集结：成功写入队伍并发布纯展示快照；已拥有队伍时再次发起被拦截', async () => {
    const h = createHarness();
    try {
        await h.controller.create(9003);
        assert.deepEqual(h.calls.create, [[9003]]);
        const team = h.lastRender()?.team;
        assert.ok(team);
        assert.equal(team.teamId, '700');
        assert.equal(team.targetId, 9003);
        assert.equal(team.targetName, '怪9003');
        assert.equal(team.canStart, true);
        assert.equal(team.canDisband, true);
        assert.equal(team.canQuit, false);
        assert.equal(team.members.length, 1);
        assert.equal(team.members[0].isLeader, true);
        assert.equal(team.members[0].isSelf, true);
        assert.equal(h.invalidations(), 1);
        await h.controller.create(9004);
        assert.equal(h.calls.create.length, 1);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.ActionUnavailable);
        const snapshot = h.controller.snapshot;
        assert.equal(JSON.stringify(snapshot).includes('requestBattleStart'), false);
    } finally { h.dispose(); }
});

test('发起失败/离线按状态提示；服务端拒绝不补本地提示', async () => {
    const rejected = createHarness();
    try {
        rejected.handler('create', async () => ok({ succ: 0 }));
        await rejected.controller.create(9003);
        assert.equal(rejected.lastRender()?.team, null);
        assert.deepEqual(rejected.notices(), []);
    } finally { rejected.dispose(); }

    const offline = createHarness();
    try {
        offline.handler('create', async () => ({ status: ScopedRequestStatus.Offline }));
        await offline.controller.create(9003);
        assert.equal(offline.lastRender()?.team, null);
        assert.deepEqual(offline.notices(), [rallyEvents.RallyNotice.RequestOffline]);
    } finally { offline.dispose(); }
});

test('队伍广播：加入/队长顺延刷新、解散/超时关闭、被移出清空、非本队与坏包忽略', async () => {
    const h = createHarness();
    try {
        await h.controller.create(9003);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 1, team: teamRaw({ members: [member('100'), member('200')] }) });
        let team = h.lastRender()?.team;
        assert.equal(team?.curCount, 2);
        assert.equal(team?.freeSlots, 0);
        assert.equal(team?.members[1].canKick, true);

        h.net.emit('CmdRallyTeamBroMsg', { teamId: '999', reason: 4 });
        assert.equal(h.lastRender()?.team?.teamId, '700', '非本队广播不改状态');
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 9 });
        assert.equal(h.lastRender()?.team?.teamId, '700', '坏广播不改状态');

        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 6, team: teamRaw({ leaderId: '200', members: [member('100'), member('200')] }) });
        team = h.lastRender()?.team;
        assert.equal(team?.isLeader, false);
        assert.equal(team?.canStart, false);
        assert.equal(team?.canQuit, true);

        const before = h.invalidations();
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 4 });
        assert.equal(h.lastRender()?.team, null);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.TeamDisbanded);
        assert.ok(h.invalidations() > before);

        await h.controller.create(9003);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 5 });
        assert.equal(h.lastRender()?.team, null);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.TeamTimeout);

        await h.controller.create(9003);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 2, team: teamRaw({ leaderId: '200', members: [member('200')] }) });
        assert.equal(h.lastRender()?.team, null);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.RemovedFromTeam);
    } finally { h.dispose(); }
});

test('Intent→请求：立即战斗/踢人/解散/退出按 can* 判定发出，忽略其他会话意图', async () => {
    const h = createHarness();
    try {
        await h.controller.create(9003);
        h.intent({ kind: rallyEvents.RallyIntent.Start }, 'other-scope');
        assert.equal(h.calls.start.length, 0);

        h.intent({ kind: rallyEvents.RallyIntent.Start });
        await flush();
        assert.deepEqual(h.calls.start, [['700']]);
        assert.equal(h.lastRender()?.team?.canStart, false, '等待开战广播期间防重入');
        h.intent({ kind: rallyEvents.RallyIntent.Start });
        await flush();
        assert.equal(h.calls.start.length, 1);

        h.intent({ kind: rallyEvents.RallyIntent.Kick, memberId: '100' });
        h.intent({ kind: rallyEvents.RallyIntent.Kick, memberId: '404' });
        assert.equal(h.calls.kick.length, 0);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.ActionUnavailable);

        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 1, team: teamRaw({ members: [member('100'), member('200')] }) });
        h.handler('kick', async () => ok({ succ: 1 }));
        h.intent({ kind: rallyEvents.RallyIntent.Kick, memberId: '200' });
        await flush();
        assert.deepEqual(h.calls.kick, [['700', '200']]);

        h.handler('disband', async () => ok({ succ: 1 }));
        h.intent({ kind: rallyEvents.RallyIntent.Disband });
        await flush();
        assert.deepEqual(h.calls.disband, [['700']]);
        assert.equal(h.lastRender()?.team, null);
    } finally { h.dispose(); }

    const memberHarness = createHarness({ selfRoleId: '200' });
    try {
        memberHarness.handler('create', async () => ok(teamRsp({ leaderId: '100', members: [member('100'), member('200')] })));
        await memberHarness.controller.create(9003);
        assert.equal(memberHarness.lastRender()?.team?.canQuit, true);
        memberHarness.intent({ kind: rallyEvents.RallyIntent.Disband });
        await flush();
        assert.equal(memberHarness.calls.disband.length, 0);
        memberHarness.intent({ kind: rallyEvents.RallyIntent.Quit });
        await flush();
        assert.deepEqual(memberHarness.calls.quit, [['700']]);
        assert.equal(memberHarness.lastRender()?.team, null);
    } finally { memberHarness.dispose(); }
});

test('手动加入列表：打开加载、加入成功入队并收起列表、加入失败刷新该页、空/未知目标拦截', async () => {
    const h = createHarness();
    try {
        h.intent({ kind: rallyEvents.RallyIntent.OpenList, levelMin: 1, levelMax: 14 });
        await flush();
        assert.deepEqual(h.calls.list, [[1, 14, '0']]);
        let list = h.lastRender()?.list;
        assert.equal(list?.visible, true);
        assert.equal(list?.teams.length, 1);
        assert.equal(list?.teams[0].teamId, '701');
        assert.equal(list?.teams[0].canJoin, true);

        h.intent({ kind: rallyEvents.RallyIntent.Join, teamId: '999' });
        await flush();
        assert.equal(h.calls.join.length, 0);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.ActionUnavailable);

        h.handler('join', async () => ok({ succ: 0 }));
        const listCalls = h.calls.list.length;
        h.intent({ kind: rallyEvents.RallyIntent.Join, teamId: '701' });
        await flush();
        await flush();
        assert.deepEqual(h.calls.join, [['701']]);
        assert.equal(h.calls.list.length, listCalls + 1, '加入失败后刷新该页');
        assert.equal(h.lastRender()?.team, null);
        assert.equal(h.lastRender()?.list.visible, true);

        h.handler('join', async () => ok(teamRsp()));
        h.intent({ kind: rallyEvents.RallyIntent.Join, teamId: '701' });
        await flush();
        assert.equal(h.lastRender()?.team?.teamId, '700');
        assert.equal(h.lastRender()?.list.visible, false);

        await h.controller.create(9003);
        h.handler('list', async () => ok({ succ: 1, teams: [], hasMore: 0 }));
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 4 });
        h.intent({ kind: rallyEvents.RallyIntent.OpenList, levelMin: 0, levelMax: 0 });
        await flush();
        assert.equal(h.lastRender()?.list.visible, true);
        assert.equal(h.lastRender()?.list.empty, true);
        h.intent({ kind: rallyEvents.RallyIntent.CloseList });
        assert.equal(h.lastRender()?.list.visible, false);
    } finally { h.dispose(); }
});

test('手动加入列表：StepListFilter 按上下限步进重拉列表，无变化或关闭筛选时不发请求', async () => {
    const h = createHarness();
    try {
        h.intent({ kind: rallyEvents.RallyIntent.OpenList, levelMin: 0, levelMax: 0 });
        await flush();
        h.intent({ kind: rallyEvents.RallyIntent.StepListFilter, field: 'min', delta: 1 });
        await flush();
        assert.deepEqual(h.calls.list.at(-1), [1, 0, '0']);
        assert.equal(h.lastRender()?.list.levelMin, 1);
        assert.equal(h.lastRender()?.list.canStepFilter, true);
        h.intent({ kind: rallyEvents.RallyIntent.StepListFilter, field: 'max', delta: 1 });
        await flush();
        assert.deepEqual(h.calls.list.at(-1), [1, 1, '0']);
        const callsBefore = h.calls.list.length;
        h.intent({ kind: rallyEvents.RallyIntent.StepListFilter, field: 'min', delta: 1 });
        await flush();
        assert.equal(h.calls.list.length, callsBefore, '下限被上限夹住无变化时不得重拉');
        h.intent({ kind: rallyEvents.RallyIntent.StepListFilter, field: 'max', delta: -1 });
        await flush();
        assert.deepEqual(h.calls.list.at(-1), [1, 0, '0']);
    } finally { h.dispose(); }

    const baseConfig = loadRallyConfig();
    const disabled = createHarness({ config: { ...baseConfig, battle: { ...baseConfig.battle, manualJoinFilterEnabled: false } } });
    try {
        disabled.intent({ kind: rallyEvents.RallyIntent.OpenList, levelMin: 0, levelMax: 0 });
        await flush();
        const callsBefore = disabled.calls.list.length;
        disabled.intent({ kind: rallyEvents.RallyIntent.StepListFilter, field: 'min', delta: 1 });
        await flush();
        assert.equal(disabled.calls.list.length, callsBefore, '关闭等级筛选时步进无效');
        assert.equal(disabled.lastRender()?.list.canStepFilter, false);
    } finally { disabled.dispose(); }
});

test('邀请/招募复用 CmdTeam*：battleType 用 SLG 1003、battleId 用目标野怪 id，失败回包与参数校验正确', async () => {
    const h = createHarness();
    try {
        await h.controller.create(9003);
        const attr = { roleId: '100', attrKeys: ['hp'], attrValues: [1], cards: [1], modifyList: [] } as CmdBattleRoleAttr;

        h.intent({ kind: rallyEvents.RallyIntent.Recruit });
        await flush();
        assert.deepEqual(h.calls.recruitSend, [[1003, 9003, null]], '无出战数据也允许发布招募（attr 为可选字段）');
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.RecruitSent);
        h.handler('recruitSend', async () => ok({ ret: 0 }));
        h.intent({ kind: rallyEvents.RallyIntent.Recruit });
        await flush();
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.RecruitFailed);

        const inviteCalls = h.calls.invite.length;
        h.intent({ kind: rallyEvents.RallyIntent.Invite, targetId: '300' });
        await flush();
        assert.equal(h.calls.invite.length, inviteCalls, '缺少出战数据时不发邀请');
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.LineupMissing);

        h.setLineup(attr);
        h.intent({ kind: rallyEvents.RallyIntent.Invite, targetId: '300' });
        await flush();
        assert.deepEqual(h.calls.invite.at(-1), ['300', 1003, 9003, attr]);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.InviteSent);
        h.handler('invite', async () => ok({ ret: 0 }));
        h.intent({ kind: rallyEvents.RallyIntent.Invite, targetId: '300' });
        await flush();
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.InviteFailed);

        const inviteBefore = h.calls.invite.length;
        h.intent({ kind: rallyEvents.RallyIntent.Invite, targetId: 'bad-id' });
        await flush();
        assert.equal(h.calls.invite.length, inviteBefore, '非法目标 ID 在仓库层拦截');
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.RequestInvalid);

        h.intent({ kind: rallyEvents.RallyIntent.ReplyInvite, inviteId: '300', agree: true });
        await flush();
        assert.deepEqual(h.calls.replyInvite.at(-1), ['300', true, attr]);
        h.intent({ kind: rallyEvents.RallyIntent.ReplyInvite, inviteId: '300', agree: false });
        await flush();
        assert.deepEqual(h.calls.replyInvite.at(-1), ['300', false, null]);

        h.intent({ kind: rallyEvents.RallyIntent.RecruitJoin, roleId: '300' });
        await flush();
        assert.equal(h.calls.recruitJoin.length, 0, '已在队伍中不可加入招募');
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.ActionUnavailable);

        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 4 });
        h.intent({ kind: rallyEvents.RallyIntent.RecruitJoin, roleId: '300' });
        await flush();
        assert.deepEqual(h.calls.recruitJoin.at(-1), ['300', attr]);
        h.handler('recruitJoin', async () => ok({ ret: 0 }));
        h.intent({ kind: rallyEvents.RallyIntent.RecruitJoin, roleId: '300' });
        await flush();
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.RecruitJoinFailed);
        h.handler('replyInvite', async () => ok({ ret: 0 }));
        h.intent({ kind: rallyEvents.RallyIntent.ReplyInvite, inviteId: '300', agree: true });
        await flush();
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.InviteReplyFailed);
    } finally { h.dispose(); }

    const noLineup = createHarness();
    try {
        noLineup.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 4 });
        noLineup.intent({ kind: rallyEvents.RallyIntent.RecruitJoin, roleId: '300' });
        await flush();
        assert.equal(noLineup.calls.recruitJoin.length, 0);
        assert.equal(noLineup.notices().at(-1), rallyEvents.RallyNotice.LineupMissing);
    } finally { noLineup.dispose(); }
});

test('邀请好友弹窗：加载好友列表、过滤自己/队员、上限 15、关闭与邀请成功收起', async () => {
    const attr = { roleId: '100', attrKeys: ['hp'], attrValues: [1], cards: [1], modifyList: [] } as CmdBattleRoleAttr;
    let pendingLoad: (() => void) | null = null;
    const friendTargets: rallyTypes.IRallyInviteTarget[] = [
        { roleId: '100', name: '自己', level: 9, power: '999', online: true },
        { roleId: '101', name: '队员', level: 8, power: '888', online: true },
        { roleId: '300', name: '阿青', level: 7, power: '777', online: true },
        { roleId: '301', name: '小白', level: 6, power: '666', online: false },
    ];
    const h = createHarness({
        inviteTargets: () => new Promise((resolve) => { pendingLoad = () => resolve(friendTargets); }),
    });
    try {
        h.handler('create', async () => ok(teamRsp({ capacity: 3, members: [member('100'), member('101')] })));
        await h.controller.create(9003);
        h.setLineup(attr);

        h.intent({ kind: rallyEvents.RallyIntent.OpenInvite });
        assert.equal(h.lastRender()?.invitePicker.visible, true);
        assert.equal(h.lastRender()?.invitePicker.loading, true);
        pendingLoad?.();
        await flush();
        const picker = h.lastRender()?.invitePicker;
        assert.equal(picker?.loading, false);
        assert.equal(picker?.empty, false);
        assert.equal(picker?.targets.map((row) => row.roleId).join(','), '300,301', '排除自己与已在队伍成员');
        assert.equal(picker?.targets[0].online, true);
        assert.equal(picker?.canInvite, true);

        h.intent({ kind: rallyEvents.RallyIntent.CloseInvite });
        assert.equal(h.lastRender()?.invitePicker.visible, false);

        h.intent({ kind: rallyEvents.RallyIntent.OpenInvite });
        pendingLoad?.();
        await flush();
        h.handler('invite', async () => ok({ ret: 0 }));
        h.intent({ kind: rallyEvents.RallyIntent.Invite, targetId: '300' });
        await flush();
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.InviteFailed);
        assert.equal(h.lastRender()?.invitePicker.visible, true, '邀请失败保留选择弹窗');

        h.handler('invite', async () => ok({ ret: 1 }));
        h.intent({ kind: rallyEvents.RallyIntent.Invite, targetId: '300' });
        await flush();
        assert.deepEqual(h.calls.invite.at(-1), ['300', 1003, 9003, attr]);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.InviteSent);
        const afterInvite = h.lastRender()?.invitePicker;
        assert.equal(afterInvite?.visible, true, '邀请成功后保留选择弹窗并标记已邀请');
        assert.equal(afterInvite?.targets.find((row) => row.roleId === '300')?.invited, true);
        assert.equal(afterInvite?.canInviteAll, false, '无在线未邀请好友时全部招募不可用');

        h.intent({ kind: rallyEvents.RallyIntent.SetInviteTab, tab: rallyTypes.RallyInviteTab.Recommend });
        assert.equal(h.lastRender()?.invitePicker.activeTab, rallyTypes.RallyInviteTab.Recommend);
        h.intent({ kind: rallyEvents.RallyIntent.SetInviteTab, tab: rallyTypes.RallyInviteTab.Friend });
        assert.equal(h.lastRender()?.invitePicker.activeTab, rallyTypes.RallyInviteTab.Friend);

        h.intent({ kind: rallyEvents.RallyIntent.InviteAllOnline });
        await flush();
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.InviteAllNone);
        assert.equal(h.calls.invite.length, 2, '无可邀请的在线好友时不发请求');
    } finally { h.dispose(); }

    const bulk = createHarness({
        inviteTargets: async () => [
            { roleId: '300', name: '阿青', level: 7, power: '777', online: true, avatarId: 'a300' },
            { roleId: '301', name: '小白', level: 6, power: '666', online: true, avatarId: 'a301' },
            { roleId: '302', name: '小黑', level: 5, power: '555', online: false },
        ],
    });
    try {
        bulk.handler('create', async () => ok(teamRsp({ capacity: 4, members: [member('100')] })));
        await bulk.controller.create(9003);
        bulk.setLineup(attr);
        bulk.intent({ kind: rallyEvents.RallyIntent.OpenInvite });
        await flush();
        assert.equal(bulk.lastRender()?.invitePicker.canInviteAll, true);
        bulk.intent({ kind: rallyEvents.RallyIntent.InviteAllOnline });
        await flush();
        assert.deepEqual(bulk.calls.invite.map((call) => call[0]), ['300', '301'], '全部招募只邀请在线且未邀请的好友');
        assert.equal(bulk.notices().at(-1), rallyEvents.RallyNotice.InviteAllSent);
        const bulkPicker = bulk.lastRender()?.invitePicker;
        assert.equal(bulkPicker?.targets.find((row) => row.roleId === '300')?.invited, true);
        assert.equal(bulkPicker?.targets.find((row) => row.roleId === '301')?.invited, true);
        assert.equal(bulkPicker?.canInviteAll, false);
        bulk.intent({ kind: rallyEvents.RallyIntent.InviteAllOnline });
        await flush();
        assert.equal(bulk.notices().at(-1), rallyEvents.RallyNotice.InviteAllNone);
        assert.equal(bulk.calls.invite.length, 2);
    } finally { bulk.dispose(); }

    const many = Array.from({ length: 20 }, (_, index) => ({
        roleId: String(500 + index), name: `好友${index}`, level: 1, power: '1', online: index % 2 === 0,
    }));
    const limited = createHarness({ inviteTargets: async () => many });
    try {
        await limited.controller.create(9003);
        limited.intent({ kind: rallyEvents.RallyIntent.OpenInvite });
        await flush();
        assert.equal(limited.lastRender()?.invitePicker.targets.length, 15, '好友列表最多展示 15 行');

        const nonLeader = createHarness({ selfRoleId: '101' });
        try {
            nonLeader.handler('create', async () => ok(teamRsp({ members: [member('100'), member('101')] })));
            await nonLeader.controller.create(9003);
            nonLeader.intent({ kind: rallyEvents.RallyIntent.OpenInvite });
            await flush();
            assert.equal(nonLeader.lastRender()?.invitePicker.visible, false, '非队长不能打开邀请选择');
            assert.equal(nonLeader.notices().at(-1), rallyEvents.RallyNotice.ActionUnavailable);
        } finally { nonLeader.dispose(); }
    } finally { limited.dispose(); }
});

test('收到邀请弹窗：仅处理 SLG 1003 广播，接受/拒绝/忽略与关闭派发正确', async () => {
    const attr = { roleId: '100', attrKeys: ['hp'], attrValues: [1], cards: [1], modifyList: [] } as CmdBattleRoleAttr;
    const h = createHarness();
    const inviteBro = (roleId: string, battleType = 1003, battleId = 9003) => ({
        info: { invite: { roleId, name: `队长${roleId}`, power: 500 }, battleType, battleId },
    });
    try {
        h.net.emit('CmdTeamInviteBroMsg', inviteBro('300', 1001, 9003));
        assert.equal(h.lastRender()?.incomingInvite, null, '非 SLG 集结邀请忽略');
        h.net.emit('CmdTeamInviteBroMsg', inviteBro('300'));
        const incoming = h.lastRender()?.incomingInvite;
        assert.deepEqual(incoming, {
            inviteId: '300', inviterName: '队长300', inviterPower: 500, targetId: 9003, targetName: '怪9003', busy: false,
        });

        h.handler('replyInvite', async () => ok({ ret: 0 }));
        h.intent({ kind: rallyEvents.RallyIntent.ReplyInvite, inviteId: '300', agree: true });
        await flush();
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.InviteReplyFailed);
        assert.equal(h.lastRender()?.incomingInvite?.inviteId, '300', '回复失败保留邀请弹窗');

        h.handler('replyInvite', async () => ok({ ret: 1 }));
        h.setLineup(attr);
        h.intent({ kind: rallyEvents.RallyIntent.ReplyInvite, inviteId: '300', agree: true });
        await flush();
        assert.deepEqual(h.calls.replyInvite.at(-1), ['300', true, attr]);
        assert.equal(h.lastRender()?.incomingInvite, null, '成功回复后关闭邀请弹窗');

        h.net.emit('CmdTeamInviteBroMsg', inviteBro('301'));
        h.intent({ kind: rallyEvents.RallyIntent.ReplyInvite, inviteId: '301', agree: false });
        await flush();
        assert.deepEqual(h.calls.replyInvite.at(-1), ['301', false, null]);
        assert.equal(h.lastRender()?.incomingInvite, null);

        h.net.emit('CmdTeamInviteBroMsg', inviteBro('302'));
        h.intent({ kind: rallyEvents.RallyIntent.DismissInvite, inviteId: '999' });
        assert.equal(h.lastRender()?.incomingInvite?.inviteId, '302');
        h.intent({ kind: rallyEvents.RallyIntent.DismissInvite, inviteId: '302' });
        assert.equal(h.lastRender()?.incomingInvite, null);

        h.net.emit('CmdTeamInviteBroMsg', inviteBro('303'));
        assert.equal(h.lastRender()?.incomingInvite?.inviteId, '303');
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 1, team: teamRaw({ members: [member('300'), member('100')] }) });
        assert.equal(h.lastRender()?.team?.teamId, '700', '接受邀请后由 CmdRallyTeamBroMsg 建立队伍视图');
        assert.equal(h.lastRender()?.incomingInvite, null, '入队后收起待处理邀请');
        h.net.emit('CmdTeamInviteBroMsg', inviteBro('304'));
        assert.equal(h.lastRender()?.incomingInvite, null, '已在队伍时不弹出邀请');
    } finally { h.dispose(); }
});

test('自动加入：设置态类型/次数/预扣/出战方案，开启后锁定，停止后关闭并退还预览正确', async () => {
    const h = createHarness({ stamina: 100 });
    try {
        h.intent({ kind: rallyEvents.RallyIntent.OpenAutoJoin });
        assert.equal(h.lastRender()?.autoJoin.visible, true);
        h.net.emit('CmdAutoJoinBroMsg', { reason: 2, state: autoState({ state: 2, usedCount: 0, totalCount: 0, prepaidStamina: 0, closeReason: 0 }) });
        let auto = h.lastRender()?.autoJoin;
        assert.equal(auto?.types.length, 1);
        assert.equal(auto?.types[0].staminaCost, 30);

        h.intent({ kind: rallyEvents.RallyIntent.ToggleAutoJoinType, typeId: 1 });
        assert.deepEqual(h.lastRender()?.autoJoin.selectedTypes, [1]);
        assert.equal(h.lastRender()?.autoJoin.maxCount, 3);

        h.intent({ kind: rallyEvents.RallyIntent.SetAutoJoinCount, count: 9 });
        auto = h.lastRender()?.autoJoin;
        assert.equal(auto?.count, 3, '次数夹取到可参与上限');
        assert.equal(auto?.prepaidPreview, 90);

        h.intent({ kind: rallyEvents.RallyIntent.RefreshAutoJoinLineup });
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.LineupMissing);
        assert.equal(h.lastRender()?.autoJoin.canStart, false);

        const attr = { roleId: '100', attrKeys: ['hp'], attrValues: [1], cards: [1], modifyList: [] } as CmdBattleRoleAttr;
        h.setLineup(attr);
        h.intent({ kind: rallyEvents.RallyIntent.RefreshAutoJoinLineup });
        assert.equal(h.lastRender()?.autoJoin.hasLineup, true);
        assert.equal(h.lastRender()?.autoJoin.canStart, true);

        h.intent({ kind: rallyEvents.RallyIntent.SetAutoJoinCount, count: 2 });
        h.intent({ kind: rallyEvents.RallyIntent.StartAutoJoin });
        await flush();
        assert.deepEqual(h.calls.setAutoJoin.map(call => [call[0], call[1], (call[2] as { roleId: string }).roleId]), [[[1], 2, '100']]);
        auto = h.lastRender()?.autoJoin;
        assert.equal(auto?.open, true);
        assert.equal(auto?.canStop, true);
        assert.equal(auto?.refundPreview, 60);
        assert.equal(auto?.lineupLocked, true);
        assert.equal(auto?.usedCount, 0);
        assert.equal(auto?.totalCount, 2);

        const noticesBefore = h.notices().length;
        h.intent({ kind: rallyEvents.RallyIntent.RefreshAutoJoinLineup });
        h.intent({ kind: rallyEvents.RallyIntent.ToggleAutoJoinType, typeId: 1 });
        h.intent({ kind: rallyEvents.RallyIntent.SetAutoJoinCount, count: 1 });
        assert.deepEqual(h.lastRender()?.autoJoin.selectedTypes, [1]);
        assert.equal(h.lastRender()?.autoJoin.count, 2);
        assert.deepEqual(h.notices().slice(noticesBefore), [
            rallyEvents.RallyNotice.LineupLocked, rallyEvents.RallyNotice.LineupLocked, rallyEvents.RallyNotice.LineupLocked,
        ]);

        h.intent({ kind: rallyEvents.RallyIntent.StopAutoJoin });
        await flush();
        assert.equal(h.calls.stopAutoJoin.length, 1);
        auto = h.lastRender()?.autoJoin;
        assert.equal(auto?.open, false);
        assert.equal(auto?.closeReason, 3);
        assert.equal(auto?.canStop, false);

        h.intent({ kind: rallyEvents.RallyIntent.CloseAutoJoin });
        assert.equal(h.lastRender()?.autoJoin.visible, false);
    } finally { h.dispose(); }
});

test('出战方案编辑只在设置态打开，清空阵容后不能继续使用旧方案', () => {
    const h = createHarness({ stamina: 100, lineup: { roleId: '100', cards: [68001] } as CmdBattleRoleAttr });
    try {
        h.intent({ kind: rallyEvents.RallyIntent.OpenAutoJoin });
        h.intent({ kind: rallyEvents.RallyIntent.EditAutoJoinLineup });
        assert.equal(h.commands.at(-1)?.command.kind, rallyEvents.RallyViewCommand.EditLineup);
        h.setLineup(null);
        h.intent({ kind: rallyEvents.RallyIntent.RefreshAutoJoinLineup });
        assert.equal(h.lastRender()?.autoJoin.hasLineup, false);
        h.net.emit('CmdAutoJoinBroMsg', { reason: 3, state: autoState({
            joinTypes: [{ typeId: 1, name: '精英野怪', staminaCost: 30, queueCount: 0, queueMax: 1 }],
        }) });
        assert.equal(h.lastRender()?.autoJoin.types[0].selected, true, '重连后排队数量为零的运行中类型仍展示');
        h.intent({ kind: rallyEvents.RallyIntent.EditAutoJoinLineup });
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.LineupLocked);
    } finally { h.dispose(); }
});

test('自动加入广播：参战/结算刷新行动力，关闭原因映射提示；未选类型不可开启', async () => {
    const h = createHarness({ stamina: 100, lineup: { roleId: '100', attrKeys: [], attrValues: [], cards: [], modifyList: [] } as CmdBattleRoleAttr });
    try {
        h.net.emit('CmdAutoJoinBroMsg', { reason: 2, state: autoState({ state: 2, usedCount: 2, totalCount: 2, prepaidStamina: 60, closeReason: 2 }) });
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.AutoJoinCountUsed);
        assert.ok(h.invalidations() >= 1);
        const before = h.invalidations();
        h.net.emit('CmdAutoJoinBroMsg', { reason: 3, state: autoState({ state: 1, usedCount: 1, totalCount: 2, prepaidStamina: 60 }) });
        assert.ok(h.invalidations() > before);
        assert.equal(h.lastRender()?.autoJoin.usedCount, 1);
        assert.equal(h.lastRender()?.autoJoin.refundPreview, 30);
        h.net.emit('CmdAutoJoinBroMsg', { reason: 2, state: autoState({ state: 2, usedCount: 1, totalCount: 2, prepaidStamina: 60, closeReason: 1 }) });
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.AutoJoinExpired);
        h.net.emit('CmdAutoJoinBroMsg', { reason: 9 });
        assert.equal(h.lastRender()?.autoJoin.open, false);

        h.intent({ kind: rallyEvents.RallyIntent.OpenAutoJoin });
        h.intent({ kind: rallyEvents.RallyIntent.RefreshAutoJoinLineup });
        assert.equal(h.lastRender()?.autoJoin.hasLineup, true);
        h.intent({ kind: rallyEvents.RallyIntent.StartAutoJoin });
        await flush();
        assert.equal(h.calls.setAutoJoin.length, 0);
        assert.equal(h.notices().at(-1), rallyEvents.RallyNotice.AutoJoinCountInvalid);
    } finally { h.dispose(); }
});

test('开战衔接：真人席位收到 Bro(3) 只发起一次 requestBattleStart 并复用 BIGMAP_BATTLE_READY', async () => {
    const h = createHarness();
    try {
        await h.controller.create(9003);
        const fighting = teamRaw({ state: 2, countdownEndAt: 0 });
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: fighting });
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: fighting });
        assert.equal(h.battleCalls.length, 1);
        const call = h.battleCalls[0];
        assert.equal(call.type, 1003);
        assert.deepEqual(call.params, ['9003']);
        assert.equal(call.caller, h.controller);
        const battle: ZCBattleStart = { battleId: 'b', seed: '1', version: 'v1', units: [] };
        h.pendingBattles[0].finish(battle);
        await flush();
        assert.equal(h.readyEvents.length, 1);
        assert.deepEqual(JSON.parse(JSON.stringify(h.readyEvents[0])), { battle, battleType: 1003, rally: true, rallyAutoJoin: { roleIds: [], developInterval: 0 } });
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: fighting });
        await flush();
        assert.equal(h.battleCalls.length, 1, '同一队伍只触发一次开战衔接');
    } finally { h.dispose(); }
});

test('自动加入托管席位收到 Bro(3) 不发起开战请求也不跳转战斗页', async () => {
    const h = createHarness({ selfRoleId: '100' });
    try {
        h.handler('create', async () => ok(teamRsp({ leaderId: '200', members: [member('200'), member('100', 2)] })));
        await h.controller.create(9003);
        assert.equal(h.lastRender()?.team?.isAutoJoinSeat, true);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: teamRaw({ state: 2, leaderId: '200', members: [member('200'), member('100', 2)] }) });
        await flush();
        assert.equal(h.battleCalls.length, 0);
        assert.equal(h.readyEvents.length, 0);
    } finally { h.dispose(); }
});

test('开战请求失败：服务端已提示时不补本地文案，其它失败提示后可重试', async () => {
    const server = createHarness();
    try {
        await server.controller.create(9003);
        server.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: teamRaw({ state: 2 }) });
        server.pendingBattles[0].finish(null, NetFailureReason.ServerError);
        await flush();
        assert.equal(server.readyEvents.length, 0);
        assert.equal(server.notices().includes(rallyEvents.RallyNotice.BattleStartFailed), false);
    } finally { server.dispose(); }

    const timeout = createHarness();
    try {
        await timeout.controller.create(9003);
        const fighting = teamRaw({ state: 2 });
        timeout.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: fighting });
        timeout.pendingBattles[0].finish(null, NetFailureReason.Timeout);
        await flush();
        assert.equal(timeout.notices().at(-1), rallyEvents.RallyNotice.BattleStartFailed);
        timeout.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: fighting });
        await flush();
        assert.equal(timeout.battleCalls.length, 2, '失败后允许再次触发');
    } finally { timeout.dispose(); }
});

test('关页/切号：迟到回包不写入状态，释放网络宿主与定时器，Disposed 事件只认同会话', async () => {
    const h = createHarness();
    try {
        let finishCreate!: (outcome: IRallyGatewayOutcome) => void;
        h.handler('create', () => new Promise(resolve => { finishCreate = resolve; }));
        const pending = h.controller.create(9003);
        assert.equal(h.renders.length > 0, true);
        const renderCount = h.renders.length;
        h.controller.dispose();
        assert.deepEqual(h.net.removed, [h.controller]);
        assert.equal(h.tickStopped(), 1);
        finishCreate(ok(teamRsp()));
        await pending;
        assert.equal(h.teamModel.team, null);
        assert.equal(h.renders.length, renderCount, '销毁后不再发布渲染');
        h.tick();
        assert.equal(h.renders.length, renderCount);
    } finally { h.dispose(); }

    const disposed = createHarness();
    try {
        EventMgr.instance.emit(rallyEvents.RallyUiEvent.Disposed, { scope: 'other' });
        assert.deepEqual(disposed.net.removed, []);
        EventMgr.instance.emit(rallyEvents.RallyUiEvent.Disposed, { scope: disposed.controller.eventScope });
        assert.deepEqual(disposed.net.removed, [disposed.controller]);
        disposed.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 4 });
        assert.equal(disposed.teamModel.team, null);
    } finally { disposed.dispose(); }
});

test('集结解散后取消在途开战请求，迟到的成功回包不能跳转', async () => {
    const h = createHarness();
    try {
        await h.controller.create(9003);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3 });
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 4 });
        assert.equal(h.battleCalls[0].cancelled, true);
        h.pendingBattles[0].finish({ battleId: 'old', seed: '1', version: '1', units: [] });
        await flush();
        assert.equal(h.readyEvents.length, 0);
    } finally { h.dispose(); }
});

test('首次打开无需等待自动加入推送即可选择精英野怪，按配置预扣并携带当前出战方案', async () => {
    const lineup = { roleId: '100', cards: [68001] } as CmdBattleRoleAttr;
    const h = createHarness({ stamina: 180, lineup });
    try {
        h.intent({ kind: rallyEvents.RallyIntent.OpenAutoJoin });
        h.intent({ kind: rallyEvents.RallyIntent.ToggleAutoJoinType, typeId: 1 });
        h.intent({ kind: rallyEvents.RallyIntent.SetAutoJoinCount, count: 5 });
        const view = h.lastRender()?.autoJoin;
        assert.equal(view?.prepaidPreview, 120);
        assert.equal(view?.maxCount, 2);
        assert.equal(view?.canStart, true);
        h.intent({ kind: rallyEvents.RallyIntent.StartAutoJoin });
        await flush();
        assert.deepEqual(h.calls.setAutoJoin, [[[1], 2, lineup]]);
    } finally { h.dispose(); }
});

test('托管开战名单省略成员时仍不进战斗，结算广播释放席位并恢复发起', async () => {
    const h = createHarness();
    try {
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 1,
            team: teamRaw({ leaderId: '200', members: [member('200'), member('100', 2)] }) });
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3,
            team: teamRaw({ leaderId: '200', state: 2, members: [] }) });
        h.net.emit('CmdAutoJoinBroMsg', { reason: 3, state: autoState() });
        assert.equal(h.battleCalls.length, 0);
        await h.controller.create(9003);
        assert.equal(h.calls.create.length, 0);
        h.net.emit('CmdAutoJoinBroMsg', { reason: 4, state: autoState() });
        await h.controller.create(9003);
        assert.equal(h.calls.create.length, 1);
    } finally { h.dispose(); }
});

test('开战广播先于创建响应，迟到的集结快照不会倒退战斗状态', async () => {
    const h = createHarness();
    try {
        const request = h.controller.create(9003);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: teamRaw({ state: 2 }) });
        await request;
        assert.equal(h.battleCalls.length, 1);
        assert.equal(h.lastRender()?.team?.canStart, false);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3, team: teamRaw({ state: 2 }) });
        assert.equal(h.battleCalls.length, 1);
    } finally { h.dispose(); }
});

test('真人开战仅携带队伍明确标记的托管角色和配置翻地间隔', async () => {
    const h = createHarness();
    try {
        await h.controller.create(9003);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3,
            team: teamRaw({ state: 2, members: [member('100'), member('200', 2)] }) });
        h.pendingBattles[0].finish({ battleId: 'b', seed: '1', version: 'v1', units: [] });
        await flush();
        assert.deepEqual(JSON.parse(JSON.stringify(h.readyEvents[0])).rallyAutoJoin,
            { roleIds: ['200'], developInterval: 0 });
    } finally { h.dispose(); }
});

test('开战名单仅含本人的玩家副本时，不把托管玩家拉进战斗页', async () => {
    const h = createHarness();
    try {
        await h.controller.create(9003);
        h.net.emit('CmdRallyTeamBroMsg', { teamId: '700', reason: 3 });
        const copy = { roleId: '100', unitType: BattleStartModel.ZC_BATTLE_UNIT_TYPE.PlayerCopy } as BattleStartModel.ZCBattleUnit;
        h.pendingBattles[0].finish({ battleId: 'copy', seed: '1', version: 'v1', units: [copy] });
        await flush();
        assert.equal(h.readyEvents.length, 0);
    } finally { h.dispose(); }
});
