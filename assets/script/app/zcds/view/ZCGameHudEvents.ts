/**
 * 界面意图事件的唯一契约（只有事件名）：view 派发 → 控制器 `ZCBattleRuntimeController` 订阅。
 * 三处界面的名字统一放这里：`ZCGameHUDView` / `ZCSettlementPage` / `ZCSpawnSelectionView`；棋盘点击由 `ZCGameRenderWorld` 派发。
 * 走 `framework/event/EventMgr`（纯 TS 单例），不用 `node.on`：契约不绑引擎、纯逻辑单测能直接 require。
 * 为什么不是回调：视图只该知道「玩家点了什么」，不该持有控制器回调（`initialize({ openRank })` 漏传一个就是点了没反应且零报错）。本文件不许 import `cc`。
 */

/** 本工程界面层向外派发的全部意图。*/
export enum ZCGameUiEvent {
    DebugAddGold = 'zcgame-debug-add-gold',
    DebugAddGoldResult = 'zcgame-debug-add-gold-result',
    DebugDrawCard = 'zcgame-debug-draw-card',
    DebugDrawCardResult = 'zcgame-debug-draw-card-result',
    UseArtifact = 'zcgame-ui-use-artifact',
    OpenGuide = 'zcgame-ui-open-guide',
    OpenDamageStats = 'zcgame-ui-open-damage-stats',
    OpenRank = 'zcgame-ui-open-rank',
    Retreat = 'zcgame-ui-retreat',
    ResetCamera = 'zcgame-ui-reset-camera',
    SettlementConfirm = 'zcgame-ui-settlement-confirm',
    SettlementDoubleReward = 'zcgame-ui-settlement-double-reward',
    SettlementViewTeam = 'zcgame-ui-settlement-view-team',
    SpawnConfirm = 'zcgame-ui-spawn-confirm',
    SpawnToggleHints = 'zcgame-ui-spawn-toggle-hints',
    ReturnToMain = 'zcgame-ui-return-to-main',
    HexClick = 'zcgame-ui-hex-click',
    MonsterFocus = 'zcgame-ui-monster-focus',
    RequestUnitArt = 'zcgame-ui-request-unit-art',
    RequestEffectArt = 'zcgame-ui-request-effect-art',
}

export interface IZCDebugDrawCardIntent {
    readonly cardId: string;
    readonly count: number;
}

export interface IZCDebugDrawCardResult {
    readonly message: string;
}
