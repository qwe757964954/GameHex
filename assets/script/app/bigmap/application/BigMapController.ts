import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { BATTLE_START_SETTLED, type IZCSlgBattleType, type ZCBattleStart } from '../../battle/BattleStartModel';
import { requestBattleStart, type IBattleStartRequest } from '../../battle/BattleStartService';
import { GameNet } from '../../net/GameNet';
import { NetFailureReason } from '../../net/RequestGuard';
import { BIGMAP_BATTLE_TEXT } from '../model/BigMapBattle';
import { BigMapOccupantKind, bigMapHexDistance, bigMapOccupantOf } from '../model/BigMapWorld';
import { normalizeBigMapRoleEvent } from '../model/BigMapCampRoleInfo';
import { BIGMAP_CAMP_MOVE_TEXT, BigMapCampMoveStatus, formatBigMapCampMoveMessage } from '../model/BigMapCampMove';
import { formatBigMapSlgMessage, BigMapSlgResultStatus } from '../model/BigMapServerState';
import { BIGMAP_BATTLE_READY, BIGMAP_EDIT_LINEUP, BIGMAP_OPEN_RALLY, BIGMAP_OPEN_RALLY_AUTO_JOIN, BIGMAP_OPEN_RALLY_LIST, BIGMAP_MOVE_HINT, BigMapUiEvent, BigMapViewEvent, createBigMapEventScope, type BigMapIntentEvent, type IBigMapBattleReady, type IBigMapIntentEvent, type BigMapViewCommandEvent, BigMapViewCommand, BigMapIntent, type IBigMapOpenRally, type IBigMapOpenRallyPanel } from './BigMapEvents';
import { buildBigMapViewState, BigMapMode, type IBigMapUiState, type IBigMapViewState } from './BigMapViewState';
import type { BigMapModel, IBigMapActionFeedback, IBigMapAttackResult } from './BigMapModel';
import { BIGMAP_CAMP_REFRESH_SECONDS, type BigMapCampRepository } from './BigMapCampRepository';
import { BigMapSlgInvalidateKind, type BigMapSlgRepository } from './BigMapSlgRepository';

export const BIGMAP_SEARCH_MONSTER_EMPTY = '暂无可挑战的野怪';
const BIGMAP_SEARCH_MONSTER_FOUND = '已定位到';

export const BIGMAP_VISIBLE_REFRESH_INTERVAL_MS = 1000;
export const BIGMAP_VISIBLE_POLL_INTERVAL_MS = BIGMAP_CAMP_REFRESH_SECONDS * 1000;

export interface IBigMapControllerOptions {
    readonly context: IControllerContext;
    readonly returnHexId?: number;
    readonly campRepository?: BigMapCampRepository;
    readonly slgRepository?: BigMapSlgRepository;
    readonly scope?: ResourceScope;
    readonly schedule?: (callback: () => void, milliseconds: number) => () => void;

    readonly now?: () => number;

    readonly strictEvents?: boolean;
}

export class BigMapController extends ControllerBase {

    readonly eventScope = createBigMapEventScope();
    private battleReturnHexId?: number;
    private pendingBattleType: IZCSlgBattleType | null = null;

    private battleRequest: IBattleStartRequest | null = null;
    private visibleCampIds: readonly number[] = [];
    private visibleCampRefreshPending = false;

    private lastVisibleRefreshAt = -Infinity;
    private lastVisiblePollAt = -Infinity;

    private mainPlacementPrompted = false;

    private battleSuspended = false;
    private stopTick: (() => void) | null = null;
    private lastPublishedVersion = -1;
    private lastPublishedSecond = -Infinity;
    private ui: { -readonly [K in keyof IBigMapUiState]: IBigMapUiState[K] } = {

        mode: BigMapMode.Base, selectedCityId: 0, selectedMonsterId: 0, selectedPlotHexId: -1, aimPlotHexId: -1, selectedBaseHexId: -1,
        pendingBuildingId: 0, pendingMoveInstanceId: 0, baseActionPending: false,
        enteringBattle: false, buildMenuVisible: false,
        campRolesVisible: false, campRoleIndex: 0, campRoleId: '', confirmingPlayerAttack: false, pendingCampMoveId: 0,
        campMoveTargetValid: false, selectedOtherBaseHexId: -1, otherBaseDefenseVisible: false,
    };

