
import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { RoleEvent, RoleIntent } from '../role/RoleEvents';
import { RoleSkinController } from '../role/RoleSkinController';
import { RoleSkinEvent, type RoleSkinOutput } from '../role/RoleSkinEvents';
import { RoleSkinPage } from '../role/RoleSkinPage';

class RoleSkinPopupComposition extends PopupSession<RoleSkinPage, RoleSkinController, RoleSkinOutput> {
    constructor(context: IControllerContext, view: RoleSkinPage) {
        super(context, view, RoleSkinEvent.Output);
    }

    protected createController(): RoleSkinController {
        return new RoleSkinController(this.context, this.view);
    }

    protected handleOutput(output: RoleSkinOutput): void {
        switch (output.kind) {
            case 'render':
                this.view.render(output.state, output.pending);
                break;
            case 'tip':
                FW.showTip(output.text);
                break;
            case 'talent':
                this.view.close();
                EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Nav, navId: 2 });
                break;
        }
    }
}

export function createRoleSkinPopupComposition(context: IControllerContext, view: PopupBase): IPopupComposition | null {
    return view instanceof RoleSkinPage ? new RoleSkinPopupComposition(context, view) : null;
}
