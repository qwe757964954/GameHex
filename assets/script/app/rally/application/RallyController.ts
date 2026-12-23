import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { BIGMAP_BATTLE_READY, type IBigMapBattleReady } from '../../bigmap/application/BigMapEvents';
import { findBattleSelfUnit, ZC_BATTLE_TYPE_SLG_MONSTER, ZC_BATTLE_UNIT_TYPE, type ZCBattleStart } from '../../battle/BattleStartModel';
import { requestBattleStart, type IBattleStartRequest } from '../../battle/BattleStartService';
import { GameNet } from '../../net/GameNet';
import { NetFailureReason } from '../../net/RequestGuard';
import type { RallyAutoJoinModel } from '../model/RallyAutoJoinModel';
import {
    normalizeAutoJoinBro,
    normalizeRallyTeamBro,
    normalizeTeamInviteBro,
} from '../model/RallyProtocol';
import { rallyManualJoinOpen, stepRallyListFilter, type IRallyDamageBonusTier } from '../model/RallyRules';
import type { RallyTeamModel } from '../model/RallyTeamModel';
import {
    RallyAutoJoinCloseReason,
    RallyAutoJoinReason,
    RallyBroReason,
    RallyInviteTab,
    RallyTeamState,
    RallyUnitType,
    type IRallyConfig,
    type IRallyInvite,
    type IRallyInviteTarget,
    type IRallyTeam,
} from '../model/RallyTypes';
import {
    createRallyEventScope,
    RallyIntent,
    RallyNotice,
    RallyUiEvent,
    RallyViewCommand,
    RallyViewEvent,
    type IRallyIntentEvent,
    type IRallyRenderEvent,
    type IRallyViewCommandEvent,
    type RallyIntentEvent,
} from './RallyEvents';
import { RallyRequestStatus, type RallyRepository, type RallyResult } from './RallyRepository';
import { buildRallyViewState, type IRallyViewState } from './RallyViewState';

export interface IRallyControllerOptions {
    readonly context: IControllerContext;
    readonly config: IRallyConfig;
    readonly repository: RallyRepository;
    readonly teamModel: RallyTeamModel;
    readonly autoJoinModel: RallyAutoJoinModel;
    readonly selfRoleId: string;
    readonly now: () => number;
    readonly stamina: () => number;
    readonly targetName?: (targetId: number) => string;
    readonly targetTiers?: (targetId: number) => readonly IRallyDamageBonusTier[];
    readonly targetCoord?: (targetId: number) => string;
    readonly targetModelPath?: (targetId: number) => string;
    readonly lineupPower?: () => number | null;
    readonly lineupAttr?: () => CmdBattleRoleAttr | null;
    readonly inviteTargets?: () => Promise<readonly IRallyInviteTarget[]>;
    readonly invalidateAction?: () => void;
    readonly requestBattleStart?: typeof requestBattleStart;
    readonly scope?: ResourceScope;
    readonly schedule?: (callback: () => void, milliseconds: number) => () => void;
    readonly strictEvents?: boolean;
}

const RALLY_TICK_MS = 500;
const INVITE_TARGET_LIMIT = 15;

export class RallyController extends ControllerBase {
    readonly eventScope = createRallyEventScope();
    private listVisible = false;
    private autoJoinVisible = false;
    private teamBusy = false;
    private listBusy = false;
    private autoJoinBusy = false;
    private pendingTeamId = '';
    private startRequested = false;
    private teamRevision = 0;
    private battleStarted = false;
    private battleRequest: IBattleStartRequest | null = null;
    private lastPublishedSecond = -Infinity;
    private inviteVisible = false;
    private inviteLoading = false;
    private inviteTargets: readonly IRallyInviteTarget[] = [];
    private inviteTab: RallyInviteTab = RallyInviteTab.Friend;
    private readonly invitedIds = new Set<string>();
    private inviteRevision = 0;
    private incomingInvite: IRallyInvite | null = null;

    constructor(private readonly options: IRallyControllerOptions) {
        super(options.context, options.scope ?? 'rally-controller');
    }

