import {
    DEFENCE_MOD_WAVE_TABLE,
    ITEM_BATTLE_CONFIG_TABLE,
    LEVEL_INFO_TABLE,
    MONSTER_CARD_TABLE,
    NPC_TEAM_TABLE,
    PVP_CARD_TABLE,
} from '../../../core/config/TableNames';
import { NetFailureReason } from '../../../core/types/NetResult';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { itemBattleParams, ZC_BATTLE_TYPE_ITEM_BATTLE, type ZCBattleStart } from '../../battle/BattleStartModel';
import type { IBattleStartRequest } from '../../battle/BattleStartService';
import { ScopedRequestStatus } from '../../net/ScopedNetSender';
import type { ZCGameEntryParams } from '../../zcds/application/ZCGameEntry';
import {
    buildItemBattleStageSpec,
    findItemBattleStaminaCost,
    ITEM_BATTLE_META,
    ItemBattleType,
    mergeItemBattleSyncInfo,
    parseItemBattleConfigRows,
    parseItemBattleInfos,
    resolveItemBattleProgress,
    stepItemBattleOrder,
    type IItemBattleStageRow,
} from '../model/ItemBattleModel';
import {
    ITEM_BATTLE_TEXTS,
    ItemBattleEvent,
    ItemBattleOutput,
    ItemBattleTipTone,
    type IItemBattleViewState,
    type ItemBattleOutputEvent,
} from './ItemBattleEvents';
import type { IItemBattleRepository } from './ItemBattleRepository';

export interface IItemBattlePushPort {
    addEvent(eventName: string, caller: object, callback: (msg: unknown) => void): void;
    removeCaller(caller: object): void;
}

export interface IItemBattleBattlePort {
    readonly isConnected: boolean;
    start(params: readonly string[], caller: object): IBattleStartRequest;
    enter(params: ZCGameEntryParams, settled: (entered: boolean) => void): () => void;
}

export class ItemBattleController extends ControllerBase {
    private stages: readonly IItemBattleStageRow[] = [];
    private levelRows: readonly unknown[] = [];
    private progressByType: ReadonlyMap<ItemBattleType, number> = new Map();
    private selectedOrder: number | null = null;
    private isLoading = true;
    private infoFailed = false;
    private startingBattle = false;
    private challengeRequest: IBattleStartRequest | null = null;
    private stopBattleSwitch: (() => void) | null = null;

    constructor(
        private readonly context: IControllerContext,
        private readonly dungeonType: ItemBattleType,
        private readonly repository: IItemBattleRepository,
        private readonly pushPort: IItemBattlePushPort | null,
        private readonly battlePort: IItemBattleBattlePort | null,
    ) {
        super(context, 'item-battle');
    }

    start(): void {
        this.listen(ItemBattleEvent.Challenge, this.onChallenge);
        this.listen(ItemBattleEvent.Retry, this.onRetry);
        this.listen(ItemBattleEvent.StepLevel, this.onStepLevel);
        this.pushPort?.addEvent('CmdItemBattleSyncBroMsg', this, this.onSyncPush);
        this.publishState();
        void this.loadInitialData();
    }

    private onRetry(): void {
        if (this.isLoading || this.startingBattle) return;
        this.isLoading = true;
        this.infoFailed = false;
        this.publishState();
        void this.loadInitialData();
    }

