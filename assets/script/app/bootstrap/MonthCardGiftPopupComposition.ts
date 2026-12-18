import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { MonthCardGiftController } from '../monthcard/MonthCardGiftController';
import { MonthCardGiftEvent, MonthCardGiftOutputKind, type MonthCardGiftOutputEvent } from '../monthcard/MonthCardGiftEvents';
import { MonthCardGiftPage } from '../monthcard/MonthCardGiftPage';
import { monthCardGiftRepository } from '../monthcard/MonthCardGiftRepository';

class MonthCardGiftPopupComposition extends PopupSession<MonthCardGiftPage, MonthCardGiftController, MonthCardGiftOutputEvent> {
    constructor(context: IControllerContext, view: MonthCardGiftPage) {
        super(context, view, MonthCardGiftEvent.Output);
    }

    protected createController(): MonthCardGiftController {
        return new MonthCardGiftController(this.context, monthCardGiftRepository);
    }

    protected handleOutput(output: MonthCardGiftOutputEvent): void {
        switch (output.kind) {
            case MonthCardGiftOutputKind.Render:
                this.view.render(output.state);
                break;
            case MonthCardGiftOutputKind.Tip:
                FW.showTip(output.text);
                break;
            case MonthCardGiftOutputKind.Reward:
                FW.ShowReward(output.goods);
                break;
        }
    }
}

export function createMonthCardGiftPopupComposition(
    context: IControllerContext,
    view: PopupBase,
): IPopupComposition | null {
    return view instanceof MonthCardGiftPage ? new MonthCardGiftPopupComposition(context, view) : null;
}
