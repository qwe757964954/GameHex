import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { ControllerBase, type IControllerResources } from '../assets/script/framework/controller/ControllerBase';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { AdventureEvent } from '../assets/script/app/adventure/application/AdventureEvents';
import { TerritoryCellEvent, TerritoryViewEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import { StoreController } from '../assets/script/app/store/StoreController';
import { StoreEvent } from '../assets/script/app/store/StoreEvents';
import { CardLineupController } from '../assets/script/app/card/CardLineupController';
import { CardLineupOutput, CardLineupUiEvent } from '../assets/script/app/card/CardLineupEvents';
import { RoleController } from '../assets/script/app/role/RoleController';
import { RoleEvent, RoleIntent, RoleOutput } from '../assets/script/app/role/RoleEvents';
import { RoleSkinEvent } from '../assets/script/app/role/RoleSkinEvents';
import { NetRequestStatus } from '../assets/script/core/types/NetResult';
import { NetRequestStatus as RequestGuardStatus, toCount, toIdString } from '../assets/script/app/net/RequestGuard';
import { LeagueTabController } from '../assets/script/app/league/LeagueTabController';
import { LeagueTabEvent } from '../assets/script/app/league/LeagueTabEvents';
import { LeagueJoinController } from '../assets/script/app/league/LeagueJoinController';
import { LeagueJoinEvent } from '../assets/script/app/league/LeagueJoinEvents';
import { createControllerContext } from './helpers/controller-context';

const tick = () => new Promise(resolve => setImmediate(resolve));
const setRoleActive = (active: boolean) => EventMgr.instance.emit(RoleEvent.PageActiveChanged, active);

function fixture() {
    class StorePage { isValid = true; }
    class CardLineupPage {
        resources: IControllerResources | null = null;
        cachedPower: number | null = null;
        autoLoadDecks = true; fallbackLevel = 3;
        initialize(resources: IControllerResources, cachedPower: number | null) {
            this.resources = resources;
            this.cachedPower = cachedPower;
        }
    }
    class RolePage {
        enabledInHierarchy = false;
        renders = 0;
        async renderSnapshot() { this.renders++; }
        bindPort() {}
        selectBag() {} async showBag() {} async finishDecompose() {}
        /** 左侧导航功能锁（组合层读 `open` 表后灌进来），页面只负责落锁态。 */
        applyNavLocks() {}
    }
    class AdventurePage {
        appliedLocks: ReadonlyMap<string, { locked: boolean; tip: string }> | null = null;
        applyFeatureLocks(locks: ReadonlyMap<string, { locked: boolean; tip: string }>) {
            this.appliedLocks = locks;
        }
    }
    class LeagueTabPage {}
    class MainPage {}
    class MainTerritoryMap {}
    let purchases = 0, loads = 0, guideDisposes = 0;
    const destroyedViews: object[] = [];
    const pendingRoles: Array<(value: object) => void> = [];
    const removedCallers: object[] = [];
    const netEvents = new Map<string, Array<{ caller: object; handler: (...args: unknown[]) => void }>>();
    const storeCallers: object[] = [];
    const roleCallers: object[] = [];
    const contextRemovedCallers: object[] = [];
    const openedPopups: Array<{ kind: string; userData: unknown; closeCalls: number; open?: boolean }> = [];
    const pendingTips: Array<{
        resolve: (popup: { isPopupOpen: boolean; close(): void } | null) => void;
        onClose?: () => void;
    }> = [];
    const openWithScope = async (
        params: { scope?: ResourceScope } | undefined,
        factory: () => Promise<{ isPopupOpen?: boolean; close(): void } | null>,
    ) => {
        const scope = params?.scope;
        if (scope?.disposed) return null;
        const popup = await factory();
        if (!popup) return null;
        if (scope?.disposed) {
            popup.close();
            return null;
        }
        if (scope) {
            const rawClose = popup.close.bind(popup);
            let closed = false;
            let detach = () => {};
            popup.close = () => {
                if (closed) return;
                closed = true;
                detach();
                rawClose();
            };
            detach = scope.defer(() => {
                if (popup.isPopupOpen !== false) popup.close();
            });
        }
        return popup;
    };
    const popupStub = (kind: string) => ({
        open: (params?: { scope?: ResourceScope; userData?: unknown }) => openWithScope(params, async () => {
            const record = { kind, userData: params?.userData, closeCalls: 0 };
            openedPopups.push(record);
            await tick();
            return {
                close: () => {
                    record.closeCalls++;
                },
            };
        }),
    });
    const exports: Record<string, unknown> = {};
    const imports: Record<string, unknown> = {
        ControllerBase: { ControllerBase },
        ResourceScope: { ResourceScope },
        EventMgr: { EventMgr },
        NetResult: { NetRequestStatus },
        // MainPageComposition 的真实 import 走 `net/RequestGuard`（不是 `core/types/NetResult`），
        // 少这一个桩会让 `NetRequestStatus.Ok` / `toCount` 全是 undefined。
        RequestGuard: { NetRequestStatus: RequestGuardStatus, toCount, toIdString },
        TerritoryEvents: { TerritoryViewEvent, TerritoryCellEvent },
        StorePage: { StorePage }, CardLineupPage: { CardLineupPage }, RolePage: { RolePage },
        // 挑战页（组合层 mountAdventure）：桩类供 `getComponent(AdventurePage)` 与锁态断言使用。
        AdventureEvents: { AdventureEvent },
        AdventurePage: { AdventurePage },
        StaminaHarvestPage: { StaminaHarvestPage: popupStub('StaminaHarvestPage') },
        LeagueTabPage: { LeagueTabPage }, MainPage: { MainPage }, MainTerritoryMap: { MainTerritoryMap },
        StoreController: { StoreController }, CardLineupController: { CardLineupController },
        RoleController: { RoleController }, LeagueTabController: { LeagueTabController },
        LeagueJoinController: { LeagueJoinController },
        StoreEvents: { StoreEvent }, CardLineupEvents: { CardLineupUiEvent, CardLineupOutput },
        RoleEvents: { RoleEvent, RoleIntent, RoleOutput }, RoleSkinEvents: { RoleSkinEvent },
        LeagueTabEvents: { LeagueTabEvent }, LeagueJoinEvents: { LeagueJoinEvent },
        StoreActions: { storeAction: async (_k: unknown, _c: unknown, req?: { caller: object }) => { purchases++; if (req) storeCallers.push(req.caller); } },
        CardRepository: {
            cardRepository: {
                getCachedLineupPower: () => 171,
                loadArtConfig: async () => ({}),
                loadLineupSnapshot: () => null,
                loadLineup: async () => {
                    loads++;
                    return { catalog: [], heroLevels: new Map() };
                },
            },
        },
        LineupBoardPage: { LineupBoardPage: popupStub('LineupBoardPage') },
        CardUpgradePage: { CardUpgradePage: popupStub('CardUpgradePage') },
        MineUpgradePage: { MineUpgradePage: popupStub('MineUpgradePage') },
        MilitiaTalentPage: { MilitiaTalentPage: popupStub('MilitiaTalentPage') },
        EquipEvolvePage: { EquipEvolvePage: popupStub('EquipEvolvePage') },
        RoleEquipInfoPopup: { RoleEquipInfoPopup: popupStub('RoleEquipInfoPopup') },
        RoleGemInfoPopup: { RoleGemInfoPopup: popupStub('RoleGemInfoPopup') },
        RoleGongMingPopup: { RoleGongMingPopup: popupStub('RoleGongMingPopup') },
        RoleSkinPage: { RoleSkinPage: popupStub('RoleSkinPage') },
        RoleGemFilterPopup: { RoleGemFilterPopup: popupStub('RoleGemFilterPopup') },
        TowerPage: { TowerPage: popupStub('TowerPage') },
        TreasurePage: { TreasurePage: popupStub('TreasurePage') },
        LeagueCreatePage: { LeagueCreatePage: popupStub('LeagueCreatePage') },
        LeagueInfoPage: { LeagueInfoPage: popupStub('LeagueInfoPage') },
        CommonTips: {
            CommonTips: {
                open: (params: { scope?: ResourceScope; onClose?: () => void }) => openWithScope(
                    params,
                    () => new Promise(resolve => {
                        pendingTips.push({ resolve, onClose: params?.onClose });
                    }),
                ),
            },
        },
        RoleRepository: { roleRepository: {
            reset: () => undefined,
            load: () => new Promise(resolve => pendingRoles.push(resolve)),
            decomposeEquips: async (_ids: readonly string[], caller: object) => {
                roleCallers.push(caller);
                return { status: 'ok', removedIds: [], rewards: [] };
            },
        } },
        FW: { FW: { showTip() {}, ShowReward() {} } },
        // 角色页导航的功能锁会订阅关卡缓存（`CmdBattleLevel`），组合层在 mountRole 时就挂监听。
        CacheMgr: { CacheMgr: { instance: { setEventUpdate() {}, removeEventUpdate() {} } } },
        MainFeatureKeys: {
            ROLE_NAV_FEATURE_URL: {},
            FEATURE_URL: { Stamina: 'FeatureStamina' },
            ADVENTURE_CARD_FEATURE_URLS: ['FeatureStamina'],
            FEATURE_LOCKED_TIP: '功能暂未解锁',
        },
        FeatureUnlock: {
            findOpenRowByUrl: () => null,
            resolveFeatureLock: () => ({ locked: false, tip: '' }),
            // 提示里的「第 N 关」→「第 C-S 关」；桩原样返回，格式另有单测。
            formatStageLevelTip: (tip: string) => tip,
            isLevelPassedAnywhere: (level: number, main: (n: number) => boolean, territory: (id: number) => boolean) =>
                main(level) || territory(10000 + level),
        },
        // 关卡进度统一走 `featurePlayerState()`（主线 ∪ 领地存档）；桩只要形状一致即可。
        MainFeatureAccess: {
            // 章节-关卡换算表：桩返回 null 即「表没热」，提示保持原格式。
            featureLevelStageLookup: () => null,
            queryFeatureLocksSync: () => new Map([['FeatureStamina', { locked: false, tip: '' }]]),
            queryFeatureLockSync: () => ({ locked: false, tip: '' }),
            featurePlayerState: () => ({
                hasRole: false, roleLevel: 0, createdDays: 0, rechargeCount: 0, firstRechargeId: 0,
                firstRechargeNextExists: false, audit: false, guardExists: false, lotteryOpenIds: [],
                miningShow: false, dailyShareShow: false, osRankShow: false,
                isLevelPassed: () => false, isTerritoryLevelPassed: () => false, isTerritoryLevelActivated: () => false,
                isChapterCellUnlocked: () => false, isChapterCellPassed: () => false,
            }),
        },
        MainRoleRow: { readRoleRow: () => null },
        MainEntranceVisible: {
            EMPTY_ENTRANCE_PLAYER_STATE: {
                hasRole: false, roleLevel: 0, createdDays: 0, rechargeCount: 0, firstRechargeId: 0,
                firstRechargeNextExists: false, audit: false, guardExists: false, lotteryOpenIds: [],
                miningShow: false, dailyShareShow: false, osRankShow: false,
                isLevelPassed: () => false, isTerritoryLevelPassed: () => false, isTerritoryLevelActivated: () => false,
                isChapterCellUnlocked: () => false, isChapterCellPassed: () => false,
            },
            indexOpenRowsByRefId: () => new Map(),
            findBlockingEntranceCondition: () => undefined,
        },
        GameNet: {
            GameNet: {
                instance: {
                    addEvent(name: string, caller: object, handler: (...args: unknown[]) => void) {
                        const list = netEvents.get(name) ?? [];
                        list.push({ caller, handler });
                        netEvents.set(name, list);
                    },
                    removeCaller(caller: object) {
                        removedCallers.push(caller);
                        for (const [name, list] of netEvents) {
                            const kept = list.filter(entry => entry.caller !== caller);
                            if (kept.length > 0) netEvents.set(name, kept);
                            else netEvents.delete(name);
                        }
                    },
                },
            },
        },
        GuideComposition: { GuideComposition: class { dispose() { guideDisposes++; } } },
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bootstrap/main/MainPageComposition.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console, Promise, require: (path: string) => imports[path.split('/').pop()!] ?? {} });
    const Composition = exports.MainPageComposition as new (
        context: unknown, root: unknown, presented: () => void, requestOwner?: object,
    ) => ControllerBase & { start(): void };
    const bind = (view: object, requestOwner?: object, presented: () => void = () => {}) => new Composition(createControllerContext({
        callbackOwners: {
            addCallerCleanup: () => () => {},
            removeCallerListener: caller => contextRemovedCallers.push(caller),
        },
    }), {
        isValid: true,
        destroy: () => { destroyedViews.push(view); },
        getComponent: (type: new () => object) => view instanceof type ? view : null,
        getComponentInChildren: () => null,
    }, presented, requestOwner);
    const failAfterCard = (card: CardLineupPage) => new Composition(createControllerContext(), {
        getComponent: (type: unknown) => {
            if (type === CardLineupPage) return card;
            if (type === RolePage) throw new Error('invalid page binding');
            return null;
        },
    }, () => {});
    return {
        bind, failAfterCard, StorePage, CardLineupPage, RolePage, AdventurePage,
        pendingRoles, destroyedViews, removedCallers, contextRemovedCallers, storeCallers, roleCallers, openedPopups, pendingTips,
        emitNet(name: string, ...args: unknown[]): number {
            const list = [...(netEvents.get(name) ?? [])];
            for (const entry of list) entry.handler.call(entry.caller, ...args);
            return list.length;
        },
        get purchases() { return purchases; },
        get loads() { return loads; },
        get guideDisposes() { return guideDisposes; },
    };
}

