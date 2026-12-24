import { createControllerContext } from './helpers/controller-context';
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { loadBigMapController, type IBigMapNetPort } from './helpers/bigmap-controller';
import { BigMapModel, type IBigMapActionFeedback } from '../assets/script/app/bigmap/application/BigMapModel';
import { BigMapCampRepository } from '../assets/script/app/bigmap/application/BigMapCampRepository';
import { BigMapSlgRepository, type IBigMapSlgRequestName, type IBigMapSlgRequestOutcome } from '../assets/script/app/bigmap/application/BigMapSlgRepository';
import { BIGMAP_SLG_TEXT } from '../assets/script/app/bigmap/model/BigMapServerState';
import { BIGMAP_BATTLE_TEXT } from '../assets/script/app/bigmap/model/BigMapBattle';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { BIGMAP_BATTLE_READY, BigMapUiEvent, BigMapViewEvent, type BigMapIntent } from '../assets/script/app/bigmap/application/BigMapEvents';
import { BATTLE_START_SETTLED } from '../assets/script/app/battle/BattleStartModel';
import type { IBigMapViewState } from '../assets/script/app/bigmap/application/BigMapViewState';
import { createMemoryBigMapStorage } from '../assets/script/app/bigmap/application/BigMapSaveKeys';
import { BigMapOccupantKind, bigMapOccupantOf } from '../assets/script/app/bigmap/model/BigMapWorld';
import { loadBigMapConfig } from './helpers/bigmap-fixtures';

/** 每个 harness 自己的网络端口；Controller 直连的单例在下面桥过来。 */
let activeNet: IBigMapNetPort = { addEvent() {}, removeCaller() {} };
let cancelActiveBattle: (() => void) | undefined;
/** 下一次开战回包的传输层结论；`server_error` = 服务端已用 CmdTips 提示过。 */
let battleFailure: string | null = null;
const battleRequests: Array<{ type: number; params: readonly string[]; cancelled: boolean }> = [];
const { BigMapController, BIGMAP_VISIBLE_POLL_INTERVAL_MS } = loadBigMapController({
    addEvent: (name, caller, listener) => activeNet.addEvent(name, caller, listener),
    removeCaller: (caller) => {
        activeNet.removeCaller(caller);
        cancelActiveBattle?.();
        cancelActiveBattle = undefined;
    },
}, (type, params) => {
    const request = { type, params, cancelled: false };
    battleRequests.push(request);
    cancelActiveBattle = () => { request.cancelled = true; };
    const handle = Object.assign(Promise.resolve(null), { cancel: cancelActiveBattle });
    Object.defineProperty(handle, 'failure', { get: () => battleFailure, configurable: true });
    return handle;
});

const config = loadBigMapConfig();

test('收取奖励输出展示命令；空奖励、失败和销毁后的迟到结果不展示', async () => {
    const h = create();
    const commands: unknown[] = [];
    const owner = {};
    EventMgr.instance.on(BigMapViewEvent.Command, ({ command }) => commands.push(command), owner);
    const rewards = [{ resId: 7, amount: 12 }];
    try {
        for (const result of [
            { ok: true, message: '', rewards },
            { ok: true, message: '', rewards: [] },
            { ok: false, message: '', rewards },
        ]) {
            h.model.requestHarvestAll = async () => result;
            h.intent({ kind: 'harvestAll' });
            await new Promise(resolve => setImmediate(resolve));
        }
        // Controller 在 vm 沙箱里生成对象，原型来自另一个 realm；先归一成纯数据再比。
        assert.deepEqual(JSON.parse(JSON.stringify(commands)), [{ kind: 'rewards', rewards }]);
        let finish!: (result: IBigMapActionFeedback) => void;
        h.model.requestHarvestAll = () => new Promise(resolve => { finish = resolve; });
        h.intent({ kind: 'harvestAll' });
        h.controller.dispose();
        finish({ ok: true, message: '', rewards });
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(commands.length, 1);
    } finally {
        h.dispose();
        EventMgr.instance.offTarget(owner);
    }
});
class Network implements IBigMapNetPort {
    handlers = new Map<string, { owner: object; callback: (message: unknown) => void }[]>();
    addEvent(name: string, owner: object, callback: (message: unknown) => void) {
        const list = this.handlers.get(name) ?? [];
        list.push({ owner, callback }); this.handlers.set(name, list);
    }
    removeCaller(owner: object) {
        for (const [key, list] of this.handlers) this.handlers.set(key, list.filter((item) => item.owner !== owner));
    }
    emit(name: string, message: unknown) {
        for (const item of this.handlers.get(name) ?? []) item.callback.call(item.owner, message);
    }
}
function create(campRepository?: BigMapCampRepository, selfRoleId = '', returnHexId?: number) {
    battleFailure = null;
    const model = new BigMapModel({ config, campRepository, selfRoleId, canRequestBattle: !!selfRoleId, storage: createMemoryBigMapStorage(), saveKey: 'mvc', now: () => 957600, adventureChapter: () => 3 });
    const network = new Network();
    let ticks = () => {};
    let stopped = 0;
    // 可见据点查询按 1s 限速（`BIGMAP_VISIBLE_REFRESH_INTERVAL_MS`）并按仓库 TTL 周期刷新，用例用可控时钟推进；
    // 不推进就等于「同一秒内的第二次上报只合并、不发」。
    let clock = 0;
    activeNet = network;
    const controller = new BigMapController(model, { context: createControllerContext(), campRepository, returnHexId,
        now: () => clock,
        schedule: (callback) => { ticks = callback; return () => { stopped++; ticks = () => {}; }; } });
    const snapshots: IBigMapViewState[] = [];
    const recorder = {};
    EventMgr.instance.on(BigMapViewEvent.Render, ({ state }: { state: IBigMapViewState }) => {
        snapshots.push(state);
    }, recorder);
    controller.start();
    // 2026-12-08 起控制器默认落在基地界面（进大地图默认基地）。本文件的用例基本都从世界态起手，
    // 这里统一先切回世界，避免每条用例各写一遍；「切到基地」的断言仍按 世界 → 基地 走。
    if (returnHexId === undefined) EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'mode', mode: 'world' } });
    return { model, network, controller, snapshots, tick: () => ticks(), stopped: () => stopped,
        advance: (ms: number) => { clock += ms; },
        intent: (intent: BigMapIntent) => EventMgr.instance.emit(BigMapUiEvent.Intent, { intent }),
        dispose: () => { controller.dispose(); EventMgr.instance.offTarget(recorder); } };
}

test('Controller 集中绑定一次、接收意图并发布纯展示快照，退出停止时钟和所有监听', () => {
    const h = create();
    try {
        assert.equal([...h.network.handlers.values()].flat().length, 5);
        h.intent({ kind: 'mode', mode: 'base' });
        assert.equal(h.snapshots.at(-1)?.ui.mode, 'base');
        assert.equal('model' in h.snapshots.at(-1)!, false);
        assert.equal('requestBuild' in h.snapshots.at(-1)!, false);
        const count = h.snapshots.length;
        h.controller.dispose(); h.controller.dispose();
        h.tick(); h.intent({ kind: 'mode', mode: 'world' });
        assert.equal(h.snapshots.length, count);
        assert.equal(h.stopped(), 1);
        assert.equal([...h.network.handlers.values()].flat().length, 0);
    } finally { h.dispose(); }
});

test('controller / model / repository 多层 dispose 重复调用只释放一次网关', () => {
    let gatewayDisposals = 0;
    const repository = new BigMapCampRepository({
        fetchSimple: async () => null,
        fetchDetail: async () => null,
        fetchRoles: async () => null,
        requestMove: async () => ({ status: 'unconfirmed' }),
        dispose: () => { gatewayDisposals += 1; },
    });
    const h = create(repository);
    try {
        h.controller.dispose();
        h.controller.dispose();
        assert.equal(gatewayDisposals, 1);
    } finally { h.dispose(); }
});

test('意图派发中关闭控制器，当前派发中的旧意图监听也立即解除', () => {
    const closer = {};
    let close: () => void = () => {};
    EventMgr.instance.on(BigMapUiEvent.Intent, () => close(), closer);
    const h = create();
    close = () => h.controller.dispose();
    try {
        const count = h.snapshots.length;
        h.intent({ kind: 'mode', mode: 'base' });
        assert.equal(h.snapshots.length, count);
        assert.equal(h.controller.snapshot.ui.mode, 'world');
        assert.equal(h.stopped(), 1);
    } finally { h.dispose(); EventMgr.instance.offTarget(closer); }
});

