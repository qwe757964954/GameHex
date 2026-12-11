import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import type { IZCChapterBattleOutcome } from '../../battle/BattleResultService';
import type { IZCDamageStatsSeats, IZCDamageStatsUnit } from '../model/ZCDamageStats';
import type { IRankSeat, RankSeatProfiles } from '../model/ZCRankBoard';
import type { IZCSettlementMvp } from '../model/ZCSettlementMvp';
import type { IZCSettlementOptions, IZCSettlementReward } from '../ui/ZCSettlementPage';
import { ZCGameUiEvent } from '../view/ZCGameHudEvents';
import { ZC_BATTLE_EVENTS, type IZCBattleDamagePopupState, ZCBattlePopupPhase, ZCBattlePopupCommand } from './ZCBattleEvents';

/** 结算前的排行榜数据（`ZCGameRankBoard` 的入参）。*/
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
    /** 结算前的排行榜（≥3 人局才有，否则 `null`）；判定在调用方，这里只负责有就弹、关掉再结算。*/
    readonly rank: IZCBattleSettlementRank | null;
    /** 本局逐单位（卡）战斗统计，`start` 时冻结转交，结算期不回读模型；缺省表示老调用方 / 空统计。*/
    readonly units?: readonly IZCDamageStatsUnit[];
    /** 席位上下文，与 {@link units} 一起在 `start` 冻结；缺省时统计面板不画头像栏。*/
    readonly seats?: IZCDamageStatsSeats;
    /** 本局 MVP（`buildSettlementMvp` 算好随请求传入）；缺省 / 空时页面整组收起。*/
    readonly mvp?: IZCSettlementMvp | null;
}

/** 结算前置排行榜的阻塞等待端口；Popup 实例生命周期留在组合层。*/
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

/** 结算编排只依赖服务契约，展示型弹窗通过事件交由组合层托管。*/
export class ZCBattleSettlementController extends ControllerBase {
    private options: IZCSettlementOptions | null = null;
    private returning = false;
    private detachSwitch: (() => void) | null = null;
    private teamOpening = false;
    private teamActive = false;
    private requestsPending = false;
    private rankPresenting = false;
    /** 本局逐单位统计的冻结副本。*/
    private units: readonly IZCDamageStatsUnit[] = [];
    /** 席位上下文，与 {@link units} 同一时点冻结。*/
    private seats: IZCDamageStatsSeats | undefined;
    /** 关停信号：`present` 可能在等排行榜，dispose 时必须让 await 落定，否则结算流程一直悬着。*/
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
        // 结算页的「查看完整队伍」走结算自己的事件（运行期入口在 `isSettled` 后被拦掉）。
        this.listen(ZCGameUiEvent.SettlementViewTeam, this.onViewTeam);
        this.listen(ZC_BATTLE_EVENTS.DAMAGE_POPUP_STATE, this.onDamagePopupState);
    }

    start(request: IZCBattleSettlementRequest): void {
        if (this.isDisposed) return;
        this.units = request.units ?? [];
        this.seats = request.seats;
        this.requestsPending = true;
        // 等待必须早于上报，避免同步广播丢失。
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
        // 广播 code 1 表示获胜；服务端结果覆盖本地模拟结果。
        if (result && this.host.hasPveContext) {
            // 物品一起带过去：领地巡逻宝箱要在回图时重播开箱与读条，只给胜负回到地图页就没数据了。
            EventMgr.instance.emit(
                ZC_BATTLE_EVENTS.PVE_RESULT,
                { victory: result.code === 1, goods: result.goods },
            );
        }
        // ≥3 人局先排行榜后奖励；排行榜没关之前不加载奖励、不弹结算页，否则两页会叠在一起。
        await this.presentRank(request.rank);
        if (this.isDisposed) return;
        let rewards: IZCSettlementReward[] = [];
        if (result) {
            rewards = await this.services.rewards.loadRewards(result);
            if (this.isDisposed) return;
        }
        const resultPending = request.battleType !== null && !result;
        const ranked = result?.rankMatch;
        this.options = Object.assign({
            victory: result ? result.code === 1 : request.localVictory,
            resultPending,
            rewards,
            // 运行期已算好 MVP（空则页面整组收起，不留空框）。
            mvp: request.mvp ?? null,
        }, ranked ? {
            rankName: '排位积分',
            scoreText: String(ranked.newPoint),
            addScoreText: ranked.scoreDelta > 0 ? `+${ranked.scoreDelta}` : String(ranked.scoreDelta),
            rankHint: `当前排名 ${ranked.newRank}`,
        } : result?.warScore !== undefined ? {
            rankName: '战功',
            scoreText: String(result.warScore),
            addScoreText: `+${result.warScore}`,
            rankHint: `本次战斗获得 ${result.warScore} 战功`,
        } : {});
        this.open(!resultPending);
    }

    /** 弹结算前的排行榜并等玩家关掉；打开失败、关掉、dispose 三个出口都要落定。*/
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

    /** 「查看完整队伍」：用冻结的单位统计弹战斗统计面板；连点与已展开态由 `teamOpening` / `teamActive` 挡住。*/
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
        // 先解除等排行榜的等待，再关弹窗，两条路缺一个 `present` 就悬着。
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
