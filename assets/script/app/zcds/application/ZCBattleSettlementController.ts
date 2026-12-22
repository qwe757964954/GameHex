import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { EventMgr } from '../../../framework/event/EventMgr';
import type { IZCChapterBattleOutcome } from '../../battle/BattleResultService';
import type { IZCDamageStatsSeats, IZCDamageStatsUnit } from '../model/ZCDamageStats';
import type { IRankSeat, RankSeatProfiles } from '../model/ZCRankBoard';
import type { IZCSettlementMvp } from '../model/ZCSettlementMvp';
import type { IZCSettlementOptions, IZCSettlementReward } from '../ui/ZCSettlementPage';
import {
    rankMatchSettlementStats,
    type IRankMatchSettlementStats,
    type RankMatchGradeRow,
} from '../../rankMatch/model/RankMatchModel';
import { ZCGameUiEvent } from './ZCGameHudEvents';
import { ZC_BATTLE_EVENTS, type IZCBattleDamagePopupState, ZCBattlePopupPhase, ZCBattlePopupCommand } from './ZCBattleEvents';

export interface IZCBattleSettlementRank {
    readonly seats: readonly IRankSeat[];
    readonly profiles: RankSeatProfiles;
}

export interface IZCBattleSettlementRequest {
    readonly localVictory: boolean;
    readonly elapsedSeconds: number;
    readonly commands: readonly CmdBattleFrameInfo[];
    readonly statistics: readonly CmdBattleStatisticsInfo[];
    readonly battleType: number | null;
    readonly rallyBattle?: boolean;

    readonly rank: IZCBattleSettlementRank | null;

    readonly units?: readonly IZCDamageStatsUnit[];

    readonly seats?: IZCDamageStatsSeats;

    readonly mvp?: IZCSettlementMvp | null;
}

export interface IZCBattleRankDialogPort {
    present(seats: readonly IRankSeat[], profiles: RankSeatProfiles): Promise<void>;
    cancel(): void;
}

export interface IZCBattleSettlementServices {
    readonly results: {
        waitResult(battleType: number, caller: object): Promise<IZCChapterBattleOutcome | null>;
        finish(request: IZCBattleSettlementRequest, caller: object): Promise<unknown>;
        cancelRequests(caller: object): void;
    };
    readonly rewards: {
        loadRewards(result: IZCChapterBattleOutcome): Promise<IZCSettlementReward[]>;
    };
    readonly rank: IZCBattleRankDialogPort;
    readonly flow: {
        watchSwitch(callback: (entered: boolean) => void): () => void;
    };
    failed(error: unknown): void;
}

export class ZCBattleSettlementController extends ControllerBase {
    private options: IZCSettlementOptions | null = null;
    private returning = false;
    private detachSwitch: (() => void) | null = null;
    private teamOpening = false;
    private teamActive = false;
    private requestsPending = false;
    private rankPresenting = false;

    private units: readonly IZCDamageStatsUnit[] = [];

    private seats: IZCDamageStatsSeats | undefined;

    private readonly disposed: Promise<void>;
    private resolveDisposed: () => void = () => {};
    constructor(
        context: IControllerContext,
        private readonly services: IZCBattleSettlementServices,
        private readonly host: { readonly hasPveContext: boolean },
    ) {
        super(context, 'battle-settlement');
        this.disposed = new Promise<void>(resolve => {
            this.resolveDisposed = resolve;
        });

        this.listen(ZCGameUiEvent.SettlementViewTeam, this.onViewTeam);
        this.listen(ZC_BATTLE_EVENTS.DAMAGE_POPUP_STATE, this.onDamagePopupState);
    }

    start(request: IZCBattleSettlementRequest): void {
        if (this.isDisposed) return;
        this.units = request.units ?? [];
        this.seats = request.seats;
        this.requestsPending = true;

        const result = request.battleType === null ? null : this.services.results.waitResult(request.battleType, this);
        void this.services.results.finish(request, this).catch(error => {
            if (!this.isDisposed) this.services.failed(error);
        });
        void this.present(request, result).catch(error => {
            if (!this.isDisposed) this.services.failed(error);
        });
    }

