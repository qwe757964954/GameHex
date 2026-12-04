import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { TowerController } from '../tower/TowerController';
import { TowerEvent, type TowerOutput } from '../tower/TowerEvents';
import { TowerPage } from '../tower/TowerPage';

class TowerPopupComposition extends PopupSession<TowerPage, TowerController, TowerOutput> {
    constructor(context: IControllerContext, view: TowerPage) {
        super(context, view, TowerEvent.Output);
    }

    protected createController(): TowerController {
        return new TowerController(this.context, this.view);
    }

    protected handleOutput(output: TowerOutput): void {
        if (output.kind === 'render') this.view.render(output.state, output.pending);
        else FW.showTip(output.text);
    }
}

export function createTowerPopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof TowerPage ? new TowerPopupComposition(context, view) : null;
}
