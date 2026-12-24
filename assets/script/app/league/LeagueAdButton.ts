import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';

const { ccclass, property } = _decorator;

/** 联盟捐赠操作按钮（免费广告 / 钻石捐赠共用）：文案 + 可选货币图标 + 红点。 */
@ccclass('LeagueAdButton')
export class LeagueAdButton extends Component {
    @property({ type: Label, tooltip: 'LblFree / LblCost：按钮文案' })
    label: Label = null!;

    @property({ type: Sprite, tooltip: 'IconDiamond：货币图标（仅钻石捐赠按钮绑定）' })
    costIcon: Sprite | null = null;

    @property({ type: Node, tooltip: 'RedDot：红点（免费按钮=广告剩余次数>0；钻石按钮恒隐藏）' })
    redDot: Node = null!;

    setLabel(text: string): void {
        this.label.string = text;
    }

    setCost(cost: number): void {
        this.label.string = Number.isFinite(cost) ? String(Math.trunc(cost)) : '0';
    }

    setCostIcon(frame: SpriteFrame | null): void {
        if (!frame || !this.costIcon) return;
        this.costIcon.spriteFrame = frame;
    }

    setRedDot(visible: boolean): void {
        const rd = this.redDot.getComponent(RedDot);
        if (rd) rd.setRedDot(visible ? 1 : 0);
        else this.redDot.active = !!visible;
    }
}