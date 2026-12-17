import type {
    ITerritoryNavigateBattlePayload,
    ITerritorySetBusyPayload,
    ITerritoryShowRewardsPayload,
    ITerritoryShowTipPayload,
} from './TerritoryModel';
import type { ITerritoryRenderState } from './TerritoryViewState';

/** Internal station input. MapView filters the session before playing feedback or emitting an intent. */
export const TERRITORY_EVENTS = { STATION_TAP: 'territory:station-tap' } as const;

/** `ChestRewardsReady` 的奖励条目：resId + number，quality 可选（宝石品质上游有则透传）。 */
export interface ITerritoryChestRewardEntry {
    readonly resId: number;
    readonly number: number;
    readonly quality?: number;
}

export const TerritoryUiEvent = {
    Intent: 'territory:ui-intent', Ready: 'territory:view-ready', Disposed: 'territory:view-disposed',
    /**
     * 章节入口（地图起始格的章节建筑 / 它头上的「章节」气泡）点了 ⇒ 宿主页开章节选择弹窗。
     *
     * 这一条**必须有名字**：`TerritoryStationView` 发它、`MainPage` 订阅它，谁都不知道对方。
     * 少了这个键两边都拿 `undefined` 当事件名 —— `emit` / `on` 恰好都落在同一个空键上，
     * 功能看着还能用，实际是「两条无关的 undefined 撞在一起」，加任何第三个事件就崩。
     */
    ChapterSelect: 'territory:chapter-select',
    /** 开箱揭晓完成；owner 为本次弹窗，entries 为已排序的奖励展示数据。 */
    ChestRevealed: 'territory:chest-revealed',
    /**
     * 领地宝箱开箱粒子动画播放完成，通知组合层依次展示传说英雄页及获得奖励弹窗。
     */
    ChestRewardsReady: 'territory:chest-rewards-ready',
    /**
     * 领地宝箱整段演出状态窗口。用于引导层避让，确保在开箱粒子与英雄结算弹窗全部完成后再推进引导。
     */
    ChestPresentation: 'territory:chest-presentation',
    /**
     * 进战斗 / 匹配的整页云层过场窗口（`playing: true` = 云层起演，`false` = 失败/取消还原）。
     * 引导层在云盖上来时必须收层，不能把光圈 / 手指 / 气泡留在云层之上。
     */
    BattleCover: 'territory:battle-cover',
} as const;
export const TerritoryViewEvent = {
    Render: 'territory:render',
    Command: 'territory:view-command',
    Presented: 'territory:presented',
} as const;
/** TerritoryIntent 的 kind 取值。 */
export enum TerritoryIntent {
    SiteTap = 'siteTap',
    RandomTap = 'randomTap',
    EnterBattle = 'enterBattle',
    Chapter = 'chapter',
    SelectChapter = 'selectChapter',
    Battle = 'battle',
    CloseDetail = 'closeDetail',
    OpenLevelTip = 'openLevelTip',
    CloseLevelTip = 'closeLevelTip',
    Scout = 'scout',
    FocusLevel = 'focusLevel',
    /**
     * 「翻开地块」类主线任务点了「前往」⇒ 镜头挪到**下一格待解锁的地块**并抖一下。
     *
     * 与 {@link FocusLevel} 分开：那条走关卡链、会顺带开详情；这条只指路（选点口径是
     * `territoryHomeFocusCell` 的七档，⓪「前置已满足、还没花银币的关卡承载格」优先），
     * 不替玩家点开任何面板 —— 翻开哪一格是玩家自己决定的。
     */
    FocusNextUnlock = 'focusNextUnlock',
    ClaimIdleRewards = 'claimIdleRewards',
    KeepBattleRequest = 'keepBattleRequest',
    CancelBattleStart = 'cancelBattleStart',
    SweepChapter = 'sweepChapter',
    UpgradeMonsterBox = 'upgradeMonsterBox',
    MonsterBoxRollSettled = 'monsterBoxRollSettled',
}


