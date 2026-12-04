import { ResourceScope } from '../../../core/asset/ResourceScope';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupCloseReason, PopupLayer } from '../../../framework/ui/PopupDef';
import { CommonTips } from '../../common/CommonTips';
import { ZC_BATTLE_EVENTS, type ZCBattlePopupCommandEvent, ZCBattlePopupPhase, ZCBattlePopupCommand } from '../../zcds/application/ZCBattleEvents';
import type { IZCBattleConfirmOptions, IZCBattleDialogPort } from '../../zcds/application/ZCBattleRuntimeContract';
import type { IZCBattleRankDialogPort } from '../../zcds/application/ZCBattleSettlementController';
import type { IZCDamageStatsSeats, IZCDamageStatsUnit } from '../../zcds/model/ZCDamageStats';
import type { IZCGuidePreparedContent } from '../../zcds/model/ZCGuideConfig';
import type { IRankSeat, RankSeatProfiles } from '../../zcds/model/ZCRankBoard';
import { GameRunAway } from '../../zcds/ui/GameRunAway';
import { ZCGuidePanel } from '../../zcds/ui/ZCGuidePanel';
import { ZCSettlementPage, type IZCSettlementOptions } from '../../zcds/ui/ZCSettlementPage';
import { ZCGameRankBoard } from '../../zcds/view/ZCGameRankBoard';

/** 单局弹窗托管：以阶段 ResourceScope 交由 PopupManager 统一取消与关闭，只保留阻塞对话和实时刷新状态。 */
export class BattlePopupHost {
    private readonly scope = new ResourceScope('battle-popups');
    private readonly runtimeScope = new ResourceScope('battle-runtime-popups');
    private readonly settlementScope = new ResourceScope('battle-settlement-popups');
    private readonly confirmCancel: { current: (() => void) | null } = { current: null };
    private readonly rankCancel: { current: (() => void) | null } = { current: null };
    private damageScope: ResourceScope | null = null;
    private damagePopup: GameRunAway | null = null;
    private damagePhase: ZCBattlePopupPhase | null = null;
    private settlementPopup: ZCSettlementPage | null = null;

    readonly runtimeDialogs: IZCBattleDialogPort = {
        confirm: options => this.confirm(options),
        cancel: () => this.confirmCancel.current?.(),
    };
    readonly settlementRank: IZCBattleRankDialogPort = {
        present: (seats, profiles) => this.presentSettlementRank(seats, profiles),
        cancel: () => this.rankCancel.current?.(),
    };

    constructor(
        private readonly onSettlementOpened: (victory: boolean) => void,
        private readonly onFailed: (error: unknown) => void,
    ) {
        this.scope.defer(() => this.settlementScope.dispose());
        this.scope.defer(() => this.runtimeScope.dispose());
        this.scope.defer(() => EventMgr.instance.offTarget(this));
        EventMgr.instance.on(ZC_BATTLE_EVENTS.POPUP_COMMAND, this.onCommand, this);
    }

    private onCommand(command: ZCBattlePopupCommandEvent): void {
        const report = (error: unknown) => {
            if (!this.scope.disposed) this.onFailed(error);
        };
        switch (command.kind) {
            case ZCBattlePopupCommand.OpenGuide:
                void this.openGuide(command.content).catch(report);
                return;
            case ZCBattlePopupCommand.OpenDamage:
                void this.openDamage(command.phase, command.units, command.seats).catch(report);
                return;
            case ZCBattlePopupCommand.RefreshDamage:
                if (this.damagePhase === ZCBattlePopupPhase.Runtime && this.damagePopup?.isPopupOpen) {
                    this.damagePopup.refresh(command.units);
                }
                return;
            case ZCBattlePopupCommand.OpenRank:
                void this.openRankPreview(command.seats, command.profiles).catch(report);
                return;
            case ZCBattlePopupCommand.CloseRuntimePopups:
                this.runtimeScope.dispose();
                return;
            case ZCBattlePopupCommand.OpenSettlement:
                void this.openSettlement(command.options, command.playOutcome).catch(report);
                return;
            case ZCBattlePopupCommand.CloseSettlement:
                this.closeSettlement(command.reason);
                return;
            case ZCBattlePopupCommand.CloseSettlementPopups:
                this.settlementScope.dispose();
                return;
        }
    }

    private openGuide(content: IZCGuidePreparedContent): Promise<ZCGuidePanel | null> {
        return ZCGuidePanel.open({
            scope: this.runtimeScope,
            userData: { content },
        });
    }

