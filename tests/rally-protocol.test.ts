import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import protobuf from 'protobufjs/light.js';
import Long from 'long';
import { ProtoCoder } from '../assets/script/framework/net/ProtoCoder';
import protobufRoot from '../assets/script/lib/protobuf/protoCompiledStatic';
import { assetPath } from './helpers/asset-paths';
import { loadTsModule } from './helpers/cc-sandbox';
import {
    normalizeAutoJoinBro,
    normalizeAutoJoinRsp,
    normalizeAutoJoinState,
    normalizeRallyAckRsp,
    normalizeRallyListRsp,
    normalizeRallyTeam,
    normalizeRallyTeamBro,
    normalizeRallyTeamRsp,
    normalizeTeamInviteBro,
} from '../assets/script/app/rally/model/RallyProtocol';

interface IRequestInstance {
    getReqMsgProtoName(): string;
    cmdReqMsg: Record<string, unknown>;
    caller: unknown;
    fCallback: (rsp: unknown) => void;
}

type RequestCtor = new (cmd: Record<string, unknown>, caller: unknown, callback: (rsp: unknown) => void) => IRequestInstance;

function loadRequestClasses(): Record<string, RequestCtor> {
    class RequestMsg {
        readonly caller: unknown;
        readonly fCallback: (rsp: unknown) => void;
        constructor(public cmdReqMsg: Record<string, unknown>, caller: unknown, callback: (rsp: unknown) => void) {
            this.caller = caller;
            this.fCallback = callback;
        }
    }
    const { exports, unresolved } = loadTsModule<Record<string, RequestCtor>>(
        'assets/script/app/rally/application/RequestRallyMsg.ts',
        { modules: { '/RequestMsg': { RequestMsg } } },
    );
    assert.deepEqual(unresolved, []);
    return exports;
}

const schema = JSON.parse(readFileSync(assetPath('config/protoCompiled.json'), 'utf8'));
const root = protobuf.Root.fromJSON(schema);
const messages = schema.nested.com.nested.xkhy.nested.tafang.nested.cmd.nested;
const RALLY_REQUEST_NAMES = [
    'CmdRallyCreateReqMsg', 'CmdRallyListReqMsg', 'CmdRallyJoinReqMsg', 'CmdRallyStartReqMsg',
    'CmdRallyDisbandReqMsg', 'CmdRallyQuitReqMsg', 'CmdRallyKickReqMsg', 'CmdAutoJoinSetReqMsg', 'CmdAutoJoinStopReqMsg',
] as const;
const RALLY_RESPONSE_NAMES = [
    'CmdRallyCreateRspMsg', 'CmdRallyListRspMsg', 'CmdRallyJoinRspMsg', 'CmdRallyStartRspMsg',
    'CmdRallyDisbandRspMsg', 'CmdRallyQuitRspMsg', 'CmdRallyKickRspMsg', 'CmdAutoJoinSetRspMsg', 'CmdAutoJoinStopRspMsg',
    'CmdRallyTeamBroMsg', 'CmdAutoJoinBroMsg',
] as const;

function roleRaw(roleId: string, name: string, img: number, power: number): Record<string, unknown> {
    return {
        roleId: Long.fromString(roleId, true), name, img, headFrame: 0, platformImg: '', level: 10,
        power, serverId: 1, selectServerId: 1, titleId: 0, usedSkinResId: 0,
    };
}

function teamRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        teamId: Long.fromString('18446744073709551615', true),
        targetId: 9003,
        leaderId: Long.fromString('9007199254740993', true),
        capacity: 2,
        state: 1,
        curCount: 2,
        targetLevel: 3,
        countdownEndAt: 1000,
        damageBonusPct: 5,
        members: [
            { roleId: Long.fromString('9007199254740993', true), unitType: 1, role: roleRaw('9007199254740993', '队长', 101, 50000) },
            { roleId: Long.fromString('1234567890123456789', true), unitType: 2, role: roleRaw('1234567890123456789', '托管', 202, 30000) },
        ],
        ...overrides,
    };
}

