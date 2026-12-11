import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { StaminaHarvestController } from '../adventure/application/StaminaHarvestController';
import { StaminaHarvestEvent, StaminaHarvestOutput, type StaminaHarvestOutputEvent } from '../adventure/application/StaminaHarvestEvents';
import { StaminaHarvestRepository } from '../adventure/application/StaminaHarvestRepository';
import { StaminaHarvestPage } from '../adventure/view/StaminaHarvestPage';
import { roleProperty } from '../generated/refGen/RefEnum';
import { ShowRewardPage } from '../showReward/ShowRewardPage';

class StaminaHarvestPopupComposition extends PopupSession<StaminaHarvestPage, StaminaHarvestController, StaminaHarvestOutputEvent> {
    constructor(context: IControllerContext, view: StaminaHarvestPage) {
        super(context, view, StaminaHarvestEvent.Output);
    }

    protected createController(): StaminaHarvestController {
        return new StaminaHarvestController(this.context, new StaminaHarvestRepository(this.view));
    }

    protected handleOutput(output: StaminaHarvestOutputEvent): void {
        switch (output.kind) {
            case StaminaHarvestOutput.Render:
                this.view.render(output.state);
                break;
            case StaminaHarvestOutput.Reward:
                void ShowRewardPage.open({
                    userData: { goods: [{ resId: roleProperty.end, number: String(output.amount) }] },
                }).catch(error => { console.error('[StaminaHarvest] 奖励展示失败', error); });
                break;
            case StaminaHarvestOutput.Tip:
                FW.showTip(output.text);
                break;
        }
    }
}

export function createStaminaHarvestPopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof StaminaHarvestPage ? new StaminaHarvestPopupComposition(context, view) : null;
}
