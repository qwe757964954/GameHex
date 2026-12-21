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
import { TerritoryModelOutput, TerritoryUiEvent, TerritoryViewCommand, TerritoryViewEvent, type ITerritoryIntentEvent, type TerritoryIntentEvent, type TerritoryViewCommandEvent, TerritoryIntent } from './TerritoryEvents';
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
}

export class TerritoryController extends ControllerBase {
    private ticking = false;
    private stopOutput: (() => void) | null = null;
    private pendingBossPreBattleIntent: TerritoryIntentEvent | null = null;
    private renderRevision = 0;
    private lastRenderState: ITerritoryRenderState | null = null;

    constructor(private readonly model: TerritoryModel, private readonly options: ITerritoryControllerOptions) {
        super(options.context, 'territory-controller');
    }

    start(): void {
        this.stopOutput = this.model.onOutput((output) => this.onOutput(output));
        this.bindNetworkEvents();
        this.own(() => GameNet.instance.removeCaller(this));
        this.own(this.options.roleCache.subscribe(this, () => {
            this.model.refreshWalletFromServer();
        }));
        this.bindUiEvents();
        this.model.start();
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
        this.listen(GuideEvent.Output, this.onGuideOutput);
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
        }
    }
    private autoStartBattleLevelOf(site: TerritorySite): number {
        return this.model.pendingAutoStartBattleLevel(site);
    }
    private detailBattleLevelIdOf(): number {
        return this.model.detailBattleLevelId;
    }
    private onOutput(output: TerritoryModelOutputEvent): void {
        if (output.kind === TerritoryModelOutput.Navigate) {
            const ready = this.options.battle?.prepare(output.payload, this.scope);
            this.command({ kind: TerritoryViewCommand.Navigate, payload: output.payload, ready });
        } else if (output.kind === TerritoryModelOutput.Changed) this.publish(output.isInitialCellSync);
        else if (output.kind === TerritoryModelOutput.FocusCell) {
            this.command({ kind: TerritoryViewCommand.FocusCell, cellId: output.cellId, notice: output.notice });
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
        EventMgr.instance.emit(TerritoryViewEvent.Render, { state: next });
    }
    private tick(slow: boolean): void {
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
        this.model.dispose();
        this.stopOutput?.();
        this.stopOutput = null;
        super.dispose();
    }
}
