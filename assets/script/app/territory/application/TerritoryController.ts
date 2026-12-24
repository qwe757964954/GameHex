import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { GuideEvent, GuideOutput, isGuideEventStepPlayed, reportGuideComplete, requestGuideEventStep, type GuideOutputEvent } from '../../guide/application/GuideEvents';
import { BOSS_10005_LEVEL_ID, BOSS_10005_PRE_DIALOG, BOSS_10005_PRE_STEP } from '../../guide/model/GuideBoss10005Config';
import { guideClickTrace } from '../../guide/application/GuideClickProbe';
import { GameNet } from '../../net/GameNet';
import { EventMgr } from '../../../framework/event/EventMgr';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import type {
    ITerritoryNavigateBattlePayload,
    TerritoryModel,
    TerritoryModelOutputEvent,
} from './TerritoryModel';
import type { TerritoryCellRepository } from './TerritoryCellRepository';
import {
    TerritoryModelOutput,
    TerritoryUiEvent,
    TerritoryViewCommand,
    TerritoryViewEvent,
    type IChapterTitleRewardClaimedEvent,
    type ITerritoryIntentEvent,
    type TerritoryIntentEvent,
    type TerritoryViewCommandEvent,
    TerritoryIntent,
} from './TerritoryEvents';
import type { ChapterTitleRewardGateway } from './ChapterTitleRewardGateway';
import { buildTerritoryViewState, isTerritoryChestActionable, type ITerritoryRenderState } from './TerritoryViewState';
import { TERRITORY_TEXTS } from '../model/TerritoryTexts';
import { isTerritoryBattleSite, type TerritorySite } from '../model/TerritoryMapConfig';

export interface ITerritoryControllerOptions {
    readonly context: IControllerContext;
    readonly roleCache: { subscribe(caller: object, callback: () => void): () => void };
    readonly cells: TerritoryCellRepository;
    readonly schedule: (callback: () => void, seconds: number) => () => void;
    readonly now?: () => number;
    readonly battle?: {
        prepare(payload: ITerritoryNavigateBattlePayload, owner: ResourceScope): Promise<unknown> | undefined;
        enter(payload: ITerritoryNavigateBattlePayload): void;
    };
    readonly chapterTitleRewards?: Pick<ChapterTitleRewardGateway, 'fetchClaimedIndexes' | 'claim'>;
    readonly showClaimedRewards?: (goods: readonly unknown[]) => void;
}

export class TerritoryController extends ControllerBase {
    private ticking = false;
    private battleSuspended = false;
    private unsubscribeRole: (() => void) | null = null;
    private stopOutput: (() => void) | null = null;
    private pendingBossPreBattleIntent: TerritoryIntentEvent | null = null;
    private renderRevision = 0;
    private lastRenderState: ITerritoryRenderState | null = null;
    private rewardLoadedChapterId = 0;
    private rewardLoadRevision = 0;
    private claimingCollectReward = false;

    constructor(private readonly model: TerritoryModel, private readonly options: ITerritoryControllerOptions) {
        super(options.context, 'territory-controller');
    }

    start(): void {
        this.stopOutput = this.model.onOutput((output) => this.onOutput(output));
        this.bindNetworkEvents();
        this.own(() => GameNet.instance.removeCaller(this));
        this.bindRoleCache();
        this.own(() => this.unsubscribeRole?.());
        this.bindUiEvents();
        this.model.start();
    }

    private bindRoleCache(): void {
        this.unsubscribeRole = this.options.roleCache.subscribe(this, () => {
            this.model.refreshWalletFromServer();
        });
    }

    suspendForBattle(): boolean {
        if (!this.model.suspendForBattle()) return false;
        this.battleSuspended = true;
        this.pendingBossPreBattleIntent = null;
        EventMgr.instance.offTarget(this);
        GameNet.instance.removeCaller(this);
        this.unsubscribeRole?.();
        this.unsubscribeRole = null;
        return true;
    }

    resumeAfterBattle(): void {
        if (!this.battleSuspended) return;
        this.battleSuspended = false;
        this.bindNetworkEvents();
        this.bindRoleCache();
        this.bindUiEvents();
        this.model.resumeAfterBattle();
    }