test('点击联机城池同时查询详情与排行榜，不再跳过榜单请求', () => {
    const repository = new BigMapCampRepository({ fetchSimple: async () => null, fetchDetail: async () => null,
        fetchRoles: async () => null, requestMove: async () => ({ status: 'unconfirmed' }) });
    const h = create(repository);
    const city = [...h.model.world.cities.values()][0];
    const details: number[] = [];
    const ranks: number[] = [];
    h.model.refreshCampDetail = async (id) => { details.push(id); };
    h.model.refreshCityRank = async (id) => { ranks.push(id); };
    try {
        h.intent({ kind: 'worldTap', hexId: city.anchorHexId });
        assert.deepEqual(details, [city.cityId]);
        assert.deepEqual(ranks, [city.cityId]);
    } finally { h.dispose(); }
});

test('驻守玩家入口可翻页，迁城选格描绿/置灰且拒绝城外位置与重复提交', async () => {
    const repository = new BigMapCampRepository({ fetchSimple: async () => null, fetchDetail: async () => null,
        fetchRoles: async () => null, requestMove: async () => ({ status: 'unconfirmed' }) });
    const h = create(repository);
    const territory = h.model.territoryRegions()[0];
    const city = h.model.world.cities.get(territory.id);
    const moves: [number, number][] = [];
    let finish: (result: IBigMapActionFeedback) => void = () => {};
    h.model.requestMoveCamp = (campId, pos) => {
        moves.push([campId, pos]);
        return new Promise((resolve) => { finish = resolve; });
    };
    try {
        h.intent({ kind: 'worldTap', hexId: city.anchorHexId });
        h.intent({ kind: 'campRoles' });
        assert.equal(h.controller.snapshot.ui.campRolesVisible, true);
        h.intent({ kind: 'primary' });
        assert.equal(h.controller.snapshot.ui.pendingCampMoveId, territory.id);
        assert.deepEqual(moves, []);
        const outside = [...h.model.world.tileById.keys()].find((pos) => !territory.hexIds.includes(pos));
        h.intent({ kind: 'worldTap', hexId: outside });
        assert.equal(h.controller.snapshot.ui.selectedBaseHexId, outside, '城外格也进选点态，由按钮置灰表达不可迁城');
        assert.equal(h.controller.snapshot.ui.campMoveTargetValid, false);
        h.intent({ kind: 'primary' });
        assert.deepEqual(moves, [], '不可迁城格不提交请求');
        const pos = territory.hexIds[0];
        h.intent({ kind: 'worldTap', hexId: pos });
        assert.equal(h.controller.snapshot.ui.selectedBaseHexId, pos);
        assert.equal(h.controller.snapshot.ui.campMoveTargetValid, true, '可迁城格描绿');
        h.intent({ kind: 'primary' });
        h.intent({ kind: 'primary' });
        assert.deepEqual(moves, [[territory.id, pos]]);
        finish({ ok: true, message: '' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(h.controller.snapshot.ui.pendingCampMoveId, 0);
    } finally { h.dispose(); }
});

test('直接点击大地图空白格即进入迁城选点态，合法格描绿、范围外按钮置灰', () => {
    const repository = new BigMapCampRepository({ fetchSimple: async () => null, fetchDetail: async () => null,
        fetchRoles: async () => null, requestMove: async () => ({ status: 'unconfirmed' }) });
    const h = create(repository);
    try {
        const isBlank = (id: number) => {
            const occupant = bigMapOccupantOf(h.model.world, id, h.model.playerBaseHexId);
            return occupant.kind === BigMapOccupantKind.Empty
                || (occupant.kind === BigMapOccupantKind.City
                    && id !== h.model.world.cities.get(occupant.cityId)?.anchorHexId);
        };
        const target = h.model.territoryRegions()
            .flatMap((region) => region.hexIds.filter(isBlank).map((id) => ({ region, id })))[0];
        assert.ok(target, '据点迁城范围内应有空白格');
        const { region: territory, id: pos } = target;
        h.intent({ kind: 'worldTap', hexId: pos });
        assert.equal(h.controller.snapshot.ui.pendingCampMoveId, territory.id, '自动取该格所属可迁城据点');
        assert.equal(h.controller.snapshot.ui.selectedBaseHexId, pos, '立即出迁城浮层');
        assert.equal(h.controller.snapshot.ui.campMoveTargetValid, true, '可迁城格描绿');
        h.intent({ kind: 'clear' });
        assert.equal(h.controller.snapshot.ui.pendingCampMoveId, 0);
        assert.equal(h.controller.snapshot.ui.selectedBaseHexId, -1);
        const outside = [...h.model.world.tileById.keys()].find((id) => isBlank(id)
            && h.model.territoryRegions().every((item) => !item.hexIds.includes(id)));
        h.intent({ kind: 'worldTap', hexId: outside });
        assert.equal(h.controller.snapshot.ui.selectedBaseHexId, outside, '范围外空地也选中并弹按钮');
        assert.equal(h.controller.snapshot.ui.campMoveTargetValid, false, '范围外按钮置灰');
        h.intent({ kind: 'worldTap', hexId: outside });
        assert.equal(h.controller.snapshot.ui.pendingCampMoveId, 0, '移除橙色取消按钮后，再点同一格退出选点态');
        assert.equal(h.controller.snapshot.ui.selectedBaseHexId, -1);
    } finally { h.dispose(); }
});

test('迁城浮层取消意图清除待落点，不提交迁城请求', () => {
    const repository = new BigMapCampRepository({ fetchSimple: async () => null, fetchDetail: async () => null,
        fetchRoles: async () => null, requestMove: async () => ({ status: 'unconfirmed' }) });
    const h = create(repository);
    const territory = h.model.territoryRegions()[0];
    const city = h.model.world.cities.get(territory.id);
    const moves: [number, number][] = [];
    h.model.requestMoveCamp = (campId, pos) => { moves.push([campId, pos]); return Promise.resolve({ ok: true, message: '' }); };
    try {
        h.intent({ kind: 'worldTap', hexId: city.anchorHexId });
        h.intent({ kind: 'campRoles' });
        h.intent({ kind: 'primary' });
        h.intent({ kind: 'worldTap', hexId: territory.hexIds[0] });
        assert.equal(h.controller.snapshot.ui.pendingCampMoveId, territory.id);
        assert.equal(h.controller.snapshot.ui.selectedBaseHexId, territory.hexIds[0]);
        h.intent({ kind: 'clear' });
        assert.equal(h.controller.snapshot.ui.pendingCampMoveId, 0);
        assert.equal(h.controller.snapshot.ui.selectedBaseHexId, -1);
        assert.deepEqual(moves, []);
    } finally { h.dispose(); }
});

test('点击其他玩家基地显示三图标状态，防御信息、进入与关闭走既有意图', () => {
    const h = create();
    const npcBase = [...h.model.world.bases].find((site) => !site.isPlayer
        && bigMapOccupantOf(h.model.world, site.hexId, h.model.playerBaseHexId).kind === BigMapOccupantKind.Base);
    assert.ok(npcBase, '世界须存在可点击的非玩家基地');
    try {
        h.intent({ kind: 'worldTap', hexId: npcBase.hexId });
        assert.equal(h.controller.snapshot.ui.selectedOtherBaseHexId, npcBase.hexId);
        assert.equal(h.controller.snapshot.ui.selectedCityId, 0);
        assert.equal(h.controller.snapshot.ui.otherBaseDefenseVisible, false);
        h.intent({ kind: 'viewBaseDefense' });
        assert.equal(h.controller.snapshot.ui.otherBaseDefenseVisible, true);
        // 关闭防御信息弹窗走 Clear，清除选中并回到三图标之前的干净态。
        h.intent({ kind: 'clear' });
        assert.equal(h.controller.snapshot.ui.otherBaseDefenseVisible, false);
        assert.equal(h.controller.snapshot.ui.selectedOtherBaseHexId, -1);

        h.intent({ kind: 'worldTap', hexId: npcBase.hexId });
        h.intent({ kind: 'enterOtherBase' });
        assert.equal(h.controller.snapshot.ui.mode, 'base');
        assert.equal(h.controller.snapshot.ui.selectedOtherBaseHexId, -1);
    } finally { h.dispose(); }
});

test('其他玩家基地攻打意图优先命中该格驻守角色，否则打最近可攻城池', async () => {
    const roleId = '18446744073709551615';
    const fighter = { roleId, pos: 0, serverId: '1', roleName: '守军', img: '1', defenseHp: 100 };
    const repository = new BigMapCampRepository({
        fetchSimple: async (ids) => ({ infos: ids.map((campId) => ({ campId, opType: 0, occupyRoleId: '', occupyRoleName: '' })) }),
        fetchDetail: async () => null,
        requestMove: async () => ({ status: 'unconfirmed' }),
        fetchRoles: async campId => ({ campId, infos: [fighter] }),
    });
    const h = create(repository, '7');
    const territory = h.model.territoryRegions()[0];
    const npcBase = [...h.model.world.bases].find((site) => !site.isPlayer
        && bigMapOccupantOf(h.model.world, site.hexId, h.model.playerBaseHexId).kind === BigMapOccupantKind.Base);
    assert.ok(npcBase);
    const playerTargets: string[] = [];
    const cityTargets: number[] = [];
    h.model.requestAttackPlayer = (campId, id) => { playerTargets.push(id); return { ok: false, message: '' }; };
    h.model.requestAttackCity = (campId) => { cityTargets.push(campId); return { ok: false, message: '' }; };
    try {
        await repository.refreshSimple([territory.id]);
        // 无驻守角色时落到最近可攻城池。
        h.intent({ kind: 'worldTap', hexId: npcBase.hexId });
        h.intent({ kind: 'attackOtherBase' });
        assert.deepEqual(playerTargets, []);
        assert.equal(cityTargets.length, 1);
        assert.ok(h.model.allCityViews().some((view) => view.cityId === cityTargets[0] && view.canAttack));

        // 目标格有非本人驻守角色时优先按角色发起挑战（保持已选中的其他玩家基地）。
        fighter.pos = npcBase.hexId;
        await repository.refreshRoles(territory.id);
        h.intent({ kind: 'attackOtherBase' });
        assert.deepEqual(playerTargets, [roleId]);
        assert.equal(cityTargets.length, 1);
    } finally { h.dispose(); }
});

test('驻守挑战按玩家 ID 锁定，拦截本人、破防和替换目标，重试成功只交接一局', async () => {
    const roleId = '18446744073709551615';
    const fighter = { roleId, pos: 0, serverId: '1', roleName: '守军', img: '1', defenseHp: 100 };
    const repository = new BigMapCampRepository({
        fetchSimple: async () => null, fetchDetail: async () => null,
        requestMove: async () => ({ status: 'unconfirmed' }),
        fetchRoles: async campId => ({ campId, infos: [fighter, { ...fighter, roleId: '7', pos: fighter.pos + 1 }] }),
    });
    const h = create(repository, '7');
    const territory = h.model.territoryRegions()[0];
    const anchor = h.model.world.cities.get(territory.id).anchorHexId;
    fighter.pos = territory.hexIds.find(id => id !== anchor);
    const first = battleRequests.length;
    const ready: { battleType: number; returnHexId: number }[] = [];
    EventMgr.instance.on(BIGMAP_BATTLE_READY, event => ready.push(event), ready);
    try {
        await repository.refreshRoles(territory.id);
        assert.equal(h.model.requestAttackPlayer(territory.id, '7').ok, false);
        assert.equal(h.model.requestAttackPlayer(territory.id, '99').ok, false);
        h.intent({ kind: 'worldTap', hexId: fighter.pos });
        assert.equal(h.controller.snapshot.ui.campRoleId, roleId);
        h.intent({ kind: 'attackPlayer', roleId });
        assert.equal(h.controller.snapshot.ui.confirmingPlayerAttack, true);
        h.intent({ kind: 'secondary' });
        assert.equal(h.controller.snapshot.ui.confirmingPlayerAttack, false);
        h.intent({ kind: 'attackPlayer', roleId });
        const push = (info: typeof fighter) => h.network.emit('CmdSlgGameRoleInfoBroMsg', { eventType: 1, info });
        push({ ...fighter, defenseHp: 0 });
        h.intent({ kind: 'primary' });
        assert.equal(battleRequests.length, first);
        push({ ...fighter, roleId: '9' });
        assert.equal(h.controller.snapshot.ui.campRoleIndex, -1);
        h.intent({ kind: 'primary' });
        assert.equal(battleRequests.length, first);
        push(fighter);
        h.intent({ kind: 'primary' });
        h.intent({ kind: 'primary' });
        assert.equal(battleRequests.length, first + 1);
        assert.equal(battleRequests[first].type, 1005);
        assert.equal(battleRequests[first].params.join(','), roleId);
        h.network.emit(BATTLE_START_SETTLED, null);
        assert.equal(h.controller.snapshot.ui.baseActionPending, false);
        h.intent({ kind: 'primary' });
        h.network.emit(BATTLE_START_SETTLED, { battleId: 'player' });
        assert.equal(ready.length, 1);
        assert.equal(ready[0].battleType, 1005);
        assert.equal(ready[0].returnHexId, fighter.pos);
        assert.equal(h.controller.snapshot.ui.enteringBattle, true);
    } finally {
        h.dispose();
        EventMgr.instance.offTarget(ready);
    }
});

test('玩家战返回直接进入世界并定位原格，格 0 有效', () => {
    const h = create(undefined, '7', 0);
    const commands = [];
    EventMgr.instance.on(BigMapViewEvent.Command, ({ command }) => commands.push(command), commands);
    try {
        EventMgr.instance.emit(BigMapUiEvent.Ready);
        assert.equal(h.controller.snapshot.ui.mode, 'world');
        assert.ok(commands.some(command => command.kind === 'focusWorld' && command.hexId === 0));
    } finally {
        EventMgr.instance.offTarget(commands);
        h.dispose();
    }
});

test('出生广播补查未知据点且列表可循环查看，滑动时新城才补发名单', async () => {
    let queryCount = 0;
    let position = 0;
    const repository = new BigMapCampRepository({ fetchSimple: async () => ({ infos: [] }),
        fetchDetail: async () => ({ infos: [] }), requestMove: async () => ({ status: 'unconfirmed' }),
        fetchRoles: async (campId) => {
            queryCount++;
            return { campId, infos: [
                { roleId: '1', serverId: '2', roleName: '甲', img: '1', pos: position, defenseHp: 100 },
                { roleId: '2', serverId: '2', roleName: '乙', img: '2', pos: position + 1, defenseHp: 90 },
            ] };
        } });
    const h = create(repository);
    const territory = h.model.territoryRegions()[0];
    position = territory.hexIds[0];
    try {
        h.network.emit('CmdSlgGameRoleInfoBroMsg', { eventType: 4,
            info: { roleId: '1', serverId: '2', roleName: '甲', img: '1', pos: position, defenseHp: 100 } });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(queryCount, 1);
        assert.equal(repository.rolesOf(territory.id)?.length, 2);
        h.intent({ kind: 'worldTap', hexId: h.model.world.cities.get(territory.id).anchorHexId });
        h.intent({ kind: 'campRoles' });
        h.intent({ kind: 'secondary' });
        assert.equal(h.controller.snapshot.ui.campRoleIndex, 1);
        h.intent({ kind: 'secondary' });
        assert.equal(h.controller.snapshot.ui.campRoleIndex, 0);
        await new Promise((resolve) => setImmediate(resolve));
        const before = queryCount;
        // 名单角色已经摆在地图上（每个玩家落自己那格），所以滑动时新城要补发名单；
        // 刚查过的那座城在新鲜窗口内不重发，打开城池也复用刚拉到的结果。
        await h.model.refreshVisibleCamps([territory.id]);
        assert.equal(queryCount, before, '窗口内不重发同一座城');
        const fresh = [...h.model.world.cities.keys()].find((id) => id !== territory.id);
        await h.model.refreshVisibleCamps([fresh]);
        assert.equal(queryCount, before + 1, '★ 滑动到新城补发 RoleInfos');
        await h.model.refreshVisibleCamps([fresh]);
        assert.equal(queryCount, before + 1, '反复上报同一批可见据点不重发');
        await h.model.refreshCampDetail(fresh);
        assert.equal(queryCount, before + 1, '打开城池复用预取到的名单');
    } finally { h.dispose(); }
});

test('首轮名单未返回时收到出生广播，旧包失效后必须补发名单查询', async () => {
    const pending: ((value: unknown) => void)[] = [];
    const repository = new BigMapCampRepository({ fetchSimple: async () => null,
        fetchDetail: async () => ({ infos: [] }), requestMove: async () => ({ status: 'unconfirmed' }),
        fetchRoles: () => new Promise((resolve) => pending.push(resolve)) });
    const h = create(repository);
    const territory = h.model.territoryRegions()[0];
    const info = { roleId: '1', serverId: '2', roleName: '新玩家', img: '1', pos: territory.hexIds[0], defenseHp: 100 };
    try {
        const first = h.model.refreshCampDetail(territory.id);
        assert.equal(pending.length, 1);
        h.network.emit('CmdSlgGameRoleInfoBroMsg', { eventType: 4, info });
        pending[0]({ campId: territory.id, infos: [] });
        await first;
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(pending.length, 2);
        pending[1]({ campId: territory.id, infos: [info] });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(repository.rolesOf(territory.id)?.[0].roleName, '新玩家');
    } finally { h.dispose(); }
});

test('角色网络广播经 Controller 归一化、提交 Model 后以 Render 事件刷新详情，关闭后不再更新', async () => {
    let position = 0;
    const repository = new BigMapCampRepository({
        fetchSimple: async () => null, fetchDetail: async () => null, requestMove: async () => ({ status: 'unconfirmed' }),
        fetchRoles: async (campId) => ({ campId, infos: [{ roleId: '1', serverId: '2', roleName: 'player', img: '1', pos: position, defenseHp: 100 }] }),
    });
    const h = create(repository);
    const territory = h.model.territoryRegions()[0];
    position = territory.hexIds[0];
    try {
        await repository.refreshRoles(territory.id);
        h.network.emit('CmdSlgGameRoleInfoBroMsg', { eventType: 1, info: { roleId: '1', serverId: '2', roleName: 'player', pos: position, defenseHp: 30 } });
        assert.equal(repository.rolesOf(territory.id)?.[0].defenseHp, 30);
        assert.equal(h.snapshots.at(-1)?.cities.get(territory.id)?.campRoles[0].defenseHp, 30);
        const count = h.snapshots.length;
        h.network.emit('CmdSlgGameRoleInfoBroMsg', { eventType: 999, info: {} });
        assert.equal(h.snapshots.length, count);
        h.controller.dispose();
        h.network.emit('CmdSlgGameRoleInfoBroMsg', { eventType: 1, info: {} });
        assert.equal(h.snapshots.length, count);
    } finally { h.dispose(); }
});

test('写操作锁由 Controller 管理，重复点击不重复请求；失败后解锁，销毁后迟到结果不通知 View', async () => {
    const h = create();
    let finish!: (value: IBigMapActionFeedback) => void;
    let writes = 0;
    h.model.requestHarvestAll = () => { writes++; return new Promise((resolve) => { finish = resolve; }); };
    try {
        h.intent({ kind: 'harvestAll' }); h.intent({ kind: 'harvestAll' });
        assert.equal(writes, 1);
        assert.equal(h.snapshots.at(-1)?.ui.baseActionPending, true);
        finish({ ok: false, message: 'failed' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(h.snapshots.at(-1)?.ui.baseActionPending, false);
        h.intent({ kind: 'harvestAll' });
        assert.equal(writes, 2);
        h.controller.dispose();
        const count = h.snapshots.length;
        finish({ ok: true, message: 'late' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(h.snapshots.length, count);
    } finally { h.dispose(); }
});

test('在建资源建筑点击次按钮不触发实例 0 的收获请求', async () => {
    const h = create();
    let harvests = 0;
    const detail = { name: '粮食田', buildingId: 71002, instanceId: 0, level: 0, targetLevel: 1, stored: 0, queueSlotIndex: 0 };
    h.model.plotDetail = (() => detail) as any;
    h.model.plotAnchorHexId = () => 12;
    h.model.canCollectBuilding = () => true;
    h.model.requestHarvest = async () => { harvests += 1; return { ok: true, message: '' }; };
    try {
        h.intent({ kind: 'mode', mode: 'base' });
        h.intent({ kind: 'plotTap', hexId: 12 });
        h.intent({ kind: 'secondary' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(harvests, 0);
        assert.equal(h.controller.snapshot.ui.pendingMoveInstanceId, 0);
    } finally {
        h.dispose();
    }
});

test('可见据点超过刷新窗口自动重查，Game 广播会立刻标记刷新', () => {
    const h = create();
    let polls = 0;
    h.model.refreshVisibleCamps = async () => { polls += 1; };
    try {
        const ids = [...h.model.world.cities.keys()].slice(0, 1);
        h.intent({ kind: 'visibleCamps', campIds: ids });
        h.tick();
        assert.equal(polls, 1);
        h.advance(BIGMAP_VISIBLE_POLL_INTERVAL_MS - 1);
        h.tick();
        assert.equal(polls, 1);
        h.advance(1);
        h.tick();
        assert.equal(polls, 2);
        h.advance(BIGMAP_VISIBLE_POLL_INTERVAL_MS);
        h.tick();
        assert.equal(polls, 3);
        h.advance(1000);
        h.network.emit('CmdSlgGameInfoBroMsg', {});
        h.tick();
        assert.equal(polls, 4);
    } finally {
        h.dispose();
    }
});

test('可见据点：新城或刷新窗口到期才补查，窗口内不重复，基地模式暂停并合并', () => {
    const h = create();
    let polls = 0;
    const batches: number[][] = [];
    h.model.refreshVisibleCamps = async (ids) => { polls++; batches.push([...ids]); };
    try {
        const all = [...h.model.world.cities.keys()];
        assert.ok(all.length >= 2, '夹具至少要有两座城');
        const first = all.slice(0, all.length - 1);
        h.intent({ kind: 'visibleCamps', campIds: [...first, ...first] });
        assert.equal(polls, 0, '视野上报先合并，不立即发送');
        h.tick();
        assert.equal(polls, 1, '首次进入视野查一次完整快照');
        assert.deepEqual(batches[0], [...new Set(first)]);
        h.advance(BIGMAP_VISIBLE_POLL_INTERVAL_MS - 1);
        for (let i = 0; i < 100; i++) h.tick();
        assert.equal(polls, 1, '刷新窗口内反复 tick 不重发');
        h.intent({ kind: 'visibleCamps', campIds: [...first].reverse() });
        h.tick();
        assert.equal(polls, 1, '同一集合反复上报不重发');
        h.advance(1);
        h.tick();
        assert.equal(polls, 2, '刷新窗口到期自动重查');
        assert.deepEqual([...batches[1]].sort((a, b) => a - b), [...new Set(first)].sort((a, b) => a - b));
        h.advance(1000);
        h.intent({ kind: 'visibleCamps', campIds: all });
        h.tick();
        assert.equal(polls, 3, '新城进入视野再查一次');
        assert.deepEqual(batches[2], all, '使用最新完整可见集合');
        h.intent({ kind: 'visibleCamps', campIds: first });
        h.intent({ kind: 'mode', mode: 'base' });
        h.intent({ kind: 'visibleCamps', campIds: all });
        h.tick();
        assert.equal(polls, 3, '基地模式暂停可见区域查询');
        h.advance(1000);
        h.intent({ kind: 'mode', mode: 'world' });
        h.tick();
        assert.equal(polls, 4, '回到世界模式后补发合并的那一次');
    } finally { h.dispose(); }
});


test('快速滑动的多次视野上报合并到Controller时钟一次查询，使用最新可见集合', () => {
    const h = create();
    let polls = 0;
    const batches: number[][] = [];
    h.model.refreshVisibleCamps = async (ids) => { polls++; batches.push([...ids]); };
    try {
        const all = [...h.model.world.cities.keys()];
        assert.ok(all.length >= 2, '夹具至少要有两座城才能区分「同集合」与「新增」');
        const ids = all.slice(0, all.length - 1);
        const extra = all[all.length - 1];
        h.intent({ kind: 'visibleCamps', campIds: ids });
        h.tick();
        assert.equal(polls, 1);
        // 拖动/缩放：视图侧 150ms 防抖后又报同一批城，Controller 时钟没走 ⇒ 一条都不许再发
        //（以前这里是无条件刷新，等于每个可见城 ~150ms 一条 `CmdSlgCampRoleInfosReqMsg`）。
        h.intent({ kind: 'visibleCamps', campIds: ids });
        h.intent({ kind: 'visibleCamps', campIds: [...ids].reverse() });
        assert.equal(polls, 1, '同一批城重复上报不许重发');
        h.intent({ kind: 'visibleCamps', campIds: all });
        assert.equal(polls, 1, '新城进入视野先合并，不立即发送');
        h.intent({ kind: 'visibleCamps', campIds: [extra] });
        h.intent({ kind: 'visibleCamps', campIds: all });
        h.tick();
        assert.equal(polls, 1, '1s 限速窗口内只合并、不发请求');
        assert.deepEqual(batches.length, 1);
        h.advance(1000);
        h.tick();
        assert.equal(polls, 2, '限速窗口过去后补发合并的那一轮');
        assert.deepEqual(batches[1], all, '时钟统一发送最终可见集合');
    } finally { h.dispose(); }
});


test('Simple 请求按最新可见集合整批发送，刷新窗口到期重查；新增城时带完整集合', async () => {
    let now = 0;
    const batches: number[][] = [];
    const repository = new BigMapCampRepository({
        fetchSimple: async (ids) => {
            batches.push([...ids]);
            return { infos: ids.map((campId) => ({ campId, opType: 0 })) };
        },
        fetchDetail: async () => ({ infos: [] }),
        fetchRoles: async (campId) => ({ campId, infos: [] }),
        requestMove: async () => ({ status: 'unconfirmed' }),
    }, () => now);
    const h = create(repository);
    const ids = [...h.model.world.cities.keys()].slice(0, 3);
    assert.ok(ids.length >= 3, '夹具至少三座城');
    try {
        await repository.refreshSimple([ids[0]]);
        batches.length = 0;
        h.intent({ kind: 'visibleCamps', campIds: ids.slice(0, 2) });
        h.tick();
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(batches, [[ids[0], ids[1]].sort((a, b) => a - b)],
            '首查整批发送当前全部可见据点，不按缓存时间拆包');
        now = 60000;
        h.advance(BIGMAP_VISIBLE_POLL_INTERVAL_MS);
        h.tick();
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(batches.length, 2, '刷新窗口到期后整批重查');
        assert.deepEqual(batches[1], [ids[0], ids[1]].sort((a, b) => a - b));
        h.advance(1000);
        h.intent({ kind: 'visibleCamps', campIds: ids });
        h.tick();
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(batches.length, 3);
        assert.deepEqual(batches[2], [...ids].sort((a, b) => a - b), '新增城时用最新完整集合');
    } finally { h.dispose(); }
});

test('角色广播驱动增量更新，同一刷新窗口内不再额外拉 RoleInfos / Simple', () => {
    const h = create();
    let polls = 0;
    const eventTypes: number[] = [];
    h.model.refreshVisibleCamps = async () => { polls++; };
    h.model.applyRoleEvent = (event) => { eventTypes.push(event.eventType); };
    try {
        const campId = h.model.territoryRegions()[0].id;
        h.intent({ kind: 'visibleCamps', campIds: [campId] });
        h.tick();
        assert.equal(polls, 1, '首次进视野查一次完整快照');
        for (let i = 0; i < 100; i++) {
            h.network.emit('CmdSlgGameRoleInfoBroMsg', {
                eventType: 1 + (i % 4),
                info: { roleId: '9001', serverId: '3001', roleName: '广播玩家', img: '2001',
                    defenseHp: 100, pos: 5, buildLevel: 1 },
            });
            h.tick();
        }
        assert.equal(eventTypes.length, 100, '攻击/复活/移动/出生四类事件都归一化并交给 Model');
        assert.deepEqual([...new Set(eventTypes)].sort(), [1, 2, 3, 4]);
        assert.equal(polls, 1, '同一刷新窗口内广播期间不额外发据点轮询请求');
    } finally { h.dispose(); }
});

test('视野刷新按城预取名单（窗口内不重发），打开城池复用缓存（空名单也算查过）', async () => {
    const roleCalls: number[] = [];
    const repository = new BigMapCampRepository({
        fetchSimple: async () => ({ infos: [] }),
        fetchDetail: async () => ({ infos: [] }),
        fetchRoles: async (campId: number) => { roleCalls.push(campId); return { campId, infos: [] }; },
        requestMove: async () => ({ status: 'unconfirmed' }),
    });
    const h = create(repository);
    const campId = [...h.model.world.cities.keys()][0];
    try {
        await h.model.refreshVisibleCamps([campId]);
        assert.deepEqual(roleCalls, [campId], '★ 滑动到这座据点就要发 CmdSlgCampRoleInfosReqMsg（地图按 pos 摆人）');
        await h.model.refreshVisibleCamps([campId]);
        assert.deepEqual(roleCalls, [campId], '同城在新鲜窗口内不重发');
        const opening = h.model.refreshCampDetail(campId);
        assert.equal(h.model.cityView(campId)?.campRolesStatus, 'ready', '预取过的城直接进 ready');
        await opening;
        assert.deepEqual(roleCalls, [campId], '打开城池复用刚拉到的名单');
        assert.equal(h.model.cityView(campId)?.campRolesStatus, 'ready');
        await h.model.refreshCampDetail(campId);
        assert.deepEqual(roleCalls, [campId], '空名单也缓存，再打开不重查');
    } finally { h.dispose(); }
});


test('名单失败后再打开可重试，重复打开共享在途查询，成功后直接展示缓存', async () => {
    let calls = 0;
    let complete: (value: unknown) => void = () => {};
    const repository = new BigMapCampRepository({
        fetchSimple: async () => ({ infos: [] }),
        fetchDetail: async () => ({ infos: [] }),
        fetchRoles: async () => {
            calls++;
            if (calls === 1) return null;
            return new Promise((resolve) => { complete = resolve; });
        },
        requestMove: async () => ({ status: 'unconfirmed' }),
    });
    const h = create(repository);
    const campId = [...h.model.world.cities.keys()][0];
    try {
        await h.model.refreshCampDetail(campId);
        assert.equal(calls, 1);
        assert.equal(repository.rolesOf(campId), null);
        assert.equal(h.model.cityView(campId)?.campRolesStatus, 'failed');
        const opening = h.model.refreshCampDetail(campId);
        const repeated = h.model.refreshCampDetail(campId);
        assert.equal(calls, 2, '重试后重复打开共享同一请求');
        complete({ campId, infos: [{ roleId: '1', serverId: '2', roleName: '甲', img: '1', pos: 0, defenseHp: 100 }] });
        await Promise.all([opening, repeated]);
        assert.equal(h.model.cityView(campId)?.campRoles[0].roleName, '甲');
        await h.model.refreshCampDetail(campId);
        assert.equal(calls, 2, '再次打开不重查名单');
    } finally { h.dispose(); }
});

test('关闭后重开只由新 Controller 接收事件，旧监听已解除', () => {
    const h = create();
    try {
        EventMgr.instance.emit(BigMapUiEvent.Disposed);
        assert.equal(h.stopped(), 1);
        assert.equal([...h.network.handlers.values()].flat().length, 0);
        const count = h.snapshots.length;
        h.tick(); h.intent({ kind: 'mode', mode: 'base' });
        assert.equal(h.snapshots.length, count);
        h.dispose();
        const next = create();
        try {
            next.intent({ kind: 'mode', mode: 'base' });
            assert.equal(next.snapshots.at(-1)?.ui.mode, 'base');
            assert.equal(h.snapshots.length, count);
        } finally { next.dispose(); }
    } finally { h.dispose(); }
});

test('开战立即发出请求，失败回包解锁，成功回包才交接战斗，退出取消在途请求', () => {
    const h = create();
    let queries = 0, attacks = 0;
    const city = [...h.model.world.cities.values()][0];
    const cityView = h.model.cityView(city.cityId);
    h.model.cityView = () => ({ ...cityView, isServerCamp: true });
    h.model.refreshCampDetail = async () => { queries++; };
    const events: unknown[] = [];
    const recorder = {};
    EventMgr.instance.on(BIGMAP_BATTLE_READY, event => events.push(event), recorder);
    const firstRequest = battleRequests.length;
    h.model.requestAttackCity = () => {
        attacks++;
        return { ok: true, message: '', battle: { battleType: 1004, targetConfigId: 205 } };
    };
    try {
        h.intent({ kind: 'worldTap', hexId: city.anchorHexId });
        assert.equal(queries, 1);
        assert.equal(h.controller.snapshot.ui.selectedCityId, city.cityId);
        h.intent({ kind: 'primary' }); h.intent({ kind: 'primary' });
        assert.equal(attacks, 1);
        assert.equal(battleRequests.length, firstRequest + 1);
        assert.equal(battleRequests[firstRequest].type, 1004);
        assert.equal(battleRequests[firstRequest].params[0], '205');
        assert.equal(h.controller.snapshot.ui.baseActionPending, true);
        assert.equal(h.controller.snapshot.ui.enteringBattle, false);
        h.network.emit(BATTLE_START_SETTLED, null);
        assert.equal(h.controller.snapshot.ui.baseActionPending, false);
        assert.equal(events.length, 0);
        h.intent({ kind: 'primary' });
        const battle = { battleId: 'ready' };
        h.network.emit(BATTLE_START_SETTLED, battle);
        assert.equal(events.length, 1);
        assert.equal((events[0] as { battle: unknown }).battle, battle);
        assert.equal(h.controller.snapshot.ui.enteringBattle, true);
        h.intent({ kind: 'mode', mode: 'base' });
        assert.equal(h.controller.snapshot.ui.mode, 'world');
        h.controller.cancelEnteringBattle();
        assert.equal(h.controller.snapshot.ui.enteringBattle, false);
        h.intent({ kind: 'primary' });
        assert.equal(attacks, 3);
        h.controller.dispose();
        assert.equal(battleRequests.at(-1)?.cancelled, true);
        h.network.emit(BATTLE_START_SETTLED, battle);
        assert.equal(events.length, 1);
    } finally {
        EventMgr.instance.offTarget(recorder);
        h.dispose();
    }
});

test('服务端拒绝开战不再补第二条通用提示，超时 / 离线仍由客户端兜底', () => {
    const h = create();
    const city = [...h.model.world.cities.values()][0];
    const cityView = h.model.cityView(city.cityId);
    h.model.cityView = () => ({ ...cityView, isServerCamp: true });
    h.model.refreshCampDetail = async () => undefined;
    h.model.requestAttackCity = () => ({ ok: true, message: '', battle: { battleType: 1004, targetConfigId: 205 } });
    const feedback: string[] = [];
    const recorder = {};
    EventMgr.instance.on(BigMapViewEvent.Command, ({ command }: { command: { kind: string; message?: string } }) => {
        if (command.kind === 'feedback') feedback.push(command.message ?? '');
    }, recorder);
    try {
        h.intent({ kind: 'worldTap', hexId: city.anchorHexId });
        h.intent({ kind: 'primary' });
        battleFailure = 'server_error';
        h.network.emit(BATTLE_START_SETTLED, null);
        assert.deepEqual(feedback, [], 'CmdTips 已说明被拒原因，不能再弹「开战失败，请重试」');

        h.intent({ kind: 'primary' });
        battleFailure = null;
        h.network.emit(BATTLE_START_SETTLED, null);
        assert.deepEqual(feedback, [BIGMAP_BATTLE_TEXT.failed], '超时 / 离线没有服务端文案，仍需本地兜底');
    } finally {
        battleFailure = null;
        EventMgr.instance.offTarget(recorder);
        h.dispose();
    }
});

test('500ms 时钟在数据与秒刻度都没变时不重复发布全量快照', () => {
    const h = create();
    try {
        h.tick();
        const published = h.snapshots.length;
        h.tick();
        assert.equal(h.snapshots.length, published, '同一秒内无数据变化不重绘');
        h.advance(1000);
        h.tick();
        assert.equal(h.snapshots.length, published + 1, '秒刻度变化仍要刷新倒计时');
    } finally { h.dispose(); }
});

test('写请求在途时 Clear 仍清选中，详情弹窗不会关掉后被下一拍 publish 重开', async () => {
    const h = create();
    let finish!: (result: IBigMapActionFeedback) => void;
    try {
        const site = h.model.world.monsters[0];
        assert.ok(site, '夹具世界必须至少有一只可点选的野怪');
        h.intent({ kind: 'worldTap', hexId: site.anchorHexId });
        assert.equal(h.controller.snapshot.ui.selectedMonsterId, site.instanceId);
        h.model.requestHarvestAll = () => new Promise((resolve) => { finish = resolve; });
        h.intent({ kind: 'harvestAll' });
        assert.equal(h.controller.snapshot.ui.baseActionPending, true);
        const published = h.snapshots.length;
        h.intent({ kind: 'clear' });
        assert.equal(h.controller.snapshot.ui.selectedMonsterId, 0, '写请求在途不影响关闭详情');
        assert.equal(h.snapshots.length, published + 1, 'Clear 必须自己 publish 一次，页面才会收起弹窗');
        finish({ ok: true, message: '' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(h.controller.snapshot.ui.baseActionPending, false);
        assert.equal(h.controller.snapshot.ui.selectedMonsterId, 0, '写请求结束后也不许把选中塞回来');
    } finally { h.dispose(); }
});

test('切到基地只把镜头对准主城、不自动选中：首屏不被详情弹窗糊住', () => {
    const h = create();
    const recorder = {};
    const commands: { kind: string; hexId: number }[] = [];
    EventMgr.instance.on(BigMapViewEvent.Command, (event: { command: { kind: string; hexId: number } }) => {
        commands.push(event.command);
    }, recorder);
    try {
        // 主城占 3 格：覆盖格也带 `buildingId`，镜头 / 详情只认锚点格。
        const main = h.model.plotCells().find((plot) => plot.buildingId === h.model.mainBuildingId
            && plot.hexId === plot.anchorHexId);
        assert.ok(main, '新号应自动放好主城');

        h.intent({ kind: 'mode', mode: 'base' });

        assert.equal(h.controller.snapshot.ui.mode, 'base');
        // 2026-11-11 修复：这里曾经被设成主城 hexId ⇒ 一进基地就弹「主城 升级」模态，
        // 玩家还没看清布局就被挡住。现在只移镜头。
        assert.equal(h.controller.snapshot.ui.selectedPlotHexId, -1, '进基地不应自动选中任何格子');
        assert.equal(h.controller.snapshot.ui.buildMenuVisible, false);

        // 镜头仍然要对准主城，否则玩家进基地看到的是一片空白。
        assert.equal(commands.at(-1)?.kind, 'focusBase');
        assert.equal(commands.at(-1)?.hexId, main!.hexId);

        // 点一下主城才应该选中 —— 保证「不自动选」没有把点击链路一起掐掉。
        h.intent({ kind: 'plotTap', hexId: main!.hexId });
        assert.equal(h.controller.snapshot.ui.selectedPlotHexId, main!.hexId);
    } finally { EventMgr.instance.offTarget(recorder); h.dispose(); }
});

test('摆放态投影「放得下的格子」，界面据此画绿/红边而不是让玩家试错', () => {
    const h = create();
    try {
        h.intent({ kind: 'mode', mode: 'base' });
        // 没选建筑时不该白跑 25 次规则判定。
        assert.deepEqual(h.controller.snapshot.placeableHexIds, []);

        // 补足资源：`placeableHexIds` 走 `bigMapCanPlace(..., checkResources)`，
        // 新号资源不足会让每一格都"放不下"，测不出红绿差异。
        const holder = h.model as unknown as { data: { base: { res: Record<string, number> } } };
        holder.data = {
            ...holder.data,
            base: { ...holder.data.base, res: { grain: 9999, wood: 9999, iron: 9999, coin: 9999, stamina: 9999 } },
        };

        h.intent({ kind: 'build', buildingKind: 2 });
        const ids = h.controller.snapshot.placeableHexIds;
        assert.ok(ids.length > 0, '资源充足时应至少有一格能放');

        const plots = h.controller.snapshot.plots;
        for (const hexId of ids) {
            assert.equal(plots.find((plot) => plot.hexId === hexId)?.slot, 'empty', `格 ${hexId} 不是空地`);
        }
        // 已建的主城格不能被当成可放。
        const main = plots.find((plot) => plot.buildingId === h.model.mainBuildingId);
        assert.ok(main, '新号应自动放好主城');
        assert.equal(ids.includes(main!.hexId), false);

        // 取消选择后清空，避免退出摆放态还留着红绿边。
        h.intent({ kind: 'build', buildingKind: 2 });
        assert.deepEqual(h.controller.snapshot.placeableHexIds, []);
    } finally { h.dispose(); }
});

test('摆放态点格只吸附落点：不落位，点 ✓ 才真正开工', async () => {
    const h = create();
    try {
        h.intent({ kind: 'mode', mode: 'base' });
        // 补足资源，否则每一格都判「放不下」，没有落点可选。
        const holder = h.model as unknown as { data: { base: { res: Record<string, number> } } };
        holder.data = {
            ...holder.data,
            base: { ...holder.data.base, res: { grain: 9999, wood: 9999, iron: 9999, coin: 9999, stamina: 9999 } },
        };
        h.intent({ kind: 'build', buildingKind: 2 });
        const candidates = h.controller.snapshot.placeableHexIds;
        assert.ok(candidates.length >= 2, '至少要两格才能验「落点跟着走」');
        const [first, second] = candidates;
        const occupied = () => h.controller.snapshot.plots.filter((plot) => plot.slot !== 'empty').length;
        const before = occupied();

        // 拖动 / 点格都只改落点：这两下以前会直接发 `CmdSlgBuildReqMsg`（自选基地 UE 要的是「松手 → ✓」）。
        h.intent({ kind: 'plotTap', hexId: first });
        assert.equal(h.controller.snapshot.ui.aimPlotHexId, first);
        h.intent({ kind: 'plotTap', hexId: second });
        assert.equal(h.controller.snapshot.ui.aimPlotHexId, second, '落点跟着最后一格走');
        assert.equal(occupied(), before, '还没点 ✓，一格都不许落');
        assert.notEqual(h.controller.snapshot.ui.pendingBuildingId, 0, '摆放态要留住，方便改主意');

        // 点 ✓ 才落位：写完退出摆放态并把落点清掉，避免下一拍重复开同一块地。
        h.intent({ kind: 'placeConfirm' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.ok(occupied() > before, '点 ✓ 之后才出现占位');
        assert.equal(h.controller.snapshot.ui.aimPlotHexId, -1, '落位后清空落点');
        assert.equal(h.controller.snapshot.ui.pendingBuildingId, 0, '落位后退出摆放态');

        // 没有落点就点 ✓（点在场外）：不发请求、也不改状态。
        const after = occupied();
        h.intent({ kind: 'placeConfirm' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(occupied(), after, '空落点的 ✓ 必须是空操作');
    } finally { h.dispose(); }
});

test('摆放提交被拒后退出摆放态，不把玩家卡在落点确认里', async () => {
    const h = create();
    try {
        h.intent({ kind: 'mode', mode: 'base' });
        h.intent({ kind: 'build', buildingKind: 2 });
        assert.notEqual(h.controller.snapshot.ui.pendingBuildingId, 0, '先进入摆放态');
        // 非法落点：提交时会被规则拒绝。
        h.intent({ kind: 'plotTap', hexId: 999999 });
        h.intent({ kind: 'placeConfirm' });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(h.controller.snapshot.ui.pendingBuildingId, 0, '失败后清空待摆放建筑');
        assert.equal(h.controller.snapshot.ui.aimPlotHexId, -1, '失败后清空落点');
    } finally { h.dispose(); }
});

test('联机空基地进基地即进入「放主城」态：只提示一次，切回大地图不打扰', () => {
    const h = create();
    const messages: string[] = [];
    const owner = {};
    // Controller 在 vm 沙箱里生成对象，直接读字段即可，不必 JSON 归一。
    EventMgr.instance.on(BigMapViewEvent.Command, (event: { command: { kind: string; message?: string } }) => {
        if (event.command.kind === 'feedback' && event.command.message) messages.push(event.command.message);
    }, owner);
    try {
        // 联机新号：服务端基地还没有任何建筑 / 队列。离线档 `createBigMapBaseState` 会自动落主城，
        // 所以这里手动清空来模拟服务端空基地（`needsMainPlacement` 只认「没有主城实例 + 没有主城在建」）。
        const holder = h.model as unknown as { data: { base: Record<string, unknown> } };
        holder.data = { ...holder.data, base: { ...holder.data.base, buildings: [], queues: [] } };
        assert.equal(h.model.needsMainPlacement(), true);
        assert.equal(messages.filter((text) => text === '选择一片空地放置主城').length, 0,
            '在大地图不该提示放主城');

        h.intent({ kind: 'mode', mode: 'base' });
        assert.equal(h.controller.snapshot.ui.pendingBuildingId, h.model.mainBuildingId,
            '空基地进基地要直接进入摆放态，否则玩家连「在哪建」都无从下手');
        assert.equal(messages.filter((text) => text === '选择一片空地放置主城').length, 1);

        // 500ms 时钟会一直 publish：提示不许跟着重发。
        h.tick();
        h.tick();
        assert.equal(messages.filter((text) => text === '选择一片空地放置主城').length, 1, '提示只发一次');
        assert.equal(h.controller.snapshot.ui.pendingBuildingId, h.model.mainBuildingId, '状态仍停在摆放态');
    } finally { EventMgr.instance.offTarget(owner); h.dispose(); }
});

test('moveBegin 长按入口：进入移建态并下发可落点，重复触发取消，不存在实例忽略', () => {
    const h = create();
    try {
        h.intent({ kind: 'mode', mode: 'base' });
        const instance = h.model.plotCells().find((plot) => plot.slot !== 'empty');
        assert.ok(instance, '新号至少有主城');
        h.intent({ kind: 'moveBegin', instanceId: instance.instanceId });
        const snap = h.controller.snapshot;
        assert.equal(snap.ui.pendingMoveInstanceId, instance.instanceId);
        // moveableHexIds 只含空格，且原格不在内（bigMapCanMove 对原格 false）。
        assert.ok(snap.moveableHexIds.every((hex) =>
            snap.plots.find((plot) => plot.hexId === hex)?.slot === 'empty'));
        assert.equal(snap.moveableHexIds.includes(instance.hexId), false);
        // 再触发同一实例 = 取消，可落点清空。
        h.intent({ kind: 'moveBegin', instanceId: instance.instanceId });
        assert.equal(h.controller.snapshot.ui.pendingMoveInstanceId, 0);
        assert.deepEqual(h.controller.snapshot.moveableHexIds, []);
        // 不存在实例直接忽略，不进入移建态。
        h.intent({ kind: 'moveBegin', instanceId: 999999 });
        assert.equal(h.controller.snapshot.ui.pendingMoveInstanceId, 0);
    } finally { h.dispose(); }
});

test('建造目录点空白关闭后状态跟着关：不会在下一次时钟 publish 里自己弹回来', () => {
    const h = create();
    try {
        h.intent({ kind: 'mode', mode: 'base' });
        h.intent({ kind: 'toggleBuildMenu' });
        assert.equal(h.controller.snapshot.ui.buildMenuVisible, true);

        // 弹窗被点空白关掉时只收掉了自己，页面必须把它翻译成这个意图；
        // 否则 `buildMenuVisible` 留在 true，下一次 500ms `tick → publish` 会把弹窗原样再弹回来。
        h.intent({ kind: 'closeBuildMenu' });
        assert.equal(h.controller.snapshot.ui.buildMenuVisible, false);

        h.tick();
        assert.equal(h.snapshots.at(-1)?.ui.buildMenuVisible, false, '时钟 publish 后不能复活');

        // 关窗回调可能比关闭晚到一帧：重复关闭必须是幂等的，不能再 publish 一轮。
        const count = h.snapshots.length;
        h.intent({ kind: 'closeBuildMenu' });
        assert.equal(h.snapshots.length, count, '已经关掉时不再多发一次快照');
    } finally { h.dispose(); }
});

test('服务端 CmdTips 拒绝（status=rejected）时 Controller 不再补发 feedback Toast', async () => {
    const h = create();
    const commands: unknown[] = [];
    const owner = {};
    EventMgr.instance.on(BigMapViewEvent.Command, ({ command }) => {
        commands.push(command);
    }, owner);
    try {
        h.model.requestUnlockBuildQueue = async () => {
            return { ok: false, status: 'rejected', message: '服务端未确认' };
        };
        h.intent({ kind: 'build', buildingKind: -1 });
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(commands, [], 'rejected 已有 CmdTips 展示原因，Controller 不得再发 feedback');
    } finally {
        h.dispose();
        EventMgr.instance.offTarget(owner);
    }
});

test('共享 ResourceScope 时 Controller / Model / 双 Repository / 双 Gateway 只触发一次释放', () => {
    const scope = new ResourceScope('shared-session');
    let campDisposals = 0;
    let slgDisposals = 0;
    const campGateway = {
        fetchSimple: async () => null,
        fetchDetail: async () => null,
        fetchRoles: async () => null,
        requestMove: async () => ({ status: 'unconfirmed' as const }),
        dispose: () => {
            campDisposals += 1;
        },
    };
    const slgGateway = {
        request: async (): Promise<IBigMapSlgRequestOutcome> => ({ status: 'offline' }),
        dispose: () => {
            slgDisposals += 1;
        },
    };
    const campRepository = new BigMapCampRepository(campGateway, Date.now, scope);
    const slgRepository = new BigMapSlgRepository(slgGateway, config, () => 957600, 100, scope);
    const model = new BigMapModel({
        config,
        campRepository,
        slgRepository,
        storage: createMemoryBigMapStorage(),
        saveKey: 'shared-scope',
        now: () => 957600,
        adventureChapter: () => 3,
        scope,
    });
    const controller = new BigMapController(model, {
        context: createControllerContext(),
        campRepository,
        slgRepository,
        scope,
        schedule: () => () => {},
    });
    controller.start();
    controller.dispose();
    controller.dispose();
    assert.equal(scope.disposed, true);
    assert.equal(controller.isDisposed, true);
    assert.equal(model.scope.disposed, true);
    assert.equal(campDisposals, 1);
    assert.equal(slgDisposals, 1);
});

test('Controller 将 SLG 仓储结构化结果统一映射为 UI 文案与奖励命令，rejected 静默', async () => {
    const scope = new ResourceScope('slg-feedback');
    const grain = Array.from(config.buildings.values()).find((item) => item.kind === 2)!;
    const snapshot = {
        info: {
            builds: [
                { buildInstId: 1, buildingId: config.mainBuildingId, position: 0, level: 1, state: 0 },
                { buildInstId: 2, buildingId: grain.id, position: 2, level: 1, state: 0 },
            ],
            queues: [],
            unlockQueue: 1,
        },
    };
    let nextOutcome: IBigMapSlgRequestOutcome | null = null;
    const slgGateway = {
        request: async (name: IBigMapSlgRequestName): Promise<IBigMapSlgRequestOutcome> => {
            if (nextOutcome && name !== 'CmdSlgBuildInfoReqMsg' && name !== 'CmdSlgActionUpdateReqMsg'
                && name !== 'CmdSlgGameInfoReqMsg') {
                const current = nextOutcome;
                nextOutcome = null;
                return current;
            }
            if (name === 'CmdSlgBuildInfoReqMsg') {
                return { status: 'ok', response: snapshot };
            }
            if (name === 'CmdSlgActionUpdateReqMsg') {
                return { status: 'ok', response: { info: { nextRevertTime: 0 } } };
            }
            if (name === 'CmdSlgGameInfoReqMsg') {
                return { status: 'ok', response: { info: { maxMonsterLevel: 0, toCampId: 0 } } };
            }
            if (name === 'CmdSlgBuildCollectReqMsg') {
                return { status: 'ok', response: { tlCmdGoods: [{ resId: 18501, number: '9' }] } };
            }
            return { status: 'ok', response: {} };
        },
    };
    const slgRepository = new BigMapSlgRepository(slgGateway, config, () => 957600, 100, scope);
    const model = new BigMapModel({
        config,
        slgRepository,
        storage: createMemoryBigMapStorage(),
        saveKey: 'slg-feedback',
        now: () => 957600,
        adventureChapter: () => 10,
        scope,
    });
    const controller = new BigMapController(model, {
        context: createControllerContext(),
        slgRepository,
        scope,
        schedule: () => () => {},
    });
    const commands: unknown[] = [];
    const owner = {};
    EventMgr.instance.on(BigMapViewEvent.Command, ({ command }) => {
        commands.push(command);
    }, owner);
    controller.start();
    try {
        // 未初始化前发起建造 → slgRepository.build 返回 loading，由 Controller 解析文案。
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'mode', mode: 'base' } });
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'build', buildingKind: grain.kind } });
        // 2026-12-08 起「松手只吸附落点」，落位要点那颗 ✓。
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'plotTap', hexId: 2 } });
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'placeConfirm' } });
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(JSON.parse(JSON.stringify(commands.at(-1))), {
            kind: 'feedback',
            ok: false,
            message: BIGMAP_SLG_TEXT.loading,
        });
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'build', buildingKind: grain.kind } });

        await slgRepository.initialize();
        const beforeRejected = commands.length;
        nextOutcome = { status: 'rejected' };
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'build', buildingKind: -1 } });
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(commands.length, beforeRejected, 'CmdTips 拒单后 Controller 不补发 Toast');

        nextOutcome = { status: 'offline' };
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'build', buildingKind: -1 } });
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(JSON.parse(JSON.stringify(commands.at(-1))), {
            kind: 'feedback',
            ok: false,
            message: BIGMAP_SLG_TEXT.offline,
        });

        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent: { kind: 'harvestAll' } });
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(JSON.parse(JSON.stringify(commands.slice(-2))), [
            { kind: 'feedback', ok: true, message: BIGMAP_SLG_TEXT.collected },
            { kind: 'rewards', rewards: [{ resId: 18501, amount: 9 }] },
        ]);
    } finally {
        controller.dispose();
        EventMgr.instance.offTarget(owner);
    }
});