    private async loadInitialData(): Promise<void> {
        let configRows: readonly unknown[] = [];
        let levels: readonly unknown[] = [];
        try {
            const [itemBattleRows, levelRows] = await Promise.all([
                this.context.configs.getTable(ITEM_BATTLE_CONFIG_TABLE),
                this.context.configs.getTable(LEVEL_INFO_TABLE),
            ]);
            configRows = itemBattleRows;
            levels = levelRows;
        } catch (error) {
            console.error('[ItemBattleController] 材料副本配置加载失败', error);
        }
        if (this.isDisposed) return;

        const byType = parseItemBattleConfigRows(configRows);
        this.stages = byType.get(this.dungeonType) ?? [];
        this.levelRows = levels;

        const outcome = await this.repository.getInfo();
        if (this.isDisposed) return;

        this.isLoading = false;
        if (outcome.status === ScopedRequestStatus.Ok) {
            this.infoFailed = false;
            const fetched = parseItemBattleInfos(outcome.response?.items);
            const merged = new Map(fetched);
            for (const [type, level] of this.progressByType.entries()) {
                if (!merged.has(type) || level > (merged.get(type) ?? 0)) {
                    merged.set(type, level);
                }
            }
            this.progressByType = merged;
        } else {
            this.infoFailed = true;
            if (outcome.status === ScopedRequestStatus.Offline) {
                this.publishTip(ITEM_BATTLE_TEXTS.offlineTip);
            } else if (outcome.status === ScopedRequestStatus.Unconfirmed) {
                this.publishTip(ITEM_BATTLE_TEXTS.loadFailedTip);
            }
        }
        this.publishState();
    }

    private onSyncPush(msg: unknown): void {
        const info = (msg as CmdItemBattleSyncBroMsg | null)?.info;
        const next = mergeItemBattleSyncInfo(this.progressByType, info);
        if (next === this.progressByType) return;
        this.progressByType = next;
        if (info && info.type === this.dungeonType) {
            this.infoFailed = false;
            this.selectedOrder = null;
        }
        this.publishState();
    }

    private onStepLevel(delta: -1 | 1): void {
        if (this.isLoading || this.startingBattle || !this.stages.length) return;
        const progress = resolveItemBattleProgress(
            this.stages,
            this.progressByType.get(this.dungeonType),
            this.selectedOrder,
        );
        const nextOrder = stepItemBattleOrder(this.stages, progress.selectedOrder, progress.unlockedOrder, delta);
        if (nextOrder === progress.selectedOrder) return;
        this.selectedOrder = nextOrder;
        this.publishState();
    }

    private async onChallenge(): Promise<void> {
        if (this.isLoading || this.infoFailed || this.startingBattle) return;
        if (!this.battlePort || !this.battlePort.isConnected) {
            this.publishTip(ITEM_BATTLE_TEXTS.offlineTip);
            return;
        }
        const progress = resolveItemBattleProgress(
            this.stages,
            this.progressByType.get(this.dungeonType),
            this.selectedOrder,
        );
        const stage = progress.stage;
        if (!stage) {
            this.publishTip(ITEM_BATTLE_TEXTS.configMissingTip);
            return;
        }

        this.startingBattle = true;
        this.publishState();

        let npcTeams: readonly unknown[] = [];
        let defenceWaves: readonly unknown[] = [];
        let pvpCards: readonly unknown[] = [];
        let monsterCards: readonly unknown[] = [];
        try {
            [npcTeams, defenceWaves, pvpCards, monsterCards] = await Promise.all([
                this.context.configs.getTable(NPC_TEAM_TABLE),
                this.context.configs.getTable(DEFENCE_MOD_WAVE_TABLE),
                this.context.configs.getTable(PVP_CARD_TABLE),
                this.context.configs.getTable(MONSTER_CARD_TABLE),
            ]);
        } catch (error) {
            console.error('[ItemBattleController] 加载材料副本战斗配置失败', error);
            if (this.isDisposed) return;
            this.startingBattle = false;
            this.publishState();
            this.publishTip(ITEM_BATTLE_TEXTS.configMissingTip);
            return;
        }
        if (this.isDisposed) return;

        const spec = buildItemBattleStageSpec(stage, {
            levels: this.levelRows,
            npcTeams,
            defenceWaves,
            pvpCards,
            monsterCards,
        });
        if (!spec) {
            this.startingBattle = false;
            this.publishState();
            this.publishTip(ITEM_BATTLE_TEXTS.configMissingTip);
            return;
        }

        const request = this.battlePort.start(itemBattleParams(stage.type, stage.order), this);
        this.challengeRequest = request;
        let started: ZCBattleStart | null = null;
        try {
            started = await request;
        } finally {
            if (this.challengeRequest === request) this.challengeRequest = null;
        }
        if (this.isDisposed) return;

        if (!started) {
            this.startingBattle = false;
            this.publishState();
            if (request.failure !== NetFailureReason.ServerError) {
                this.publishTip(ITEM_BATTLE_TEXTS.battleStartFailedTip);
            }
            return;
        }

        const entryParams: ZCGameEntryParams = {
            battle: started,
            battleType: ZC_BATTLE_TYPE_ITEM_BATTLE,
            itemBattleType: stage.type,
            pve: spec.pve,
        };
        this.stopBattleSwitch = this.battlePort.enter(entryParams, entered => {
            this.stopBattleSwitch = null;
            if (this.isDisposed) return;
            if (entered) {
                this.publish({ kind: ItemBattleOutput.Close });
                return;
            }
            this.startingBattle = false;
            this.publishState();
            this.publishTip(ITEM_BATTLE_TEXTS.battleStartFailedTip);
        });
    }

