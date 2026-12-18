import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { RedDot } from '../common/RedDot';

const { ccclass, property } = _decorator;
const TIER_LABEL_COLOR_ON = COMMON_THEME_COLORS.tabLabelOn;
const TIER_LABEL_COLOR_OFF = COMMON_THEME_COLORS.tabLabelOff;

@ccclass('FirstRechargeTierTab')
export class FirstRechargeTierTab extends Component {
    @property({ type: Sprite, tooltip: 'Background：档位底图（本节点上的 cc.Sprite）' })
    background: Sprite = null!;

    @property({ type: Label, tooltip: 'PriceLabel：价格文案，写成「¥11」' })
    priceLabel: Label = null!;

    @property({ type: RedDot, tooltip: 'RedDot：可领取红点（默认隐藏）' })
    redDot: RedDot = null!;

    @property({ type: SpriteFrame, tooltip: '选中态底板（主页同款 city/nav_sel）' })
    selectedFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '未选中态无单独底板' })
    normalFrame: SpriteFrame | null = null;

    render(priceText: string, selected: boolean, redDot: number): void {
        this.priceLabel.string = priceText;
        const frame = selected ? this.selectedFrame : this.normalFrame;
        this.background.spriteFrame = frame;
        this.priceLabel.color = selected ? TIER_LABEL_COLOR_ON : TIER_LABEL_COLOR_OFF;
        this.redDot.setRedDot(redDot);
    }

    hide(): void {
        this.node.active = false;
        this.redDot.setRedDot(0);
    }
}
