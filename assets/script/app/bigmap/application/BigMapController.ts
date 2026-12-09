import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { BATTLE_START_SETTLED, type IZCSlgBattleType, type ZCBattleStart } from '../../battle/BattleStartModel';
import { requestBattleStart, type IBattleStartRequest } from '../../battle/BattleStartService';
import { GameNet } from '../../net/GameNet';
import { BIGMAP_BATTLE_TEXT } from '../model/BigMapBattle';
import { BigMapOccupantKind, bigMapOccupantOf } from '../model/BigMapWorld';
import { normalizeBigMapRoleEvent } from '../model/BigMapCampRoleInfo';
import { BIGMAP_CAMP_MOVE_TEXT, BigMapCampMoveStatus, formatBigMapCampMoveMessage } from '../model/BigMapCampMove';
import { formatBigMapSlgMessage, BigMapSlgResultStatus } from '../model/BigMapServerState';
import { BIGMAP_BATTLE_READY, BIGMAP_MOVE_HINT, BigMapUiEvent, BigMapViewEvent, type BigMapIntentEvent, type IBigMapBattleReady, type IBigMapIntentEvent, type BigMapViewCommandEvent, BigMapViewCommand, BigMapIntent } from './BigMapEvents';
import { buildBigMapViewState, BigMapMode, type IBigMapUiState, type IBigMapViewState } from './BigMapViewState';
import type { BigMapModel, IBigMapActionFeedback, IBigMapAttackResult } from './BigMapModel';
import type { BigMapCampRepository } from './BigMapCampRepository';
import { BigMapSlgInvalidateKind, type BigMapSlgRepository } from './BigMapSlgRepository';
/** 「探索」两颗提示：没目标 / 定位成功（后半截由等级拼出来）。 */
export const BIGMAP_SEARCH_MONSTER_EMPTY = '暂无可挑战的野怪';
const BIGMAP_SEARCH_MONSTER_FOUND = '已定位到';

/**
 *可见据点查询的最小间隔（毫秒）。
 *
 *视图按 150ms 防抖后上报「当前可见城池」，拖动是「停顿—拖—停顿」的，每停顿一次就报一批；
 *每批都带全新城的话，一轮就是一条整批 `CmdSlgCampSimpleInfoReqMsg`。这里按时间封顶成
 *最快 1s 一轮：界面上占领状态最多晚 1s，请求量按时间有上界，不随手的抖动放大。
 */
export const BIGMAP_VISIBLE_REFRESH_INTERVAL_MS = 1000;

export interface IBigMapControllerOptions {
    readonly context: IControllerContext;
    readonly campRepository?: BigMapCampRepository;
    readonly slgRepository?: BigMapSlgRepository;
    readonly scope?: ResourceScope;
    readonly schedule?: (callback: () => void, milliseconds: number) => () => void;
    /** 毫秒时钟；默认 `Date.now`。可见据点查询的限速窗口按它算（测试注入可控时钟）。 */
    readonly now?: () => number;
}

/** 唯一的事件编排入口：网络/Model/UI → 状态变更 → 展示事件。 */
export class BigMapController extends ControllerBase {
    private pendingBattleType: IZCSlgBattleType | null = null;
    /** 当前在途开战请求：`failure` 用来区分「服务端已提示」与「超时/离线」。 */
    private battleRequest: IBattleStartRequest | null = null;
    private visibleCampIds: readonly number[] = [];
    private visibleCampRefreshPending = false;
    /** 上一轮可见据点查询的时间戳（限速用；`-Infinity` = 还没发过，首轮立即发）。 */
    private lastVisibleRefreshAt = -Infinity;
    /** 首次进基地的「放主城」提示只发一次，免得玩家关掉后每 500ms 又被塞回来。 */
    private mainPlacementPrompted = false;
    /** 最近一次发布对应的数据版本与秒刻度：500ms 时钟按它去重。 */
    private lastPublishedVersion = -1;
    private lastPublishedSecond = -Infinity;
    private ui: { -readonly [K in keyof IBigMapUiState]: IBigMapUiState[K] } = {
        //2026-12-08 用户口径：进大地图默认落在基地界面，世界地图从「探索」进。
        mode: BigMapMode.Base, selectedCityId: 0, selectedMonsterId: 0, selectedPlotHexId: -1, aimPlotHexId: -1, selectedBaseHexId: -1,
        pendingBuildingId: 0, pendingMoveInstanceId: 0, baseActionPending: false,
        enteringBattle: false, buildMenuVisible: false,
        campRolesVisible: false, campRoleIndex: 0, pendingCampMoveId: 0,
    };

