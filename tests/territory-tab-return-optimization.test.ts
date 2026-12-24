import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { loadTsModule } from './helpers/cc-sandbox';
import { createControllerContext } from './helpers/controller-context';
import * as requestGuard from '../assets/script/app/net/RequestGuard';
import { ControllerBase } from '../assets/script/framework/controller/ControllerBase';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { PopupEvent } from '../assets/script/framework/ui/PopupDef';
import { GuideEvent, GuideOutput, GuideUpdateResult } from '../assets/script/app/guide/application/GuideEvents';
import { GuideMaskType, isGuideBattleOnlyStep, isGuideBattleTutorialStep, isGuideEventStep, resolveGuideMainStepIds } from '../assets/script/app/guide/model/GuideStepConfig';
import { FIRST_TILE_GUIDE_HAND_LIFT, RESCUE_CHEST_GUIDE_HAND_LIFT } from '../assets/script/app/guide/model/GuidePresentation';
import { TerritoryUiEvent, TerritoryViewEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import { CHEST_EVENTS } from '../assets/script/app/main/ChestEvents';
import { CHEST_GUIDE_FOCUS, CHEST_GUIDE_STEPS } from '../assets/script/app/main/ChestGuideConfig';
import {
    LINEUP_GUIDE_FOCUS, LINEUP_GUIDE_STEP_BACK, LINEUP_GUIDE_STEP_BOARD,
    LINEUP_GUIDE_STEP_CARD, LINEUP_GUIDE_STEP_EDIT, LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_UNLOCK_FOCUS,
} from '../assets/script/app/guide/model/GuideLineupConfig';
import { COMMON_TEXTS } from '../assets/script/app/common/CommonTexts';
import * as chestTypes from '../assets/script/app/main/ChestTypes';
import type { RequestMsg } from '../assets/script/framework/net/RequestMsg';
import { GuideIntroPreparation } from '../assets/script/app/guide/application/GuideIntroVideoCoordinator';
import { disabledGuideIntroVideoConfig, shouldPlayGuideIntroVideo } from '../assets/script/core/guide/GuideIntroVideo';

type IRequest = RequestMsg<unknown, unknown>;

const tick = () => new Promise(resolve => setImmediate(resolve));

test('NewTreasureRepository：会话内只拉一次列表，解绑监听保留缓存，标脏或重置后再拉', async () => {
    const requestModule = loadTsModule<{ RequestMsg: new (...args: unknown[]) => IRequest }>(
        'assets/script/framework/net/RequestMsg.ts',
        { modules: { '/ScriptObject': { ScriptObject: class {} } } },
    );
    const sent: string[] = [];
    const broadcastListeners = new Map<string, (msg: unknown) => void>();
    const tableReads: string[] = [];
    const net = {
        isConnected: true,
        addEvent(name: string, _caller: object, cb: (msg: unknown) => void) { broadcastListeners.set(name, cb); },
        removeCallerEvent() { broadcastListeners.clear(); },
        async send(req: IRequest) {
            sent.push(req.getReqMsgProtoName());
            req.fCallback({ infos: [{ index: 1, cardBoxID: 101, openTime: 0 }] });
            return true;
        },
    };
    const mod = loadTsModule<{
        NewTreasureRepository: new (presentRewards: (goods: readonly unknown[]) => void) => {
            loadCached(caller: object, onChange: (slots: readonly unknown[]) => void, force?: boolean): Promise<string>;
            detach(listener?: (slots: readonly unknown[]) => void): void;
            markStale(): void;
            resetSession(): void;
        };
    }>('assets/script/app/main/NewTreasureRepository.ts', {
        modules: {
            '/RequestMsg': requestModule.exports,
            '/RefUtil': { RefUtil: { instance: { getRefAllAsync: async (table: string) => { tableReads.push(table); return []; } } } },
            '/TableNames': { ITEM_TABLE: 'item', ROLE_PROPERTY_TABLE: 'roleProperty' },
            '/ResTypes': { resBarCellOfRefId: () => null, resBarIconSpritePath: () => '' },
            '/GameNet': {
                GameNet: {
                    instance: net,
                    sendRequest: (make: () => IRequest, options?: requestGuard.IGameRequestOptions) =>
                        requestGuard.sendGameRequest(net as unknown as Parameters<typeof requestGuard.sendGameRequest>[0], make, options),
                },
            },
            '/ChestTypes': chestTypes,
            '/Timeouts': { READ_TIMEOUT_MS_SLOW: 3000, WRITE_TIMEOUT_MS: 5000 },
            '/RequestGuard': requestGuard,
        },
    });
    assert.deepEqual(mod.unresolved, []);

    const repo = new mod.exports.NewTreasureRepository(() => {});
    const received: number[] = [];
    const onChangeA = (slots: readonly unknown[]) => { received.push(slots.length); };
    const onChangeB = (slots: readonly unknown[]) => { received.push(slots.length); };

    assert.equal(await repo.loadCached({}, onChangeA), 'ok');
    assert.equal(sent.length, 1, '首次进入拉一次列表');
    assert.equal(tableReads.length, 4, '首次加载读四张配置表');

    // 页面销毁仅 detach，再进领地页直接命中缓存、不发请求也不重读表。
    repo.detach(onChangeA);
    assert.equal(broadcastListeners.size, 1, 'detach 保留服务端广播订阅');
    assert.equal(await repo.loadCached({}, onChangeB), 'ok');
    assert.equal(sent.length, 1, '再次进入不得重发 CmdNewTreasureInfoListReqMsg');
    assert.equal(tableReads.length, 4, '配置表缓存复用，不重读');
    assert.equal(received.length, 2, '新页面仍立刻收到缓存快照回调');

    // 断线重连 markStale 后再加载，应向服务端对齐一次。
    repo.markStale();
    assert.equal(await repo.loadCached({}, onChangeB), 'ok');
    assert.equal(sent.length, 2);

    // 登出 resetSession 清空会话缓存与广播监听。
    repo.resetSession();
    assert.equal(broadcastListeners.size, 0);
    assert.equal(await repo.loadCached({}, onChangeB), 'ok');
    assert.equal(sent.length, 3);
});

test('GameNetGuideGateway：同一登录会话只查一次服务端游标，更新推进缓存，重置后再查', async () => {
    const requestModule = loadTsModule<{ RequestMsg: new (...args: unknown[]) => IRequest }>(
        'assets/script/framework/net/RequestMsg.ts',
        { modules: { '/ScriptObject': { ScriptObject: class {} } } },
    );
    const sent: string[] = [];
    const net = {
        isConnected: true,
        async send(req: IRequest) {
            const name = req.getReqMsgProtoName();
            sent.push(name);
            req.fCallback(name.includes('Update')
                ? { succ: 1 }
                : { infos: { funcId: 1, step1: 2, step2: 1 } });
            return true;
        },
        request(message: IRequest, options?: requestGuard.IGameRequestOptions) {
            return requestGuard.sendGameRequest(this as unknown as Parameters<typeof requestGuard.sendGameRequest>[0], () => message, options);
        },
        removeCaller() {},
    };
    const mod = loadTsModule<{
        GameNetGuideGateway: new (options?: { sessionOwnerKey?: string }) => {
            load(): Promise<{ funcId: number; step1: number; step2: number } | null>;
            update(stepId: string): Promise<string>;
            dispose(): void;
        };
        resetGuideSessionSync: () => void;
    }>('assets/script/app/guide/application/GuideGateway.ts', {
        modules: {
            '/RequestMsg': requestModule.exports,
            '/GameNet': { GameNet: { instance: net } },
            '/RequestGuard': requestGuard,
            '/GuideEvents': { GuideUpdateResult },
        },
        globals: { console: { info() {}, warn() {} } },
    });
    assert.deepEqual(mod.unresolved, []);

    const gw1 = new mod.exports.GameNetGuideGateway({ sessionOwnerKey: 's1:u1' });
    assert.equal(JSON.stringify(await gw1.load()), JSON.stringify({ funcId: 1, step1: 2, step2: 1 }));
    assert.deepEqual(sent, ['CmdFunctionGuideInfoReqMsg']);

    // 同会话重建网关：直接命中缓存，不再发查询请求。
    const gw2 = new mod.exports.GameNetGuideGateway({ sessionOwnerKey: 's1:u1' });
    assert.equal(JSON.stringify(await gw2.load()), JSON.stringify({ funcId: 1, step1: 2, step2: 1 }));
    assert.deepEqual(sent, ['CmdFunctionGuideInfoReqMsg']);

    // 更新成功后同步刷新缓存游标。
    assert.equal(await gw2.update('4-6'), 'ok');
    const gw3 = new mod.exports.GameNetGuideGateway({ sessionOwnerKey: 's1:u1' });
    assert.equal(JSON.stringify(await gw3.load()), JSON.stringify({ funcId: 1, step1: 4, step2: 6 }));
    assert.deepEqual(sent, ['CmdFunctionGuideInfoReqMsg', 'CmdFunctionGuideUpdateReqMsg']);

    // 登出/重连重置后重新向服务端查询。
    mod.exports.resetGuideSessionSync();
    const gw4 = new mod.exports.GameNetGuideGateway({ sessionOwnerKey: 's1:u1' });
    assert.equal(JSON.stringify(await gw4.load()), JSON.stringify({ funcId: 1, step1: 2, step2: 1 }));
    assert.equal(sent.filter(name => name === 'CmdFunctionGuideInfoReqMsg').length, 2);

    gw1.dispose(); gw2.dispose(); gw3.dispose(); gw4.dispose();
});

test('GuideComposition：本地已完成引导时跳过加载 GuideDialog 与立绘；切页 setPageHost 不重建引导层', async () => {
    let dialogPrefabsLoaded = 0;
    let portraitsLoaded = 0;
    let controllerStarts = 0;
    const notifications: string[] = [];
    class CardLineupPage { setGuideScrollLocked() {} }
    class FakeGuideController {
        get mainStepId() { return ''; }
        get currentStepId() { return ''; }
        start() {
            controllerStarts += 1;
            EventMgr.instance.emit(GuideEvent.Output, {
                kind: GuideOutput.Render,
                state: {
                    stepId: '', flowName: '', maskType: GuideMaskType.Full,
                    focusNode: '', dialogId: '', requireAction: 'none', completeCond: '',
                    isFirstRun: false, finished: true, skipped: false,
                },
            });
            return true;
        }
        notify(cond: string, arg?: string) { notifications.push(arg === undefined ? cond : `${cond}:${arg}`); }
        hasPlayedEvent() { return false; }
        enterEvent() { return true; }
        dispose() {}
    }

    const context = createControllerContext();
    context.assets.load = async () => {
        dialogPrefabsLoaded += 1;
        return {} as never;
    };

    const imports: Record<string, object> = {
        cc: { Prefab: class {}, instantiate: () => ({ isValid: true, active: true, destroy() {}, getComponent: () => null }), UITransform: class {} },
        ControllerBase: { ControllerBase },
        GuideController: { GuideController: FakeGuideController },
        GuideLoader: {
            loadGuideIntroConfig: async () => disabledGuideIntroVideoConfig(),
            loadGuideIntroSkipFrames: async () => null,
            loadGuideIntroVideoPrefab: async () => ({}),
            loadGuideSteps: async () => [{ stepId: '1-1', focusNode: '', triggerType: 'auto' }],
            loadGuideDialog: async () => ({ groups: new Map() }),
            loadGuidePortraits: async () => { portraitsLoaded += 1; return new Map(); },
            loadGuideOptionButton: async () => null,
        },
        GuideStorageAdapter: {
            createGuidePersistence: () => ({
                ownerKey: 's1:u1',
                store: { load: () => ({ completedSteps: ['1-1'], skipped: false }) },
                outbox: {},
            }),
        },
        GuideGateway: { GameNetGuideGateway: class {} },
        GuideDialogView: { GuideDialogView: class {} },
        GuideFocusAnchor: { GuideFocusAnchor: class { static findIn() { return null; } } },
        MainTabHost: { MainTabHost: class {}, MainTab: { Hero: 1, Territory: 3 } },
        CardLineupPage: { CardLineupPage },
        CardUpgradePage: { CardUpgradePage: class {} },
        CardUnlockedPage: { CardUnlockedPage: class {} },
        LineupBoardPage: { LineupBoardPage: class {} },
        LevelInfoPanel: { LevelInfoPanel: class {} },
        GuideEvents: {
            GuideEvent, GuideOutput,
            bindGuideEventPlayedQuery: () => {},
            isGuideEventStepPlayed: () => false,
            reportBattleGuideSettled: () => {},
            reportGuideComplete: () => {},
        },
        CommonTexts: { COMMON_TEXTS },
        Toast: { Toast: { show() {} } },
        MainTaskEntry: { MainTaskEntry: class { static guideUnlocked = true; } },
        TerritoryChestOpenPage: { TerritoryChestOpenPage: class {} },
        TerritoryMonsterBoxPanel: { TerritoryMonsterBoxPanel: class {} },
        TerritoryEvents: { TerritoryUiEvent, TerritoryViewEvent },
        HeroObtainPage: { HeroObtainPage: class {} },
        MainTopHudToggle: { MainTopHudToggle: class {} },
        ChestEvents: { CHEST_EVENTS },
        ChestGuideConfig: { CHEST_GUIDE_FOCUS, CHEST_GUIDE_STEPS },
        GuideLineupConfig: {
            LINEUP_GUIDE_FOCUS, LINEUP_GUIDE_UNLOCK_FOCUS,
            LINEUP_GUIDE_STEP_CARD, LINEUP_GUIDE_STEP_UNLOCK, LINEUP_GUIDE_STEP_BACK,
            LINEUP_GUIDE_STEP_EDIT, LINEUP_GUIDE_STEP_BOARD,
        },
        PopupManager: { PopupManager: { inst: { openedPopups: [], get: () => null } } },
        PopupDef: { PopupEvent },
        ShowRewardPage: { ShowRewardPage: class {} },
        ShowRewardLauncher: { showRewardQueued: () => {} },
        GuideStepConfig: { GuideMaskType, isGuideBattleOnlyStep, isGuideBattleTutorialStep, isGuideEventStep, resolveGuideMainStepIds },
        GuidePresentation: { FIRST_TILE_GUIDE_HAND_LIFT, RESCUE_CHEST_GUIDE_HAND_LIFT },
        DevLog: { devLog: () => {} },
        GuideIntroVideoCoordinator: { GuideIntroPreparation },
        GuideIntroVideo: { shouldPlayGuideIntroVideo, GUIDE_INTRO_FIRST_FRAME_TIMEOUT_MS: 4500 },
        GuideIntroVideoConfig: { GUIDE_INTRO_REMOTE_CHECK_TIMEOUT_MS: 1200 },
        GuideIntroVideoLauncher: {
            GuideIntroVideoLauncher: class {
                launch() { return Promise.resolve('error'); }
                cancel() {}
            },
        },
    };

    const loadBootstrapHelper = (file: string): Record<string, any> => {
        const helperExports: Record<string, any> = {};
        runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        }).outputText, {
            exports: helperExports,
            console,
            require: (path: string) => {
                const value = imports[path.split('/').pop()!];
                assert.ok(value, `unbound import: ${path}`);
                return value;
            },
        });
        return helperExports;
    };
    imports.GuideFocusResolver = loadBootstrapHelper('assets/script/app/bootstrap/guide/GuideFocusResolver.ts');
    imports.GuideHudGate = loadBootstrapHelper('assets/script/app/bootstrap/guide/GuideHudGate.ts');

    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/bootstrap/guide/GuideComposition.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, {
        exports,
        console,
        setTimeout,
        clearTimeout,
        require: (path: string) => {
            const value = imports[path.split('/').pop()!];
            assert.ok(value, `unbound import: ${path}`);
            return value;
        },
    });

    const territoryRoot = { isValid: true, getComponent: () => null };
    const cardPage = new CardLineupPage();
    const cardRoot = { isValid: true, getComponent: (type: unknown) => type === CardLineupPage ? cardPage : null };
    const guide = new exports.GuideComposition(context, territoryRoot, 'main', null, null);
    try {
        await tick();
        assert.equal(controllerStarts, 1);
        assert.equal(dialogPrefabsLoaded, 0, '已完成引导不加载 GuideDialog.prefab');
        assert.equal(portraitsLoaded, 0, '已完成引导不加载立绘资源');

        // 切去英雄页签：原地切换宿主并补报 pageOpened:card，不重启控制器、不加载引导视图。
        guide.setPageHost(cardRoot, null, null, true);
        assert.equal(controllerStarts, 1);
        assert.equal(dialogPrefabsLoaded, 0);
        assert.deepEqual(notifications, ['pageOpened:card']);
    } finally {
        guide.dispose();
    }
});