    private bindNetworkEvents(): void {
        GameNet.instance.addEvent('CmdCityChapterPassCellBroMsg', this, this.onPassCellsBro);
        GameNet.instance.addEvent('CmdCityChapterCellInfoRspMsg', this, this.onCellInfo);
        GameNet.instance.addEvent('CmdCityChapterUnlockCellRspMsg', this, this.onUnlockRsp);
        GameNet.instance.addEvent('CmdCityChapterPassCellRspMsg', this, this.onPassRsp);
        GameNet.instance.addEvent('CmdCityChapterSweepRspMsg', this, this.onSweepRsp);
        GameNet.instance.addEvent('CmdCityChapterIdleRewardRspMsg', this, this.onIdleRewardRsp);
        GameNet.instance.addEvent('CmdCityChapterUpMonsterBoxLvRspMsg', this, this.onMonsterBoxRsp);
        GameNet.instance.addEvent('reconnectSuccessAndLogin', this, this.onSessionRestored);
    }
    private onSessionRestored(): void {
        this.model.refreshCurrentChapterCells();
    }
    private onUnlockRsp(message: unknown): void {
        this.model.applyUnlockRsp(this.options.cells.readUnlockRsp(message));
    }
    private onPassRsp(message: unknown): void {
        this.model.applyPassRsp(this.options.cells.readPassRsp(message));
    }
    private onSweepRsp(message: unknown): void {
        this.model.applySweepRsp(this.options.cells.readSweepRsp(message));
    }
    private onIdleRewardRsp(message: unknown): void {
        this.model.applyIdleRewardRsp(this.options.cells.readIdleRewardRsp(message));
    }
    private onMonsterBoxRsp(message: unknown): void {
        this.model.applyMonsterBoxRsp(this.options.cells.readMonsterBoxRsp(message));
    }
    private onPassCellsBro(message: unknown): void {
        const bro = this.options.cells.readPassCellsBro(message);
        if (bro) this.model.applyPassCellsBro(bro.levelChapter, bro.cellIds);
    }
    private onCellInfo(message: unknown): void {
        const state = this.options.cells.readCellInfo(message);
        if (state) this.model.applyCellInfoState(state);
    }
    private bindUiEvents(): void {
        this.listen(TerritoryUiEvent.Intent, this.onIntent);
        this.listen(TerritoryUiEvent.Ready, this.onReady);
        this.listen(TerritoryUiEvent.Disposed, this.onDisposed);
        this.listen(TerritoryUiEvent.ChapterTitleRewardClaimed, this.onExternalRewardClaimed);
        this.listen(GuideEvent.Output, this.onGuideOutput);
    }

    private onExternalRewardClaimed(event: IChapterTitleRewardClaimedEvent): void {
        if (!event || !Array.isArray(event.indexes) || event.indexes.length === 0) return;
        this.model.mergeChapterCollectClaimedIndexes(event.chapterId, event.indexes);
    }

    private onGuideOutput(output: GuideOutputEvent): void {
        if (output.kind !== GuideOutput.Render) return;
        if (!output.detachedEnded || output.completedStepId !== BOSS_10005_PRE_STEP) return;
        const pending = this.pendingBossPreBattleIntent;
        if (!pending) return;
        this.pendingBossPreBattleIntent = null;
        this.onIntent({ intent: pending });
    }

    private holdForBossPreBattle(levelId: number, intent: TerritoryIntentEvent): boolean {
        if (levelId !== BOSS_10005_LEVEL_ID || isGuideEventStepPlayed(BOSS_10005_PRE_DIALOG)) return false;
        if (!this.playBossPreBattleDialog()) return false;
        this.pendingBossPreBattleIntent = intent;
        return true;
    }