    constructor(private readonly model: BigMapModel, private readonly options: IBigMapControllerOptions) {
        super(options.context, options.scope ?? 'bigmap-controller');
    }

    get snapshot(): IBigMapViewState { return buildBigMapViewState(this.model, this.ui); }

    start(): void {
        this.bindModelEvents();
        this.bindNetworkEvents();
        this.own(() => GameNet.instance.removeCaller(this));
        this.bindUiEvents();
        const schedule = this.options.schedule ?? ((callback: () => void, milliseconds: number) => {
            const timer = setInterval(callback, milliseconds);
            return () => clearInterval(timer);
        });
        this.own(schedule(() => this.tick(), 500));
    }

    initialize(): Promise<boolean> { return this.model.initializeSlg(); }
    refreshUnlockContext(): void { if (!this.isDisposed) this.model.refreshUnlockContext(); }

    private bindNetworkEvents(): void {
        GameNet.instance.addEvent(BATTLE_START_SETTLED, this, this.onBattleStartSettled);
        GameNet.instance.addEvent('CmdSlgGameRoleInfoBroMsg', this, this.onRoleBroadcast);
        GameNet.instance.addEvent('CmdSlgGameInfoBroMsg', this, this.onGameBroadcast);
        GameNet.instance.addEvent('CmdSlgBuildInfoBroMsg', this, this.onBuildBroadcast);
        GameNet.instance.addEvent('reconnectSuccessAndLogin', this, this.onGameBroadcast);
    }
    private onRoleBroadcast(message: unknown): void {
        const event = normalizeBigMapRoleEvent(message);
        if (event) this.model.applyRoleEvent(event);
    }
    private onGameBroadcast(): void { this.options.slgRepository?.invalidate(BigMapSlgInvalidateKind.Game); }
    private onBuildBroadcast(): void { this.options.slgRepository?.invalidate(BigMapSlgInvalidateKind.Build); }

    private bindModelEvents(): void {
        this.own(this.model.onChanged(() => this.publish()));
        if (this.options.campRepository) this.own(this.options.campRepository.onChanged(() => this.model.notifyCampChanged()));
        if (this.options.slgRepository) this.own(this.options.slgRepository.onChanged(() => this.model.syncServerBase()));
    }
    private bindUiEvents(): void {
        this.listen(BigMapUiEvent.Intent, this.onIntent);
        this.listen(BigMapUiEvent.Ready, this.onViewReady);
        this.listen(BigMapUiEvent.Disposed, this.onViewDisposed);
    }
    private onViewDisposed(): void {
        this.dispose();
    }
    private onViewReady(): void {
        this.publish();
    }
    private publish(): void {
        this.ensureMainPlacement();
        this.lastPublishedVersion = this.model.refreshVersion;
        this.lastPublishedSecond = Math.floor((this.options.now ?? Date.now)() / 1000);
        EventMgr.instance.emit(BigMapViewEvent.Render, { state: this.snapshot });
    }
    private command(command: BigMapViewCommandEvent): void {
        EventMgr.instance.emit(BigMapViewEvent.Command, { command });
    }
    private feedback(result: IBigMapActionFeedback): void {
        const message = this.resolveFeedbackMessage(result);
        if (result.status !== BigMapSlgResultStatus.Rejected && message) {
            this.command({ kind: BigMapViewCommand.Feedback, ok: result.ok, message });
        }
        if (result.ok && result.rewards?.length) {
            this.command({ kind: BigMapViewCommand.Rewards, rewards: result.rewards });
        }
    }