test('composition starts only on explicit entry and leaves the borrowed page node to its creator', async () => {
    const f = fixture(), first = new f.StorePage(), second = new f.StorePage();
    const a = f.bind(first), b = f.bind(second);
    const buy = () => EventMgr.instance.emit(StoreEvent.Action, { kind: 'buyGoods', context: { section: 'goods', rowId: 1 } });
    try {
        buy(); assert.equal(f.purchases, 0);
        a.start(); a.start(); buy(); await tick();
        assert.equal(f.purchases, 1, 'explicit entry starts only the owning controller once');
        a.dispose(); a.dispose();
        assert.deepEqual(f.destroyedViews, [], '借用的页面节点由创建者销毁，组合层不重复 destroy');
        assert.equal(a.isDisposed, true); assert.equal(a.scope.disposed, true);
        buy(); await tick(); assert.equal(f.purchases, 1, 'disposed composition no longer handles store actions');
        b.start(); buy(); await tick(); assert.equal(f.purchases, 2);
    } finally { a.dispose(); b.dispose(); }
});

test('非领地首屏页启动后立即上报首屏就绪，不再等领地地图 Presented 兜底 8 秒', () => {
    const f = fixture();
    let presented = 0;
    const binding = f.bind(new f.AdventurePage(), undefined, () => { presented++; });
    try {
        binding.start();
        assert.equal(presented, 1, '排位赛返回挑战页没有领地地图，必须由页面组合层直接上报首屏就绪');
    } finally {
        binding.dispose();
    }
});

