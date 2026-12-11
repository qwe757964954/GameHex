import { _decorator, Component, Label, Node, Sprite, type SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { ROLE_THEME_COLORS } from './RoleTheme';
import type { IMilitiaTalentCell } from './MilitiaTypes';
import { MilitiaTalentState } from './MilitiaTypes';

const { ccclass, property } = _decorator;

@ccclass('MilitiaTalentItem')
export class MilitiaTalentItem extends Component {
    @property({ type: Sprite, tooltip: 'NodeIcon/Frame：节点底图' })
    private frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'NodeIcon/Icon：天赋图标' })
    private icon: Sprite = null!;

    @property(Node)
    private branch: Node = null!;

    @property(Sprite)
    private branchFrame: Sprite = null!;

    @property(Sprite)
    private branchIcon: Sprite = null!;

    @property(Node)
    private mainHighlight: Node = null!;

    @property(Node)
    private branchHighlight: Node = null!;

    @property(Node)
    private mainRim: Node = null!;

    @property(Node)
    private branchRim: Node = null!;

    @property(Node)
    private lock: Node = null!;

    @property(Label)
    private levelLabel: Label = null!;

    @property(Node)
    private plate: Node = null!;

    @property(Label)
    private nameLabel: Label = null!;

    @property(Label)
    private descLabel: Label = null!;

    @property({ type: RedDot, tooltip: 'RedDot：红点（只给「下一级」显示，工程通用红点）' })
    redDot: RedDot = null!;

    /**
     * `BarFg`：节点之间的链条**前景**（`tf_bar_fg_3gong`）。
     *
     * 底图 `BarBg`（`tf_bar01_bg`）每格都有，前景在老端是 `gearDisplay controller="状态" pages="1,2"`
     * ⇒ **未解锁态不显示**（链条没点亮）。这里是同一条规则的直译。
     */
    @property({ type: Node, tooltip: 'BarFg：链条前景（未解锁态隐藏）' })
    barForeground: Node = null!;

    @property(Node)
    private upperRail: Node = null!;

    /**
     * 铺一格（**全部无条件写** —— 规则 82：比新旧会被 prefab 默认值短路）。
     *
     * @param cell      该格的判定结果（`MilitiaTable`，零 cc）
     * @param iconFrame 天赋图标（`null` = 缺图留白）
     * @param redDot    红点数（0 = 不显示）
     */
    render(
        cell: IMilitiaTalentCell,
        iconFrame: SpriteFrame | null,
        redDot: number,
        selected: boolean,
    ): void {
        const locked = cell.state === MilitiaTalentState.Locked;
        const color = ROLE_THEME_COLORS.talentNode[cell.state];
        this.frame.color = color;
        this.icon.spriteFrame = iconFrame;
        this.icon.grayscale = locked;
        const isMilestone = cell.state === MilitiaTalentState.Current || cell.isNext;
        const showBranch = cell.hasEffect && (isMilestone || selected);
        this.branch.active = showBranch;
        this.branchFrame.color = color;
        this.branchIcon.spriteFrame = iconFrame;
        this.branchIcon.grayscale = locked;
        this.mainHighlight.active = selected && !showBranch;
        this.branchHighlight.active = selected && showBranch;
        this.mainRim.active = !locked;
        this.branchRim.active = !locked;
        this.lock.active = locked;
        this.levelLabel.node.parent.active = isMilestone || selected;
        this.levelLabel.string = `${cell.level}级`;

        const showCallout = cell.hasEffect && !selected && !showBranch;
        this.plate.active = showCallout;
        this.nameLabel.node.active = showCallout;
        this.descLabel.node.active = showCallout;
        this.nameLabel.string = cell.effectName;
        this.descLabel.string = cell.effectDesc;

        this.redDot.setRedDot(redDot > 0);
        // 链条前景：未解锁不点亮（老端 gearDisplay 状态=1,2）。
        this.barForeground.active = cell.state !== MilitiaTalentState.Locked;
        this.upperRail.active = cell.state === MilitiaTalentState.Unlocked;
    }
}
