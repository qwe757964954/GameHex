import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createControllerContext } from './helpers/controller-context';
import { loadBattlePreparation } from './helpers/battle-composition';
import { loadTsModule } from './helpers/cc-sandbox';
import { TerritoryIntent, TerritoryModelOutput, TerritoryUiEvent, TerritoryViewCommand, TerritoryViewEvent, type ITerritoryCommandEvent } from '../assets/script/app/territory/application/TerritoryEvents';
import type { ITerritoryNavigateBattlePayload, TerritoryModelOutput } from '../assets/script/app/territory/application/TerritoryModel';
import type { ZCGameEntryParams } from '../assets/script/app/zcds/application/ZCGameEntry';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { ControllerBase, createScopedResources } from '../assets/script/framework/controller/ControllerBase';
import { GuideEvent, GuideOutput, isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep } from '../assets/script/app/guide/application/GuideEvents';
import { BOSS_10005_LEVEL_ID, BOSS_10005_PRE_DIALOG, BOSS_10005_PRE_STEP } from '../assets/script/app/guide/model/GuideBoss10005Config';
import { buildTerritoryViewState, isTerritoryChestActionable } from '../assets/script/app/territory/application/TerritoryViewState';
import { isTerritoryBattleSite } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';
import * as requestGuard from '../assets/script/app/net/RequestGuard';
import * as territoryTexts from '../assets/script/app/territory/model/TerritoryTexts';
import { resolveSelectedChapter } from '../assets/script/app/territory/model/TerritoryChapterInfo';

type TerritoryControllerCtor = typeof import('../assets/script/app/territory/application/TerritoryController')['TerritoryController'];

/** Controller 直连 `GameNet.instance`，沙箱里给它一个空订阅端口。 */
const { exports: controllerExports, unresolved: controllerUnresolved } = loadTsModule<{ TerritoryController: TerritoryControllerCtor }>(
    'assets/script/app/territory/application/TerritoryController.ts', { modules: {
        '/ControllerBase': { ControllerBase },
        '/GuideEvents': { GuideEvent, GuideOutput, isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep },
        '/GuideBoss10005Config': { BOSS_10005_LEVEL_ID, BOSS_10005_PRE_DIALOG, BOSS_10005_PRE_STEP },
        // 点击链路探针：控制器 / 地图只打 `[guide-click]` 日志，桩成空实现即可。
        '/GuideClickProbe': { guideClickTrace() {}, guideClickTraceOnce() {} },
        '/GameNet': { GameNet: { instance: { addEvent() {}, removeCaller() {} } } },
        '/EventMgr': { EventMgr },
        '/TerritoryEvents': { TerritoryIntent, TerritoryModelOutput, TerritoryUiEvent, TerritoryViewCommand, TerritoryViewEvent },
        '/TerritoryViewState': { buildTerritoryViewState, isTerritoryChestActionable },
        '/TerritoryTexts': territoryTexts,
        '/TerritoryMapConfig': { isTerritoryBattleSite },
    } });
assert.deepEqual(controllerUnresolved, []);
const TerritoryController = controllerExports.TerritoryController;