test('hero view receives only presentation resources and ready data after its render subscriber exists', async () => {
    const f = fixture(), page = new f.CardLineupPage(), binding = f.bind(page);
    let renders = 0;
    const listener = {};
    EventMgr.instance.on(CardLineupUiEvent.Render, () => { renders++; }, listener);
    try {
        assert.ok(page.resources); assert.equal(f.loads, 0);
        assert.equal(page.cachedPower, 171);
        binding.start(); await tick(); assert.equal(f.loads, 1); assert.equal(renders, 1);
        binding.dispose();
        assert.equal(page.resources.scope.disposed, true);
        EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: 'refresh' });
        await tick(); assert.equal(f.loads, 1);
    } finally { EventMgr.instance.offTarget(listener); binding.dispose(); }
});

test('role disable and destruction cancel late data while a later enable can refresh', async () => {
    const f = fixture(), page = new f.RolePage(), binding = f.bind(page);
    try {
        page.enabledInHierarchy = true;
        binding.start();
        binding.start();
        assert.equal(f.pendingRoles.length, 1, 'entry applies the role page activation once after mount');
        EventMgr.instance.emit(RoleEvent.Intent, { kind: 'decompose', ids: ['11'] });
        await tick();
        assert.equal(f.roleCallers.length, 1);
        assert.equal(f.roleCallers[0] instanceof RoleController, true, 'RoleController 自身充当网络请求 caller');
        setRoleActive(false);
        assert.equal(f.contextRemovedCallers.includes(f.roleCallers[0]), true, '页签失活取消 RoleController 自身请求归属');
        f.pendingRoles.shift()({}); await tick(); assert.equal(page.renders, 0);
        setRoleActive(true); f.pendingRoles.shift()({}); await tick(); assert.equal(page.renders, 1);
        setRoleActive(true); binding.dispose(); f.pendingRoles.shift()({});
        await tick(); assert.equal(page.renders, 1); assert.equal(binding.isDisposed, true);
        assert.equal(f.removedCallers.includes(page), false, 'RolePage 视图不再充当网络请求 caller');
        // 组合层自己登记了 `GameNet.removeCaller(this)`（退出时必须解除归属），所以这里不是 0 条；
        // 断言的重点是「不被移除的是 RoleController」——它由 `ControllerBase` 统一摘，不重复调。
        assert.equal(f.removedCallers.includes(f.roleCallers[0] as unknown as object), false,
            '不冗余对 RoleController 调用 GameNet.removeCaller');
        assert.equal(f.contextRemovedCallers.filter(caller => caller === f.roleCallers[0]).length, 2, '失活与销毁均由基类移除 RoleController caller');
    } finally { binding.dispose(); }
});

