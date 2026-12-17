import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { reportGuideComplete } from '../../guide/application/GuideEvents';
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
import { TerritoryModelOutput, TerritoryUiEvent, TerritoryViewCommand, TerritoryViewEvent, type ITerritoryIntentEvent, type TerritoryViewCommandEvent, TerritoryIntent } from './TerritoryEvents';
import { buildTerritoryViewState, isTerritoryChestActionable } from './TerritoryViewState';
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

/** Owns all business inputs and clocks. Views only send intents. */
export class TerritoryController extends ControllerBase {
    private ticking = false;
    private stopOutput: (() => void) | null = null;

    /** Model 由 `TerritoryEntry` 装配好传进来；Controller 只消费，不再参与构造。 */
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
        // 写请求只发不等：回包全部走事件通道，解成结构化结果后回灌 Model。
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
                // 新手引导：关卡点击完成 siteTap；宝箱据点两步（翻出/点开）均完成 tileFlipped。
                // 必须在操作切实受理后上报，防止未响应时误推引导进度。
                const canFlip = isTerritoryChestActionable(this.model.state, intent.cellId);
                if (site && this.model.selectSite(site)) {
                    if (canFlip) reportGuideComplete('tileFlipped');
                    else if (isTerritoryBattleSite(site)) reportGuideComplete('siteTap');
                } else {
                    // 探针⑤：站点命中、但模型拒收（银币不足 / 锁定 / 这一步本来就不能翻）。
                    // 🔴 不能把上报改成 `accepted` 变量：上面两行被 `guide-wiring` 按源码钉死
                    // （上报必须与 `selectSite` 的返回值同表达式），所以探针只能挂在 else 里。
                    guideClickTrace('controller 拒收', {
                        kind: intent.kind, cell: intent.cellId, site: Boolean(site), canFlip,
                    });
                }
                break;
            }
            case TerritoryIntent.RandomTap: {
                // 新手引导：随机资源点开始翻开时上报 tileFlipped。
                if (this.model.selectRandomResource(intent.cellId)) reportGuideComplete('tileFlipped');
                break;
            }
            case TerritoryIntent.ClaimIdleRewards: void this.model.claimIdleRewards(this.options.now?.() ?? Date.now()); break;
            case TerritoryIntent.SweepChapter: void this.model.sweepIdleRewards(intent.times); break;
            // 升级怪物宝箱：消耗与成功判定全在服务端（`CmdCityChapterUpMonsterBoxLvReqMsg`）。
            case TerritoryIntent.UpgradeMonsterBox: void this.model.upgradeMonsterBox(intent.cellId); break;
            // 动画演完 ⇒ 才落地结果（失败弹 toast；成功主反馈是视图播的字特效，见 `TerritoryIntent` 注释）。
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
                if (canStart) this.command({ kind: TerritoryViewCommand.PrepareBattle });
                this.model.requestBattle();
                // 新手引导 5-2「进入战斗」：仅在开战流程真正受理时上报。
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
            // 翻开地块类任务的「前往」：只指路，不选点、不开详情。
            case TerritoryIntent.FocusNextUnlock: this.command({ kind: TerritoryViewCommand.FocusNextUnlock }); break;
        }
    }
    private onOutput(output: TerritoryModelOutputEvent): void {
        if (output.kind === TerritoryModelOutput.Navigate) {
            const ready = this.options.battle?.prepare(output.payload, this.scope);
            this.command({ kind: TerritoryViewCommand.Navigate, payload: output.payload, ready });
        } else if (output.kind === TerritoryModelOutput.Changed) this.publish(output.isInitialCellSync);
        // 模型判定出来的焦点格（点击被前置挡住）⇒ 翻成视图命令；`notice` 原样带过去，
        // 页面据此决定到位后要不要抖一下。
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
        EventMgr.instance.emit(TerritoryViewEvent.Render, { state: buildTerritoryViewState(state, isInitialCellSync) });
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
        this.model.dispose();
        this.stopOutput?.();
        this.stopOutput = null;
        super.dispose();
    }
}
