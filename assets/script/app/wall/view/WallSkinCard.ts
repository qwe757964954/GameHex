import { _decorator, Button, Component, Label, Node, RichText, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { WallEvent, WallIntent, type WallIntentEvent } from '../WallEvents';
import type { WallViewState } from '../model/WallModel';
import { formatWallStars } from './WallPresentation';

const { ccclass, property } = _decorator;

type WallSkin = WallViewState['cards'][number];

/** 城墙皮肤卡（Skin0~2）：立绘、名称、星级、状态和选中框。 */
@ccclass('WallSkinCard')
export class WallSkinCard extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) picture: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(RichText) stars: RichText = null!;
    @property(Label) status: Label = null!;
    @property(Node) selected: Node = null!;

    private type = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(card: WallSkin, selected: boolean, pending: boolean, frame: SpriteFrame | null): void {
        this.type = card.type;
        this.button.interactable = !pending;
        this.title.string = card.name;
        this.stars.string = card.type ? formatWallStars(card.star) : '';
        this.status.string = card.status;
        this.picture.spriteFrame = frame;
        this.selected.active = selected;
    }

    private onClick(): void {
        const intent: WallIntentEvent = { kind: WallIntent.Preview, id: this.type };
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