export type TerritoryIntentEvent =
    | { readonly kind: TerritoryIntent.SiteTap | TerritoryIntent.RandomTap; readonly cellId: number }
    | { readonly kind: TerritoryIntent.EnterBattle; readonly payload: ITerritoryNavigateBattlePayload }
    | { readonly kind: TerritoryIntent.Chapter; readonly offset: number }
    /**
     * 章节选择弹窗里点了某一行 ⇒ 按 `chapterId` 直接切（`chapter` 只够「翻一页」）。
     *
     * 这条一直是**运行时**在用（`ChapterSelectPanel` 发、
     * `TerritoryController` 收），但没写进联合类型 —— 结果控制器那个 `case` 是死分支，
     * TS 也帮不上忙。加回来之后「回到已通过的章节」这条路才有类型保障。
     */
    | { readonly kind: TerritoryIntent.SelectChapter; readonly chapterId: number }
    | { readonly kind: TerritoryIntent.Battle | TerritoryIntent.CloseDetail | TerritoryIntent.OpenLevelTip | TerritoryIntent.CloseLevelTip | TerritoryIntent.Scout | TerritoryIntent.FocusLevel
        | TerritoryIntent.FocusNextUnlock
        /** 金币车征收：领取当前章节已占领据点的累计产出并展示奖励。 */
        | TerritoryIntent.ClaimIdleRewards
        /** 整页过场接手开战：此后程序关掉详情不作废在途开战请求（见 `TerritoryModel.battleHandoff`）。 */
        | TerritoryIntent.KeepBattleRequest
        /** 战斗流程没接手 ⇒ 复位在途开战态，别让「开始战斗」变成死按钮。 */
        | TerritoryIntent.CancelBattleStart }
    /**
     * 征收弹窗的「快速征收」：对当前进度关卡格发 `CmdCityChapterSweepReqMsg`。
     *
     * `times` = 扫荡倍率（协议 `optional uint32 times = 3`，缺省 1），来自弹窗的
     * `GearSwitch` 档位（1/5/10/20/50）。**必须随意图一起带到 Model** ——
     * 只在视图里改角标文案、请求仍发 1 倍，是最难发现的那种「界面变了但没生效」。
     */
    | { readonly kind: TerritoryIntent.SweepChapter; readonly times?: number }
    /**
     * 升级某一格的怪物宝箱（`CmdCityChapterUpMonsterBoxLvReqMsg`）。
     *
     * 只带 `cellId`：章节由 Model 按当前地图取，消耗由服务端按当前等级扣
     * —— 视图不传钱、也不预扣。
     */
    | { readonly kind: TerritoryIntent.UpgradeMonsterBox; readonly cellId: number }
    /**
     * 摇奖**演完**了（面板收尾 / 中途被收掉时发）。
     *
     * 结果提示挂在这里而不是回包那一刻：回包只要 100~300ms，而宝箱要演
     * 1.2s + 顿 + 褪白，**提示先到就等于剧透**（玩家还没看到换图就知道成了）。
     * 视图只报「这一格演完了」，成功/失败与文案都由 Model 按 `monsterBoxAttempt` 决定。
     *
     * `fxPlayed`：这次成功**已经由视图播了屏正中的 spine「升级成功」** ⇒ Model 不再补 toast
     * （2026-11-25 起成功的主反馈是字特效）。只有特效没演成（预制缺失 / 加载失败 /
     * 弹窗正在关闭）才传 `false`，让 Model 退回原来的成功文案。
     */
    | { readonly kind: TerritoryIntent.MonsterBoxRollSettled; readonly cellId: number; readonly fxPlayed: boolean };
export interface ITerritoryIntentEvent { readonly intent: TerritoryIntentEvent }
/** 章节地图 Model → Controller 的输出种类；Model 侧 re-export，避免表现层为取值拖入整个 Model。 */
export enum TerritoryModelOutput {
    Changed = 'changed',
    Navigate = 'navigate',
    Tip = 'tip',
    Rewards = 'rewards',
    Busy = 'busy',
    ChapterSwitch = 'chapterSwitch',
    /**
     * 「镜头挪到这一格」（模型侧判定出来的焦点，Controller 翻成 {@link TerritoryViewCommand.FocusCell}）。
     *
     * 目前唯一发出者：点击时前置没满足 ⇒ 指着卡住你的那一格。
     */
    FocusCell = 'focusCell',
}
/** TerritoryViewCommand 的 kind 取值。 */
export enum TerritoryViewCommand {
    Navigate = 'navigate',
    FocusCell = 'focusCell',
    /** 镜头挪到「下一格待解锁的地块」（选点七档，见 `territoryHomeFocusCell`）。 */
    FocusNextUnlock = 'focusNextUnlock',
    PrepareBattle = 'prepareBattle',
}


export type TerritoryViewCommandEvent =
    | { readonly kind: TerritoryModelOutput.Tip; readonly payload: ITerritoryShowTipPayload }
    | { readonly kind: TerritoryModelOutput.Rewards; readonly payload: ITerritoryShowRewardsPayload }
    | { readonly kind: TerritoryModelOutput.Busy; readonly payload: ITerritorySetBusyPayload }
    | { readonly kind: TerritoryModelOutput.ChapterSwitch; readonly fromChapterId: number; readonly toChapterId: number }
    | { readonly kind: TerritoryViewCommand.Navigate; readonly payload: ITerritoryNavigateBattlePayload; readonly ready?: Promise<unknown> }
    /**
     * `notice`：挪过去之后还要给这一格一次「就是你卡在这里」的提示抖动
     * （宝箱原地跳 / 地块整块抖）。回城 / 快速寻敌那种指路不要它 —— 那里镜头过去就该安静。
     */
    | { readonly kind: TerritoryViewCommand.FocusCell; readonly cellId: number; readonly notice?: boolean }
    /**
     * 不带格号：选哪一格由视图按当前渲染态现算（`territoryHomeFocusCell` 七档）。
     * 模型不缓存这份选点结果 —— 随机格候选只在 `buildState` 里算，多存一份就等于多一个真源。
     */
    | { readonly kind: TerritoryViewCommand.FocusNextUnlock }
    | { readonly kind: TerritoryViewCommand.PrepareBattle };
export interface ITerritoryCommandEvent { readonly command: TerritoryViewCommandEvent }
export interface ITerritoryRenderEvent { readonly state: ITerritoryRenderState }

export type { ITerritoryRewardPresentation, ITerritoryDetailState, ITerritoryLevelInfoContent,
    ITerritoryLevelTipContent, ITerritoryMonsterBoxDetail, ITerritoryNavigateBattlePayload,
    ITerritoryPlayerStageContent, ITerritoryShowRewardsPayload, ITerritoryShowTipPayload,
    ITerritorySetBusyPayload } from './TerritoryModel';
