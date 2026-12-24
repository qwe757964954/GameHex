import type { ZCBattleStart } from '../../battle/BattleStartModel';
import type { IBattleStartRequest } from '../../battle/BattleStartService';
import { EventMgr } from '../../../framework/event/EventMgr';
import type { ConfigService } from '../../../core/config/ConfigService';
import { HEAD_TABLE, ICON_TABLE, ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../../core/config/TableNames';
import { createHeadArtResolver, EMPTY_HEAD_ART } from '../../HeadArtModel';
import type { HeadArtResolver, HeadRow, IconRow } from '../../HeadArtModel';
import { CmdRankMatchReportType } from '../../generated/netProto/CmdInterface';
import { ScopedRequestStatus } from '../../net/ScopedNetSender';
import { NetFailureReason } from '../../net/RequestGuard';
import {
    RankMatchModel,
    rankMatchApplyFormalUnlock,
    rankMatchApplyGradeUp,
    rankMatchEvaluateChallenge,
    rankMatchEvaluateRefresh,
    rankMatchFindRewardTier,
    rankMatchFormatAmount,
    rankMatchFormatClock,
    rankMatchFormatDateTime,
    rankMatchFormatPower,
    rankMatchGradeName,
    rankMatchGradeNameForPoint,
    rankMatchGradeProgress,
    rankMatchSeasonCountdown,
    rankMatchSeasonTasks,
    toRankMatchNumber,
} from '../model/RankMatchModel';
import type {
    IRankMatchGlobalRow,
    IRankMatchGoodItem,
    IRankMatchRewardTierRow,
    RankMatchGradeRow,
} from '../model/RankMatchModel';
import {
    RANK_MATCH_EVENT,
    RANK_MATCH_TEXT,
    RankMatchAction,
    RankMatchMainTab,
    RankMatchRewardIconKind,
    RankMatchSection,
} from './RankMatchEvents';
import type {
    IRankMatchLeaderboardRowState,
    IRankMatchMyRankState,
    IRankMatchOpponentRowState,
    IRankMatchOverlayState,
    IRankMatchReportRowState,
    IRankMatchRewardCardState,
    IRankMatchViewState,
    RankMatchIntent,
} from './RankMatchEvents';
import type { RankMatchReader } from './RankMatchRepository';

const PAGE_SIZE = 5;
const DEFAULT_LEADERBOARD_SHOW_NUM = 100;
const RANK_GRADE_TABLE = 'rankGrade';
const RANK_SEASON_REWARD_TABLE = 'rankSeasonReward';
const RANK_DAILY_REWARD_TABLE = 'rankDailyReward';
const RANK_GLOBAL_TABLE = 'rankGlobal';
const RANK_COIN_RES_ID = 10129;

const FALLBACK_AVATARS: readonly string[] = Object.freeze([
    'sanyexiaochou',
    'nanguazhanshen',
    'baochuilianwang',
    'dujiangu',
    'tunshidazuihua',
    'wandouyouxia',
]);

interface INameTableRow {
    readonly resId?: number;
    readonly name?: string;
}

export interface IRankMatchPushPort {
    addEvent(eventName: string, caller: object, handler: (...args: unknown[]) => void): void;
    removeCaller(caller: object): void;
}

function isChallengeIntent(intent: RankMatchIntent): intent is { readonly action: RankMatchAction.Challenge; readonly slot: number } {
    return typeof intent === 'object' && intent !== null && intent.action === RankMatchAction.Challenge;
}

export interface IRankMatchBattlePort {
    readonly isConnected: boolean;
    start(params: readonly string[], caller: object): IBattleStartRequest;
    enter(battle: ZCBattleStart, settled: (entered: boolean) => void): () => void;
}

export class RankMatchController {
    private readonly repository: RankMatchReader;
    private readonly pushPort: IRankMatchPushPort | null;
    private readonly model = new RankMatchModel();
    private section = RankMatchSection.Opponents;
    private lastReportSection = RankMatchSection.AttackReports;
    private page = 1;
    private busy = false;
    private loadingInfo = false;
    private reloadInfoAfterLoading = false;
    private pendingInvalidateReload = false;
    private pendingLeaderboardReload = false;
    private pendingNotice = '';
    private disposed = false;
    private info: CmdRankMatchData | null = null;
    private leaderboardRows: readonly CmdRankMatchRankItem[] = [];
    private leaderboardAll: readonly CmdRankMatchRankItem[] | null = null;
    private myRank: CmdRankMatchRankItem | null = null;
    private reportRows: readonly CmdRankMatchReport[] = [];
    private seasonInfo: CmdRankMatchSeasonInfo | null = null;
    private overlay: IRankMatchOverlayState | null = null;
    private hasNext = false;
    private status = '';
    private notice = '';
    private infoFailed = false;
    private configsReady = false;
    private grades: readonly RankMatchGradeRow[] = [];
    private seasonRewards: readonly IRankMatchRewardTierRow[] = [];
    private dailyRewards: readonly IRankMatchRewardTierRow[] = [];
    private globalConfig: IRankMatchGlobalRow | null = null;
    private itemNames = new Map<number, string>();
    private headArt: HeadArtResolver = EMPTY_HEAD_ART;
    private challengeRequest: IBattleStartRequest | null = null;
    private stopBattleSwitch: (() => void) | null = null;
    /** 本地阵容战力（顶部拳头胶囊），null 表示尚未取到。 */
    private selfPower: number | null = null;

    constructor(
        private readonly source: object,
        private readonly configs: ConfigService,
        repository: RankMatchReader,
        private readonly previewLabel = '',
        pushPort: IRankMatchPushPort | null = null,
        private readonly battle: IRankMatchBattlePort | null = null,
        private readonly powerLoader: (() => Promise<number>) | null = null,
    ) {
        this.repository = repository;
        this.pushPort = pushPort;
    }

    async start(): Promise<void> {
        this.busy = true;
        this.bindEvents();
        this.render(RANK_MATCH_TEXT.accessing, '');
        const ready = await this.loadConfigs();
        if (this.disposed) {
            return;
        }
        if (!ready) {
            this.busy = false;
            this.render(RANK_MATCH_TEXT.configFailed, '');
            return;
        }
        this.configsReady = true;
        void this.loadSelfPower();
        void this.loadInfo();
        void this.loadSection();
    }

    private async loadSelfPower(): Promise<void> {
        if (!this.powerLoader) {
            return;
        }
        try {
            const power = await this.powerLoader();
            if (this.disposed) {
                return;
            }
            const safe = Number.isFinite(power) ? Math.max(0, Math.floor(power)) : 0;
            if (safe > 0 && safe !== this.selfPower) {
                this.selfPower = safe;
                this.render();
            }
        } catch (error) {
            console.warn('[RankMatchController] 读取本地阵容战力失败', error);
        }
    }

    dispose(): void {
        this.disposed = true;
        this.challengeRequest?.cancel();
        this.stopBattleSwitch?.();
        EventMgr.instance.offTarget(this);
        this.pushPort?.removeCaller(this);
        this.repository.dispose();
    }

    private bindEvents(): void {
        EventMgr.instance.on(RANK_MATCH_EVENT.intent, this.onIntent, this);
        if (!this.pushPort) {
            return;
        }
        this.pushPort.addEvent('CmdRankMatchRefreshBroMsg', this, this.onRefreshPush);
        this.pushPort.addEvent('CmdRankMatchInvalidateBroMsg', this, this.onInvalidatePush);
        this.pushPort.addEvent('CmdRankMatchGradeUpBroMsg', this, this.onGradeUpPush);
        this.pushPort.addEvent('CmdRankMatchFormalUnlockBroMsg', this, this.onFormalUnlockPush);
    }

    private async loadConfigs(): Promise<boolean> {
        const read = async <T>(table: string, required: boolean): Promise<readonly T[] | null> => {
            try {
                const rows = await this.configs.getTable<T>(table);
                if (!Array.isArray(rows)) {
                    throw new Error('配置表返回值不是数组');
                }
                return rows;
            } catch (error) {
                if (required) {
                    console.error(`[RankMatchController] 排位配置读取失败: ${table}`, error);
                } else {
                    console.warn(`[RankMatchController] 排位展示配置读取失败: ${table}`, error);
                }
                return null;
            }
        };
        const [grades, seasonRewards, dailyRewards, globals, items, roleProps, heads, icons] = await Promise.all([
            read<RankMatchGradeRow>(RANK_GRADE_TABLE, true),
            read<IRankMatchRewardTierRow>(RANK_SEASON_REWARD_TABLE, true),
            read<IRankMatchRewardTierRow>(RANK_DAILY_REWARD_TABLE, true),
            read<IRankMatchGlobalRow>(RANK_GLOBAL_TABLE, true),
            read<INameTableRow>(ITEM_TABLE, false),
            read<INameTableRow>(ROLE_PROPERTY_TABLE, false),
            read<HeadRow>(HEAD_TABLE, false),
            read<IconRow>(ICON_TABLE, false),
        ]);
        if (this.disposed) {
            return false;
        }
        if (grades === null || seasonRewards === null || dailyRewards === null || globals === null
            || grades.length === 0 || globals.length === 0) {
            console.error('[RankMatchController] 排位核心配置不可用');
            return false;
        }
        this.grades = grades;
        this.seasonRewards = seasonRewards;
        this.dailyRewards = dailyRewards;
        this.globalConfig = globals[0] ?? null;
        this.headArt = createHeadArtResolver(heads ?? [], icons ?? []);
        this.itemNames = new Map<number, string>([[RANK_COIN_RES_ID, '排位币']]);
        for (const row of roleProps ?? []) {
            if (row?.resId && row.name) {
                this.itemNames.set(row.resId, row.name);
            }
        }
        for (const row of items ?? []) {
            if (row?.resId && row.name) {
                this.itemNames.set(row.resId, row.name);
            }
        }
        return true;
    }

    private onIntent(intent: RankMatchIntent, source: object): void {
        if (source !== this.source) {
            return;
        }
        if (intent === RankMatchAction.CloseOverlay) {
            this.overlay = null;
            this.render();
            return;
        }
        if (intent === RankMatchAction.ShowRewardPreview) {
            this.overlay = {
                title: RANK_MATCH_TEXT.rewardPreviewTitle,
                body: this.buildRewardPreviewBody(),
            };
            this.render();
            return;
        }
        if (intent === RankMatchAction.ShowSeasonRules) {
            this.overlay = {
                title: RANK_MATCH_TEXT.seasonRulesTitle,
                body: this.buildSeasonRulesBody(),
            };
            this.render();
            return;
        }
        if (isChallengeIntent(intent)) {
            void this.handleChallengeIntent(intent.slot);
            return;
        }
        if (this.busy) {
            return;
        }
        if (intent === RankMatchAction.RefreshOpponents) {
            void this.refreshOpponents();
            return;
        }
        if (intent === RankMatchAction.Reload) {
            void this.reload();
            return;
        }
        if (intent === RankMatchAction.PreviousPage) {
            if (this.page <= 1) {
                return;
            }
            this.page -= 1;
            void this.loadSection();
            return;
        }
        if (intent === RankMatchAction.NextPage) {
            if (!this.hasNext) {
                return;
            }
            this.page += 1;
            void this.loadSection();
            return;
        }
        this.overlay = null;
        if (intent === RankMatchSection.AttackReports || intent === RankMatchSection.DefenseReports) {
            this.lastReportSection = intent;
        }
        this.section = intent;
        this.page = 1;
        void this.loadSection();
    }

    private async handleChallengeIntent(slot: number): Promise<void> {
        if (this.busy || this.section !== RankMatchSection.Opponents) return;
        const battle = this.battle;
        if (!battle) {
            this.showNotice(RANK_MATCH_TEXT.challengePreview);
            return;
        }
        const batch = this.model.batch;
        const target = batch?.targets.find(item => item.slot === slot) ?? null;
        const guard = rankMatchEvaluateChallenge(target, batch?.challengeLeft ?? 0, false);
        if (guard.allowed === false) {
            this.showNotice(guard.reason);
            return;
        }
        if (!battle.isConnected) {
            this.showNotice(RANK_MATCH_TEXT.challengeOffline);
            return;
        }
        this.busy = true;
        this.render(RANK_MATCH_TEXT.challenging, '');
        const request = battle.start(guard.params, this);
        this.challengeRequest = request;
        const result = await request;
        if (this.disposed || this.challengeRequest !== request) return;
        this.challengeRequest = null;
        if (!result) {
            const notice = request.failure === NetFailureReason.ServerError ? RANK_MATCH_TEXT.challengeRejected
                : battle.isConnected ? RANK_MATCH_TEXT.challengeFailed : RANK_MATCH_TEXT.challengeOffline;
            this.reloadAfterChallenge(notice);
            return;
        }
        this.stopBattleSwitch = battle.enter(result, entered => {
            this.stopBattleSwitch = null;
            if (!entered) this.reloadAfterChallenge(RANK_MATCH_TEXT.battleEntryFailed);
        });
    }

    private reloadAfterChallenge(notice: string): void {
        this.pendingInvalidateReload = false;
        this.pendingLeaderboardReload = false;
        this.pendingNotice = '';
        if (!this.loadingInfo) void this.loadInfo();
        void this.loadSection(notice);
    }

    private onRefreshPush(push: unknown): void {
        if (!push || typeof push !== 'object') {
            return;
        }
        if (this.model.applyRefresh(push as CmdRankMatchRefreshBroMsg)) {
            this.render();
        }
    }

    private onInvalidatePush(push: unknown): void {
        if (!push || typeof push !== 'object') {
            return;
        }
        const message = push as CmdRankMatchInvalidateBroMsg;
        if (!this.model.invalidate(message.batchVersion)) {
            return;
        }
        this.clearTransientData();
        if (this.loadingInfo) this.reloadInfoAfterLoading = true;
        else void this.loadInfo();
        this.pendingInvalidateReload = true;
        if (this.busy) {
            this.render(this.status, '');
            return;
        }
        this.flushInvalidateReload();
    }

    private onGradeUpPush(push: unknown): void {
        if (!push || typeof push !== 'object') {
            return;
        }
        const message = push as CmdRankMatchGradeUpBroMsg;
        this.info = rankMatchApplyGradeUp(this.info, message);
        const notice = message.isGroupUp ? RANK_MATCH_TEXT.groupUp
            : message.oldGradeId !== message.newGradeId ? RANK_MATCH_TEXT.gradeUp : '';
        this.afterInfoPush(notice);
    }

    private onFormalUnlockPush(push: unknown): void {
        if (!push || typeof push !== 'object') {
            return;
        }
        this.info = rankMatchApplyFormalUnlock(this.info, push as CmdRankMatchFormalUnlockBroMsg);
        this.afterInfoPush(RANK_MATCH_TEXT.formalUnlocked);
    }

    private afterInfoPush(notice: string): void {
        this.leaderboardAll = null;
        this.myRank = null;
        if (this.section === RankMatchSection.Leaderboard) {
            if (this.busy) {
                this.pendingLeaderboardReload = true;
                this.pendingNotice = notice;
                return;
            }
            void this.loadSection(notice);
            return;
        }
        this.showNotice(notice);
    }

    private clearTransientData(): void {
        this.leaderboardAll = null;
        this.leaderboardRows = [];
        this.myRank = null;
        this.seasonInfo = null;
    }

    private flushInvalidateReload(notice = ''): void {
        if (!this.pendingInvalidateReload) {
            return;
        }
        this.pendingInvalidateReload = false;
        this.pendingLeaderboardReload = false;
        this.pendingNotice = '';
        this.clearTransientData();
        void this.loadSection(notice);
    }

    private async loadInfo(): Promise<void> {
        this.loadingInfo = true;
        const result = await this.repository.getInfo();
        if (this.disposed) {
            return;
        }
        this.loadingInfo = false;
        const reloadAgain = this.reloadInfoAfterLoading;
        this.reloadInfoAfterLoading = false;
        if (reloadAgain) {
            void this.loadInfo();
            return;
        }
        if (result.status !== ScopedRequestStatus.Ok) {
            this.info = null;
            this.infoFailed = true;
            this.render();
            return;
        }
        this.info = result.response.info;
        this.infoFailed = false;
        this.render();
    }

    private async loadSection(notice = ''): Promise<void> {
        this.busy = true;
        this.hasNext = false;
        this.render(RANK_MATCH_TEXT.accessing, '');
        const status = await this.readSection();
        if (this.disposed) {
            return;
        }
        this.busy = false;
        if (this.pendingInvalidateReload) {
            this.flushInvalidateReload(notice);
            return;
        }
        if (this.pendingLeaderboardReload) {
            this.pendingLeaderboardReload = false;
            const pendingNotice = this.pendingNotice || notice;
            this.pendingNotice = '';
            this.leaderboardAll = null;
            this.leaderboardRows = [];
            this.myRank = null;
            void this.loadSection(pendingNotice);
            return;
        }
        this.render(status, notice);
    }

    private async refreshOpponents(): Promise<void> {
        const guard = rankMatchEvaluateRefresh(this.model.batch, this.busy);
        if (!guard.allowed) {
            this.showNotice(guard.reason);
            return;
        }
        this.busy = true;
        this.render(RANK_MATCH_TEXT.accessing, '');
        const revision = this.model.beginRead();
        const result = await this.repository.refreshOpponents();
        if (this.disposed) {
            return;
        }
        this.busy = false;
        if (this.pendingInvalidateReload) {
            this.flushInvalidateReload();
            return;
        }
        if (result.status === ScopedRequestStatus.Ok && this.model.acceptBatch(revision, result.response)) {
            this.render('', '');
            return;
        }
        if (result.status === ScopedRequestStatus.Rejected) {
            this.render('', RANK_MATCH_TEXT.refreshRejected);
            return;
        }
        if (result.status === ScopedRequestStatus.Offline) {
            this.render('', RANK_MATCH_TEXT.refreshOffline);
            return;
        }
        this.model.clearBatch();
        this.reloadAfterRefreshUnconfirmed();
    }

    private reloadAfterRefreshUnconfirmed(): void {
        this.pendingInvalidateReload = false;
        this.pendingLeaderboardReload = false;
        this.pendingNotice = '';
        if (!this.loadingInfo) void this.loadInfo();
        void this.loadSection(RANK_MATCH_TEXT.refreshUnconfirmed);
    }

    private async reload(): Promise<void> {
        if (!this.configsReady) {
            this.busy = true;
            this.render(RANK_MATCH_TEXT.accessing, '');
            const ready = await this.loadConfigs();
            if (this.disposed) {
                return;
            }
            if (!ready) {
                this.busy = false;
                this.render(RANK_MATCH_TEXT.configFailed, '');
                return;
            }
            this.configsReady = true;
        }
        if (!this.info && !this.loadingInfo) {
            void this.loadInfo();
        }
        this.leaderboardAll = null;
        void this.loadSection();
    }

    private async readSection(): Promise<string> {
        switch (this.section) {
            case RankMatchSection.Opponents:
                return this.readOpponents();
            case RankMatchSection.Leaderboard: {
                let all = this.leaderboardAll;
                if (all === null) {
                    const configured = this.globalConfig?.rankShowCount ?? 0;
                    const showNum = configured > 0 ? configured : DEFAULT_LEADERBOARD_SHOW_NUM;
                    const result = await this.repository.getLeaderboard(showNum);
                    if (this.disposed || result.status !== ScopedRequestStatus.Ok) {
                        this.leaderboardAll = null;
                        this.leaderboardRows = [];
                        this.myRank = null;
                        this.hasNext = false;
                        return RANK_MATCH_TEXT.unavailable;
                    }
                    all = result.response.rankList;
                    this.leaderboardAll = all;
                    this.myRank = result.response.myRank;
                }
                const start = (this.page - 1) * PAGE_SIZE;
                this.leaderboardRows = all.slice(start, start + PAGE_SIZE);
                this.hasNext = start + PAGE_SIZE < all.length;
                return '';
            }
            case RankMatchSection.AttackReports:
            case RankMatchSection.DefenseReports: {
                const type = this.section === RankMatchSection.AttackReports
                    ? CmdRankMatchReportType.RANK_MATCH_REPORT_ATTACK
                    : CmdRankMatchReportType.RANK_MATCH_REPORT_DEFEND;
                const result = await this.repository.getReports(type, this.page, PAGE_SIZE);
                if (this.disposed || result.status !== ScopedRequestStatus.Ok) {
                    this.reportRows = [];
                    return RANK_MATCH_TEXT.unavailable;
                }
                const rows = result.response.reports ?? [];
                this.reportRows = rows;
                this.hasNext = rows.length === PAGE_SIZE;
                return '';
            }
            case RankMatchSection.Season: {
                const result = await this.repository.getSeason();
                if (this.disposed || result.status !== ScopedRequestStatus.Ok) {
                    return RANK_MATCH_TEXT.unavailable;
                }
                this.seasonInfo = result.response.info;
                return '';
            }
        }
    }

    private async readOpponents(): Promise<string> {
        this.model.clearBatch();
        const revision = this.model.beginRead();
        const result = await this.repository.getOpponents();
        if (this.disposed) {
            return '';
        }
        if (result.status === ScopedRequestStatus.Offline) return RANK_MATCH_TEXT.challengeOffline;
        if (result.status !== ScopedRequestStatus.Ok || !this.model.acceptBatch(revision, result.response)) {
            return RANK_MATCH_TEXT.unavailable;
        }
        const batch = this.model.batch;
        if (!this.battle || !batch || batch.targets.length === 0) return '';
        const guards = batch.targets.map(target => rankMatchEvaluateChallenge(target, batch.challengeLeft, false));
        return guards.some(guard => guard.allowed) ? '' : guards[0].reason;
    }

    private resolveAvatarArt(avatar: number | Long | null | undefined, fallbackIndex: number): string {
        const id = toRankMatchNumber(avatar);
        if (id > 0) {
            const art = this.headArt.artName(String(id));
            if (art) {
                return art;
            }
        }
        return FALLBACK_AVATARS[Math.abs(fallbackIndex) % FALLBACK_AVATARS.length];
    }

    private mainTabOfSection(): RankMatchMainTab {
        switch (this.section) {
            case RankMatchSection.Opponents:
                return RankMatchMainTab.Opponents;
            case RankMatchSection.Leaderboard:
                return RankMatchMainTab.Leaderboard;
            case RankMatchSection.AttackReports:
            case RankMatchSection.DefenseReports:
                return RankMatchMainTab.Reports;
            case RankMatchSection.Season:
                return RankMatchMainTab.Season;
        }
    }

    private buildRewardCards(gradeName: string, currentRank: number): readonly IRankMatchRewardCardState[] {
        const seasonTier = rankMatchFindRewardTier(this.seasonRewards, currentRank);
        const dailyTier = rankMatchFindRewardTier(this.dailyRewards, currentRank);
        const seasonItems = seasonTier?.reward ?? [];
        const dailyItems = dailyTier?.reward ?? [];

        const firstReward = seasonItems[1];
        const secondReward = seasonItems[0];
        const thirdReward = dailyItems[1] ?? dailyItems[0];

        const formatGood = (good: IRankMatchGoodItem | undefined, fallback: string): string => {
            if (!good) {
                return fallback;
            }
            const name = this.itemNames.get(good.resId) ?? `奖励#${good.resId}`;
            const count = rankMatchFormatAmount(good.number);
            return `${name} x${count}`;
        };

        return [
            {
                iconKind: RankMatchRewardIconKind.Chest,
                label: firstReward ? formatGood(firstReward, `${gradeName}宝箱`) : `${gradeName}宝箱`,
            },
            {
                iconKind: RankMatchRewardIconKind.Gem,
                label: formatGood(secondReward, '排位币 x1000'),
            },
            {
                iconKind: RankMatchRewardIconKind.Shard,
                label: formatGood(thirdReward, '每日结算奖励'),
            },
        ];
    }

    private buildRewardPreviewBody(): string {
        const formatList = (goods: readonly IRankMatchGoodItem[]): string =>
            goods.map(item => `${this.itemNames.get(item.resId) ?? `道具#${item.resId}`}×${rankMatchFormatAmount(item.number)}`).join('、');
        const lines: string[] = ['【赛季结算奖励】'];
        if (this.seasonRewards.length === 0) {
            lines.push('暂无赛季奖励配置');
        } else {
            for (const row of this.seasonRewards) {
                lines.push(`${row.rankDesc}：${formatList(row.reward)}`);
            }
        }
        lines.push('', '【每日结算奖励】');
        if (this.dailyRewards.length === 0) {
            lines.push('暂无每日奖励配置');
        } else {
            for (const row of this.dailyRewards) {
                lines.push(`${row.rankDesc}：${formatList(row.reward)}`);
            }
        }
        return lines.join('\n');
    }

    private buildSeasonRulesBody(): string {
        const cfg = this.globalConfig;
        const season = this.seasonInfo;
        const lines: string[] = [
            `• 每日免费挑战：${cfg?.dailyFreeChallenge ?? 3} 次`,
            `• 每日免费换批：${cfg?.matchFreeRefresh ?? 3} 次（超出每次消耗 ${cfg?.matchRefreshCost ?? 30}）`,
            `• 正式匹配解锁：排位名次达到前 ${cfg?.formalRank ?? 1000} 名`,
            `• 赛季周期：每 ${cfg?.seasonDays ?? 7} 天为一个赛季，结算后按段位保留基础积分`,
            `• 每日结算时间：每日 ${cfg?.dailySettleHour ?? 22}:00 按当前排名邮件发放奖励`,
            `• 战报保存时长：最近 ${cfg?.battleReportKeepDays ?? 7} 天记录`,
        ];
        if (season) {
            const lastGrade = rankMatchGradeName(this.grades, season.lastSeasonGradeId);
            lines.push(
                '',
                `上赛季排名：第${season.lastSeasonRank}名（${lastGrade}）`,
                `下次每日结算：${rankMatchFormatDateTime(toRankMatchNumber(season.nextDailySettleTime))}`,
            );
        }
        return lines.join('\n');
    }

    private showNotice(notice: string): void {
        this.render(this.status, notice);
    }

    private render(status: string = this.status, notice: string = this.notice): void {
        this.status = status;
        this.notice = notice;
        const displayStatus = this.status
            || (this.loadingInfo ? RANK_MATCH_TEXT.accessing : '')
            || (this.infoFailed ? RANK_MATCH_TEXT.unavailable : '');
        const info = this.info;
        const batch = this.model.batch;
        const gradeId = info?.gradeId ?? 1001;
        const point = info?.point ?? 0;
        const rank = info?.rank ?? 0;
        const gradeProgress = rankMatchGradeProgress(this.grades, gradeId, point);
        const refreshGuard = rankMatchEvaluateRefresh(batch, this.busy);

        const opponentRows: IRankMatchOpponentRowState[] = (batch?.targets ?? []).map((target, idx) => {
            const guard = rankMatchEvaluateChallenge(target, batch.challengeLeft, this.busy);
            return {
                slot: target.slot,
                name: target.name,
                powerText: `战力 ${rankMatchFormatPower(target.power)}`,
                expectScoreText: `+${target.expectScore}分`,
                avatarArt: this.resolveAvatarArt(target.avatar, idx),
                canChallenge: this.battle !== null && guard.allowed,
                challengeButtonText: this.battle && guard.allowed === false && guard.buttonText
                    ? guard.buttonText : RANK_MATCH_TEXT.challengeButton,
            };
        });

        const leaderboardRows: IRankMatchLeaderboardRowState[] = this.leaderboardRows.map((row, idx) => ({
            rank: row.rank,
            name: row.name,
            pointText: `${row.point} 分`,
            avatarArt: this.resolveAvatarArt(row.avatar, (this.page - 1) * PAGE_SIZE + idx),
        }));

        const myRankSource = this.myRank;
        const myRankState: IRankMatchMyRankState | null = myRankSource
            ? {
                rankText: String(myRankSource.rank),
                nameText: myRankSource.gradeId > 0
                    ? rankMatchGradeName(this.grades, myRankSource.gradeId)
                    : (rankMatchGradeNameForPoint(this.grades, myRankSource.point) || gradeProgress.currentName),
                pointText: `${myRankSource.point} 分`,
                avatarArt: this.resolveAvatarArt(myRankSource.avatar, 5),
            }
            : (info
                ? {
                    rankText: String(info.rank),
                    nameText: gradeProgress.currentName,
                    pointText: `${info.point} 分`,
                    avatarArt: FALLBACK_AVATARS[5],
                }
                : null);

        const reportRows: IRankMatchReportRowState[] = this.reportRows.map((row, idx) => {
            const isWin = row.result === 1;
            const sign = row.scoreDelta >= 0 ? '+' : '';
            return {
                name: row.oppName,
                timeText: rankMatchFormatClock(toRankMatchNumber(row.createTime)),
                isWin,
                resultText: isWin ? RANK_MATCH_TEXT.winLabel : RANK_MATCH_TEXT.loseLabel,
                scoreDeltaText: `${sign}${row.scoreDelta}`,
                avatarArt: this.resolveAvatarArt(row.oppAvatar, idx),
            };
        });

        const nowSec = Math.floor(Date.now() / 1000);
        const seasonId = this.seasonInfo?.seasonId ?? info?.seasonId ?? 1;
        const seasonEndSec = toRankMatchNumber(this.seasonInfo?.seasonEndTime ?? info?.seasonEndTime);
        const tasksSummary = rankMatchSeasonTasks(info);
        const activeTab = this.mainTabOfSection();
        const leaderboardTotalPages = this.leaderboardAll
            ? Math.max(1, Math.ceil(this.leaderboardAll.length / PAGE_SIZE))
            : this.page;
        const totalMatches = info ? Math.max(0, info.winCount ?? 0) + Math.max(0, info.loseCount ?? 0) : 0;
        const winRate = totalMatches > 0 ? Math.round((Math.max(0, info?.winCount ?? 0) / totalMatches) * 100) : 0;
        const seasonCountdown = rankMatchSeasonCountdown(seasonEndSec, nowSec);

        let emptyText = '';
        if (!displayStatus) {
            if (activeTab === RankMatchMainTab.Opponents && opponentRows.length === 0) {
                emptyText = RANK_MATCH_TEXT.empty;
            } else if (activeTab === RankMatchMainTab.Leaderboard && leaderboardRows.length === 0) {
                emptyText = RANK_MATCH_TEXT.empty;
            } else if (activeTab === RankMatchMainTab.Reports && reportRows.length === 0) {
                emptyText = RANK_MATCH_TEXT.reportsEmpty;
            }
        }

        const state: IRankMatchViewState = {
            header: {
                gradeName: gradeProgress.currentName,
                powerText: this.selfPower !== null && this.selfPower > 0 ? rankMatchFormatPower(this.selfPower) : '--',
                pointText: info ? String(point) : '--',
                rankText: info && rank > 0 ? `第${rank}名` : '--',
                previewLabel: this.previewLabel,
            },
            activeTab,
            opponents: {
                challengeLeftText: `挑战次数 ${batch?.challengeLeft ?? info?.challengeLeft ?? 0}`,
                refreshInfoText: batch && batch.freeRefreshLeft > 0
                    ? `免费换批 ${batch.freeRefreshLeft}`
                    : `换批消耗 ${batch?.costRefresh ?? this.globalConfig?.matchRefreshCost ?? 30}`,
                refreshButtonText: refreshGuard.buttonText,
                canRefresh: refreshGuard.allowed,
                rows: opponentRows,
            },
            leaderboard: {
                rows: leaderboardRows,
                myRank: myRankState,
                canGoBack: !this.busy && this.page > 1,
                canGoNext: !this.busy && this.hasNext,
                pageText: `${this.page} / ${Math.max(this.page, leaderboardTotalPages)}`,
            },
            reports: {
                isAttack: this.lastReportSection === RankMatchSection.AttackReports,
                rows: reportRows,
                canGoBack: !this.busy && this.page > 1,
                canGoNext: !this.busy && this.hasNext,
                pageText: this.hasNext ? `${this.page} / ${this.page + 1}+` : `${this.page} / ${this.page}`,
                totalText: info ? `总场次 ${totalMatches}` : '总场次 --',
                winRateText: info ? `胜率 ${winRate}%` : '胜率 --',
                // 协议暂未下发连胜字段，按 0 展示占位，接入字段后直接替换。
                streakText: info ? '当前连胜 0' : '当前连胜 --',
            },
            season: {
                seasonTitle: `第${seasonId}赛季：${RANK_MATCH_TEXT.seasonThemeName}`,
                shortTitleText: `S${seasonId} ${RANK_MATCH_TEXT.seasonThemeName}·剩${seasonCountdown}`,
                countdownText: `赛季倒计时：${seasonCountdown}`,
                currentGradeText: `当前段位：${gradeProgress.currentName}`,
                currentGradeShort: gradeProgress.currentName,
                nextGradeText: gradeProgress.isMaxGrade
                    ? '已达最高段位'
                    : `下级段位：${gradeProgress.nextName} (${gradeProgress.nextMinPoint}积分)`,
                nextGradeShort: gradeProgress.isMaxGrade ? '最高段位' : gradeProgress.nextName,
                progressRatio: gradeProgress.progress,
                progressText: gradeProgress.progressText,
                rewards: this.buildRewardCards(gradeProgress.currentName, rank),
                taskLines: tasksSummary.tasks.map(task => task.label),
                tasks: tasksSummary.tasks.map(task => ({
                    title: task.title,
                    progressText: task.achieved ? '已完成' : `${task.current}/${task.goal}`,
                    ratio: task.goal > 0 ? Math.min(1, task.current / task.goal) : 0,
                    achieved: task.achieved,
                })),
                showAchievedStamp: tasksSummary.allAchieved,
            },
            overlay: this.overlay,
            status: displayStatus,
            notice: this.notice,
            emptyText,
            canReload: !this.busy && !this.loadingInfo,
        };

        EventMgr.instance.emit(RANK_MATCH_EVENT.render, state, this.source);
    }
}
