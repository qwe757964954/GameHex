import { _decorator, Button, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { STAMINA_HARVEST_TEXT, StaminaHarvestEvent } from '../application/StaminaHarvestEvents';
import type { IStaminaHarvestState } from '../model/StaminaHarvest';
import { StaminaHarvestTile } from './StaminaHarvestTile';

const { ccclass, property } = _decorator;

@ccclass('StaminaHarvestPage')
export class StaminaHarvestPage extends PopupBase {
    static prefabPath = 'ui/adventure/StaminaHarvest';

    @property(Button) closeButton: Button = null!;
    @property(Button) claimAllButton: Button = null!;
    @property(Sprite) claimAllSprite: Sprite = null!;
    @property(Label) claimAllLabel: Label = null!;
    @property(Node) claimHint: Node = null!;
    @property(Label) inventory: Label = null!;
    @property(VirtualScrollView) harvestList: VirtualScrollView = null!;

    private state: IStaminaHarvestState | null = null;

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.claimAllButton.node.on(Button.EventType.CLICK, this.onClaimAll, this);
        this.harvestList.renderItemFn = this.renderTile;
        this.harvestList.onItemClickFn = this.onTileClick;
        this.claimAllButton.interactable = false;
        this.claimAllSprite.grayscale = true;
        this.claimHint.active = false;
        this.inventory.string = '';
    }

    render(state: IStaminaHarvestState | null): void {
        this.state = state;
        const text = STAMINA_HARVEST_TEXT;
        const canClaimAll = !!state && state.readyCount > 0 && !state.pending;
        this.inventory.string = state ? `${state.readyCount}/${state.capacity}` : '';
        this.claimAllButton.interactable = canClaimAll;
        this.claimAllSprite.grayscale = !canClaimAll;
        this.claimHint.active = canClaimAll;
        this.claimAllLabel.string = state?.pending ? text.claiming : text.claimAll;
        const slotCount = state?.slots.length ?? 0;
        const previousCount = this.harvestList.totalCount;
        if (previousCount !== slotCount) {
            this.harvestList.setTotalCount(slotCount);
            if (slotCount <= 1 && previousCount > slotCount) {
                this.harvestList.scrollToTop(false);
            }
        } else {
            for (let index = 0; index < slotCount; index++) {
                this.harvestList.refreshIndex(index);
            }
        }
    }

    private readonly renderTile = (node: Node, index: number): void => {
        const state = this.state;
        const slot = state?.slots[index];
        if (!state || !slot) return;
        node.getComponent(StaminaHarvestTile).render(slot, state.amount);
    };

    private readonly onTileClick = (_node: Node, index: number): void => {
        const state = this.state;
        const slot = state?.slots[index];
        if (!state || state.pending || !slot || slot.id === null) return;
        EventMgr.instance.emit(StaminaHarvestEvent.Claim, slot.id);
    };

    private onClaimAll(): void {
        EventMgr.instance.emit(StaminaHarvestEvent.Claim, null);
    }
}