    get snapshot(): IRallyViewState {
        return buildRallyViewState({
            config: this.options.config,
            team: this.options.teamModel,
            autoJoin: this.options.autoJoinModel,
            list: this.options.repository.listState,
            listVisible: this.listVisible,
            autoJoinVisible: this.autoJoinVisible,
            inviteVisible: this.inviteVisible,
            inviteLoading: this.inviteLoading,
            inviteTargets: this.inviteTargets,
            inviteTab: this.inviteTab,
            invitedIds: this.invitedIds,
            incomingInvite: this.incomingInvite,
            now: this.options.now(),
            stamina: Math.max(0, this.options.stamina()),
            teamBusy: this.teamBusy || this.startRequested || this.battleStarted,
            listBusy: this.listBusy,
            autoJoinBusy: this.autoJoinBusy,
            pendingTeamId: this.pendingTeamId,
            targetName: this.options.targetName ?? (() => ''),
            targetTiers: this.options.targetTiers ?? (() => []),
            targetCoord: this.options.targetCoord ?? (() => ''),
            targetModelPath: this.options.targetModelPath,
            lineupPower: this.options.lineupPower?.() ?? null,
        });
    }

    start(): void {
        this.own(this.options.teamModel.onChanged(() => this.publish()));
        this.own(this.options.autoJoinModel.onChanged(() => this.publish()));
        this.own(this.options.repository.onListChanged(() => this.publish()));
        this.bindNetworkEvents();
        this.bindUiEvents();
        const schedule = this.options.schedule ?? ((callback: () => void, milliseconds: number) => {
            const timer = setInterval(callback, milliseconds);
            return () => clearInterval(timer);
        });
        this.own(schedule(() => this.tick(), RALLY_TICK_MS));
        this.publish();
    }

    async create(targetId: number): Promise<void> {
        if (this.isDisposed) return;
        if (this.teamBusy) return;
        if (this.options.teamModel.team || this.options.autoJoinModel.inBattle) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        const result = await this.runTeamAction(() => this.options.repository.create(targetId));
        if (!result || !result.ok || this.isDisposed) return;
        this.acceptTeam(result.data);
    }

    dispose(): void {
        this.releaseInputs();
        this.cancelBattleRequest();
        super.dispose();
    }

    private bindNetworkEvents(): void {
        GameNet.instance.addEvent('CmdRallyTeamBroMsg', this, this.onTeamBro);
        GameNet.instance.addEvent('CmdAutoJoinBroMsg', this, this.onAutoJoinBro);
        GameNet.instance.addEvent('CmdTeamInviteBroMsg', this, this.onTeamInviteBro);
        this.own(() => GameNet.instance.removeCaller(this));
    }

    private bindUiEvents(): void {
        this.listen(RallyUiEvent.Intent, this.onIntent);
        this.listen(RallyUiEvent.Ready, this.onViewReady);
        this.listen(RallyUiEvent.Disposed, this.onViewDisposed);
    }

    private acceptsEventScope(scope?: string): boolean {
        return this.options.strictEvents ? scope === this.eventScope : (!scope || scope === this.eventScope);
    }

    private onViewReady(event?: { readonly scope?: string }): void {
        if (!this.acceptsEventScope(event?.scope) || this.isDisposed) return;
        this.publish();
    }

    private onViewDisposed(event?: { readonly scope?: string }): void {
        if (!this.acceptsEventScope(event?.scope) || this.isDisposed) return;
        this.dispose();
    }

    private onIntent(event: IRallyIntentEvent): void {
        if (this.isDisposed || !this.acceptsEventScope(event.scope)) return;
        this.handleIntent(event.intent);
    }

