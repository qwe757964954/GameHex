import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { TreasureController } from '../treasure/TreasureController';
import { TreasureEvent, type TreasureOutput } from '../treasure/TreasureEvents';
import { TreasurePage } from '../treasure/TreasurePage';

class TreasurePopupComposition extends PopupSession<TreasurePage, TreasureController, TreasureOutput> {
    constructor(context: IControllerContext, view: TreasurePage) {
        super(context, view, TreasureEvent.Output);
    }

    protected createController(): TreasureController {
        return new TreasureController(this.context, this.view);
    }

    protected handleOutput(output: TreasureOutput): void {
        switch (output.kind) {
            case 'render':
                this.view.render(output.state, output.icons);
                break;
            case 'close':
                this.view.close();
                break;
            case 'tip':
                FW.showTip(output.text);
                break;
        }
    }
}

export function createTreasurePopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof TreasurePage ? new TreasurePopupComposition(context, view) : null;
}
