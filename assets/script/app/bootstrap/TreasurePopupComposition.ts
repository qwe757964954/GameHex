import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { TreasureController } from '../treasure/TreasureController';
import { TreasureEvent, TreasureOutput, type TreasureOutputEvent } from '../treasure/TreasureEvents';
import { TreasurePage } from '../treasure/TreasurePage';

class TreasurePopupComposition extends PopupSession<TreasurePage, TreasureController, TreasureOutputEvent> {
    constructor(context: IControllerContext, view: TreasurePage) {
        super(context, view, TreasureEvent.Output);
    }

    protected createController(): TreasureController {
        return new TreasureController(this.context, this.view);
    }

    protected handleOutput(output: TreasureOutputEvent): void {
        switch (output.kind) {
            case TreasureOutput.Render:
                this.view.render(output.state, output.icons);
                break;
            case TreasureOutput.Close:
                this.view.close();
                break;
            case TreasureOutput.Tip:
                FW.showTip(output.text);
                break;
        }
    }
}

export function createTreasurePopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof TreasurePage ? new TreasurePopupComposition(context, view) : null;
}