test('Rally 消息与字段已进入随包静态模块和 protoCompiled.json', () => {
    const compiled = protobufRoot.com.xkhy.tafang.cmd;
    for (const name of [...RALLY_REQUEST_NAMES, ...RALLY_RESPONSE_NAMES, 'RallyTeamInfo', 'RallyTeamBriefInfo', 'AutoJoinStateInfo', 'AutoJoinTypeInfo', 'RallyMemberInfo']) {
        assert.ok(messages[name], `${name} 不在 protoCompiled.json`);
        if (messages[name].fields) {
            assert.equal(typeof compiled[name]?.encode, 'function', `${name} 未生成到运行时`);
            for (const field of Object.keys(messages[name].fields)) assert.ok(field in compiled[name].prototype, `${name}.${field} 缺失`);
        }
    }
});

test('九组 Rally 请求可编码，MessageId 已登记且可按真实消息号解码响应与广播', async () => {
    const coder = new ProtoCoder();
    await coder.init();
    const teamId = '18446744073709551615';
    const memberId = '9007199254740993';
    const requests = [
        ['CmdRallyCreateReqMsg', { targetId: 9003 }, 9003],
        ['CmdRallyListReqMsg', { levelMin: 1, levelMax: 14, cursor: teamId }, teamId],
        ['CmdRallyJoinReqMsg', { teamId }, teamId],
        ['CmdRallyStartReqMsg', { teamId }, teamId],
        ['CmdRallyDisbandReqMsg', { teamId }, teamId],
        ['CmdRallyQuitReqMsg', { teamId }, teamId],
        ['CmdRallyKickReqMsg', { teamId, memberId }, memberId],
        ['CmdAutoJoinSetReqMsg', { joinTypes: [1], count: 3, attr: { roleId: memberId, attrKeys: ['hp'], attrValues: [10], cards: [1], modifyList: [] } }, memberId],
        ['CmdAutoJoinStopReqMsg', {}, undefined],
    ] as const;
    for (const [name, body, checkId] of requests) {
        const rspName = name.replace('ReqMsg', 'RspMsg');
        assert.ok(coder.getMessageId(name) > 0, `${name} 未登记 MessageId`);
        const decoded = root.lookupType(`com.xkhy.tafang.cmd.${name}`).decode(coder.encode(name, body));
        if (checkId !== undefined) {
            const expected = name === 'CmdRallyCreateReqMsg' ? 9003 : checkId;
            const value = name === 'CmdRallyCreateReqMsg' ? decoded.targetId
                : name === 'CmdAutoJoinSetReqMsg' ? decoded.attr.roleId : name === 'CmdRallyKickReqMsg' ? decoded.memberId
                    : name === 'CmdRallyListReqMsg' ? decoded.cursor : decoded.teamId;
            assert.equal(String(value), String(expected), name);
        }
        const rsp = coder.decodeDataById(coder.getMessageId(name), root.lookupType(`com.xkhy.tafang.cmd.${rspName}`).encode({ succ: 1 }).finish());
        assert.ok(rsp, rspName);
    }
    for (const [name, payload] of [
        ['CmdRallyTeamBroMsg', { teamId: Long.fromString(teamId, true), reason: 3, team: teamRaw({ teamId: Long.fromString(teamId, true) }) }],
        ['CmdAutoJoinBroMsg', { reason: 2, state: { state: 2, usedCount: 1, totalCount: 3, prepaidStamina: 120, closeReason: 1 } }],
    ] as const) {
        const id = root.lookupEnum('com.xkhy.tafang.cmd.MessageId').values[name];
        assert.ok(id > 0, `${name} 未登记 MessageId`);
        const decoded = coder.decodeDataById(id, root.lookupType(`com.xkhy.tafang.cmd.${name}`).encode(payload).finish());
        assert.ok(decoded, name);
    }
});

