import { createZCBattleSession } from '../../zcds/application/ZCBattlePreparation';
import type { ZCBattleController } from '../../zcds/application/ZCBattleController';
import type { ZCGame } from '../../zcds/ZCGame';
import { type ZCGameEntryParams, ZCGameEntryMode } from '../../zcds/application/ZCGameEntry';
import { type ITerritoryCellGateway, type ITerritoryNavigateBattlePayload, TerritoryModel } from './TerritoryModel';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';
import { GameRoute } from '../../../core/runtime/GameRoute';
import { ResourceScope } from '../../../core/asset/ResourceScope';
import {
    createScopedResources,
    type IControllerContext,
    type IControllerResources,
} from '../../../framework/controller/ControllerBase';
import { readRoleRow } from '../../main/MainRoleRow';
import { CacheMgr } from '../../cache/CacheMgr';
import { GameNet } from '../../net/GameNet';
import { toCount, toIdString } from '../../net/RequestGuard';
import { TerritoryController, type ITerritoryControllerOptions } from './TerritoryController';
import { ChapterTitleRewardGateway } from './ChapterTitleRewardGateway';
import { showRewardQueued } from '../../showReward/ShowRewardLauncher';
import { TerritoryChapterLoader } from './TerritoryChapterLoader';
import { TerritoryCellRepository } from './TerritoryCellRepository';
import { TerritoryChapterInfoRepository, configureTerritoryChapterInfoGateway, configureTerritoryChapterInfoStorage } from './TerritoryChapterInfoRepository';
import { GameNetTerritoryChapterInfoGateway } from './TerritoryChapterInfoGateway';
import { resolveSelectedChapter } from '../model/TerritoryChapterInfo';
import { TerritorySaveStoreAdapter, createTerritoryChapterInfoStorage } from './TerritorySaveStoreAdapter';
import { TERRITORY_DEFAULT_PLAYER_COUNT, TERRITORY_FALLBACK_WALLET } from '../model/TerritoryTexts';
import type { ITerritorySaveOwner, TerritoryWallet } from '../model/TerritorySaveStore';

type ITerritoryBattlePort = NonNullable<ITerritoryControllerOptions['battle']>;

export class TerritoryEntry {
    readonly controller: TerritoryController;
    readonly resources: IControllerResources;
    readonly saveOwner: ITerritorySaveOwner | null;
    private readonly scope = new ResourceScope('territory-page');
    private readonly chapterLoader: TerritoryChapterLoader;
    private battleSession: ZCBattleController<ZCGame> | null = null;
    private battlePayload: ITerritoryNavigateBattlePayload | null = null;

    constructor(
        context: IControllerContext,
        schedule: (callback: () => void, seconds: number) => () => void,
        battleReturnChapterId = 0,
    ) {
        const role = readRoleRow();
        this.saveOwner = role ? { roleId: toIdString(role.id), serverId: toIdString(role.selectServerId) } : null;
        const resources = createScopedResources(context, this.scope);
        this.resources = resources;
        this.chapterLoader = new TerritoryChapterLoader(resources.assets);
        let controller: TerritoryController;
        try {
            configureTerritoryChapterInfoStorage(createTerritoryChapterInfoStorage);
            configureTerritoryChapterInfoGateway(() => new GameNetTerritoryChapterInfoGateway());
            const repository = TerritoryChapterInfoRepository.instance;
            const chapters = repository.availableChapters;
            const selectedChapter = resolveSelectedChapter(battleReturnChapterId, chapters) || repository.selectedChapter;
            const cells = new TerritoryCellRepository(this);
            this.scope.defer(() => cells.cancelBattleStart());
            const model = this.createModel(this.resources, cells, () => repository.availableChapters, selectedChapter, repository);
            cells.onWriteError = (requestName, reason) => model.applyWriteError(requestName, reason);
            controller = new TerritoryController(model, this.createControllerOptions(context, schedule, cells));
        } catch (error) {
            this.chapterLoader.dispose();
            this.scope.dispose();
            throw error;
        }
        this.controller = controller;
    }

