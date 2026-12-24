import { GameRoute } from '../../core/runtime/GameRoute';
import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { FW } from '../../framework/FW';
import { ProcedureManager } from '../../framework/procedure/ProcedureManager';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import { ItemBattleController, type IItemBattleBattlePort } from '../adventure/application/ItemBattleController';
import {
    ItemBattleEvent,
    ItemBattleOutput,
    type ItemBattleOutputEvent,
} from '../adventure/application/ItemBattleEvents';
import { ItemBattleRepository } from '../adventure/application/ItemBattleRepository';
import { isItemBattleType, ItemBattleType } from '../adventure/model/ItemBattleModel';
import { ItemBattlePage, type IItemBattleOpenParams } from '../adventure/view/ItemBattlePage';
import { ZC_BATTLE_TYPE_ITEM_BATTLE } from '../battle/BattleStartModel';
import { requestBattleStart } from '../battle/BattleStartService';
import { readRoleRow } from '../main/MainRoleRow';
import { GameNet } from '../net/GameNet';
import { toIdString } from '../net/RequestGuard';
import type { ZCGameEntryParams } from '../zcds/application/ZCGameEntry';

const itemBattlePort: IItemBattleBattlePort = {
    get isConnected() {
        return GameNet.instance.isConnected;
    },
    start(params, caller) {
        return requestBattleStart(ZC_BATTLE_TYPE_ITEM_BATTLE, params, caller);
    },
    enter(params: ZCGameEntryParams, settled) {
        const stop = ProcedureManager.onSwitchSettled(entered => {
            stop();
            settled(entered);
        });
        ProcedureManager.navigate(GameRoute.Battle, {
            ...params,
            selfRoleId: toIdString(readRoleRow()?.id),
        });
        return stop;
    },
};

class ItemBattlePopupComposition extends PopupSession<ItemBattlePage, ItemBattleController, ItemBattleOutputEvent> {
    constructor(context: IControllerContext, view: ItemBattlePage) {
        super(context, view, ItemBattleEvent.Output);
    }

    protected createController(userData: unknown): ItemBattleController {
        const rawType = (userData as IItemBattleOpenParams | null | undefined)?.type;
        const dungeonType = isItemBattleType(rawType) ? rawType : ItemBattleType.Equip;
        return new ItemBattleController(
            this.context,
            dungeonType,
            new ItemBattleRepository(this),
            GameNet.instance,
            itemBattlePort,
        );
    }

    protected handleOutput(output: ItemBattleOutputEvent): void {
        switch (output.kind) {
            case ItemBattleOutput.Render:
                this.view.render(output.state);
                break;
            case ItemBattleOutput.Tip:
                FW.showTip(output.text);
                break;
            case ItemBattleOutput.Close:
                this.view.close();
                break;
        }
    }
}

export function createItemBattlePopupComposition(
    context: IControllerContext,
    view: PopupBase,
): IPopupComposition | null {
    return view instanceof ItemBattlePage ? new ItemBattlePopupComposition(context, view) : null;
}