    constructor(private readonly model: BigMapModel, private readonly options: IBigMapControllerOptions) {
        super(options.context, options.scope ?? 'bigmap-controller');
    }

    get snapshot(): IBigMapViewState { return buildBigMapViewState(this.model, this.ui); }

    start(): void {
        if (this.options.returnHexId !== undefined) this.ui.mode = BigMapMode.World;
        this.bindModelEvents();
        this.bindNetworkEvents();
        this.own(() => GameNet.instance.removeCaller(this));
        this.bindUiEvents();
        this.startTick();
        this.own(() => this.stopTick?.());
    }

    private startTick(): void {
        const schedule = this.options.schedule ?? ((callback: () => void, milliseconds: number) => {
            const timer = setInterval(callback, milliseconds);
            return () => clearInterval(timer);
        });
        this.stopTick = schedule(() => this.tick(), 500);
    }

    suspendForBattle(): void {
        this.battleSuspended = true;
        this.stopTick?.();
        this.stopTick = null;
        EventMgr.instance.offTarget(this);
        GameNet.instance.removeCaller(this);
    }

    resumeAfterBattle(returnHexId?: number): void {
        this.battleSuspended = false;
        this.ui.enteringBattle = false;
        this.ui.baseActionPending = false;
        this.clearSelection();
        this.ui.mode = BigMapMode.World;
        this.bindNetworkEvents();
        this.bindUiEvents();
        this.startTick();
        this.publish();
        if (returnHexId !== undefined) this.command({ kind: BigMapViewCommand.FocusWorld, hexId: returnHexId });
        this.options.slgRepository?.invalidate(BigMapSlgInvalidateKind.Game);
        this.options.campRepository?.invalidate(this.visibleCampIds);
        this.visibleCampRefreshPending = true;
        this.lastVisibleRefreshAt = -Infinity;
        void this.refreshVisibleCamps();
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
    private onGameBroadcast(): void {
        this.options.slgRepository?.invalidate(BigMapSlgInvalidateKind.Game);
        if (this.visibleCampIds.length === 0) return;
        this.options.campRepository?.invalidate(this.visibleCampIds);
        this.visibleCampRefreshPending = true;
    }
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
    private acceptsEventScope(scope?: string): boolean {
        return this.options.strictEvents ? scope === this.eventScope : (!scope || scope === this.eventScope);
    }
    private onViewDisposed(event?: { readonly scope?: string }): void {
        if (!this.acceptsEventScope(event?.scope)) return;
        this.dispose();
    }
    private onViewReady(event?: { readonly scope?: string }): void {
        if (!this.acceptsEventScope(event?.scope)) return;
        this.publish();
        if (this.options.returnHexId !== undefined) {
            this.command({ kind: BigMapViewCommand.FocusWorld, hexId: this.options.returnHexId });
        }
    }
    private publish(): void {
        if (this.battleSuspended) return;
        this.ensureMainPlacement();

        if (this.ui.campRolesVisible) {
            const roles = this.model.cityView(this.ui.selectedCityId)?.campRoles ?? [];
            if (this.ui.campRoleId) {
                this.ui.campRoleIndex = roles.findIndex(role => role.roleId === this.ui.campRoleId);
            } else {
                this.ui.campRoleId = roles[this.ui.campRoleIndex]?.roleId ?? '';
            }
        }
        this.lastPublishedVersion = this.model.refreshVersion;
        this.lastPublishedSecond = Math.floor((this.options.now ?? Date.now)() / 1000);
        EventMgr.instance.emit(BigMapViewEvent.Render, { state: this.snapshot, scope: this.eventScope });
    }
    private command(command: BigMapViewCommandEvent): void {
        if (this.battleSuspended) return;
        EventMgr.instance.emit(BigMapViewEvent.Command, { command, scope: this.eventScope });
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
        if (!this.acceptsEventScope(event.scope)) return;
        const intent = event.intent;

        if (intent.kind === BigMapIntent.VisibleCamps) {
            const next = Array.from(new Set(intent.campIds)).filter((id) => this.model.world.cities.has(id));

            const added = next.some((id) => !this.visibleCampIds.includes(id));
            this.visibleCampIds = next;

            if (added) this.visibleCampRefreshPending = true;
            return;
        }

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

            case BigMapIntent.CloseBuildMenu:
                if (!this.ui.buildMenuVisible) return;
                this.ui.buildMenuVisible = false;
                this.publish();
                break;
            case BigMapIntent.SearchMonster: this.searchMonster(); break;
            case BigMapIntent.OpenRallyList:
                EventMgr.instance.emit(BIGMAP_OPEN_RALLY_LIST, { scope: this.eventScope } satisfies IBigMapOpenRallyPanel);
                break;
            case BigMapIntent.OpenRallyAutoJoin:
                EventMgr.instance.emit(BIGMAP_OPEN_RALLY_AUTO_JOIN, { scope: this.eventScope } satisfies IBigMapOpenRallyPanel);
                break;
            case BigMapIntent.EditLineup:
                EventMgr.instance.emit(BIGMAP_EDIT_LINEUP, { scope: this.eventScope } satisfies IBigMapOpenRallyPanel);
                break;
            case BigMapIntent.AttackPlayer:
                if (this.ui.campRolesVisible && intent.roleId && this.ui.campRoleId === intent.roleId) {
                    const role = this.model.cityView(this.ui.selectedCityId)?.campRoles[this.ui.campRoleIndex];
                    if (role?.roleId !== intent.roleId || this.model.playerAttackReason(role)) return;
                    this.ui.confirmingPlayerAttack = true;
                    this.publish();
                }
                break;
            case BigMapIntent.CampRoles:
                if (this.model.cityView(this.ui.selectedCityId)?.isServerCamp) {
                    this.ui.campRolesVisible = true;
                    this.ui.campRoleId = '';
                    this.ui.confirmingPlayerAttack = false;
                    this.ui.campRoleIndex = 0;
                    this.publish();
                }
                break;
            case BigMapIntent.ViewBaseDefense:
                if (this.ui.selectedOtherBaseHexId >= 0) {
                    this.ui.otherBaseDefenseVisible = true;
                    this.publish();
                }
                break;
            case BigMapIntent.EnterOtherBase:
                if (this.ui.selectedOtherBaseHexId >= 0) {
                    this.switchMode(BigMapMode.Base);
                    this.feedback({ ok: true, message: '进入基地视图（当前仅支持查看自己的基地）' });
                }
                break;
            case BigMapIntent.AttackOtherBase: this.attackOtherBase(); break;
            // 「迁城」按钮先弹通用确认弹窗，由页面消费；确定后另发 Primary 才执行请求。
            case BigMapIntent.ConfirmCampMove: break;
        }
    }
    private attackOtherBase(): void {
        const hexId = this.ui.selectedOtherBaseHexId;
        if (hexId < 0) return;
        const role = this.model.allCityViews().flatMap((city) => city.campRoles
            .filter((entry) => entry.pos === hexId && entry.roleId !== this.model.selfRoleId)
            .map((entry) => ({ cityId: city.cityId, roleId: entry.roleId })))[0];
        if (role) {
            this.startAttack(this.model.requestAttackPlayer(role.cityId, role.roleId));
            return;
        }
        const cities = this.model.allCityViews().filter((city) => city.canAttack);
        cities.sort((a, b) => bigMapHexDistance(this.model.world.rows, this.model.world.cols, hexId, a.hexId)
            - bigMapHexDistance(this.model.world.rows, this.model.world.cols, hexId, b.hexId));
        const nearest = cities[0];
        if (!nearest) {
            this.feedback({ ok: false, message: '该玩家据点暂未开放' });
            return;
        }
        this.startAttack(this.model.requestAttackCity(nearest.cityId));
    }

