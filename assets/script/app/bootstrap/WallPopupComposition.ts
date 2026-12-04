import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { ItemInfoPage } from '../itemdetail/ItemInfoPage';
import { WallController } from '../wall/WallController';
import { WallEvent, type WallOutputEvent, WallOutput } from '../wall/WallEvents';
import { WallPage } from '../wall/view/WallPage';

class WallPopupComposition extends PopupSession<WallPage, WallController, WallOutputEvent> {
    constructor(context: IControllerContext, view: WallPage) {
        super(context, view, WallEvent.Output);
    }

    protected createController(): WallController {
        return new WallController(this.context, this.view);
    }

    protected handleOutput(output: WallOutputEvent): void {
        switch (output.kind) {
            case WallOutput.Render:
                this.view.render(output.state, output.pending);
                break;
            case WallOutput.Tip:
                FW.showTip(output.text);
                break;
            case WallOutput.Item:
                void ItemInfoPage.open({ userData: { resId: output.id } });
                break;
        }
    }
}

export function createWallPopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof WallPage ? new WallPopupComposition(context, view) : null;
}