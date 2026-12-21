import { _decorator, Component, Label, Sprite, UITransform } from 'cc';
import { BIGMAP_SKIN_COLORS } from './BigMapSkin';

const { ccclass, property } = _decorator;

const NAME_OUTLINE_WIDTH = 2;

@ccclass('BigMapBasePlot')
export class BigMapBasePlot extends Component {
    @property(Sprite) glow: Sprite = null!;

    @property(Sprite) progressRing: Sprite = null!;
    @property(Sprite) progressFill: Sprite | null = null;
    @property(Sprite) icon: Sprite = null!;
    @property(Sprite) badge: Sprite = null!;
    @property(UITransform) badgeTransform: UITransform = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) status: Label = null!;
    @property(Sprite) resource: Sprite = null!;

    protected onLoad(): void {
        const iconIndex = this.icon.node.getSiblingIndex();
        if (this.glow.node.getSiblingIndex() > iconIndex) this.glow.node.setSiblingIndex(iconIndex);
        const ringIndex = this.icon.node.getSiblingIndex() + 1;
        if (this.progressRing.node.getSiblingIndex() !== ringIndex) this.progressRing.node.setSiblingIndex(ringIndex);

        this.nameLabel.enableOutline = true;
        this.nameLabel.outlineWidth = NAME_OUTLINE_WIDTH;
        this.nameLabel.outlineColor = BIGMAP_SKIN_COLORS.nameOutline;
    }
}