    private resolveFeedbackMessage(result: IBigMapActionFeedback): string {
        if (result.message !== undefined) {
            return result.message;
        }
        if (result.status === undefined) {
            return '';
        }
        return formatBigMapSlgMessage({ ok: result.ok, status: result.status, action: result.action });
    }

    private onIntent(event: IBigMapIntentEvent): void {
        const intent = event.intent;
        //视口反馈不依赖战斗/写请求锁；它只更新下次批量查询的可见集合。
        if (intent.kind === BigMapIntent.VisibleCamps) {
            const next = Array.from(new Set(intent.campIds)).filter((id) => this.model.world.cities.has(id));
            //只有「视野里出现了新的城」才算变了 —— 少掉一座城不用重拉。
            const added = next.some((id) => !this.visibleCampIds.includes(id));
            this.visibleCampIds = next;
            //新城进入视野时查一次完整快照，由 500ms 时钟统一发送；之后的增量全靠
            //`CmdSlgGameRoleInfoBroMsg`（攻击/复活/移动/出生）推送，不再按秒轮询
            //`CmdSlgCampSimpleInfoReqMsg` / `CmdSlgCampRoleInfosReqMsg`。
            if (added) this.visibleCampRefreshPending = true;
            return;
        }
        //关闭详情 / 取消选中是纯 UI 复位，必须绕过写请求锁：否则弹窗关掉后选中仍在，
        //500ms 的 tick → publish 会把它重新打开（InfoPopup 的 onClose 只发这一条意图）。
        if (intent.kind === BigMapIntent.Clear) {
            if (!this.ui.enteringBattle) this.handleIntent(intent);
            return;
        }
        if (this.ui.enteringBattle || this.ui.baseActionPending) return;
        this.handleIntent(intent);
    }
    private handleIntent(intent: BigMapIntentEvent): void {
        switch (intent.kind) {
            case BigMapIntent.WorldTap: this.selectWorld(intent.hexId); break;
            case BigMapIntent.PlotTap: this.selectPlot(intent.hexId); break;
            case BigMapIntent.PlaceConfirm: this.confirmPlacement(); break;
            case BigMapIntent.Build: this.chooseBuilding(intent.buildingKind); break;
            case BigMapIntent.Harvest: void this.runAction(() => this.model.requestHarvest(intent.instanceId)); break;
            case BigMapIntent.MoveBegin: this.beginMove(intent.instanceId); break;
            case BigMapIntent.HarvestAll: void this.runAction(() => this.model.requestHarvestAll()); break;
            case BigMapIntent.Mode: this.switchMode(intent.mode); break;
            case BigMapIntent.Primary: this.primary(); break;
            case BigMapIntent.Secondary: this.secondary(); break;
            case BigMapIntent.Clear: this.clearSelection(); this.publish(); break;
            case BigMapIntent.ToggleBuildMenu: this.ui.buildMenuVisible = !this.ui.buildMenuVisible; this.publish(); break;
            //弹窗自己关掉了（点空白）⇒ 状态也要跟着关：`buildMenuVisible` 留着 true，
            //下一次 500ms `tick → publish` 会把弹窗原样再弹回来。
            case BigMapIntent.CloseBuildMenu:
                if (!this.ui.buildMenuVisible) return;
                this.ui.buildMenuVisible = false;
                this.publish();
                break;
            case BigMapIntent.SearchMonster: this.searchMonster(); break;
            case BigMapIntent.CampRoles:
                if (this.model.cityView(this.ui.selectedCityId)?.isServerCamp) {
                    this.ui.campRolesVisible = true;
                    this.ui.campRoleIndex = 0;
                    this.publish();
                }
                break;
        }
    }