function fixture(failure = false, battleReturnChapterId?: number) {
    let initialChapter: number | undefined;
    const context = createControllerContext();
    const routes: ZCGameEntryParams[] = [], commands: ITerritoryCommandEvent['command'][] = [];
    let output: (value: TerritoryModelOutput) => void = () => {};
    let release = 0;
    const preparation = loadBattlePreparation({
        '../ZCGame': { MAP_DIRECTORY: 'config/maps' },
        './ZCBattleEntryBuilder': { buildZCBattleEntry() {}, resolveZCBattlePlayerCount: () => 2 },
        '../../territory/application/TerritorySaveStoreAdapter': { createTerritorySaveStore() {} },
        './ZCGameLoader': { ZCGameLoader: class {
            async prepare(scope: ResourceScope) {
                scope.defer(() => release++);
                if (failure) throw new Error('battle art failed');
                return {};
            }
        } },
    });
    const modules: Record<string, unknown> = {
        '../../zcds/application/ZCBattlePreparation': preparation,
        '../../zcds/application/ZCGameEntry': { ZCGameEntryMode: { Match: 'match', Defence: 'defence' } },
        '../../../framework/procedure/ProcedureManager': { ProcedureManager: { navigate: (_route: string, params: ZCGameEntryParams) => routes.push(params) } },
        '../../../core/runtime/GameRoute': { GameRoute: { Battle: 'battle' } },
        '../../../core/asset/ResourceScope': { ResourceScope },
        '../../../framework/controller/ControllerBase': { ControllerBase, createScopedResources },
        '../../main/MainRoleRow': { readRoleRow: () => ({ id: 'captured-role', selectServerId: '17' }) },
        '../../cache/CacheMgr': { CacheMgr: { instance: { setEventUpdate() {}, removeEventUpdate() {} } } },
        '../../net/GameNet': { GameNet: { instance: { addEvent() {}, removeCaller() {} } } },
        '../../net/RequestGuard': requestGuard,
        './TerritoryModel': { TerritoryModel: class {
            constructor(ports: { selectedChapter: number }) {
                initialChapter = ports.selectedChapter;
            }
            onOutput(callback: typeof output) { output = callback; return () => { output = () => {}; }; }
            start() {} dispose() {}
        } },
        './TerritoryController': { TerritoryController },
        './TerritoryChapterLoader': { TerritoryChapterLoader: class { dispose() {} } },
        './TerritoryCellRepository': { TerritoryCellRepository: class { cancelBattleStart() {} } },
        './TerritoryChapterInfoRepository': {
            configureTerritoryChapterInfoStorage() {},
            configureTerritoryChapterInfoGateway() {},
            TerritoryChapterInfoRepository: { instance: {
                availableChapters: [1, 2, 3], selectedChapter: 3 } },
        },
        './TerritoryChapterInfoGateway': {
            GameNetTerritoryChapterInfoGateway: class {},
        },
        './ChapterTitleRewardGateway': { ChapterTitleRewardGateway: class {} },
        '../../showReward/ShowRewardLauncher': { showRewardQueued() {} },
        '../model/TerritoryChapterInfo': { resolveSelectedChapter },
        './TerritorySaveStoreAdapter': {
            TerritorySaveStoreAdapter: class {},
            createTerritoryChapterInfoStorage: () => ({ getItem: () => null, setItem() {} }),
        },
        '../model/TerritoryTexts': territoryTexts,
    };
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/territory/application/TerritoryEntry.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console, require(name: string) {
        if (!(name in modules)) throw new Error(`Unexpected entry dependency ${name}`);
        return modules[name];
    } });
    const entry = new exports.TerritoryEntry(context, () => () => {}, battleReturnChapterId);
    const observer = {};
    EventMgr.instance.on(TerritoryViewEvent.Command, (event: ITerritoryCommandEvent) => commands.push(event.command), observer);
    entry.start();
    const payload: ITerritoryNavigateBattlePayload = {
        pve: { levelId: 9, chapterId: 1, stage: 5, territoryCellId: 213, mode: 'defence', enemyName: 'boss',
            enemyCardIds: [], enemyTeamCardIds: [], playerCount: 2, hpRate: 1, attackRate: 1, waves: [] },
        battle: { battleId: 'territory-battle', seed: '123', version: '1', units: [] },
    };
    return { entry, payload, routes, commands, initialChapter,
        publish: (nextPayload: ITerritoryNavigateBattlePayload = payload) => output({ kind: 'navigate', payload: nextPayload }),
        enter: (nextPayload: ITerritoryNavigateBattlePayload = payload) => EventMgr.instance.emit(
            TerritoryUiEvent.Intent,
            { intent: { kind: 'enterBattle', payload: nextPayload } },
        ),
        get released() { return release; },
        dispose() { entry.dispose(); EventMgr.instance.offTarget(observer); } };
}

test('战斗返回优先使用仍可进入的出战章，普通进页或返回章不可用时恢复服务端选择', () => {
    for (const [returnChapter, expected] of [[1, 1], [2, 2], [0, 3], [9, 3], [undefined, 3]]) {
        const h = fixture(false, returnChapter);
        try {
            assert.equal(h.initialChapter, expected);
        } finally {
            h.dispose();
        }
    }
});

