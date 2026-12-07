import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { TowerEvent, TowerIntent, type TowerIntentEvent } from './TowerEvents';
import type { TowerViewState } from './TowerModel';

const { ccclass, property } = _decorator;

type TowerOccupant = TowerViewState['slots'][number];

/** 防御塔上阵位（Slot1~2）：空位/占位显示与点击。 */
@ccclass('TowerSlot')
export class TowerSlot extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) image: Sprite = null!;
    @property(Label) label: Label = null!;

    private index = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(occupant: TowerOccupant, index: number, pending: boolean, canDeploy: boolean, frame: SpriteFrame | null): void {
        this.index = index;
        this.button.interactable = !pending && (!!occupant || canDeploy);
        this.image.spriteFrame = frame;
        this.label.string = occupant ? occupant.name : '空位';
    }

    private onClick(): void {
        const intent: TowerIntentEvent = { kind: TowerIntent.Slot, index: this.index };
        EventMgr.instance.emit(TowerEvent.Intent, intent);
    }
}
