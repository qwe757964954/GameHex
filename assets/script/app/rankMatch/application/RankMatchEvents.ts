export enum RankMatchSection {
    Opponents = 'opponents',
    Leaderboard = 'leaderboard',
    AttackReports = 'attack-reports',
    DefenseReports = 'defense-reports',
    Season = 'season',
}

export enum RankMatchMainTab {
    Opponents = 'opponents',
    Leaderboard = 'leaderboard',
    Reports = 'reports',
    Season = 'season',
}

export enum RankMatchAction {
    Reload = 'reload',
    PreviousPage = 'previous-page',
    NextPage = 'next-page',
    RefreshOpponents = 'refresh-opponents',
    Challenge = 'challenge',
    ShowRewardPreview = 'show-reward-preview',
    ShowSeasonRules = 'show-season-rules',
    CloseOverlay = 'close-overlay',
}

export enum RankMatchRewardIconKind {
    Chest = 'chest',
    Gem = 'gem',
    Shard = 'shard',
}

export const RANK_MATCH_EVENT = {
    intent: 'rank-match:intent',
    render: 'rank-match:render',
} as const;

export interface IRankMatchChallengeIntent {
    readonly action: RankMatchAction.Challenge;
    readonly slot: number;
}

export type RankMatchSimpleAction = Exclude<RankMatchAction, RankMatchAction.Challenge>;
export type RankMatchIntent = RankMatchSection | RankMatchSimpleAction | IRankMatchChallengeIntent;

export interface IRankMatchHeaderState {
    readonly gradeName: string;
    /** 顶部战力胶囊：本地阵容战力（与主界面顶栏同源），未就绪时为 '--'。 */
    readonly powerText: string;
    readonly pointText: string;
    readonly rankText: string;
    readonly previewLabel: string;
}

export interface IRankMatchOpponentRowState {
    readonly slot: number;
    readonly name: string;
    readonly powerText: string;
    readonly expectScoreText: string;
    readonly avatarArt: string;
    readonly canChallenge: boolean;
    readonly challengeButtonText: string;
}

export interface IRankMatchOpponentsState {
    readonly challengeLeftText: string;
    readonly refreshInfoText: string;
    readonly refreshButtonText: string;
    readonly canRefresh: boolean;
    readonly rows: readonly IRankMatchOpponentRowState[];
}

export interface IRankMatchLeaderboardRowState {
    readonly rank: number;
    readonly name: string;
    readonly pointText: string;
    readonly avatarArt: string;
}

export interface IRankMatchMyRankState {
    readonly rankText: string;
    readonly nameText: string;
    readonly pointText: string;
    readonly avatarArt: string;
}

export interface IRankMatchLeaderboardState {
    readonly rows: readonly IRankMatchLeaderboardRowState[];
    readonly myRank: IRankMatchMyRankState | null;
    readonly canGoBack: boolean;
    readonly canGoNext: boolean;
    readonly pageText: string;
}

export interface IRankMatchReportRowState {
    readonly name: string;
    readonly timeText: string;
    readonly isWin: boolean;
    readonly resultText: string;
    readonly scoreDeltaText: string;
    readonly avatarArt: string;
}

export interface IRankMatchReportsState {
    readonly isAttack: boolean;
    readonly rows: readonly IRankMatchReportRowState[];
    readonly canGoBack: boolean;
    readonly canGoNext: boolean;
    readonly pageText: string;
    readonly totalText: string;
    readonly winRateText: string;
    readonly streakText: string;
}

export interface IRankMatchRewardCardState {
    readonly iconKind: RankMatchRewardIconKind;
    readonly label: string;
}

export interface IRankMatchSeasonTaskState {
    readonly title: string;
    readonly progressText: string;
    readonly ratio: number;
    readonly achieved: boolean;
}

export interface IRankMatchSeasonState {
    readonly seasonTitle: string;
    readonly shortTitleText: string;
    readonly countdownText: string;
    readonly currentGradeText: string;
    readonly currentGradeShort: string;
    readonly nextGradeText: string;
    readonly nextGradeShort: string;
    readonly progressRatio: number;
    readonly progressText: string;
    readonly rewards: readonly IRankMatchRewardCardState[];
    readonly taskLines: readonly string[];
    readonly tasks: readonly IRankMatchSeasonTaskState[];
    readonly showAchievedStamp: boolean;
}

export interface IRankMatchOverlayState {
    readonly title: string;
    readonly body: string;
}

export interface IRankMatchViewState {
    readonly header: IRankMatchHeaderState;
    readonly activeTab: RankMatchMainTab;
    readonly opponents: IRankMatchOpponentsState;
    readonly leaderboard: IRankMatchLeaderboardState;
    readonly reports: IRankMatchReportsState;
    readonly season: IRankMatchSeasonState;
    readonly overlay: IRankMatchOverlayState | null;
    readonly status: string;
    readonly notice: string;
    readonly emptyText: string;
    readonly canReload: boolean;
}

export const RANK_MATCH_TEXT = {
    accessing: '正在读取排位赛数据…',
    unavailable: '数据暂时无法读取，请点击重试',
    configFailed: '排位配置读取失败，请点击重试',
    refreshRejected: '换批失败，请稍后重试',
    refreshOffline: '网络未连接，请连接后重试',
    refreshUnconfirmed: '换批结果未确认，已重新同步对手列表',
    empty: '暂无记录',
    reportsEmpty: '暂无战报记录',
    challengeButton: '挑战',
    challenging: '正在发起排位挑战…',
    challengeFailed: '未能确认排位挑战，请核对列表后重试',
    challengeRejected: '服务端拒绝了本次挑战',
    challengeOffline: '网络未连接，请连接后重试',
    challengePreview: '本地预览仅供查看，无法发起挑战',
    battleEntryFailed: '未能进入排位战斗，请核对列表后重试',
    lockedButton: '暂未开放',
    rewardPreviewTitle: '赛季与每日奖励预览',
    seasonRulesTitle: '排位赛赛季规则',
    seasonThemeName: '丛林争霸',
    winLabel: '胜利',
    loseLabel: '失败',
    gradeUp: '段位晋级成功',
    groupUp: '大段晋级成功',
    formalUnlocked: '正式匹配已解锁',
} as const;