    private publishState(): void {
        const meta = ITEM_BATTLE_META[this.dungeonType];
        const progress = resolveItemBattleProgress(
            this.stages,
            this.progressByType.get(this.dungeonType),
            this.selectedOrder,
        );
        const stage = progress.stage;
        const canRetry = !this.isLoading && !this.startingBattle && this.infoFailed;
        const canFight = !this.isLoading && !this.infoFailed && !this.startingBattle && stage !== null;
        const canSwitch = !this.isLoading && !this.infoFailed && !this.startingBattle;
        const showLevelStepper = progress.unlockedOrder > progress.minOrder;
        const staminaCost = !this.isLoading && !this.infoFailed && stage
            ? findItemBattleStaminaCost(this.levelRows, stage.battleId) : 0;

        let tipText = '';
        let tipTone = ItemBattleTipTone.Normal;
        if (this.isLoading) {
            tipText = ITEM_BATTLE_TEXTS.loading;
            tipTone = ItemBattleTipTone.Loading;
        } else if (this.infoFailed) {
            tipText = ITEM_BATTLE_TEXTS.loadFailedTip;
            tipTone = ItemBattleTipTone.Error;
        } else if (progress.isAllCleared) {
            tipText = ITEM_BATTLE_TEXTS.allClearedHint;
        } else if (showLevelStepper) {
            tipText = ITEM_BATTLE_TEXTS.switchHint(progress.unlockedOrder);
        }

        let fightCaption: string = ITEM_BATTLE_TEXTS.fight;
        if (this.startingBattle) {
            fightCaption = ITEM_BATTLE_TEXTS.fighting;
        } else if (this.isLoading) {
            fightCaption = ITEM_BATTLE_TEXTS.loadingButton;
        } else if (canRetry) {
            fightCaption = ITEM_BATTLE_TEXTS.retryButton;
        }

        const state: IItemBattleViewState = {
            type: this.dungeonType,
            title: meta.title,
            stageCaption: stage ? ITEM_BATTLE_TEXTS.stageCaption(stage.order) : ITEM_BATTLE_TEXTS.loading,
            progressText: progress.totalCount > 0
                ? ITEM_BATTLE_TEXTS.progressText(progress.clearedCount, progress.totalCount, progress.isAllCleared)
                : ITEM_BATTLE_TEXTS.loading,
            objectiveText: meta.objective,
            descriptionText: meta.description,
            rewards: meta.previewRewardResIds.map(resId => ({ resId, amount: 0 })),
            staminaCost,
            tipText,
            tipTone,
            fightCaption,
            canFight,
            canRetry,
            showLevelStepper,
            canPrev: canSwitch && progress.canPrev,
            canNext: canSwitch && progress.canNext,
            isLoading: this.isLoading,
        };
        this.publish({ kind: ItemBattleOutput.Render, state });
    }

    private publishTip(text: string): void {
        this.publish({ kind: ItemBattleOutput.Tip, text });
    }

    private publish(output: ItemBattleOutputEvent): void {
        EventMgr.instance.emit(ItemBattleEvent.Output, output);
    }

    dispose(): void {
        this.challengeRequest?.cancel();
        this.challengeRequest = null;
        this.stopBattleSwitch?.();
        this.stopBattleSwitch = null;
        this.pushPort?.removeCaller(this);
        this.repository.dispose();
        super.dispose();
    }
}
