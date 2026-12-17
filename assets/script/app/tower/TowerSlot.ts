import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';
import type { TowerViewState } from './TowerModel';
import { towerFormationQualityColor } from './TowerTheme';

const { ccclass, property } = _decorator;

type TowerOccupant = TowerViewState['slots'][number];

/** 防御塔编队上阵位：圆台、已上阵塔身/名称/品质/下阵按钮，空位显示悬浮加号。 */
@ccclass('TowerSlot')
export class TowerSlot extends Component {
    @property(Button) button: Button = null!;
    @property(Button) removeButton: Button = null!;
    @property(Sprite) image: Sprite = null!;
    @property(Label) label: Label = null!;
    @property(Label) quality: Label = null!;
    @property(Node) occupied: Node = null!;
    @property(Node) empty: Node = null!;

    private index = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
        this.removeButton.node.on(Button.EventType.CLICK, this.onRemove, this);
    }

    render(occupant: TowerOccupant, index: number, pending: boolean, frame: SpriteFrame | null): void {
        this.index = index;
        this.button.interactable = !pending && !occupant;
        this.removeButton.interactable = !pending && !!occupant;
        this.occupied.active = !!occupant;
        this.empty.active = !occupant;
        this.image.spriteFrame = frame;
        this.label.string = occupant?.name ?? '';
        this.quality.string = occupant?.qualityName ?? '';
        if (occupant) this.quality.color = towerFormationQualityColor(occupant.quality);
    }

    private onClick(): void {
        this.emitSlot();
    }

    private onRemove(): void {
        this.emitSlot();
    }

    private emitSlot(): void {
        const intent: TowerIntentEvent = { kind: TowerIntent.Slot, index: this.index };
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}