    /**
     * 首次进基地：还没有主城（联机新号服务端为空）就直接进「自选基地」放置态。
     *
     *离线档 `createBigMapBaseState` 会自动落主城，所以只有服务端基地会走到这里；
     *不这么做的话，空基地上没有任何建筑可点，玩家连「在哪建」都无从下手。
     */
    private ensureMainPlacement(): void {
        if (this.mainPlacementPrompted || this.isDisposed) return;
        if (this.ui.mode !== BigMapMode.Base) return;
        //联机基地要等第一次回包：初始化前 `buildings` 天然是空的，那时候判「没有主城」会误进放置态。
        if (!this.model.serverBaseReady) return;
        if (this.ui.pendingBuildingId !== 0 || this.ui.pendingMoveInstanceId !== 0) return;
        if (!this.model.needsMainPlacement()) return;
        this.mainPlacementPrompted = true;
        this.ui.pendingBuildingId = this.model.mainBuildingId;
        this.feedback({ ok: true, message: '选择一片空地放置主城' });
    }

    private switchMode(mode: BigMapMode): void {
        if (mode === this.ui.mode) return;
        this.ui.mode = mode;
        this.ui.buildMenuVisible = false;
        this.ui.pendingBuildingId = 0;
        this.clearSelection();
        //进基地只把镜头对准主城，不选中它：`selectedPlotHexId` 一旦有值，
        //`refreshInfoContent` 会立刻弹详情，玩家还没看清布局就被一张模态糊住。
        //多格主城占 3 格，覆盖格也带 `buildingId` —— 只认锚点格，否则镜头会飘到足迹边缘。
        const main = mode === BigMapMode.Base
            ? this.model.plotCells().find((plot) => plot.buildingId === this.model.mainBuildingId
                && plot.hexId === plot.anchorHexId)
            : null;
        this.publish();
        if (main) this.command({ kind: BigMapViewCommand.FocusBase, hexId: main.hexId });
    }
    private clearSelection(): void {
        this.ui.campRolesVisible = false;
        this.ui.campRoleIndex = 0;
        this.ui.pendingCampMoveId = 0;
        this.ui.pendingMoveInstanceId = 0;
        this.ui.aimPlotHexId = -1;
        this.ui.selectedCityId = 0;
        this.ui.selectedMonsterId = 0;
        this.ui.selectedPlotHexId = -1;
        this.ui.selectedBaseHexId = -1;
    }
    private selectWorld(hexId: number): void {
        if (this.ui.pendingCampMoveId > 0) {
            if (!this.model.canMoveToCampPos(this.ui.pendingCampMoveId, hexId)) {
                this.feedback({ ok: false, message: BIGMAP_CAMP_MOVE_TEXT.invalidPosition });
                return;
            }
            this.ui.selectedBaseHexId = hexId;
            this.publish();
            return;
        }
        const occupant = bigMapOccupantOf(this.model.world, hexId, this.model.playerBaseHexId);
        this.clearSelection();
        const roleCity = this.model.allCityViews().find((city) => city.campRoles.some((role) => role.pos === hexId));
        if (roleCity && occupant.kind !== BigMapOccupantKind.City) {
            this.ui.selectedCityId = roleCity.cityId;
            this.ui.campRolesVisible = true;
            this.ui.campRoleIndex = roleCity.campRoles.findIndex((role) => role.pos === hexId);
            this.publish();
            return;
        }
        if (occupant.kind === BigMapOccupantKind.City) {
            this.ui.selectedCityId = occupant.cityId;
            this.publish();
            if (this.model.cityView(occupant.cityId)?.isServerCamp) void this.model.refreshCampDetail(occupant.cityId);
            void this.model.refreshCityRank(occupant.cityId);
            return;
        }
        if (occupant.kind === BigMapOccupantKind.Monster) this.ui.selectedMonsterId = occupant.instanceId;
        if (occupant.kind === BigMapOccupantKind.Base) {
            if (occupant.base.isPlayer) { this.switchMode(BigMapMode.Base); this.feedback({ ok: true, message: '回到自己的基地' }); return; }
            this.feedback({ ok: false, message: '该玩家据点暂未开放' });
        }
        this.publish();
    }
    private selectPlot(hexId: number): void {
        //2026-12-08 用户口径（自选基地 UE）：拖动只负责「选落点」，落位必须点那颗 ✓。
        //所以摆放 / 搬移态在这里只记落点（`aimPlotHexId`），真正的写请求走 {@link confirmPlacement}。
        if (this.ui.pendingMoveInstanceId !== 0) {
            //点原格 = 放弃这次搬移：`selectedPlotHexId` 在拖拽期间一直是原格，所以这条判定和以前一致。
            if (hexId === this.ui.selectedPlotHexId) {
                this.ui.pendingMoveInstanceId = 0;
                this.ui.aimPlotHexId = -1;
                this.publish();
                return;
            }
            this.ui.aimPlotHexId = hexId;
            this.publish();
            return;
        }
        if (this.ui.pendingBuildingId !== 0) {
            this.ui.aimPlotHexId = hexId;
            this.publish();
            return;
        }
        this.ui.selectedPlotHexId = hexId;
        this.ui.buildMenuVisible = this.model.plotDetail(hexId) === null;
        this.publish();
    }

