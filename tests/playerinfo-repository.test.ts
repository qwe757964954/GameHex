import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTsModule } from './helpers/cc-sandbox';
import { NetRequestStatus, toCount, toIdString } from '../assets/script/app/net/RequestGuard';
import * as PlayerInfoTable from '../assets/script/app/playerinfo/PlayerInfoTable';
import * as RoleTable from '../assets/script/app/role/RoleTable';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';
import * as TableNames from '../assets/script/core/config/TableNames';

interface ICall {
    readonly req: any;
    readonly options: any;
}

interface IRepoHarness {
    repo: any;
    tables: Record<string, unknown>;
    calls: ICall[];
    roleRows: any[];
    setRoleRows(rows: any[]): void;
    setSession(value: string | null): void;
    setCardPower(cached: number | null, loaded?: number): void;
    setStatus(status: string): void;
    setResponse(response: unknown): void;
    setThrow(flag: boolean): void;
    rewards: unknown[];
    warnings: string[];
}

function makeHarness(): IRepoHarness {
    const tables: Record<string, unknown> = {
        level: [{ level: 6, exp: 100 }],
        gameConfig: [{ key: 'renameItemId', value: 10116 }, { key: 'renameCostGem', value: 500 }],
        item: [{ resId: 10116, icon: 'icons/common/图标_改名卡' }],
        roleProperty: [{ resId: 10, key: 'coin', icon: '图标_幻灵玉' }],
        equip: [{ resId: 501, equipType: 1, icon: 'equip_icon', quality: 3 }],
        head: [
            { resId: 70001, icon: 'head_a', name: '头像A' },
            { resId: 70002, icon: 'head_b', name: '头像B' },
        ],
    };
    const calls: ICall[] = [];
    const rewards: unknown[] = [];
    const warnings: string[] = [];
    let roleRows: any[] = [];
    let session: string | null = null;
    let cachedPower: number | null = 0;
    let loadedPower = 4321;
    let status: string = NetRequestStatus.Ok;
    let response: unknown = null;
    let shouldThrow = false;

    class FakeRequest {
        readonly body: any;
        readonly caller: unknown;
        private readonly callback?: (rsp: any) => void;

        constructor(body: any, caller?: unknown, callback?: (rsp: any) => void) {
            this.body = body;
            this.caller = caller;
            this.callback = callback;
        }

        respond(rsp: unknown): void {
            this.callback?.(rsp);
        }
    }
    class RequestRoleInfoView extends FakeRequest {}
    class RequestRoleChangeName extends FakeRequest {}
    class RequestRoleChangeImg extends FakeRequest {}
    class RequestCodeExchange extends FakeRequest {}

    const refStub = {
        tryGetRefAll: (name: string) => (Object.prototype.hasOwnProperty.call(tables, name) ? tables[name] : undefined),
        getRefAllAsync: async (name: string) => {
            const value = tables[name];
            if (value === 'THROW') throw new Error(`read ${name} failed`);
            return value;
        },
        getRefAsync: async () => undefined,
    };

    const cardStub = {
        getCachedLineupPower: () => cachedPower,
        loadLineupPower: async () => loadedPower,
    };

    const gameNetStub = {
        sendRequest: async (make: () => any, options: any) => {
            const req = make();
            calls.push({ req, options });
            if (shouldThrow) throw new Error('send failed');
            if (status === NetRequestStatus.Ok && req && typeof req.respond === 'function' && response !== null) {
                req.respond(response);
            }
            return status;
        },
    };

    const { exports, unresolved } = loadTsModule<any>('assets/script/app/playerinfo/PlayerInfoRepository.ts', {
        modules: {
            cc: { sys: { localStorage: { getItem: (key: string) => (key === 'login_session' ? session : null) } } },
            '/FW': { FW: { ShowReward: (list: unknown) => rewards.push(list) } },
            '/RefUtil': { RefUtil: { instance: refStub } },
            '/ArtPaths': { RESOURCE_ICON_ART_ROOT: 'icons/resource' },
            '/CardRepository': { cardRepository: cardStub },
            '/RequestRoleMsg': { RequestRoleInfoView, RequestRoleChangeName, RequestRoleChangeImg, RequestCodeExchange },
            '/CacheMgr': { CacheMgr: { instance: { getTlCmdRole: () => roleRows } } },
            '/GameNet': { GameNet: gameNetStub },
            '/RequestGuard': { NetRequestStatus, toCount, toIdString },
            '/RoleTable': RoleTable,
            '/RoleTypes': RoleTypes,
            '/PlayerInfoTable': PlayerInfoTable,
            '/TableNames': TableNames,
            '/Timeouts': { READ_TIMEOUT_MS_SLOW: 3000, WRITE_TIMEOUT_MS: 5000 },
        },
        globals: { console: { warn: (...args: unknown[]) => warnings.push(args.join(' ')), error: () => undefined } },
    });
    assert.deepEqual(unresolved, []);

    return {
        repo: exports.playerInfoRepository,
        tables,
        calls,
        get roleRows() { return roleRows; },
        setRoleRows(rows: any[]) { roleRows = rows; },
        setSession(value: string | null) { session = value; },
        setCardPower(cached: number | null, loaded = 4321) { cachedPower = cached; loadedPower = loaded; },
        setStatus(next: string) { status = next; },
        setResponse(next: unknown) { response = next; },
        setThrow(flag: boolean) { shouldThrow = flag; },
        rewards,
        warnings,
    };
}

