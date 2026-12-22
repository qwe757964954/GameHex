import { ResourceScope } from '../../../core/asset/ResourceScope';
import type { IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { FW } from '../../../framework/FW';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { RallyAutoJoinModel } from '../model/RallyAutoJoinModel';
import type { IRallyDamageBonusTier } from '../model/RallyRules';
import { RallyTeamModel } from '../model/RallyTeamModel';
import type { IRallyConfig, IRallyInviteTarget } from '../model/RallyTypes';
import { AutoJoinPopup } from '../view/AutoJoinPopup';
import { RallyInviteAnswerPopup } from '../view/RallyInviteAnswerPopup';
import { RallyInvitePopup } from '../view/RallyInvitePopup';
import { RallyListPopup } from '../view/RallyListPopup';
import { rallyNoticeText } from '../view/RallyText';
import { RallyTeamPopup } from '../view/RallyTeamPopup';
import { RallyController } from './RallyController';
import { loadRallyInviteTargets } from './RallyInviteFriends';
import {
    RallyIntent,
    RallyUiEvent,
    RallyViewCommand,
    RallyViewEvent,
    type IRallyIntentEvent,
    type IRallyRenderEvent,
    type IRallyViewCommandEvent,
} from './RallyEvents';
import { GameNetRallyGateway } from './GameNetRallyGateway';
import { RallyRepository } from './RallyRepository';
import type { IRallyViewState } from './RallyViewState';

export interface IRallyEntryOptions {
    readonly context: IControllerContext;
    readonly config: IRallyConfig;
    readonly selfRoleId: string;
    readonly isAlive: () => boolean;
    readonly stamina: () => number;
    readonly now?: () => number;
    readonly monsterCost?: (targetId: number) => number;
    readonly targetName?: (targetId: number) => string;
    readonly targetTiers?: (targetId: number) => readonly IRallyDamageBonusTier[];
    readonly lineupAttr?: () => CmdBattleRoleAttr | null;
    readonly inviteTargets?: () => Promise<readonly IRallyInviteTarget[]>;
    readonly invalidateAction?: () => void;
}

export class RallyEntry {
    readonly scope: ResourceScope;
    readonly repository: RallyRepository;
    readonly teamModel: RallyTeamModel;
    readonly autoJoinModel: RallyAutoJoinModel;
    readonly controller: RallyController;
    private disposed = false;
    private teamShown = false;
    private listShown = false;
    private autoJoinShown = false;
    private invitePickerShown = false;
    private inviteAnswerShown = false;

    constructor(private readonly options: IRallyEntryOptions) {
        this.scope = new ResourceScope('rally-session');
        const now = options.now ?? (() => Math.floor(Date.now() / 1000));
        this.repository = new RallyRepository(new GameNetRallyGateway(options.isAlive, this.scope), options.config, now, this.scope);
        this.teamModel = new RallyTeamModel({ config: options.config, selfRoleId: options.selfRoleId, now });
        this.autoJoinModel = new RallyAutoJoinModel({ config: options.config, now, monsterCost: options.monsterCost });
        this.controller = new RallyController({
            context: options.context,
            config: options.config,
            repository: this.repository,
            teamModel: this.teamModel,
            autoJoinModel: this.autoJoinModel,
            selfRoleId: options.selfRoleId,
            now,
            stamina: options.stamina,
            targetName: options.targetName,
            targetTiers: options.targetTiers,
            lineupAttr: options.lineupAttr,
            inviteTargets: options.inviteTargets ?? (() => loadRallyInviteTargets(options.selfRoleId)),
            invalidateAction: options.invalidateAction,
            strictEvents: true,
        });
    }

    get eventScope(): string {
        return this.controller.eventScope;
    }

    start(): void {
        if (this.disposed) return;
        EventMgr.instance.on(RallyViewEvent.Render, this.onRender, this);
        EventMgr.instance.on(RallyViewEvent.Command, this.onCommand, this);
        this.controller.start();
    }

    create(targetId: number): void {
        if (this.disposed) return;
        void this.controller.create(targetId);
    }

    openList(levelMin = 0, levelMax = 0): void {
        this.sendIntent({ kind: RallyIntent.OpenList, levelMin, levelMax });
    }

    openAutoJoin(): void {
        this.sendIntent({ kind: RallyIntent.OpenAutoJoin });
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        EventMgr.instance.offTarget(this);
        PopupManager.inst.closeByClass(RallyTeamPopup, PopupCloseReason.Force);
        PopupManager.inst.closeByClass(RallyListPopup, PopupCloseReason.Force);
        PopupManager.inst.closeByClass(AutoJoinPopup, PopupCloseReason.Force);
        PopupManager.inst.closeByClass(RallyInvitePopup, PopupCloseReason.Force);
        PopupManager.inst.closeByClass(RallyInviteAnswerPopup, PopupCloseReason.Force);
        this.controller.dispose();
        this.teamModel.dispose();
        this.autoJoinModel.dispose();
        this.repository.dispose();
    }

    private sendIntent(intent: IRallyIntentEvent['intent']): void {
        if (this.disposed) return;
        EventMgr.instance.emit(RallyUiEvent.Intent, { intent, scope: this.controller.eventScope } satisfies IRallyIntentEvent);
    }

    private onRender(event?: IRallyRenderEvent): void {
        if (this.disposed || !event || event.scope !== this.controller.eventScope) return;
        this.syncPopups(event.state);
    }

    private onCommand(event?: IRallyViewCommandEvent): void {
        if (this.disposed || !event || event.scope !== this.controller.eventScope) return;
        if (event.command.kind !== RallyViewCommand.Notice) return;
        const text = rallyNoticeText(event.command.notice);
        if (text) FW.showTip(text);
    }

    private syncPopups(state: IRallyViewState): void {
        const teamVisible = state.team !== null;
        if (teamVisible && !this.teamShown) this.openTeamPopup();
        if (!teamVisible && this.teamShown) PopupManager.inst.closeByClass(RallyTeamPopup, PopupCloseReason.Force);
        this.teamShown = teamVisible;
        const listVisible = state.list.visible;
        if (listVisible && !this.listShown) this.openListPopup();
        if (!listVisible && this.listShown) PopupManager.inst.closeByClass(RallyListPopup, PopupCloseReason.Force);
        this.listShown = listVisible;
        const autoJoinVisible = state.autoJoin.visible;
        if (autoJoinVisible && !this.autoJoinShown) this.openAutoJoinPopup();
        if (!autoJoinVisible && this.autoJoinShown) PopupManager.inst.closeByClass(AutoJoinPopup, PopupCloseReason.Force);
        this.autoJoinShown = autoJoinVisible;
        const invitePickerVisible = state.invitePicker.visible;
        if (invitePickerVisible && !this.invitePickerShown) this.openInvitePopup();
        if (!invitePickerVisible && this.invitePickerShown) PopupManager.inst.closeByClass(RallyInvitePopup, PopupCloseReason.Force);
        this.invitePickerShown = invitePickerVisible;
        const inviteAnswerVisible = state.incomingInvite !== null;
        if (inviteAnswerVisible && !this.inviteAnswerShown) this.openInviteAnswerPopup();
        if (!inviteAnswerVisible && this.inviteAnswerShown) PopupManager.inst.closeByClass(RallyInviteAnswerPopup, PopupCloseReason.Force);
        this.inviteAnswerShown = inviteAnswerVisible;
    }

    private openTeamPopup(): void {
        void RallyTeamPopup.open({
            userData: { eventScope: this.controller.eventScope, state: this.controller.snapshot },
            closeOnBlank: false, scope: this.scope,
        }).then((popup) => {
            if (!popup) return;
            if (this.disposed || !this.teamShown) {
                popup.close(PopupCloseReason.Force);
                return;
            }
            popup.render(this.controller.snapshot);
        }).catch((error: unknown) => console.warn('[RallyEntry] 集结面板打开失败', error));
    }

    private openListPopup(): void {
        void RallyListPopup.open({
            userData: { eventScope: this.controller.eventScope, state: this.controller.snapshot },
            closeOnBlank: false, scope: this.scope,
        }).then((popup) => {
            if (!popup) return;
            if (this.disposed || !this.listShown) {
                popup.close(PopupCloseReason.Force);
                return;
            }
            popup.render(this.controller.snapshot);
        }).catch((error: unknown) => console.warn('[RallyEntry] 集结列表打开失败', error));
    }

    private openAutoJoinPopup(): void {
        void AutoJoinPopup.open({
            userData: { eventScope: this.controller.eventScope, state: this.controller.snapshot },
            closeOnBlank: false, scope: this.scope,
        }).then((popup) => {
            if (!popup) return;
            if (this.disposed || !this.autoJoinShown) {
                popup.close(PopupCloseReason.Force);
                return;
            }
            popup.render(this.controller.snapshot);
        }).catch((error: unknown) => console.warn('[RallyEntry] 自动加入面板打开失败', error));
    }

    private openInvitePopup(): void {
        void RallyInvitePopup.open({
            userData: { eventScope: this.controller.eventScope, state: this.controller.snapshot },
            closeOnBlank: false, scope: this.scope,
        }).then((popup) => {
            if (!popup) return;
            if (this.disposed || !this.invitePickerShown) {
                popup.close(PopupCloseReason.Force);
                return;
            }
            popup.render(this.controller.snapshot);
        }).catch((error: unknown) => console.warn('[RallyEntry] 邀请好友面板打开失败', error));
    }

    private openInviteAnswerPopup(): void {
        void RallyInviteAnswerPopup.open({
            userData: { eventScope: this.controller.eventScope, state: this.controller.snapshot },
            closeOnBlank: false, scope: this.scope,
        }).then((popup) => {
            if (!popup) return;
            if (this.disposed || !this.inviteAnswerShown) {
                popup.close(PopupCloseReason.Force);
                return;
            }
            popup.render(this.controller.snapshot);
        }).catch((error: unknown) => console.warn('[RallyEntry] 集结邀请弹窗打开失败', error));
    }
}