    /**
     * 点 ✓ 落位：建造 / 搬移共用唯一入口。
     *
     *落点是松手时吸附的 `aimPlotHexId`；没吸到格（点在场外）就不发写请求，
     *免得「什么都没选就点确认」直接报一条服务端错误。
     */
    private confirmPlacement(): void {
        const hexId = this.ui.aimPlotHexId;
        if (hexId < 0) return;
        const moveId = this.ui.pendingMoveInstanceId;
        if (moveId !== 0) {
            void this.runAction(() => this.model.requestMove(moveId, hexId), () => {
                this.ui.pendingMoveInstanceId = 0;
                this.ui.aimPlotHexId = -1;
            });
            return;
        }
        const id = this.ui.pendingBuildingId;
        if (id === 0) return;
        void this.runAction(() => this.model.requestBuild(hexId, id), () => {
            this.ui.pendingBuildingId = 0;
            this.ui.aimPlotHexId = -1;
        });
    }

    /**
     *长按建筑进入移建态：不要求先选中，直接把 pendingMove 指向该实例。
     *
     *与卡片「移动」按钮（secondary）共用同一个 pendingMoveInstanceId，后续松手落点仍走
     *{@link selectPlot} 的 move 分支（requestMove），不另开一条写链路。
     */
    private beginMove(instanceId: number): void {
        if (instanceId === 0) return;
        if (!this.model.plotCells().some((plot) => plot.instanceId === instanceId)) return;
        this.ui.pendingMoveInstanceId = this.ui.pendingMoveInstanceId === instanceId ? 0 : instanceId;
        this.publish();
    }

