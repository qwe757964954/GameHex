import assert from 'node:assert/strict';
import test from 'node:test';
import type * as PvpWallService from '../assets/script/app/battle/PvpWallService';
import { isUInt32, NetRequestStatus, sendGameRequest } from '../assets/script/app/net/RequestGuard';
import type { IGameRequestOptions } from '../assets/script/app/net/RequestGuard';
import type { RequestMsg } from '../assets/script/framework/net/RequestMsg';
import { ProtoCoder } from '../assets/script/framework/net/ProtoCoder';
import protobufRoot from '../assets/script/lib/protobuf/protoCompiledStatic';
import { loadTsModule } from './helpers/cc-sandbox';

type WallRequest = RequestMsg<unknown, unknown>;

function harness(send: (request: WallRequest) => Promise<boolean>) {
    const requestModule = loadTsModule('assets/script/framework/net/RequestMsg.ts', {
        modules: { '/ScriptObject': { ScriptObject: class {} } },
    });
    assert.deepEqual(requestModule.unresolved, []);
    const transport = {
        isConnected: true,
        send,
        request(make: () => WallRequest, options?: IGameRequestOptions) {
            return sendGameRequest(this, make, options);
        },
    };
    const loaded = loadTsModule<typeof PvpWallService>('assets/script/app/battle/PvpWallService.ts', {
        modules: {
            '/RequestMsg': requestModule.exports,
            '/GameNet': { GameNet: { instance: transport } },
            '/RequestGuard': { isUInt32, NetRequestStatus },
        },
    });
    assert.deepEqual(loaded.unresolved, []);
    return { service: loaded.exports, transport };
}

test('五组 PVP 城墙请求由真实协议入口编码并按响应消息号解码', async () => {
    const coder = new ProtoCoder();
    await coder.init();
    const cmd = protobufRoot.com.xkhy.tafang.cmd;
    const wall = { level: 0, selectType: 0 };
    const skill = { id: 3, level: 2 };
    const skinStar = { type: 2, star: 4 };
    const cases = [
        ['CmdPvpWallInfoListReqMsg', 'CmdPvpWallInfoListRspMsg', 1162231753, {}, { wall, skills: [skill], skinStars: [skinStar] }],
        ['CmdPvpWallUpLevelReqMsg', 'CmdPvpWallUpLevelRspMsg', 990388626, {}, { wall: { level: 1, selectType: 0 } }],
        ['CmdPvpWallUpSkillLevelReqMsg', 'CmdPvpWallUpSkillLevelRspMsg', 1691080821, { id: 3 }, { skill }],
        ['CmdPvpWallSkinUpStarReqMsg', 'CmdPvpWallSkinUpStarRspMsg', 427088953, { wallType: 2 }, { skinStar }],
        ['CmdPvpWallSelectReqMsg', 'CmdPvpWallSelectRspMsg', 1452969177, { type: 0 }, { wall }],
    ] as const;
    const caller = {};
    let count = 0;
    const { service } = harness(async request => {
        const index = count++;
        const [requestName, responseName, responseId, body, payload] = cases[index];
        assert.equal(request.getReqMsgProtoName(), requestName);
        assert.equal(request.caller, caller);
        assert.equal(request.allowRetry, index === 0);
        assert.equal(coder.getMessageId(requestName), responseId);
        const data = coder.encodeDataByName(requestName, request.cmdReqMsg);
        assert.deepEqual(JSON.parse(JSON.stringify(cmd[requestName].decode(data))), body);
        const response = coder.decodeDataById(responseId, cmd[responseName].encode(payload).finish());
        assert.deepEqual(JSON.parse(JSON.stringify(response)), payload);
        request.fCallback(response);
        return true;
    });
    assert.deepEqual(JSON.parse(JSON.stringify(await service.fetchWallInfo(caller))), { wall, skills: [skill], skinStars: [skinStar] });
    assert.deepEqual(JSON.parse(JSON.stringify(await service.upgradeWall(caller))), { level: 1, selectType: 0 });
    assert.deepEqual(JSON.parse(JSON.stringify(await service.upgradeWallSkill(3, caller))), skill);
    assert.deepEqual(JSON.parse(JSON.stringify(await service.upgradeWallSkin(2, caller))), skinStar);
    assert.deepEqual(JSON.parse(JSON.stringify(await service.selectWallSkin(0, caller))), wall);
    assert.equal(count, cases.length);
});