test('未解锁建筑在建造列表里就拦截：点击不进入摆放态、不弹反馈', () => {
    const h = create();
    const messages: string[] = [];
    const owner = {};
    EventMgr.instance.on(BigMapViewEvent.Command, (event: { command: { kind: string; message?: string } }) => {
        if (event.command.kind === 'feedback' && event.command.message) messages.push(event.command.message);
    }, owner);
    try {
        h.intent({ kind: 'mode', mode: 'base' });
        const before = h.controller.snapshot.ui.pendingBuildingId;
        // 木材田（kind 3）需通关冒险第 7 章解锁，夹具当前第 3 章。
        h.intent({ kind: 'build', buildingKind: 3 });
        assert.equal(h.controller.snapshot.ui.pendingBuildingId, before, '未解锁建筑不得进入摆放态');
        assert.deepEqual(messages, [], '未解锁建筑点击无反馈');
        // 粮食田（kind 2）第 2 章解锁，仍可正常进入摆放态。
        h.intent({ kind: 'build', buildingKind: 2 });
        assert.notEqual(h.controller.snapshot.ui.pendingBuildingId, 0, '已解锁建筑可进入摆放态');
    } finally { h.dispose(); EventMgr.instance.offTarget(owner); }
});


test('SLG 连续 20 次挂起恢复复用世界模型，暂停轮询且网络订阅数不增长', () => {
    const h = create();
    try {
        const world = h.controller.snapshot.world;
        for (let index = 0; index < 20; index += 1) {
            h.controller.suspendForBattle();
            const count = h.snapshots.length;
            assert.equal([...h.network.handlers.values()].flat().length, 0);
            h.tick();
            h.intent({ kind: 'mode', mode: 'base' });
            assert.equal(h.snapshots.length, count);
            h.controller.resumeAfterBattle(0);
            assert.equal(h.controller.snapshot.world, world);
            assert.equal(h.controller.snapshot.ui.mode, 'world');
            assert.equal(h.controller.snapshot.ui.enteringBattle, false);
            assert.equal([...h.network.handlers.values()].flat().length, 5);
        }
        assert.equal(h.stopped(), 20);
    } finally { h.dispose(); }
    assert.equal(h.stopped(), 21);
    assert.equal([...h.network.handlers.values()].flat().length, 0);
});
