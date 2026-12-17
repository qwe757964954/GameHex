import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';
import type { TowerViewState } from './TowerModel';

const { ccclass, property } = _decorator;

type TowerCardData = TowerViewState['cards'][number];

/** 防御塔卡（TowerCard1~4）：品质框、塔图、等级徽章、碎片进度、出战中、锁定与选中框。 */
@ccclass('TowerCard')
export class TowerCard extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) frame: Sprite = null!;
    @property(Sprite) image: Sprite = null!;
    @property(Label) level: Label = null!;
    @property(Sprite) progress: Sprite = null!;
    @property(Label) progressText: Label = null!;
    @property(Node) selected: Node = null!;
    @property(Node) lock: Node = null!;
    @property(Node) dim: Node = null!;
    @property(Node) onField: Node = null!;

    private index = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(card: TowerCardData, index: number, selected: boolean, pending: boolean,
        frame: SpriteFrame | null, qualityFrame: SpriteFrame | null): void {
        this.index = index;
        this.button.interactable = !pending;
        this.frame.spriteFrame = qualityFrame;
        this.image.spriteFrame = frame;
        this.level.string = String(card.level);
        const target = card.level ? (card.gradeCost ?? 0) : card.activationCost;
        this.progress.fillRange = target > 0 ? Math.min(1, card.pieces / target) : 1;
        this.progressText.string = target > 0 ? `${card.pieces}/${target}` : '已满星';
        this.selected.active = selected;
        this.lock.active = !card.level;
        this.dim.active = !card.level;
        this.onField.active = card.slot > 0;
    }

    private onClick(): void {
        const intent: TowerIntentEvent = { kind: TowerIntent.Select, index: this.index };
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}