    private playBossPreBattleDialog(): boolean {
        let entered = false;
        const probe = (output: GuideOutputEvent): void => {
            if (output.kind === GuideOutput.Render && output.state.stepId === BOSS_10005_PRE_STEP) entered = true;
        };
        EventMgr.instance.on(GuideEvent.Output, probe, this);
        try {
            requestGuideEventStep(BOSS_10005_PRE_DIALOG);
        } finally {
            EventMgr.instance.off(GuideEvent.Output, probe, this);
        }
        return entered;
    }
    private onReady(): void {
        this.publish();
    }
    private onDisposed(): void {
        this.dispose();
    }
    private onIntent(event: ITerritoryIntentEvent): void {
        const intent = event.intent;
        switch (intent.kind) {
            case TerritoryIntent.SiteTap: {
                let site: TerritorySite | null = null;
                const sites = this.model.state.map?.sites;
                if (sites) {
                    for (let i = 0; i < sites.length; i++) {
                        if (sites[i].cellId === intent.cellId) {
                            site = sites[i];
                            break;
                        }
                    }
                }
                const canFlip = isTerritoryChestActionable(this.model.state, intent.cellId);
                if (site && this.holdForBossPreBattle(this.autoStartBattleLevelOf(site), intent)) break;
                if (site && this.model.selectSite(site)) {
                    if (canFlip) reportGuideComplete('tileFlipped');
                    else if (isTerritoryBattleSite(site)) reportGuideComplete('siteTap');
                } else {
                    guideClickTrace('controller 拒收', {
                        kind: intent.kind, cell: intent.cellId, site: Boolean(site), canFlip,
                    });
                }
                break;
            }
            case TerritoryIntent.RandomTap: {
                if (this.model.selectRandomResource(intent.cellId)) reportGuideComplete('tileFlipped');
                break;
            }
            case TerritoryIntent.ClaimIdleRewards: void this.model.claimIdleRewards(this.options.now?.() ?? Date.now()); break;
            case TerritoryIntent.SweepChapter: void this.model.sweepIdleRewards(intent.times); break;
            case TerritoryIntent.UpgradeMonsterBox: void this.model.upgradeMonsterBox(intent.cellId); break;
            case TerritoryIntent.MonsterBoxRollSettled: this.model.notifyMonsterBoxRollSettled(intent.cellId, intent.fxPlayed); break;
            case TerritoryIntent.Chapter: this.model.switchChapter(intent.offset); break;
            case TerritoryIntent.SelectChapter: this.model.selectChapter(intent.chapterId); break;
            case TerritoryIntent.EnterBattle: {
                if (!this.options.battle) throw new Error('领地战斗入口尚未装配');
                this.options.battle.enter(intent.payload);
                break;
            }
            case TerritoryIntent.Battle: {
                const canStart = this.model.canRequestBattle ? this.model.canRequestBattle() : true;
                if (canStart && this.holdForBossPreBattle(this.detailBattleLevelIdOf(), intent)) break;
                if (canStart) this.command({ kind: TerritoryViewCommand.PrepareBattle });
                this.model.requestBattle();
                if (canStart) reportGuideComplete('battleStarted');
                break;
            }
            case TerritoryIntent.CloseDetail: this.model.closeDetail(); break;
            case TerritoryIntent.KeepBattleRequest: this.model.keepBattleRequest(); break;
            case TerritoryIntent.CancelBattleStart: this.model.cancelBattleStart(); break;
            case TerritoryIntent.OpenLevelTip: this.model.openLevelTip(); break;
            case TerritoryIntent.CloseLevelTip: this.model.closeLevelTip(); break;
            case TerritoryIntent.Scout: this.command({ kind: TerritoryModelOutput.Tip, payload: { text: TERRITORY_TEXTS.asyncPlayerScoutUnavailable } }); break;
            case TerritoryIntent.FocusLevel: {
                const cellId = this.model.focusCurrentLevel();
                if (cellId !== null) this.command({ kind: TerritoryViewCommand.FocusCell, cellId });
                break;
            }
            case TerritoryIntent.FocusNextUnlock: this.command({ kind: TerritoryViewCommand.FocusNextUnlock }); break;
            case TerritoryIntent.ClaimChapterCollectReward: void this.claimChapterCollectReward(); break;
        }
    }

    private async fetchChapterCollectClaimed(chapterId: number, maxIndex: number): Promise<void> {
        const gateway = this.options.chapterTitleRewards;
        if (!gateway || chapterId <= 0) return;
        const revision = ++this.rewardLoadRevision;
        this.rewardLoadedChapterId = chapterId;
        const claimed = await gateway.fetchClaimedIndexes(chapterId, this, maxIndex);
        if (this.isDisposed || revision !== this.rewardLoadRevision) return;
        if (!claimed) {
            if (this.rewardLoadedChapterId === chapterId) this.rewardLoadedChapterId = 0;
            return;
        }
        this.model.setChapterCollectClaimedIndexes(chapterId, claimed);
    }