    private handleIntent(intent: RallyIntentEvent): void {
        switch (intent.kind) {
            case RallyIntent.Start: void this.requestStart(); break;
            case RallyIntent.Disband: void this.requestDisband(); break;
            case RallyIntent.Quit: void this.requestQuit(); break;
            case RallyIntent.Kick: void this.requestKick(intent.memberId); break;
            case RallyIntent.OpenList: void this.openList(intent.levelMin, intent.levelMax); break;
            case RallyIntent.SetListFilter: void this.setListFilter(intent.levelMin, intent.levelMax); break;
            case RallyIntent.StepListFilter: void this.stepListFilter(intent.field, intent.delta); break;
            case RallyIntent.RefreshList: void this.loadList('refresh'); break;
            case RallyIntent.LoadMoreList: void this.loadList('more'); break;
            case RallyIntent.Join: void this.joinTeam(intent.teamId); break;
            case RallyIntent.CloseList: this.closeList(); break;
            case RallyIntent.OpenAutoJoin: this.openAutoJoin(); break;
            case RallyIntent.ToggleAutoJoinType: this.toggleAutoJoinType(intent.typeId); break;
            case RallyIntent.SetAutoJoinCount: this.setAutoJoinCount(intent.count); break;
            case RallyIntent.RefreshAutoJoinLineup: this.refreshAutoJoinLineup(); break;
            case RallyIntent.EditAutoJoinLineup: this.editAutoJoinLineup(); break;
            case RallyIntent.StartAutoJoin: void this.startAutoJoin(); break;
            case RallyIntent.StopAutoJoin: void this.stopAutoJoin(); break;
            case RallyIntent.CloseAutoJoin: this.closeAutoJoin(); break;
            case RallyIntent.Recruit: void this.recruit(); break;
            case RallyIntent.Invite: void this.invite(intent.targetId); break;
            case RallyIntent.InviteAllOnline: void this.inviteAllOnline(); break;
            case RallyIntent.SetInviteTab: this.setInviteTab(intent.tab); break;
            case RallyIntent.OpenInvite: void this.openInvite(); break;
            case RallyIntent.CloseInvite: this.closeInvite(); break;
            case RallyIntent.DismissInvite: this.dismissInvite(intent.inviteId); break;
            case RallyIntent.ReplyInvite: void this.replyInvite(intent.inviteId, intent.agree); break;
            case RallyIntent.RecruitJoin: void this.recruitJoin(intent.roleId); break;
        }
    }