test('TerritoryCampaignRepository：同章节配置只读表解析一次，clear 后可重读', async () => {
    const reads: string[] = [];
    const mod = loadTsModule<{
        loadTerritoryCampaign: (chapterId: number) => Promise<{ stages: unknown[] }>;
        clearTerritoryCampaignCache: () => void;
    }>('assets/script/app/territory/application/TerritoryCampaignRepository.ts', {
        modules: {
            '/RefUtil': { RefUtil: { instance: { getRefAllAsync: async (name: string) => { reads.push(name); return []; } } } },
            '/TerritoryCampaignConfig': {
                buildTerritoryCampaign: () => ({ stages: [{ id: 1 }], playerCardCount: 0, monsterGroupByLevelId: new Map() }),
                readTerritoryIdleRewardMaxHours: () => 8,
                readTerritoryLevelAutoStart: () => true,
            },
            '/TableNames': {
                GAME_CONFIG_TABLE: 'gameConfig', ITEM_TABLE: 'item', LEVEL_INFO_TABLE: 'levelInfo',
                PVP_SKILL_TABLE: 'pvpSkill', PVP_CARD_TABLE: 'pvpCard', ROLE_PROPERTY_TABLE: 'roleProperty',
            },
            '/TerritoryMonsterBoxConfig': {
                lowestGradeOf: () => null,
                readTerritoryMonsterBoxGroups: () => new Map(),
            },
            '/TerritoryMonsterBoxSettle': { readTerritoryItemBoxItemCounts: () => new Map() },
            '/TerritoryPreviewConfig': { TERRITORY_PREVIEW_TABLE: 'territoryPreview', readTerritoryPreviewRules: () => [] },
            '/TerritoryChestRescueConfig': { MONSTER_BOX_RESCUE_TABLE: 'monsterBoxRescue', readTerritoryChestRescueRules: () => new Map() },
            '/TerritoryTreasureChests': {
                TREASURE_BOX_CONFIG_TABLE: 'newTreasureBoxConfig',
                TREASURE_BOX_QUEUE_TABLE: 'newTreasureBoxQueue',
                readTerritoryChapterChests: () => [],
            },
        },
    });
    assert.deepEqual(mod.unresolved, []);

    const first = await mod.exports.loadTerritoryCampaign(1);
    const second = await mod.exports.loadTerritoryCampaign(1);
    assert.equal(first, second, '同章节应返回同一份解析缓存');
    const expected = ['levelInfo', 'monsterCard', 'npcTeam', 'pvpCard', 'defenceModWave', 'item',
        'roleProperty', 'pvpSkill', 'gameConfig', 'monsterBox', 'itemBoxPro', 'territoryPreview',
        'monsterBoxRescue', 'newTreasureBoxConfig', 'newTreasureBoxQueue', 'levelFirstPassReward'];
    assert.deepEqual(reads, expected);

    mod.exports.clearTerritoryCampaignCache();
    await mod.exports.loadTerritoryCampaign(1);
    assert.deepEqual(reads, [...expected, ...expected]);
});
