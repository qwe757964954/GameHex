import { _decorator, CCInteger, Component, Label, Node, Sprite, SpriteFrame, UIOpacity } from 'cc';
import { RedDot } from '../common/RedDot';
import { SevenDayDay } from './SevenDayTypes';

const { ccclass, property } = _decorator;

@ccclass('SevenDayDayTab')
export class SevenDayDayTab extends Component {
    @property({ type: CCInteger, tooltip: '第几天（1..7）：本按钮的身份，按天配好，别靠节点顺序' })
    day: SevenDayDay = SevenDayDay.Day1;

    @property({ type: Label, tooltip: 'DayLabel：天数文案（第N天）' })
    dayLabel: Label = null!;

    @property({ type: Sprite, tooltip: '背景：本节点上的 cc.Sprite（两态换图）' })
    background: Sprite = null!;

    @property({ type: RedDot, tooltip: 'RedDot：有可领取任务时的红点（默认隐藏）' })
    redDot: RedDot = null!;

    @property({ type: Node, tooltip: 'SelectGlow：选中时的旋转光效（默认隐藏）' })
    selectGlow: Node = null!;

    @property({ type: SpriteFrame, tooltip: '已解锁的底板（`sd_day_on`，亮黄）' })
    unlockedFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '未解锁的底板（`sd_day_off`，暗灰）' })
    lockedFrame: SpriteFrame = null!;

    private static readonly SELECTED_SCALE = 1.12;
    private opacityComp: UIOpacity = null!;

    protected onLoad(): void {
        this.opacityComp = this.node.getComponent(UIOpacity);
    }

    render(label: string, unlocked: boolean, selected: boolean, hasRedDot: boolean): void {
        this.dayLabel.string = label;
        this.background.spriteFrame = unlocked ? this.unlockedFrame : this.lockedFrame;
        this.redDot.setRedDot(hasRedDot);
        this.selectGlow.active = selected;
        const scale = selected ? SevenDayDayTab.SELECTED_SCALE : 1;
        this.node.setScale(scale, scale, 1);
        this.opacityComp.opacity = unlocked ? 255 : 200;
    }

    hide(): void {
        this.node.active = false;
    }
}