test('请求包装类映射到对应协议名并保留 uint64 十进制字符串', () => {
    const requests = loadRequestClasses();
    const cases = [
        ['RequestRallyCreate', 'CmdRallyCreateReqMsg'], ['RequestRallyList', 'CmdRallyListReqMsg'],
        ['RequestRallyJoin', 'CmdRallyJoinReqMsg'], ['RequestRallyStart', 'CmdRallyStartReqMsg'],
        ['RequestRallyDisband', 'CmdRallyDisbandReqMsg'], ['RequestRallyQuit', 'CmdRallyQuitReqMsg'],
        ['RequestRallyKick', 'CmdRallyKickReqMsg'], ['RequestAutoJoinSet', 'CmdAutoJoinSetReqMsg'],
        ['RequestAutoJoinStop', 'CmdAutoJoinStopReqMsg'],
    ] as const;
    for (const [className, name] of cases) {
        const Ctor = requests[className];
        assert.equal(typeof Ctor, 'function', className);
        const callback = () => {};
        const caller = {};
        const request = new Ctor({ teamId: '18446744073709551615' }, caller, callback);
        assert.equal(request.getReqMsgProtoName(), name);
        assert.equal(request.cmdReqMsg.teamId, '18446744073709551615');
        assert.equal(request.caller, caller);
        assert.equal(request.fCallback, callback);
    }
});

test('真实编解码后的 RallyTeamInfo 归一化为十进制字符串且完整保留成员', async () => {
    const coder = new ProtoCoder();
    await coder.init();
    const bytes = root.lookupType('com.xkhy.tafang.cmd.CmdRallyCreateRspMsg').encode({ succ: 1, team: teamRaw() }).finish();
    const decoded = coder.decodeDataById(coder.getMessageId('CmdRallyCreateReqMsg'), bytes);
    const result = normalizeRallyTeamRsp(decoded);
    assert.equal(result.kind, 'ok');
    if (result.kind !== 'ok') return;
    assert.equal(result.data.teamId, '18446744073709551615');
    assert.equal(result.data.leaderId, '9007199254740993');
    assert.equal(result.data.capacity, 2);
    assert.equal(result.data.curCount, 2);
    assert.equal(result.data.members[0].roleId, '9007199254740993');
    assert.equal(result.data.members[0].name, '队长');
    assert.equal(result.data.members[0].avatarId, '101');
    assert.equal(result.data.members[0].power, 50000);
    assert.equal(result.data.members[1].roleId, '1234567890123456789');
    assert.equal(result.data.members[1].unitType, 2);
    assert.equal(typeof result.data.members[1].roleId, 'string');
});