    private createModel(resources: IControllerResources, gateway: ITerritoryCellGateway,
        availableChapters: () => readonly number[], selectedChapter: number,
        chapterInfo: TerritoryChapterInfoRepository): TerritoryModel {
        return new TerritoryModel({
            loader: this.chapterLoader, gateway,
            store: new TerritorySaveStoreAdapter(this.saveOwner),
            availableChapters,
            selectedChapter,
            refreshAvailableChapters: () => chapterInfo.refresh(),
            subscribeAvailableChapters: (listener) => chapterInfo.subscribe(listener),
            walletSeed: () => this.readWallet() ?? { ...TERRITORY_FALLBACK_WALLET },
            readServerWallet: () => this.readWallet(),
            readServerIdleTimeSeconds: () => chapterInfo.current?.idleTime ?? null,
            writeServerIdleTimeSeconds: (seconds) => chapterInfo.applyIdleTime(seconds),
        });
    }

    private createControllerOptions(context: IControllerContext,
        schedule: (callback: () => void, seconds: number) => () => void,
        cells: TerritoryCellRepository): ITerritoryControllerOptions {
        return {
            context,
            battle: this.createBattlePort(context),
            cells, schedule,
            chapterTitleRewards: new ChapterTitleRewardGateway(),
            showClaimedRewards: showRewardQueued,
            roleCache: { subscribe: (caller, callback) => {
                CacheMgr.instance.setEventUpdate('CmdRole', caller, callback);
                return () => CacheMgr.instance.removeEventUpdate('CmdRole', caller, callback);
            } },
        };
    }

    private createBattlePort(context: IControllerContext): ITerritoryBattlePort {
        return {
            prepare: (payload, owner) => {
                if (payload.pve.mode === 'match') return undefined;
                this.battleSession?.dispose();
                const params = this.battleParams(payload);
                const session = createZCBattleSession(context, { owner, battle: Promise.resolve(payload.battle ?? null), params });
                this.battleSession = session;
                this.battlePayload = payload;
                return session.ready;
            },
            enter: payload => {
                if (!this.matchesPreparedBattle(payload)) return;
                const session = this.battleSession;
                this.battleSession = null;
                this.battlePayload = null;
                ProcedureManager.navigate(GameRoute.Battle, {
                    ...this.battleParams(payload), session: session?.isDisposed ? undefined : session,
                });
            },
        };
    }

    private matchesPreparedBattle(payload: ITerritoryNavigateBattlePayload): boolean {
        const prepared = this.battlePayload;
        if (!prepared) return false;
        if (payload === prepared) return true;
        return payload.battle === prepared.battle
            && payload.pve.waves === prepared.pve.waves
            && payload.pve.chapterId === prepared.pve.chapterId
            && payload.pve.territoryCellId === prepared.pve.territoryCellId
            && payload.pve.levelId === prepared.pve.levelId
            && payload.pve.mode === prepared.pve.mode;
    }

    private readWallet(): TerritoryWallet | null {
        const role = readRoleRow();
        return role ? { silver: Math.max(0, toCount(role.gold)), stamina: Math.max(0, toCount(role.end)) } : null;
    }

    private battleParams(payload: ITerritoryNavigateBattlePayload): ZCGameEntryParams {
        const { gradeProModifier, ...pve } = payload.pve;
        return { pve: { ...pve, ...(gradeProModifier ? { gradeProModifier } : {}),
            playerCount: TERRITORY_DEFAULT_PLAYER_COUNT, territorySaveOwner: this.saveOwner,
            mode: pve.mode === 'match' ? ZCGameEntryMode.Match : ZCGameEntryMode.Defence }, battle: payload.battle,
            selfRoleId: this.saveOwner?.roleId };
    }
    start(): void { this.controller.start(); }
    suspendForBattle(): boolean {
        return this.controller.suspendForBattle();
    }
    resumeAfterBattle(): void {
        this.controller.resumeAfterBattle();
    }
    dispose(): void {
        this.controller.dispose();
        GameNet.instance.removeCaller(this);
        this.chapterLoader.dispose();
        this.scope.dispose();
    }
}