test('★ loadOther：uint64 roleId 以十进制字符串透传、挂 caller、serverId=0 回退入参并解析装备', async () => {
    const h = makeHarness();
    const caller = { id: 'caller' };
    h.setResponse({
        roleId: '9007199254740993',
        roleName: '甲',
        img: 0,
        platformImg: '',
        headFrame: 0,
        level: 12,
        skinId: 80001,
        power: 999,
        battleLevel: 5,
        unionInfo: { name: '联盟' },
        selectServerId: 0,
        tlCmdEquip: [{ equipId: 501, level: 3, tlCmdGemInfo: [{ gemId: '123', order: 1 }, { gemId: '124', order: 4 }, { gemId: '0', order: 2 }] }],
    });
    const result = await h.repo.loadOther('9007199254740993', 3002, caller);

    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].req.body.roleId, '9007199254740993');
    assert.equal(typeof h.calls[0].req.body.roleId, 'string');
    assert.equal(h.calls[0].req.body.serverId, 3002);
    assert.equal(h.calls[0].req.caller, caller);
    assert.equal(h.calls[0].options.tag, 'PlayerInfo');
    assert.equal(h.calls[0].options.timeoutMs, 3000);
    assert.equal(result.status, NetRequestStatus.Ok);
    assert.equal(result.snapshot.roleId, '9007199254740993');
    assert.equal(result.snapshot.roleName, '甲');
    assert.equal(result.snapshot.serverId, 3002);
    assert.equal(result.snapshot.unionName, '联盟');
    assert.equal(result.snapshot.skinId, 80001);
    assert.deepEqual({ ...result.snapshot.equip[0] }, {
        slot: 1, equipId: 501, icon: 'equip_icon', quality: 3, level: 3, gemCount: 3, gemOrders: [1, 4],
    });

    h.tables.equip = [{ resId: 501, equipType: 2, icon: 'equip_icon_v2', quality: 5 }];
    h.setResponse({
        roleId: '9007199254740993', roleName: '甲', img: 0, selectServerId: 8,
        tlCmdEquip: [{ equipId: 501, level: 0 }],
    });
    const updated = await h.repo.loadOther('9007199254740993', 3002);
    assert.equal(updated.snapshot.serverId, 8);
    assert.deepEqual({ ...updated.snapshot.equip[0] }, {
        slot: 2, equipId: 501, icon: 'equip_icon_v2', quality: 5, level: 0, gemCount: 0,
    });
});

test('★ loadOther：空 roleId 不发包，offline 与异常分别归一为对应状态', async () => {
    const h = makeHarness();
    const empty = await h.repo.loadOther('', 1, {});
    assert.equal(empty.status, NetRequestStatus.Failed);
    assert.equal(h.calls.length, 0);

    h.setStatus(NetRequestStatus.Offline);
    const offline = await h.repo.loadOther('123', 1, {});
    assert.equal(offline.status, NetRequestStatus.Offline);
    assert.equal(offline.snapshot, null);

    h.setStatus(NetRequestStatus.Ok);
    h.setThrow(true);
    const thrown = await h.repo.loadOther('123', 1, {});
    assert.equal(thrown.status, NetRequestStatus.Failed);
    assert.equal(thrown.snapshot, null);
    assert.ok(h.warnings.some((line) => line.includes('请求他人信息失败')));
});