test('列表/自动加入响应与广播按真实协议解码后归一化', async () => {
    const coder = new ProtoCoder();
    await coder.init();
    const listBytes = root.lookupType('com.xkhy.tafang.cmd.CmdRallyListRspMsg').encode({
        succ: 1, hasMore: 1, nextCursor: Long.fromString('1234567890123456789', true),
        teams: [{ teamId: Long.fromString('18446744073709551615', true), targetId: 9004, targetLevel: 4, curCount: 1, capacity: 2, remainSeconds: 20, leaderPower: Long.fromInt(50000), leaderName: '队长' }],
    }).finish();
    const listDecoded = coder.decodeDataById(coder.getMessageId('CmdRallyListReqMsg'), listBytes);
    const page = normalizeRallyListRsp(listDecoded);
    assert.equal(page.kind, 'ok');
    if (page.kind === 'ok') {
        assert.equal(page.data.hasMore, true);
        assert.equal(page.data.nextCursor, '1234567890123456789');
        assert.equal(page.data.teams[0].teamId, '18446744073709551615');
        assert.equal(page.data.teams[0].leaderPower, 50000);
    }
    const autoState = {
        state: 1, remainSeconds: 300, usedCount: 1, totalCount: 3, prepaidStamina: 120,
        joinTypes: [{ typeId: 1, name: '精英野怪', staminaCost: 30, queueCount: 2, queueMax: 5 }],
    };
    const setDecoded = coder.decodeDataById(coder.getMessageId('CmdAutoJoinSetReqMsg'),
        root.lookupType('com.xkhy.tafang.cmd.CmdAutoJoinSetRspMsg').encode({ succ: 1, state: autoState }).finish());
    const setResult = normalizeAutoJoinRsp(setDecoded);
    assert.equal(setResult.kind, 'ok');
    if (setResult.kind === 'ok') {
        assert.equal(setResult.data.state, 1);
        assert.equal(setResult.data.joinTypes[0].staminaCost, 30);
        assert.equal(setResult.data.joinTypes[0].queueMax, 5);
    }
    const broId = root.lookupEnum('com.xkhy.tafang.cmd.MessageId').values.CmdRallyTeamBroMsg;
    const broDecoded = coder.decodeDataById(broId,
        root.lookupType('com.xkhy.tafang.cmd.CmdRallyTeamBroMsg').encode({ teamId: Long.fromInt(7, true), reason: 3, team: teamRaw({ teamId: Long.fromInt(7, true) }) }).finish());
    const bro = normalizeRallyTeamBro(broDecoded);
    assert.ok(bro);
    assert.equal(bro?.teamId, '7');
    assert.equal(bro?.reason, 3);
    assert.equal(bro?.team?.state, 1);
    const autoBroId = root.lookupEnum('com.xkhy.tafang.cmd.MessageId').values.CmdAutoJoinBroMsg;
    const autoBroDecoded = coder.decodeDataById(autoBroId,
        root.lookupType('com.xkhy.tafang.cmd.CmdAutoJoinBroMsg').encode({ reason: 2, state: { state: 2, prepaidStamina: 90, usedCount: 1, totalCount: 3, closeReason: 1 } }).finish());
    const autoBro = normalizeAutoJoinBro(autoBroDecoded);
    assert.equal(autoBro?.reason, 2);
    assert.equal(autoBro?.state.closeReason, 1);
    assert.equal(autoBro?.state.prepaidStamina, 90);
});