    private async present(
        request: IZCBattleSettlementRequest,
        pending: Promise<IZCChapterBattleOutcome | null> | null,
    ): Promise<void> {
        const result = pending ? await pending : null;
        if (this.isDisposed) return;

        if (result && this.host.hasPveContext) {

            EventMgr.instance.emit(
                ZC_BATTLE_EVENTS.PVE_RESULT,
                { victory: result.code === 1, goods: result.goods },
            );
        }

        await this.presentRank(request.rank);
        if (this.isDisposed) return;
        let rewards: IZCSettlementReward[] = [];
        if (result) {
            rewards = await this.services.rewards.loadRewards(result);
            if (this.isDisposed) return;
        }
        const resultPending = request.battleType !== null && !result;
        const ranked = result?.rankMatch;
        const rankStats = ranked ? await this.loadRankSettlementStats(ranked) : null;
        if (this.isDisposed) return;
        const rankScoreTo = rankStats?.toScore ?? ranked?.newPoint ?? 0;
        const rawRankFrom = ranked ? ranked.newPoint - ranked.scoreDelta : 0;
        const rankScoreFrom = rankStats?.fromScore ?? (Number.isFinite(rawRankFrom) ? Math.max(0, rawRankFrom) : rankScoreTo);
        let rankHint = '';
        if (ranked) {
            const parts: string[] = [];
            if (rankStats?.promoted) parts.push('晋级成功');
            parts.push(ranked.newRank > 0 ? `当前排名 ${ranked.newRank}` : '暂未上榜');
            rankHint = parts.join(' · ');
        }
        const mailHint = request.rallyBattle && result && result.code === 1 ? '奖励已通过邮件发放' : '';
        const withMail = (hint: string): string => hint === '' ? mailHint : mailHint === '' ? hint : `${hint} · ${mailHint}`;
        this.options = Object.assign({
            victory: result ? result.code === 1 : request.localVictory,
            resultPending,
            rewards,

            mvp: request.mvp ?? null,
        }, ranked ? {
            rankName: '排位积分',
            scoreText: String(ranked.newPoint),
            addScoreText: ranked.scoreDelta > 0 ? `+${ranked.scoreDelta}` : String(ranked.scoreDelta),
            rankScoreFrom,
            rankScoreTo,
            rankProgressFrom: rankStats?.fromProgress,
            rankProgress: rankStats?.progress,
            rankHint: withMail(rankHint),
        } : result?.warScore !== undefined ? {
            rankName: '战功',
            scoreText: String(result.warScore),
            addScoreText: `+${result.warScore}`,
            rankHint: withMail(`本次战斗获得 ${result.warScore} 战功`),
        } : request.rallyBattle ? {
            rankHint: mailHint,
        } : {});
        this.open(!resultPending);
    }

    private async loadRankSettlementStats(
        ranked: NonNullable<IZCChapterBattleOutcome['rankMatch']>,
    ): Promise<IRankMatchSettlementStats | null> {
        try {
            const rows = await this.resources.configs.getTable<RankMatchGradeRow>('rankGrade');
            if (this.isDisposed || !Array.isArray(rows) || rows.length === 0) return null;
            return rankMatchSettlementStats(rows, ranked);
        } catch (error) {
            if (ZCDC_LOG_WARNINGS) console.warn('[ZCBattleSettlementController] 排位段位配置读取失败', error);
            return null;
        }
    }

    private async presentRank(rank: IZCBattleSettlementRank | null): Promise<void> {
        if (!rank || rank.seats.length < 3) return;
        this.rankPresenting = true;
        try {
            await Promise.race([
                this.services.rank.present(rank.seats, rank.profiles),
                this.disposed,
            ]);
        } finally {
            this.rankPresenting = false;
        }
    }

    private open(playOutcome: boolean): void {
        if (this.isDisposed || !this.options) return;
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, {
            kind: ZCBattlePopupCommand.OpenSettlement,
            options: this.options,
            playOutcome,
        });
    }

    confirm(): void {
        if (this.isDisposed || !this.options || this.returning) return;
        this.returning = true;
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, {
            kind: ZCBattlePopupCommand.CloseSettlement,
            reason: 'manual',
        });
        this.detachSwitch?.();
        let active = true;
        const stop = this.services.flow.watchSwitch(entered => {
            if (!active) return;
            active = false;
            this.detachSwitch?.();
            this.detachSwitch = null;
            if (!this.isDisposed && !entered) {
                this.returning = false;
                this.open(false);
            }
        });
        const unown = this.own(() => {
            if (!active) return;
            active = false;
            stop();
        });
        this.detachSwitch = () => {
            unown();
            if (!active) return;
            active = false;
            stop();
        };
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.RETURN_TO_MAIN);
    }

    private onViewTeam(): void {
        if (!this.options || this.teamOpening || this.teamActive) return;
        this.teamOpening = true;
        EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, {
            kind: ZCBattlePopupCommand.OpenDamage,
            phase: ZCBattlePopupPhase.Settlement,
            units: this.units,
            seats: this.seats,
        });
    }

    private onDamagePopupState({ phase, open }: IZCBattleDamagePopupState): void {
        if (phase !== ZCBattlePopupPhase.Settlement) return;
        this.teamOpening = false;
        this.teamActive = open;
    }

    dispose(): void {
        this.releaseInputs();
        this.detachSwitch = null;
        this.options = null;
        this.units = [];
        this.teamOpening = false;
        this.teamActive = false;

        const resolve = this.resolveDisposed;
        this.resolveDisposed = () => {};
        resolve();
        const cancelRequests = this.requestsPending;
        this.requestsPending = false;
        const cancelRank = this.rankPresenting;
        this.rankPresenting = false;
        try {
            if (cancelRequests) this.services.results.cancelRequests(this);
        } finally {
            try {
                if (cancelRank) this.services.rank.cancel();
            } finally {
                try {
                    EventMgr.instance.emit(ZC_BATTLE_EVENTS.POPUP_COMMAND, {
                        kind: ZCBattlePopupCommand.CloseSettlementPopups,
                    });
                } finally {
                    super.dispose();
                }
            }
        }
    }
}