    private chooseBuilding(kind: number): void {
        if (kind === -1) { void this.runAction(() => this.model.requestUnlockBuildQueue()); return; }
        const entry = this.model.buildMenu().find((row) => row.kind === kind);
        if (!entry) return;
        if (!entry.unlocked || entry.buildingId === 0) { this.feedback({ ok: false, message: entry.reason }); return; }
        const picking = this.ui.pendingBuildingId === entry.buildingId;
        this.ui.pendingBuildingId = picking ? 0 : entry.buildingId;
        this.ui.buildMenuVisible = false;
        this.publish();
        this.feedback({ ok: true, message: picking ? '已取消选择' : `点击空地放置${entry.name}` });
    }
    private primary(): void {
        if (this.ui.pendingCampMoveId > 0) {
            const campId = this.ui.pendingCampMoveId;
            const pos = this.ui.selectedBaseHexId;
            if (!this.model.canMoveToCampPos(campId, pos)) return;
            void this.runAction(async () => {
                const result = await this.model.requestMoveCamp(campId, pos);
                return {
                    ok: result.ok,
                    status: result.status === BigMapCampMoveStatus.Rejected
                        ? BigMapSlgResultStatus.Rejected
                        : result.ok
                            ? BigMapSlgResultStatus.Ok
                            : BigMapSlgResultStatus.Failed,
                    message: formatBigMapCampMoveMessage(result.status),
                };
            }, () => this.clearSelection());
            return;
        }
        if (this.ui.campRolesVisible) {
            const campId = this.ui.selectedCityId;
            if (!this.model.canMoveToCamp(campId)) return;
            this.clearSelection();
            this.ui.pendingCampMoveId = campId;
            this.publish();
            this.feedback({ ok: true, message: BIGMAP_CAMP_MOVE_TEXT.pickHint });
            return;
        }
        if (this.ui.mode === BigMapMode.Base) {
            const detail = this.model.plotDetail(this.ui.selectedPlotHexId);
            if (detail) void this.runAction(() => detail.queueSlotIndex >= 0
                ? this.model.requestCancelQueue(detail.queueSlotIndex) : this.model.requestUpgrade(detail.instanceId));
        } else if (this.ui.selectedCityId !== 0) {
            this.startAttack(this.model.requestAttackCity(this.ui.selectedCityId));
        } else if (this.ui.selectedMonsterId !== 0) {
            this.startAttack(this.model.requestAttackMonster(this.ui.selectedMonsterId));
        } else this.feedback({ ok: false, message: '先在地图上选一座城池或一只野怪' });
    }

    private startAttack(result: IBigMapAttackResult): void {
        const target = result.battle;
        if (!target) {
            this.feedback(result);
            return;
        }
        this.ui.baseActionPending = true;
        this.publish();
        try {
            this.resources.sessionAssets.pauseWarmup?.();
            this.pendingBattleType = target.battleType;
            this.battleRequest = requestBattleStart(target.battleType, [String(target.targetConfigId)]);
        } catch {
            this.pendingBattleType = null;
            this.battleRequest = null;
            this.ui.baseActionPending = false;
            this.model.finishBattleRequest();
            this.feedback({ ok: false, message: BIGMAP_BATTLE_TEXT.failed });
        }
    }

    private onBattleStartSettled(battle: ZCBattleStart | null): void {
        const battleType = this.pendingBattleType;
        if (battleType === null) return;
        //服务端拒绝时 `CmdTips` 已经弹过原因（体力/城池状态等），这里不再补第二条通用失败提示；
        //超时 / 离线没有服务端文案，仍要本地兜底。
        const rejected = this.battleRequest?.failure === 'server_error';
        this.pendingBattleType = null;
        this.battleRequest = null;
        this.ui.baseActionPending = false;
        this.ui.enteringBattle = !!battle;
        this.model.finishBattleRequest();
        if (battle) {
            EventMgr.instance.emit(BIGMAP_BATTLE_READY, { battle, battleType } satisfies IBigMapBattleReady);
        } else if (!rejected) {
            this.feedback({ ok: false, message: BIGMAP_BATTLE_TEXT.failed });
        }
    }
    private secondary(): void {
        if (this.ui.pendingCampMoveId > 0) { this.clearSelection(); this.publish(); return; }
        if (this.ui.campRolesVisible) {
            const count = this.model.cityView(this.ui.selectedCityId)?.campRoles.length ?? 0;
            this.ui.campRoleIndex = count > 0 ? (this.ui.campRoleIndex + 1) % count : 0;
            this.publish();
            return;
        }
        if (this.ui.mode === BigMapMode.Base) {
            const detail = this.model.plotDetail(this.ui.selectedPlotHexId);
            if (!detail) return;
            if (detail.stored > 0 || this.model.canCollectBuilding(detail.buildingId)) {
                void this.runAction(() => this.model.requestHarvest(detail.instanceId)); return;
            }
            if (detail.queueSlotIndex >= 0) return;
            this.ui.pendingMoveInstanceId = this.ui.pendingMoveInstanceId === detail.instanceId ? 0 : detail.instanceId;
            this.publish();
            if (this.ui.pendingMoveInstanceId !== 0) this.feedback({ ok: true, message: BIGMAP_MOVE_HINT });
            return;
        }
        const target = this.ui.selectedCityId ? this.model.cityView(this.ui.selectedCityId) : this.model.monsterView(this.ui.selectedMonsterId);
        if (target) this.command({ kind: BigMapViewCommand.FocusWorld, hexId: target.hexId });
    }

