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
import { CacheMgr } from '../../net/CacheMgr';
import { GameNet } from '../../net/GameNet';
import { toCount, toIdString } from '../../net/RequestGuard';
import { TerritoryController, type ITerritoryControllerOptions } from './TerritoryController';
import { TerritoryChapterLoader } from './TerritoryChapterLoader';
import { TerritoryCellRepository } from './TerritoryCellRepository';
import { TerritoryChapterInfoRepository } from './TerritoryChapterInfoRepository';
import { resolveSelectedChapter } from '../model/TerritoryChapterInfo';
import { TerritorySaveStoreAdapter } from './TerritorySaveStoreAdapter';
import { TERRITORY_DEFAULT_PLAYER_COUNT, TERRITORY_FALLBACK_WALLET } from '../model/TerritoryTexts';
import type { ITerritorySaveOwner, TerritoryWallet } from '../model/TerritorySaveStore';

type ITerritoryBattlePort = NonNullable<ITerritoryControllerOptions['battle']>;

/**
 * Composition root, one instance per mounted chapter page.
 *
 * 页面 scope、Model、Controller、Repository 全在这里装配一次：Model 由本类构造后交给
 * Controller 消费，Controller 不再参与装配；页面 scope 也归本类，销毁时统一释放。
 */
export class TerritoryEntry {
    readonly controller: TerritoryController;
    /** 页面作用域下的展示资源；章节美术（Model）与地块 / 宝箱 / 云（View）共用这一个 scope。 */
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
            const repository = TerritoryChapterInfoRepository.instance;
            const chapters = repository.availableChapters;
            // 战斗返回只覆盖本次进图。不可切的章节和普通登录沿用服务端选择。
            const selectedChapter = resolveSelectedChapter(battleReturnChapterId, chapters) || repository.selectedChapter;
            // caller 在构造时注入（本页宿主）：仓储本身就是网关端口，不再套一层转发 lambda。
            const cells = new TerritoryCellRepository(this);
            this.scope.defer(() => cells.cancelBattleStart());
            const model = this.createModel(this.resources, cells, chapters, selectedChapter);
            // 写请求被服务端拒绝时下发的是 `CmdTips`、**不派发 Rsp 事件** ⇒ 业务侧收不到任何
            // 信号，只能等 5 秒硬超时（玩家看到的是「菊花一直转」）。仓储把 `fErrorCallback`
            // 接出来，这里直接回灌 Model 当场收尾。
            cells.onWriteError = (requestName, reason) => model.applyWriteError(requestName, reason);
            controller = new TerritoryController(model, this.createControllerOptions(context, schedule, cells));
        } catch (error) {
            // 装配失败时本类不会再被持有，页面 scope 必须当场释放，否则章节美术引用漏到场景卸载。
            this.chapterLoader.dispose();
            this.scope.dispose();
            throw error;
        }
        this.controller = controller;
    }

    private createModel(resources: IControllerResources, gateway: ITerritoryCellGateway,
        chapters: readonly number[], selectedChapter: number): TerritoryModel {
        return new TerritoryModel({
            loader: this.chapterLoader, gateway,
            store: new TerritorySaveStoreAdapter(this.saveOwner),
            availableChapters: chapters,
            selectedChapter,
            walletSeed: () => this.readWallet() ?? { ...TERRITORY_FALLBACK_WALLET },
            readServerWallet: () => this.readWallet(),
            // 章节级挂机起点只读账号单例（登录后已拉过一次），Model 不再重复发 Info 请求。
            readServerIdleTimeSeconds: () => TerritoryChapterInfoRepository.instance.current?.idleTime ?? null,
            // 领奖回包的 `idleTime` 是新起点：写回单例，弹窗 / 金币车下一次读就是新值。
            writeServerIdleTimeSeconds: (seconds) => TerritoryChapterInfoRepository.instance.applyIdleTime(seconds),
        });
    }

    private createControllerOptions(context: IControllerContext,
        schedule: (callback: () => void, seconds: number) => () => void,
        cells: TerritoryCellRepository): ITerritoryControllerOptions {
        return {
            context,
            battle: this.createBattlePort(context),
            cells, schedule,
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

    /**
     * 校验 `EnterBattle` 意图是否对应最近一次 `prepare` 预加载的战斗。
     *
     * 视图在 `onNavigateToBattle` 中会浅拷贝 `payload` 以写入 `pve.territoryCamera`
     * （保留进战前的领地相机位置），`enter` 收到的不再是同一外层引用；
     * 仅做引用判等会把首领关 / 怪物宝箱直进战场的导航静默丢弃，触发过场 6 秒超时退回领地。
     */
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
    dispose(): void {
        this.controller.dispose();
        GameNet.instance.removeCaller(this);
        this.chapterLoader.dispose();
        this.scope.dispose();
    }
}