    private async claimChapterCollectReward(): Promise<void> {
        const gateway = this.options.chapterTitleRewards;
        if (!gateway || this.claimingCollectReward) return;
        const current = this.lastRenderState;
        const collect = current?.collectProgress;
        if (!current || !collect || !collect.valid || collect.claimableIndexes.length === 0) return;
        const chapterId = collect.chapterId;
        const tierCount = collect.tiers.length;
        const goods: unknown[] = [];
        let failed = false;
        this.claimingCollectReward = true;
        try {
            for (let i = 0; i < collect.claimableIndexes.length; i++) {
                const claim = await gateway.claim(chapterId, collect.claimableIndexes[i], this, tierCount);
                if (this.isDisposed) return;
                if (!claim) {
                    failed = true;
                    break;
                }
                this.model.mergeChapterCollectClaimedIndexes(chapterId, [claim.index]);
                if (claim.goods.length > 0) goods.push(...claim.goods);
            }
        } finally {
            this.claimingCollectReward = false;
        }
        if (goods.length > 0) this.options.showClaimedRewards?.(goods);
        if (failed) {
            this.command({
                kind: TerritoryModelOutput.Tip,
                payload: { text: TERRITORY_TEXTS.fixedResourceClaimFailed },
            });
            void this.fetchChapterCollectClaimed(chapterId, tierCount);
        }
    }
    private autoStartBattleLevelOf(site: TerritorySite): number {
        return this.model.pendingAutoStartBattleLevel(site);
    }
    private detailBattleLevelIdOf(): number {
        return this.model.detailBattleLevelId;
    }
    private onOutput(output: TerritoryModelOutputEvent): void {
        if (this.battleSuspended) return;
        if (output.kind === TerritoryModelOutput.Navigate) {
            const ready = this.options.battle?.prepare(output.payload, this.scope);
            this.command({ kind: TerritoryViewCommand.Navigate, payload: output.payload, ready });
        } else if (output.kind === TerritoryModelOutput.Changed) this.publish(output.isInitialCellSync);
        else if (output.kind === TerritoryModelOutput.FocusCell) {
            this.command({ kind: TerritoryViewCommand.FocusCell, cellId: output.cellId, notice: output.notice });
        } else if (output.kind === TerritoryModelOutput.CellsPassed) {
            // 先同步刷新最新 ViewState（入口进度 passedCells），再发飞入命令；
            // 否则视图还拿着旧进度：enqueue 会把 displayPassed 回退到旧值-N，到达时也被旧值封顶。
            this.publish();
            this.command({
                kind: TerritoryViewCommand.CellsPassed,
                chapterId: output.chapterId,
                cellIds: output.cellIds,
            });
        } else this.command(output);
    }
    private publish(isInitialCellSync = false): void {
        const state = this.model.state;
        if (state.ready && !this.ticking) {
            this.ticking = true;
            this.own(this.options.schedule(() => this.tick(false), 1));
            this.own(this.options.schedule(() => this.tick(true), 60));
        }
        const previous = this.lastRenderState;
        const next = buildTerritoryViewState(state, isInitialCellSync, previous, ++this.renderRevision);
        this.lastRenderState = next;
        if (next.ready && next.chapterId > 0 && next.chapterId !== this.rewardLoadedChapterId
            && this.options.chapterTitleRewards) {
            void this.fetchChapterCollectClaimed(next.chapterId, next.collectProgress.tiers.length);
        }
        EventMgr.instance.emit(TerritoryViewEvent.Render, { state: next });
    }
    private tick(slow: boolean): void {
        if (this.battleSuspended) return;
        const now = this.options.now?.() ?? Date.now();
        if (slow) this.model.slowTick(now);
        else this.model.fastTick(now);
    }
    private command(command: TerritoryViewCommandEvent): void {
        EventMgr.instance.emit(TerritoryViewEvent.Command, { command });
    }
    dispose(): void {
        this.releaseInputs();
        this.pendingBossPreBattleIntent = null;
        this.lastRenderState = null;
        this.rewardLoadedChapterId = 0;
        this.rewardLoadRevision += 1;
        this.claimingCollectReward = false;
        this.model.dispose();
        this.stopOutput?.();
        this.stopOutput = null;
        super.dispose();
    }
}
