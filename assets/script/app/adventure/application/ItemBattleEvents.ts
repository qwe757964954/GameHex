import type { ItemBattleType } from '../model/ItemBattleModel';

/** 材料副本弹窗事件名（View 派发意图，Controller 派发只读输出）。 */
export enum ItemBattleEvent {
    Challenge = 'item-battle:challenge',
    Retry = 'item-battle:retry',
    StepLevel = 'item-battle:step-level',
    Output = 'item-battle:output',
}

export enum ItemBattleOutput {
    Render = 'render',
    Tip = 'tip',
    Close = 'close',
}

export enum ItemBattleTipTone {
    Normal = 'normal',
    Error = 'error',
    Loading = 'loading',
}

export interface IItemBattleRewardSlot {
    readonly resId: number;
    readonly amount: number;
}

export interface IItemBattleViewState {
    readonly type: ItemBattleType;
    readonly title: string;
    readonly stageCaption: string;
    readonly progressText: string;
    readonly objectiveText: string;
    readonly descriptionText: string;
    readonly rewards: readonly IItemBattleRewardSlot[];
    readonly staminaCost: number;
    readonly tipText: string;
    readonly tipTone: ItemBattleTipTone;
    readonly fightCaption: string;
    readonly canFight: boolean;
    readonly canRetry: boolean;
    readonly showLevelStepper: boolean;
    readonly canPrev: boolean;
    readonly canNext: boolean;
    readonly isLoading: boolean;
}

export type ItemBattleOutputEvent =
    | { readonly kind: ItemBattleOutput.Render; readonly state: IItemBattleViewState }
    | { readonly kind: ItemBattleOutput.Tip; readonly text: string }
    | { readonly kind: ItemBattleOutput.Close };

export const ITEM_BATTLE_TEXTS = Object.freeze({
    loading: '正在同步副本信息…',
    loadingButton: '加载中…',
    retryButton: '重新加载',
    fight: '开始挑战',
    fighting: '正在进入…',
    stageCaption: (order: number) => `第 ${order} 关`,
    progressText: (cleared: number, total: number, allCleared: boolean) =>
        allCleared ? `已全部通关（${total} / ${total} 关）` : `已通关 ${cleared} / ${total} 关`,
    offlineTip: '当前网络未连接，请检查网络后重试',
    loadFailedTip: '获取材料副本信息失败，点击下方按钮重试',
    configMissingTip: '当前副本关卡配置暂不可用',
    battleStartFailedTip: '进入材料副本失败，请稍后重试',
    allClearedHint: '已达最高层，可切换任意关卡重复挑战',
    switchHint: (unlocked: number) => `已解锁至第 ${unlocked} 关，可点击左右箭头切换`,
});