test('territory composition prepares before presentation and transfers the same session with captured account', async () => {
    const h = fixture();
    const destination = new ResourceScope('battle');
    try {
        h.publish();
        const command = h.commands[0];
        assert.equal(command.kind, 'navigate');
        if (command.kind !== 'navigate') throw new Error('missing navigation');
        await command.ready;
        assert.equal(h.routes.length, 0, 'presentation has not finished');
        h.enter(); h.enter();
        assert.equal(h.routes.length, 1);
        const params = h.routes[0], session = params.session;
        assert.ok(session);
        assert.equal(params.battle, h.payload.battle);
        assert.equal(params.selfRoleId, 'captured-role');
        assert.equal(params.pve.territorySaveOwner.serverId, '17');
        await session.adopt(params, { resources: destination, cancelled: false });
        h.entry.dispose();
        assert.equal(session.scope.disposed, false);
        assert.equal(h.released, 0);
        destination.dispose();
        assert.equal(h.released, 1);
    } finally { destination.dispose(); h.dispose(); }
});

test('failed territory preparation releases resources and preserves direct-load fallback', async () => {
    const h = fixture(true);
    try {
        h.publish();
        const command = h.commands[0];
        if (command.kind !== 'navigate') throw new Error('missing navigation');
        await assert.rejects(command.ready, /battle art failed/);
        assert.equal(h.released, 1);
        h.enter();
        assert.equal(h.routes[0].session, undefined);
        assert.equal(h.routes[0].battle, h.payload.battle);
    } finally { h.dispose(); }
});

test('territory exit releases an unclaimed session and disconnects delayed presentation intent', async () => {
    const h = fixture();
    try {
        h.publish();
        const command = h.commands[0];
        if (command.kind !== 'navigate') throw new Error('missing navigation');
        await command.ready;
        h.entry.dispose();
        h.enter();
        assert.equal(h.released, 1);
        assert.equal(h.routes.length, 0);
    } finally { h.dispose(); }
});

test('视图浅拷贝 payload 附加领地相机后仍能正常进入直进战场，且旧载荷不会顶替新会话', async () => {
    const h = fixture();
    const destination = new ResourceScope('battle');
    try {
        h.publish();
        const command = h.commands[0];
        if (command.kind !== 'navigate') throw new Error('missing navigation');
        await command.ready;
        const camera = { chapterId: 1, zoom: 1.08, offsetX: 84, offsetY: 162 };
        const withCamera: ITerritoryNavigateBattlePayload = {
            ...h.payload,
            pve: { ...h.payload.pve, territoryCamera: camera },
        };
        h.enter(withCamera);
        h.enter(withCamera);
        assert.equal(h.routes.length, 1, '附加相机快照后的直进战场意图必须放行且仍去重');
        const params = h.routes[0];
        assert.ok(params.session, '沿用预加载好的战斗会话');
        assert.deepEqual(params.pve?.territoryCamera, camera, '领地相机快照透传进战斗参数');
        await params.session.adopt(params, { resources: destination, cancelled: false });

        // 第二次 prepare 覆盖后，旧载荷（即使带相机浅拷贝）不能误触发跳转。
        const stalePayload: ITerritoryNavigateBattlePayload = {
            ...h.payload,
            pve: { ...h.payload.pve, waves: [] },
            battle: { battleId: 'stale-battle', seed: '1', version: '1', units: [] },
        };
        const freshPayload: ITerritoryNavigateBattlePayload = {
            ...h.payload,
            pve: { ...h.payload.pve, waves: [] },
            battle: { battleId: 'fresh-battle', seed: '2', version: '1', units: [] },
        };
        h.publish(stalePayload);
        h.publish(freshPayload);
        h.enter({ ...stalePayload, pve: { ...stalePayload.pve, territoryCamera: camera } });
        assert.equal(h.routes.length, 1, '过期开战载荷不得放行');
        h.enter({ ...freshPayload, pve: { ...freshPayload.pve, territoryCamera: camera } });
        assert.equal(h.routes.length, 2, '最新开战载荷附加相机后正常进入');
        assert.equal(h.routes[1].battle, freshPayload.battle);
    } finally { destination.dispose(); h.dispose(); }
});