    private ensureMainPlacement(): void {
        if (this.mainPlacementPrompted || this.isDisposed) return;
        if (this.ui.mode !== BigMapMode.Base) return;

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

        const main = mode === BigMapMode.Base
            ? this.model.plotCells().find((plot) => plot.buildingId === this.model.mainBuildingId
                && plot.hexId === plot.anchorHexId)
            : null;
        this.publish();
        if (main) this.command({ kind: BigMapViewCommand.FocusBase, hexId: main.hexId });
    }
    private clearSelection(): void {
        this.ui.campRolesVisible = false;
        this.ui.campRoleId = '';
        this.ui.confirmingPlayerAttack = false;
        this.ui.campRoleIndex = 0;
        this.ui.pendingCampMoveId = 0;
        this.ui.campMoveTargetValid = false;
        this.ui.pendingMoveInstanceId = 0;
        this.ui.aimPlotHexId = -1;
        this.ui.selectedCityId = 0;
        this.ui.selectedMonsterId = 0;
        this.ui.selectedPlotHexId = -1;
        this.ui.selectedBaseHexId = -1;
        this.ui.selectedOtherBaseHexId = -1;
        this.ui.otherBaseDefenseVisible = false;
    }
    private selectWorld(hexId: number): void {
        if (this.ui.pendingCampMoveId > 0) {
            // 橙色取消按钮与建筑虚影已移除，再点同一格即退出选点态。
            if (hexId === this.ui.selectedBaseHexId) {
                this.clearSelection();
                this.publish();
                return;
            }
            // 任意空地块都进选点态：合法格描绿、非法格描灰并置灰「迁城」按钮，
            // 不再点一下就 Toast 拒绝（用户口径：地块描绿，不可迁城按钮置灰）。
            this.ui.selectedBaseHexId = hexId;
            this.ui.campMoveTargetValid = this.model.canMoveToCampPos(this.ui.pendingCampMoveId, hexId);
            this.publish();
            return;
        }
        const occupant = bigMapOccupantOf(this.model.world, hexId, this.model.playerBaseHexId);
        this.clearSelection();
        const roleCity = this.model.allCityViews().find((city) => city.campRoles.some((role) => role.pos === hexId));

        const cityAnchor = occupant.kind === BigMapOccupantKind.City
            && this.model.world.cities.get(occupant.cityId)?.anchorHexId === hexId;
        if (roleCity && !cityAnchor && hexId !== this.model.playerBaseHexId) {
            this.ui.selectedCityId = roleCity.cityId;
            this.ui.campRolesVisible = true;
            this.ui.campRoleIndex = roleCity.campRoles.findIndex((role) => role.pos === hexId);
            this.publish();
            return;
        }
        if (occupant.kind === BigMapOccupantKind.City
            && hexId === this.model.world.cities.get(occupant.cityId)?.anchorHexId) {
            this.ui.selectedCityId = occupant.cityId;
            this.publish();
            if (this.model.cityView(occupant.cityId)?.isServerCamp) void this.model.refreshCampDetail(occupant.cityId);
            void this.model.refreshCityRank(occupant.cityId);
            return;
        }
        if (occupant.kind === BigMapOccupantKind.Monster) this.ui.selectedMonsterId = occupant.instanceId;
        if (occupant.kind === BigMapOccupantKind.Base) {
            if (occupant.base.isPlayer) { this.switchMode(BigMapMode.Base); this.feedback({ ok: true, message: '回到自己的基地' }); return; }
            this.ui.selectedOtherBaseHexId = hexId;
        }
        if (occupant.kind === BigMapOccupantKind.Empty || occupant.kind === BigMapOccupantKind.City) {
            // 直接点空白格（含城池占地内非 anchor 格）即进入迁城选点态：只留地块描边 + 绿色迁城按钮，
            // 目标据点优先取该格所属的可迁城据点，否则回退玩家据点或首个可迁城据点；
            // 不在可迁城范围内的格仍选中，按钮置灰（由视图表达合法性）。
            const region = this.model.territoryRegions().find((item) => item.hexIds.includes(hexId));
            const campId = region && this.model.canMoveToCamp(region.id) ? region.id
                : this.model.playerCampId > 0 && this.model.canMoveToCamp(this.model.playerCampId)
                    ? this.model.playerCampId
                    : this.model.allCityViews().find((city) => this.model.canMoveToCamp(city.cityId))?.cityId ?? 0;
            if (campId > 0) {
                this.ui.pendingCampMoveId = campId;
                this.ui.selectedBaseHexId = hexId;
                this.ui.campMoveTargetValid = this.model.canMoveToCampPos(campId, hexId);
            }
        }
        this.publish();
    }
    private selectPlot(hexId: number): void {

        if (this.ui.pendingMoveInstanceId !== 0) {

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
        this.ui.selectedPlotHexId = this.model.plotAnchorHexId(hexId);
        this.ui.buildMenuVisible = this.model.plotDetail(hexId) === null;
        this.publish();
    }

    private confirmPlacement(): void {
        const hexId = this.ui.aimPlotHexId;
        if (hexId < 0) return;
        const moveId = this.ui.pendingMoveInstanceId;
        if (moveId !== 0) {
            void this.runAction(() => this.model.requestMove(moveId, hexId), () => {
                this.ui.pendingMoveInstanceId = 0;
                const moved = this.model.plotCells().find(plot => plot.instanceId === moveId && plot.hexId === plot.anchorHexId);
                if (moved) this.ui.selectedPlotHexId = moved.hexId;
                this.ui.aimPlotHexId = -1;
            });
            return;
        }
        const id = this.ui.pendingBuildingId;
        if (id === 0) return;
        const clearPlacement = (): void => {
            this.ui.pendingBuildingId = 0;
            this.ui.aimPlotHexId = -1;
        };
        // 成功或失败都退出摆放态：服务端拒绝（如建筑未解锁）时不能把玩家卡在落点确认里。
        void this.runAction(() => this.model.requestBuild(hexId, id), clearPlacement, clearPlacement);
    }

    private beginMove(instanceId: number): void {
        if (instanceId === 0) return;
        const anchor = this.model.plotCells().find(plot => plot.instanceId === instanceId && plot.hexId === plot.anchorHexId);
        if (!anchor) return;
        this.ui.selectedPlotHexId = anchor.hexId;
        this.ui.aimPlotHexId = -1;
        this.ui.pendingMoveInstanceId = this.ui.pendingMoveInstanceId === instanceId ? 0 : instanceId;
        this.publish();
    }

    private chooseBuilding(kind: number): void {
        if (kind === -1) { void this.runAction(() => this.model.requestUnlockBuildQueue()); return; }
        const entry = this.model.buildMenu().find((row) => row.kind === kind);
        if (!entry) return;
        // 未解锁建筑在建造列表里已置灰拦截（点击无反馈），这里只做防御性静默拒绝。
        if (!entry.unlocked || entry.buildingId === 0) return;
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
            const campName = this.model.cityView(campId)?.name ?? '';
            void this.runAction(async () => {
                const result = await this.model.requestMoveCamp(campId, pos);
                if (result.ok) this.command({ kind: BigMapViewCommand.CampMoveBuilt, hexId: pos });
                return {
                    ok: result.ok,
                    status: result.status === BigMapCampMoveStatus.Rejected
                        ? BigMapSlgResultStatus.Rejected
                        : result.ok
                            ? BigMapSlgResultStatus.Ok
                            : BigMapSlgResultStatus.Failed,
                    message: formatBigMapCampMoveMessage(result.status, campName),
                };
            }, () => this.clearSelection());
            return;
        }
        if (this.ui.campRolesVisible) {
            const campId = this.ui.selectedCityId;
            if (this.ui.confirmingPlayerAttack) {
                this.startAttack(this.model.requestAttackPlayer(campId, this.ui.campRoleId));
                return;
            }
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
            this.primaryMonster();
        } else this.feedback({ ok: false, message: '先在地图上选一座城池或一只野怪' });
    }

