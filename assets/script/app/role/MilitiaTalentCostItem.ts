import { _decorator, Component, Label, Layout, Sprite, type SpriteFrame } from 'cc';
import { ROLE_THEME_COLORS } from './RoleTheme';

const { ccclass, property } = _decorator;

@ccclass('MilitiaTalentCostItem')
export class MilitiaTalentCostItem extends Component {
    @property({ type: Sprite, tooltip: '消耗图标' })
    private icon: Sprite = null!;

    @property({ type: Label, tooltip: '持有数量' })
    private ownedLabel: Label = null!;

    @property({ type: Label, tooltip: '需要数量' })
    private needLabel: Label = null!;

    @property({ type: Layout, tooltip: '数量文本行' })
    private countRow: Layout = null!;

    render(frame: SpriteFrame | null, owned: number, need: number, enough: boolean): void {
        this.icon.spriteFrame = frame;
        this.ownedLabel.string = String(owned);
        this.ownedLabel.color = enough ? ROLE_THEME_COLORS.costEnough : ROLE_THEME_COLORS.costLack;
        this.needLabel.string = `/${need}`;
        this.ownedLabel.updateRenderData(true);
        this.needLabel.updateRenderData(true);
        this.countRow.updateLayout(true);
    }
}