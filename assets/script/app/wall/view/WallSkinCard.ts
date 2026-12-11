import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { WallEvent, WallIntent, type WallIntentEvent } from '../WallEvents';
import type { WallViewState } from '../model/WallModel';
import {
    WALL_SKIN_OUTLINE_EQUIPPED,
    WALL_SKIN_OUTLINE_OWNED,
    WALL_SKIN_STATUS_EQUIPPED,
    WALL_SKIN_STATUS_LOCKED,
    WALL_SKIN_STATUS_OWNED,
} from './WallTheme';

const { ccclass, property } = _decorator;
const STATUS_ICON_OFFSET_X = 12;

type WallSkin = WallViewState['cards'][number];

/** 城墙皮肤卡（Skin0~2）：立绘、名称、星级图标、状态角标/胶囊和选中框。 */
@ccclass('WallSkinCard')
export class WallSkinCard extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) picture: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Node) stars: Node = null!;
    @property([Sprite]) starSprites: Sprite[] = [];
    @property([SpriteFrame]) starFrames: SpriteFrame[] = [];
    @property(Label) status: Label = null!;
    @property(Node) selected: Node = null!;
    @property(Node) equippedRibbon: Node = null!;
    @property(Sprite) statusBadge: Sprite = null!;
    @property([SpriteFrame]) statusFrames: SpriteFrame[] = [];

    private type = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(card: WallSkin, selected: boolean, pending: boolean, frame: SpriteFrame | null): void {
        this.type = card.type;
        this.button.interactable = !pending;
        this.title.string = card.name;
        this.stars.active = card.type !== 0;
        for (let i = 0; i < this.starSprites.length; i += 1) {
            this.starSprites[i].spriteFrame = this.starFrames[i < card.star ? 0 : 1] ?? null;
        }
        this.status.string = card.status;
        this.picture.spriteFrame = frame;
        this.selected.active = selected;
        this.equippedRibbon.active = card.equipped;
        this.statusBadge.spriteFrame = this.statusFrames[card.equipped ? 0 : card.owned ? 1 : 2] ?? null;
        this.status.color = card.equipped
            ? WALL_SKIN_STATUS_EQUIPPED
            : card.owned ? WALL_SKIN_STATUS_OWNED : WALL_SKIN_STATUS_LOCKED;
        this.status.enableOutline = card.equipped || card.owned;
        if (card.equipped) {
            this.status.outlineColor = WALL_SKIN_OUTLINE_EQUIPPED;
            this.status.outlineWidth = 1.5;
        } else if (card.owned) {
            this.status.outlineColor = WALL_SKIN_OUTLINE_OWNED;
            this.status.outlineWidth = 1.5;
        }
        this.status.node.setPosition(card.equipped || !card.owned ? STATUS_ICON_OFFSET_X : 0, this.status.node.position.y, 0);
    }

    private onClick(): void {
        const intent: WallIntentEvent = { kind: WallIntent.Preview, id: this.type };
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
