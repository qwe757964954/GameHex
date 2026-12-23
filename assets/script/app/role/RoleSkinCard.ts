import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import type { RoleSkinCardState } from './RoleSkinModel';
import { ROLE_SKIN_THEME_COLORS } from './RoleTheme';

const { ccclass, property } = _decorator;
const THUMBNAIL_WIDTH = 150;
const THUMBNAIL_HEIGHT = 150;
const STATUS_TEXT_SHIFTED_X = 15;

@ccclass('RoleSkinCard')
export class RoleSkinCard extends Component {
    static readonly Picked = 'role-skin-card-picked';

    @property(Button) button: Button = null!;
    @property(Sprite) frame: Sprite = null!;
    @property([SpriteFrame]) cardFrames: SpriteFrame[] = [];
    @property(Label) title: Label = null!;
    @property(Node) stars: Node = null!;
    @property([Sprite]) starSprites: Sprite[] = [];
    @property([SpriteFrame]) starFrames: SpriteFrame[] = [];
    @property(Sprite) picture: Sprite = null!;
    @property(UITransform) pictureTransform: UITransform = null!;
    @property(Node) lockIcon: Node = null!;
    @property(Node) statusGroup: Node = null!;
    @property(Node) checkIcon: Node = null!;
    @property(Label) status: Label = null!;
    @property(Label) progress: Label = null!;
    @property(Sprite) selectedFrame: Sprite = null!;

    private skinId = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onPick, this);
    }

    render(card: RoleSkinCardState, image: SpriteFrame, selected: boolean, pending: boolean): void {
        const theme = ROLE_SKIN_THEME_COLORS;
        this.skinId = card.id;
        this.frame.spriteFrame = this.cardFrames[card.rarity] ?? null;
        this.title.string = card.name;
        this.stars.active = !card.isDefault;
        for (let i = 0; i < this.starSprites.length; i += 1) {
            this.starSprites[i].spriteFrame = this.starFrames[i < card.star ? 0 : 1] ?? null;
        }
        this.picture.spriteFrame = image;
        const size = image.originalSize;
        this.pictureTransform.setContentSize(size);
        const scale = Math.min(THUMBNAIL_WIDTH / size.width, THUMBNAIL_HEIGHT / size.height);
        this.picture.node.setScale(scale, scale, 1);
        this.lockIcon.active = !card.owned;
        this.statusGroup.active = card.owned;
        this.progress.node.active = !card.owned;
        this.checkIcon.active = card.equipped;
        this.status.string = card.equipped ? '使用中' : '已拥有';
        this.status.color = card.equipped ? theme.cardEquipped : theme.cardOwned;
        this.status.node.setPosition(card.equipped ? STATUS_TEXT_SHIFTED_X : 0, this.status.node.position.y, 0);
        this.progress.string = card.progress;
        this.progress.color = theme.cardProgress;
        this.selectedFrame.node.active = selected;
        this.button.interactable = !pending && !selected;
    }

    private onPick(): void {
        this.node.parent.emit(RoleSkinCard.Picked, this.skinId);
    }
}