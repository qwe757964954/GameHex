import type { IControllerContext } from '../../framework/controller/ControllerBase';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { FW } from '../../framework/FW';
import { LeagueEditPage } from '../league/LeagueEditPage';
import { LeagueEditModel, type ILeagueEditParams } from '../league/LeagueEditModel';
import { LeagueEditController } from '../league/LeagueEditController';
import { LeagueEditEvent, type LeagueEditOutputEvent, LeagueEditOutput } from '../league/LeagueEditEvents';
import { leagueRepository } from '../league/LeagueRepository';
import { LeagueRewardController } from '../league/LeagueRewardController';
import { LeagueRewardEvent, type ILeagueRewardChannel, type LeagueRewardOutputEvent, LeagueRewardOutput } from '../league/LeagueRewardEvents';
import { LeagueStorePage } from '../league/LeagueStorePage';
import { LeagueDiscountPage } from '../league/LeagueDiscountPage';
import { LeagueTaskPage } from '../league/LeagueTaskPage';
import { LeagueNorthRewardPage } from '../league/LeagueNorthRewardPage';
import { LeagueNorthExpeditionPage } from '../league/LeagueNorthExpeditionPage';

class LeaguePopupComposition extends PopupSession<LeagueEditPage, LeagueEditController, LeagueEditOutputEvent> {
    constructor(context: IControllerContext, view: LeagueEditPage) {
        super(context, view, LeagueEditEvent.Output);
    }

    protected createController(userData: unknown): LeagueEditController {
        return new LeagueEditController(this.context, {
            model: new LeagueEditModel(userData as ILeagueEditParams | undefined),
            repository: leagueRepository,
        });
    }

    protected handleOutput(output: LeagueEditOutputEvent): void {
        switch (output.kind) {
            case LeagueEditOutput.Render:
                this.view.render(output.state);
                break;
            case LeagueEditOutput.Close:
                this.view.closeByButton();
                break;
            case LeagueEditOutput.Tip:
                FW.showTip(output.text);
                break;
        }
    }
}

class LeagueRewardPopupComposition extends PopupSession<PopupBase, LeagueRewardController, LeagueRewardOutputEvent> {
    constructor(
        context: IControllerContext,
        view: PopupBase,
        private readonly channel: ILeagueRewardChannel,
    ) {
        super(context, view, channel.output);
    }

    protected createController(): LeagueRewardController {
        return new LeagueRewardController(this.context, {
            channel: this.channel,
            repository: leagueRepository,
        });
    }

    protected handleOutput(output: LeagueRewardOutputEvent): void {
        if (output.kind === LeagueRewardOutput.Reward) {
            FW.ShowReward(output.rewards);
        }
    }
}

function leagueRewardChannel(view: PopupBase): ILeagueRewardChannel | null {
    if (view instanceof LeagueStorePage) return LeagueRewardEvent.Store;
    if (view instanceof LeagueDiscountPage) return LeagueRewardEvent.Discount;
    if (view instanceof LeagueTaskPage) return LeagueRewardEvent.Task;
    if (view instanceof LeagueNorthRewardPage) return LeagueRewardEvent.NorthReward;
    if (view instanceof LeagueNorthExpeditionPage) return LeagueRewardEvent.NorthExpedition;
    return null;
}

export function createLeaguePopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    if (view instanceof LeagueEditPage) return new LeaguePopupComposition(context, view);
    const channel = leagueRewardChannel(view);
    if (channel) return new LeagueRewardPopupComposition(context, view, channel);
    return null;
}
