
import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import { EventMgr } from '../../framework/event/EventMgr';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { MilitiaTalentPage } from '../role/MilitiaTalentPage';
import { RoleSkinController } from '../role/RoleSkinController';
import { RoleSkinEvent, RoleSkinOutput, type RoleSkinOutputEvent } from '../role/RoleSkinEvents';
import { RoleSkinPage } from '../role/RoleSkinPage';

class RoleSkinPopupComposition extends PopupSession<RoleSkinPage, RoleSkinController, RoleSkinOutputEvent> {
    constructor(context: IControllerContext, view: RoleSkinPage) {
        super(context, view, RoleSkinEvent.Output);
    }

    protected createController(): RoleSkinController {
        return new RoleSkinController(this.context, this.view);
    }

    protected handleOutput(output: RoleSkinOutputEvent): void {
        switch (output.kind) {
            case RoleSkinOutput.Render:
                this.view.render(output.state, output.pending);
                break;
            case RoleSkinOutput.Tip:
                FW.showTip(output.text);
                break;
            case RoleSkinOutput.Talent:
                void switchPage(this.view, MilitiaTalentPage);
                break;
        }
    }
}

const switchingPages = new WeakSet<PopupBase>();

async function switchPage(source: PopupBase, destination: typeof PopupBase): Promise<void> {
    if (switchingPages.has(source)) return;
    switchingPages.add(source);
    const scope = source.openParams?.scope;
    try {
        const popup = await destination.open({ scope });
        if (popup) {
            if (source.isPopupOpen) source.close();
            else popup.close();
        } else if (source.isPopupOpen) {
            FW.showTip('页面暂时无法打开，请重试');
        }
    } catch (error) {
        console.warn('[RoleSkinPopupComposition] switch page', error);
        if (source.isPopupOpen) FW.showTip('页面暂时无法打开，请重试');
    } finally {
        switchingPages.delete(source);
    }
}

export function createRoleSkinPopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    if (view instanceof RoleSkinPage) return new RoleSkinPopupComposition(context, view);
    if (view instanceof MilitiaTalentPage) {
        function onOpenSkin(source: MilitiaTalentPage): void {
            if (source === view) void switchPage(source, RoleSkinPage);
        }
        return {
            open() {
                EventMgr.instance.on(RoleSkinEvent.OpenFromTalent, onOpenSkin, view);
            },
            dispose() {
                EventMgr.instance.off(RoleSkinEvent.OpenFromTalent, onOpenSkin, view);
            },
        };
    }
    return null;
}
