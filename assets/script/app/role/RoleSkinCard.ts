
import { _decorator, Button, Color, Component, Label, RichText, Sprite, UITransform } from 'cc';
import type { SpriteFrame } from 'cc';
import type { RoleSkinCardState } from './RoleSkinModel';

const { ccclass, property } = _decorator;
const LOCKED = new Color(144, 139, 130);
const THUMBNAIL_WIDTH = 158;
const THUMBNAIL_HEIGHT = 134;

export function starsMarkup(star: number): string {
    return `<color=#EBA629>${'★'.repeat(star)}</color><color=#7E6950>${'★'.repeat(5 - star)}</color>`;
}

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
    @property(RichText) stars: RichText = null!;
    @property(Label) status: Label = null!;
    @property(Sprite) frame: Sprite = null!;
    @property(Sprite) selectedFrame: Sprite = null!;

    private skinId = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onPick, this);
    }

    render(card: RoleSkinCardState, image: SpriteFrame, selected: boolean, pending: boolean): void {
        this.skinId = card.id;
        this.title.string = card.name;
        this.status.string = skinStatus(card);
        this.stars.string = card.isDefault ? '' : starsMarkup(card.star);
        this.picture.spriteFrame = image;
        const size = image.originalSize;
        this.pictureTransform.setContentSize(size);
        const scale = Math.min(THUMBNAIL_WIDTH / size.width, THUMBNAIL_HEIGHT / size.height);
        this.picture.node.setScale(scale, scale, 1);
        this.picture.color = card.isDefault || card.star > 0 ? Color.WHITE : LOCKED;
        this.frame.node.active = !selected;
        this.selectedFrame.node.active = selected;
        this.button.interactable = !pending && !selected;
    }

    private onPick(): void {
        this.node.parent.emit(RoleSkinCard.Picked, this.skinId);
    }
}
