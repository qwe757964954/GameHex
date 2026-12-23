import { _decorator, Component, Label, Node, Sprite, type SpriteFrame } from 'cc';
import { ROLE_THEME_COLORS } from './RoleTheme';
import type { IMilitiaTalentCell } from './MilitiaTypes';
import { MilitiaTalentState } from './MilitiaTypes';

const { ccclass, property } = _decorator;

const CURRENT_SCALE = 1.19;

@ccclass('MilitiaTalentItem')
export class MilitiaTalentItem extends Component {
    @property({ type: Sprite, tooltip: 'NodeIcon/Frame：节点底图' })
    private frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'NodeIcon/Icon：天赋图标' })
    private icon: Sprite = null!;

    @property(Node)
    private nodeIcon: Node = null!;

    @property(Node)
    private upgradeArrow: Node = null!;

    @property(Node)
    private plate: Node = null!;

    @property(Label)
    private nameLabel: Label = null!;

    @property(Label)
    private descLabel: Label = null!;

    render(
        cell: IMilitiaTalentCell,
        iconFrame: SpriteFrame | null,
        redDot: number,
        selected: boolean,
    ): void {
        const locked = cell.state === MilitiaTalentState.Locked;
        const tint = locked ? ROLE_THEME_COLORS.talentNode.locked : ROLE_THEME_COLORS.talentNode.unlocked;
        this.frame.color = tint;
        this.icon.spriteFrame = iconFrame;
        this.icon.color = tint;
        const scale = cell.state === MilitiaTalentState.Current ? CURRENT_SCALE : 1;
        this.nodeIcon.setScale(scale, scale, 1);
        this.upgradeArrow.active = redDot > 0;

        const showCallout = cell.hasEffect && !selected;
        this.plate.active = showCallout;
        this.nameLabel.node.active = showCallout;
        this.descLabel.node.active = showCallout;
        this.nameLabel.string = cell.effectName;
        this.descLabel.string = cell.effectDesc;
    }
}