    private async runTeamAction<T>(action: () => Promise<RallyResult<T>>): Promise<RallyResult<T> | null> {
        if (this.isDisposed) return null;
        if (this.teamBusy) {
            this.notice(RallyNotice.RequestBusy);
            return null;
        }
        const revision = this.teamRevision;
        this.teamBusy = true;
        this.publish();
        try {
            const result = await action();
            if (this.isDisposed || revision !== this.teamRevision) return null;
            if (!result.ok) this.noticeStatus(result.status);
            return result;
        } finally {
            this.teamBusy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private acceptTeam(team: IRallyTeam): void {
        if (this.options.teamModel.team) return;
        this.listVisible = false;
        this.teamRevision += 1;
        this.teamBusy = false;
        this.startRequested = false;
        this.battleStarted = false;
        this.resetInviteUi();
        this.options.teamModel.acceptTeam(team);
        if (team.state === RallyTeamState.Fighting && !this.options.teamModel.isAutoJoinSeat) void this.startBattle();
        this.options.invalidateAction?.();
        this.publish();
    }

    private async requestStart(): Promise<void> {
        const team = this.options.teamModel.team;
        if (!team) {
            this.notice(RallyNotice.TeamUnavailable);
            return;
        }
        if (!this.options.teamModel.canStart()) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        if (this.startRequested || this.teamBusy) return;
        const result = await this.runTeamAction(() => this.options.repository.start(team.teamId));
        if (!result || this.isDisposed) return;
        if (!result.ok) return;
        if (this.options.teamModel.team?.teamId !== team.teamId || !this.options.teamModel.canStart()) return;
        this.startRequested = true;
        this.options.invalidateAction?.();
        this.publish();
    }

    private async requestDisband(): Promise<void> {
        const team = this.options.teamModel.team;
        if (!team || !this.options.teamModel.canDisband()) {
            this.notice(team ? RallyNotice.ActionUnavailable : RallyNotice.TeamUnavailable);
            return;
        }
        const result = await this.runTeamAction(() => this.options.repository.disband(team.teamId));
        if (!result || !result.ok || this.isDisposed) return;
        this.clearTeam();
        this.options.invalidateAction?.();
        this.publish();
    }

    private async requestQuit(): Promise<void> {
        const team = this.options.teamModel.team;
        if (!team || !this.options.teamModel.canQuit()) {
            this.notice(team ? RallyNotice.ActionUnavailable : RallyNotice.TeamUnavailable);
            return;
        }
        const result = await this.runTeamAction(() => this.options.repository.quit(team.teamId));
        if (!result || !result.ok || this.isDisposed) return;
        this.clearTeam();
        this.options.invalidateAction?.();
        this.publish();
    }

    private async requestKick(memberId: string): Promise<void> {
        const team = this.options.teamModel.team;
        if (!team || !this.options.teamModel.canKick(memberId)) {
            this.notice(team ? RallyNotice.ActionUnavailable : RallyNotice.TeamUnavailable);
            return;
        }
        const result = await this.runTeamAction(() => this.options.repository.kick(team.teamId, memberId));
        if (!result || !result.ok || this.isDisposed) return;
        this.options.invalidateAction?.();
        this.publish();
    }

    private cancelBattleRequest(): void {
        const request = this.battleRequest;
        this.battleRequest = null;
        if (request) request.cancel();
    }

    private clearTeam(): void {
        this.teamRevision += 1;
        this.cancelBattleRequest();
        this.teamBusy = false;
        this.startRequested = false;
        this.battleStarted = false;
        this.resetInviteUi();
        this.options.teamModel.clear();
    }

    private resetInviteUi(): void {
        this.inviteRevision += 1;
        this.inviteVisible = false;
        this.inviteLoading = false;
        this.inviteTargets = [];
        this.inviteTab = RallyInviteTab.Friend;
        this.invitedIds.clear();
        this.incomingInvite = null;
    }

    private async openList(levelMin: number, levelMax: number): Promise<void> {
        if (this.isDisposed) return;
        if (!this.options.config.battle.manualJoinEnabled || this.options.config.battle.manualJoinListLimit <= 0) {
            this.notice(RallyNotice.ListDisabled);
            return;
        }
        if (this.options.teamModel.team || this.options.autoJoinModel.inBattle) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        this.listVisible = true;
        await this.loadList('load', levelMin, levelMax);
    }

    private async setListFilter(levelMin: number, levelMax: number): Promise<void> {
        if (this.isDisposed || !this.listVisible) return;
        await this.loadList('load', levelMin, levelMax);
    }

    private async stepListFilter(field: 'min' | 'max', delta: number): Promise<void> {
        if (this.isDisposed || !this.listVisible || this.listBusy) return;
        if (!this.options.config.battle.manualJoinFilterEnabled) return;
        const current = this.options.repository.listState.filter;
        const next = stepRallyListFilter(current, field, delta);
        if (next === current) return;
        await this.loadList('load', next.levelMin, next.levelMax);
    }

    private async loadList(mode: 'load' | 'refresh' | 'more', levelMin = 0, levelMax = 0): Promise<void> {
        if (this.isDisposed) return;
        if (this.listBusy) return;
        this.listBusy = true;
        this.publish();
        try {
            const filter = this.options.config.battle.manualJoinFilterEnabled
                ? { levelMin, levelMax }
                : { levelMin: 0, levelMax: 0 };
            const result = mode === 'load'
                ? await this.options.repository.loadList(filter)
                : mode === 'refresh' ? await this.options.repository.refreshList() : await this.options.repository.loadMore();
            if (this.isDisposed) return;
            if (!result.ok) this.noticeStatus(result.status);
        } finally {
            this.listBusy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private closeList(): void {
        if (!this.listVisible) return;
        this.listVisible = false;
        this.publish();
    }

    private async joinTeam(teamId: string): Promise<void> {
        if (this.isDisposed) return;
        if (this.options.teamModel.team || this.options.autoJoinModel.inBattle) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        if (this.pendingTeamId || this.teamBusy) return;
        const row = this.options.repository.listState.teams.find((item) => item.teamId === teamId);
        if (!row || !rallyManualJoinOpen(this.options.config.targets.get(row.targetId)) || row.curCount >= row.capacity || row.expiresAt - this.options.now() <= 0) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        const revision = this.teamRevision;
        this.pendingTeamId = teamId;
        this.publish();
        try {
            const result = await this.options.repository.join(teamId);
            if (this.isDisposed || revision !== this.teamRevision) return;
            if (result.ok) {
                this.pendingTeamId = '';
                this.listVisible = false;
                this.options.repository.resetList();
                this.acceptTeam(result.data);
                return;
            }
            this.pendingTeamId = '';
            this.noticeStatus(result.status);
            await this.reloadListQuietly();
        } finally {
            if (this.pendingTeamId === teamId) this.pendingTeamId = '';
            if (!this.isDisposed) this.publish();
        }
    }

    private async reloadListQuietly(): Promise<void> {
        if (this.listBusy || !this.listVisible) return;
        this.listBusy = true;
        try {
            await this.options.repository.refreshList();
        } finally {
            this.listBusy = false;
        }
    }

    private openAutoJoin(): void {
        if (this.isDisposed) return;
        if (!this.options.config.battle.autoJoinEnabled) {
            this.notice(RallyNotice.AutoJoinDisabled);
            return;
        }
        const model = this.options.autoJoinModel;
        if (!model.isOpen && this.options.lineupAttr) model.setLineup(this.options.lineupAttr());
        this.autoJoinVisible = true;
        this.publish();
    }

    private closeAutoJoin(): void {
        if (!this.autoJoinVisible) return;
        this.autoJoinVisible = false;
        this.publish();
    }

    private toggleAutoJoinType(typeId: number): void {
        if (this.isDisposed) return;
        const model = this.options.autoJoinModel;
        if (model.isOpen) {
            this.notice(RallyNotice.LineupLocked);
            return;
        }
        if (model.toggleType(typeId)) model.setCount(model.draft.count, Math.max(0, this.options.stamina()));
    }

    private setAutoJoinCount(count: number): void {
        if (this.isDisposed) return;
        const model = this.options.autoJoinModel;
        if (model.isOpen) {
            this.notice(RallyNotice.LineupLocked);
            return;
        }
        model.setCount(count, Math.max(0, this.options.stamina()));
    }

    private refreshAutoJoinLineup(): void {
        if (this.isDisposed) return;
        const model = this.options.autoJoinModel;
        if (model.isOpen) {
            this.notice(RallyNotice.LineupLocked);
            return;
        }
        const attr = this.options.lineupAttr ? this.options.lineupAttr() : null;
        if (!attr) {
            model.setLineup(null);
            this.notice(RallyNotice.LineupMissing);
            return;
        }
        model.setLineup(attr);
    }

    private editAutoJoinLineup(): void {
        if (this.options.autoJoinModel.isOpen) {
            this.notice(RallyNotice.LineupLocked);
            return;
        }
        if (!this.autoJoinVisible || this.autoJoinBusy) return;
        EventMgr.instance.emit(RallyViewEvent.Command, {
            command: { kind: RallyViewCommand.EditLineup }, scope: this.eventScope,
        } satisfies IRallyViewCommandEvent);
    }

    private async startAutoJoin(): Promise<void> {
        if (this.isDisposed) return;
        const model = this.options.autoJoinModel;
        const battle = this.options.config.battle;
        if (!battle.autoJoinEnabled) {
            this.notice(RallyNotice.AutoJoinDisabled);
            return;
        }
        if (model.isOpen) {
            this.notice(RallyNotice.LineupLocked);
            return;
        }
        const attr = model.lineupAttr;
        if (!attr) {
            this.notice(RallyNotice.LineupMissing);
            return;
        }
        const draft = model.draft;
        const max = model.maxSelectable(Math.max(0, this.options.stamina()));
        if (draft.joinTypes.length === 0 || draft.count < 1 || draft.count > max) {
            this.notice(RallyNotice.AutoJoinCountInvalid);
            return;
        }
        if (this.autoJoinBusy) return;
        this.autoJoinBusy = true;
        this.publish();
        try {
            const result = await this.options.repository.setAutoJoin(draft.joinTypes, draft.count, attr);
            if (this.isDisposed) return;
            if (result.ok) {
                model.applyState(result.data);
                this.options.invalidateAction?.();
            } else {
                this.noticeStatus(result.status);
            }
        } finally {
            this.autoJoinBusy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private async stopAutoJoin(): Promise<void> {
        if (this.isDisposed) return;
        const model = this.options.autoJoinModel;
        if (!model.canStop()) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        if (this.autoJoinBusy) return;
        this.autoJoinBusy = true;
        this.publish();
        try {
            const result = await this.options.repository.stopAutoJoin();
            if (this.isDisposed) return;
            if (result.ok) {
                model.applyState(result.data);
                this.options.invalidateAction?.();
            } else {
                this.noticeStatus(result.status);
            }
        } finally {
            this.autoJoinBusy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private async recruit(): Promise<void> {
        const team = this.options.teamModel.team;
        if (!team) {
            this.notice(RallyNotice.TeamUnavailable);
            return;
        }
        if (!this.options.teamModel.canInvite()) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        if (this.teamBusy) return;
        this.teamBusy = true;
        this.publish();
        try {
            const attr = this.options.lineupAttr ? this.options.lineupAttr() : null;
            const result = await this.options.repository.recruitSend(ZC_BATTLE_TYPE_SLG_MONSTER, team.targetId, attr);
            if (this.isDisposed) return;
            if (!result.ok) {
                this.noticeStatus(result.status);
                return;
            }
            this.notice(result.data ? RallyNotice.RecruitSent : RallyNotice.RecruitFailed);
        } finally {
            this.teamBusy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private async openInvite(): Promise<void> {
        const team = this.options.teamModel.team;
        if (!team) {
            this.notice(RallyNotice.TeamUnavailable);
            return;
        }
        if (!this.options.teamModel.canInvite()) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        if (this.teamBusy) return;
        if (this.inviteVisible && !this.inviteLoading) return;
        const revision = this.inviteRevision + 1;
        this.inviteRevision = revision;
        this.inviteVisible = true;
        this.inviteLoading = true;
        this.inviteTargets = [];
        this.inviteTab = RallyInviteTab.Friend;
        this.invitedIds.clear();
        this.publish();
        let loaded: readonly IRallyInviteTarget[] = [];
        if (this.options.inviteTargets) {
            try {
                const rows = await this.options.inviteTargets();
                if (Array.isArray(rows)) loaded = rows;
            } catch {
                loaded = [];
            }
        }
        if (this.isDisposed || revision !== this.inviteRevision) return;
        const members = new Set(team.members.map((member) => member.roleId));
        const seen = new Set<string>();
        const targets: IRallyInviteTarget[] = [];
        for (const target of loaded) {
            if (!target || typeof target.roleId !== 'string' || !target.roleId) continue;
            if (target.roleId === this.options.selfRoleId || members.has(target.roleId) || seen.has(target.roleId)) continue;
            seen.add(target.roleId);
            targets.push({
                roleId: target.roleId,
                name: typeof target.name === 'string' ? target.name : '',
                level: Number.isFinite(target.level) ? target.level : 0,
                power: typeof target.power === 'string' ? target.power : String(target.power ?? ''),
                online: target.online === true,
                avatarId: typeof target.avatarId === 'string' ? target.avatarId : '',
            });
            if (targets.length >= INVITE_TARGET_LIMIT) break;
        }
        this.inviteTargets = targets;
        this.inviteLoading = false;
        this.publish();
    }

    private closeInvite(): void {
        if (!this.inviteVisible && !this.inviteLoading) return;
        this.inviteRevision += 1;
        this.inviteVisible = false;
        this.inviteLoading = false;
        this.inviteTargets = [];
        this.invitedIds.clear();
        this.publish();
    }

    private setInviteTab(tab: RallyInviteTab): void {
        if (this.isDisposed || !this.inviteVisible) return;
        if (tab !== RallyInviteTab.Friend && tab !== RallyInviteTab.Recommend) return;
        if (this.inviteTab === tab) return;
        this.inviteTab = tab;
        this.publish();
    }

    private dismissInvite(inviteId: string): void {
        if (!this.incomingInvite || this.incomingInvite.inviteId !== inviteId) return;
        this.incomingInvite = null;
        this.publish();
    }

    private async invite(targetId: string): Promise<void> {
        const sent = await this.sendInvite(targetId);
        if (sent && !this.isDisposed) this.notice(RallyNotice.InviteSent);
    }

    private async inviteAllOnline(): Promise<void> {
        if (this.isDisposed || !this.inviteVisible) return;
        const team = this.options.teamModel.team;
        if (!team) {
            this.notice(RallyNotice.TeamUnavailable);
            return;
        }
        if (!this.options.teamModel.canInvite()) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        if (this.teamBusy) return;
        const pending = this.inviteTargets.filter((target) => target.online && !this.invitedIds.has(target.roleId));
        if (pending.length === 0) {
            this.notice(RallyNotice.InviteAllNone);
            return;
        }
        let sentCount = 0;
        for (const target of pending) {
            if (this.isDisposed) return;
            if (!this.options.teamModel.canInvite()) break;
            if (await this.sendInvite(target.roleId)) sentCount += 1;
        }
        if (this.isDisposed) return;
        if (sentCount > 0) this.notice(RallyNotice.InviteAllSent);
        this.publish();
    }

    private async sendInvite(targetId: string): Promise<boolean> {
        const team = this.options.teamModel.team;
        if (!team) {
            this.notice(RallyNotice.TeamUnavailable);
            return false;
        }
        if (!this.options.teamModel.canInvite()) {
            this.notice(RallyNotice.ActionUnavailable);
            return false;
        }
        if (this.teamBusy) return false;
        const attr = this.options.lineupAttr ? this.options.lineupAttr() : null;
        if (!attr) {
            this.notice(RallyNotice.LineupMissing);
            return false;
        }
        this.teamBusy = true;
        this.publish();
        try {
            const result = await this.options.repository.invite(targetId, ZC_BATTLE_TYPE_SLG_MONSTER, team.targetId, attr);
            if (this.isDisposed) return false;
            if (!result.ok) {
                this.noticeStatus(result.status);
                return false;
            }
            if (!result.data) {
                this.notice(RallyNotice.InviteFailed);
                return false;
            }
            this.invitedIds.add(targetId);
            return true;
        } finally {
            this.teamBusy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private async replyInvite(inviteId: string, agree: boolean): Promise<void> {
        if (this.teamBusy) return;
        this.teamBusy = true;
        this.publish();
        try {
            const attr = agree && this.options.lineupAttr ? this.options.lineupAttr() : null;
            const result = await this.options.repository.replyInvite(inviteId, agree, attr);
            if (this.isDisposed) return;
            if (!result.ok) {
                this.noticeStatus(result.status);
                return;
            }
            if (!result.data) {
                this.notice(RallyNotice.InviteReplyFailed);
                return;
            }
            if (this.incomingInvite && this.incomingInvite.inviteId === inviteId) this.incomingInvite = null;
            this.options.invalidateAction?.();
        } finally {
            this.teamBusy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private async recruitJoin(roleId: string): Promise<void> {
        if (this.options.teamModel.team || this.options.autoJoinModel.inBattle) {
            this.notice(RallyNotice.ActionUnavailable);
            return;
        }
        if (this.teamBusy) return;
        const attr = this.options.lineupAttr ? this.options.lineupAttr() : null;
        if (!attr) {
            this.notice(RallyNotice.LineupMissing);
            return;
        }
        this.teamBusy = true;
        this.publish();
        try {
            const result = await this.options.repository.recruitJoin(roleId, attr);
            if (this.isDisposed) return;
            if (!result.ok) {
                this.noticeStatus(result.status);
                return;
            }
            if (!result.data) {
                this.notice(RallyNotice.RecruitJoinFailed);
                return;
            }
            this.options.invalidateAction?.();
        } finally {
            this.teamBusy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private onTeamInviteBro(message: unknown): void {
        if (this.isDisposed) return;
        const invite = normalizeTeamInviteBro(message);
        if (!invite || invite.battleType !== ZC_BATTLE_TYPE_SLG_MONSTER) return;
        if (this.options.teamModel.team || this.options.autoJoinModel.inBattle) return;
        this.inviteRevision += 1;
        this.inviteVisible = false;
        this.inviteLoading = false;
        this.inviteTargets = [];
        this.inviteTab = RallyInviteTab.Friend;
        this.invitedIds.clear();
        this.incomingInvite = invite;
        this.publish();
    }

    private onTeamBro(message: unknown): void {
        if (this.isDisposed) return;
        const bro = normalizeRallyTeamBro(message);
        if (!bro) return;
        const current = this.options.teamModel.team;
        if (!current) {
            const team = bro.team;
            if (!team || !team.members.some(member => member.roleId === this.options.selfRoleId)) return;
            if (bro.reason === RallyBroReason.Start) {
                this.acceptTeam({ ...team, state: RallyTeamState.Fighting });
            } else if (bro.reason === RallyBroReason.Join || bro.reason === RallyBroReason.LeaderChanged) {
                this.acceptTeam(team);
            }
            return;
        }
        if (current.teamId !== bro.teamId) return;
        const effect = this.options.teamModel.applyBro(bro);
        if (!effect) return;
        this.options.invalidateAction?.();
        if (effect.kind === 'started') {
            this.teamRevision += 1;
            this.startRequested = false;
            if (!this.options.teamModel.isAutoJoinSeat) void this.startBattle();
        } else if (effect.kind === 'closed') {
            this.clearTeam();
            this.repositoryReset();
            this.notice(effect.reason === RallyBroReason.Timeout ? RallyNotice.TeamTimeout : RallyNotice.TeamDisbanded);
        } else if (effect.kind === 'removed') {
            this.clearTeam();
            this.notice(RallyNotice.RemovedFromTeam);
        }
        this.publish();
    }

    private repositoryReset(): void {
        this.options.repository.resetList();
    }

    private async startBattle(): Promise<void> {
        if (this.isDisposed || this.battleStarted || this.battleRequest) return;
        const team = this.options.teamModel.team;
        if (!team || this.options.teamModel.isAutoJoinSeat) return;
        this.battleStarted = true;
        const params = [String(team.targetId)];
        let request: IBattleStartRequest;
        try {
            const start = this.options.requestBattleStart ?? requestBattleStart;
            request = start(ZC_BATTLE_TYPE_SLG_MONSTER, params, this);
        } catch {
            this.battleStarted = false;
            this.notice(RallyNotice.BattleStartFailed);
            return;
        }
        this.battleRequest = request;
        let battle: ZCBattleStart | null = null;
        try {
            battle = await request;
        } catch {
            battle = null;
        }
        if (this.isDisposed || this.battleRequest !== request) return;
        this.battleRequest = null;
        if (!battle) {
            this.battleStarted = false;
            if (request.failure !== NetFailureReason.ServerError) this.notice(RallyNotice.BattleStartFailed);
            this.publish();
            return;
        }
        const selfId = this.options.selfRoleId;
        if (battle.units.some(unit => unit.roleId === selfId && unit.unitType === ZC_BATTLE_UNIT_TYPE.PlayerCopy)
            && !findBattleSelfUnit(battle.units, selfId)) {
            this.clearTeam();
            this.publish();
            return;
        }
        this.publish();
        const roleIds = team.members.filter(member => member.unitType === RallyUnitType.AutoJoin)
            .map(member => member.roleId);
        EventMgr.instance.emit(BIGMAP_BATTLE_READY, {
            rallyAutoJoin: { roleIds, developInterval: this.options.config.battle.autoJoinDevelopInterval },
            battle, battleType: ZC_BATTLE_TYPE_SLG_MONSTER, rally: true,
        } satisfies IBigMapBattleReady);
    }

    private onAutoJoinBro(message: unknown): void {
        if (this.isDisposed) return;
        const bro = normalizeAutoJoinBro(message);
        if (!bro) return;
        this.options.autoJoinModel.applyBro({ reason: bro.reason, state: bro.state });
        if (bro.reason === RallyAutoJoinReason.Settled && this.options.teamModel.isAutoJoinSeat) this.clearTeam();
        this.options.invalidateAction?.();
        if (bro.reason === RallyAutoJoinReason.Close) {
            if (bro.state.closeReason === RallyAutoJoinCloseReason.Expired) this.notice(RallyNotice.AutoJoinExpired);
            else if (bro.state.closeReason === RallyAutoJoinCloseReason.CountUsed) this.notice(RallyNotice.AutoJoinCountUsed);
        }
        this.publish();
    }

    private tick(): void {
        if (this.isDisposed) return;
        const second = Math.floor(this.options.now());
        if (second === this.lastPublishedSecond) return;
        this.publish();
    }

    private publish(): void {
        if (this.isDisposed) return;
        this.lastPublishedSecond = Math.floor(this.options.now());
        EventMgr.instance.emit(RallyViewEvent.Render, {
            state: this.snapshot, scope: this.eventScope,
        } satisfies IRallyRenderEvent);
    }

    private notice(notice: RallyNotice): void {
        if (this.isDisposed) return;
        EventMgr.instance.emit(RallyViewEvent.Command, {
            command: { kind: RallyViewCommand.Notice, notice }, scope: this.eventScope,
        } satisfies IRallyViewCommandEvent);
    }

    private noticeStatus(status: RallyRequestStatus): void {
        if (status === RallyRequestStatus.Ok || status === RallyRequestStatus.Rejected || status === RallyRequestStatus.Disposed) return;
        if (status === RallyRequestStatus.Invalid) this.notice(RallyNotice.RequestInvalid);
        else if (status === RallyRequestStatus.Busy) this.notice(RallyNotice.RequestBusy);
        else if (status === RallyRequestStatus.Offline) this.notice(RallyNotice.RequestOffline);
        else this.notice(RallyNotice.RequestUnconfirmed);
    }
}