test('非法入参、离线、取消和无效响应不会成为成功结果', async () => {
    const caller = {};
    let count = 0;
    let response: unknown = { wall: { level: 0, selectType: 0 } };
    let sent = true;
    const { service, transport } = harness(async request => {
        count++;
        request.fCallback(response);
        return sent;
    });
    assert.equal(await service.upgradeWallSkill(-1, caller), null);
    assert.equal(await service.upgradeWallSkin(0x100000000, caller), null);
    assert.equal(await service.selectWallSkin(1.5, caller), null);
    transport.isConnected = false;
    assert.equal(await service.fetchWallInfo(caller), null);
    assert.equal(count, 0);

    transport.isConnected = true;
    const info = await service.fetchWallInfo(caller);
    assert.equal(info?.wall.level, 0);
    assert.equal(info?.skills.length, 0);
    assert.equal(info?.skinStars.length, 0);

    response = { skill: { id: 4, level: 2 } };
    assert.equal(await service.upgradeWallSkill(3, caller), null);
    response = { skinStar: { type: 2, star: -1 } };
    assert.equal(await service.upgradeWallSkin(2, caller), null);
    response = { wall: { level: 0, selectType: 0 }, skills: [{ id: 1, level: -1 }] };
    assert.equal(await service.fetchWallInfo(caller), null);
    assert.equal(await service.selectWallSkin(2, caller), null);
    sent = false;
    assert.equal(await service.upgradeWall(caller), null);
});

test('CmdPvpWallInfoListReqMsg 经过真实 GameNet 白名单保留重试，写接口禁止重试', async () => {
    const requestModule = loadTsModule('assets/script/framework/net/RequestMsg.ts', {
        modules: { '/ScriptObject': { ScriptObject: class {} } },
    });
    const networkRequestModule = loadTsModule('assets/script/framework/net/NetworkRequest.ts', {
        modules: {
            '/ScriptObject': { ScriptObject: class {} },
            '/FW': { FW: { ignoreShowloadingNet: [] } },
            '/NetResult': { NetFailureReason: {} },
        },
        globals: { console, Date, window: {} },
    });
    const gameNetModule = loadTsModule('assets/script/app/net/GameNet.ts', {
        modules: {
            '/NetworkRequest': networkRequestModule.exports,
            '/NetSocket': { NetSocket: { msgEventProxy: { addCallerCleanup: () => () => {} } } },
            '/ScriptObject': { ScriptObject: class { log() {} error(...args: unknown[]) { throw new Error(args.map(String).join(' ')); } } },
            '/FW': { FW: { ignoreShowloadingNet: [] } },
            '/RequestGuard': { sendGameRequest },
        },
        globals: { console, Date, window: {} },
    });
    const net = new (gameNetModule.exports as { GameNet: new () => any }).GameNet();
    const queued: Array<{ messageName: string; allowRetry: boolean; cancel(): void }> = [];
    Object.assign(net, {
        _netSocket: {
            isSocketConnected: true,
            addNetworkRequest(req: { messageName: string; allowRetry: boolean; cancel(): void }) {
                queued.push(req);
                return true;
            },
        },
        _protoMgr: { getMessageId: () => 1, encode: () => new Uint8Array() },
    });
    const loaded = loadTsModule<typeof PvpWallService>('assets/script/app/battle/PvpWallService.ts', {
        modules: {
            '/RequestMsg': requestModule.exports,
            '/GameNet': { GameNet: { instance: net } },
            '/RequestGuard': { isUInt32, NetRequestStatus },
        },
    });
    const caller = {};
    const readPending = loaded.exports.fetchWallInfo(caller);
    assert.equal(queued[0].messageName, 'CmdPvpWallInfoListReqMsg');
    assert.equal(queued[0].allowRetry, true, '城墙读接口应在 GameNet 白名单内保留重试');
    queued[0].cancel();
    assert.equal(await readPending, null);

    const writePending = loaded.exports.upgradeWall(caller);
    assert.equal(queued[1].messageName, 'CmdPvpWallUpLevelReqMsg');
    assert.equal(queued[1].allowRetry, false, '城墙写接口必须禁止重试');
    queued[1].cancel();
    assert.equal(await writePending, null);
});