    /**
     *选中态和「点地图上的野怪」走同一条路（`selectedMonsterId` + `focusWorld`），
     *所以定位完弹出来的详情面板、攻打按钮都是现成的，不用另开一套。
     */
    private searchMonster(): void {
        const target = this.model.bestMonsterToFarm();
        if (!target) {
            this.feedback({ ok: false, message: BIGMAP_SEARCH_MONSTER_EMPTY });
            return;
        }
        this.clearSelection();
        this.ui.selectedMonsterId = target.instanceId;
        this.ui.mode = BigMapMode.World;
        this.ui.pendingBuildingId = 0;
        this.ui.buildMenuVisible = false;
        this.publish();
        this.command({ kind: BigMapViewCommand.FocusWorld, hexId: target.hexId });
        this.feedback({ ok: true, message: `${BIGMAP_SEARCH_MONSTER_FOUND}Lv.${target.level}` });
    }

    private async runAction(action: () => Promise<IBigMapActionFeedback>, onSuccess?: () => void): Promise<void> {
        if (this.ui.baseActionPending || this.ui.enteringBattle) return;
        this.ui.baseActionPending = true;
        this.publish();
        try {
            const result = await action();
            if (this.isDisposed) return;
            if (result.ok) onSuccess?.();
            this.feedback(result);
        } catch {
            if (!this.isDisposed) this.feedback({ ok: false, message: '操作失败，请重试' });
        } finally {
            this.ui.baseActionPending = false;
            if (!this.isDisposed) this.publish();
        }
    }
    cancelEnteringBattle(): void {
        if (this.isDisposed || !this.ui.enteringBattle) return;
        this.ui.enteringBattle = false;
        this.publish();
    }
    private tick(): void {
        this.options.slgRepository?.tick();
        this.model.tick(false);
        //500ms 时钟只合并「新视野」触发的那一次查询，不再周期性重拉据点列表；
        //时钟本身仍负责 SLG 倒计时 / 本地时序与视图发布。
        if (this.ui.mode === BigMapMode.World && !this.ui.enteringBattle && this.visibleCampRefreshPending) {
            void this.refreshVisibleCamps();
        }
        //倒计时按秒变，数据没变时不重复全量构视图 / 全量重绘。
        const second = Math.floor((this.options.now ?? Date.now)() / 1000);
        if (this.model.refreshVersion !== this.lastPublishedVersion || second !== this.lastPublishedSecond) this.publish();
    }
    private refreshVisibleCamps(): Promise<void> {
        //限速：距上一轮不足 1s 时只更新集合、不发请求 —— `pending` 保持 true，
        //下个 500ms 时钟再判一次（拖动中连续上报合并成一轮）。
        const now = (this.options.now ?? Date.now)();
        if (now - this.lastVisibleRefreshAt < BIGMAP_VISIBLE_REFRESH_INTERVAL_MS) return Promise.resolve();
        this.lastVisibleRefreshAt = now;
        this.visibleCampRefreshPending = false;
        if (this.visibleCampIds.length === 0) return Promise.resolve();
        return this.model.refreshVisibleCamps(this.visibleCampIds);
    }
    dispose(): void {
        // 先断输入，再释放作用域（由共享或各自 ResourceScope 幂等收尾，不再手写 isDisposed 防重入）。
        this.releaseInputs();
        this.pendingBattleType = null;
        this.battleRequest = null;
        this.model.dispose();
        super.dispose();
    }
}
