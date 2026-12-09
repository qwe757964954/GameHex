import { _decorator, Color, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import type { IZCBarracksSkillInfo } from '../model/ZCBarracksInfo';

const { ccclass, property } = _decorator;

/**
 * 技能图标相对技能格底框的缩放（0.93 ⇒ 77×87 的格子里铺 72×81）。
 *
 * 图标本身是带六边形遮罩的透明图（`icons/skillArt`）。铺满会把金边盖掉，缩太小则底框里
 * 烘焙的占位图案（剑 + 三支箭头）留出明显残边 —— 0.93 是「金边还看得清、残边只剩边缘细丝」的那档。
 */
const ICON_FRAME_SCALE = 0.93;

/** 未解锁图标压暗色：保留原图的色相轮廓（设计稿是「看得见是什么技能，但明显没点亮」）。*/
const LOCKED_TINT = new Color(104, 116, 108, 255);
const UNLOCKED_TINT = new Color(255, 255, 255, 255);

/**
 * 兵营信息面板中的单个技能格视图（挂在 `Skill0..Skill3` 节点）。 
 * 交互由同节点 prefab 上的 `cc.Button`（NONE、target=null）提供，本组件只负责单格显示状态。
 */
@ccclass('ZCBarracksSkillItemView')
export class ZCBarracksSkillItemView extends Component {
    @property(Sprite) goldSprite: Sprite = null!;
    @property(Node) emptyNode: Node = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Node) lockNode: Node = null!;
    /** 「被动」蓝药丸标签（含底框与文案）。底框与文案同属这一层，显隐只看技能是否点亮。*/
    @property(Node) passiveNode: Node = null!;

    /** 技能图标层（prefab 里没有这一层：按格子在运行时挂一张，排在金色底框之上、锁之下）。*/
    private iconSprite: Sprite | null = null;

    render(skill: IZCBarracksSkillInfo | undefined, icon: SpriteFrame | null = null): void {
        const empty = !skill || skill.empty;
        const locked = !empty && !skill.unlocked;
        this.node.active = true;
        this.goldSprite.enabled = !empty && skill.unlocked;
        this.emptyNode.active = empty || locked;
        // 设计稿的技能格只有图标 + 「被动」标签；技能名放说明气泡标题，格子里不再叠字。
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

    /**
     * 铺技能图标：图由面板（`ZCGame` 装载首包 `icons/skillArt`）按格传进来，本组件不碰资源。
     *
     * 锁着的技能也照样铺（和卡牌详情一致：锁是盖在图上的），但整张图压暗到 `LOCKED_TINT`，
     * 让「有这个技能、还没点亮」在远处也能分辨；没图就整层收起 —— 底层金色格自己烘焙的剑
     * 不再当默认图，免得「没配图 = 看着像某个技能」。
     */
    private renderIcon(skill: IZCBarracksSkillInfo | undefined, icon: SpriteFrame | null, locked: boolean): void {
        if (!skill || skill.empty || !icon) {
            if (this.iconSprite) this.iconSprite.node.active = false;
            return;
        }
        const sprite = this.ensureIconSprite();
        sprite.node.active = true;
        sprite.spriteFrame = icon;
        sprite.color = locked ? LOCKED_TINT : UNLOCKED_TINT;
    }

    /**
     * 懒建图标节点：prefab 只有金色底框 / 空格底 / 锁 / 被动标签，图标是跟随数据走的，
     * 挂在 `Skill*` 节点下第 1 位 —— 压住底框内置的剑，又浮在空格底 `EmptyFrame` 之上
     * （未解锁时图标要压暗可见，被 75% 不透明的空格底盖住就白压了），锁与被动标签仍在它上面。
     */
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
        // 图尺寸按内容尺寸铺（六边形透明图不能走裁剪，否则框会跟着图的 alpha 缩）。
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        host.addChild(node);
        node.setSiblingIndex(1);
        this.iconSprite = sprite;
        return sprite;
    }
}
