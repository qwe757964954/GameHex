import { ZC_BATTLE_EVENTS } from '../assets/script/app/zcds/application/ZCBattleEvents';
import { buildZCVisualResourcePlan } from '../assets/script/app/zcds/model/ZCVisualResourcePlan';
import { loadBattleComposition } from './helpers/battle-composition';
import { loadMatchIcons } from './helpers/sprite-frame-cache';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { loadMatchingController } from './helpers/matching-controller';
import * as MatchTypes from '../assets/script/app/matching/MatchTypes';
import { GameRoute } from '../assets/script/core/runtime/GameRoute';
import * as ZCRankBoard from '../assets/script/app/zcds/model/ZCRankBoard';
import * as TableNames from '../assets/script/core/config/TableNames';
import { MatchingModel } from '../assets/script/app/matching/MatchingModel';
import { componentControllerModule } from './helpers/controller-context';
import * as resourcePlan from '../assets/script/app/zcds/model/ZCGameResourcePlan';
import { computeSpawnSelectionWeight } from '../assets/script/app/zcds/model/ZCCombatDefaults';
﻿import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import { AssetPriority } from '../assets/script/core/asset/AssetService';
import * as ArtPaths from '../assets/script/app/ArtPaths';
import * as HeadArtModel from '../assets/script/app/HeadArtModel';
import * as BattleStartModel from '../assets/script/app/battle/BattleStartModel';
import type { ZCBattleStart, ZCBattleUnit } from '../assets/script/app/battle/BattleStartModel';
import * as PvpInfoModel from '../assets/script/app/battle/PvpInfoModel';
import { ZCBattleController } from '../assets/script/app/zcds/application/ZCBattleController';
import { createControllerContext } from './helpers/controller-context';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import type { IZCGamePreparedResources } from '../assets/script/app/zcds/application/ZCGamePreparedResources';

