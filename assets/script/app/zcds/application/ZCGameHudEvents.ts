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
    ReturnToMain = 'zcgame-ui-return-to-main',
    HexClick = 'zcgame-ui-hex-click',

    MapBlankClick = 'zcgame-ui-map-blank-click',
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
