import { _decorator, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import type { IZCBarracksSkillInfo } from '../model/ZCBarracksInfo';
import { ZC_BARRACKS_SKILL_ITEM_COLORS } from './ZCTheme';

const { ccclass, property } = _decorator;

const ICON_FRAME_SCALE = 0.93;

@ccclass('ZCBarracksSkillItemView')
export class ZCBarracksSkillItemView extends Component {
    @property(Sprite) goldSprite: Sprite = null!;
    @property(Node) emptyNode: Node = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Node) lockNode: Node = null!;

    @property(Node) passiveNode: Node = null!;

    private iconSprite: Sprite | null = null;

    render(skill: IZCBarracksSkillInfo | undefined, icon: SpriteFrame | null = null): void {
        const empty = !skill || skill.empty;
        const locked = !empty && !skill.unlocked;
        this.node.active = true;
        this.goldSprite.enabled = !empty && skill.unlocked;
        this.emptyNode.active = empty || locked;

        this.nameLabel.node.active = false;
        this.renderIcon(skill, icon, locked);
        if (empty) {
            this.lockNode.active = false;
            this.passiveNode.active = false;
            return;
        }
        this.lockNode.active = locked;
        this.passiveNode.active = skill.passive && skill.unlocked;
    }

    private renderIcon(skill: IZCBarracksSkillInfo | undefined, icon: SpriteFrame | null, locked: boolean): void {
        if (!skill || skill.empty || !icon) {
            if (this.iconSprite) this.iconSprite.node.active = false;
            return;
        }
        const sprite = this.ensureIconSprite();
        sprite.node.active = true;
        sprite.spriteFrame = icon;
        sprite.color = locked ? ZC_BARRACKS_SKILL_ITEM_COLORS.locked : ZC_BARRACKS_SKILL_ITEM_COLORS.unlocked;
    }

    private ensureIconSprite(): Sprite {
        if (this.iconSprite?.isValid) return this.iconSprite;
        const host = this.node;
        const hostTransform = host.getComponent(UITransform);
        const node = new Node('SkillIcon');
        node.layer = host.layer;
        node.addComponent(UITransform).setContentSize(
            Math.round(hostTransform.contentSize.width * ICON_FRAME_SCALE),
            Math.round(hostTransform.contentSize.height * ICON_FRAME_SCALE),
        );
        const sprite = node.addComponent(Sprite);

        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        host.addChild(node);
        node.setSiblingIndex(1);
        this.iconSprite = sprite;
        return sprite;
    }
}