test('防御塔激活广播刷新角色页快照并更新角色页防御塔入口门槛', async () => {
    const f = fixture(), page = new f.RolePage(), binding = f.bind(page);
    const roleHasTower = () => (binding as unknown as { roleHasTower: boolean }).roleHasTower;
    try {
        page.enabledInHierarchy = true;
        binding.start();
        assert.equal(f.pendingRoles.length, 1);
        f.pendingRoles.shift()({ towers: [{ id: 69001, level: 0, curQuality: 0, battle: 0 }] });
        await tick();
        assert.equal(page.renders, 1);
        assert.equal(roleHasTower(), false);

        assert.equal(f.emitNet('CmdTowerDefenceActiveBroMsg', {}), 1);
        assert.equal(f.pendingRoles.length, 1, '广播后角色页可见时重新拉取角色快照');
        f.pendingRoles.shift()({ towers: [{ id: 69001, level: 1, curQuality: 1, battle: 0 }] });
        await tick();
        assert.equal(page.renders, 2);
        assert.equal(roleHasTower(), true, '刷新后的防御塔快照解除主城入口门槛');
    } finally {
        binding.dispose();
    }
});

test('角色皮肤入口打开受角色页作用域管理的皮肤界面', async () => {
    const f = fixture(), page = new f.RolePage(), binding = f.bind(page);
    try {
        page.enabledInHierarchy = true;
        binding.start();
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Nav, navId: 1 });
        await tick();
        assert.deepEqual(f.openedPopups.map(popup => popup.kind), ['RoleSkinPage']);
        binding.dispose();
        assert.equal(f.openedPopups[0].closeCalls, 1);
        f.pendingRoles.shift()({});
        await tick();
    } finally { binding.dispose(); }
});

