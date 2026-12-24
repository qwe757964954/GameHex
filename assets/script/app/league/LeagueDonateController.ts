import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueDonateEvent, type LeagueDonateIntentEvent, type LeagueDonateOutputEvent, LeagueDonateOutput, LeagueDonateIntent } from './LeagueDonateEvents';
import type { LeagueDonateModel } from './LeagueDonateModel';
import type { ILeagueRepository, ILeagueRewardResult } from './LeagueRepository';
import { getLeagueDonateSkipConfirm } from './LeagueDonateTipsState';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { NetRequestStatus } from '../net/RequestGuard';

export interface ILeagueDonateControllerOptions {
    readonly model: LeagueDonateModel;
    readonly repository: Pick<ILeagueRepository, 'loadDonate' | 'requestDonate'>;
    readonly ads: { readonly play: () => Promise<boolean> };
    readonly watchCache?: (onChanged: () => void) => () => void;
}

export class LeagueDonateController extends ControllerBase {
    private busy = false;

    constructor(context: IControllerContext, private readonly options: ILeagueDonateControllerOptions) {
        super(context, 'league-donate');
    }

    start(): void {
        this.listen(LeagueDonateEvent.Intent, this.onIntent);
        if (this.options.watchCache) {
            this.own(this.options.watchCache(this.onCacheChanged));
        }
        this.publish();
        void this.reload();
    }

    private readonly onCacheChanged = (): void => {
        if (this.isDisposed || this.busy) return;
        void this.reload();
    };

    private emitOutput(output: LeagueDonateOutputEvent): void {
        if (this.isDisposed) {
            return;
        }
        EventMgr.instance.emit(LeagueDonateEvent.Output, output);
    }

    private readonly onIntent = (event: LeagueDonateIntentEvent): void => {
        if (this.busy) return;
        if (event.kind === LeagueDonateIntent.Free) {
            void this.donateFree();
        } else if (event.kind === LeagueDonateIntent.ConfirmCoin) {
            this.confirmCoinDonate();
        } else {
            this.donateByCoin();
        }
    };

    private async reload(): Promise<void> {
        try {
            const snapshot = await this.options.repository.loadDonate();
            if (this.isDisposed) return;
            this.options.model.snapshot = snapshot;
            this.publish();
        } catch (error) {
            if (!this.isDisposed) console.warn('[LeagueDonateController] 读捐献数据失败', error);
        }
    }

    private async donateFree(): Promise<void> {
        const { model, repository, ads } = this.options;
        if (!model.freeAvailable) {
            this.emitOutput({ kind: LeagueDonateOutput.Tip, text: LEAGUE_TEXTS.tip.adDonateLimit });
            return;
        }
        if (!this.beginWrite()) return;
        try {
            const watched = await ads.play();
            if (this.isDisposed) return;
            if (!watched) {
                this.emitOutput({ kind: LeagueDonateOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
                return;
            }
            const result = await repository.requestDonate(true, this);
            await this.afterWrite(result, true);
        } catch (error) {
            if (!this.isDisposed) {
                console.warn('[LeagueDonateController] 广告捐献失败', error);
                this.emitOutput({ kind: LeagueDonateOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
            }
        } finally {
            this.busy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private donateByCoin(): void {
        const { model } = this.options;
        const snapshot = model.snapshot;
        if (!snapshot) return;
        if (!snapshot.hasTimes) {
            this.emitOutput({ kind: LeagueDonateOutput.Tip, text: LEAGUE_TEXTS.tip.donateLimit });
            return;
        }
        if (!snapshot.enough) {
            this.emitOutput({ kind: LeagueDonateOutput.Tip, text: fillLeagueText(LEAGUE_TEXTS.tip.notEnoughTemplate, model.coinName) });
            return;
        }
        // 老端 TipsEnum.UnionDonate：本次会话已勾选「不再提示」⇒ 跳过确认直接下单（次数/余额两道关仍先判）。
        if (getLeagueDonateSkipConfirm()) {
            void this.sendDonate(false);
            return;
        }
        const content = fillLeagueText(LEAGUE_TEXTS.donate.confirm, snapshot.config.donateCost);
        this.emitOutput({ kind: LeagueDonateOutput.Confirm, content });
    }

    private confirmCoinDonate(): void {
        const snapshot = this.options.model.snapshot;
        if (!snapshot || !snapshot.hasTimes || !snapshot.enough) {
            return;
        }
        void this.sendDonate(false);
    }

    private async sendDonate(adv: boolean): Promise<void> {
        if (!this.beginWrite()) return;
        try {
            const result = await this.options.repository.requestDonate(adv, this);
            await this.afterWrite(result, adv);
        } catch (error) {
            if (!this.isDisposed) {
                console.warn('[LeagueDonateController] 捐献请求失败', error);
                this.emitOutput({ kind: LeagueDonateOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
            }
        } finally {
            this.busy = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private async afterWrite(result: ILeagueRewardResult, adv: boolean): Promise<void> {
        if (this.isDisposed) return;
        if (result.status === NetRequestStatus.Ok) {
            if (!adv) this.emitOutput({ kind: LeagueDonateOutput.Tip, text: LEAGUE_TEXTS.donate.success });
            if (result.rewards.length > 0) this.emitOutput({ kind: LeagueDonateOutput.Reward, goods: result.rewards });
            await this.reload();
            return;
        }
        this.emitOutput({ kind: LeagueDonateOutput.Tip, text: result.status === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed });
    }

    private beginWrite(): boolean {
        if (this.busy) return false;
        this.busy = true;
        this.publish();
        return true;
    }

    private publish(): void {
        this.emitOutput({
            kind: LeagueDonateOutput.Render,
            state: { snapshot: this.options.model.snapshot, busy: this.busy },
        });
    }
}
