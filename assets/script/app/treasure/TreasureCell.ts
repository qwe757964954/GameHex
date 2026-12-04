import { _decorator, Button, Color, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TreasureEvent, type TreasureIntent } from './TreasureEvents';
import type { ITreasureCard } from './TreasureModel';

const { ccclass, property } = _decorator;
const LOCKED_ICON = Object.freeze(new Color(105, 96, 88));
const LOCKED_BACKGROUND = Object.freeze(new Color(158, 140, 121));

@ccclass('TreasureCell')
export class TreasureCell extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) background: Sprite = null!;
    @property(SpriteFrame) redCard: SpriteFrame = null!;
    @property(SpriteFrame) goldCard: SpriteFrame = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Label) level: Label = null!;
    @property(Label) stars: Label = null!;
    @property(Node) lock: Node = null!;
    private id = 0;
    private source: object | null = null;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onSelect, this);
    }

    render(card: ITreasureCard, frame: SpriteFrame | null, source: object): void {
        this.id = card.definition.id;
        this.source = source;
        this.title.string = card.definition.advisorName;
        this.level.string = card.star ? `Lv.${card.level}` : '';
        const star = Math.min(5, card.star);
        this.stars.string = star ? '★'.repeat(star) + '☆'.repeat(5 - star) : '';
        this.lock.active = !card.star;
        this.icon.spriteFrame = frame;
        this.icon.color = card.star ? Color.WHITE : LOCKED_ICON;
        this.background.spriteFrame = card.definition.quality >= 6 ? this.redCard : this.goldCard;
        this.background.color = card.star ? Color.WHITE : LOCKED_BACKGROUND;
    }

    private onSelect(): void {
        const intent: TreasureIntent = { kind: 'select', id: this.id };
        EventMgr.instance.emit(TreasureEvent.Intent, intent, this.source);
    }
}
