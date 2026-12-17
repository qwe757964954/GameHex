import { _decorator, Button, Color, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TreasureEvent, TreasureIntent, type TreasureIntentEvent } from './TreasureEvents';
import type { ITreasureCard } from './TreasureModel';

const { ccclass, property } = _decorator;
const LOCKED_ICON = Object.freeze(new Color(112, 108, 110));
const LOCKED_BACKGROUND = Object.freeze(new Color(142, 128, 124));

@ccclass('TreasureCell')
export class TreasureCell extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) background: Sprite = null!;
    @property(SpriteFrame) redCard: SpriteFrame = null!;
    @property(SpriteFrame) goldCard: SpriteFrame = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Sprite) progressBar: Sprite = null!;
    @property(SpriteFrame) barOwned: SpriteFrame = null!;
    @property(SpriteFrame) barLocked: SpriteFrame = null!;
    @property(Label) progressText: Label = null!;
    @property(Node) lock: Node = null!;
    private id = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onSelect, this);
    }

    render(card: ITreasureCard, frame: SpriteFrame | null): void {
        const owned = card.star > 0;
        this.id = card.definition.id;
        this.title.string = card.definition.advisorName;
        this.progressBar.spriteFrame = owned ? this.barOwned : this.barLocked;
        this.progressText.string = owned ? '1/1' : '0/1';
        this.lock.active = !owned;
        this.icon.spriteFrame = frame;
        this.icon.color = owned ? Color.WHITE : LOCKED_ICON;
        this.background.spriteFrame = card.definition.quality >= 6 ? this.redCard : this.goldCard;
        this.background.color = owned ? Color.WHITE : LOCKED_BACKGROUND;
    }

    private onSelect(): void {
        const intent: TreasureIntentEvent = { kind: TreasureIntent.Select, id: this.id };
        EventMgr.instance.emit(TreasureEvent.Intent, intent);
    }
}