    private async openDamage(
        phase: ZCBattlePopupPhase,
        units: readonly IZCDamageStatsUnit[],
        seats?: IZCDamageStatsSeats,
    ): Promise<void> {
        const phaseScope = phase === ZCBattlePopupPhase.Runtime ? this.runtimeScope : this.settlementScope;
        if (phaseScope.disposed) {
            this.emitDamageState(phase, false);
            return;
        }
        if (this.damagePhase === phase && (this.damageScope !== null || this.damagePopup?.isPopupOpen)) {
            this.emitDamageState(phase, this.damagePopup?.isPopupOpen ?? false);
            return;
        }
        if (phase === ZCBattlePopupPhase.Settlement && this.damagePhase === ZCBattlePopupPhase.Runtime) {
            this.damageScope?.dispose();
        }
        const openScope = new ResourceScope(`battle-damage-${phase}`);
        const detachPhase = phaseScope.defer(() => openScope.dispose());
        this.damageScope = openScope;
        this.damagePhase = phase;
        let closed = false;
        const release = () => {
            if (closed) return;
            closed = true;
            detachPhase();
            if (this.damageScope === openScope) {
                this.damageScope = null;
                this.damagePopup = null;
                this.damagePhase = null;
            }
            this.emitDamageState(phase, false);
        };
        openScope.defer(release);
        let popup: GameRunAway | null = null;
        try {
            popup = await GameRunAway.open({
                scope: openScope,
                closeOnBlank: true,
                //  结算页本身是 `PopupLayer.System`（见 `openSettlement`），层级先比 `popupLayer`
                //  再比打开先后 —— 统计面板留在 NORMAL 会被压在结算页下面，看起来就是「点了没反应」。
                layer: phase === ZCBattlePopupPhase.Settlement ? PopupLayer.System : undefined,
                userData: { units, seats },
                onClose: () => {
                    release();
                    openScope.dispose();
                },
            });
        } catch (error) {
            release();
            openScope.dispose();
            throw error;
        }
        if (!popup || openScope.disposed) {
            release();
            openScope.dispose();
            return;
        }
        this.damagePopup = popup;
        this.emitDamageState(phase, true);
    }

    private emitDamageState(phase: ZCBattlePopupPhase, open: boolean): void {
        if (this.scope.disposed) return;
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.DAMAGE_POPUP_STATE, { phase, open });
    }

    private openRankPreview(seats: readonly IRankSeat[], profiles: RankSeatProfiles): Promise<ZCGameRankBoard | null> {
        return ZCGameRankBoard.open({
            scope: this.runtimeScope,
            closeOnBlank: true,
            userData: { seats, profiles },
        });
    }

    private presentSettlementRank(seats: readonly IRankSeat[], profiles: RankSeatProfiles): Promise<void> {
        this.runtimeScope.dispose();
        return this.awaitScopedDialog(this.settlementScope, undefined, this.rankCancel, (scope, finish) =>
            ZCGameRankBoard.open({
                scope,
                closeOnBlank: true,
                userData: { seats, profiles },
                onClose: () => finish(undefined),
            }),
        );
    }

    /**
     * 询问式确认框（通用 `ui/common/CommonTips`）。
     *
     * 「确定」走 `onSure`（在关窗之前触发），其余一切关闭来源（取消 / 点空白 / 强制关）都走 `onClose`。
     * 一次确认：不透传 `CommonTips.confirmAgainText`（2026-11-11 口径，见 `RETREAT_CONFIRM`）。
     */
    private confirm(options: IZCBattleConfirmOptions): Promise<boolean> {
        return this.awaitScopedDialog(this.runtimeScope, false, this.confirmCancel, (scope, finish) =>
            CommonTips.open({
                scope,
                userData: {
                    content: options.content,
                    title: options.title,
                    sureText: options.sureText,
                    cancelText: options.cancelText,
                    onSure: () => finish(true),
                },
                onClose: () => finish(false),
            }),
        );
    }

    private awaitScopedDialog<TResult>(
        phaseScope: ResourceScope,
        fallback: TResult,
        cancelRef: { current: (() => void) | null },
        start: (scope: ResourceScope, finish: (result: TResult) => void) => Promise<unknown>,
    ): Promise<TResult> {
        if (phaseScope.disposed) return Promise.resolve(fallback);
        cancelRef.current?.();
        const dialogScope = new ResourceScope('battle-dialog');
        const detachPhase = phaseScope.defer(() => dialogScope.dispose());
        return new Promise<TResult>((resolve, reject) => {
            let settled = false;
            const finish = (result: TResult) => {
                if (settled) return;
                settled = true;
                detachPhase();
                if (cancelRef.current === cancel) cancelRef.current = null;
                resolve(result);
            };
            const cancel = () => {
                finish(fallback);
                dialogScope.dispose();
            };
            cancelRef.current = cancel;
            dialogScope.defer(() => finish(fallback));
            void start(dialogScope, finish).then(
                popup => {
                    if (!popup) finish(fallback);
                },
                error => {
                    if (settled) return;
                    settled = true;
                    detachPhase();
                    if (cancelRef.current === cancel) cancelRef.current = null;
                    reject(error);
                },
            );
        });
    }

    private async openSettlement(options: IZCSettlementOptions, playOutcome: boolean): Promise<void> {
        if (this.settlementScope.disposed || this.settlementPopup?.isPopupOpen) return;
        const popup = await ZCSettlementPage.open({
            scope: this.settlementScope,
            layer: PopupLayer.System,
            closeOnBlank: false,
            userData: options,
            onClose: () => {
                if (this.settlementPopup === popup) this.settlementPopup = null;
            },
        });
        if (!popup) return;
        const isFirstOpen = this.settlementPopup !== popup;
        this.settlementPopup = popup;
        if (playOutcome && isFirstOpen) this.onSettlementOpened(options.victory);
    }

    private closeSettlement(reason: 'manual' | 'force'): void {
        const settlement = this.settlementPopup;
        this.settlementPopup = null;
        if (settlement && settlement.isPopupOpen !== false) {
            settlement.close(reason === 'manual' ? PopupCloseReason.Manual : PopupCloseReason.Force);
        }
    }

    dispose(): void {
        this.scope.dispose();
    }
}