test('坏包整体作废：缺字段、越界、重复成员、人数不符、非法游标全部拒绝', () => {
    assert.ok(normalizeRallyTeam(teamRaw()));
    const badTeams: Record<string, unknown>[] = [
        teamRaw({ capacity: 0 }), teamRaw({ capacity: 5 }), teamRaw({ state: 9 }), teamRaw({ leaderId: 0 }),
        teamRaw({ teamId: 'abc' }), teamRaw({ members: [{ roleId: 1, unitType: 3 }] }),
        teamRaw({ members: [{ roleId: 1, unitType: 1 }, { roleId: 1, unitType: 2 }] }),
        teamRaw({ curCount: 1 }), teamRaw({ curCount: 3 }), teamRaw({ members: 'x' }), teamRaw({ countdownEndAt: -1 }),
        teamRaw({ damageBonusPct: '5' }),
    ];
    for (const bad of badTeams) assert.equal(normalizeRallyTeam(bad), null, JSON.stringify(bad));
    assert.equal(normalizeRallyTeam(null), null);
    assert.deepEqual(normalizeRallyTeamRsp({ succ: 0 }), { kind: 'rejected' });
    assert.deepEqual(normalizeRallyTeamRsp({ succ: 1 }), { kind: 'invalid' });
    assert.deepEqual(normalizeRallyTeamRsp({ succ: 2, team: teamRaw() }), { kind: 'invalid' });
    assert.deepEqual(normalizeRallyTeamRsp({ succ: 1, team: teamRaw({ capacity: 5 }) }), { kind: 'invalid' });
    assert.deepEqual(normalizeRallyAckRsp({ succ: 1 }), { kind: 'ok', data: null });
    assert.deepEqual(normalizeRallyAckRsp({ succ: 0 }), { kind: 'rejected' });
    assert.deepEqual(normalizeRallyAckRsp({}), { kind: 'invalid' });

    const brief = { teamId: '7', targetId: 9001, curCount: 1, capacity: 2, remainSeconds: 10, leaderPower: 1, leaderName: 'a' };
    assert.deepEqual(normalizeRallyListRsp({ succ: 1, teams: [], hasMore: 0 }), { kind: 'ok', data: { teams: [], hasMore: false, nextCursor: '' } });
    assert.deepEqual(normalizeRallyListRsp({ succ: 0 }), { kind: 'rejected' });
    assert.deepEqual(normalizeRallyListRsp({ succ: 1, teams: [], hasMore: 1 }), { kind: 'invalid' });
    assert.deepEqual(normalizeRallyListRsp({ succ: 1, teams: [brief, brief], hasMore: 0 }), { kind: 'invalid' });
    assert.deepEqual(normalizeRallyListRsp({ succ: 1, teams: [{ ...brief, curCount: 3 }], hasMore: 0 }), { kind: 'invalid' });
    assert.deepEqual(normalizeRallyListRsp({ succ: 1, teams: [{ ...brief, capacity: 5 }], hasMore: 0 }), { kind: 'invalid' });
    assert.deepEqual(normalizeRallyListRsp({ succ: 1, teams: 'x', hasMore: 0 }), { kind: 'invalid' });
    assert.deepEqual(normalizeRallyListRsp(null), { kind: 'invalid' });

    assert.equal(normalizeAutoJoinState({ state: 3 }), null);
    assert.equal(normalizeAutoJoinState({ state: 2, usedCount: 4, totalCount: 3 }), null);
    assert.equal(normalizeAutoJoinState({ state: 1, joinTypes: [{ typeId: 0 }] }), null);
    assert.equal(normalizeAutoJoinState({ state: 1, joinTypes: 'x' }), null);
    assert.deepEqual(normalizeAutoJoinRsp({ succ: 0 }), { kind: 'rejected' });
    assert.deepEqual(normalizeAutoJoinRsp({ succ: 1 }), { kind: 'invalid' });
    assert.deepEqual(normalizeAutoJoinRsp({ succ: 1, state: { state: 2, usedCount: 4, totalCount: 3 } }), { kind: 'invalid' });

    const bro = { teamId: '7', reason: 1, team: { ...teamRaw(), teamId: '8' } };
    assert.equal(normalizeRallyTeamBro(bro), null);
    assert.equal(normalizeRallyTeamBro({ teamId: '7', reason: 7 }), null);
    assert.equal(normalizeRallyTeamBro({ teamId: '0', reason: 1 }), null);
    assert.deepEqual(normalizeRallyTeamBro({ teamId: '7', reason: 4 }), { teamId: '7', reason: 4, team: null });
    assert.equal(normalizeRallyTeamBro({ teamId: '7', reason: 1, team: teamRaw({ capacity: 5 }) }), null);
    assert.equal(normalizeAutoJoinBro({ reason: 5, state: { state: 2 } }), null);
    assert.equal(normalizeAutoJoinBro({ reason: 1 }), null);
    assert.equal(normalizeAutoJoinBro(null), null);
});

test('normalizeTeamInviteBro：解析邀请人信息与战斗参数，非法字段返回 null', () => {
    const info = { invite: { roleId: '300', name: '队长', power: 500 }, battleType: 1003, battleId: 9003 };
    assert.deepEqual(normalizeTeamInviteBro({ info }), {
        inviteId: '300', inviterName: '队长', inviterPower: 500, battleType: 1003, battleId: 9003,
    });
    assert.equal(normalizeTeamInviteBro({ info: { ...info, invite: { ...info.invite, roleId: '0' } } }), null);
    assert.equal(normalizeTeamInviteBro({ info: { ...info, battleType: 0 } }), null);
    assert.equal(normalizeTeamInviteBro({ info: { ...info, battleId: 0 } }), null);
    assert.equal(normalizeTeamInviteBro({ info: { battleType: 1003, battleId: 9003 } }), null);
    assert.equal(normalizeTeamInviteBro(null), null);
});