function deferred<T>() {
    let resolve!: (value: T) => void, reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
/**
 * 沙箱里的「本机角色 id」。必须与用例里构造的我方单元 `roleId` 一致 ——
 * `ProcedureMatching` 用它（`splitBattleUnits(units, roleId)`）从回包里认出自己那一只。
 */
const SELF_ROLE_ID = '10001';
/**
 * 沙箱里的「本机头像 id」。取 `head` 表里真有的 70002（凯尔萨斯）——
 * 与其绑定的 `icon.json` 条目是 `ui://图标/icon_hero_head_40010`。
 */
const SELF_AVATAR_ID = '70002';
const prepared = {
    hudPrefab: { name: 'hud' },
    baseMatchConfig: { map: {}, enemyDeck: [], units: [] },
} as unknown as IZCGamePreparedResources;
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

test('后台准备失败保留原始错误并立即释放单局 scope', async () => {
    let released = 0;
    const pending = deferred<IZCGamePreparedResources>();
    const session = new ZCBattleController(createControllerContext(), {
        prepare: resources => {
            resources.scope.defer(() => released++);
            return pending.promise;
        },
        buildEntry: () => { throw new Error('not mounting'); }, resolvePveResult() {},
    }, { owner: new ResourceScope('matching') });
    const ready = session.ready;
    pending.reject(new Error('missing battle asset')); await flush();
    assert.equal(released, 1);
    await assert.rejects(ready, /missing battle asset/);
});

test('服务端拒绝宝箱开战时结束匹配回主城，不加载或进入本地战斗', async () => {
    const h = procedures();
    h.setServerBattleStart(null);
    await h.matching.onPreload(undefined, { resources: new ResourceScope('rejected-matching'), cancelled: false });
    h.matching.onEnter({ battleType: 1002, battleParams: ['2'] });
    const ready = await h.options[0].awaitReady();
    await flush();
    assert.equal(ready, false, '匹配视图必须知道服务端未确认，不能显示匹配成功');
    assert.equal(h.loads.length, 0, '失败回包不能启动本地地图和模型预加载');
    assert.equal(h.navigations.length, 1);
    assert.equal(h.navigations[0].route, 'main');
    h.advanceMatchClock();
    assert.equal(h.navigations.filter(n => n.route === 'battle').length, 0, '后续流程帧不能放行');
    h.matching.onLeave();
});

test('开战失败后重新匹配，新回包可正常进入', async () => {
    const h = procedures();
    h.setServerBattleStart(null);
    const enter = async () => {
        await h.matching.onPreload(undefined, { resources: new ResourceScope('retry'), cancelled: false });
        h.matching.onEnter();
        return h.options.at(-1).awaitReady();
    };
    assert.equal(await enter(), false);
    await flush();
    h.matching.onLeave();
    h.setServerBattleStart({ battleId: 'retry-success', seed: '123', version: '1.0.1',
        units: [battleUnit(1, '我方', 111, SELF_ROLE_ID), battleUnit(2, '对手', 222, '20002')] });
    assert.equal(await enter(), true);
    assert.equal(h.navigations.length, 1);
    h.advanceMatchClock();
    assert.equal(h.navigations[1].route, 'battle');
    assert.equal(h.navigations[1].params.battle.battleId, 'retry-success');
    h.matching.onLeave();
    h.loads[0].resolve(prepared);
    await flush();
});

test('换轮后旧开战回包晚到，新匹配只渲染本轮结果', async () => {
    const h = procedures();
    const previous = deferred<ZCBattleStart | null>();
    h.holdNextBattle(previous.promise);
    const enter = async () => {
        await h.matching.onPreload(undefined, { resources: new ResourceScope('matching'), cancelled: false });
        h.matching.onEnter();
    };
    await enter();
    h.matching.onLeave();
    await enter();
    await h.options[1].awaitReady();
    const state = h.options[1].state;
    previous.resolve(null);
    await flush();
    assert.equal(h.options[1].state, state);
    assert.equal(h.navigations.length, 0);
    h.advanceMatchClock();
    assert.equal(h.navigations[0]?.params.battle.battleId, 'confirmed-battle');
    h.matching.onLeave();
    h.loads[0].resolve(prepared);
    await flush();
});

function procedures(loadTips: () => Promise<readonly string[]> = async () => []) {
    const loads: Array<ReturnType<typeof deferred<IZCGamePreparedResources>>> = [];
    const scopes: ResourceScope[] = [];
    const options: any[] = [];
    /** 匹配过程中 `page.updateMine()` 收到的我方数据（服务端回包到达后刷新用）。 */
    const mineUpdates: any[] = [];
    const navigations: any[] = [];
    const tips: string[] = [];
    /** 图标加载器收到的每次请求（`{name, root}`），用来断言预取范围。 */
    const iconRequests: string[] = [];
    let identityReads = 0;
    let released = 0, destroyed = 0, staged: any;
    /** 对局组件实例收到的单局 entry，用来验证 seed 随实例数据交接。 */
    let stagedSeed: string | null | undefined;
    // 「开始游戏」服务端的替身：`serverResponse` 是服务端**会**回什么，
    // `lastResult` 是客户端缓存（`startBattle` 成功后写入、`clearLastBattleStart` 清空），
    // 与 `BattleStartService` 的真实语义对齐 —— 否则 onEnter 里那次 clear 会把准备的数据一起抹掉。
    let serverResponse: ZCBattleStart | null = {
        battleId: 'confirmed-battle', seed: '1', version: '1.0.1',
        units: [battleUnit(1, '我方', 111, SELF_ROLE_ID), battleUnit(2, '对手', 222, '20002')],
    };
    let nextBattleResponse: Promise<ZCBattleStart | null> | null = null;
    let battleListener: object | null = null;
    let cancelBattleRequest: (() => void) | null = null;
    let lastResult: ZCBattleStart | null = null;
    /** `CmdPvpInfoReqMsg` 的替身响应（默认 `null` = 拿不到，界面保留本地占位）。 */
    let pvpInfoResponse: PvpInfoModel.ZCPvpInfo | null = null;
    class Loader {
        prepare(scope?: ResourceScope) {
            if (scope) { scopes.push(scope); scope.defer(() => released++); }
            const pending = deferred<IZCGamePreparedResources>(); loads.push(pending); return pending.promise;
        }
    }
    /**
     * 匹配界面组件的替身。**必须是同一个对象**：`updateMine` 要在 `onEnter` 之后
     * 由 `battleStartTask.then()` 异步调用，每次 `getComponent` 都新建对象就抓不到。
     */
    const bus = EventMgr.instance;
    let currentRound: any;
    let battleTask: Promise<ZCBattleStart | null> = Promise.resolve(null);
    const page = {
        isValid: true,
        initialize() {
            currentRound = { mine: null, state: null,
                awaitReady: async () => { const value = await battleTask; await flush(); return value !== null; },
                pickOpponents: () => currentRound.state?.opponents ?? [],
            };
            const round = currentRound;
            round.pickOpponents = () => round.state?.opponents ?? [];
            options.push(round);
        },
        render(state: any) {
            if (currentRound.mine === null) currentRound.mine = state.mine;
            else mineUpdates.push(state.mine);
            currentRound.state = state;
        },
    };
    class Base {
        assets = { load: async (path: string, Type: new () => object) => {
            if (path.endsWith('/spriteFrame')) iconRequests.push(path);
            return new Type();
        } };
        sessionAssets = {};
        configs = { getTable: async () => [] };
        scope: ResourceScope | null = null;
        host = { addComponent: () => ({
            initialize: (entry: any) => { staged = entry; stagedSeed = entry.battleSeed; },
            dispose() {},
        }) };
        log() {} error() {}
        navigate(route: string, params: unknown) { navigations.push({ route, params }); }
        releaseResourceScope() { this.scope?.dispose(); this.scope = null; }
        _adoptResourceScope(scope: ResourceScope) { this.scope = scope; }
        onDestroy() { this.releaseResourceScope(); }
    }
    const dependencies: Record<string, unknown> = {
        '../../framework/event/EventMgr': { EventMgr: { instance: bus } },
        '../../framework/FW': { FW: { showTip: (message: string) => tips.push(message) } },
        '../model/ZCGameResourcePlan': resourcePlan,
        '../model/ZCVisualResourcePlan': { buildZCVisualResourcePlan },
        cc: { Prefab: class {}, Node: class {}, SpriteFrame: class {}, Vec3: { ZERO: {} }, director: { getDeltaTime: () => 1 / 60 }, view: { getVisibleSize: () => ({ width: 750, height: 1334 }) }, instantiate: () => ({ isValid: true, setParent() {}, setPosition() {}, getComponent: () => page, destroy: () => destroyed++ }) },
        '../../core/runtime/GameRoute': { GameRoute: { Battle: 'battle', Main: 'main' } },
        '../../framework/procedure/ProcedureBase': { ProcedureBase: Base },
        // 用真模块（ArtPaths 不 import cc，Node 里能直接读），免得根目录改名后这里静默变 undefined
        '../ArtPaths': ArtPaths,
        // 用真模块（HeadArtModel 只依赖零引擎的 RequestGuard + ArtPaths）——
        // 「img 经 head+icon 两层变成资源名」「写头像必须连根目录一起写」「解不出就不调加载器」
        // 这几条口径不该在沙箱里被替身糊掉；`onPreload` 的预取也因此走的是真路径
        // （`preloadHeadByIds` → `loader(name, HEAD_ART_ROOT)`），断言才有意义。
        '../HeadArtModel': HeadArtModel,
        // 用真模块（BattleStartModel 只依赖零引擎的 RequestGuard，Node 里能直接读）——
        // 「服务端单元 → 界面数据」的口径不该在这里被替身糊掉。
        '../battle/BattleStartModel': BattleStartModel,
        // 服务层经 GameNet 拉进 cc，Node 里 import 就炸，只能替身；替身必须保住两个语义：
        // `requestBattleStart` 等回包之后才写缓存、`clearLastBattleStart` 只清缓存。
        // 前者不能写成同步 —— 否则 `pickOpponents` 不等也能拿到数据，
        // "选人前必须先 await 一次"这条约束就验不出来了。
        '../battle/BattleStartService': {
            requestBattleStart: () => {
                let cancelled = false;
                const response = nextBattleResponse ?? Promise.resolve(serverResponse);
                nextBattleResponse = null;
                const result = response.then(battle => {
                    if (cancelled) return null;
                    lastResult = battle;
                    bus.emit(BattleStartModel.BATTLE_START_SETTLED, battle);
                    return battle;
                });
                battleTask = result;
                const request = Object.assign(result, { cancel() { cancelled = true; } });
                cancelBattleRequest = request.cancel;
                return request;
            },
            getLastBattleStart: () => lastResult,
            clearLastBattleStart: () => { lastResult = null; },
        },
        '../matching/MatchIcons': loadMatchIcons(),
        // PVP 玩法信息（我方段位/积分）：替身保住两条契约 —— ①拿不到返回 `null`（调用方保留本地值，
        // 不能抛）；②**永远是异步的**（真实现要过 socket，同步返回会让"到达即刷新"变成永真）。
        '../battle/PvpInfoService': {
            fetchPvpInfo: () => Promise.resolve().then(() => pvpInfoResponse),
            // 上一局的缓存（"打完一局加减分后不闪空"用的）。这里给 `null` = 从没缓存过，
            // 与接入缓存之前的行为逐位一致 —— 用例验的是 `fetchPvpInfo` 那条真链路。
            getLastPvpInfo: () => null,
            clearLastPvpInfo: () => { /* 缓存清空，用例不关心 */ },
        },
        // 用真模块（PvpInfoModel 只依赖零引擎的 RequestGuard，Node 里能直接读）——
        // 「服务端 grade 变成段位名、score 为 0 时保留原值」这条口径不该在沙箱里被替身糊掉。
        '../battle/PvpInfoModel': PvpInfoModel,
        '../matching/MatchingPage': { MatchingPage: class {} },
        // 段位/神器/头像「id → 显示值」：用**真** buildMatchProfileLookup（纯函数）配四张迷你表
        // —— 「服务端 gradeId 变成段位名」「img 经 head+icon 两层变成资源名」这两条口径
        // 不该在沙箱里被替身糊成空串。
        '../matching/MatchProfileConfig': {
            loadMatchProfileLookup: async () => BattleStartModel.buildMatchProfileLookup(
                [{ gradeId: 1001, gradeName: '菜鸟护卫Ⅰ' }],
                [{ artifactId: 69001, name: '希瓦的守护' }],
                [{ resId: Number(SELF_AVATAR_ID), icon: '图标_头像_凯尔萨斯' }],
                [{ key: '图标_头像_凯尔萨斯', path: 'ui://图标/icon_hero_head_40010' }],
            ),
        },
        // 本机身份：替身给出固定的 roleId / 昵称 / 头像 id（真实现读 `CmdRole` 缓存，属引擎侧）。
        // `buildSelfPlayerData` 的替身必须**复刻真实现的口径**：昵称与头像各自独立覆盖，
        // 头像要经共用的解析器（`lookup.headArt`）与共用的写入函数（`applyHeadArt`）才换成
        // 资源名 —— 这样才验得出 `ProcedureMatching` 有没有把 `profileLookup` 传进来
        // （不传 → `avatar` 恒空 → 断言必红）。
        '../matching/MatchSelfProfile': {
            readSelfIdentity: () => {
                identityReads++;
                return { roleId: SELF_ROLE_ID, name: '本机昵称', avatarId: SELF_AVATAR_ID };
            },
            loadSelfPower: async () => 527,
            buildSelfPlayerData: (identity: { name?: string; avatarId?: string } | null, lookup?: any, power?: number) => {
                const data: any = {
                    name: identity && identity.name ? identity.name : '本地占位',
                    avatarIcon: 'img_people',
                    power: power && power > 0 ? power : 1,
                    rank: '本地段位',
                    trophy: 1,
                    artifactName: '本地神器',
                    artifactIcon: 'icon_faqi',
                    stats: [],
                };
                if (identity) HeadArtModel.applyHeadArt(data, identity.avatarId ?? '', lookup?.headArt);
                return data;
            },
        },
        '../matching/MatchTipsConfig': { loadMatchTips: loadTips },
        // `ProcedureMatching` 会直接读神器/CmdRole 推送缓存（r268 起），两处都有 try/catch 兜着，
        // 但**模块本身**必须在白名单里 —— 缺了会在沙箱 require 阶段就 `Unexpected dependency`
        // 抛掉，整个文件的所有用例一起红（这正是"新增 import 不补依赖"那个坑）。
        // 返回空表即可：那两处只用于日志与"没推送就留空占位"。
        '../cache/CacheMgr': { CacheMgr: { instance: { getTlCmdArtifact: () => [], getTlCmdRole: () => [] } } },
        '../../framework/procedure/ProcedureManager': { ProcedureManager: { instance: null, navigate: (route: string, params: unknown) => navigations.push({ route, params }), onSwitchSettled: () => () => undefined } },
        '../zcds/ZCGame': { MAP_DIRECTORY: 'config/maps', ZCGame: class ZCGame {} },
        '../zcds/application/ZCGameLoader': { ZCGameLoader: Loader },
        '../../framework/controller/ComponentController': componentControllerModule(),
        '../zcds/application/ZCClientCombatConfig': { buildZCClientCombatConfig: (config: unknown) => ({ config, skipped: [] }) },
        '../zcds/model/ZCMatchConfig': { captureZCMatchConfig: (config: unknown) => config ?? { map: {}, enemyDeck: [] } },
        '../zcds/model/ZCRankBoard': ZCRankBoard,
        '../territory/application/TerritorySaveStoreAdapter': { createTerritorySaveStore: () => ({ resolveBattle() {} }) },
        // 领地过场云层（`MatchingComposition` 在 `pve` 分支里用）：本文件只验"匹配/战斗资源
        // 所有权"这条线，云层给一个记账用的替身即可 —— 但**必须在白名单里**，否则整个文件的
        // 用例会因为 `Unexpected composition dependency` 一起红。
        '../territory/view/TerritoryBattleIntro': { TERRITORY_BATTLE_INTRO_READY_MAX_SECONDS: 12 },
        '../territory/view/TerritoryBattleCover': {
            TerritoryBattleCover: class {
                layerNode: unknown = null;
                count = 0;
                size = { width: 0, height: 0 };
                frameStep = -1;
                constructor(_host: unknown, _frames: readonly unknown[], _prefabs?: unknown) {}
                build() { return false; }
                setBaseStep() {}
                apply() {}
                step() {}
                clear() {}
                destroy() {}
                dispose() {}
            },
        },
        // 云层的跨流程宿主（"先切战场、再散云"那条路的接管者）。同上：只需在白名单里。
        '../territory/view/TerritoryBattleCoverOverlay': {
            TerritoryBattleCoverOverlay: class {
                static create() { return null; }
                arm() {}
                get covering() { return false; }
            },
        },
        '../territory/application/TerritorySaveStoreAdapter': { createTerritorySaveStore: () => ({ resolveBattle() {} }) },
        // 本局几个人（2/3/4）：`MatchingComposition.mount` 用它决定信息条条数。
        // 这里给真实现（纯函数 + 一个可能为 null 的本地覆盖），不装假数据。
        '../matching/MatchSlots': {
            resolveMatchSeats: (entry: unknown, local: unknown) => {
                const pick = (value: unknown) => (value === 2 || value === 3 || value === 4 ? value : null);
                const a = pick(entry), b = pick(local);
                if (a !== null && b !== null) return Math.max(a, b);
                return a ?? b ?? null;
            },
        },
        '../zcds/model/ZCMapConfig': { getZCLocalPlayerCountOverride: () => null },
        // require 归一化会把 ../../zcds/... 改写成 ../zcds/...，依赖表必须登记归一化后的键。
        '../zcds/application/ZCPlayerCountOverride': { getZCLocalPlayerCountOverride: () => null },
    };
    dependencies['../bootstrap/battle/BattleComposition'] = loadBattleComposition(dependencies);
    const MatchingController = loadMatchingController({ ...dependencies,
        '../net/GameNet': { GameNet: { instance: {
            addEvent(event: string, caller: object, handler: (battle: ZCBattleStart | null) => void) {
                currentRound.owner = caller;
                battleListener = caller;
                bus.on(event, handler, caller);
            },
            removeCaller(caller: object) {
                bus.offTarget(caller);
                if (battleListener !== caller) return;
                battleListener = null;
                cancelBattleRequest?.();
                cancelBattleRequest = null;
            },
        } } },
    });
    const compositionExports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bootstrap/matching/MatchingComposition.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports: compositionExports, console: { error() {}, warn() {} }, require(name: string) {
        if (name.endsWith('/ControllerBase')) return { ControllerBase };
        if (name.endsWith('/EventMgr')) return { EventMgr: { instance: bus } };
        if (name.endsWith('/MatchingController')) return { MatchingController };
        if (name.endsWith('/MatchingModel')) return { MatchingModel };
        if (name.endsWith('/MatchTypes')) return MatchTypes;
        if (name.endsWith('/GameRoute')) return { GameRoute };
        const normalized = name.startsWith('../../../framework/') ? name.replace('../../../framework/', '../../framework/')
            : name.startsWith('../../') ? name.replace('../../', '../') : name;
        if (!(normalized in dependencies)) throw new Error(`Unexpected composition dependency: ${name}`);
        return dependencies[normalized];
    } });
    dependencies['../bootstrap/matching/MatchingComposition'] = compositionExports;
    const load = (name: string) => {
        const context = { exports: {} as any, require: (name: string) => {
            if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
            return dependencies[name];
        } };
        const code = ts.transpileModule(readFileSync(`assets/script/app/procedure/${name}.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
        runInNewContext(code, context); return new context.exports[name]();
    };
    const matching = load('ProcedureMatching');
    return { matching, battle: load('ProcedureGame'), loads, scopes, options, mineUpdates, navigations, iconRequests, tips,
        advanceMatchClock() {
            matching.onUpdate(3);
            matching.onUpdate(1.4);
        },
        setServerBattleStart(value: ZCBattleStart | null) { serverResponse = value; },
        holdNextBattle(response: Promise<ZCBattleStart | null>) { nextBattleResponse = response; },
        setPvpInfo(value: PvpInfoModel.ZCPvpInfo | null) { pvpInfoResponse = value; },
        get lastBattleStart() { return lastResult; }, get identityReads() { return identityReads; },
        get released() { return released; }, get destroyed() { return destroyed; }, get staged() { return staged; },
        get stagedSeed() { return stagedSeed; } };
}

test('匹配开始即加载，对局等待同一 Promise，界面退出后战斗引用保持有效', async () => {
    const fixture = procedures();
    const matchingScope = new ResourceScope('matching');
    await fixture.matching.onPreload(undefined, { resources: matchingScope, cancelled: false });
    assert.equal(fixture.loads.length, 0, '匹配界面预加载期间不提前阻塞加载战斗资源');
    // 本机头像必须在预加载阶段就取好：否则进界面第一帧画的是 prefab 里的占位图
    // `img_people`，`resources.load` 回来（真机实测 ~0.4s）才跳成真头像 —— 眼见的"头像闪一下"。
    assert.ok(
        fixture.iconRequests.includes(ArtPaths.spriteFramePath(ArtPaths.HEAD_ART_ROOT, 'icon_hero_head_40010')),
        'onPreload 必须预取本机头像（名字经 head+icon 解出、根目录 image/icon/head）',
    );
    fixture.matching._adoptResourceScope(matchingScope);
    fixture.matching.onEnter({ battleType: BattleStartModel.ZC_BATTLE_TYPE_CHAPTER, battleParams: ['2'] });
    assert.throws(() => fixture.matching.onEnter(), /MatchingRoot 没有可挂载的预加载资源/);
    assert.equal(fixture.identityReads, 1, '头像预热和匹配模型使用同一份本机身份');
    assert.equal(fixture.options.length, 1);
    await flush();
    assert.equal(fixture.loads.length, 1);
    fixture.advanceMatchClock();
    const params = fixture.navigations[0].params;
    assert.equal(params.opponent.name, '对手');
    assert.equal(params.battleType, BattleStartModel.ZC_BATTLE_TYPE_CHAPTER);
    const scope = new ResourceScope('battle');
    let done = false;
    const ready = fixture.battle.onPreload(params, { resources: scope, cancelled: false }).then(() => { done = true; });
    await flush(); assert.equal(done, false); assert.equal(fixture.destroyed, 0);
    fixture.loads[0].resolve(prepared); await ready;
    assert.equal(fixture.loads.length, 1, '切到对局时不能重新加载');
    fixture.matching.onLeave(); assert.equal(fixture.destroyed, 1); assert.equal(fixture.released, 0);
    fixture.battle._adoptResourceScope(scope); fixture.battle.onEnter();
    assert.equal(fixture.staged.resources, await params.session.ready);
    assert.equal(fixture.staged.battleType, BattleStartModel.ZC_BATTLE_TYPE_CHAPTER);
    fixture.battle.onLeave(); assert.equal(fixture.released, 1);
});

test('等待战斗资源期间取消导航，流程立即释放未移交资源且匹配离开幂等', async () => {
    const tips = deferred<readonly string[]>();
    const fixture = procedures(() => tips.promise);
    const matchingContext = { resources: new ResourceScope('cancelled-matching'), cancelled: false };
    const pendingMatching = fixture.matching.onPreload(undefined, matchingContext);
    await flush();
    matchingContext.cancelled = true;
    matchingContext.resources.dispose();
    fixture.matching.onPreloadCancelled();
    tips.resolve([]);
    await pendingMatching;
    assert.equal(fixture.identityReads, 0, '配表阶段取消后不读取身份');
    assert.deepEqual(fixture.iconRequests, [], '配表阶段取消后不再预热头像');
    assert.throws(() => fixture.matching.onEnter(), /匹配流程尚未预加载/);

    await fixture.matching.onPreload(undefined, { resources: new ResourceScope('matching'), cancelled: false });
    fixture.matching.onEnter();
    await fixture.options[0].awaitReady();
    fixture.advanceMatchClock();
    await flush();
    const context = { resources: new ResourceScope('battle'), cancelled: false };
    const ready = fixture.battle.onPreload(fixture.navigations[0].params, context);
    context.cancelled = true; context.resources.dispose(); fixture.battle.onPreloadCancelled();
    fixture.loads[0].resolve(prepared); await ready;
    assert.throws(() => fixture.battle.onEnter(), /对局资源/); assert.equal(fixture.staged, undefined);
    assert.equal(fixture.released, 1, '取消不能依赖来源页面稍后离开，否则大地图预加载没有释放者');
    fixture.matching.onLeave(); assert.equal(fixture.released, 1);
});

test('旧匹配回调不能启动新战局，重新匹配创建新预加载，直接进入战斗保留加载入口', async () => {
    const fixture = procedures();
    const enter = async () => { await fixture.matching.onPreload(undefined, { resources: new ResourceScope('matching'), cancelled: false }); fixture.matching.onEnter(); await flush(); };
    await enter(); fixture.matching.onLeave(); await enter();
    fixture.options[0].owner.advanceTime(5);
    assert.equal(fixture.navigations.length, 0);
    fixture.advanceMatchClock();
    assert.equal(fixture.navigations.length, 1);
    assert.equal(fixture.loads.length, 2);
    fixture.matching.onLeave();
    fixture.loads[0].resolve(prepared); fixture.loads[1].resolve(prepared); await flush();
    const directScope = new ResourceScope('direct-battle');
    const ready = fixture.battle.onPreload(undefined, { resources: directScope, cancelled: false });
    assert.equal(fixture.loads.length, 3);
    assert.equal(fixture.scopes[2].disposed, false);
    fixture.loads[2].resolve(prepared); await ready;
    fixture.battle.onEnter(); assert.equal(fixture.staged.resources.hudPrefab, prepared.hudPrefab);
    fixture.battle.onLeave(); assert.equal(fixture.scopes[2].disposed, true);
});

test('管理器销毁匹配流程时释放后台资源，迟到回调不能进入战斗', async () => {
    const fixture = procedures();
    const scope = new ResourceScope('matching');
    await fixture.matching.onPreload(undefined, { resources: scope, cancelled: false });
    fixture.matching._adoptResourceScope(scope); fixture.matching.onEnter();
    await flush();
    fixture.matching.onDestroy();
    assert.equal(fixture.released, 1); assert.equal(fixture.destroyed, 1);
    assert.equal(scope.disposed, true);
    fixture.loads[0].resolve(prepared); await flush();
    fixture.advanceMatchClock();
    assert.equal(fixture.navigations.length, 0);
});

const battleUnit = (
    campId: number, name: string, power: number, roleId: string, over: Partial<ZCBattleUnit> = {},
): ZCBattleUnit => ({
    // `unitId` 是服务端单元 id（战斗统计靠它归属），与 campId 不是一回事 ⇒ 这里给不同值。
    unitId: 70000 + campId,
    campId, roleId, serverId: 1, name, power,
    avatarId: '', headFrameId: '', gradeId: 0, gradeScore: 0, heroIds: [], heroes: [], artifactId: 0, artifactLevel: 0,
    ...over,
});

test('开始游戏：服务端下发对局数据时，选对手用敌方单元，并把本局数据带进对局', async () => {
    const fixture = procedures();
    fixture.setServerBattleStart({
        battleId: 'battle-1',
        seed: '1234567890123456789',
        version: '1.0.0',
        units: [
            battleUnit(1, '我方', 111, SELF_ROLE_ID, {
                gradeId: 1001, gradeScore: 55, artifactId: 69001, avatarId: SELF_AVATAR_ID,
            }),
            battleUnit(2, '服务端对手', 8888, '20002', { gradeId: 9999 }),
        ],
    });
    await fixture.matching.onPreload(undefined, { resources: new ResourceScope('matching'), cancelled: false });
    fixture.matching.onEnter();

    // 「开始游戏」在 onEnter 里就发出去了，但它是异步的：不 await 就拿不到缓存 ——
    // 这正是 MatchingPage 要在选人前 await 一次 awaitReady 的原因。
    assert.equal(fixture.lastBattleStart, null, '同步阶段缓存还是空的（请求在途）');

    const options = fixture.options[0];
    assert.equal(typeof options.awaitReady, 'function', '选人前必须能等在途请求');
    assert.equal(options.mine.name, '本机昵称', '匹配中我方条先显示本机资料（CmdRole 缓存）');
    assert.equal(options.mine.avatarIcon, 'icon_hero_head_40010', '本机头像 id 经 head+icon 两层解成资源名');
    assert.equal(options.mine.avatarRoot, ArtPaths.HEAD_ART_ROOT, '头像要连根目录一起给，不能还指在占位图目录');

    await options.awaitReady();
    await flush();
    // 回包到达即刷新我方条 —— 「匹配过程中显示自己的个人信息」，不等匹配成功。
    assert.ok(fixture.mineUpdates.length >= 1, '服务端回包到达必须刷新我方信息条');
    const mine = fixture.mineUpdates[0];
    assert.equal(mine.name, '我方', '我方昵称取服务端单元');
    assert.equal(mine.power, 527, '我方战力沿用主界面同源本地阵容战力，不用服务端口径覆盖');
    assert.equal(mine.rank, '菜鸟护卫Ⅰ', 'gradeId 经 grade 表换成段位名');
    assert.equal(mine.trophy, 55, '段位积分填奖杯位');
    assert.equal(mine.artifactName, '希瓦的守护', 'artifactId 经 pvpArtifact 表换成神器名');
    assert.equal(mine.avatarIcon, 'icon_hero_head_40010', '头像取服务端单元那份（本表里 img=70002）');
    assert.equal(mine.avatarRoot, ArtPaths.HEAD_ART_ROOT);

    const picked = options.pickOpponents()[0];
    assert.equal(picked.name, '服务端对手', '昵称取服务端敌方单元');
    assert.equal(picked.power, 8888, '战力取服务端敌方单元');
    assert.equal(picked.rank, '', '表里没有这个 gradeId → gradeName 查空即不覆盖 base，保留空占位（旧「本地假段位」兜底已退役，见 pickOpponents）');

    fixture.advanceMatchClock();
    const params = fixture.navigations[0].params;
    assert.deepEqual(params.opponent, picked);
    assert.equal(params.battle?.battleId, 'battle-1', '本局服务端数据必须随 params 带进对局');
    assert.equal(params.battle?.seed, '1234567890123456789', 'seed 走字符串，不接受 number');

    // 离开匹配要清缓存，否则下一局会读到上一局的 battleId
    fixture.matching.onLeave();
    assert.equal(fixture.lastBattleStart, null);
});

test('开始游戏：服务端没数据时保留我方资料，但禁止进入对局', async () => {
    const fixture = procedures();
    fixture.setServerBattleStart(null);
    await fixture.matching.onPreload(undefined, { resources: new ResourceScope('matching'), cancelled: false });
    fixture.matching.onEnter();

    const options = fixture.options[0];
    assert.equal(options.mine.name, '本机昵称', '拿不到服务端数据也要显示本机资料');
    // 头像来自 `CmdRole` 缓存（登录时就有），**不依赖**「开始游戏」回包 ——
    // 所以服务端没实现这条协议时，我方头像照样是真图。
    assert.equal(options.mine.avatarIcon, 'icon_hero_head_40010', '本机头像不依赖服务端开战回包');
    assert.equal(options.mine.avatarRoot, ArtPaths.HEAD_ART_ROOT);
    assert.equal(await options.awaitReady(), false);
    await flush();
    assert.equal(fixture.mineUpdates.length, 0, '没有服务端数据就不刷新我方条（保持本机资料，别清空）');
    assert.equal(options.pickOpponents().length, 0, '服务端未确认时没有对手');
    fixture.advanceMatchClock();
    assert.equal(fixture.navigations.filter(n => n.route === 'battle').length, 0);
    assert.equal(fixture.navigations[0].route, 'main');
});

/**
 * 「开始游戏」的随机种子必须**真的交到对局**（`ZCGameModel.random` 的播种入口），
 * 不能只停在 `params` 与日志里 —— 否则"接了种子"只是文档上的一句话。
 *
 *  这里直接验证 ProcedureGame 的入口，保留 GM/本地 PVE 直接进入对局的能力；
 *  正式匹配必须先拿到开战回包，由上方用例验证。
 */
test('对局随机种子：服务端种子交给 ZCGame entry，直接本地入口显式为 null', async () => {
    const seed = '9876543210987654321';
    const online = procedures();
    const battle = {
        battleId: 'seed-battle',
        seed,
        version: '1.0.0',
        units: [battleUnit(1, '我方', 111, SELF_ROLE_ID), battleUnit(2, '对手', 8888, '20002')],
    } as ZCBattleStart;
    const params = { battle, selfRoleId: SELF_ROLE_ID };
    const scope = new ResourceScope('battle-seed');
    const ready = online.battle.onPreload(params, { resources: scope, cancelled: false });
    online.loads[0].resolve(prepared); await ready;
    online.battle._adoptResourceScope(scope);
    online.battle.onEnter(params);
    assert.equal(online.staged.resources.hudPrefab, prepared.hudPrefab);
    assert.equal(online.stagedSeed, seed, '对局组件实例必须收到服务端种子');

    const offline = procedures();
    const fallbackParams = { battle: null };
    const fallbackScope = new ResourceScope('battle-seed-fallback');
    const fallbackReady = offline.battle.onPreload(fallbackParams, { resources: fallbackScope, cancelled: false });
    offline.loads[0].resolve(prepared); await fallbackReady;
    offline.battle._adoptResourceScope(fallbackScope);
    offline.battle.onEnter(fallbackParams);
    assert.equal(offline.stagedSeed, null, '没有服务端数据时 entry 必须显式包含 null seed');
});
test('匹配中显示服务端 PVP 信息（段位/积分），本接口没有的列保留本地值', async () => {
    const fixture = procedures();
    fixture.setServerBattleStart({ battleId: 'pvp-info-only', seed: '1', version: '1.0.1', units: [battleUnit(1, '', 0, SELF_ROLE_ID), battleUnit(2, 'enemy', 1, '2')] });
    // `CmdPvpInfoRspMsg.info` 真机实测形状：满级前的号就是 grade=1001 / score=0 / winCount=0。
    fixture.setPvpInfo({ grade: 1001, score: 0, winCount: 0, gradeRewardTag: 0 });
    await fixture.matching.onPreload(undefined, { resources: new ResourceScope('matching'), cancelled: false });
    fixture.matching.onEnter();
    await flush();

    assert.ok(fixture.mineUpdates.length >= 1, 'PVP 信息到达必须刷新我方信息条');
    const mine = fixture.mineUpdates[fixture.mineUpdates.length - 1];
    assert.equal(mine.rank, '菜鸟护卫Ⅰ', 'grade 是 id → 经 grade 表换成段位名');
    assert.equal(mine.name, '本机昵称', '本接口没有昵称列 → 保留 CmdRole 缓存的本机昵称');
    assert.equal(mine.trophy, 1, 'score = 0 不是有效显示值 → 保留本地占位，不能清成 0');
    assert.equal(mine.artifactName, '', '开战回包 artifactId=0 → 清空本地占位神器');
    assert.equal(mine.power, 527, '本接口没有战力列 → 保留本地值');
});

test('PVP 信息与「开始游戏」回包并行到达时叠加，不互相整条覆盖', async () => {
    const fixture = procedures();
    // 两份数据各给一部分字段，且**故意让「开始游戏」那份漏掉 PVP 独有的段位**（gradeId 9999 表里没有）：
    //  叠加正确 → 段位保留 PVP 那份；写成「谁后到谁赢」 → 段位被清回本地占位。
    fixture.setPvpInfo({ grade: 1001, score: 0, winCount: 0, gradeRewardTag: 0 });
    fixture.setServerBattleStart({
        battleId: 'battle-merge',
        seed: '1',
        version: '1.0.0',
        units: [
            battleUnit(1, '我方', 111, SELF_ROLE_ID, { gradeId: 9999, gradeScore: 55, artifactId: 69001 }),
            battleUnit(2, '对手', 8888, '20002'),
        ],
    });
    await fixture.matching.onPreload(undefined, { resources: new ResourceScope('matching'), cancelled: false });
    fixture.matching.onEnter();

    const options = fixture.options[0];
    await options.awaitReady();
    await flush();

    // 两条是在途并行、到达顺序不定的。`refreshMineView` 每次都从 `mineBase` 重算，
    // 所以**最后一次刷新必定同时叠上两份**；中途那次可能只叠到先到的那一份（渐进上屏）。
    // 断言只钉「最后一次」—— 用"存在一条"会把中途那次的半成品也算进去。
    assert.ok(fixture.mineUpdates.length >= 1, '至少刷新一次');
    const last = fixture.mineUpdates[fixture.mineUpdates.length - 1];
    assert.equal(last.power, 527, '我方战力维持与主界面一致的本地值');
    assert.equal(last.artifactName, '希瓦的守护', '服务端单元的神器名（id 查表）');
    assert.equal(last.name, '我方', '昵称改用服务端单元');
    assert.equal(last.trophy, 55, '单元给了 gradeScore → 用单元的');
    assert.equal(last.rank, '菜鸟护卫Ⅰ', '单元那份 gradeId 查不到 → 保留 PVP 信息给的段位，不能被清成本地占位');
});

test('后端指定地图按 id 和 version 精确加载，缺图或人数错误不随机回退', async () => {
    const fixture = loaderFixture({ loadDir: async () => [
        { json: { id: 'other', version: 3, playerCount: 4 } },
        { json: { id: 'server', version: 3, playerCount: 4 } },
    ] });
    const info = { id: 'server', name: '后端地图', version: 3 };
    assert.equal(await fixture.loader.loadRandomMap(undefined, 4, undefined, info), true);
    assert.equal(fixture.configured, 1);
    await assert.rejects(fixture.loader.loadRandomMap(undefined, 4, undefined, { ...info, version: 2 }), /后端地图不存在/);
    await assert.rejects(fixture.loader.loadRandomMap(undefined, 2, undefined, info), /人数或模式不匹配/);
    assert.equal(fixture.configured, 1);
});

function loaderFixture(assets: any, configs = { initialize: async () => {}, getTable: async (_name: string) => [] }) {
    let configured = 0, injected = 0;
    const dependencies: Record<string, unknown> = {
        '../model/ZCCombatDefaults': { computeSpawnSelectionWeight },
        '../model/ZCEffectCatalog': { ZC_EFFECT_PATHS: { fissionSpawn: 'visual/fission-spawn' }, zcEffectTrailOf: () => false },
        '../../battle/BattleStartModel': BattleStartModel,
        '../../card/CardArtConfig': {
            CARD_ART_TABLES: { rarity: 'cardRarity', cardClass: 'cardClass', camp: 'cardCamp' },
            parseCardArtConfig: () => ({ paths: new Map(), lineup: { rarities: new Map() } }),
        },
        '../model/ZCGameResourcePlan': resourcePlan,
        '../model/ZCVisualResourcePlan': { buildZCVisualResourcePlan },
        '../../../core/asset/AssetService': { AssetPriority },
        '../../../core/asset/BundleCatalog': { BATTLE_BUNDLE: 'battle' },
        '../../../core/config/TableNames': TableNames,
        '../model/ZCMatchConfig': { createZCMatchConfig: (map: unknown) => ({ map }), captureZCMatchConfig: () => ({ map: {}, playerDeck: [], enemyDeck: [] }) },
        '../model/ZCModifierRuntime': { getZCModifierCatalogs: () => ({ adapters: { textOverrides: new Map(), skillPlans: [] } }) },
        '../ZCDCLogSwitch': { ZCDC_LOG_WARNINGS: false },
        cc: { JsonAsset: class {}, Prefab: class {}, Material: class { initialize(): void {} } },
        '../../ArtPaths': ArtPaths,
        '../view/ZCGameViewUtil': { ZC_DECOR_KEY_PATTERN: /^\d+,\d+$/ },
        './ZCGuideLoader': { ZCGuideLoader: class { async prepare() { return { entries: [], params: {}, iconFrames: new Map() }; } } },
        '../model/ZCCombatCatalog': { setCardRarityMeta() {}, getAllUnitDefinitions: () => [{ unitId: 'test', prefabPath: 'visual/unit', attackProfile: { effectPrefabPath: 'visual/effect' } }] },
        // `isRandomMapCandidate` 是 `loadRandomMap` 的随机池判据：桩里缺符号会在调用时
        // 抛 TypeError（跟被测行为无关）。替身与真实实现同口径。
        '../model/ZCMapConfig': {
            parseZCMap: (map: unknown) => { configured++; return map; },
            getZCLocalPlayerCountOverride: () => null,
            ownersForPlayerCount: (count: number) => ['owner0', 'owner1', 'owner2', 'owner3'].slice(0, count),
            ZCCityMode: { Select: 'select' },
            isRandomMapCandidate: (layout: { playerCount?: number; cityMode?: string } | null, requestedPlayerCount?: number) => {
                const count = layout?.playerCount ?? 2;
                return (count === 2 || count === 3 || count === 4)
                    && (!requestedPlayerCount || count === requestedPlayerCount)
                    && (layout?.cityMode === undefined || layout.cityMode === 'fixed' || layout.cityMode === 'select');
            },
        },
        './ZCPlayerCountOverride': { getZCLocalPlayerCountOverride: () => null },
        '../model/ZCNeutralResourceGroup': {
            // 兵团类资源项要产的兵从完整目录预加载：桩里给空目录（本用例不测那条分支）。
            getZCNeutralResourceCatalog: () => ({ items: new Map() }),
        },
        '../model/ZCGameRuntimeConfig': {
            // 这些用例验证首次进对局的完整加载与取消：未预编译，返回 false 走完整路径。
            isZCRuntimeCompiled: () => false,
            loadPvpTables: () => injected++,
            assertDeckUnitsPlayable() {},
            // `loadArtifactIconFrame` 用它取神器图标名（真源 = `pvpArtifact` 第一行的 `icon`）。
            getPvpRuntimeRules: () => ({ artifactIcon: '霜封冰刃' }),
        },
        './ZCRuntimePrecompiler': {
            // 预编译模块内部安装运行时表；桩里复用同一注入计数，取消用例在 checkActive 处即拦截。
            ensureZCRuntimeCompiled: async () => { await configs.initialize(); injected++; return true; },
        },
    };
    const context = { exports: {} as any, require: (name: string) => dependencies[name], console: { info() {}, error() {}, warn() {} } };
    const code = ts.transpileModule(readFileSync('assets/script/app/zcds/application/ZCGameLoader.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    runInNewContext(code, context);
    return { loader: new context.exports.ZCGameLoader({ assets, configs }, 'maps', () => 0),
        get configured() { return configured; }, get injected() { return injected; } };
}

test('PVE 本地局首帧只加载单位模型与首屏 Prefab，特效与序列帧走首帧后补', async () => {
    const shell = deferred<object>();
    const paths: string[] = [];
    const fixture = loaderFixture({
        load: (path: string) => { paths.push(path); return path.startsWith('visual/') ? Promise.resolve({ path }) : shell.promise; },
        loadDir: async () => [{ name: 'map', json: {} }],
    });
    const ready = fixture.loader.prepare(new ResourceScope('battle'));
    await flush();
    // 单位模型与首屏外壳同批并行，不等待外壳先完成。
    assert.ok(paths.includes('visual/unit'));
    assert.ok(paths.includes('ui/ZCGameBoard'), '棋盘图层容器与首屏 Prefab 同批并行加载');
    assert.ok(paths.includes('ui/ZCGameCardReveal'));
    assert.ok(paths.includes('ui/ZCGameDecor'), '装饰条目 prefab 与首屏 Prefab 同批并行加载');
    assert.ok(paths.includes('ui/ZCGameLegendBanner'), '传说卡横幅与首屏 Prefab 同批并行加载');
    // 无 battle 时 hasBossPanel 恒为 true，首领面板槽位随首屏装配。
    assert.ok(paths.includes('ui/ZCBossPanel'));
    // 神器图标与首屏资源同批并行加载（png 走 SpriteFrame 子资源，路径带 /spriteFrame）。
    assert.ok(paths.includes('image/artifact/霜封冰刃/spriteFrame'));
    // 弹道、公共特效、序列帧与装饰全部移出首帧，由 loadDeferredArt 首帧后补齐。
    assert.ok(!paths.includes('visual/effect'), '弹道特效不进首帧');
    assert.ok(!paths.some(p => p.startsWith('units/effects/')), '出生/死亡/建筑摧毁/受击特效不进首帧');
    // 神器飞行使用两张静态贴图，序列帧目录仍不得预加载。
    assert.deepEqual(paths.filter(p => p.includes('image/effects/')), [
        'image/effects/artifact_fly_fx/artifact_fly_ring/spriteFrame',
    ]);
    assert.ok(paths.includes('image/common/cu_star_01/spriteFrame'));
    // 13 个外壳、单位模型、外轮廓 shader、神器和金币图标、两张神器飞行静态图。
    assert.equal(paths.length, 19);
    assert.ok(!paths.includes('image/gameui/whh/spriteFrame'), '固定主城不用选点图');
    shell.resolve({});
    const result = await ready;
    assert.equal(result.unitVisualPrefabs.size, 1);
    assert.equal(result.effectVisualPrefabs.size, 0, '弹道特效首帧为空，等待后补');
    assert.equal(typeof result.loadDeferredArt, 'function', 'PVE 局必须拿到首帧后补入口');
});

test('取消后迟到的地图加载不能覆盖当前地图配置', async () => {
    const maps = deferred<object[]>();
    const fixture = loaderFixture({ load: async () => ({}), loadDir: () => maps.promise });
    const scope = new ResourceScope('battle');
    const ready = fixture.loader.prepare(scope);
    await flush(); assert.equal(fixture.configured, 0);
    scope.dispose(); maps.resolve([{ name: 'late-map', json: {} }]);
    await assert.rejects(ready, /取消/);
    assert.equal(fixture.configured, 0);
});

test('对局取消后不发布地图，共享会话预编译仍可完成', async () => {
    const initialization = deferred<void>(); let tablesRead = 0;
    const fixture = loaderFixture({ load: async () => ({}), loadDir: async () => [] }, {
        initialize: () => initialization.promise, getTable: async () => { tablesRead++; return []; },
    });
    const scope = new ResourceScope('battle');
    const ready = fixture.loader.prepare(scope);
    scope.dispose(); initialization.resolve();
    await assert.rejects(ready, /取消/);
    assert.equal(tablesRead, 0); assert.equal(fixture.injected, 1);
    assert.equal(fixture.configured, 0);
});

test('直接进入已取消或已释放的战斗流程不启动资源加载', async () => {
    for (const cancelled of [true, false]) {
        const h = procedures();
        const scope = new ResourceScope('expired-battle');
        if (!cancelled) scope.dispose();
        await h.battle.onPreload(undefined, { resources: scope, cancelled });
        assert.equal(h.loads.length, 0);
        h.battle.onPreloadCancelled();
    }
});

test('战斗流程只在挂载后消费通知，销毁和换局后旧通知失效', async () => {
    const h = procedures();
    const preload = async () => {
        const scope = new ResourceScope('event-battle');
        const pending = h.battle.onPreload(undefined, { resources: scope, cancelled: false });
        h.loads.at(-1).resolve(prepared); await pending;
    };
    await preload();
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.SHOW_TIP, { message: 'before-enter' });
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.RETURN_TO_MAIN);
    assert.deepEqual(h.tips, []);
    assert.equal(h.navigations.length, 0);
    h.battle.onEnter();
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.SHOW_TIP, { message: 'current' });
    assert.deepEqual(h.tips, ['current']);
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.RETURN_TO_MAIN);
    assert.equal(h.navigations.length, 1);
    assert.equal(h.navigations[0].route, 'main');
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.RUNTIME_DESTROYED);
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.SHOW_TIP, { message: 'after destroy' });
    assert.deepEqual(h.tips, ['current'], '会话销毁后立即停止接收通知');
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.RETURN_TO_MAIN);
    assert.equal(h.navigations.length, 1);
    h.battle.onLeave();
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.SHOW_TIP, { message: 'destroyed' });
    await preload();
    h.battle.onEnter();
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.SHOW_TIP, { message: 'next' });
    assert.deepEqual(h.tips, ['current', 'next']);
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.RETURN_TO_MAIN);
    assert.equal(h.navigations.length, 2);
    h.battle.onLeave();
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.RETURN_TO_MAIN);
    assert.equal(h.navigations.length, 2);
    EventMgr.instance.emit(ZC_BATTLE_EVENTS.SHOW_TIP, { message: 'left' });
    assert.deepEqual(h.tips, ['current', 'next']);
});
