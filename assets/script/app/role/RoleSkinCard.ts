
import { _decorator, Button, Color, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import type { RoleSkinCardState } from './RoleSkinModel';

const { ccclass, property } = _decorator;
const LOCKED = new Color(144, 139, 130);
const STATUS_EQUIPPED = new Color(255, 255, 255);
const STATUS_OWNED = new Color(255, 248, 232);
const STATUS_LOCKED = new Color(75, 67, 59);
const STATUS_OUTLINE_EQUIPPED = new Color(30, 84, 20);
const STATUS_OUTLINE_OWNED = new Color(110, 68, 16);
const THUMBNAIL_WIDTH = 148;
const THUMBNAIL_HEIGHT = 104;
const STATUS_ICON_OFFSET_X = 12;

export function skinStatus(card: RoleSkinCardState): string {
    return card.equipped ? '使用中' : card.isDefault || card.star > 0 ? '已拥有' : '未解锁';
}

@ccclass('RoleSkinCard')
export class RoleSkinCard extends Component {
    static readonly Picked = 'role-skin-card-picked';

    @property(Button) button: Button = null!;
    @property(Sprite) picture: Sprite = null!;
    @property(UITransform) pictureTransform: UITransform = null!;
    @property(Label) title: Label = null!;
    @property(Node) stars: Node = null!;
    @property([Sprite]) starSprites: Sprite[] = [];
    @property([SpriteFrame]) starFrames: SpriteFrame[] = [];
    @property(Label) status: Label = null!;
    @property(Sprite) frame: Sprite = null!;
    @property(Sprite) selectedFrame: Sprite = null!;
    @property(Node) equippedRibbon: Node = null!;
    @property(Sprite) statusBadge: Sprite = null!;
    @property([SpriteFrame]) statusFrames: SpriteFrame[] = [];

    private skinId = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onPick, this);
    }

    render(card: RoleSkinCardState, image: SpriteFrame, selected: boolean, pending: boolean): void {
        const owned = card.isDefault || card.star > 0;
        this.skinId = card.id;
        this.title.string = card.name;
        this.status.string = skinStatus(card);
        this.stars.active = !card.isDefault;
        for (let i = 0; i < this.starSprites.length; i += 1) {
            this.starSprites[i].spriteFrame = this.starFrames[i < card.star ? 0 : 1] ?? null;
        }
        this.picture.spriteFrame = image;
        const size = image.originalSize;
        this.pictureTransform.setContentSize(size);
        const scale = Math.min(THUMBNAIL_WIDTH / size.width, THUMBNAIL_HEIGHT / size.height);
        this.picture.node.setScale(scale, scale, 1);
        this.picture.color = owned ? Color.WHITE : LOCKED;
        this.frame.node.active = !selected;
        this.selectedFrame.node.active = selected;
        this.equippedRibbon.active = card.equipped;
        this.statusBadge.spriteFrame = this.statusFrames[card.equipped ? 0 : owned ? 1 : 2] ?? null;
        this.status.color = card.equipped ? STATUS_EQUIPPED : owned ? STATUS_OWNED : STATUS_LOCKED;
        this.status.enableOutline = card.equipped || owned;
        if (card.equipped) {
            this.status.outlineColor = STATUS_OUTLINE_EQUIPPED;
            this.status.outlineWidth = 1.5;
        } else if (owned) {
            this.status.outlineColor = STATUS_OUTLINE_OWNED;
            this.status.outlineWidth = 1.5;
        }
        this.status.node.setPosition(card.equipped || !owned ? STATUS_ICON_OFFSET_X : 0, this.status.node.position.y, 0);
        this.button.interactable = !pending && !selected;
    }

    private onPick(): void {
        this.node.parent.emit(RoleSkinCard.Picked, this.skinId);
    }
}