test('★ rename / changeHead / redeem：写请求走 WRITE 超时与 caller，兑换成功回调展示奖励', async () => {
    const h = makeHarness();
    const caller = { id: 'page' };
    h.setResponse(undefined);

    assert.equal(await h.repo.rename('新名字', caller), NetRequestStatus.Ok);
    assert.equal(h.calls[0].req.body.name, '新名字');
    assert.equal(h.calls[0].req.caller, caller);
    assert.equal(h.calls[0].options.timeoutMs, 5000);
    assert.equal(h.calls[0].options.tag, 'PlayerInfo');

    assert.equal(await h.repo.changeHead(70001, caller), NetRequestStatus.Ok);
    assert.equal(h.calls[1].req.body.resId, 70001);
    assert.equal(h.calls[1].req.caller, caller);

    h.setResponse({ tlReward: [{ resId: 1001, count: 2 }] });
    assert.equal(await h.repo.redeem('CODE', caller), NetRequestStatus.Ok);
    assert.equal(h.calls[2].req.body.code, 'CODE');
    assert.equal(h.calls[2].req.caller, caller);
    assert.deepEqual(h.rewards, [[{ resId: 1001, count: 2 }]]);
});

test('★ loadSelf：字段归一化、会话区服解析、等级表热更自动失效与读失败不缓存', async () => {
    const h = makeHarness();
    h.setSession(JSON.stringify({ serverAddress: { name: ' 双线1区 ' } }));
    h.setCardPower(0, 4321);
    h.setRoleRows([{
        id: '9007199254740993', name: '我', lv: 5, exp: 12, img: 70001,
        platformImg: '', headFrame: 0, selectServerId: 2, freeRenameCount: 1,
    }]);

    const first = await h.repo.loadSelf();
    assert.equal(first.roleId, '9007199254740993');
    assert.equal(first.level, 5);
    assert.equal(first.exp, 12);
    assert.equal(first.expMax, 100);
    assert.equal(first.power, 4321);
    assert.equal(first.serverId, 2);
    assert.equal(first.serverName, '双线1区');
    assert.equal(first.freeRenameCount, 1);

    h.tables.level = [{ level: 6, exp: 250 }];
    const hotUpdated = await h.repo.loadSelf();
    assert.equal(hotUpdated.expMax, 250, '等级表热更后派生缓存应自动重建');

    h.tables.level = 'THROW';
    const failedRead = await h.repo.loadSelf();
    assert.equal(failedRead.expMax, 0);
    h.tables.level = [{ level: 6, exp: 300 }];
    const retried = await h.repo.loadSelf();
    assert.equal(retried.expMax, 300, '读表失败不应把空缓存永久化');

    h.setRoleRows([{ id: '42', name: '甲' }]);
    h.setCardPower(500, 999);
    h.setSession(null);
    const minimal = await h.repo.loadSelf();
    assert.equal(minimal.level, 1);
    assert.equal(minimal.exp, 0);
    assert.equal(minimal.freeRenameCount, 0);
    assert.equal(minimal.serverId, 0);
    assert.equal(minimal.power, 500);
    assert.equal(minimal.serverName, '');
});

test('★ loadRenameCost：配置/道具/货币图标拼接，表热更自动刷新，读失败可重试', async () => {
    const h = makeHarness();
    const first = await h.repo.loadRenameCost();
    assert.deepEqual({ ...first }, {
        itemId: 10116,
        gemCost: 500,
        coinResId: 10,
        itemIconPath: 'icons/common/图标_改名卡',
        coinIconPath: 'icons/resource/图标_幻灵玉',
    });

    h.tables.gameConfig = [{ key: 'renameItemId', value: 10116 }, { key: 'renameCostGem', value: 800 }];
    h.tables.roleProperty = [{ resId: 10, key: 'coin', icon: '图标_新币' }];
    const second = await h.repo.loadRenameCost();
    assert.equal(second.gemCost, 800);
    assert.equal(second.coinIconPath, 'icons/resource/图标_新币');

    h.tables.item = 'THROW';
    const failed = await h.repo.loadRenameCost();
    assert.equal(failed.itemIconPath, '');
    h.tables.item = [{ resId: 10116, icon: 'icons/common/恢复图标' }];
    const recovered = await h.repo.loadRenameCost();
    assert.equal(recovered.itemIconPath, 'icons/common/恢复图标');
});

test('★ loadHeads：过滤脏行、按表顺序去重、owned 集合与数组均能判定解锁', async () => {
    const h = makeHarness();
    h.tables.head = [
        null,
        'bad-row',
        { resId: 70002, icon: 'b', name: 'B' },
        { resId: 70001, icon: 'a', name: 'A' },
        { resId: 70002, icon: 'b2', name: 'B2' },
    ];
    const owned = await h.repo.loadHeads(new Set([70002]));
    assert.deepEqual(owned.map((entry: any) => entry.id), [70002, 70001]);
    assert.equal(owned[0].unlocked, true);
    assert.equal(owned[1].unlocked, false);

    const all = await h.repo.loadHeads(null);
    assert.equal(all.every((entry: any) => entry.unlocked), true);
});
