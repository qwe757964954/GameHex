import { _decorator, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { RedDot } from '../common/RedDot';
import { ROLE_BAG_ICON_BOX, ROLE_BAG_ICON_FULL_BOX, type IRoleBagIconBox } from './RoleTypes';

const { ccclass, property } = _decorator;

export interface IRoleBagItemMarks {
    readonly selected: boolean;
    readonly equipped: boolean;
    /** 是否显示「装备中」文字横条（仅装备格；头像徽标仍由 equipped 控制）。 */
    readonly equippedTag?: boolean;
    readonly upMark: boolean;
    readonly redDot: boolean;
    readonly masked: boolean;
    readonly checked?: boolean;
}

@ccclass('RoleBagItem')
export class RoleBagItem extends Component {
    @property({ type: Node, tooltip: 'Frame：品质框节点（QualityFrame，其上挂 cc.Sprite）' })
    frame: Node = null!;

    @property({ type: Node, tooltip: 'Icon：物品图标节点（ItemFrame/Icon，其上挂 cc.Sprite）' })
    icon: Node = null!;

    @property({ type: Node, tooltip: 'Mask：同类属性灰罩节点（ItemFrame/Mask，挂 cc.Sprite）' })
    mask: Node = null!;

    private frameSprite: Sprite = null!;

    private iconSprite: Sprite = null!;

    private iconTransform: UITransform = null!;

    private inited = false;

    @property({ type: Label, tooltip: 'CountLabel：数量文字（宝石/道具，count>1 显示）' })
    countLabel: Label = null!;

    @property({ type: Label, tooltip: 'RankLabel：品阶文字（装备 {rank}GRADE_RANK，rank>0 显示）' })
    rankLabel: Label = null!;

    @property({ type: Node, tooltip: 'Selected：选中高亮节点' })
    selected: Node = null!;

    @property({ type: Node, tooltip: 'Equipped：已装备头像徽标（蓝湖效果稿格底左）' })
    equipped: Node = null!;

    @property({ type: Node, tooltip: 'EquippedTag：「装备中」文字横条（装备格已穿戴时显示）' })
    equippedTag: Node = null!;

    @property({ type: Node, tooltip: 'UpMark：更优装备箭头' })
    upMark: Node = null!;

    @property({ type: RedDot, tooltip: 'RedDot：红点组件（工程通用）' })
    redDot: RedDot = null!;

    private check: Node | null = null;

    private checkMark: Node | null = null;

    protected onLoad(): void {
        this.ensureInit();
    }

    private ensureInit(): void {
        if (this.inited) return;
        this.inited = true;
        this.frameSprite = this.frame.getComponent(Sprite);
        this.iconSprite = this.icon.getComponent(Sprite);
        this.iconTransform = this.icon.getComponent(UITransform);
        this.check = this.node.getChildByName('Check');
        this.checkMark = this.node.getChildByName('CheckMark');
    }

    render(
        frameFrame: SpriteFrame | null,
        iconFrame: SpriteFrame | null,
        marks: IRoleBagItemMarks,
        countText = '',
        rankText = '',
        iconBox: IRoleBagIconBox = ROLE_BAG_ICON_FULL_BOX,
    ): void {
        this.ensureInit();

        this.frameSprite.spriteFrame = frameFrame;

        this.iconSprite.spriteFrame = iconFrame;
        this.iconSprite.node.active = iconFrame != null;
        this.applyIconBox(iconBox);

        this.countLabel.string = countText;
        this.countLabel.node.active = countText !== '';
        this.rankLabel.string = rankText;
        this.rankLabel.node.active = rankText !== '';

        this.selected.active = marks.selected;
        this.equipped.active = marks.equipped;
        this.equippedTag.active = marks.equipped && marks.equippedTag === true;
        this.upMark.active = marks.upMark;
        this.redDot.setRedDot(marks.redDot);
        this.mask.active = marks.masked;
        const checked = marks.checked === true;
        if (this.check) this.check.active = checked;
        if (this.checkMark) this.checkMark.active = checked;
    }

    private applyIconBox(box: IRoleBagIconBox): void {
        this.iconTransform.setContentSize(box.width, box.height);
        this.icon.setPosition(
            (ROLE_BAG_ICON_BOX - box.width) / 2,
            (box.height - ROLE_BAG_ICON_BOX) / 2,
            0,
        );
    }
}
