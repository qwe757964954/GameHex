/**
 * 卡牌弹窗（升级 / 布阵 / 技能）的意图与输出事件契约，只放事件名和 payload，本文件不许 import `cc`。
 * 视图 `EventMgr.emit(...)` 派发意图，控制器订阅；控制器发出输出，`PopupSession` 接收。
 */
import {
    CardSkillPhase,
    ICardSkillOpenData,
    ICardUpgradeViewState,
    LineupBoardPresentation,
    type CardSkillListPresentation,
} from './CardPresentations';
import type { ICardUnlockedContent } from './CardUnlockedPresentation';
import type { ICardUpgradedContent } from './CardUpgradedPresentation';
import type { ICardQualityBonusView } from './LineupQualityBonus';

/** 意图：视图 → 控制器；输出：控制器 → `CardPopupComposition` 的会话。 */
export enum CardPopupEvent {
    UpgradeIntent = 'card-popup:upgrade-intent',
    UpgradeOutput = 'card-popup:upgrade-output',
    BoardIntent = 'card-popup:board-intent',
    BoardOutput = 'card-popup:board-output',
    SkillIntent = 'card-popup:skill-intent',
    SkillOutput = 'card-popup:skill-output',
}

/** 升级弹窗的输出种类。 */
export enum CardUpgradeOutput {
    Render = 'render',
    Loading = 'loading',
    Failed = 'failed',
    OpenSkills = 'openSkills',
    HoldSkillUnlock = 'holdSkillUnlock',
    OpenUpgraded = 'openUpgraded',
    /** 0 级卡解锁成功（0 → 1）：走「恭喜解锁新角色」页，不走升级成功弹窗。 */
    OpenUnlocked = 'openUnlocked',
}

/** 来源为产生输出的升级控制器。loading 的 level 为 null 时收起遮罩。 */
export type CardUpgradeOutputEvent =
    | { readonly kind: CardUpgradeOutput.Render; readonly state: ICardUpgradeViewState }
    | { readonly kind: CardUpgradeOutput.Loading; readonly level: number | null }
    | { readonly kind: CardUpgradeOutput.Failed; readonly error: unknown }
    | { readonly kind: CardUpgradeOutput.OpenSkills; readonly data: ICardSkillOpenData }
    /**
     * 成功弹窗马上要盖上来：详情页的「技能解锁演出」先押后，等弹窗关掉再播。
     * 不带数据 —— 详情页手里本来就有待播清单，这里只是关闸。
     */
    | { readonly kind: CardUpgradeOutput.HoldSkillUnlock }
    | { readonly kind: CardUpgradeOutput.OpenUpgraded; readonly data: ICardUpgradedContent }
    /**
     * 0 → 1 解锁成功：只给「背景（按品阶）+ 立绘 + 名字」。
     * 与 `OpenUpgraded` 二选一 —— 解锁没有旧属性可比，不摆属性框与进度条。
     */
    | { readonly kind: CardUpgradeOutput.OpenUnlocked; readonly data: ICardUnlockedContent };

/** 布阵弹窗的输出种类。 */
export enum LineupBoardOutput {
    Render = 'render',
    Tip = 'tip',
    Close = 'close',
    OpenQualityBonus = 'openQualityBonus',
    Failed = 'failed',
}

/** 来源为产生输出的布阵弹窗控制器。 */
export type LineupBoardOutputEvent =
    | { readonly kind: LineupBoardOutput.Render; readonly state: LineupBoardPresentation }
    | { readonly kind: LineupBoardOutput.Tip; readonly text: string }
    | { readonly kind: LineupBoardOutput.Close }
    | { readonly kind: LineupBoardOutput.OpenQualityBonus; readonly view: ICardQualityBonusView }
    | { readonly kind: LineupBoardOutput.Failed; readonly error: unknown };

/** 技能升级弹窗的输出种类。 */
export enum CardSkillOutput {
    Render = 'render',
    Notify = 'notify',
    Close = 'close',
    Failed = 'failed',
}

/** 来源为产生输出的技能升级控制器；未加载完成前 state 为 null。 */
export type CardSkillOutputEvent =
    | { readonly kind: CardSkillOutput.Render; readonly state: CardSkillListPresentation | null }
    | { readonly kind: CardSkillOutput.Notify; readonly status: CardSkillPhase.Offline | CardSkillPhase.Failed }
    | { readonly kind: CardSkillOutput.Close }
    | { readonly kind: CardSkillOutput.Failed; readonly error: unknown };

/** 卡牌升级弹窗的操作意图种类。 */
export enum CardUpgradeIntent {
    Skills = 'skills',
    Submit = 'submit',
    Previous = 'previous',
    Next = 'next',
}

/** 卡牌升级弹窗的操作意图：查看技能、提交升级、切换上/下一张。 */
export type CardUpgradeIntentEvent = (
    { readonly kind: CardUpgradeIntent.Skills; readonly skillId: number } |
    { readonly kind: CardUpgradeIntent.Submit | CardUpgradeIntent.Previous | CardUpgradeIntent.Next }
);

/** 布阵弹窗的操作意图种类。 */
export enum LineupBoardIntent {
    Toggle = 'toggle',
    Preset = 'preset',
    Reset = 'reset',
    AutoDeploy = 'autoDeploy',
    Save = 'save',
    QualityBonus = 'qualityBonus',
}

/** 布阵弹窗的操作意图：点卡切换、切方案、一键下阵、一键上阵、保存、打开品质加成说明。 */
export type LineupBoardIntentEvent = (
    { readonly kind: LineupBoardIntent.Toggle; readonly cardId: string } |
    { readonly kind: LineupBoardIntent.Preset; readonly index: number } |
    { readonly kind: LineupBoardIntent.Reset } |
    { readonly kind: LineupBoardIntent.AutoDeploy } |
    { readonly kind: LineupBoardIntent.Save } |
    { readonly kind: LineupBoardIntent.QualityBonus }
);