test('角色宝石部位筛选输出打开受角色页作用域管理的筛选弹窗', async () => {
    const f = fixture(), page = new f.RolePage(), binding = f.bind(page);
    try {
        page.enabledInHierarchy = true;
        binding.start();
        const filters = [{ id: 0, name: '全部' }, { id: 401111, name: '头盔' }];
        EventMgr.instance.emit(RoleEvent.Output, { kind: RoleOutput.OpenGemFilter, filters, selectedId: 401111 });
        await tick();
        assert.deepEqual(f.openedPopups.map(popup => popup.kind), ['RoleGemFilterPopup']);
        assert.deepEqual(JSON.parse(JSON.stringify(f.openedPopups[0].userData)), { filters, selectedId: 401111 });
        binding.dispose();
        assert.equal(f.openedPopups[0].closeCalls, 1);
    } finally { binding.dispose(); }
});

test('composition construction failure releases already injected resources before entry', async () => {
    const f = fixture(), page = new f.CardLineupPage();
    assert.throws(() => f.failAfterCard(page), /invalid page binding/);
    assert.ok(page.resources);
    assert.equal(page.resources.scope.disposed, true);
    await tick();
    assert.equal(f.loads, 0, 'failed construction never starts the controller');
});

test('scoped popups close when resolved after disposal and dispose is idempotent', async () => {
    const f = fixture(), page = new f.CardLineupPage(), binding = f.bind(page);
    try {
        binding.start();
        EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: 'openUpgrade', card: { id: 'c1' }, level: 1 });
        await tick();
        EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: 'edit' });
        assert.equal(f.openedPopups.length, 2);
        binding.dispose();
        binding.dispose();
        assert.equal(f.openedPopups[0].closeCalls, 1, '已挂载弹窗随作用域同步关闭');
        await tick();
        assert.equal(f.openedPopups[1].closeCalls, 1, '组合已释放时关闭迟到弹窗');
    } finally {
        binding.dispose();
    }
});

