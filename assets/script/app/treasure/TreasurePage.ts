import { _decorator, Button, Label, Node, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { TreasureCatalogView } from './TreasureCatalogView';
import { TreasureDetailView } from './TreasureDetailView';
import { TreasureEvent, TreasureIntent, type ITreasureViewState, type TreasureIntentEvent } from './TreasureEvents';

const { ccclass, property } = _decorator;

@ccclass('TreasurePage')
export class TreasurePage extends PopupBase {
    static prefabPath = 'ui/Treasure/TreasurePage';

    @property(Node) catalog: Node = null!;
    @property(TreasureCatalogView) catalogView: TreasureCatalogView = null!;
    @property(Node) detail: Node = null!;
    @property(TreasureDetailView) detailView: TreasureDetailView = null!;
    @property(Label) message: Label = null!;
    @property(Button) retry: Button = null!;
    @property(Button) back: Button = null!;

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.onBack, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
    }

    render(state: ITreasureViewState, icons: ReadonlyMap<string, SpriteFrame>): void {
        this.catalog.active = !state.detail;
        this.detail.active = !!state.detail;
        this.message.string = state.error;
        this.message.node.active = !!this.message.string;
        this.retry.node.active = !!state.error;
        this.back.interactable = !state.pending;
        if (this.catalog.active) this.catalogView.render(state.cards, icons);
        if (state.detail) this.detailView.render(state, state.detail, icons);
    }

    private onBack(): void {
        this.emit({ kind: TreasureIntent.Back });
    }

    private onRetry(): void {
        this.emit({ kind: TreasureIntent.Retry });
    }

    private emit(intent: TreasureIntentEvent): void {
        EventMgr.instance.emit(TreasureEvent.Intent, intent);
    }
}