    private primaryMonster(): void {
        const monster = this.model.monsterView(this.ui.selectedMonsterId);
        if (!monster) return;
        if (monster.rallyOpen) {
            if (!monster.canAttack) {
                this.feedback({ ok: false, message: monster.attackReason || BIGMAP_BATTLE_TEXT.monsterUnavailable });
                return;
            }
            EventMgr.instance.emit(BIGMAP_OPEN_RALLY, {
                monsterId: monster.monsterId, instanceId: monster.instanceId, scope: this.eventScope,
            } satisfies IBigMapOpenRally);
            return;
        }
        this.startAttack(this.model.requestAttackMonster(this.ui.selectedMonsterId));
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
            this.battleReturnHexId = 'pos' in target ? target.pos : undefined;
            const id = 'roleId' in target ? target.roleId : String(target.targetConfigId);
            this.battleRequest = requestBattleStart(target.battleType, [id], this);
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

        const rejected = this.battleRequest?.failure === NetFailureReason.ServerError;
        this.pendingBattleType = null;
        this.battleRequest = null;
        this.ui.baseActionPending = false;
        this.ui.enteringBattle = !!battle;
        this.model.finishBattleRequest();
        if (battle) {
            EventMgr.instance.emit(BIGMAP_BATTLE_READY, {
                battle, battleType, returnHexId: this.battleReturnHexId,
            } satisfies IBigMapBattleReady);
        } else if (!rejected) {
            this.feedback({ ok: false, message: BIGMAP_BATTLE_TEXT.failed });
        }
    }
    private secondary(): void {
        if (this.ui.pendingCampMoveId > 0) { this.clearSelection(); this.publish(); return; }
        if (this.ui.campRolesVisible) {
            if (this.ui.confirmingPlayerAttack) {
                this.ui.confirmingPlayerAttack = false;
            } else {
                const count = this.model.cityView(this.ui.selectedCityId)?.campRoles.length ?? 0;
                this.ui.campRoleId = '';
                this.ui.campRoleIndex = count > 0 ? (this.ui.campRoleIndex + 1) % count : 0;
            }
            this.publish();
            return;
        }
        if (this.ui.mode === BigMapMode.Base) {
            const detail = this.model.plotDetail(this.ui.selectedPlotHexId);
            if (!detail) return;
            if (detail.instanceId > 0 && (detail.stored > 0 || this.model.canCollectBuilding(detail.buildingId))) {
                void this.runAction(() => this.model.requestHarvest(detail.instanceId)); return;
            }
            if (detail.queueSlotIndex >= 0) return;
            this.ui.aimPlotHexId = -1;
            this.ui.pendingMoveInstanceId = this.ui.pendingMoveInstanceId === detail.instanceId ? 0 : detail.instanceId;
            this.publish();
            if (this.ui.pendingMoveInstanceId !== 0) this.feedback({ ok: true, message: BIGMAP_MOVE_HINT });
            return;
        }
        const target = this.ui.selectedCityId ? this.model.cityView(this.ui.selectedCityId) : this.model.monsterView(this.ui.selectedMonsterId);
        if (target) this.command({ kind: BigMapViewCommand.FocusWorld, hexId: target.hexId });
    }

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

