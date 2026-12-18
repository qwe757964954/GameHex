import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueCreateEvent, type LeagueCreateIntentEvent, type LeagueCreateOutputEvent, LeagueCreateOutput, LeagueCreateIntent } from './LeagueCreateEvents';
import type { LeagueCreateModel } from './LeagueCreateModel';
import type { ILeagueRepository } from './LeagueRepository';
import type { ILeagueCostView } from './LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';
import { NetRequestStatus } from '../net/RequestGuard';

export interface ILeagueCreateControllerOptions {
    readonly model: LeagueCreateModel;
    readonly repository: Pick<ILeagueRepository, 'createCost' | 'requestCreat'>;
}

export class LeagueCreateController extends ControllerBase {
    private submitting = false;

    constructor(context: IControllerContext, private readonly options: ILeagueCreateControllerOptions) {
        super(context, 'league-create');
    }

    start(): void {
        this.listen(LeagueCreateEvent.Intent, this.onIntent);
        this.publish();
        void this.refreshCost();
    }

    private emitOutput(output: LeagueCreateOutputEvent): void {
        if (this.isDisposed) {
            return;
        }
        EventMgr.instance.emit(LeagueCreateEvent.Output, output);
    }

    private readonly onIntent = (event: LeagueCreateIntentEvent): void => {
        const model = this.options.model;
        if (event.kind === LeagueCreateIntent.Name) {
            model.name = event.name;
        } else if (event.kind === LeagueCreateIntent.Banner) {
            model.selectIndex = event.index;
            this.publish();
        } else if (event.kind === LeagueCreateIntent.QuickJoin) {
            model.quickJoin = event.quickJoin;
            this.publish();
        } else {
            void this.submit(event.name, event.quickJoin);
        }
    };

    private async refreshCost(): Promise<void> {
        try {
            const cost = await this.options.repository.createCost();
            if (this.isDisposed) return;
            this.options.model.cost = cost;
            this.publish();
        } catch (error) {
            if (!this.isDisposed) console.warn('[LeagueCreateController] 读创建消耗失败', error);
        }
    }

    private async submit(name: string, quickJoin: boolean): Promise<void> {
        if (this.submitting) return;
        const { model, repository } = this.options;
        model.name = name;
        model.quickJoin = quickJoin;
        if (!model.canSubmit) {
            this.emitOutput({ kind: LeagueCreateOutput.Tip, text: LEAGUE_TEXTS.tip.unionNameEmpty });
            return;
        }
        this.submitting = true;
        this.publish();
        try {
            const cost = await repository.createCost();
            if (this.isDisposed || model.name !== name) return;
            model.cost = cost;
            this.publish();
            if (!cost.enough) {
                this.emitOutput({ kind: LeagueCreateOutput.Tip, text: this.costTip(cost) });
                return;
            }
            const result = await repository.requestCreat(model.banner, name, quickJoin, this);
            if (this.isDisposed || model.name !== name) return;
            if (result === NetRequestStatus.Ok) {
                this.emitOutput({ kind: LeagueCreateOutput.Joined });
                this.emitOutput({ kind: LeagueCreateOutput.Close });
                return;
            }
            this.emitOutput({ kind: LeagueCreateOutput.Tip, text: result === NetRequestStatus.Offline ? LEAGUE_TEXTS.tip.offline : LEAGUE_TEXTS.tip.failed });
        } catch (error) {
            if (!this.isDisposed && model.name === name) {
                console.warn('[LeagueCreateController] 创建请求失败', error);
                this.emitOutput({ kind: LeagueCreateOutput.Tip, text: LEAGUE_TEXTS.tip.failed });
            }
        } finally {
            this.submitting = false;
            if (!this.isDisposed) this.publish();
        }
    }

    private costTip(cost: ILeagueCostView): string {
        if (cost.unenoughTips) return cost.unenoughTips;
        if (cost.name) return fillLeagueText(LEAGUE_TEXTS.cost.notEnoughTemplate, cost.name);
        return LEAGUE_TEXTS.cost.notEnoughFallback;
    }

    private publish(): void {
        const model = this.options.model;
        this.emitOutput({
            kind: LeagueCreateOutput.Render,
            state: {
                name: model.name,
                selectIndex: model.selectIndex,
                quickJoin: model.quickJoin,
                cost: model.cost,
                submitting: this.submitting,
            },
        });
    }
}
