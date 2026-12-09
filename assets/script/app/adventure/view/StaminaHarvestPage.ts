import { _decorator, Button, instantiate, Label, Node, ScrollView, Sprite } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { STAMINA_HARVEST_TEXT, StaminaHarvestEvent } from '../application/StaminaHarvestEvents';
import { formatHarvestCountdown, type IStaminaHarvestState } from '../model/StaminaHarvest';

const { ccclass, property } = _decorator;

interface IHarvestTile {
    readonly node: Node;
    readonly button: Button;
    readonly frame: Sprite;
    readonly icon: Sprite;
    readonly hour: Label;
    readonly amount: Label;
    readonly countdown: Label;
}

@ccclass('StaminaHarvestPage')
export class StaminaHarvestPage extends PopupBase {
    static prefabPath = 'ui/adventure/StaminaHarvest';

    @property(Button) closeButton: Button = null!;
    @property(Button) claimAllButton: Button = null!;
    @property(Label) claimAllLabel: Label = null!;
    @property(Label) inventory: Label = null!;
    @property(Label) summary: Label = null!;
    @property(ScrollView) scroll: ScrollView = null!;
    @property(Node) tileTemplate: Node = null!;

    private readonly tiles: IHarvestTile[] = [];
    private readonly batchIds = new Map<Button, string>();

    protected onInit(): void {
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.claimAllButton.node.on(Button.EventType.CLICK, this.onClaimAll, this);
        this.claimAllButton.interactable = false;
        this.summary.string = STAMINA_HARVEST_TEXT.loading;
    }

    render(state: IStaminaHarvestState | null): void {
        const text = STAMINA_HARVEST_TEXT;
        this.inventory.string = state ? `${state.readyCount}/${state.capacity}` : '';
        this.summary.string = state ? `${text.readyAmount} ${state.readyCount * state.amount}` : text.loadFailed;
        this.claimAllButton.interactable = !!state && state.readyCount > 0 && !state.pending;
        this.claimAllButton.getComponent(Sprite).grayscale = !this.claimAllButton.interactable;
        this.claimAllLabel.string = state?.pending ? text.claiming : text.claimAll;
        this.batchIds.clear();
        const slotCount = state?.slots.length ?? 0;
        while (this.tiles.length < slotCount) this.addTile();
        for (let i = 0; i < this.tiles.length; i++) {
            const tile = this.tiles[i];
            const slot = state?.slots[i];
            tile.node.active = !!slot;
            if (!slot) continue;
            const ready = slot.id !== null;
            tile.hour.string = `${slot.hour}${text.harvest}`;
            tile.amount.string = String(state.amount);
            tile.countdown.string = `${formatHarvestCountdown(slot.remainingMs)}${ready ? text.untilExpired : text.untilReady}`;
            tile.frame.grayscale = !ready;
            tile.icon.grayscale = !ready;
            tile.button.interactable = ready && !state.pending;
            if (ready) this.batchIds.set(tile.button, slot.id);
        }
    }

    private addTile(): void {
        const node = instantiate(this.tileTemplate);
        const button = node.getComponent(Button);
        const frame = node.getChildByName('Frame');
        button.node.on(Button.EventType.CLICK, this.onClaimBatch, this);
        this.tiles.push({
            node, button, frame: frame.getComponent(Sprite),
            icon: frame.getChildByName('Icon').getComponent(Sprite),
            amount: frame.getChildByName('Amount').getComponent(Label),
            hour: node.getChildByName('Hour').getComponent(Label),
            countdown: node.getChildByName('Countdown').getComponent(Label),
        });
        this.scroll.content.addChild(node);
    }

    private onClaimBatch(button: Button): void {
        const id = this.batchIds.get(button);
        if (id !== undefined) EventMgr.instance.emit(StaminaHarvestEvent.Claim, id, this);
    }

    private onClaimAll(): void {
        EventMgr.instance.emit(StaminaHarvestEvent.Claim, null, this);
    }
}