test('store controller cleans up fallback caller when requestOwner is omitted', async () => {
    const f = fixture();
    const hostOwner = {};
    const storeWithoutOwner = new f.StorePage();
    const storeWithOwner = new f.StorePage();
    const a = f.bind(storeWithoutOwner);
    a.start();
    EventMgr.instance.emit(StoreEvent.Action, { kind: 'buyGoods', context: { section: 'goods', rowId: 1 } });
    await tick();
    a.dispose();
    const b = f.bind(storeWithOwner, hostOwner);
    b.start();
    EventMgr.instance.emit(StoreEvent.Action, { kind: 'buyGoods', context: { section: 'goods', rowId: 2 } });
    await tick();
    assert.equal(f.storeCallers.length, 2);
    const [withoutOwnerCaller, withOwnerCaller] = f.storeCallers;
    assert.equal(withOwnerCaller, hostOwner, '已传 requestOwner 时请求归属外层宿主');
    assert.notEqual(withoutOwnerCaller, storeWithoutOwner, 'StorePage 视图不充当网络 caller');
    assert.equal(f.contextRemovedCallers.includes(withoutOwnerCaller), true, '未传 requestOwner 时由 StoreController 自动释放自身 caller');
    b.dispose();
    assert.equal(f.removedCallers.length, 0, '不冗余对 StoreController 重复调用 GameNet.removeCaller');
});

test('role popups no longer receive callback closures and role gem dialog cancel is idempotent', async () => {
    const f = fixture(), role = new f.RolePage(), binding = f.bind(role);
    try {
        binding.start();
        EventMgr.instance.emit(RoleEvent.Intent, { kind: 'equipPart', partId: 3 });
        assert.equal(f.openedPopups.length, 1);
        assert.equal(f.openedPopups[0].kind, 'RoleEquipInfoPopup');
        const userData = f.openedPopups[0].userData as { partId: number; bagUniqueId: unknown; port?: unknown };
        assert.equal(userData.partId, 3);
        assert.equal(userData.bagUniqueId, undefined);
        assert.ok(userData.port, '弹窗必须注入组合层端口，不再直读仓库');
        const dialog = (binding as unknown as {
            createRoleGemDialog(): { open(d: object): Promise<string | null>; cancel(): void };
        }).createRoleGemDialog();
        let closedOnLateOpen = 0;
        const promise = dialog.open({ title: 'T', content: 'C', sureText: 'OK' });
        dialog.cancel();
        dialog.cancel();
        f.pendingTips[0].resolve({ isPopupOpen: true, close: () => { closedOnLateOpen++; f.pendingTips[0].onClose?.(); } });
        const res = await promise;
        await tick();
        assert.equal(closedOnLateOpen, 1, '取消后迟到的 CommonTips 应被关闭');
        assert.equal(res, null);
    } finally {
        binding.dispose();
    }
});

test('挑战页组合层直接消费不带 this 的入口事件，释放后不再响应', async () => {
    const f = fixture(), page = new f.AdventurePage(), binding = f.bind(page);
    try {
        binding.start();
        assert.equal(page.appliedLocks?.get('FeatureStamina')?.locked, false);
        EventMgr.instance.emit(AdventureEvent.SelectEntry, 'FeatureStamina');
        await tick();
        assert.equal(f.openedPopups.length, 1);
        assert.equal(f.openedPopups[0].kind, 'StaminaHarvestPage');
        binding.dispose();
        EventMgr.instance.emit(AdventureEvent.SelectEntry, 'FeatureStamina');
        await tick();
        assert.equal(f.openedPopups.length, 1, '释放后不再响应挑战入口事件');
    } finally {
        binding.dispose();
    }
});

test('保活的领地组合与其他页签组合共存时，各自只响应本页签事件，不串台报错', async () => {
    const f = fixture();
    const territoryRoot = {
        getComponent: () => null,
        getComponentInChildren: () => null,
    };
    const territoryBinding = f.bind(territoryRoot);
    const role = new f.RolePage();
    role.enabledInHierarchy = true;
    const roleBinding = f.bind(role);
    const card = new f.CardLineupPage();
    const cardBinding = f.bind(card);
    try {
        territoryBinding.start();
        roleBinding.start();
        cardBinding.start();
        f.pendingRoles[0]({});
        await tick();
        assert.equal(role.renders, 1, '角色页正常渲染一次，保活的领地组合不得接管 RoleEvent.Output 报错');

        EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: 'openUpgrade', card: { id: 'c1' }, level: 1 });
        await tick();
        assert.equal(f.openedPopups.length, 1, '仅卡牌页组合响应 CardLineupUiEvent.Output，领地组合不重复开窗');
    } finally {
        cardBinding.dispose();
        roleBinding.dispose();
        territoryBinding.dispose();
    }
});