    private async runAction(
        action: () => Promise<IBigMapActionFeedback>,
        onSuccess?: () => void,
        onFailure?: () => void,
    ): Promise<void> {
        if (this.ui.baseActionPending || this.ui.enteringBattle) return;
        this.ui.baseActionPending = true;
        this.publish();
        try {
            const result = await action();
            if (this.isDisposed) return;
            if (result.ok) onSuccess?.();
            else onFailure?.();
            this.feedback(result);
        } catch {
            if (!this.isDisposed) {
                onFailure?.();
                this.feedback({ ok: false, message: '操作失败，请重试' });
            }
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
        const now = (this.options.now ?? Date.now)();
        if (this.ui.mode === BigMapMode.World && !this.ui.enteringBattle && this.visibleCampIds.length > 0
            && now - this.lastVisiblePollAt >= BIGMAP_VISIBLE_POLL_INTERVAL_MS) {
            this.visibleCampRefreshPending = true;
        }
        if (this.ui.mode === BigMapMode.World && !this.ui.enteringBattle && this.visibleCampRefreshPending) {
            void this.refreshVisibleCamps();
        }

        const second = Math.floor(now / 1000);
        if (this.model.refreshVersion !== this.lastPublishedVersion || second !== this.lastPublishedSecond) this.publish();
    }
    private refreshVisibleCamps(): Promise<void> {

        const now = (this.options.now ?? Date.now)();
        if (now - this.lastVisibleRefreshAt < BIGMAP_VISIBLE_REFRESH_INTERVAL_MS) return Promise.resolve();
        this.lastVisibleRefreshAt = now;
        this.lastVisiblePollAt = now;
        this.visibleCampRefreshPending = false;
        if (this.visibleCampIds.length === 0) return Promise.resolve();
        return this.model.refreshVisibleCamps(this.visibleCampIds);
    }
    dispose(): void {

        this.releaseInputs();
        this.pendingBattleType = null;
        this.battleRequest?.cancel();
        this.battleRequest = null;
        this.model.dispose();
        super.dispose();
    }
}
