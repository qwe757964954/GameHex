import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { PopupManager } from '../../framework/ui/PopupManager';
import { TowerController } from '../tower/TowerController';
import { TowerEvent, TowerOutput, type TowerOutputEvent } from '../tower/TowerEvents';
import { TowerPage } from '../tower/TowerPage';
import { TowerRecruitPage } from '../tower/TowerRecruitPage';

class TowerPopupComposition extends PopupSession<TowerPage, TowerController, TowerOutputEvent> {
    constructor(context: IControllerContext, view: TowerPage) {
        super(context, view, TowerEvent.Output);
    }

    protected createController(): TowerController {
        return new TowerController(this.context, this.view);
    }

    protected handleOutput(output: TowerOutputEvent): void {
        switch (output.kind) {
            case TowerOutput.Render:
                this.view.render(output.state, output.pending, output.growth);
                break;
            case TowerOutput.OpenRecruit:
                void PopupManager.inst.openAsync(TowerRecruitPage, { userData: { towerId: output.towerId } });
                break;
            case TowerOutput.Tip:
                FW.showTip(output.text);
                break;
        }
    }
}

export function createTowerPopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof TowerPage ? new TowerPopupComposition(context, view) : null;
}