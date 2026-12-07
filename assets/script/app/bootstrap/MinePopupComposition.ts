import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { MineController } from '../mine/MineController';
import { MineEvent, MineOutput, type MineOutputEvent } from '../mine/MineEvents';
import { MineUpgradePage } from '../mine/view/MineUpgradePage';

class MinePopupComposition extends PopupSession<MineUpgradePage, MineController, MineOutputEvent> {
    constructor(context: IControllerContext, view: MineUpgradePage) {
        super(context, view, MineEvent.Output);
    }

    protected createController(): MineController {
        return new MineController(this.context, this.view);
    }

    protected handleOutput(output: MineOutputEvent): void {
        switch (output.kind) {
            case MineOutput.Render:
                this.view.render(output.state, output.pending);
                break;
            case MineOutput.Tip:
                FW.showTip(output.text);
                break;
        }
    }
}

export function createMinePopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof MineUpgradePage ? new MinePopupComposition(context, view) : null;
}
